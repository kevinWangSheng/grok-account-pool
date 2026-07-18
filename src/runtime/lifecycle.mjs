import crypto from 'node:crypto';

import { DataDirectoryLease, inspectSchemaVersion } from './data-directory.mjs';
import { RuntimeError, safeError } from './errors.mjs';

export class RuntimeLifecycle {
  #modules;
  #started = [];
  #active = new Map();
  #failure;
  constructor(config, { modules = [], lease = new DataDirectoryLease(config.dataDir), schemaPreparer = null, schemaInspector = inspectSchemaVersion } = {}) {
    this.config = config;
    this.#modules = modules;
    this.lease = lease;
    this.schemaPreparer = schemaPreparer;
    this.schemaInspector = schemaInspector;
    this.state = 'created';
    this.schema = null;
  }

  async start() {
    if (this.state !== 'created' && this.state !== 'stopped') throw new RuntimeError('lifecycle-state', 'runtime cannot start from current state');
    this.state = 'starting';
    try {
      await this.lease.acquire();
      await this.schemaPreparer?.({ dataDir: this.config.dataDir, lease: this.lease });
      this.schema = await this.schemaInspector(this.config.dataDir, { minVersion: this.config.schemaMinVersion, maxVersion: this.config.schemaMaxVersion });
      for (const module of this.#modules) {
        await module.start?.();
        this.#started.push(module);
      }
      await this.lease.assertHeld();
      this.state = 'ready';
      return this.status();
    } catch (error) {
      this.#failure = safeError(error, 'startup-failure');
      await this.#rollbackStart();
      this.state = 'failed';
      throw error;
    }
  }

  admit({ routeClass, signal = new AbortController().signal } = {}) {
    if (this.state !== 'ready') throw new RuntimeError('admission-closed', 'runtime is not accepting work');
    if (!['model', 'model-auxiliary', 'management'].includes(routeClass)) throw new RuntimeError('route-class-invalid', 'route class is invalid');
    const id = crypto.randomUUID();
    const controller = new AbortController();
    const abort = () => controller.abort(signal.reason);
    if (signal.aborted) abort(); else signal.addEventListener('abort', abort, { once: true });
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      signal.removeEventListener('abort', abort);
      this.#active.delete(id);
    };
    this.#active.set(id, { controller, finish, routeClass });
    return Object.freeze({ id, routeClass, signal: controller.signal, finish });
  }

  async checkHealth() {
    const problems = [];
    if (!['failed', 'stopped'].includes(this.state)) {
      try { await this.lease.assertHeld(); } catch (error) { problems.push(safeError(error)); }
    }
    for (const module of this.#started) {
      try {
        const result = await module.check?.();
        if (result?.ready === false) problems.push({ code: 'module-not-ready', message: 'required module is not ready', details: { module: module.name } });
      } catch { problems.push({ code: 'module-health-failed', message: 'module health check failed', details: { module: module.name } }); }
    }
    if (problems.length && this.state === 'ready') this.state = 'degraded';
    return Object.freeze({
      live: !['failed', 'stopped'].includes(this.state),
      ready: this.state === 'ready' && problems.length === 0,
      degraded: this.state === 'degraded' || problems.length > 0,
      state: this.state,
      schemaVersion: this.schema?.schemaVersion ?? null,
      activeRequests: this.#active.size,
      problems: Object.freeze(problems),
    });
  }

  status() {
    return Object.freeze({ state: this.state, ready: this.state === 'ready', activeRequests: this.#active.size, failure: this.#failure ?? null });
  }

  async shutdown({ graceMs = this.config.shutdownGraceMs } = {}) {
    if (this.state === 'stopped') return this.status();
    this.state = 'draining';
    const deadline = Date.now() + graceMs;
    while (this.#active.size && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, Math.min(10, Math.max(1, deadline - Date.now()))));
    const forced = this.#active.size;
    for (const active of [...this.#active.values()]) {
      active.controller.abort(new RuntimeError('shutdown-deadline', 'shutdown drain deadline reached'));
      active.finish();
    }
    const errors = [];
    for (const module of [...this.#started].reverse()) {
      try { await module.flush?.(); } catch { errors.push({ module: module.name, phase: 'flush' }); }
      try { await module.stop?.(); } catch { errors.push({ module: module.name, phase: 'stop' }); }
    }
    this.#started = [];
    await this.lease.release();
    this.state = errors.length ? 'failed' : 'stopped';
    if (errors.length) this.#failure = { code: 'shutdown-failure', message: 'one or more modules failed to close', details: { errors } };
    return Object.freeze({ ...this.status(), forcedRequests: forced, errors: Object.freeze(errors) });
  }

  async #rollbackStart() {
    for (const module of [...this.#started].reverse()) {
      try { await module.stop?.(); } catch {}
    }
    this.#started = [];
    await this.lease.release();
  }
}
