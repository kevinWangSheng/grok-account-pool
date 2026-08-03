import crypto from 'node:crypto';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';

import { RuntimeError } from './errors.mjs';

export const writerSchemaContractVersion = 'grok-pool-writer-schema/v1';

export async function inspectSchemaVersion(dataDir, { minVersion = 1, maxVersion = 1 } = {}) {
  const markerPath = path.join(dataDir, 'schema.json');
  let marker;
  try { marker = JSON.parse(await fs.readFile(markerPath, 'utf8')); }
  catch (error) {
    const code = error?.code === 'ENOENT' ? 'schema-missing' : 'schema-marker-invalid';
    throw new RuntimeError(code, code === 'schema-missing' ? 'schema marker is missing' : 'schema marker is invalid');
  }
  if (marker?.contractVersion !== writerSchemaContractVersion || !Number.isSafeInteger(marker.schemaVersion) || marker.schemaVersion <= 0) {
    throw new RuntimeError('schema-marker-invalid', 'schema marker is invalid');
  }
  if (marker.schemaVersion < minVersion) {
    throw new RuntimeError('schema-too-old', 'schema version requires migration', { observed: marker.schemaVersion, minVersion });
  }
  if (marker.schemaVersion > maxVersion) {
    throw new RuntimeError('schema-too-new', 'schema version is not supported', { observed: marker.schemaVersion, maxVersion });
  }
  return Object.freeze({ contractVersion: marker.contractVersion, schemaVersion: marker.schemaVersion });
}

export async function writeSchemaFixture(dataDir, schemaVersion = 1) {
  await fs.mkdir(dataDir, { recursive: true, mode: 0o700 });
  const markerPath = path.join(dataDir, 'schema.json');
  await fs.writeFile(markerPath, `${JSON.stringify({ contractVersion: writerSchemaContractVersion, schemaVersion })}\n`, { mode: 0o600 });
  await fs.chmod(markerPath, 0o600);
}

export class DataDirectoryLease {
  #handle;
  #identity;
  constructor(dataDir, { now = () => new Date(), instanceId = crypto.randomUUID() } = {}) {
    this.dataDir = path.resolve(dataDir);
    this.lockPath = path.join(this.dataDir, '.writer.lock');
    this.instanceId = instanceId;
    this.now = now;
  }

  // A lock file outlives the process that made it if that process was killed rather than shut
  // down. Nothing reclaimed it, so a hard kill left the pool permanently unstartable — and under
  // launchd's KeepAlive that becomes a crash loop only a human deleting a file can end. The
  // holder is always a process on this machine, so its liveness is directly checkable: if the
  // recorded pid is gone, the lease is stale and this instance takes it. A live holder still
  // wins, which is the property the lock exists for.
  async #reclaimIfStale() {
    let record;
    try { record = JSON.parse(await fs.readFile(this.lockPath, 'utf8')); }
    catch { return false; } // unreadable or truncated: treat as held, never guess
    const pid = Number(record?.pid);
    if (!Number.isInteger(pid) || pid <= 0) return false;
    if (pid === process.pid) return false;
    try { process.kill(pid, 0); return false; } // still running: the lease is genuinely held
    catch (error) { if (error?.code !== 'ESRCH') return false; } // EPERM etc: assume held
    await fs.rm(this.lockPath, { force: true });
    return true;
  }

  async acquire() {
    await fs.mkdir(this.dataDir, { recursive: true, mode: 0o700 });
    await fs.chmod(this.dataDir, 0o700);
    try { this.#handle = await fs.open(this.lockPath, 'wx', 0o600); }
    catch (error) {
      if (error?.code === 'EEXIST' && await this.#reclaimIfStale()) {
        try { this.#handle = await fs.open(this.lockPath, 'wx', 0o600); }
        catch { throw new RuntimeError('writer-conflict', 'data directory already has an authoritative writer'); }
      } else if (error?.code === 'EEXIST') {
        throw new RuntimeError('writer-conflict', 'data directory already has an authoritative writer');
      } else {
        throw new RuntimeError('writer-lock-failed', 'writer lease could not be acquired');
      }
    }
    const record = { contractVersion: writerSchemaContractVersion, instanceId: this.instanceId, pid: process.pid, acquiredAt: this.now().toISOString() };
    await this.#handle.writeFile(`${JSON.stringify(record)}\n`);
    await this.#handle.sync();
    await fs.chmod(this.lockPath, 0o600);
    const stat = await this.#handle.stat();
    this.#identity = { dev: stat.dev, ino: stat.ino };
    return this;
  }

  async assertHeld() {
    if (!this.#handle) throw new RuntimeError('writer-lease-lost', 'writer lease is not held');
    let current;
    try { current = await fs.stat(this.lockPath); }
    catch { throw new RuntimeError('writer-lease-lost', 'writer lease path is missing'); }
    if (current.dev !== this.#identity.dev || current.ino !== this.#identity.ino) {
      throw new RuntimeError('writer-lease-lost', 'writer lease path was replaced');
    }
    return true;
  }

  assertHeldSync() {
    if (!this.#handle) throw new RuntimeError('writer-lease-lost', 'writer lease is not held');
    let current;
    try { current = fsSync.statSync(this.lockPath); }
    catch { throw new RuntimeError('writer-lease-lost', 'writer lease path is missing'); }
    if (current.dev !== this.#identity.dev || current.ino !== this.#identity.ino) {
      throw new RuntimeError('writer-lease-lost', 'writer lease path was replaced');
    }
    return true;
  }

  async release() {
    if (!this.#handle) return;
    let owned = false;
    try { await this.assertHeld(); owned = true; } catch {}
    await this.#handle.close();
    this.#handle = undefined;
    if (owned) await fs.unlink(this.lockPath).catch(() => {});
  }
}
