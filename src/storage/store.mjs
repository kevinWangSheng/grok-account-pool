import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { DataDirectoryLease, inspectSchemaVersion, writeSchemaFixture } from '../runtime/data-directory.mjs';
import { recoverInterruptedRestore } from './recovery.mjs';
import { currentSchemaVersion, domainSchemaContractVersion, schemaSql } from './schema.mjs';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const FORBIDDEN_KEY = /(authorization|credential|password|secret|refresh.?token|access.?token|api.?key|prompt|response.?body|tool.?argument|tool.?result|email|user.?id|account.?id|upstream.?identity)/i;
// Credential-VALUE guard (applied to string values in persisted records). The xai-token
// alternative requires a left value-boundary so it still catches a standalone xai credential
// (start of string, or after a space/quote/delimiter) but not the same token embedded inside a
// longer hyphenated identifier such as the header NAME "x-xai-token-auth" — which grok 0.2.103
// sends as a request header and the protocol adapter lists (by name) in an observability event's
// removedHeaders. Header names are metadata, not secrets; the precise assertNoSecrets scanner
// already treats them as safe, and this keeps the two guards consistent.
const FORBIDDEN_VALUE = /(bearer\s+[a-z0-9._-]+|(?<![\w-])xai-[a-z0-9._-]+|refresh[_-]?token)/i;

export class StorageError extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.name = 'StorageError';
    this.code = code;
    this.details = Object.freeze({ ...details });
  }
}

function uuid(value, field) {
  if (!UUID.test(value)) throw new StorageError('invalid-identity', `${field} must be a UUID`, { field });
  return value.toLowerCase();
}

function eventIdentity(value, field) {
  if (!UUID.test(value) && !/^evt_[0-9a-f]{32}$/i.test(value)) throw new StorageError('invalid-identity', `${field} is invalid`, { field });
  return value.toLowerCase();
}

function timestamp(value, field = 'timestamp') {
  if (typeof value !== 'string' || !Number.isFinite(Date.parse(value))) throw new StorageError('invalid-timestamp', `${field} is invalid`, { field });
  return value;
}

function boundedLimit(value) {
  if (!Number.isSafeInteger(value) || value < 1 || value > 1000) throw new StorageError('invalid-limit', 'limit must be between 1 and 1000');
  return value;
}

function envelopeBuffer(value, field, exactLength = null) {
  if (!Buffer.isBuffer(value) || (exactLength !== null ? value.length !== exactLength : value.length < 1 || value.length > 1048576)) {
    throw new StorageError('credential-envelope-invalid', 'credential envelope is invalid', { field });
  }
  return value;
}

export function assertContentFree(value, pathName = '$') {
  if (Array.isArray(value)) return value.forEach((item, index) => assertContentFree(item, `${pathName}[${index}]`));
  if (value && typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) {
      if (FORBIDDEN_KEY.test(key)) throw new StorageError('forbidden-field', 'record contains a forbidden field', { path: `${pathName}.${key}` });
      assertContentFree(item, `${pathName}.${key}`);
    }
  } else if (typeof value === 'string' && FORBIDDEN_VALUE.test(value)) {
    throw new StorageError('forbidden-value', 'record contains a credential-like value', { path: pathName });
  }
}

function json(value) {
  assertContentFree(value);
  return JSON.stringify(value);
}

function mapRow(row) {
  return row ? Object.freeze({ ...row }) : null;
}

function immutable(value) {
  if (Array.isArray(value)) return Object.freeze(value.map(immutable));
  if (value && typeof value === 'object') return Object.freeze(Object.fromEntries(Object.entries(value).map(([key, item]) => [key, immutable(item)])));
  return value;
}

function sqliteError(error, fallback = 'storage-operation-failed') {
  if (error?.transactionSafe === true && typeof error.code === 'string') return error;
  if (error instanceof StorageError) return error;
  const message = String(error?.message ?? '');
  if (message.includes('UNIQUE constraint failed')) return new StorageError('storage-conflict', 'record conflicts with existing state');
  if (message.includes('FOREIGN KEY constraint failed')) return new StorageError('storage-reference-missing', 'referenced state does not exist');
  if (message.includes('CHECK constraint failed')) return new StorageError('storage-constraint', 'record violates a storage constraint');
  if (message.includes('audit-immutable')) return new StorageError('audit-immutable', 'audit events cannot be changed');
  if (message.includes('pool-policy-immutable')) return new StorageError('pool-policy-immutable', 'pool policy history cannot be changed');
  return new StorageError(fallback, 'storage operation failed');
}

export class Phase2Store {
  #database;
  #lease;
  #ownsLease;
  #closed = false;
  #snapshotDepth = 0;
  #mutationVersion = 0;
  constructor({ dataDir, database, lease, ownsLease = false, now = () => new Date() }) {
    this.dataDir = path.resolve(dataDir);
    this.databasePath = path.join(this.dataDir, 'phase2.sqlite');
    this.#database = database;
    this.#lease = lease;
    this.#ownsLease = ownsLease;
    this.now = now;
  }

  static async open({ dataDir, lease, acquireLease = lease === undefined, now, recover = true } = {}) {
    if (!dataDir) throw new StorageError('data-dir-required', 'data directory is required');
    await fs.mkdir(dataDir, { recursive: true, mode: 0o700 });
    await fs.chmod(dataDir, 0o700);
    let activeLease = lease;
    if (acquireLease) activeLease = await new DataDirectoryLease(dataDir).acquire();
    if (!activeLease) throw new StorageError('writer-lease-required', 'an authoritative writer lease is required');
    await activeLease.assertHeld();
    let database;
    let openStage = 'preflight';
    try {
      const databasePath = path.join(path.resolve(dataDir), 'phase2.sqlite');
      const markerPath = path.join(path.resolve(dataDir), 'schema.json');
      if (recover) await recoverInterruptedRestore(path.resolve(dataDir));
      const exists = async file => fs.access(file).then(() => true, () => false);
      const [databaseExists, markerExists] = await Promise.all([exists(databasePath), exists(markerPath)]);
      if (databaseExists !== markerExists) throw new StorageError('storage-partial-state', 'database and schema marker must exist together');
      if (databaseExists) {
        try { await inspectSchemaVersion(dataDir, { minVersion: currentSchemaVersion, maxVersion: currentSchemaVersion }); }
        catch (error) { throw new StorageError(error.code ?? 'schema-preflight-failed', 'schema preflight failed'); }
      }
      openStage = 'database-open';
      database = new DatabaseSync(databasePath, { timeout: 5000 });
      openStage = 'database-pragmas';
      // cache_size: M08-T03 F06 measurement — the 424 MB operational dataset otherwise thrashes
      // the 2 MB default cache on first-per-window analytics recomputation (3.5 s → ~0.4 s).
      // Bound only; pages are allocated on demand.
      database.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000; PRAGMA cache_size = -65536;');
      openStage = 'schema-apply';
      database.exec(schemaSql);
      const appliedAt = (now?.() ?? new Date()).toISOString();
      database.prepare('INSERT OR IGNORE INTO schema_migrations(version, contract_version, applied_at) VALUES (?, ?, ?)')
        .run(currentSchemaVersion, domainSchemaContractVersion, appliedAt);
      const recorded = database.prepare('SELECT contract_version FROM schema_migrations WHERE version = ?').get(currentSchemaVersion);
      if (recorded?.contract_version !== domainSchemaContractVersion) throw new StorageError('schema-contract-mismatch', 'schema contract does not match runtime');
      openStage = 'marker-write';
      await writeSchemaFixture(dataDir, currentSchemaVersion);
      openStage = 'permission-hardening';
      await fs.chmod(databasePath, 0o600);
      return new Phase2Store({ dataDir, database, lease: activeLease, ownsLease: acquireLease, now });
    } catch (error) {
      database?.close();
      if (acquireLease) await activeLease?.release();
      const mapped = sqliteError(error, 'storage-open-failed');
      if (mapped.code === 'storage-open-failed') throw new StorageError(mapped.code, mapped.message, { stage: openStage, causeClass: error?.code ?? error?.name ?? 'unknown' });
      throw mapped;
    }
  }

