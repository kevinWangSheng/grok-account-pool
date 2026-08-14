import fs from 'node:fs/promises';
import path from 'node:path';

import { RuntimeError } from './errors.mjs';

const defaults = Object.freeze({
  dataDir: '.local/grok-pool',
  host: '127.0.0.1',
  modelPort: 4789,
  managementPort: 4790,
  schemaMinVersion: 6,
  schemaMaxVersion: 6,
  requestTimeoutMs: 120_000,
  idleStreamTimeoutMs: 60_000,
  shutdownGraceMs: 10_000,
  modelConcurrency: 32,
  managementConcurrency: 8,
  managementRateLimit: 600,
  // Sized for open pages, not for calls: an SSE subscription is held for as long as an
  // operator leaves a tab open, so it is counted here instead of against
  // managementConcurrency, which exists to bound work that finishes in milliseconds.
  managementStreamConcurrency: 32,
  managementRateWindowMs: 60_000,
  modelBodyBytes: 8 * 1024 * 1024,
  managementBodyBytes: 1024 * 1024,
  headerBytes: 64 * 1024,
  quotaObservationIntervalMs: 900_000,
  // Quota compaction runs hourly and deletes at most 2,000 rows per pass, which measured
  // 250-350 ms of synchronous SQLite work against the owner's 47k-row table and far less once
  // the backlog is gone. The batch bound exists because this runs on the request thread: a
  // pass that freed the whole backlog at once would block the proxy for ~4 s, which is the
  // failure this work is removing, not repeating. The horizon keeps a week of samples in any
  // window that closed recently; the current cycle is protected outright, whatever it says.
  quotaRetentionIntervalMs: 3_600_000,
  quotaRetentionHorizonMs: 604_800_000,
  quotaRetentionBatchLimit: 2_000,
});

const integerKeys = new Set([
  'modelPort', 'managementPort', 'schemaMinVersion', 'schemaMaxVersion', 'requestTimeoutMs',
  'idleStreamTimeoutMs', 'shutdownGraceMs', 'modelConcurrency', 'managementConcurrency',
  'managementRateLimit', 'managementRateWindowMs', 'managementStreamConcurrency',
  'modelBodyBytes', 'managementBodyBytes', 'headerBytes', 'quotaObservationIntervalMs',
  'quotaRetentionIntervalMs', 'quotaRetentionHorizonMs', 'quotaRetentionBatchLimit',
]);
const keys = new Set(Object.keys(defaults));
const envKeys = Object.freeze({
  GROK_POOL_DATA_DIR: 'dataDir', GROK_POOL_HOST: 'host', GROK_POOL_MODEL_PORT: 'modelPort',
  GROK_POOL_MANAGEMENT_PORT: 'managementPort', GROK_POOL_SCHEMA_MIN_VERSION: 'schemaMinVersion',
  GROK_POOL_SCHEMA_MAX_VERSION: 'schemaMaxVersion', GROK_POOL_REQUEST_TIMEOUT_MS: 'requestTimeoutMs',
  GROK_POOL_IDLE_STREAM_TIMEOUT_MS: 'idleStreamTimeoutMs', GROK_POOL_SHUTDOWN_GRACE_MS: 'shutdownGraceMs',
  GROK_POOL_MODEL_CONCURRENCY: 'modelConcurrency', GROK_POOL_MANAGEMENT_CONCURRENCY: 'managementConcurrency',
  GROK_POOL_MANAGEMENT_RATE_LIMIT: 'managementRateLimit', GROK_POOL_MANAGEMENT_RATE_WINDOW_MS: 'managementRateWindowMs',
  GROK_POOL_MANAGEMENT_STREAM_CONCURRENCY: 'managementStreamConcurrency',
  GROK_POOL_MODEL_BODY_BYTES: 'modelBodyBytes', GROK_POOL_MANAGEMENT_BODY_BYTES: 'managementBodyBytes',
  GROK_POOL_HEADER_BYTES: 'headerBytes', GROK_POOL_QUOTA_OBSERVATION_INTERVAL_MS: 'quotaObservationIntervalMs',
  GROK_POOL_QUOTA_RETENTION_INTERVAL_MS: 'quotaRetentionIntervalMs',
  GROK_POOL_QUOTA_RETENTION_HORIZON_MS: 'quotaRetentionHorizonMs',
  GROK_POOL_QUOTA_RETENTION_BATCH_LIMIT: 'quotaRetentionBatchLimit',
});

function apply(target, sources, values, source) {
  if (!values || typeof values !== 'object' || Array.isArray(values)) {
    throw new RuntimeError('config-invalid-object', 'configuration must be an object');
  }
  for (const [key, value] of Object.entries(values)) {
    if (!keys.has(key)) throw new RuntimeError('config-unknown-key', `unknown configuration key: ${key}`);
    target[key] = integerKeys.has(key) && typeof value === 'string' && /^\d+$/.test(value)
      ? Number(value) : value;
    sources[key] = source;
  }
}

function validate(config, cwd) {
  if (typeof config.dataDir !== 'string' || config.dataDir.trim() === '') {
    throw new RuntimeError('config-invalid-data-dir', 'dataDir must be a non-empty path');
  }
  config.dataDir = path.resolve(cwd, config.dataDir);
  if (typeof config.host !== 'string' || config.host.trim() === '') {
    throw new RuntimeError('config-invalid-host', 'host must be a non-empty string');
  }
  for (const key of integerKeys) {
    if (!Number.isSafeInteger(config[key]) || config[key] <= 0) {
      throw new RuntimeError('config-invalid-integer', `${key} must be a positive integer`, { key });
    }
  }
  for (const key of ['modelPort', 'managementPort']) {
    if (config[key] > 65_535) throw new RuntimeError('config-invalid-port', `${key} must be at most 65535`, { key });
  }
  if (config.modelPort === config.managementPort) {
    throw new RuntimeError('config-port-conflict', 'model and management ports must be distinct');
  }
  if (config.schemaMinVersion > config.schemaMaxVersion) {
    throw new RuntimeError('config-schema-range', 'schema minimum cannot exceed maximum');
  }
  return config;
}

export async function loadRuntimeConfig({ cwd = process.cwd(), file, env = process.env, overrides } = {}) {
  const config = { ...defaults };
  const sources = Object.fromEntries(Object.keys(defaults).map(key => [key, 'default']));
  if (file) {
    let parsed;
    try { parsed = JSON.parse(await fs.readFile(path.resolve(cwd, file), 'utf8')); }
    catch (error) {
      throw new RuntimeError('config-file-invalid', 'configuration file cannot be read or parsed', {
        cause: error instanceof SyntaxError ? 'invalid-json' : 'unreadable',
      });
    }
    apply(config, sources, parsed, 'file');
  }
  const envValues = {};
  for (const [envKey, key] of Object.entries(envKeys)) if (env[envKey] !== undefined) envValues[key] = env[envKey];
  apply(config, sources, envValues, 'environment');
  if (overrides) apply(config, sources, overrides, 'override');
  validate(config, cwd);
  return Object.freeze({ values: Object.freeze(config), sources: Object.freeze(sources) });
}

export function summarizeConfig(loaded) {
  return Object.freeze(Object.fromEntries(Object.keys(defaults).map(key => [key, {
    value: loaded.values[key], source: loaded.sources[key],
  }])));
}
