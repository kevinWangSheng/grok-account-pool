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

  async acquire() {
    await fs.mkdir(this.dataDir, { recursive: true, mode: 0o700 });
    await fs.chmod(this.dataDir, 0o700);
    try { this.#handle = await fs.open(this.lockPath, 'wx', 0o600); }
    catch (error) {
      if (error?.code === 'EEXIST') throw new RuntimeError('writer-conflict', 'data directory already has an authoritative writer');
      throw new RuntimeError('writer-lock-failed', 'writer lease could not be acquired');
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