  async assertWritable() {
    if (this.#closed) throw new StorageError('storage-closed', 'storage is closed');
    await this.#lease.assertHeld();
  }

  transaction(operation) {
    this.#writeGuard();
    this.#database.exec('BEGIN IMMEDIATE');
    try {
      const result = operation(this);
      if (result && typeof result.then === 'function') throw new StorageError('async-transaction-forbidden', 'storage transactions must be synchronous');
      this.#database.exec('COMMIT');
      return result;
    } catch (error) {
      try { this.#database.exec('ROLLBACK'); } catch {}
      throw sqliteError(error);
    }
  }

  createAccount({ id = crypto.randomUUID(), upstreamIdentityHash, label = null, administrativeState = 'enabled', authorizationState = 'unknown', healthState = 'unknown', priority = 0, weight = 1, at = this.now().toISOString() }) {
    this.#writeGuard();
    uuid(id, 'accountId');
    if (typeof upstreamIdentityHash !== 'string' || !/^[0-9a-f]{16,128}$/i.test(upstreamIdentityHash)) throw new StorageError('invalid-upstream-identity-hash', 'upstream identity must be a hash');
    if (label !== null && (typeof label !== 'string' || label.length > 200)) throw new StorageError('invalid-label', 'label is invalid');
    timestamp(at);
    try {
      this.#database.prepare(`INSERT INTO accounts
        (id, upstream_identity_hash, label, administrative_state, authorization_state, health_state, priority, weight, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(id.toLowerCase(), upstreamIdentityHash.toLowerCase(), label, administrativeState, authorizationState, healthState, priority, weight, at, at);
      return this.getAccount(id);
    } catch (error) { throw sqliteError(error); }
  }

  getAccount(id) {
    uuid(id, 'accountId');
    return mapRow(this.#database.prepare('SELECT * FROM accounts WHERE id = ?').get(id.toLowerCase()));
  }

  getAccountByUpstreamIdentityHash(upstreamIdentityHash) {
    if (typeof upstreamIdentityHash !== 'string' || !/^[0-9a-f]{16,128}$/i.test(upstreamIdentityHash)) throw new StorageError('invalid-upstream-identity-hash', 'upstream identity must be a hash');
    return mapRow(this.#database.prepare('SELECT * FROM accounts WHERE upstream_identity_hash=?').get(upstreamIdentityHash.toLowerCase()));
  }

  listAccounts({ limit = 100, afterId = '' } = {}) {
    boundedLimit(limit);
    if (typeof afterId !== 'string') throw new StorageError('invalid-cursor', 'account cursor is invalid');
    return Object.freeze(this.#database.prepare('SELECT * FROM accounts WHERE id > ? ORDER BY id LIMIT ?').all(afterId.toLowerCase(), limit).map(mapRow));
  }

  updateAccount(id, expectedVersion, changes, at = this.now().toISOString()) {
    this.#writeGuard();
    uuid(id, 'accountId');
    if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 1) throw new StorageError('invalid-version', 'expected version is invalid');
    const allowed = new Set(['label', 'administrativeState', 'authorizationState', 'healthState', 'priority', 'weight']);
    for (const key of Object.keys(changes)) if (!allowed.has(key)) throw new StorageError('invalid-account-field', 'account change contains an unsupported field', { field: key });
    const mapping = { label: 'label', administrativeState: 'administrative_state', authorizationState: 'authorization_state', healthState: 'health_state', priority: 'priority', weight: 'weight' };
    const entries = Object.entries(changes);
    if (!entries.length) throw new StorageError('empty-update', 'account update is empty');
    timestamp(at);
    const setters = entries.map(([key]) => `${mapping[key]} = ?`).join(', ');
    try {
      const result = this.#database.prepare(`UPDATE accounts SET ${setters}, version = version + 1, updated_at = ? WHERE id = ? AND version = ?`)
        .run(...entries.map(([, value]) => value), at, id.toLowerCase(), expectedVersion);
      if (result.changes !== 1) throw new StorageError('compare-and-set-conflict', 'account version changed');
      return this.getAccount(id);
    } catch (error) { throw sqliteError(error); }
  }

  createConversation({ id, clientId, parentConversationId = null, lifecycleState = 'active', contextQuality = 'unknown', ownershipQuality = 'unknown', at = this.now().toISOString() }) {
    this.#writeGuard();
    uuid(id, 'conversationId'); uuid(clientId, 'clientId');
    if (parentConversationId !== null) uuid(parentConversationId, 'parentConversationId');
    timestamp(at);
    try {
      this.#database.prepare(`INSERT INTO conversations
        (id, client_id, parent_conversation_id, lifecycle_state, context_quality, ownership_quality, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(id.toLowerCase(), clientId.toLowerCase(), parentConversationId?.toLowerCase() ?? null, lifecycleState, contextQuality, ownershipQuality, at, at);
      return mapRow(this.#database.prepare('SELECT * FROM conversations WHERE id = ?').get(id.toLowerCase()));
    } catch (error) { throw sqliteError(error); }
  }

  getConversation(id) { uuid(id, 'conversationId'); return mapRow(this.#database.prepare('SELECT * FROM conversations WHERE id=?').get(id.toLowerCase())); }

  beginConversationTurn({ conversationId, clientId, turnId, operation, parentConversationId = null, contextQuality, ownershipQuality, identityMappings = [], at = this.now().toISOString(), faultInjector = null }) {
    this.#writeGuard(); uuid(conversationId, 'conversationId'); uuid(clientId, 'clientId'); uuid(turnId, 'turnId'); if (parentConversationId !== null) uuid(parentConversationId, 'parentConversationId'); timestamp(at);
    if (!['new', 'resume', 'continue', 'fork'].includes(operation) || !Array.isArray(identityMappings)) throw new StorageError('conversation-intake-invalid', 'conversation intake is invalid');
    return this.transaction(() => {
      const fault = point => { const result = faultInjector?.(point); if (result && typeof result.then === 'function') throw new StorageError('async-transaction-forbidden', 'conversation fault injector must be synchronous'); };
      const existingTurn = this.#database.prepare('SELECT * FROM turns WHERE id=?').get(turnId.toLowerCase());
      if (existingTurn) { if (existingTurn.conversation_id !== conversationId.toLowerCase() || existingTurn.operation !== operation) throw new StorageError('turn-identity-conflict', 'turn identity conflicts with existing state'); return Object.freeze({ conversation: this.getConversation(conversationId), turn: mapRow(existingTurn), replayed: true, createdConversation: false }); }
      let conversation = this.getConversation(conversationId); let createdConversation = false;
      if (operation === 'new' || operation === 'fork') {
        if (conversation) throw new StorageError('conversation-identity-conflict', 'conversation already exists');
        if (operation === 'fork') { if (parentConversationId === null || !this.getConversation(parentConversationId)) throw new StorageError('parent-conversation-missing', 'fork parent does not exist'); }
        else if (parentConversationId !== null) throw new StorageError('parent-conversation-invalid', 'new conversation cannot have a parent');
        conversation = this.createConversation({ id: conversationId, clientId, parentConversationId, contextQuality, ownershipQuality, at }); createdConversation = true;
      } else {
        if (!conversation) throw new StorageError('conversation-not-found', 'conversation does not exist');
        if (conversation.client_id !== clientId.toLowerCase()) throw new StorageError('conversation-client-conflict', 'conversation client identity conflicts');
        if (parentConversationId !== null) throw new StorageError('parent-conversation-invalid', 'continued conversation cannot change parent');
        if (conversation.lifecycle_state !== 'active') throw new StorageError('conversation-not-active', 'conversation is not active');
        if (contextQuality !== conversation.context_quality || ownershipQuality !== conversation.ownership_quality) conversation = this.updateConversation(conversationId, conversation.version, { contextQuality, ownershipQuality }, at);
      }
      fault('after-conversation');
      for (const mapping of identityMappings) {
        if (typeof mapping.namespace !== 'string' || !/^[a-z][a-z0-9.-]{0,63}$/.test(mapping.namespace) || !/^[0-9a-f]{64}$/.test(mapping.identityHash) || typeof mapping.source !== 'string') throw new StorageError('conversation-mapping-invalid', 'conversation identity mapping is invalid');
        const current = this.#database.prepare('SELECT * FROM conversation_identity_mappings WHERE conversation_id=? AND namespace=?').get(conversationId.toLowerCase(), mapping.namespace);
        if (current && current.identity_hash !== mapping.identityHash) throw new StorageError('conversation-mapping-conflict', 'conversation identity mapping changed');
        const claimed = this.#database.prepare('SELECT conversation_id FROM conversation_identity_mappings WHERE namespace=? AND identity_hash=?').get(mapping.namespace, mapping.identityHash);
        if (claimed && claimed.conversation_id !== conversationId.toLowerCase()) throw new StorageError('conversation-mapping-collision', 'upstream identity belongs to another conversation');
        if (!current) this.#database.prepare('INSERT INTO conversation_identity_mappings(conversation_id,namespace,identity_hash,source,quality,observed_at) VALUES (?,?,?,?,?,?)').run(conversationId.toLowerCase(), mapping.namespace, mapping.identityHash, mapping.source, mapping.quality, at);
      }
      fault('after-mappings');
      if (this.#database.prepare("SELECT 1 FROM turns WHERE conversation_id=? AND state IN ('admitted','running')").get(conversationId.toLowerCase())) throw new StorageError('conversation-turn-active', 'conversation already has an active turn');
      this.createTurn({ id: turnId, conversationId, operation, state: 'running', contextQuality, at }); fault('after-turn');
      return Object.freeze({ conversation, turn: mapRow(this.#database.prepare('SELECT * FROM turns WHERE id=?').get(turnId.toLowerCase())), replayed: false, createdConversation });
    });
  }

  completeConversationTurn({ turnId, outcome, completeConversation = false, at = this.now().toISOString() }) {
    this.#writeGuard(); uuid(turnId, 'turnId'); timestamp(at); if (!['completed', 'failed', 'cancelled'].includes(outcome)) throw new StorageError('turn-outcome-invalid', 'turn outcome is invalid');
    return this.transaction(() => {
      const turn = this.transitionTurn(turnId, 'running', outcome, at); let conversation = this.getConversation(turn.conversation_id);
      if (completeConversation) conversation = this.updateConversation(conversation.id, conversation.version, { lifecycleState: outcome === 'completed' ? 'completed' : outcome }, at);
      return Object.freeze({ turn, conversation });
    });
  }

  listInterruptedTurns({ limit = 1000 } = {}) { boundedLimit(limit); return Object.freeze(this.#database.prepare("SELECT * FROM turns WHERE state IN ('admitted','running') ORDER BY created_at,id LIMIT ?").all(limit).map(mapRow)); }
  recoverInterruptedTurn({ turnId, reasonCode = 'process-interrupted', at = this.now().toISOString() }) {
    this.#writeGuard(); uuid(turnId, 'turnId'); timestamp(at);
    return this.transaction(() => { const row = this.#database.prepare("SELECT * FROM turns WHERE id=? AND state IN ('admitted','running')").get(turnId.toLowerCase()); if (!row) throw new StorageError('transition-conflict', 'turn is not interrupted'); this.#database.prepare("UPDATE turns SET state='failed',updated_at=? WHERE id=?").run(at, row.id); this.#database.prepare('INSERT INTO turn_recovery_records(turn_id,reason_code,recovered_at) VALUES (?,?,?)').run(row.id, reasonCode, at); return mapRow(this.#database.prepare('SELECT * FROM turns WHERE id=?').get(row.id)); });
  }

  linkSessionUsage({ conversationId, usageObservationId, at = this.now().toISOString() }) {
    this.#writeGuard(); uuid(conversationId, 'conversationId'); uuid(usageObservationId, 'usageObservationId'); timestamp(at); const usage = this.#database.prepare('SELECT conversation_id FROM usage_observations WHERE id=?').get(usageObservationId.toLowerCase()); if (!usage || usage.conversation_id !== conversationId.toLowerCase()) throw new StorageError('session-link-conflict', 'usage observation does not belong to conversation'); this.#database.prepare('INSERT OR IGNORE INTO session_usage_links(conversation_id,usage_observation_id,linked_at) VALUES (?,?,?)').run(conversationId.toLowerCase(), usageObservationId.toLowerCase(), at); return mapRow(this.#database.prepare('SELECT * FROM session_usage_links WHERE usage_observation_id=?').get(usageObservationId.toLowerCase()));
  }

  linkSessionMigration({ conversationId, migrationId, at = this.now().toISOString() }) {
    this.#writeGuard(); uuid(conversationId, 'conversationId'); uuid(migrationId, 'migrationId'); timestamp(at); const migration = this.#database.prepare('SELECT conversation_id FROM migrations WHERE id=?').get(migrationId.toLowerCase()); if (!migration || migration.conversation_id !== conversationId.toLowerCase()) throw new StorageError('session-link-conflict', 'migration does not belong to conversation'); this.#database.prepare('INSERT OR IGNORE INTO session_migration_links(conversation_id,migration_id,linked_at) VALUES (?,?,?)').run(conversationId.toLowerCase(), migrationId.toLowerCase(), at); return mapRow(this.#database.prepare('SELECT * FROM session_migration_links WHERE migration_id=?').get(migrationId.toLowerCase()));
  }

  sessionHistory(conversationId) {
    uuid(conversationId, 'conversationId'); const conversation = this.getConversation(conversationId); if (!conversation) return null;
    return Object.freeze({ conversation, binding: this.getBinding(conversationId), mappings: Object.freeze(this.#database.prepare('SELECT * FROM conversation_identity_mappings WHERE conversation_id=? ORDER BY namespace').all(conversationId.toLowerCase()).map(mapRow)), turns: Object.freeze(this.#database.prepare('SELECT * FROM turns WHERE conversation_id=? ORDER BY created_at,id').all(conversationId.toLowerCase()).map(mapRow)), recoveries: Object.freeze(this.#database.prepare('SELECT r.* FROM turn_recovery_records r JOIN turns t ON t.id=r.turn_id WHERE t.conversation_id=? ORDER BY r.recovered_at,r.turn_id').all(conversationId.toLowerCase()).map(mapRow)), usageLinks: Object.freeze(this.#database.prepare('SELECT * FROM session_usage_links WHERE conversation_id=? ORDER BY usage_observation_id').all(conversationId.toLowerCase()).map(mapRow)), migrationLinks: Object.freeze(this.#database.prepare('SELECT * FROM session_migration_links WHERE conversation_id=? ORDER BY migration_id').all(conversationId.toLowerCase()).map(mapRow)) });
  }

  latestSessionTimestamp() { return this.#database.prepare('SELECT max(value) AS value FROM (SELECT max(updated_at) AS value FROM conversations UNION ALL SELECT max(updated_at) AS value FROM turns)').get().value ?? null; }

  bindConversation({ conversationId, accountId, expectedVersion = null, state = 'active', at = this.now().toISOString() }) {
    this.#writeGuard();
    uuid(conversationId, 'conversationId'); uuid(accountId, 'accountId'); timestamp(at);
    try {
      if (expectedVersion === null) {
        this.#database.prepare('INSERT INTO bindings(conversation_id, account_id, state, bound_at, updated_at) VALUES (?, ?, ?, ?, ?)')
          .run(conversationId.toLowerCase(), accountId.toLowerCase(), state, at, at);
      } else {
        const result = this.#database.prepare('UPDATE bindings SET account_id = ?, state = ?, version = version + 1, updated_at = ? WHERE conversation_id = ? AND version = ?')
          .run(accountId.toLowerCase(), state, at, conversationId.toLowerCase(), expectedVersion);
        if (result.changes !== 1) throw new StorageError('compare-and-set-conflict', 'binding version changed');
      }
      return mapRow(this.#database.prepare('SELECT * FROM bindings WHERE conversation_id = ?').get(conversationId.toLowerCase()));
    } catch (error) { throw sqliteError(error); }
  }

  createTurn({ id, conversationId, operation, state = 'admitted', contextQuality = 'unknown', at = this.now().toISOString() }) {
    this.#writeGuard();
    uuid(id, 'turnId'); uuid(conversationId, 'conversationId'); timestamp(at);
    try {
      this.#database.prepare('INSERT INTO turns(id, conversation_id, operation, state, context_quality, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(id.toLowerCase(), conversationId.toLowerCase(), operation, state, contextQuality, at, at);
      return id.toLowerCase();
    } catch (error) { throw sqliteError(error); }
  }

  createRequest({ id, turnId, routeClass, state = 'admitted', at = this.now().toISOString() }) {
    this.#writeGuard();
    uuid(id, 'requestId'); uuid(turnId, 'turnId'); timestamp(at);
    try {
      this.#database.prepare('INSERT INTO requests(id, turn_id, route_class, state, received_at) VALUES (?, ?, ?, ?, ?)')
        .run(id.toLowerCase(), turnId.toLowerCase(), routeClass, state, at);
      return id.toLowerCase();
    } catch (error) { throw sqliteError(error); }
  }

  getRequest(requestId) {
    uuid(requestId, 'requestId');
    return mapRow(this.#database.prepare('SELECT * FROM requests WHERE id=?').get(requestId.toLowerCase()));
  }

  // Single-request variant of the listRequestsForManagement operator projection (R2 batch 1):
  // same facts join and index-covered account/model lookups for the detail view.
  getRequestForManagement(requestId) {
    uuid(requestId, 'requestId');
    return mapRow(this.#database.prepare(`SELECT requests.*,
        facts.duration_ms AS duration_ms, facts.attempt_count AS attempt_count, facts.failure_class AS failure_class,
        facts.input_total AS input_total, facts.input_known AS input_known, facts.input_rows AS input_rows,
        facts.output_total AS output_total, facts.output_known AS output_known, facts.output_rows AS output_rows,
        facts.reasoning_total AS reasoning_total, facts.reasoning_known AS reasoning_known, facts.reasoning_rows AS reasoning_rows,
        facts.cached_total AS cached_total, facts.cached_known AS cached_known, facts.cached_rows AS cached_rows,
        facts.total_total AS total_total, facts.total_known AS total_known, facts.total_rows AS total_rows,
        (SELECT a.account_id FROM attempts a WHERE a.request_id=requests.id AND a.account_id IS NOT NULL ORDER BY a.ordinal DESC LIMIT 1) AS last_account_id,
        (SELECT count(DISTINCT a.account_id) FROM attempts a WHERE a.request_id=requests.id AND a.account_id IS NOT NULL) AS account_count,
        (SELECT u.model_id FROM usage_observations u WHERE u.request_id=requests.id AND u.model_id IS NOT NULL
          AND NOT EXISTS (SELECT 1 FROM usage_observations c WHERE c.correction_of_id=u.id)
          ORDER BY u.observed_at DESC, u.rowid DESC LIMIT 1) AS last_model_id,
        (SELECT count(DISTINCT u.model_id) FROM usage_observations u WHERE u.request_id=requests.id AND u.model_id IS NOT NULL
          AND NOT EXISTS (SELECT 1 FROM usage_observations c WHERE c.correction_of_id=u.id)) AS model_count
      FROM requests LEFT JOIN request_operational_facts facts ON facts.request_id=requests.id
      WHERE requests.id=?`).get(requestId.toLowerCase()));
  }

  // Latest uncorrected label-valued quota observation for an account (e.g. the provider
  // subscription tier from /user?include=subscription). Used as the plan fallback when the
  // OAuth id-token carried no plan claim.
  latestQuotaLabel(accountId, metric) {
    uuid(accountId, 'accountId');
    if (typeof metric !== 'string' || !metric) throw new StorageError('invalid-metric', 'quota metric is invalid');
    const row = this.#database.prepare(`SELECT label, quality FROM quota_observations q
      WHERE q.account_id=? AND q.metric=? AND q.label IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM quota_observations c WHERE c.correction_of_id=q.id)
      ORDER BY q.observed_at DESC LIMIT 1`).get(accountId.toLowerCase(), metric);
    return row ? Object.freeze({ label: row.label, quality: row.quality }) : null;
  }

  managementCollectionSnapshot(resource) {
    const tables = { requests: 'requests', sessions: 'conversations', migrations: 'migrations' };
    const table = tables[resource];
    if (!table) throw new StorageError('invalid-resource', 'management snapshot resource is invalid');
    return this.#database.prepare(`SELECT coalesce(max(rowid),0) AS value FROM ${table}`).get().value;
  }

  listRequestsForManagement({ snapshotRowid, afterReceivedAt = '', afterId = '', limit = 100, state = null, routeClass = null, search = null, observedFrom = null, observedTo = null, direction = 'asc', accountId = null } = {}) {
    if (!Number.isSafeInteger(snapshotRowid) || snapshotRowid < 0) throw new StorageError('invalid-snapshot', 'request snapshot is invalid'); boundedLimit(limit);
    if (afterReceivedAt !== '') timestamp(afterReceivedAt, 'afterReceivedAt');
    if (typeof afterId !== 'string' || (afterId && !UUID.test(afterId))) throw new StorageError('invalid-cursor', 'request cursor is invalid');
    if (!['asc', 'desc'].includes(direction)) throw new StorageError('invalid-sort', 'request sort direction is invalid');
    const operator = direction === 'asc' ? '>' : '<';
    const where = ['requests.rowid<=?', `(?='' OR requests.received_at${operator}? OR (requests.received_at=? AND requests.id${operator}?))`];
    const values = [snapshotRowid, afterReceivedAt, afterReceivedAt, afterReceivedAt, afterId.toLowerCase()];
    if (state !== null) { where.push('requests.state=?'); values.push(state); }
    if (routeClass !== null) { where.push('requests.route_class=?'); values.push(routeClass); }
    if (search !== null) { if (typeof search !== 'string' || !/^[0-9a-f-]{1,36}$/i.test(search)) throw new StorageError('invalid-search', 'request search is invalid'); where.push('requests.id LIKE ?'); values.push(`%${search.toLowerCase()}%`); }
    if (observedFrom !== null) { timestamp(observedFrom, 'observedFrom'); where.push('requests.received_at>=?'); values.push(observedFrom); }
    if (observedTo !== null) { timestamp(observedTo, 'observedTo'); where.push('requests.received_at<?'); values.push(observedTo); }
    if (accountId !== null) { uuid(accountId, 'accountId'); where.push('EXISTS (SELECT 1 FROM attempts management_attempt WHERE management_attempt.request_id=requests.id AND management_attempt.account_id=?)'); values.push(accountId.toLowerCase()); }
    values.push(limit);
    // Operator projection (R2 batch 1): duration/attempt/token rollups come from the bounded
    // request_operational_facts row; account/model come from index-covered correlated lookups
    // (attempts_request_idx, usage_request_idx) so the page stays a single statement — no N+1.
    // Corrected usage rows are excluded exactly like the facts rollup does.
    return Object.freeze(this.#database.prepare(`SELECT requests.*,
        facts.duration_ms AS duration_ms, facts.attempt_count AS attempt_count, facts.failure_class AS failure_class,
        facts.input_total AS input_total, facts.input_known AS input_known, facts.input_rows AS input_rows,
        facts.output_total AS output_total, facts.output_known AS output_known, facts.output_rows AS output_rows,
        facts.reasoning_total AS reasoning_total, facts.reasoning_known AS reasoning_known, facts.reasoning_rows AS reasoning_rows,
        facts.cached_total AS cached_total, facts.cached_known AS cached_known, facts.cached_rows AS cached_rows,
        facts.total_total AS total_total, facts.total_known AS total_known, facts.total_rows AS total_rows,
        (SELECT a.account_id FROM attempts a WHERE a.request_id=requests.id AND a.account_id IS NOT NULL ORDER BY a.ordinal DESC LIMIT 1) AS last_account_id,
        (SELECT count(DISTINCT a.account_id) FROM attempts a WHERE a.request_id=requests.id AND a.account_id IS NOT NULL) AS account_count,
        (SELECT u.model_id FROM usage_observations u WHERE u.request_id=requests.id AND u.model_id IS NOT NULL
          AND NOT EXISTS (SELECT 1 FROM usage_observations c WHERE c.correction_of_id=u.id)
          ORDER BY u.observed_at DESC, u.rowid DESC LIMIT 1) AS last_model_id,
        (SELECT count(DISTINCT u.model_id) FROM usage_observations u WHERE u.request_id=requests.id AND u.model_id IS NOT NULL
          AND NOT EXISTS (SELECT 1 FROM usage_observations c WHERE c.correction_of_id=u.id)) AS model_count
      FROM requests LEFT JOIN request_operational_facts facts ON facts.request_id=requests.id
      WHERE ${where.join(' AND ')}
      ORDER BY requests.received_at ${direction.toUpperCase()},requests.id ${direction.toUpperCase()} LIMIT ?`).all(...values).map(mapRow));
  }

  // Read-only snapshot boundary for multi-statement domain queries (M08 dashboard analytics):
  // WAL gives one consistent view across all statements inside the transaction while writers
  // on other connections keep appending; the caller receives exactly one snapshot.
  readSnapshot(operation) {
    if (this.#closed) throw new StorageError('storage-closed', 'storage is closed');
    // Reentrant: a nested readSnapshot joins the enclosing snapshot instead of issuing a
    // second BEGIN, so composed reads (M10 dashboard snapshot over M07+M08 queries) observe
    // exactly one consistent view.
    if (this.#snapshotDepth > 0) return operation(this);
    this.#snapshotDepth += 1;
    this.#database.exec('BEGIN');
    try {
      const result = operation(this);
      if (result && typeof result.then === 'function') throw new StorageError('async-transaction-forbidden', 'storage transactions must be synchronous');
      this.#database.exec('COMMIT');
      return result;
    } catch (error) {
      try { this.#database.exec('ROLLBACK'); } catch {}
      throw sqliteError(error);
    } finally {
      this.#snapshotDepth -= 1;
    }
  }

  // M08-T03 dashboard operational analytics: set-returning aggregate queries. All window
  // filters are half-open [from,to) on canonical UTC ISO timestamps; bucket keys are ISO
  // day or day+hour prefixes so every bucket (including zero-activity buckets) can be
  // reconstructed by the caller. Duration is the terminal request duration in integer
  // milliseconds (julianday float rounded to the nearest millisecond, exact for
  // millisecond-precision ISO timestamps); rows with NULL completed_at or negative
  // (clock-skewed) durations are ineligible and surface through the terminal/eligible gap.
  #analyticsBucketKey(bucketSeconds, qualifier = '') {
    const column = `${qualifier}received_at`;
    if (bucketSeconds === 86_400) return `substr(${column},1,10)`;
    if (bucketSeconds === 21_600 || bucketSeconds === 3_600) return `substr(${column},1,13)`;
    throw new StorageError('invalid-analytics-query', 'analytics bucket size is invalid');
  }

  #analyticsWindow(from, to, bucketSeconds) {
    timestamp(from, 'from'); timestamp(to, 'to');
    if (!Number.isSafeInteger(bucketSeconds) || bucketSeconds < 1) throw new StorageError('invalid-analytics-query', 'analytics bucket input is invalid');
  }

  // One combined pass over the compact, transactionally maintained request facts: bucket
  // states, attempts, latency totals, and all token categories. This is the aggregate-miss
  // path measured by DSH-PERF-001; it does not join or retain total-row ledgers in memory.
  operationalRequestWindowStats({ from, to, bucketSeconds }) {
    this.#analyticsWindow(from, to, bucketSeconds);
    const key = this.#analyticsBucketKey(bucketSeconds);
    return Object.freeze(this.#database.prepare(`SELECT ${key} AS bucketKey, count(*) AS total,
        sum(state='completed') AS success, sum(state='failed') AS failed, sum(state='cancelled') AS cancelled,
        sum(state IN ('completed','cancelled','failed')) AS terminal,
        sum(duration_ms IS NOT NULL) AS eligible,coalesce(sum(duration_ms),0) AS total_ms,
        coalesce(sum(attempt_count),0) AS attempts,
        coalesce(sum(input_total),0) AS input_total,coalesce(sum(input_known),0) AS input_known,coalesce(sum(input_rows),0) AS input_rows,
        coalesce(sum(output_total),0) AS output_total,coalesce(sum(output_known),0) AS output_known,coalesce(sum(output_rows),0) AS output_rows,
        coalesce(sum(reasoning_total),0) AS reasoning_total,coalesce(sum(reasoning_known),0) AS reasoning_known,coalesce(sum(reasoning_rows),0) AS reasoning_rows,
        coalesce(sum(cached_total),0) AS cached_total,coalesce(sum(cached_known),0) AS cached_known,coalesce(sum(cached_rows),0) AS cached_rows,
        coalesce(sum(total_total),0) AS total_total,coalesce(sum(total_known),0) AS total_known,coalesce(sum(total_rows),0) AS total_rows
      FROM request_operational_facts WHERE received_at >= ? AND received_at < ? GROUP BY bucketKey`).all(from, to).map(mapRow));
  }

  // Attempt counts attributed to their logical request's bucket: retries and migrations add
  // attempts, never requests. The covering per-request count subquery keeps this index-only.
  operationalAttemptBuckets({ from, to, bucketSeconds }) {
    this.#analyticsWindow(from, to, bucketSeconds);
    const key = this.#analyticsBucketKey(bucketSeconds);
    return Object.freeze(this.#database.prepare(`SELECT ${key} AS bucketKey, sum(attempt_count) AS count
      FROM request_operational_facts WHERE received_at >= ? AND received_at < ? GROUP BY bucketKey`).all(from, to).map(mapRow));
  }

  operationalRequestCount({ from, to }) {
    timestamp(from, 'from'); timestamp(to, 'to');
    return this.#database.prepare('SELECT count(*) AS count FROM request_operational_facts WHERE received_at >= ? AND received_at < ?').get(from, to).count;
  }

  // One-based nearest-rank selection: rank ceil(p*N) over eligible durations, ascending.
  operationalLatencyAtRank({ from, to, rank }) {
    timestamp(from, 'from'); timestamp(to, 'to');
    if (!Number.isSafeInteger(rank) || rank < 1) throw new StorageError('invalid-analytics-query', 'latency rank is invalid');
    const row = this.#database.prepare(`SELECT duration_ms FROM request_operational_facts INDEXED BY request_operational_duration_idx
      WHERE duration_ms IS NOT NULL AND received_at >= ? AND received_at < ?
      ORDER BY duration_ms ASC,received_at ASC,request_id ASC LIMIT 1 OFFSET ?`).get(from, to, rank - 1);
    return row ? row.duration_ms : null;
  }

  // Normalized error class of a failed logical request: the failure class of its
  // highest-ordinal attempt that recorded one. Ties are ordered lexically ascending.
  operationalErrorClasses({ from, to }) {
    timestamp(from, 'from'); timestamp(to, 'to');
    return Object.freeze(this.#database.prepare(`SELECT failure_class AS failureClass,count(*) AS count
      FROM request_operational_facts
      WHERE state='failed' AND failure_class IS NOT NULL AND received_at >= ? AND received_at < ?
      GROUP BY failure_class ORDER BY count DESC,failure_class ASC LIMIT 1`).all(from, to).map(mapRow));
  }

  // Usage attributed to logical requests observed in the window. Corrections are applied by
  // subtracting superseded leaves (correction_of_id is UNIQUE, so each superseded row is
  // subtracted exactly once); corrections themselves are active leaves in the full pass.
  operationalTokenTotals({ from, to }) {
    timestamp(from, 'from'); timestamp(to, 'to');
    return Object.freeze(this.#database.prepare(`SELECT 'input' AS category,sum(input_total) AS total,sum(input_known) AS known,sum(input_rows) AS rows FROM request_operational_facts WHERE received_at>=? AND received_at<?
      UNION ALL SELECT 'output',sum(output_total),sum(output_known),sum(output_rows) FROM request_operational_facts WHERE received_at>=? AND received_at<?
      UNION ALL SELECT 'reasoning',sum(reasoning_total),sum(reasoning_known),sum(reasoning_rows) FROM request_operational_facts WHERE received_at>=? AND received_at<?
      UNION ALL SELECT 'cached',sum(cached_total),sum(cached_known),sum(cached_rows) FROM request_operational_facts WHERE received_at>=? AND received_at<?
      UNION ALL SELECT 'total',sum(total_total),sum(total_known),sum(total_rows) FROM request_operational_facts WHERE received_at>=? AND received_at<?`)
      .all(from, to, from, to, from, to, from, to, from, to).map(mapRow));
  }

  operationalEarliestRequestAt() {
    return this.#database.prepare('SELECT min(received_at) AS value FROM request_operational_facts').get().value ?? null;
  }

  // Cheap consistency watermark for the analytics aggregate cache: a monotonic mutation
  // counter covering every write through this store (state transitions included), plus the
  // append watermarks of every table the aggregates read (covering external append writers).
  operationalWatermarks() {
    const read = table => this.#database.prepare(`SELECT coalesce(max(rowid),0) AS value FROM ${table}`).get().value;
    return Object.freeze({
      mutationVersion: this.#mutationVersion,
      requests: read('requests'), attempts: read('attempts'), usageObservations: read('usage_observations'),
      conversations: read('conversations'), turns: read('turns'), bindings: read('bindings'),
    });
  }

  // Quota-scoped consistency watermark. Deliberately not operationalWatermarks(): that one
  // carries the store-wide mutation counter, which every proxied request bumps, so a quota
  // cache validated against it would miss on every read taken while the pool is busy — the
  // one moment the cache exists for. Quota state changes only when an observation is written
  // or retention removes one, and max(rowid)+count sees both.
  quotaWatermarks() {
    const observations = this.#database.prepare('SELECT coalesce(max(rowid),0) AS latest, count(*) AS count FROM quota_observations').get();
    const rollups = this.#database.prepare('SELECT coalesce(sum(compacted_count),0) AS compacted FROM quota_window_rollups').get();
    return Object.freeze({ latest: observations.latest, count: observations.count, compacted: rollups.compacted });
  }

  // Fixed M08-T03 active-session definition: active/draining binding or admitted/running turn,
  // with latest activity (conversation, binding, or turn update) inside [activityFrom,activityTo).
  operationalSessionCounts({ activityFrom, activityTo }) {
    timestamp(activityFrom, 'activityFrom'); timestamp(activityTo, 'activityTo');
    const counts = this.#database.prepare(`SELECT count(*) AS total,
      sum((binding_active=1 OR active_turn_count>0) AND latest_activity>=? AND latest_activity<?) AS active
      FROM session_operational_facts`).get(activityFrom, activityTo);
    return Object.freeze({ total: counts.total, active: counts.active ?? 0 });
  }

  // M08-T04 historical report distributions. Every query attributes by the logical request's
  // half-open [from,to) received_at window, counts each logical request once per attribution
  // key (DISTINCT request), and keeps unattributed rows (NULL keys) explicit for the caller.
  #reportWindow(from, to) { timestamp(from, 'from'); timestamp(to, 'to'); }

  // Distinct accounts that served at least one attempt on a request received in the window.
  operationalActiveAccounts({ from, to }) {
    this.#reportWindow(from, to);
    const row = this.#database.prepare(`SELECT count(DISTINCT a.account_id) AS count FROM attempts a
      JOIN requests r ON r.id=a.request_id
      WHERE a.account_id IS NOT NULL AND r.received_at>=? AND r.received_at<?`).get(from, to);
    return Object.freeze({ count: row.count });
  }

  // Request-account attributions: a request retried or migrated across accounts appears once
  // per serving account; requests without any attributed attempt keep a NULL account row.
  operationalAccountDistribution({ from, to }) {
    this.#reportWindow(from, to);
    return Object.freeze(this.#database.prepare(`SELECT a.account_id AS accountId,
        count(DISTINCT r.id) AS requests, count(a.request_id) AS attempts, coalesce(sum(a.state='failed'),0) AS failedAttempts
      FROM requests r LEFT JOIN attempts a INDEXED BY attempts_report_covering_idx ON a.request_id=r.id
      WHERE r.received_at>=? AND r.received_at<? GROUP BY a.account_id`).all(from, to).map(mapRow));
  }

  // Active usage correction leaves (superseded rows excluded) grouped by observed model.
  // Requests without any active usage leaf are not in this set; the caller combines them
  // with operationalUnattributedModelRequests into one explicit unattributed row.
  operationalModelDistribution({ from, to }) {
    this.#reportWindow(from, to);
    return Object.freeze(this.#database.prepare(`SELECT u.model_id AS modelId, count(DISTINCT u.request_id) AS requests,
        coalesce(sum(CASE WHEN u.category='input' THEN coalesce(u.token_count,0) ELSE 0 END),0) AS input,
        coalesce(sum(CASE WHEN u.category='output' THEN coalesce(u.token_count,0) ELSE 0 END),0) AS output,
        coalesce(sum(CASE WHEN u.category='reasoning' THEN coalesce(u.token_count,0) ELSE 0 END),0) AS reasoning,
        coalesce(sum(CASE WHEN u.category='cached' THEN coalesce(u.token_count,0) ELSE 0 END),0) AS cached,
        coalesce(sum(CASE WHEN u.category='total' THEN coalesce(u.token_count,0) ELSE 0 END),0) AS total
      FROM usage_observations u INDEXED BY usage_report_covering2_idx JOIN requests r ON r.id=u.request_id
      WHERE r.received_at>=? AND r.received_at<?
        AND NOT EXISTS (SELECT 1 FROM usage_observations c WHERE c.correction_of_id=u.id)
      GROUP BY u.model_id`).all(from, to).map(mapRow));
  }

  operationalUnattributedModelRequests({ from, to }) {
    this.#reportWindow(from, to);
    return this.#database.prepare(`SELECT count(*) AS count FROM requests r
      WHERE r.received_at>=? AND r.received_at<?
        AND NOT EXISTS (SELECT 1 FROM usage_observations u WHERE u.request_id=r.id
          AND NOT EXISTS (SELECT 1 FROM usage_observations c WHERE c.correction_of_id=u.id))`).get(from, to).count;
  }

  operationalSessionDistribution({ from, to }) {
    this.#reportWindow(from, to);
    return Object.freeze(this.#database.prepare(`SELECT t.conversation_id AS sessionId, count(*) AS requests,
        coalesce(sum(r.state='completed'),0) AS success, coalesce(sum(r.state='failed'),0) AS failed,
        coalesce(sum(r.state='cancelled'),0) AS cancelled
      FROM requests r INDEXED BY requests_report_covering2_idx JOIN turns t INDEXED BY turns_report_covering_idx ON t.id=r.turn_id
      WHERE r.received_at>=? AND r.received_at<? GROUP BY t.conversation_id`).all(from, to).map(mapRow));
  }

  operationalRouteClassDistribution({ from, to }) {
    this.#reportWindow(from, to);
    return Object.freeze(this.#database.prepare(`SELECT route_class AS routeClass, count(*) AS requests,
        coalesce(sum(state='completed'),0) AS success, coalesce(sum(state='failed'),0) AS failed,
        coalesce(sum(state='cancelled'),0) AS cancelled
      FROM requests WHERE received_at>=? AND received_at<? GROUP BY route_class`).all(from, to).map(mapRow));
  }

  createAttempt({ id, requestId, accountId = null, ordinal, state = 'started', outputBoundary = 'unknown', sideEffectState = 'unknown', at = this.now().toISOString() }) {
    this.#writeGuard();
    uuid(id, 'attemptId'); uuid(requestId, 'requestId'); if (accountId !== null) uuid(accountId, 'accountId'); timestamp(at);
    try {
      this.#database.prepare(`INSERT INTO attempts
        (id, request_id, account_id, ordinal, state, output_boundary, side_effect_state, started_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(id.toLowerCase(), requestId.toLowerCase(), accountId?.toLowerCase() ?? null, ordinal, state, outputBoundary, sideEffectState, at);
      return id.toLowerCase();
    } catch (error) { throw sqliteError(error); }
  }

  listAttemptsForRequest(requestId, { limit = 1000 } = {}) {
    uuid(requestId, 'requestId'); boundedLimit(limit);
    return Object.freeze(this.#database.prepare('SELECT * FROM attempts WHERE request_id=? ORDER BY ordinal,id LIMIT ?').all(requestId.toLowerCase(), limit).map(mapRow));
  }

  listConversationsForManagement({ snapshotRowid, snapshotAt, afterUpdatedAt = '', afterId = '', limit = 100, lifecycleState = null, accountId = null } = {}) {
    if (!Number.isSafeInteger(snapshotRowid) || snapshotRowid < 0) throw new StorageError('invalid-snapshot', 'conversation snapshot is invalid'); timestamp(snapshotAt, 'snapshotAt'); boundedLimit(limit);
    if (afterUpdatedAt !== '') timestamp(afterUpdatedAt, 'afterUpdatedAt');
    if (typeof afterId !== 'string' || (afterId && !UUID.test(afterId))) throw new StorageError('invalid-cursor', 'conversation cursor is invalid');
    const where = ['rowid<=?', 'updated_at<=?', "(?='' OR updated_at>? OR (updated_at=? AND id>?))"];
    const values = [snapshotRowid, snapshotAt, afterUpdatedAt, afterUpdatedAt, afterUpdatedAt, afterId.toLowerCase()];
    if (lifecycleState !== null) { where.push('lifecycle_state=?'); values.push(lifecycleState); }
    if (accountId !== null) { uuid(accountId, 'accountId'); where.push('EXISTS (SELECT 1 FROM bindings management_binding WHERE management_binding.conversation_id=conversations.id AND management_binding.account_id=?)'); values.push(accountId.toLowerCase()); }
    values.push(limit);
    return Object.freeze(this.#database.prepare(`SELECT * FROM conversations WHERE ${where.join(' AND ')} ORDER BY updated_at,id LIMIT ?`).all(...values).map(mapRow));
  }

  setCredentialReference({ accountId, generation, vaultReference, at = this.now().toISOString() }) {
    this.#writeGuard(); uuid(accountId, 'accountId'); timestamp(at);
    if (!Number.isSafeInteger(generation) || generation < 1) throw new StorageError('invalid-generation', 'credential generation is invalid');
    if (typeof vaultReference !== 'string' || !/^vault:[a-z0-9/_-]{1,200}$/i.test(vaultReference)) throw new StorageError('invalid-vault-reference', 'vault reference is invalid');
    try {
      this.#database.prepare(`INSERT INTO credential_references(account_id,generation,vault_reference,updated_at)
        VALUES (?,?,?,?) ON CONFLICT(account_id) DO UPDATE SET generation=excluded.generation,vault_reference=excluded.vault_reference,updated_at=excluded.updated_at
        WHERE excluded.generation > credential_references.generation`).run(accountId.toLowerCase(), generation, vaultReference, at);
      return mapRow(this.#database.prepare('SELECT * FROM credential_references WHERE account_id=?').get(accountId.toLowerCase()));
    } catch (error) { throw sqliteError(error); }
  }

  getCredentialEnvelope(accountId) {
    uuid(accountId, 'accountId');
    return mapRow(this.#database.prepare('SELECT * FROM credential_envelopes WHERE account_id=?').get(accountId.toLowerCase()));
  }

  listCredentialEnvelopes({ afterAccountId = '', limit = 1000 } = {}) {
    boundedLimit(limit);
    if (typeof afterAccountId !== 'string') throw new StorageError('invalid-cursor', 'credential envelope cursor is invalid');
    return Object.freeze(this.#database.prepare('SELECT * FROM credential_envelopes WHERE account_id>? ORDER BY account_id LIMIT ?').all(afterAccountId.toLowerCase(), limit).map(mapRow));
  }

  commitCredentialEnvelope({ accountId, expectedGeneration, keyVersion, nonce, ciphertext, authTag, at = this.now().toISOString() }) {
    this.#writeGuard();
    uuid(accountId, 'accountId'); timestamp(at);
    if (!Number.isSafeInteger(expectedGeneration) || expectedGeneration < 0) throw new StorageError('invalid-generation', 'expected credential generation is invalid');
    if (!Number.isSafeInteger(keyVersion) || keyVersion < 1) throw new StorageError('invalid-key-version', 'credential key version is invalid');
    envelopeBuffer(nonce, 'nonce', 12); envelopeBuffer(ciphertext, 'ciphertext'); envelopeBuffer(authTag, 'authTag', 16);
    return this.transaction(() => {
      const normalized = accountId.toLowerCase();
      const existing = this.#database.prepare('SELECT generation FROM credential_envelopes WHERE account_id=?').get(normalized);
      const reference = this.#database.prepare('SELECT generation FROM credential_references WHERE account_id=?').get(normalized);
      const nextGeneration = expectedGeneration + 1;
      if (expectedGeneration === 0) {
        if (existing || reference) throw new StorageError('compare-and-set-conflict', 'credential generation changed');
        this.#database.prepare('INSERT INTO credential_envelopes(account_id,generation,key_version,nonce,ciphertext,auth_tag,updated_at) VALUES (?,?,?,?,?,?,?)')
          .run(normalized, nextGeneration, keyVersion, nonce, ciphertext, authTag, at);
        this.#database.prepare('INSERT INTO credential_references(account_id,generation,vault_reference,updated_at) VALUES (?,?,?,?)')
          .run(normalized, nextGeneration, `vault:${normalized}`, at);
      } else {
        if (existing?.generation !== expectedGeneration || reference?.generation !== expectedGeneration) throw new StorageError('compare-and-set-conflict', 'credential generation changed');
        const envelopeResult = this.#database.prepare('UPDATE credential_envelopes SET generation=?,key_version=?,nonce=?,ciphertext=?,auth_tag=?,updated_at=? WHERE account_id=? AND generation=?')
          .run(nextGeneration, keyVersion, nonce, ciphertext, authTag, at, normalized, expectedGeneration);
        const referenceResult = this.#database.prepare('UPDATE credential_references SET generation=?,updated_at=? WHERE account_id=? AND generation=?')
          .run(nextGeneration, at, normalized, expectedGeneration);
        if (envelopeResult.changes !== 1 || referenceResult.changes !== 1) throw new StorageError('compare-and-set-conflict', 'credential generation changed');
      }
      return Object.freeze({ accountId: normalized, generation: nextGeneration, keyVersion, updatedAt: at });
    });
  }

  deleteCredentialEnvelope({ accountId, expectedGeneration }) {
    this.#writeGuard(); uuid(accountId, 'accountId');
    if (!Number.isSafeInteger(expectedGeneration) || expectedGeneration < 1) throw new StorageError('invalid-generation', 'expected credential generation is invalid');
    return this.transaction(() => {
      const normalized = accountId.toLowerCase();
      const envelopeResult = this.#database.prepare('DELETE FROM credential_envelopes WHERE account_id=? AND generation=?').run(normalized, expectedGeneration);
      const referenceResult = this.#database.prepare('DELETE FROM credential_references WHERE account_id=? AND generation=?').run(normalized, expectedGeneration);
      if (envelopeResult.changes !== 1 || referenceResult.changes !== 1) throw new StorageError('compare-and-set-conflict', 'credential generation changed');
      return Object.freeze({ accountId: normalized, deletedGeneration: expectedGeneration, ciphertextRemoved: true, cacheEffect: 'caller-must-invalidate', physicalErasure: 'not-claimed' });
    });
  }

  rotateCredentialEnvelopes({ expectedKeyVersion, newKeyVersion, expectedSettingVersion, envelopes, oauthTransactions = [], at = this.now().toISOString() }) {
    this.#writeGuard(); timestamp(at);
    if (!Number.isSafeInteger(expectedKeyVersion) || expectedKeyVersion < 1 || !Number.isSafeInteger(newKeyVersion) || newKeyVersion <= expectedKeyVersion) throw new StorageError('invalid-key-version', 'credential key rotation version is invalid');
    if (!Number.isSafeInteger(expectedSettingVersion) || expectedSettingVersion < 1 || !Array.isArray(envelopes)) throw new StorageError('credential-rotation-invalid', 'credential rotation input is invalid');
    const normalized = envelopes.map(item => {
      uuid(item.accountId, 'accountId');
      if (!Number.isSafeInteger(item.generation) || item.generation < 1) throw new StorageError('invalid-generation', 'credential generation is invalid');
      envelopeBuffer(item.nonce, 'nonce', 12); envelopeBuffer(item.ciphertext, 'ciphertext'); envelopeBuffer(item.authTag, 'authTag', 16);
      return { ...item, accountId: item.accountId.toLowerCase() };
    });
    if (new Set(normalized.map(item => item.accountId)).size !== normalized.length) throw new StorageError('credential-rotation-invalid', 'credential rotation contains duplicate accounts');
    const normalizedOAuth = oauthTransactions.map(item => {
      uuid(item.id, 'oauthTransactionId');
      if (!Number.isSafeInteger(item.version) || item.version < 1) throw new StorageError('invalid-version', 'OAuth transaction version is invalid');
      envelopeBuffer(item.nonce, 'nonce', 12); envelopeBuffer(item.ciphertext, 'ciphertext'); envelopeBuffer(item.authTag, 'authTag', 16);
      return { ...item, id: item.id.toLowerCase() };
    });
    return this.transaction(() => {
      const currentRows = this.#database.prepare('SELECT account_id,generation,key_version FROM credential_envelopes ORDER BY account_id').all();
      if (currentRows.length !== normalized.length || currentRows.some((row, index) => row.account_id !== normalized[index]?.accountId || row.generation !== normalized[index]?.generation || row.key_version !== expectedKeyVersion)) {
        throw new StorageError('compare-and-set-conflict', 'credential set changed during key rotation');
      }
      const currentOAuth = this.#database.prepare('SELECT id,version,key_version FROM oauth_transactions ORDER BY id').all();
      if (currentOAuth.length !== normalizedOAuth.length || currentOAuth.some((row, index) => row.id !== normalizedOAuth[index]?.id || row.version !== normalizedOAuth[index]?.version || row.key_version !== expectedKeyVersion)) throw new StorageError('compare-and-set-conflict', 'OAuth transaction set changed during key rotation');
      for (const item of normalized) {
        const result = this.#database.prepare('UPDATE credential_envelopes SET key_version=?,nonce=?,ciphertext=?,auth_tag=?,updated_at=? WHERE account_id=? AND generation=? AND key_version=?')
          .run(newKeyVersion, item.nonce, item.ciphertext, item.authTag, at, item.accountId, item.generation, expectedKeyVersion);
        if (result.changes !== 1) throw new StorageError('compare-and-set-conflict', 'credential set changed during key rotation');
      }
      for (const item of normalizedOAuth) {
        const result = this.#database.prepare('UPDATE oauth_transactions SET key_version=?,nonce=?,ciphertext=?,auth_tag=? WHERE id=? AND version=? AND key_version=?')
          .run(newKeyVersion, item.nonce, item.ciphertext, item.authTag, item.id, item.version, expectedKeyVersion);
        if (result.changes !== 1) throw new StorageError('compare-and-set-conflict', 'OAuth transaction set changed during key rotation');
      }
      this.setSetting('vault.active-key-version', { version: newKeyVersion }, { expectedVersion: expectedSettingVersion, at });
      return Object.freeze({ previousKeyVersion: expectedKeyVersion, keyVersion: newKeyVersion, rotatedCount: normalized.length, rotatedOAuthTransactionCount: normalizedOAuth.length });
    });
  }

  credentialEnvelopeCountForKey(keyVersion) {
    if (!Number.isSafeInteger(keyVersion) || keyVersion < 1) throw new StorageError('invalid-key-version', 'credential key version is invalid');
    return this.#database.prepare('SELECT count(*) AS count FROM credential_envelopes WHERE key_version=?').get(keyVersion).count;
  }

  createOAuthTransaction({ id, stateHash, redirectUriHash, keyVersion, nonce, ciphertext, authTag, createdAt, expiresAt }) {
    this.#writeGuard(); uuid(id, 'oauthTransactionId'); timestamp(createdAt, 'createdAt'); timestamp(expiresAt, 'expiresAt');
    if (!/^[0-9a-f]{64}$/.test(stateHash) || !/^[0-9a-f]{64}$/.test(redirectUriHash)) throw new StorageError('oauth-hash-invalid', 'OAuth transaction hashes are invalid');
    if (!Number.isSafeInteger(keyVersion) || keyVersion < 1) throw new StorageError('invalid-key-version', 'credential key version is invalid');
    envelopeBuffer(nonce, 'nonce', 12); envelopeBuffer(ciphertext, 'ciphertext'); envelopeBuffer(authTag, 'authTag', 16);
    try {
      this.#database.prepare(`INSERT INTO oauth_transactions
        (id,state_hash,redirect_uri_hash,status,key_version,nonce,ciphertext,auth_tag,created_at,expires_at,updated_at)
        VALUES (?,?,?,'pending',?,?,?,?,?,?,?)`)
        .run(id.toLowerCase(), stateHash, redirectUriHash, keyVersion, nonce, ciphertext, authTag, createdAt, expiresAt, createdAt);
      return this.getOAuthTransactionByStateHash(stateHash);
    } catch (error) { throw sqliteError(error); }
  }

  getOAuthTransactionByStateHash(stateHash) {
    if (!/^[0-9a-f]{64}$/.test(stateHash)) throw new StorageError('oauth-hash-invalid', 'OAuth state hash is invalid');
    return mapRow(this.#database.prepare('SELECT * FROM oauth_transactions WHERE state_hash=?').get(stateHash));
  }

  getOAuthTransaction(id) {
    uuid(id, 'oauthTransactionId');
    return mapRow(this.#database.prepare('SELECT * FROM oauth_transactions WHERE id=?').get(id.toLowerCase()));
  }

  listOAuthTransactions({ afterId = '', limit = 1000 } = {}) {
    boundedLimit(limit); if (typeof afterId !== 'string') throw new StorageError('invalid-cursor', 'OAuth transaction cursor is invalid');
    return Object.freeze(this.#database.prepare('SELECT * FROM oauth_transactions WHERE id>? ORDER BY id LIMIT ?').all(afterId.toLowerCase(), limit).map(mapRow));
  }

  oauthTransactionEnvelopeCountForKey(keyVersion) {
    if (!Number.isSafeInteger(keyVersion) || keyVersion < 1) throw new StorageError('invalid-key-version', 'credential key version is invalid');
    return this.#database.prepare('SELECT count(*) AS count FROM oauth_transactions WHERE key_version=?').get(keyVersion).count;
  }

  transitionOAuthTransaction({ id, expectedVersion, fromStatus, toStatus, at, consumedAt = null }) {
    this.#writeGuard(); uuid(id, 'oauthTransactionId'); timestamp(at); if (consumedAt !== null) timestamp(consumedAt, 'consumedAt');
    if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 1) throw new StorageError('invalid-version', 'expected version is invalid');
    try {
      const result = this.#database.prepare(`UPDATE oauth_transactions SET status=?,version=version+1,updated_at=?,consumed_at=?
        WHERE id=? AND version=? AND status=?`).run(toStatus, at, consumedAt, id.toLowerCase(), expectedVersion, fromStatus);
      if (result.changes !== 1) throw new StorageError('transition-conflict', 'OAuth transaction state changed');
      return mapRow(this.#database.prepare('SELECT * FROM oauth_transactions WHERE id=?').get(id.toLowerCase()));
    } catch (error) { throw sqliteError(error); }
  }

  expireOAuthTransactions(at = this.now().toISOString()) {
    this.#writeGuard(); timestamp(at);
    return this.#database.prepare(`UPDATE oauth_transactions SET status='expired',version=version+1,updated_at=?
      WHERE status='pending' AND expires_at<=?`).run(at, at).changes;
  }

  upsertAuthorizationMetadata({ accountId, expectedVersion = 0, profileSource, planClass = null, planSource, capabilities = [], capabilitiesSource, quality, freshnessState, observedAt, freshUntil = null, authorizedAt = null, refreshedAt = null, lastErrorClass = null, at = observedAt }) {
    this.#writeGuard(); uuid(accountId, 'accountId'); timestamp(observedAt, 'observedAt'); timestamp(at); for (const value of [freshUntil, authorizedAt, refreshedAt]) if (value !== null) timestamp(value);
    if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 0 || !Array.isArray(capabilities) || capabilities.some(value => typeof value !== 'string' || !/^[a-z0-9][a-z0-9._:-]{0,127}$/i.test(value))) throw new StorageError('authorization-metadata-invalid', 'authorization metadata is invalid');
    for (const value of [profileSource, planSource, capabilitiesSource]) if (typeof value !== 'string' || !/^[a-z0-9][a-z0-9._:-]{0,127}$/i.test(value)) throw new StorageError('authorization-metadata-invalid', 'authorization metadata source is invalid');
    const normalizedCapabilities = JSON.stringify([...new Set(capabilities)].sort());
    try {
      if (expectedVersion === 0) this.#database.prepare(`INSERT INTO account_authorization_metadata
        (account_id,profile_source,plan_class,plan_source,capabilities_json,capabilities_source,quality,freshness_state,observed_at,fresh_until,authorized_at,refreshed_at,last_error_class,updated_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(accountId.toLowerCase(), profileSource, planClass, planSource, normalizedCapabilities, capabilitiesSource, quality, freshnessState, observedAt, freshUntil, authorizedAt, refreshedAt, lastErrorClass, at);
      else {
        const result = this.#database.prepare(`UPDATE account_authorization_metadata SET profile_source=?,plan_class=?,plan_source=?,capabilities_json=?,capabilities_source=?,quality=?,freshness_state=?,observed_at=?,fresh_until=?,authorized_at=?,refreshed_at=?,last_error_class=?,version=version+1,updated_at=? WHERE account_id=? AND version=?`)
          .run(profileSource, planClass, planSource, normalizedCapabilities, capabilitiesSource, quality, freshnessState, observedAt, freshUntil, authorizedAt, refreshedAt, lastErrorClass, at, accountId.toLowerCase(), expectedVersion);
        if (result.changes !== 1) throw new StorageError('compare-and-set-conflict', 'authorization metadata version changed');
      }
      return this.getAuthorizationMetadata(accountId);
    } catch (error) { throw sqliteError(error); }
  }

  getAuthorizationMetadata(accountId) {
    uuid(accountId, 'accountId');
    const row = this.#database.prepare('SELECT * FROM account_authorization_metadata WHERE account_id=?').get(accountId.toLowerCase());
    return row ? Object.freeze({ ...row, capabilities: Object.freeze(JSON.parse(row.capabilities_json)) }) : null;
  }

  deleteAuthorizationMetadata(accountId) {
    this.#writeGuard(); uuid(accountId, 'accountId');
    return this.#database.prepare('DELETE FROM account_authorization_metadata WHERE account_id=?').run(accountId.toLowerCase()).changes;
  }

  commitOAuthAuthorization({ transactionId, expectedTransactionVersion, accountId, upstreamIdentityHash, expectedAccountVersion, preparedCredential, metadata, label = null, at }) {
    this.#writeGuard(); uuid(transactionId, 'oauthTransactionId'); uuid(accountId, 'accountId'); timestamp(at);
    if (!Number.isSafeInteger(expectedTransactionVersion) || expectedTransactionVersion < 1 || !Number.isSafeInteger(expectedAccountVersion) || expectedAccountVersion < 0) throw new StorageError('invalid-version', 'OAuth commit version is invalid');
    if (preparedCredential.accountId.toLowerCase() !== accountId.toLowerCase()) throw new StorageError('oauth-credential-account-mismatch', 'OAuth credential account does not match');
    return this.transaction(() => {
      const identityAccount = this.getAccountByUpstreamIdentityHash(upstreamIdentityHash);
      if (identityAccount && identityAccount.id !== accountId.toLowerCase()) throw new StorageError('oauth-identity-race', 'OAuth identity was concurrently registered');
      let account;
      if (expectedAccountVersion === 0) {
        if (identityAccount) throw new StorageError('oauth-identity-race', 'OAuth identity was concurrently registered');
        // Auto-populate the display label (e.g. the account email) on first
        // authorization only; reauthorization takes the update branch and never
        // overwrites an operator-set label.
        account = this.createAccount({ id: accountId, upstreamIdentityHash, label: typeof label === 'string' && label.length > 0 && label.length <= 200 ? label : null, authorizationState: 'authorized', healthState: 'healthy', at });
      } else {
        if (!identityAccount || identityAccount.version !== expectedAccountVersion) throw new StorageError('compare-and-set-conflict', 'account version changed');
        // Reauthorization backfills a missing label (accounts added before the
        // email-label feature) but never overwrites an operator-set label.
        const backfillLabel = identityAccount.label === null && typeof label === 'string' && label.length > 0 && label.length <= 200;
        // Authorizing a removed account is its documented recovery path ("add it
        // as a new account and authorize it") — identity dedup lands here, so the
        // commit must also re-admit it or the account stays invisible forever.
        const resurrect = identityAccount.administrative_state === 'removed' ? { administrativeState: 'enabled' } : {};
        account = this.updateAccount(accountId, expectedAccountVersion, { authorizationState: 'authorized', healthState: 'healthy', ...resurrect, ...(backfillLabel ? { label } : {}) }, at);
      }
      const normalized = accountId.toLowerCase(); const expectedGeneration = preparedCredential.expectedGeneration; const nextGeneration = expectedGeneration + 1;
      const existingEnvelope = this.#database.prepare('SELECT generation FROM credential_envelopes WHERE account_id=?').get(normalized);
      const existingReference = this.#database.prepare('SELECT generation FROM credential_references WHERE account_id=?').get(normalized);
      if (expectedGeneration === 0) {
        if (existingEnvelope || existingReference) throw new StorageError('compare-and-set-conflict', 'credential generation changed');
        this.#database.prepare('INSERT INTO credential_envelopes(account_id,generation,key_version,nonce,ciphertext,auth_tag,updated_at) VALUES (?,?,?,?,?,?,?)').run(normalized, nextGeneration, preparedCredential.keyVersion, preparedCredential.nonce, preparedCredential.ciphertext, preparedCredential.authTag, at);
        this.#database.prepare('INSERT INTO credential_references(account_id,generation,vault_reference,updated_at) VALUES (?,?,?,?)').run(normalized, nextGeneration, `vault:${normalized}`, at);
      } else {
        if (existingEnvelope?.generation !== expectedGeneration || existingReference?.generation !== expectedGeneration) throw new StorageError('compare-and-set-conflict', 'credential generation changed');
        this.#database.prepare('UPDATE credential_envelopes SET generation=?,key_version=?,nonce=?,ciphertext=?,auth_tag=?,updated_at=? WHERE account_id=? AND generation=?').run(nextGeneration, preparedCredential.keyVersion, preparedCredential.nonce, preparedCredential.ciphertext, preparedCredential.authTag, at, normalized, expectedGeneration);
        this.#database.prepare('UPDATE credential_references SET generation=?,updated_at=? WHERE account_id=? AND generation=?').run(nextGeneration, at, normalized, expectedGeneration);
      }
      const existingMetadata = this.getAuthorizationMetadata(accountId);
      const authorizationMetadata = this.upsertAuthorizationMetadata({ ...metadata, accountId, expectedVersion: existingMetadata?.version ?? 0, at });
      const transaction = this.transitionOAuthTransaction({ id: transactionId, expectedVersion: expectedTransactionVersion, fromStatus: 'exchanging', toStatus: 'consumed', at, consumedAt: at });
      return Object.freeze({ account, metadata: authorizationMetadata, transaction, credentialGeneration: nextGeneration });
    });
  }

  beginAccountRefresh({ id = crypto.randomUUID(), accountId, expectedAccountVersion, baseGeneration, at = this.now().toISOString() }) {
    this.#writeGuard(); uuid(id, 'refreshOperationId'); uuid(accountId, 'accountId'); timestamp(at);
    if (!Number.isSafeInteger(expectedAccountVersion) || expectedAccountVersion < 1 || !Number.isSafeInteger(baseGeneration) || baseGeneration < 1) throw new StorageError('refresh-operation-invalid', 'refresh operation input is invalid');
    return this.transaction(() => {
      const account = this.updateAccount(accountId, expectedAccountVersion, { authorizationState: 'refreshing' }, at);
      this.#database.prepare("INSERT INTO account_refresh_operations(id,account_id,base_generation,status,created_at,updated_at) VALUES (?,?,?,'refreshing',?,?)").run(id.toLowerCase(), accountId.toLowerCase(), baseGeneration, at, at);
      return Object.freeze({ operation: mapRow(this.#database.prepare('SELECT * FROM account_refresh_operations WHERE id=?').get(id.toLowerCase())), account });
    });
  }

  finalizeAccountRefresh({ id, expectedVersion, expectedAccountVersion, status, authorizationState, healthState, errorClass = null, at = this.now().toISOString() }) {
    this.#writeGuard(); uuid(id, 'refreshOperationId'); timestamp(at);
    if (!['committed', 'failed', 'rejected'].includes(status) || !Number.isSafeInteger(expectedVersion) || expectedVersion < 1) throw new StorageError('refresh-operation-invalid', 'refresh operation transition is invalid');
    return this.transaction(() => {
      const result = this.#database.prepare("UPDATE account_refresh_operations SET status=?,error_class=?,version=version+1,updated_at=?,completed_at=? WHERE id=? AND version=? AND status='refreshing'").run(status, errorClass, at, at, id.toLowerCase(), expectedVersion);
      if (result.changes !== 1) throw new StorageError('transition-conflict', 'refresh operation state changed');
      const operation = this.#database.prepare('SELECT * FROM account_refresh_operations WHERE id=?').get(id.toLowerCase());
      const account = this.updateAccount(operation.account_id, expectedAccountVersion, { authorizationState, healthState }, at);
      return Object.freeze({ operation: mapRow(operation), account });
    });
  }

  listActiveRefreshOperations({ limit = 1000 } = {}) {
    boundedLimit(limit); return Object.freeze(this.#database.prepare("SELECT * FROM account_refresh_operations WHERE status='refreshing' ORDER BY id LIMIT ?").all(limit).map(mapRow));
  }

  getRefreshOperation(id) { uuid(id, 'refreshOperationId'); return mapRow(this.#database.prepare('SELECT * FROM account_refresh_operations WHERE id=?').get(id.toLowerCase())); }

  claimSchedulerAdmission({ id = crypto.randomUUID(), requestKey, conversationId, selectedAccountId, pinnedAccountId = null, perAccountLimit, perAccountLimits = {}, globalLimit, maxQueued, deadlineAt, decision, at = this.now().toISOString(), faultInjector = null }) {
    this.#writeGuard(); uuid(id, 'admissionId'); uuid(conversationId, 'conversationId'); uuid(selectedAccountId, 'selectedAccountId'); timestamp(deadlineAt, 'deadlineAt'); timestamp(at);
    if (pinnedAccountId !== null) uuid(pinnedAccountId, 'pinnedAccountId');
    const hasEnvelope = decision && Array.isArray(decision.candidates) && Array.isArray(decision.exclusions);
    const evaluations = hasEnvelope ? [...decision.candidates, ...decision.exclusions] : decision?.evaluations;
    if (typeof requestKey !== 'string' || requestKey.length < 8 || requestKey.length > 256 || ![perAccountLimit, globalLimit, maxQueued].every(value => Number.isSafeInteger(value) && value >= 1) || !perAccountLimits || typeof perAccountLimits !== 'object' || Array.isArray(perAccountLimits) || Object.entries(perAccountLimits).some(([accountId, limit]) => !UUID.test(accountId) || !Number.isSafeInteger(limit) || limit < 1) || !decision || typeof decision.policyVersion !== 'string' || typeof decision.reasonCode !== 'string' || !Array.isArray(evaluations)) throw new StorageError('scheduler-admission-invalid', 'scheduler admission input is invalid');
    return this.transaction(() => {
      const replay = this.#database.prepare('SELECT * FROM scheduler_admissions WHERE request_key=?').get(requestKey);
      if (replay) { if (replay.conversation_id !== conversationId.toLowerCase()) throw new StorageError('idempotency-conflict', 'scheduler request key conflicts'); return Object.freeze({ admission: mapRow(replay), replayed: true, bindingCreated: false }); }
      const existingBinding = this.#database.prepare('SELECT * FROM bindings WHERE conversation_id=?').get(conversationId.toLowerCase()); let bindingCreated = false;
      // A released binding is a tombstone left by a cooldown migration; it no longer pins
      // the conversation, so serve via the freshly selected account without resurrecting it.
      const activeBinding = existingBinding && existingBinding.state !== 'released' ? existingBinding : null;
      // A pin (upstream session ownership) outranks the binding: the binding follows cooldown
      // migrations, upstream ownership does not, and a session-scoped route sent to the bound
      // account after a migration is answered 403 by upstream.
      const effectiveAccountId = pinnedAccountId?.toLowerCase() ?? activeBinding?.account_id ?? selectedAccountId.toLowerCase();
      const effectivePerAccountLimit = perAccountLimits[effectiveAccountId] ?? perAccountLimit;
      const account = this.getAccount(effectiveAccountId); if (!account || !['enabled', 'draining'].includes(account.administrative_state) || account.authorization_state !== 'authorized') throw new StorageError('scheduler-account-ineligible', 'bound or selected account is not eligible');
      const fault = point => { const result = faultInjector?.(point); if (result && typeof result.then === 'function') throw new StorageError('async-transaction-forbidden', 'scheduler transaction fault injector must be synchronous'); };
      if (!existingBinding) { this.bindConversation({ conversationId, accountId: effectiveAccountId, at }); bindingCreated = true; } fault('after-binding');
      const activeGlobal = this.#database.prepare("SELECT count(*) AS count FROM scheduler_admissions WHERE state='active'").get().count;
      const activeAccount = this.#database.prepare("SELECT count(*) AS count FROM scheduler_admissions WHERE state='active' AND account_id=?").get(effectiveAccountId).count;
      const queueCount = this.#database.prepare("SELECT count(*) AS count FROM scheduler_admissions WHERE state='queued'").get().count;
      const state = activeGlobal < globalLimit && activeAccount < effectivePerAccountLimit ? 'active' : 'queued';
      if (state === 'queued' && queueCount >= maxQueued) throw new StorageError('scheduler-overloaded', 'scheduler queue is full');
      this.#database.prepare('INSERT INTO scheduler_admissions(id,request_key,conversation_id,account_id,state,deadline_at,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)').run(id.toLowerCase(), requestKey, conversationId.toLowerCase(), effectiveAccountId, state, deadlineAt, at, at);
      fault('after-admission');
      const inputQuality = evaluations.some(item => item.capacityQuality !== 'authoritative' || item.capacityFreshness !== 'fresh') ? 'conditional' : evaluations.length ? 'known' : 'unknown';
      this.#database.prepare('INSERT INTO scheduler_decisions(admission_id,policy_version,selected_account_id,reason_code,candidate_count,excluded_count,input_quality,created_at) VALUES (?,?,?,?,?,?,?,?)').run(id.toLowerCase(), decision.policyVersion, effectiveAccountId, decision.reasonCode, evaluations.filter(item => item.included).length, evaluations.filter(item => !item.included).length, inputQuality, at);
      for (const item of evaluations) this.#database.prepare(`INSERT INTO scheduler_candidate_evaluations(admission_id,account_id,included,reasons_json,priority,configured_weight,effective_weight,capacity_class,capacity_quality,capacity_freshness,capacity_treatment,active_count,limit_count) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(id.toLowerCase(), item.accountId, item.included ? 1 : 0, JSON.stringify(item.reasons), item.priority, item.configuredWeight, item.effectiveWeight, item.capacityClass, item.capacityQuality, item.capacityFreshness, item.capacityTreatment, item.active, item.limit);
      if (hasEnvelope) {
        const envelope = { ...decision, selectedAccountId: effectiveAccountId };
        const envelopeJson = JSON.stringify(envelope);
        if (envelopeJson.length > 1048576) throw new StorageError('scheduler-admission-invalid', 'scheduler decision envelope is too large');
        this.#database.prepare('INSERT INTO scheduler_decision_envelopes(admission_id,envelope_version,envelope_json,created_at) VALUES (?,?,?,?)').run(id.toLowerCase(), 1, envelopeJson, at);
      }
      if (bindingCreated) this.#database.prepare(`INSERT INTO scheduler_service_state(account_id,service_count,updated_at) VALUES (?,1,?) ON CONFLICT(account_id) DO UPDATE SET service_count=service_count+1,updated_at=excluded.updated_at`).run(effectiveAccountId, at);
      fault('after-service-state');
      return Object.freeze({ admission: mapRow(this.#database.prepare('SELECT * FROM scheduler_admissions WHERE id=?').get(id.toLowerCase())), replayed: false, bindingCreated });
    });
  }

  completeSchedulerAdmission({ id, toState = 'released', at = this.now().toISOString() }) {
    this.#writeGuard(); uuid(id, 'admissionId'); timestamp(at); if (!['released', 'cancelled'].includes(toState)) throw new StorageError('scheduler-transition-invalid', 'scheduler admission transition is invalid');
    const result = this.#database.prepare(`UPDATE scheduler_admissions SET state=?,updated_at=?,completed_at=? WHERE id=? AND state IN ('active','queued')`).run(toState, at, at, id.toLowerCase());
    if (result.changes !== 1) throw new StorageError('transition-conflict', 'scheduler admission state changed'); return mapRow(this.#database.prepare('SELECT * FROM scheduler_admissions WHERE id=?').get(id.toLowerCase()));
  }

  promoteSchedulerQueue({ perAccountLimit, globalLimit, at = this.now().toISOString() }) {
    this.#writeGuard(); timestamp(at); if (![perAccountLimit, globalLimit].every(value => Number.isSafeInteger(value) && value >= 1)) throw new StorageError('scheduler-admission-invalid', 'scheduler limits are invalid');
    return this.transaction(() => {
      this.#database.prepare("UPDATE scheduler_admissions SET state='timed-out',updated_at=?,completed_at=? WHERE state='queued' AND deadline_at<=?").run(at, at, at);
      const promoted = [];
      for (const row of this.#database.prepare("SELECT * FROM scheduler_admissions WHERE state='queued' ORDER BY created_at,id").all()) {
        const global = this.#database.prepare("SELECT count(*) AS count FROM scheduler_admissions WHERE state='active'").get().count; if (global >= globalLimit) break;
        const account = this.#database.prepare("SELECT count(*) AS count FROM scheduler_admissions WHERE state='active' AND account_id=?").get(row.account_id).count;
        const recorded = this.#database.prepare(`SELECT d.policy_version,e.limit_count FROM scheduler_decisions d
          JOIN scheduler_candidate_evaluations e ON e.admission_id=d.admission_id AND e.account_id=? WHERE d.admission_id=?`).get(row.account_id, row.id);
        // Pool-policy admissions persist their effective selected-account limit in the
        // immutable evaluation row. Queue promotion keeps that admission snapshot even if
        // a later policy version changes the account's override. Legacy admissions retain
        // the caller-supplied runtime limit.
        const effectiveLimit = recorded?.policy_version.includes('|grok-pool-policy/v1/') && Number.isSafeInteger(recorded.limit_count)
          ? recorded.limit_count : perAccountLimit;
        if (account >= effectiveLimit) continue;
        this.#database.prepare("UPDATE scheduler_admissions SET state='active',updated_at=? WHERE id=? AND state='queued'").run(at, row.id); promoted.push(row.id);
      }
      return Object.freeze({ promoted: Object.freeze(promoted), timedOut: this.#database.prepare("SELECT count(*) AS count FROM scheduler_admissions WHERE state='timed-out' AND completed_at=?").get(at).count });
    });
  }

  getSchedulerAdmission(id) { uuid(id, 'admissionId'); return mapRow(this.#database.prepare('SELECT * FROM scheduler_admissions WHERE id=?').get(id.toLowerCase())); }
  getSchedulerAdmissionByRequestKey(requestKey) {
    if (typeof requestKey !== 'string' || requestKey.length < 8 || requestKey.length > 256) throw new StorageError('scheduler-admission-invalid', 'scheduler request key is invalid');
    return mapRow(this.#database.prepare('SELECT * FROM scheduler_admissions WHERE request_key=?').get(requestKey));
  }
  schedulerActiveCount(accountId) { uuid(accountId, 'accountId'); return this.#database.prepare("SELECT count(*) AS count FROM scheduler_admissions WHERE account_id=? AND state='active'").get(accountId.toLowerCase()).count; }
  getSchedulerDecision(admissionId) {
    uuid(admissionId, 'admissionId');
    const normalized = admissionId.toLowerCase();
    const decision = mapRow(this.#database.prepare('SELECT * FROM scheduler_decisions WHERE admission_id=?').get(normalized));
    if (!decision) return null;
    const evaluations = Object.freeze(this.#database.prepare('SELECT * FROM scheduler_candidate_evaluations WHERE admission_id=? ORDER BY account_id').all(normalized).map(row => Object.freeze({ ...row, reasons: Object.freeze(JSON.parse(row.reasons_json)) })));
    const envelope = mapRow(this.#database.prepare('SELECT * FROM scheduler_decision_envelopes WHERE admission_id=?').get(normalized));
    return Object.freeze({
      ...decision,
      evaluations,
      envelope_version: envelope?.envelope_version ?? null,
      envelope: envelope ? immutable(JSON.parse(envelope.envelope_json)) : null,
    });
  }
  getBinding(conversationId) { uuid(conversationId, 'conversationId'); return mapRow(this.#database.prepare('SELECT * FROM bindings WHERE conversation_id=?').get(conversationId.toLowerCase())); }

  // The account that owns this conversation's upstream session: the one that served its first
  // model turn, and therefore the one that created the `/sessions/{id}` resource upstream.
  // Upstream authorizes session-scoped auxiliary routes against that account and answers 403 for
  // any other, so the binding is NOT a valid substitute — a cooldown migration moves the binding
  // while upstream ownership stays put. Derived from the durable attempt history rather than a
  // dedicated column so no migration or second source of truth is needed; returns null once the
  // conversation's first turn falls outside retention, in which case callers fall back to the
  // binding (the pre-existing behavior).
  conversationUpstreamOwner(conversationId) {
    uuid(conversationId, 'conversationId');
    const row = this.#database.prepare(`SELECT a.account_id FROM attempts a
      JOIN requests r ON r.id=a.request_id JOIN turns t ON t.id=r.turn_id
      WHERE t.conversation_id=? AND r.route_class='model' AND a.account_id IS NOT NULL
      ORDER BY a.started_at, a.id LIMIT 1`).get(conversationId.toLowerCase());
    return row?.account_id ?? null;
  }
  listSchedulerServiceState() { return Object.freeze(this.#database.prepare('SELECT * FROM scheduler_service_state ORDER BY account_id').all().map(mapRow)); }

  // Pool policy history is immutable: every activation (including rollback) appends a new
  // version row and advances the single-row active pointer in the same transaction, so a
  // crash mid-activation leaves either the full prior state or the full new state.
  commitPoolPolicyActivation({ activationId = crypto.randomUUID(), policyJson, contentHash, sourcePolicyId = null, operation, actor, reason, expectedActivationSequence, auditId = crypto.randomUUID(), idempotencyKey = null, operationType = null, at = this.now().toISOString(), faultInjector = null }) {
    this.#writeGuard(); uuid(activationId, 'activationId'); uuid(auditId, 'auditId'); timestamp(at);
    if (typeof policyJson !== 'string' || policyJson.length < 2 || policyJson.length > 1048576 || !/^[0-9a-f]{64}$/.test(contentHash ?? '')) throw new StorageError('pool-policy-invalid', 'pool policy content is invalid');
    if (!['create', 'rollback'].includes(operation) || (operation === 'rollback' && typeof sourcePolicyId !== 'string')) throw new StorageError('pool-policy-invalid', 'pool policy operation is invalid');
    if (sourcePolicyId !== null && (typeof sourcePolicyId !== 'string' || !sourcePolicyId)) throw new StorageError('pool-policy-invalid', 'pool policy source is invalid');
    if (typeof actor !== 'string' || !actor || actor.length > 200 || typeof reason !== 'string' || !reason || reason.length > 500) throw new StorageError('pool-policy-invalid', 'pool policy actor or reason is invalid');
    if (!Number.isSafeInteger(expectedActivationSequence) || expectedActivationSequence < 0) throw new StorageError('pool-policy-invalid', 'pool policy expected activation sequence is invalid');
    if (idempotencyKey !== null && (typeof idempotencyKey !== 'string' || typeof operationType !== 'string' || !operationType)) throw new StorageError('pool-policy-invalid', 'pool policy idempotency input is invalid');
    return this.transaction(() => {
      const fault = point => { const result = faultInjector?.(point); if (result && typeof result.then === 'function') throw new StorageError('async-transaction-forbidden', 'pool policy fault injector must be synchronous'); };
      const state = this.#database.prepare("SELECT * FROM pool_policy_state WHERE id='active'").get();
      const currentSequence = state?.activation_sequence ?? 0;
      if (currentSequence !== expectedActivationSequence) throw new StorageError('compare-and-set-conflict', 'pool policy activation sequence changed');
      const revision = (this.#database.prepare('SELECT coalesce(max(revision),0) AS value FROM pool_policy_versions').get().value) + 1;
      const policyId = `r${revision}-${contentHash.slice(0, 24)}`;
      this.#database.prepare('INSERT INTO pool_policy_versions(policy_id,revision,policy_json,content_hash,source_policy_id,operation,actor,reason,created_at) VALUES (?,?,?,?,?,?,?,?,?)')
        .run(policyId, revision, policyJson, contentHash, sourcePolicyId, operation, actor, reason, at);
      fault('after-version');
      const activationSequence = currentSequence + 1;
      const pointer = this.#database.prepare("INSERT INTO pool_policy_state(id,policy_id,activation_sequence,updated_at) VALUES ('active',?,?,?) ON CONFLICT(id) DO UPDATE SET policy_id=excluded.policy_id,activation_sequence=excluded.activation_sequence,updated_at=excluded.updated_at WHERE pool_policy_state.activation_sequence=?")
        .run(policyId, activationSequence, at, expectedActivationSequence);
      if (pointer.changes !== 1) throw new StorageError('compare-and-set-conflict', 'pool policy activation sequence changed');
      fault('after-state');
      this.#database.prepare('INSERT INTO pool_policy_activations(activation_id,policy_id,policy_revision,activation_sequence,expected_activation_sequence,actor,reason,activated_at) VALUES (?,?,?,?,?,?,?,?)')
        .run(activationId.toLowerCase(), policyId, revision, activationSequence, expectedActivationSequence, actor, reason, at);
      fault('after-activation');
      this.appendAudit({ auditId, actorType: actor, action: operation === 'rollback' ? 'pool-policy.rollback' : 'pool-policy.activate', targetType: 'pool-policy', targetPseudonym: policyId, observedAt: at, payload: { revision, activationSequence, expectedActivationSequence, operation, sourcePolicyId } });
      fault('after-audit');
      let idempotency = null;
      if (idempotencyKey !== null) idempotency = this.recordIdempotency({ operationKey: idempotencyKey, operationType, resultReference: activationId.toLowerCase(), at });
      return Object.freeze({
        version: this.getPoolPolicyVersion(policyId),
        activation: mapRow(this.#database.prepare('SELECT * FROM pool_policy_activations WHERE activation_id=?').get(activationId.toLowerCase())),
        state: mapRow(this.#database.prepare("SELECT * FROM pool_policy_state WHERE id='active'").get()),
        idempotency,
      });
    });
  }

  getPoolPolicyVersion(policyId) {
    if (typeof policyId !== 'string' || !policyId || policyId.length > 128) throw new StorageError('pool-policy-invalid', 'pool policy identity is invalid');
    return mapRow(this.#database.prepare('SELECT * FROM pool_policy_versions WHERE policy_id=?').get(policyId));
  }

  getPoolPolicyVersionByRevision(revision) {
    if (!Number.isSafeInteger(revision) || revision < 1) throw new StorageError('pool-policy-invalid', 'pool policy revision is invalid');
    return mapRow(this.#database.prepare('SELECT * FROM pool_policy_versions WHERE revision=?').get(revision));
  }

  getPoolPolicyActivation(activationId) {
    uuid(activationId, 'activationId');
    return mapRow(this.#database.prepare('SELECT * FROM pool_policy_activations WHERE activation_id=?').get(activationId.toLowerCase()));
  }

  listPoolPolicyVersions({ limit = 100, afterRevision = 0 } = {}) {
    boundedLimit(limit);
    if (!Number.isSafeInteger(afterRevision) || afterRevision < 0) throw new StorageError('invalid-cursor', 'pool policy revision cursor is invalid');
    return Object.freeze(this.#database.prepare('SELECT * FROM pool_policy_versions WHERE revision>? ORDER BY revision LIMIT ?').all(afterRevision, limit).map(mapRow));
  }

  listPoolPolicyActivations({ limit = 100, afterSequence = 0 } = {}) {
    boundedLimit(limit);
    if (!Number.isSafeInteger(afterSequence) || afterSequence < 0) throw new StorageError('invalid-cursor', 'pool policy activation cursor is invalid');
    return Object.freeze(this.#database.prepare('SELECT * FROM pool_policy_activations WHERE activation_sequence>? ORDER BY activation_sequence LIMIT ?').all(afterSequence, limit).map(mapRow));
  }

  getActivePoolPolicy() {
    const row = this.#database.prepare("SELECT s.activation_sequence,s.updated_at AS pointer_updated_at,a.activated_at AS activated_at,v.* FROM pool_policy_state s JOIN pool_policy_versions v ON v.policy_id=s.policy_id JOIN pool_policy_activations a ON a.activation_sequence=s.activation_sequence WHERE s.id='active'").get();
    return mapRow(row);
  }

  listSchedulerDecisions({ limit = 100, afterCreatedAt = '', afterAdmissionId = '' } = {}) {
    boundedLimit(limit);
    if (afterCreatedAt !== '') timestamp(afterCreatedAt, 'afterCreatedAt');
    if (typeof afterAdmissionId !== 'string' || (afterAdmissionId && !UUID.test(afterAdmissionId))) throw new StorageError('invalid-cursor', 'scheduler decision cursor is invalid');
    return Object.freeze(this.#database.prepare(`SELECT d.*,a.state AS admission_state,a.conversation_id FROM scheduler_decisions d JOIN scheduler_admissions a ON a.id=d.admission_id
      WHERE (?='' OR d.created_at>? OR (d.created_at=? AND d.admission_id>?)) ORDER BY d.created_at,d.admission_id LIMIT ?`)
      .all(afterCreatedAt, afterCreatedAt, afterCreatedAt, afterAdmissionId.toLowerCase(), limit).map(mapRow));
  }

  #decisionRange(from, to) {
    const clauses = []; const values = [];
    if (from !== null) { timestamp(from, 'observedFrom'); clauses.push('d.created_at>=?'); values.push(from); }
    if (to !== null) { timestamp(to, 'observedTo'); clauses.push('d.created_at<?'); values.push(to); }
    return { where: clauses.length ? ` WHERE ${clauses.join(' AND ')}` : '', values };
  }

  schedulerSelectionDistribution({ from = null, to = null } = {}) {
    const { where, values } = this.#decisionRange(from, to);
    return Object.freeze(this.#database.prepare(`SELECT d.selected_account_id AS account_id,count(*) AS selections FROM scheduler_decisions d${where} GROUP BY d.selected_account_id ORDER BY d.selected_account_id`).all(...values).map(mapRow));
  }

  schedulerDecisionReasonHistogram({ from = null, to = null } = {}) {
    const { where, values } = this.#decisionRange(from, to);
    return Object.freeze(this.#database.prepare(`SELECT d.reason_code AS reason_code,count(*) AS count FROM scheduler_decisions d${where} GROUP BY d.reason_code ORDER BY d.reason_code`).all(...values).map(mapRow));
  }

  schedulerDecisionPolicyHistogram({ from = null, to = null } = {}) {
    const { where, values } = this.#decisionRange(from, to);
    return Object.freeze(this.#database.prepare(`SELECT d.policy_version AS policy_version,count(*) AS count FROM scheduler_decisions d${where} GROUP BY d.policy_version ORDER BY d.policy_version`).all(...values).map(mapRow));
  }

  schedulerEvaluationHistograms({ from = null, to = null } = {}) {
    const { where, values } = this.#decisionRange(from, to);
    const capacity = this.#database.prepare(`SELECT e.capacity_treatment AS capacity_treatment,count(*) AS count FROM scheduler_candidate_evaluations e JOIN scheduler_decisions d ON d.admission_id=e.admission_id${where} GROUP BY e.capacity_treatment ORDER BY e.capacity_treatment`).all(...values);
    const exclusionReasons = {};
    for (const row of this.#database.prepare(`SELECT e.reasons_json AS reasons_json FROM scheduler_candidate_evaluations e JOIN scheduler_decisions d ON d.admission_id=e.admission_id${where.length ? `${where} AND` : ' WHERE'} e.included=0`).all(...values)) {
      for (const reason of JSON.parse(row.reasons_json)) exclusionReasons[reason] = (exclusionReasons[reason] ?? 0) + 1;
    }
    return Object.freeze({
      capacityTreatment: Object.freeze(capacity.map(mapRow)),
      exclusionReasons: Object.freeze(Object.fromEntries(Object.entries(exclusionReasons).sort(([a], [b]) => a.localeCompare(b)))),
    });
  }

  schedulerEvaluationLoad({ from = null, to = null } = {}) {
    const { where, values } = this.#decisionRange(from, to);
    const row = this.#database.prepare(`SELECT count(*) AS evaluations,coalesce(sum(e.active_count),0) AS active_sum,coalesce(max(e.active_count),0) AS maximum_active,
      coalesce(sum(CASE WHEN e.limit_count IS NOT NULL THEN 1 ELSE 0 END),0) AS finite_limit_evaluations,
      coalesce(sum(CASE WHEN e.limit_count IS NOT NULL AND e.active_count>=e.limit_count THEN 1 ELSE 0 END),0) AS at_or_over_limit_evaluations
      FROM scheduler_candidate_evaluations e JOIN scheduler_decisions d ON d.admission_id=e.admission_id${where}`).get(...values);
    return Object.freeze({
      evaluations: row.evaluations,
      activeSum: row.active_sum,
      maximumActive: row.maximum_active,
      finiteLimitEvaluations: row.finite_limit_evaluations,
      atOrOverLimitEvaluations: row.at_or_over_limit_evaluations,
    });
  }

  schedulerAdmissionStateCounts({ from = null, to = null } = {}) {
    const { where, values } = this.#decisionRange(from, to);
    return Object.freeze(this.#database.prepare(`SELECT a.state,count(*) AS count FROM scheduler_admissions a JOIN scheduler_decisions d ON d.admission_id=a.id${where} GROUP BY a.state ORDER BY a.state`).all(...values).map(mapRow));
  }

  // Independent recounts used by decision-analytics reconciliation: every figure is computed
  // through a different query path than the aggregate it verifies.
  schedulerDecisionReconciliation({ from = null, to = null } = {}) {
    const { where, values } = this.#decisionRange(from, to);
    const decisions = this.#database.prepare(`SELECT count(*) AS decisions,coalesce(sum(d.candidate_count),0) AS candidates,coalesce(sum(d.excluded_count),0) AS excluded FROM scheduler_decisions d${where}`).get(...values);
    const evaluations = this.#database.prepare(`SELECT count(*) AS total,coalesce(sum(e.included),0) AS included FROM scheduler_candidate_evaluations e JOIN scheduler_decisions d ON d.admission_id=e.admission_id${where}`).get(...values);
    const load = this.#database.prepare(`SELECT count(*) AS evaluations,coalesce(sum(e.active_count),0) AS active_sum,coalesce(max(e.active_count),0) AS maximum_active,
      coalesce(sum(e.limit_count IS NOT NULL),0) AS finite_limit_evaluations,
      coalesce(sum(e.limit_count IS NOT NULL AND e.active_count>=e.limit_count),0) AS at_or_over_limit_evaluations
      FROM scheduler_candidate_evaluations e JOIN scheduler_decisions d ON d.admission_id=e.admission_id${where}`).get(...values);
    const exclusionReasons = this.#database.prepare(`SELECT count(*) AS occurrences FROM scheduler_candidate_evaluations e
      JOIN scheduler_decisions d ON d.admission_id=e.admission_id JOIN json_each(e.reasons_json) reason${where.length ? `${where} AND` : ' WHERE'} e.included=0`).get(...values);
    const selections = this.#database.prepare(`SELECT a.account_id AS account_id,count(*) AS selections FROM scheduler_admissions a JOIN scheduler_decisions d ON d.admission_id=a.id${where} GROUP BY a.account_id ORDER BY a.account_id`).all(...values);
    return Object.freeze({
      decisions: decisions.decisions, sumCandidates: decisions.candidates, sumExcluded: decisions.excluded,
      evaluations: evaluations.total, evaluationsIncluded: evaluations.included, evaluationsExcluded: evaluations.total - evaluations.included,
      loadEvaluations: load.evaluations, loadActiveSum: load.active_sum, loadMaximumActive: load.maximum_active,
      loadFiniteLimitEvaluations: load.finite_limit_evaluations, loadAtOrOverLimitEvaluations: load.at_or_over_limit_evaluations,
      exclusionReasonOccurrences: exclusionReasons.occurrences,
      selectionsByAdmissionAccount: Object.freeze(selections.map(mapRow)),
    });
  }

  getSchedulerHealth(accountId) { uuid(accountId, 'accountId'); return mapRow(this.#database.prepare('SELECT * FROM scheduler_health WHERE account_id=?').get(accountId.toLowerCase())); }
  // Cooldown auto-recovery: once the cooldown window has elapsed, an account whose only
  // block is a cooling/circuit-open scheduler-health row returns to healthy so it serves
  // again. Skips rows with an in-flight recovery probe (owned by the probe lifecycle).
  // A fresh authorization clears any transient scheduler cooldown so the re-authorized
  // account gets a clean slate (it re-cools on the next genuine failure).
  clearSchedulerCooldown(accountId, at = this.now().toISOString()) {
    this.#writeGuard(); uuid(accountId, 'accountId'); timestamp(at);
    return this.#database.prepare(`UPDATE scheduler_health
      SET state='healthy', consecutive_failures=0, cooldown_until=NULL, probe_in_flight=0, version=version+1, updated_at=?
      WHERE account_id=? AND state<>'healthy'`).run(at, accountId.toLowerCase()).changes;
  }

  recoverElapsedSchedulerCooldowns(at = this.now().toISOString(), exceptAccountId = null) {
    this.#writeGuard(); timestamp(at);
    if (exceptAccountId !== null) uuid(exceptAccountId, 'exceptAccountId');
    const except = exceptAccountId?.toLowerCase() ?? null;
    return this.#database.prepare(`UPDATE scheduler_health
      SET state='healthy', consecutive_failures=0, cooldown_until=NULL, probe_in_flight=0, version=version+1, updated_at=?
      WHERE state IN ('cooldown','circuit-open') AND probe_in_flight=0 AND cooldown_until IS NOT NULL AND cooldown_until<=? AND (? IS NULL OR account_id<>?)`)
      .run(at, at, except, except).changes;
  }
  setSchedulerHealth({ accountId, expectedVersion = 0, state, consecutiveFailures = 0, cooldownUntil = null, probeInFlight = false, at = this.now().toISOString() }) {
    this.#writeGuard(); uuid(accountId, 'accountId'); timestamp(at); if (cooldownUntil !== null) timestamp(cooldownUntil); if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 0 || !Number.isSafeInteger(consecutiveFailures) || consecutiveFailures < 0) throw new StorageError('scheduler-health-invalid', 'scheduler health input is invalid');
    try {
      if (expectedVersion === 0) this.#database.prepare('INSERT INTO scheduler_health(account_id,state,consecutive_failures,cooldown_until,probe_in_flight,updated_at) VALUES (?,?,?,?,?,?)').run(accountId.toLowerCase(), state, consecutiveFailures, cooldownUntil, probeInFlight ? 1 : 0, at);
      else { const result = this.#database.prepare('UPDATE scheduler_health SET state=?,consecutive_failures=?,cooldown_until=?,probe_in_flight=?,version=version+1,updated_at=? WHERE account_id=? AND version=?').run(state, consecutiveFailures, cooldownUntil, probeInFlight ? 1 : 0, at, accountId.toLowerCase(), expectedVersion); if (result.changes !== 1) throw new StorageError('compare-and-set-conflict', 'scheduler health version changed'); }
      return this.getSchedulerHealth(accountId);
    } catch (error) { throw sqliteError(error); }
  }

  updateConversation(conversationId, expectedVersion, { lifecycleState, contextQuality, ownershipQuality }, at = this.now().toISOString()) {
    this.#writeGuard(); uuid(conversationId, 'conversationId'); timestamp(at);
    if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 1) throw new StorageError('invalid-version', 'expected version is invalid');
    const current = this.#database.prepare('SELECT * FROM conversations WHERE id=?').get(conversationId.toLowerCase());
    if (!current) throw new StorageError('storage-reference-missing', 'conversation does not exist');
    try {
      const result = this.#database.prepare(`UPDATE conversations SET lifecycle_state=?,context_quality=?,ownership_quality=?,version=version+1,updated_at=?
        WHERE id=? AND version=?`).run(lifecycleState ?? current.lifecycle_state, contextQuality ?? current.context_quality, ownershipQuality ?? current.ownership_quality, at, conversationId.toLowerCase(), expectedVersion);
      if (result.changes !== 1) throw new StorageError('compare-and-set-conflict', 'conversation version changed');
      return mapRow(this.#database.prepare('SELECT * FROM conversations WHERE id=?').get(conversationId.toLowerCase()));
    } catch (error) { throw sqliteError(error); }
  }

  transitionTurn(turnId, fromState, toState, at = this.now().toISOString()) {
    this.#writeGuard(); uuid(turnId, 'turnId'); timestamp(at);
    try {
      const result = this.#database.prepare('UPDATE turns SET state=?,updated_at=? WHERE id=? AND state=?').run(toState, at, turnId.toLowerCase(), fromState);
      if (result.changes !== 1) throw new StorageError('transition-conflict', 'turn state changed or does not exist');
      return mapRow(this.#database.prepare('SELECT * FROM turns WHERE id=?').get(turnId.toLowerCase()));
    } catch (error) { throw sqliteError(error); }
  }

  transitionRequest(requestId, fromState, toState, at = this.now().toISOString()) {
    this.#writeGuard(); uuid(requestId, 'requestId'); timestamp(at);
    const completedAt = ['completed', 'cancelled', 'failed'].includes(toState) ? at : null;
    try {
      const result = this.#database.prepare('UPDATE requests SET state=?,completed_at=? WHERE id=? AND state=?').run(toState, completedAt, requestId.toLowerCase(), fromState);
      if (result.changes !== 1) throw new StorageError('transition-conflict', 'request state changed or does not exist');
      return mapRow(this.#database.prepare('SELECT * FROM requests WHERE id=?').get(requestId.toLowerCase()));
    } catch (error) { throw sqliteError(error); }
  }

  completeAttempt(attemptId, { fromState = 'started', state, failureClass = null, outputBoundary, sideEffectState, at = this.now().toISOString() }) {
    this.#writeGuard(); uuid(attemptId, 'attemptId'); timestamp(at);
    try {
      const result = this.#database.prepare(`UPDATE attempts SET state=?,failure_class=?,output_boundary=?,side_effect_state=?,completed_at=?
        WHERE id=? AND state=?`).run(state, failureClass, outputBoundary, sideEffectState, at, attemptId.toLowerCase(), fromState);
      if (result.changes !== 1) throw new StorageError('transition-conflict', 'attempt state changed or does not exist');
      return mapRow(this.#database.prepare('SELECT * FROM attempts WHERE id=?').get(attemptId.toLowerCase()));
    } catch (error) { throw sqliteError(error); }
  }

  recordQuotaObservation({
    id, sourceObservationId, accountId, conversationId = null, modelId = null, scope = 'account', metric,
    numericValue = null, unit, source, quality, freshnessState = 'unknown', freshUntil = null, resetAt = null,
    capacityClass = 'unknown', correctionOfId = null, observedAt,
    provider = null, periodKind = null, periodStart = null, label = null, sourceFetchId = null,
  }) {
    this.#writeGuard(); uuid(id, 'quotaObservationId'); uuid(accountId, 'accountId'); timestamp(observedAt, 'observedAt');
    if (conversationId !== null) uuid(conversationId, 'conversationId');
    if (correctionOfId !== null) uuid(correctionOfId, 'correctionOfId');
    if (freshUntil !== null) timestamp(freshUntil, 'freshUntil');
    if (resetAt !== null) timestamp(resetAt, 'resetAt');
    if (periodStart !== null) timestamp(periodStart, 'periodStart');
    if (modelId !== null && (typeof modelId !== 'string' || modelId.length > 200)) throw new StorageError('model-id-invalid', 'model identity is invalid');
    if (typeof sourceObservationId !== 'string' || sourceObservationId.length < 1 || sourceObservationId.length > 256) throw new StorageError('invalid-source-observation', 'source observation identity is invalid');
    for (const [value, field, maximum] of [[provider, 'provider', 100], [periodKind, 'periodKind', 100], [label, 'label', 200], [sourceFetchId, 'sourceFetchId', 256]]) {
      if (value !== null && (typeof value !== 'string' || value.length < 1 || value.length > maximum)) throw new StorageError('invalid-quota-window-field', `${field} is invalid`, { field });
    }
    if (quality === 'unknown' && numericValue !== null) throw new StorageError('unknown-value-conflict', 'unknown quota must not carry a numeric value');
    try {
      if (correctionOfId !== null) {
        const corrected = this.#database.prepare('SELECT * FROM quota_observations WHERE id=?').get(correctionOfId.toLowerCase());
        if (!corrected || corrected.account_id !== accountId.toLowerCase() || corrected.metric !== metric) throw new StorageError('correction-target-invalid', 'quota correction target does not match account and metric');
      }
      const existing = this.#database.prepare('SELECT * FROM quota_observations WHERE source_observation_id=?').get(sourceObservationId);
      if (existing) {
        const same = existing.account_id === accountId.toLowerCase() && existing.conversation_id === (conversationId?.toLowerCase() ?? null)
          && existing.model_id === modelId && existing.scope === scope && existing.metric === metric
          && existing.numeric_value === numericValue && existing.unit === unit && existing.source === source
          && existing.quality === quality && existing.freshness_state === freshnessState
          && existing.fresh_until === freshUntil && existing.reset_at === resetAt && existing.capacity_class === capacityClass
          && existing.correction_of_id === (correctionOfId?.toLowerCase() ?? null) && existing.observed_at === observedAt
          && existing.provider === provider && existing.period_kind === periodKind && existing.period_start === periodStart
          && existing.label === label && existing.source_fetch_id === sourceFetchId;
        if (!same) throw new StorageError('idempotency-conflict', 'quota observation identity has different semantics');
        return Object.freeze({ inserted: false, id: existing.id });
      }
      const result = this.#database.prepare(`INSERT INTO quota_observations
        (id,source_observation_id,account_id,conversation_id,model_id,scope,metric,numeric_value,unit,source,quality,freshness_state,fresh_until,reset_at,capacity_class,correction_of_id,observed_at,provider,period_kind,period_start,label,source_fetch_id)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
        .run(id.toLowerCase(), sourceObservationId, accountId.toLowerCase(), conversationId?.toLowerCase() ?? null, modelId, scope, metric, numericValue, unit, source, quality, freshnessState, freshUntil, resetAt, capacityClass, correctionOfId?.toLowerCase() ?? null, observedAt, provider, periodKind, periodStart, label, sourceFetchId);
      return Object.freeze({ inserted: result.changes === 1, id: id.toLowerCase() });
    } catch (error) { throw sqliteError(error); }
  }

  recordQuotaCollectionRun({
    id, runId, accountId, provider, collectionTrigger, route, attempt = 1, outcome,
    httpStatus = null, reason = null, unavailableFields = [], observedAt,
  }) {
    this.#writeGuard(); uuid(id, 'quotaCollectionRunId'); uuid(runId, 'runId'); uuid(accountId, 'accountId'); timestamp(observedAt, 'observedAt');
    const triggers = new Set(['authorization', 'periodic', 'management-refresh']);
    const outcomes = new Set(['ok', 'empty', 'authorization', 'unsupported', 'rate-limit-or-exhaustion', 'upstream-server', 'client-error', 'timeout', 'network-error', 'malformed']);
    if (!triggers.has(collectionTrigger)) throw new StorageError('invalid-collection-trigger', 'collection trigger is invalid');
    if (!outcomes.has(outcome)) throw new StorageError('invalid-collection-outcome', 'collection outcome is invalid');
    if (typeof provider !== 'string' || provider.length < 1 || provider.length > 100) throw new StorageError('invalid-quota-window-field', 'provider is invalid', { field: 'provider' });
    if (typeof route !== 'string' || route.length < 1 || route.length > 100) throw new StorageError('invalid-collection-route', 'collection route is invalid');
    if (!Number.isSafeInteger(attempt) || attempt < 1) throw new StorageError('invalid-collection-attempt', 'collection attempt is invalid');
    if (httpStatus !== null && (!Number.isSafeInteger(httpStatus) || httpStatus < 100 || httpStatus > 599)) throw new StorageError('invalid-collection-status', 'collection HTTP status is invalid');
    if (reason !== null && (typeof reason !== 'string' || reason.length > 200)) throw new StorageError('invalid-collection-reason', 'collection reason is invalid');
    try {
      this.#database.prepare(`INSERT INTO quota_collection_runs
        (id,run_id,account_id,provider,collection_trigger,route,attempt,outcome,http_status,reason,unavailable_fields_json,observed_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`)
        .run(id.toLowerCase(), runId.toLowerCase(), accountId.toLowerCase(), provider, collectionTrigger, route, attempt, outcome, httpStatus, reason, json(unavailableFields), observedAt);
      return Object.freeze({ inserted: true, id: id.toLowerCase() });
    } catch (error) { throw sqliteError(error); }
  }

  listQuotaCollectionRuns({ accountId = null, runId = null, afterId = '', limit = 1000 } = {}) {
    boundedLimit(limit);
    const clauses = ['id > ?'];
    const parameters = [afterId.toLowerCase()];
    if (accountId !== null) { uuid(accountId, 'accountId'); clauses.push('account_id=?'); parameters.push(accountId.toLowerCase()); }
    if (runId !== null) { uuid(runId, 'runId'); clauses.push('run_id=?'); parameters.push(runId.toLowerCase()); }
    return Object.freeze(this.#database.prepare(`SELECT * FROM quota_collection_runs WHERE ${clauses.join(' AND ')} ORDER BY id LIMIT ?`).all(...parameters, limit).map(mapRow));
  }

  recordUsageObservation({ id, sourceObservationId, attemptId, modelId = null, category, tokenCount = null, source, quality, freshnessState = 'unknown', correctionOfId = null, observedAt }) {
    this.#writeGuard(); uuid(id, 'usageObservationId'); uuid(attemptId, 'attemptId'); timestamp(observedAt, 'observedAt');
    if (correctionOfId !== null) uuid(correctionOfId, 'correctionOfId');
    if (modelId !== null && (typeof modelId !== 'string' || modelId.length > 200)) throw new StorageError('model-id-invalid', 'model identity is invalid');
    if (typeof sourceObservationId !== 'string' || sourceObservationId.length < 1 || sourceObservationId.length > 256) throw new StorageError('invalid-source-observation', 'source observation identity is invalid');
    if (quality === 'unknown' && tokenCount !== null) throw new StorageError('unknown-value-conflict', 'unknown usage must not carry a token count');
    try {
      const attribution = this.#database.prepare(`SELECT a.account_id,r.id AS request_id,t.conversation_id FROM attempts a
        JOIN requests r ON r.id=a.request_id JOIN turns t ON t.id=r.turn_id WHERE a.id=?`).get(attemptId.toLowerCase());
      if (!attribution?.account_id) throw new StorageError('usage-attribution-missing', 'usage attempt has no selected account');
      if (correctionOfId !== null) {
        const corrected = this.#database.prepare('SELECT * FROM usage_observations WHERE id=?').get(correctionOfId.toLowerCase());
        if (!corrected || corrected.attempt_id !== attemptId.toLowerCase() || corrected.category !== category) throw new StorageError('correction-target-invalid', 'usage correction target does not match attempt and category');
      }
      const existing = this.#database.prepare('SELECT * FROM usage_observations WHERE source_observation_id=? AND category=?').get(sourceObservationId, category);
      if (existing) {
        const same = existing.attempt_id === attemptId.toLowerCase() && existing.request_id === attribution.request_id
          && existing.account_id === attribution.account_id && existing.conversation_id === attribution.conversation_id
          && existing.model_id === modelId && existing.token_count === tokenCount && existing.source === source
          && existing.quality === quality && existing.freshness_state === freshnessState
          && existing.correction_of_id === (correctionOfId?.toLowerCase() ?? null) && existing.observed_at === observedAt;
        if (!same) throw new StorageError('idempotency-conflict', 'usage observation identity has different semantics');
        return Object.freeze({ inserted: false, id: existing.id });
      }
      const result = this.#database.prepare(`INSERT INTO usage_observations
        (id,source_observation_id,attempt_id,request_id,account_id,conversation_id,model_id,category,token_count,source,quality,freshness_state,correction_of_id,observed_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
        .run(id.toLowerCase(), sourceObservationId, attemptId.toLowerCase(), attribution.request_id, attribution.account_id, attribution.conversation_id, modelId, category, tokenCount, source, quality, freshnessState, correctionOfId?.toLowerCase() ?? null, observedAt);
      return Object.freeze({ inserted: result.changes === 1, id: id.toLowerCase() });
    } catch (error) { throw sqliteError(error); }
  }

  getQuotaObservation(id) {
    uuid(id, 'quotaObservationId');
    return mapRow(this.#database.prepare('SELECT * FROM quota_observations WHERE id=?').get(id.toLowerCase()));
  }

  getUsageObservation(id) {
    uuid(id, 'usageObservationId');
    return mapRow(this.#database.prepare('SELECT * FROM usage_observations WHERE id=?').get(id.toLowerCase()));
  }

  // The account snapshot only needs the newest surviving observation per
  // (scope, model, metric) — not the account's whole observation history, which
  // grows on every proxied request and cost one synchronous page read per 1000
  // rows to drag through JS.
  //
  // Distinct keys first, then one seek each: the key count is bounded by what the
  // provider reports (14 today) while the history is not, and each seek rides
  // quota_account_metric_idx instead of sorting the account's whole history the
  // way a PARTITION BY would. Ordering repeats what the JS reduction did —
  // observed_at, then id, descending. A key whose every row has been corrected
  // yields no pick and drops out, as it did before.
  latestQuotaObservationsPerMetric(accountId) {
    uuid(accountId, 'accountId');
    const id = accountId.toLowerCase();
    const keys = this.#database.prepare('SELECT DISTINCT scope, model_id, metric FROM quota_observations WHERE account_id=?').all(id);
    // The correction set is uncorrelated so it resolves once per seek instead of
    // once per candidate row, and it is left unscoped by account on purpose: that
    // reads straight off the correction_of_id unique index (nearly all NULL, so
    // the scan finds nothing and stops), whereas adding account_id sends SQLite
    // back to the table for every one of the account's rows. Same convention as
    // latestQuotaLabel. A correction filed against another account's observation
    // now hides it, which is what a correction is supposed to do.
    const pick = this.#database.prepare(`SELECT scope, model_id, metric, numeric_value, unit, source, quality,
        freshness_state, fresh_until, reset_at, capacity_class, observed_at
      FROM quota_observations q
      WHERE q.account_id=? AND q.scope=? AND coalesce(q.model_id,'')=? AND q.metric=?
        AND q.id NOT IN (SELECT c.correction_of_id FROM quota_observations c WHERE c.correction_of_id IS NOT NULL)
      ORDER BY q.observed_at DESC, q.id DESC LIMIT 1`);
    return Object.freeze(keys.map(key => pick.get(id, key.scope, key.model_id ?? '', key.metric)).filter(Boolean).map(mapRow));
  }

  // Companion aggregate for the account snapshot: token totals per category plus
  // the quality/freshness spread, grouped so the caller reduces a handful of rows
  // instead of every usage observation the account ever recorded. valued_count
  // separates "no numeric observation at all" (category total null) from a real
  // zero, which SUM alone cannot express.
  usageTotalsPerCategory(accountId) {
    uuid(accountId, 'accountId');
    const id = accountId.toLowerCase();
    return Object.freeze(this.#database.prepare(`SELECT u.category, u.quality, u.freshness_state,
        sum(u.token_count) AS token_total, count(*) AS observation_count,
        sum(CASE WHEN u.token_count IS NULL THEN 0 ELSE 1 END) AS valued_count
      FROM usage_observations u
      WHERE u.account_id=?
        AND u.id NOT IN (SELECT c.correction_of_id FROM usage_observations c WHERE c.correction_of_id IS NOT NULL)
      GROUP BY u.category, u.quality, u.freshness_state`).all(id).map(mapRow));
  }

  // Provider quota windows, reduced the same way: the window count is bounded by
  // how long the account has been collected (12 today) while the rows inside each
  // window are not (993–5010 and climbing). The window itself only needs its row
  // count and period kind, which one GROUP BY answers; period_kind never varies
  // within a window, so max() returns what the JS "first non-null" scan returned.
  // observation_count adds back what retention compacted away (quota_window_rollups): the
  // window's sample count is an operator-facing number about how often the cycle was
  // observed, not about how many rows survive. The join is one row per window at most, so
  // it cannot fan the GROUP BY out; max() reads it because it is constant within the group.
  quotaWindowSummaries(accountId, provider) {
    uuid(accountId, 'accountId');
    return Object.freeze(this.#database.prepare(`SELECT q.period_start, q.reset_at,
        count(*) + coalesce(max(r.compacted_count),0) AS observation_count,
        max(q.period_kind) AS period_kind
      FROM quota_observations q
      LEFT JOIN quota_window_rollups r ON r.account_id=q.account_id AND r.provider=q.provider
        AND r.period_start=q.period_start AND r.reset_key=coalesce(q.reset_at,'')
      WHERE q.account_id=? AND q.provider=? AND q.period_start IS NOT NULL
        AND q.id NOT IN (SELECT correction_of_id FROM quota_observations WHERE correction_of_id IS NOT NULL)
      GROUP BY q.period_start, q.reset_at`).all(accountId.toLowerCase(), provider).map(mapRow));
  }

  // Newest surviving observation per (window, metric), and per metric alone for the
  // unwindowed rows the provider reports without a period. Same distinct-keys-then-
  // seek shape as latestQuotaObservationsPerMetric, and the same ordering the JS
  // reduction used — observed_at, then id, descending.
  latestQuotaPerWindowMetric(accountId, provider, { windowed = true } = {}) {
    uuid(accountId, 'accountId');
    const id = accountId.toLowerCase();
    const periodClause = windowed ? 'period_start IS NOT NULL' : 'period_start IS NULL';
    const keys = this.#database.prepare(`SELECT DISTINCT ${windowed ? 'period_start, reset_at, ' : ''}metric
      FROM quota_observations WHERE account_id=? AND provider=? AND ${periodClause}`).all(id, provider);
    const pick = this.#database.prepare(`SELECT id, metric, numeric_value, unit, label, source, quality, freshness_state,
        fresh_until, reset_at, capacity_class, observed_at, period_start, period_kind
      FROM quota_observations q
      WHERE q.account_id=? AND q.provider=? AND q.metric=? AND ${windowed
        ? 'q.period_start=? AND q.reset_at IS ?'
        : 'q.period_start IS NULL'}
        AND q.id NOT IN (SELECT c.correction_of_id FROM quota_observations c WHERE c.correction_of_id IS NOT NULL)
      ORDER BY q.observed_at DESC, q.id DESC LIMIT 1`);
    return Object.freeze(keys.map(key => (windowed
      ? pick.get(id, provider, key.metric, key.period_start, key.reset_at)
      : pick.get(id, provider, key.metric))).filter(Boolean).map(mapRow));
  }

  // A constant-rate projection reads four things off a metric's samples inside one
  // window — how many there are, the first, the last, and whether every one of them
  // was authoritative — so it asks for those rather than sorting every sample to
  // look at both ends. allAuthoritative holds for an empty range, as .every() did.
  quotaSampleBounds(accountId, provider, metric, periodStart) {
    uuid(accountId, 'accountId');
    const id = accountId.toLowerCase();
    const where = `FROM quota_observations q
      WHERE q.account_id=? AND q.provider=? AND q.metric=? AND q.period_start=? AND q.numeric_value IS NOT NULL
        AND q.id NOT IN (SELECT c.correction_of_id FROM quota_observations c WHERE c.correction_of_id IS NOT NULL)`;
    const parameters = [id, provider, metric, periodStart];
    const columns = 'q.id, q.numeric_value, q.observed_at';
    const bound = direction => mapRow(this.#database.prepare(`SELECT ${columns} ${where}
      ORDER BY q.observed_at ${direction}, q.id ${direction} LIMIT 1`).get(...parameters));
    const totals = this.#database.prepare(`SELECT count(*) AS value,
      sum(CASE WHEN q.quality<>'authoritative' THEN 1 ELSE 0 END) AS inexact ${where}`).get(...parameters);
    return Object.freeze({
      count: totals.value,
      allAuthoritative: (totals.inexact ?? 0) === 0,
      first: bound('ASC'),
      last: bound('DESC'),
    });
  }

  // Filters and ordering for the observation list endpoints, pushed down so the
  // caller stops reading both tables end to end and discarding most of what it
  // read. Same predicate the JS filter applied, same order its comparator
  // produced, and corrected rows drop out as they did.
  #activeObservationsOrdered(table, { accountId = null, conversationId = null, modelId = undefined, observedFrom = null, observedTo = null } = {}) {
    const clauses = [`o.id NOT IN (SELECT c.correction_of_id FROM ${table} c WHERE c.correction_of_id IS NOT NULL)`];
    const parameters = [];
    if (accountId !== null) { uuid(accountId, 'accountId'); clauses.push('o.account_id=?'); parameters.push(accountId.toLowerCase()); }
    if (conversationId !== null) { uuid(conversationId, 'conversationId'); clauses.push('o.conversation_id=?'); parameters.push(conversationId.toLowerCase()); }
    if (modelId !== undefined) { clauses.push(modelId === null ? 'o.model_id IS NULL' : 'o.model_id=?'); if (modelId !== null) parameters.push(modelId); }
    if (observedFrom !== null) { timestamp(observedFrom, 'observedFrom'); clauses.push('o.observed_at>=?'); parameters.push(observedFrom); }
    if (observedTo !== null) { timestamp(observedTo, 'observedTo'); clauses.push('o.observed_at<?'); parameters.push(observedTo); }
    return Object.freeze(this.#database.prepare(`SELECT o.* FROM ${table} o WHERE ${clauses.join(' AND ')}
      ORDER BY o.observed_at DESC, o.id DESC`).all(...parameters).map(mapRow));
  }

  listActiveUsageObservations(filters = {}) { return this.#activeObservationsOrdered('usage_observations', filters); }

  listActiveQuotaObservations(filters = {}) { return this.#activeObservationsOrdered('quota_observations', filters); }

  // Usage analytics grouped by every dimension the endpoint can ask for, plus the
  // category/quality/freshness that its per-group reduction needs. The caller
  // re-aggregates whichever subset it was asked for over a few thousand buckets
  // rather than over every observation ever recorded.
  usageAnalyticsBuckets({ accountId = null, conversationId = null, modelId = undefined, observedFrom = null, observedTo = null } = {}) {
    const clauses = ['u.id NOT IN (SELECT c.correction_of_id FROM usage_observations c WHERE c.correction_of_id IS NOT NULL)'];
    const parameters = [];
    if (accountId !== null) { uuid(accountId, 'accountId'); clauses.push('u.account_id=?'); parameters.push(accountId.toLowerCase()); }
    if (conversationId !== null) { uuid(conversationId, 'conversationId'); clauses.push('u.conversation_id=?'); parameters.push(conversationId.toLowerCase()); }
    if (modelId !== undefined) { clauses.push(modelId === null ? 'u.model_id IS NULL' : 'u.model_id=?'); if (modelId !== null) parameters.push(modelId); }
    if (observedFrom !== null) { timestamp(observedFrom, 'observedFrom'); clauses.push('u.observed_at>=?'); parameters.push(observedFrom); }
    if (observedTo !== null) { timestamp(observedTo, 'observedTo'); clauses.push('u.observed_at<?'); parameters.push(observedTo); }
    return Object.freeze(this.#database.prepare(`SELECT u.account_id, u.model_id, u.conversation_id, u.category, u.quality,
        u.freshness_state, count(*) AS observation_count,
        sum(CASE WHEN u.token_count IS NULL THEN 0 ELSE 1 END) AS known_count,
        sum(u.token_count) AS token_total
      FROM usage_observations u WHERE ${clauses.join(' AND ')}
      GROUP BY u.account_id, u.model_id, u.conversation_id, u.category, u.quality, u.freshness_state`).all(...parameters).map(mapRow));
  }

  listQuotaObservations({ accountId = null, conversationId = null, modelId = undefined, provider = undefined, periodKind = undefined, observedFrom = null, observedTo = null, afterId = '', limit = 1000 } = {}) {
    boundedLimit(limit);
    const clauses = ['id > ?'];
    const parameters = [afterId.toLowerCase()];
    if (accountId !== null) { uuid(accountId, 'accountId'); clauses.push('account_id=?'); parameters.push(accountId.toLowerCase()); }
    if (conversationId !== null) { uuid(conversationId, 'conversationId'); clauses.push('conversation_id=?'); parameters.push(conversationId.toLowerCase()); }
    if (modelId !== undefined) { clauses.push(modelId === null ? 'model_id IS NULL' : 'model_id=?'); if (modelId !== null) parameters.push(modelId); }
    if (provider !== undefined) { clauses.push(provider === null ? 'provider IS NULL' : 'provider=?'); if (provider !== null) parameters.push(provider); }
    if (periodKind !== undefined) { clauses.push(periodKind === null ? 'period_kind IS NULL' : 'period_kind=?'); if (periodKind !== null) parameters.push(periodKind); }
    if (observedFrom !== null) { timestamp(observedFrom, 'observedFrom'); clauses.push('observed_at>=?'); parameters.push(observedFrom); }
    if (observedTo !== null) { timestamp(observedTo, 'observedTo'); clauses.push('observed_at<?'); parameters.push(observedTo); }
    return Object.freeze(this.#database.prepare(`SELECT * FROM quota_observations WHERE ${clauses.join(' AND ')} ORDER BY id LIMIT ?`).all(...parameters, limit).map(mapRow));
  }

  listUsageObservations({ accountId = null, conversationId = null, requestId = null, attemptId = null, modelId = undefined, observedFrom = null, observedTo = null, afterId = '', limit = 1000 } = {}) {
    boundedLimit(limit);
    const clauses = ['id > ?'];
    const parameters = [afterId.toLowerCase()];
    for (const [value, field, column] of [[accountId, 'accountId', 'account_id'], [conversationId, 'conversationId', 'conversation_id'], [requestId, 'requestId', 'request_id'], [attemptId, 'attemptId', 'attempt_id']]) {
      if (value !== null) { uuid(value, field); clauses.push(`${column}=?`); parameters.push(value.toLowerCase()); }
    }
    if (modelId !== undefined) { clauses.push(modelId === null ? 'model_id IS NULL' : 'model_id=?'); if (modelId !== null) parameters.push(modelId); }
    if (observedFrom !== null) { timestamp(observedFrom, 'observedFrom'); clauses.push('observed_at>=?'); parameters.push(observedFrom); }
    if (observedTo !== null) { timestamp(observedTo, 'observedTo'); clauses.push('observed_at<?'); parameters.push(observedTo); }
    return Object.freeze(this.#database.prepare(`SELECT * FROM usage_observations WHERE ${clauses.join(' AND ')} ORDER BY id LIMIT ?`).all(...parameters, limit).map(mapRow));
  }

  recordDecision({ id, requestId = null, turnId = null, decisionType, policyVersion, outcome, reasonCode, inputQuality, at = this.now().toISOString() }) {
    this.#writeGuard(); uuid(id, 'decisionId'); if (requestId) uuid(requestId, 'requestId'); if (turnId) uuid(turnId, 'turnId'); timestamp(at);
    try {
      this.#database.prepare(`INSERT INTO decisions(id,request_id,turn_id,decision_type,policy_version,outcome,reason_code,input_quality,created_at)
        VALUES (?,?,?,?,?,?,?,?,?)`).run(id.toLowerCase(), requestId?.toLowerCase() ?? null, turnId?.toLowerCase() ?? null, decisionType, policyVersion, outcome, reasonCode, inputQuality, at);
      return id.toLowerCase();
    } catch (error) { throw sqliteError(error); }
  }

  createMigration({ id, conversationId, turnId = null, sourceAccountId, targetAccountId = null, state = 'proposed', reasonCode, contextQuality = 'unknown', ownershipQuality = 'unknown', at = this.now().toISOString() }) {
    this.#writeGuard(); uuid(id, 'migrationId'); uuid(conversationId, 'conversationId'); if (turnId) uuid(turnId, 'turnId'); uuid(sourceAccountId, 'sourceAccountId'); if (targetAccountId) uuid(targetAccountId, 'targetAccountId'); timestamp(at);
    try {
      this.#database.prepare(`INSERT INTO migrations
        (id,conversation_id,turn_id,source_account_id,target_account_id,state,reason_code,context_quality,ownership_quality,created_at,updated_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?)`).run(id.toLowerCase(), conversationId.toLowerCase(), turnId?.toLowerCase() ?? null, sourceAccountId.toLowerCase(), targetAccountId?.toLowerCase() ?? null, state, reasonCode, contextQuality, ownershipQuality, at, at);
      return mapRow(this.#database.prepare('SELECT * FROM migrations WHERE id=?').get(id.toLowerCase()));
    } catch (error) { throw sqliteError(error); }
  }

  updateMigration(migrationId, expectedVersion, { state, attemptCount, targetAccountId, reasonCode }, at = this.now().toISOString()) {
    this.#writeGuard(); uuid(migrationId, 'migrationId'); timestamp(at);
    const current = this.#database.prepare('SELECT * FROM migrations WHERE id=?').get(migrationId.toLowerCase());
    if (!current) throw new StorageError('storage-reference-missing', 'migration does not exist');
    if (targetAccountId !== undefined && targetAccountId !== null) uuid(targetAccountId, 'targetAccountId');
    try {
      const result = this.#database.prepare(`UPDATE migrations SET state=?,attempt_count=?,target_account_id=?,reason_code=?,version=version+1,updated_at=? WHERE id=? AND version=?`)
        .run(state ?? current.state, attemptCount ?? current.attempt_count, targetAccountId === undefined ? current.target_account_id : targetAccountId?.toLowerCase() ?? null, reasonCode ?? current.reason_code, at, migrationId.toLowerCase(), expectedVersion);
      if (result.changes !== 1) throw new StorageError('compare-and-set-conflict', 'migration version changed');
      return mapRow(this.#database.prepare('SELECT * FROM migrations WHERE id=?').get(migrationId.toLowerCase()));
    } catch (error) { throw sqliteError(error); }
  }

  proposeMigration(input) {
    const at = input.at ?? this.now().toISOString();
    return this.transaction(() => { const migration = this.createMigration({ ...input, state: 'proposed', at }); this.#database.prepare('INSERT INTO migration_transitions(transition_id,migration_id,from_state,to_state,reason_code,attempt_count,sequence,observed_at) VALUES (?,?,?,?,?,?,?,?)').run(crypto.randomUUID(), migration.id, null, 'proposed', migration.reason_code, 0, migration.version, at); this.#database.prepare('INSERT INTO session_migration_links(conversation_id,migration_id,linked_at) VALUES (?,?,?)').run(migration.conversation_id, migration.id, at); return migration; });
  }

  transitionMigration({ migrationId, expectedVersion, fromState, toState, reasonCode, incrementAttempt = false, at = this.now().toISOString() }) {
    this.#writeGuard(); uuid(migrationId, 'migrationId'); timestamp(at);
    const allowed = { proposed: new Set(['eligible', 'failed', 'manual-action']), eligible: new Set(['reconstructing', 'failed', 'manual-action']), reconstructing: new Set(['ready', 'eligible', 'failed', 'manual-action']), ready: new Set(['committed', 'failed', 'manual-action']) };
    if (!allowed[fromState]?.has(toState)) throw new StorageError('migration-transition-invalid', 'migration transition is invalid');
    return this.transaction(() => { const current = this.#database.prepare('SELECT * FROM migrations WHERE id=?').get(migrationId.toLowerCase()); if (!current || current.version !== expectedVersion || current.state !== fromState) throw new StorageError('transition-conflict', 'migration state changed'); const attemptCount = current.attempt_count + (incrementAttempt ? 1 : 0); const migration = this.updateMigration(migrationId, expectedVersion, { state: toState, attemptCount, reasonCode }, at); this.#database.prepare('INSERT INTO migration_transitions(transition_id,migration_id,from_state,to_state,reason_code,attempt_count,sequence,observed_at) VALUES (?,?,?,?,?,?,?,?)').run(crypto.randomUUID(), migration.id, fromState, toState, reasonCode, attemptCount, migration.version, at); return migration; });
  }

  commitMigrationBinding({ migrationId, expectedMigrationVersion, expectedBindingVersion, reasonCode = 'migration-committed', at = this.now().toISOString(), faultInjector = null }) {
    this.#writeGuard(); uuid(migrationId, 'migrationId'); timestamp(at);
    return this.transaction(() => {
      const migration = this.#database.prepare('SELECT * FROM migrations WHERE id=?').get(migrationId.toLowerCase()); if (!migration || migration.version !== expectedMigrationVersion || migration.state !== 'ready' || !migration.target_account_id) throw new StorageError('transition-conflict', 'migration is not ready');
      if (this.#database.prepare("SELECT 1 FROM turns WHERE conversation_id=? AND state IN ('admitted','running')").get(migration.conversation_id)) throw new StorageError('conversation-turn-active', 'conversation has an active turn');
      const binding = this.getBinding(migration.conversation_id); if (!binding || binding.version !== expectedBindingVersion || binding.account_id !== migration.source_account_id) throw new StorageError('migration-source-binding-conflict', 'source binding changed');
      const fault = point => { const result = faultInjector?.(point); if (result && typeof result.then === 'function') throw new StorageError('async-transaction-forbidden', 'migration fault injector must be synchronous'); };
      const updatedBinding = this.bindConversation({ conversationId: migration.conversation_id, accountId: migration.target_account_id, expectedVersion: binding.version, state: 'active', at }); fault('after-binding');
      const committed = this.updateMigration(migration.id, migration.version, { state: 'committed', reasonCode }, at); fault('after-migration');
      this.#database.prepare('INSERT INTO migration_transitions(transition_id,migration_id,from_state,to_state,reason_code,attempt_count,sequence,observed_at) VALUES (?,?,?,?,?,?,?,?)').run(crypto.randomUUID(), migration.id, 'ready', 'committed', reasonCode, migration.attempt_count, committed.version, at); fault('after-history');
      return Object.freeze({ migration: committed, binding: updatedBinding });
    });
  }

  getMigration(migrationId) { uuid(migrationId, 'migrationId'); return mapRow(this.#database.prepare('SELECT * FROM migrations WHERE id=?').get(migrationId.toLowerCase())); }
  migrationHistory(migrationId) { uuid(migrationId, 'migrationId'); return Object.freeze(this.#database.prepare('SELECT * FROM migration_transitions WHERE migration_id=? ORDER BY sequence').all(migrationId.toLowerCase()).map(mapRow)); }
  listMigrationsForManagement({ snapshotRowid, snapshotAt, afterUpdatedAt = '', afterId = '', limit = 100, state = null } = {}) {
    if (!Number.isSafeInteger(snapshotRowid) || snapshotRowid < 0) throw new StorageError('invalid-snapshot', 'migration snapshot is invalid'); timestamp(snapshotAt, 'snapshotAt'); boundedLimit(limit);
    if (afterUpdatedAt !== '') timestamp(afterUpdatedAt, 'afterUpdatedAt');
    if (typeof afterId !== 'string' || (afterId && !UUID.test(afterId))) throw new StorageError('invalid-cursor', 'migration cursor is invalid');
    const where = ['rowid<=?', 'updated_at<=?', "(?='' OR updated_at>? OR (updated_at=? AND id>?))"];
    const values = [snapshotRowid, snapshotAt, afterUpdatedAt, afterUpdatedAt, afterUpdatedAt, afterId.toLowerCase()];
    if (state !== null) { where.push('state=?'); values.push(state); }
    values.push(limit);
    return Object.freeze(this.#database.prepare(`SELECT * FROM migrations WHERE ${where.join(' AND ')} ORDER BY updated_at,id LIMIT ?`).all(...values).map(mapRow));
  }
  listRecoverableMigrations({ limit = 1000 } = {}) { boundedLimit(limit); return Object.freeze(this.#database.prepare("SELECT * FROM migrations WHERE state IN ('proposed','eligible','reconstructing','ready') ORDER BY created_at,id LIMIT ?").all(limit).map(mapRow)); }

  ingestEvent({ eventId, eventType, requestId = null, turnId = null, attemptId = null, conversationId = null, causalEventId = null, sequence, observedAt, payload = {} }) {
    this.#writeGuard();
    eventIdentity(eventId, 'eventId');
    for (const [field, value] of Object.entries({ requestId, turnId, attemptId, conversationId })) if (value !== null) uuid(value, field);
    if (causalEventId !== null) eventIdentity(causalEventId, 'causalEventId');
    timestamp(observedAt, 'observedAt');
    if (!Number.isSafeInteger(sequence) || sequence < 0) throw new StorageError('invalid-sequence', 'event sequence is invalid');
    const payloadJson = json(payload);
    try {
      const normalized = {
        eventId: eventId.toLowerCase(), requestId: requestId?.toLowerCase() ?? null,
        turnId: turnId?.toLowerCase() ?? null, attemptId: attemptId?.toLowerCase() ?? null,
        conversationId: conversationId?.toLowerCase() ?? null, causalEventId: causalEventId?.toLowerCase() ?? null,
      };
      const existing = this.#database.prepare('SELECT * FROM events WHERE event_id=?').get(normalized.eventId);
      if (existing) {
        const same = existing.event_type === eventType && existing.request_id === normalized.requestId && existing.turn_id === normalized.turnId && existing.attempt_id === normalized.attemptId && existing.conversation_id === normalized.conversationId && existing.causal_event_id === normalized.causalEventId && existing.sequence === sequence && existing.observed_at === observedAt && existing.payload_json === payloadJson;
        if (!same) throw new StorageError('idempotency-conflict', 'event identity has different semantics');
        return Object.freeze({ inserted: false, eventId: normalized.eventId, cursor: existing.rowid ?? this.#database.prepare('SELECT rowid AS value FROM events WHERE event_id=?').get(normalized.eventId).value });
      }
      const result = this.#database.prepare(`INSERT INTO events
        (event_id,event_type,request_id,turn_id,attempt_id,conversation_id,causal_event_id,sequence,observed_at,payload_json)
        VALUES (?,?,?,?,?,?,?,?,?,?)`).run(normalized.eventId, eventType, normalized.requestId, normalized.turnId, normalized.attemptId, normalized.conversationId, normalized.causalEventId, sequence, observedAt, payloadJson);
      const cursor = this.#database.prepare('SELECT rowid AS event_cursor FROM events WHERE event_id=?').get(normalized.eventId).event_cursor;
      return Object.freeze({ inserted: result.changes === 1, eventId: normalized.eventId, cursor });
    } catch (error) { throw sqliteError(error); }
  }

  appendAudit({ auditId, actorType, action, targetType, targetPseudonym, observedAt, payload = {} }) {
    this.#writeGuard();
    uuid(auditId, 'auditId'); timestamp(observedAt, 'observedAt');
    const payloadJson = json(payload);
    try {
      this.#database.prepare('INSERT INTO audit_events(audit_id,actor_type,action,target_type,target_pseudonym,observed_at,payload_json) VALUES (?,?,?,?,?,?,?)')
        .run(auditId.toLowerCase(), actorType, action, targetType, targetPseudonym, observedAt, payloadJson);
      return auditId.toLowerCase();
    } catch (error) { throw sqliteError(error); }
  }

  listEvents({ requestId, limit = 100, afterSequence = -1 } = {}) {
    uuid(requestId, 'requestId'); boundedLimit(limit);
    if (!Number.isSafeInteger(afterSequence) || afterSequence < -1) throw new StorageError('invalid-cursor', 'event cursor is invalid');
    return Object.freeze(this.#database.prepare('SELECT * FROM events WHERE request_id=? AND sequence>? ORDER BY sequence,event_id LIMIT ?')
      .all(requestId.toLowerCase(), afterSequence, limit).map(mapRow));
  }

  listAudit({ targetType, targetPseudonym, limit = 100, afterAuditId = '' } = {}) {
    boundedLimit(limit);
    if (typeof targetType !== 'string' || typeof targetPseudonym !== 'string' || typeof afterAuditId !== 'string') throw new StorageError('invalid-audit-query', 'audit query is invalid');
    return Object.freeze(this.#database.prepare(`SELECT * FROM audit_events WHERE target_type=? AND target_pseudonym=? AND audit_id>?
      ORDER BY audit_id LIMIT ?`).all(targetType, targetPseudonym, afterAuditId.toLowerCase(), limit).map(mapRow));
  }

  listAuditForManagement({ limit = 100, afterObservedAt = '', afterAuditId = '', action = null, targetType = null, targetPseudonym = null } = {}) {
    boundedLimit(limit);
    if (afterObservedAt !== '') timestamp(afterObservedAt, 'afterObservedAt');
    if (afterAuditId && !UUID.test(afterAuditId)) throw new StorageError('invalid-cursor', 'audit cursor is invalid');
    const clauses = ["(?='' OR observed_at>? OR (observed_at=? AND audit_id>?))"];
    const values = [afterObservedAt, afterObservedAt, afterObservedAt, afterAuditId.toLowerCase()];
    for (const [value, column] of [[action, 'action'], [targetType, 'target_type']]) if (value !== null) { if (typeof value !== 'string' || value.length > 128) throw new StorageError('invalid-audit-query', 'audit filter is invalid'); clauses.push(`${column}=?`); values.push(value); }
    if (targetPseudonym !== null) { if (typeof targetPseudonym !== 'string' || !/^acct-[0-9a-f]{16}$/.test(targetPseudonym)) throw new StorageError('invalid-audit-query', 'audit account filter is invalid'); clauses.push('target_pseudonym=?'); values.push(targetPseudonym); }
    return Object.freeze(this.#database.prepare(`SELECT * FROM audit_events WHERE ${clauses.join(' AND ')} ORDER BY observed_at,audit_id LIMIT ?`).all(...values, limit).map(mapRow));
  }

  listEventsForManagementResume({ afterCursor = 0, limit = 1000 } = {}) {
    if (!Number.isSafeInteger(afterCursor) || afterCursor < 0) throw new StorageError('invalid-cursor', 'live cursor is invalid'); boundedLimit(limit);
    return Object.freeze(this.#database.prepare('SELECT rowid AS event_cursor,* FROM events WHERE rowid>? ORDER BY rowid LIMIT ?').all(afterCursor, limit).map(mapRow));
  }

  getAudit(auditId) {
    uuid(auditId, 'auditId');
    return mapRow(this.#database.prepare('SELECT * FROM audit_events WHERE audit_id=?').get(auditId.toLowerCase()));
  }

  hasAuditActionForTarget({ action, targetType, targetPseudonym }) {
    for (const [name, value] of Object.entries({ action, targetType, targetPseudonym })) if (typeof value !== 'string' || !value) throw new StorageError('audit-query-invalid', `audit ${name} is invalid`);
    return Boolean(this.#database.prepare('SELECT 1 AS found FROM audit_events WHERE action=? AND target_type=? AND target_pseudonym=? LIMIT 1').get(action, targetType, targetPseudonym));
  }

  countUnreleasedBindings(accountId) {
    uuid(accountId, 'accountId');
    return this.#database.prepare("SELECT count(*) AS count FROM bindings WHERE account_id=? AND state<>'released'").get(accountId.toLowerCase()).count;
  }

  listUnreleasedBindings(accountId) {
    uuid(accountId, 'accountId');
    return Object.freeze(this.#database.prepare("SELECT * FROM bindings WHERE account_id=? AND state<>'released' ORDER BY bound_at,conversation_id").all(accountId.toLowerCase()).map(mapRow));
  }

  listUnreleasedBindingsForManagement(accountId, { limit = 20 } = {}) {
    uuid(accountId, 'accountId'); boundedLimit(limit);
    return Object.freeze(this.#database.prepare("SELECT * FROM bindings WHERE account_id=? AND state<>'released' ORDER BY bound_at,conversation_id LIMIT ?").all(accountId.toLowerCase(), limit).map(mapRow));
  }

  accountBindingCounts(accountId) {
    uuid(accountId, 'accountId');
    const rows = this.#database.prepare('SELECT state, count(*) AS count FROM bindings WHERE account_id=? GROUP BY state').all(accountId.toLowerCase());
    const counts = { active: 0, draining: 0, migrationPending: 0, released: 0, total: 0 };
    for (const row of rows) {
      const key = row.state === 'migration-pending' ? 'migrationPending' : row.state;
      counts[key] = row.count; counts.total += row.count;
    }
    return Object.freeze(counts);
  }

  accountAttemptSummary(accountId, { failureLimit = 5 } = {}) {
    uuid(accountId, 'accountId');
    if (!Number.isSafeInteger(failureLimit) || failureLimit < 1 || failureLimit > 50) throw new StorageError('invalid-limit', 'failure limit is invalid');
    const totals = this.#database.prepare("SELECT count(DISTINCT request_id) AS requests, count(*) AS attempts, sum(CASE WHEN state='failed' THEN 1 ELSE 0 END) AS failed FROM attempts WHERE account_id=?").get(accountId.toLowerCase());
    const recentFailures = this.#database.prepare("SELECT * FROM attempts WHERE account_id=? AND state='failed' ORDER BY completed_at DESC, id DESC LIMIT ?").all(accountId.toLowerCase(), failureLimit).map(mapRow);
    return Object.freeze({
      requests: totals.requests, attempts: totals.attempts, failedAttempts: totals.failed ?? 0,
      recentFailures: Object.freeze(recentFailures),
    });
  }

  countAuditForTarget({ targetType, targetPseudonym }) {
    return this.#database.prepare('SELECT count(*) AS count FROM audit_events WHERE target_type=? AND target_pseudonym=?').get(targetType, targetPseudonym).count;
  }

  // Durable OAuth workflow -> authorized account linkage. The management callback audit
  // payload carries the opaque workflow handle, so the final account of a consumed
  // workflow can be resolved after restart without storing raw transaction state.
  latestOAuthCallbackAccount(workflowHandle) {
    const row = this.#database.prepare("SELECT payload_json FROM audit_events WHERE action='oauth.authorization-callback' AND json_extract(payload_json,'$.workflowId')=? ORDER BY observed_at DESC, audit_id DESC LIMIT 1").get(workflowHandle);
    if (!row) return null;
    try { return JSON.parse(row.payload_json).resource ?? null; } catch { return null; }
  }


  setSetting(key, value, { expectedVersion = null, at = this.now().toISOString() } = {}) {
    this.#writeGuard();
    if (typeof key !== 'string' || !/^[a-z][a-z0-9.-]{0,127}$/.test(key) || FORBIDDEN_KEY.test(key)) throw new StorageError('invalid-setting-key', 'setting key is invalid');
    const valueJson = json(value); timestamp(at);
    try {
      if (expectedVersion === null) {
        this.#database.prepare('INSERT INTO settings(key,value_json,updated_at) VALUES (?,?,?)').run(key, valueJson, at);
      } else {
        const result = this.#database.prepare('UPDATE settings SET value_json = ?, version = version + 1, updated_at = ? WHERE key = ? AND version = ?')
          .run(valueJson, at, key, expectedVersion);
        if (result.changes !== 1) throw new StorageError('compare-and-set-conflict', 'setting version changed');
      }
      return mapRow(this.#database.prepare('SELECT * FROM settings WHERE key = ?').get(key));
    } catch (error) { throw sqliteError(error); }
  }

  getSetting(key) {
    if (typeof key !== 'string' || !/^[a-z][a-z0-9.-]{0,127}$/.test(key) || FORBIDDEN_KEY.test(key)) throw new StorageError('invalid-setting-key', 'setting key is invalid');
    return mapRow(this.#database.prepare('SELECT * FROM settings WHERE key=?').get(key));
  }

  acquireEntityLease({ entityType, entityId, ownerId, expiresAt, expectedVersion = null }) {
    this.#writeGuard();
    for (const [field, value] of Object.entries({ entityType, entityId, ownerId })) if (typeof value !== 'string' || value.length < 1 || value.length > 128) throw new StorageError('invalid-lease-field', 'entity lease field is invalid', { field });
    timestamp(expiresAt, 'expiresAt');
    try {
      if (expectedVersion === null) this.#database.prepare('INSERT INTO entity_leases(entity_type,entity_id,owner_id,expires_at) VALUES (?,?,?,?)').run(entityType, entityId, ownerId, expiresAt);
      else {
        const result = this.#database.prepare('UPDATE entity_leases SET owner_id=?, expires_at=?, version=version+1 WHERE entity_type=? AND entity_id=? AND version=?')
          .run(ownerId, expiresAt, entityType, entityId, expectedVersion);
        if (result.changes !== 1) throw new StorageError('compare-and-set-conflict', 'entity lease version changed');
      }
      return mapRow(this.#database.prepare('SELECT * FROM entity_leases WHERE entity_type=? AND entity_id=?').get(entityType, entityId));
    } catch (error) { throw sqliteError(error); }
  }

  recordIdempotency({ operationKey, operationType, resultReference, at = this.now().toISOString() }) {
    this.#writeGuard();
    for (const [field, value] of Object.entries({ operationKey, operationType, resultReference })) if (typeof value !== 'string' || value.length < 1 || value.length > 256) throw new StorageError('invalid-idempotency-field', 'idempotency field is invalid', { field });
    timestamp(at);
    try {
      const existing = this.#database.prepare('SELECT * FROM idempotency_records WHERE operation_key = ?').get(operationKey);
      if (existing) {
        if (existing.operation_type !== operationType || existing.result_reference !== resultReference) throw new StorageError('idempotency-conflict', 'idempotency key was used for a different result');
        return Object.freeze({ inserted: false, record: mapRow(existing) });
      }
      this.#database.prepare('INSERT INTO idempotency_records(operation_key,operation_type,result_reference,created_at) VALUES (?,?,?,?)')
        .run(operationKey, operationType, resultReference, at);
      return Object.freeze({ inserted: true, record: mapRow(this.#database.prepare('SELECT * FROM idempotency_records WHERE operation_key=?').get(operationKey)) });
    } catch (error) { throw sqliteError(error); }
  }

  getIdempotency(operationKey) {
    if (typeof operationKey !== 'string' || operationKey.length < 1 || operationKey.length > 256) throw new StorageError('invalid-idempotency-field', 'idempotency field is invalid', { field: 'operationKey' });
    return mapRow(this.#database.prepare('SELECT * FROM idempotency_records WHERE operation_key=?').get(operationKey));
  }

  createQuerySnapshot({ snapshotId, filtersHash, createdAt, expiresAt }) {
    this.#writeGuard(); uuid(snapshotId, 'snapshotId'); timestamp(createdAt, 'createdAt'); timestamp(expiresAt, 'expiresAt');
    if (!/^[0-9a-f]{64}$/i.test(filtersHash)) throw new StorageError('filters-hash-invalid', 'filters hash is invalid');
    const maxEventRowid = this.#database.prepare('SELECT coalesce(max(rowid),0) AS value FROM events').get().value;
    try {
      this.#database.prepare('INSERT INTO query_snapshots(snapshot_id,max_event_rowid,filters_hash,created_at,expires_at) VALUES (?,?,?,?,?)')
        .run(snapshotId.toLowerCase(), maxEventRowid, filtersHash.toLowerCase(), createdAt, expiresAt);
      return mapRow(this.#database.prepare('SELECT * FROM query_snapshots WHERE snapshot_id=?').get(snapshotId.toLowerCase()));
    } catch (error) { throw sqliteError(error); }
  }

  getQuerySnapshot(snapshotId) {
    uuid(snapshotId, 'snapshotId');
    return mapRow(this.#database.prepare('SELECT * FROM query_snapshots WHERE snapshot_id=?').get(snapshotId.toLowerCase()));
  }

  queryEventsPage({ snapshotRowid, filters = {}, limit = 100, afterObservedAt = null, afterEventId = '' } = {}) {
    boundedLimit(limit);
    if (!Number.isSafeInteger(snapshotRowid) || snapshotRowid < 0) throw new StorageError('snapshot-invalid', 'snapshot row is invalid');
    const allowed = new Set(['eventTypes', 'requestId', 'conversationId', 'attemptId', 'producer', 'accountPseudonym', 'reasonCode', 'outcome', 'status', 'routeClass', 'path', 'model', 'quality', 'observedFrom', 'observedTo']);
    for (const key of Object.keys(filters)) if (!allowed.has(key)) throw new StorageError('filter-unsupported', 'event filter is unsupported', { field: key });
    const clauses = ['rowid <= ?'];
    const parameters = [snapshotRowid];
    if (afterObservedAt !== null) {
      timestamp(afterObservedAt, 'afterObservedAt');
      if (typeof afterEventId !== 'string') throw new StorageError('cursor-invalid', 'event cursor is invalid');
      clauses.push('(observed_at > ? OR (observed_at = ? AND event_id > ?))');
      parameters.push(afterObservedAt, afterObservedAt, afterEventId.toLowerCase());
    }
    if (filters.eventTypes !== undefined) {
      if (!Array.isArray(filters.eventTypes) || filters.eventTypes.length < 1 || filters.eventTypes.length > 100 || filters.eventTypes.some(value => typeof value !== 'string')) throw new StorageError('filter-invalid', 'event type filter is invalid');
      clauses.push(`event_type IN (${filters.eventTypes.map(() => '?').join(',')})`);
      parameters.push(...filters.eventTypes);
    }
    for (const [filter, column] of [['requestId', 'request_id'], ['conversationId', 'conversation_id'], ['attemptId', 'attempt_id']]) {
      if (filters[filter] !== undefined) { uuid(filters[filter], filter); clauses.push(`${column} = ?`); parameters.push(filters[filter].toLowerCase()); }
    }
    for (const [filter, jsonPath] of [['producer', '$.producer'], ['accountPseudonym', '$.accountPseudonym'], ['reasonCode', '$.data.reasonCode'], ['outcome', '$.data.outcome']]) {
      if (filters[filter] !== undefined) {
        if (typeof filters[filter] !== 'string' || filters[filter].length > 200) throw new StorageError('filter-invalid', 'event filter is invalid', { field: filter });
        clauses.push(`json_extract(payload_json, '${jsonPath}') = ?`); parameters.push(filters[filter]);
      }
    }
    for (const [filter, directPath, protocolPath] of [
      ['status', '$.data.status', '$.data.protocolData.status'], ['routeClass', '$.data.routeClass', '$.data.protocolData.routeClass'],
      ['path', '$.data.path', '$.data.protocolData.path'], ['model', '$.data.model', '$.data.protocolData.model'],
      ['quality', '$.data.quality', '$.data.protocolData.quality'],
    ]) {
      if (filters[filter] !== undefined) {
        if (!['string', 'number'].includes(typeof filters[filter])) throw new StorageError('filter-invalid', 'event filter is invalid', { field: filter });
        clauses.push(`coalesce(json_extract(payload_json, '${directPath}'),json_extract(payload_json, '${protocolPath}')) = ?`); parameters.push(filters[filter]);
      }
    }
    if (filters.observedFrom !== undefined) { timestamp(filters.observedFrom, 'observedFrom'); clauses.push('observed_at >= ?'); parameters.push(filters.observedFrom); }
    if (filters.observedTo !== undefined) { timestamp(filters.observedTo, 'observedTo'); clauses.push('observed_at < ?'); parameters.push(filters.observedTo); }
    return Object.freeze(this.#database.prepare(`SELECT rowid AS event_cursor,* FROM events WHERE ${clauses.join(' AND ')} ORDER BY observed_at,event_id LIMIT ?`)
      .all(...parameters, limit).map(mapRow));
  }

  runEventRetention({ runId, cutoffAt, executedAt, batchLimit = 1000 }) {
    this.#writeGuard(); uuid(runId, 'retentionRunId'); timestamp(cutoffAt, 'cutoffAt'); timestamp(executedAt, 'executedAt'); boundedLimit(batchLimit);
    return this.transaction(() => {
      this.#database.prepare('DELETE FROM query_snapshots WHERE expires_at <= ?').run(executedAt);
      const activeMax = this.#database.prepare('SELECT coalesce(max(max_event_rowid),0) AS value FROM query_snapshots WHERE expires_at > ?').get(executedAt).value;
      const considered = this.#database.prepare('SELECT count(*) AS count FROM events WHERE observed_at < ?').get(cutoffAt).count;
      const protectedCount = this.#database.prepare(`SELECT count(*) AS count FROM events e WHERE e.observed_at < ? AND (
        e.rowid <= ? OR e.event_type='audit.mutation' OR e.event_type='protocol.usage.observed' OR e.event_type LIKE 'accounting.%'
        OR EXISTS (SELECT 1 FROM events child WHERE child.causal_event_id=e.event_id))`).get(cutoffAt, activeMax).count;
      const candidates = this.#database.prepare(`SELECT e.rowid AS row_id FROM events e WHERE e.observed_at < ? AND e.rowid > ?
        AND e.event_type<>'audit.mutation' AND e.event_type<>'protocol.usage.observed' AND e.event_type NOT LIKE 'accounting.%'
        AND NOT EXISTS (SELECT 1 FROM events child WHERE child.causal_event_id=e.event_id)
        ORDER BY e.observed_at,e.event_id LIMIT ?`).all(cutoffAt, activeMax, batchLimit);
      if (candidates.length) this.#database.prepare(`DELETE FROM events WHERE rowid IN (${candidates.map(() => '?').join(',')})`).run(...candidates.map(row => row.row_id));
      this.#database.prepare('INSERT INTO retention_runs(run_id,cutoff_at,considered_count,deleted_count,protected_count,executed_at) VALUES (?,?,?,?,?,?)')
        .run(runId.toLowerCase(), cutoffAt, considered, candidates.length, protectedCount, executedAt);
      return Object.freeze({ runId: runId.toLowerCase(), considered, deleted: candidates.length, protected: protectedCount, activeSnapshotHighWater: activeMax });
    });
  }

  // Quota observations are collected on a timer, and the provider re-reports every billing
  // cycle it still remembers on every poll — so a cycle that closed months ago still gains
  // ~300 byte-identical rows a day per account, forever. That is the whole of the growth:
  // 47k rows in 20 days, of which the closed cycles held 1 distinct value per 1,671 rows.
  //
  // Compaction keeps, inside a closed window, exactly the rows the read paths select: the
  // newest per observation key (latestQuotaPerWindowMetric, latestQuotaObservationsPerMetric),
  // the newest labelled row per metric (latestQuotaLabel), and the newest per quality
  // (capacitySnapshot ranks by quality before recency). Everything else in that window is an
  // interior duplicate no read can distinguish, and it goes.
  //
  // The newest window per (account, provider) is never compacted, and neither is the newest
  // window that carries a reset — that pair is what quotaWindows calls `currentWindow`, and
  // projectSubscriptionCredit reads its individual samples through quotaSampleBounds. Window
  // age, not row age, decides: a closed cycle's rows are redundant no matter how recently the
  // provider re-sent them, which is exactly the growth that a row-age cutoff would miss.
  runQuotaRetention({ cutoffAt, executedAt, batchLimit = 5000, dryRun = false }) {
    timestamp(cutoffAt, 'cutoffAt'); timestamp(executedAt, 'executedAt');
    if (!Number.isSafeInteger(batchLimit) || batchLimit < 1 || batchLimit > 50_000) {
      throw new StorageError('invalid-limit', 'quota retention batch limit must be between 1 and 50000');
    }
    const windowKey = alias => `${alias}account_id||char(31)||coalesce(${alias}provider,'')||char(31)||${alias}period_start||char(31)||coalesce(${alias}reset_at,'')`;
    const newest = clause => `SELECT account_id||char(31)||coalesce(provider,'')||char(31)||max(period_start||char(31)||coalesce(reset_at,'')) AS window_key
      FROM quota_observations WHERE period_start IS NOT NULL${clause} GROUP BY account_id, coalesce(provider,'')`;
    const protectedWindows = this.#database.prepare(`${newest('')} UNION ${newest(' AND reset_at IS NOT NULL')}`).all().map(row => row.window_key);
    // Corrections and their targets are never candidates: the correction chain is the record
    // of what was withdrawn, and correction_of_id is a foreign key onto the row it replaces.
    const keep = `SELECT id FROM (SELECT id, row_number() OVER (PARTITION BY account_id, coalesce(provider,''), coalesce(period_start,''),
          coalesce(reset_at,''), scope, coalesce(model_id,''), metric ORDER BY observed_at DESC, id DESC) AS pick_rank
        FROM quota_observations WHERE correction_of_id IS NULL) WHERE pick_rank=1
      UNION SELECT id FROM (SELECT id, row_number() OVER (PARTITION BY account_id, metric ORDER BY observed_at DESC, id DESC) AS pick_rank
        FROM quota_observations WHERE correction_of_id IS NULL AND label IS NOT NULL) WHERE pick_rank=1
      UNION SELECT id FROM (SELECT id, row_number() OVER (PARTITION BY account_id, metric, quality ORDER BY observed_at DESC, id DESC) AS pick_rank
        FROM quota_observations WHERE correction_of_id IS NULL) WHERE pick_rank=1`;
    const candidates = this.#database.prepare(`SELECT q.id, q.account_id, coalesce(q.provider,'') AS provider_key,
        q.period_start, coalesce(q.reset_at,'') AS reset_key, q.observed_at
      FROM quota_observations q
      WHERE q.correction_of_id IS NULL
        AND NOT EXISTS (SELECT 1 FROM quota_observations c WHERE c.correction_of_id=q.id)
        AND ((q.period_start IS NOT NULL AND q.period_start < ?) OR (q.period_start IS NULL AND q.observed_at < ?))
        AND (q.period_start IS NULL OR (${windowKey('q.')}) NOT IN (${protectedWindows.map(() => '?').join(',') || "''"}))
        AND q.id NOT IN (${keep})
      ORDER BY q.observed_at, q.id LIMIT ?`).all(cutoffAt, cutoffAt, ...protectedWindows, batchLimit);
    const windows = new Map();
    for (const row of candidates) {
      if (row.period_start === null) continue;
      const key = `${row.account_id}${row.provider_key}${row.period_start}${row.reset_key}`;
      const window = windows.get(key) ?? { ...row, count: 0, through: '' };
      window.count += 1;
      if (row.observed_at > window.through) window.through = row.observed_at;
      windows.set(key, window);
    }
    const summary = Object.freeze({
      cutoffAt, executedAt, dryRun, deleted: candidates.length, windowsCompacted: windows.size,
      unwindowedDeleted: candidates.filter(row => row.period_start === null).length,
      remaining: this.#database.prepare('SELECT count(*) AS count FROM quota_observations').get().count - (dryRun ? 0 : candidates.length),
    });
    if (dryRun || !candidates.length) return summary;
    return this.transaction(() => {
      const rollup = this.#database.prepare(`INSERT INTO quota_window_rollups(account_id,provider,period_start,reset_key,compacted_count,compacted_through,updated_at)
        VALUES (?,?,?,?,?,?,?) ON CONFLICT(account_id,provider,period_start,reset_key) DO UPDATE SET
          compacted_count=compacted_count+excluded.compacted_count,
          compacted_through=max(compacted_through,excluded.compacted_through),
          updated_at=excluded.updated_at`);
      for (const window of windows.values()) {
        rollup.run(window.account_id, window.provider_key, window.period_start, window.reset_key, window.count, window.through, executedAt);
      }
      // Chunked so the statement stays inside SQLite's bound-parameter limit.
      for (let index = 0; index < candidates.length; index += 500) {
        const chunk = candidates.slice(index, index + 500);
        this.#database.prepare(`DELETE FROM quota_observations WHERE id IN (${chunk.map(() => '?').join(',')})`).run(...chunk.map(row => row.id));
      }
      return summary;
    });
  }

  quotaRetentionDiagnostics() {
    const observations = this.#database.prepare('SELECT count(*) AS count,min(observed_at) AS oldest,max(observed_at) AS newest FROM quota_observations').get();
    const rollups = this.#database.prepare('SELECT count(*) AS windows,coalesce(sum(compacted_count),0) AS compacted,max(updated_at) AS last_run FROM quota_window_rollups').get();
    return Object.freeze({
      observationCount: observations.count, oldestObservedAt: observations.oldest, newestObservedAt: observations.newest,
      compactedWindows: rollups.windows, compactedObservations: rollups.compacted, lastCompactionAt: rollups.last_run,
    });
  }

  eventDiagnostics() {
    const events = this.#database.prepare('SELECT count(*) AS count,min(observed_at) AS oldest,max(observed_at) AS newest,coalesce(max(rowid),0) AS latest_cursor FROM events').get();
    const audits = this.#database.prepare('SELECT count(*) AS count FROM audit_events').get().count;
    const snapshots = this.#database.prepare('SELECT count(*) AS count FROM query_snapshots').get().count;
    const retention = this.#database.prepare('SELECT coalesce(sum(deleted_count),0) AS deleted,count(*) AS runs FROM retention_runs').get();
    return Object.freeze({ eventCount: events.count, oldestObservedAt: events.oldest, newestObservedAt: events.newest, latestCursor: events.latest_cursor, auditCount: audits, activeSnapshotCount: snapshots, retentionDeleted: retention.deleted, retentionRuns: retention.runs });
  }

  rawForVerification(sql, ...parameters) {
    if (!/^\s*SELECT\b/i.test(sql)) throw new StorageError('verification-read-only', 'verification query must be read-only');
    return this.#database.prepare(sql).all(...parameters).map(mapRow);
  }

  #writeGuard() {
    if (this.#closed) throw new StorageError('storage-closed', 'storage is closed');
    try { this.#lease.assertHeldSync(); }
    catch { throw new StorageError('writer-lease-lost', 'authoritative writer lease was lost'); }
    this.#mutationVersion += 1;
  }

  async close() {
    if (this.#closed) return;
    this.#closed = true;
    try { this.#database.exec('PRAGMA wal_checkpoint(TRUNCATE)'); } finally { this.#database.close(); }
    if (this.#ownsLease) await this.#lease.release();
  }
}
