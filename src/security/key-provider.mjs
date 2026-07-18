import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

export class KeyProviderError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'KeyProviderError';
    this.code = code;
  }
}

async function syncDirectory(directory) {
  const handle = await fs.open(directory, 'r');
  try { await handle.sync(); } finally { await handle.close(); }
}

export class FileMasterKeyProvider {
  constructor({ keyDir, randomBytes = crypto.randomBytes } = {}) {
    if (!keyDir) throw new KeyProviderError('key-directory-required', 'master-key directory is required');
    this.keyDir = path.resolve(keyDir);
    this.randomBytes = randomBytes;
  }

  keyPath(version) {
    if (!Number.isSafeInteger(version) || version < 1) throw new KeyProviderError('key-version-invalid', 'master-key version is invalid');
    return path.join(this.keyDir, `master-v${version}.key`);
  }

  async ensure(version) {
    await fs.mkdir(this.keyDir, { recursive: true, mode: 0o700 });
    const directoryStat = await fs.lstat(this.keyDir);
    const expectedUid = typeof process.getuid === 'function' ? process.getuid() : directoryStat.uid;
    if (!directoryStat.isDirectory() || directoryStat.isSymbolicLink() || directoryStat.uid !== expectedUid || (directoryStat.mode & 0o077) !== 0) throw new KeyProviderError('key-protection-invalid', 'master-key protection is invalid');
    const keyPath = this.keyPath(version);
    let handle;
    let created = false;
    try {
      handle = await fs.open(keyPath, 'wx', 0o600);
      created = true;
      const key = this.randomBytes(32);
      try {
        if (!Buffer.isBuffer(key) || key.length !== 32) throw new KeyProviderError('key-generation-failed', 'master-key generation failed');
        await handle.writeFile(key);
        await handle.sync();
      } finally {
        key.fill(0);
        await handle.close();
      }
      await fs.chmod(keyPath, 0o600);
      await syncDirectory(this.keyDir);
    } catch (error) {
      await handle?.close().catch(() => {});
      if (created) await fs.unlink(keyPath).catch(() => {});
      if (error?.code !== 'EEXIST') throw error instanceof KeyProviderError ? error : new KeyProviderError('key-create-failed', 'master-key creation failed');
    }
    return this.load(version);
  }

  async load(version) {
    const keyPath = this.keyPath(version);
    let stat;
    try { stat = await fs.lstat(keyPath); }
    catch (error) { throw new KeyProviderError(error?.code === 'ENOENT' ? 'key-missing' : 'key-read-failed', 'master key is unavailable'); }
    const expectedUid = typeof process.getuid === 'function' ? process.getuid() : stat.uid;
    if (!stat.isFile() || stat.isSymbolicLink() || stat.uid !== expectedUid || (stat.mode & 0o077) !== 0 || stat.size !== 32) throw new KeyProviderError('key-protection-invalid', 'master-key protection is invalid');
    let key;
    try { key = await fs.readFile(keyPath); }
    catch { throw new KeyProviderError('key-read-failed', 'master key is unavailable'); }
    if (key.length !== 32) { key.fill(0); throw new KeyProviderError('key-protection-invalid', 'master-key protection is invalid'); }
    return key;
  }

  async remove(version) {
    const keyPath = this.keyPath(version);
    try { await fs.unlink(keyPath); }
    catch (error) { if (error?.code !== 'ENOENT') throw new KeyProviderError('key-remove-failed', 'master-key retirement failed'); }
    await syncDirectory(this.keyDir);
  }
}

export class InMemoryMasterKeyProvider {
  constructor({ randomBytes = crypto.randomBytes } = {}) {
    this.randomBytes = randomBytes;
    this.keys = new Map();
  }
  async ensure(version) {
    if (!Number.isSafeInteger(version) || version < 1) throw new KeyProviderError('key-version-invalid', 'master-key version is invalid');
    if (!this.keys.has(version)) this.keys.set(version, Buffer.from(this.randomBytes(32)));
    return this.load(version);
  }
  async load(version) {
    if (!Number.isSafeInteger(version) || version < 1) throw new KeyProviderError('key-version-invalid', 'master-key version is invalid');
    const key = this.keys.get(version);
    if (!key) throw new KeyProviderError('key-missing', 'master key is unavailable');
    return Buffer.from(key);
  }
  async remove(version) {
    if (!Number.isSafeInteger(version) || version < 1) throw new KeyProviderError('key-version-invalid', 'master-key version is invalid');
    const key = this.keys.get(version);
    key?.fill(0);
    this.keys.delete(version);
  }
  replace(version, key) {
    if (!Buffer.isBuffer(key) || key.length !== 32) throw new KeyProviderError('key-protection-invalid', 'master-key protection is invalid');
    this.keys.get(version)?.fill(0);
    this.keys.set(version, Buffer.from(key));
  }
}
