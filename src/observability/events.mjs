import crypto from 'node:crypto';

import { protocolContractVersion } from '../protocol/adapter.mjs';
import { assertContentFree, StorageError } from '../storage/store.mjs';

export const observabilityContractVersion = 'grok-pool-observability/v2';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const EVENT_ID = /^(?:[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}|evt_[0-9a-f]{32})$/i;

const definitions = Object.freeze({
  'runtime.request.admitted': ['routeClass', 'deadlineAt', 'clientVersion'],
  'runtime.request.completed': ['outcome', 'status', 'durationMs'],
  'account.control.changed': ['operation', 'reasonCode', 'previousVersion', 'newVersion', 'schedulerAdmission', 'bindingEffect', 'vaultCleanupEffect'],
  'account.authorization.changed': ['previousState', 'newState', 'reasonCode', 'source', 'quality'],
  'scheduler.candidates.built': ['candidateCount', 'excludedCount', 'policyVersion'],
  'scheduler.selection.made': ['reasonCode', 'policyVersion', 'candidateCount'],
  'scheduler.binding.changed': ['state', 'reasonCode', 'version'],
  'scheduler.health.changed': ['previousState', 'newState', 'reasonCode'],
  'conversation.lifecycle.changed': ['operation', 'previousState', 'newState', 'contextQuality', 'ownershipQuality', 'version'],
  'recovery.decision.made': ['outcome', 'reasonCode', 'policyVersion', 'inputQuality'],
  'recovery.migration.changed': ['previousState', 'newState', 'reasonCode', 'attemptCount', 'contextQuality', 'ownershipQuality', 'version'],
  'accounting.quota.observed': ['sourceObservationId', 'metric', 'value', 'unit', 'source', 'quality', 'freshness', 'scope', 'modelId', 'capacityClass', 'freshUntil', 'resetAt'],
  'accounting.usage.observed': ['sourceObservationId', 'category', 'value', 'unit', 'source', 'quality', 'freshness', 'modelId'],
  'audit.mutation': ['action', 'actorType', 'targetType', 'reasonCode', 'previousVersion', 'newVersion'],
});

const protocolTypes = new Set([
  'protocol.request.observed', 'protocol.attempt.started', 'protocol.response.headers',
  'protocol.stream.boundary', 'protocol.stream.completed', 'protocol.cancelled',
  'protocol.disconnected', 'protocol.error.normalized', 'protocol.compatibility.changed',
  'protocol.conversation.signal', 'protocol.usage.observed',
]);

export const operationalEventTypes = Object.freeze(Object.keys(definitions));
export const allEventTypes = Object.freeze([...protocolTypes, ...operationalEventTypes].sort());

export class ObservabilityError extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.name = 'ObservabilityError';
    this.code = code;
    this.details = Object.freeze({ ...details });
  }
}

function identity(value, field, { optional = true, event = false } = {}) {
  if (value === null || value === undefined || value === 'unknown') {
    if (optional) return null;
    throw new ObservabilityError('correlation-required', `${field} is required`, { field });
  }
  const pattern = event ? EVENT_ID : UUID;
  if (!pattern.test(value)) throw new ObservabilityError('correlation-invalid', `${field} is invalid`, { field });
  return value.toLowerCase();
}

function observedTimestamp(value) {
  if (typeof value !== 'string' || !Number.isFinite(Date.parse(value))) throw new ObservabilityError('observed-at-invalid', 'event timestamp is invalid');
  return value;
}

function validateData(eventType, data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new ObservabilityError('event-data-invalid', 'event data must be an object');
  try { assertContentFree(data); } catch (error) {
    throw new ObservabilityError(error.code ?? 'event-data-forbidden', 'event data contains a forbidden field or value', error.details);
  }
  if (definitions[eventType]) {
    const required = new Set(definitions[eventType]);
    for (const key of required) if (!(key in data)) throw new ObservabilityError('event-field-missing', 'required event field is missing', { eventType, field: key });
    for (const key of Object.keys(data)) if (!required.has(key)) throw new ObservabilityError('event-field-unknown', 'event field is not declared', { eventType, field: key });
  }
  if (eventType.startsWith('accounting.')) {
    if (!['authoritative', 'derived', 'estimated', 'unknown'].includes(data.quality)) throw new ObservabilityError('event-quality-invalid', 'accounting quality is invalid');
    if (data.quality === 'unknown' && data.value !== null) throw new ObservabilityError('event-unknown-value-conflict', 'unknown accounting event must carry null value');
    if (data.value !== null && (!Number.isFinite(data.value) || data.value < 0)) throw new ObservabilityError('event-value-invalid', 'accounting value is invalid');
    if (!['fresh', 'stale', 'unknown'].includes(data.freshness)) throw new ObservabilityError('event-freshness-invalid', 'accounting freshness is invalid');
  }
  for (const key of ['candidateCount', 'excludedCount', 'attemptCount', 'previousVersion', 'newVersion', 'version', 'durationMs']) {
    if (key in data && data[key] !== null && (!Number.isFinite(data[key]) || data[key] < 0)) throw new ObservabilityError('event-number-invalid', 'event numeric field is invalid', { field: key });
  }
  return Object.freeze(structuredClone(data));
}

function stableEventId(parts) {
  const digest = crypto.createHash('sha256').update([observabilityContractVersion, ...parts].join('\0')).digest('hex').slice(0, 32);
  return `evt_${digest}`;
}

export class AccountPseudonymizer {
  constructor(key) {
    if ((typeof key !== 'string' && !Buffer.isBuffer(key)) || key.length < 16) throw new ObservabilityError('pseudonym-key-invalid', 'pseudonym key must contain at least 16 bytes');
    this.key = Buffer.isBuffer(key) ? Buffer.from(key) : key;
  }
  forAccount(accountId) {
    identity(accountId, 'accountId', { optional: false });
    return `acct-${crypto.createHmac('sha256', this.key).update(accountId.toLowerCase()).digest('hex').slice(0, 16)}`;
  }
}

export function createOperationalEvent({
  eventType, sourceObservationId, sequence, observedAt, producer,
  requestId = null, attemptId = null, turnId = null, conversationId = null,
  migrationId = null, causalEventId = null, accountPseudonym = null, data,
}) {
  if (!definitions[eventType]) throw new ObservabilityError('event-type-unsupported', 'operational event type is unsupported');
  if (typeof sourceObservationId !== 'string' || sourceObservationId.length < 1 || sourceObservationId.length > 256) throw new ObservabilityError('source-observation-invalid', 'source observation identity is invalid');
  if (!Number.isSafeInteger(sequence) || sequence < 0) throw new ObservabilityError('event-sequence-invalid', 'event sequence is invalid');
  if (typeof producer !== 'string' || !/^M(?:0[1-9]|1[0-3])$/.test(producer)) throw new ObservabilityError('event-producer-invalid', 'event producer is invalid');
  if (accountPseudonym !== null && !/^acct-[0-9a-f]{16}$/.test(accountPseudonym)) throw new ObservabilityError('account-pseudonym-invalid', 'account pseudonym is invalid');
  const correlation = Object.freeze({
    requestId: identity(requestId, 'requestId'), attemptId: identity(attemptId, 'attemptId'),
    turnId: identity(turnId, 'turnId'), conversationId: identity(conversationId, 'conversationId'),
    migrationId: identity(migrationId, 'migrationId'),
  });
  const eventId = stableEventId([producer, eventType, sourceObservationId]);
  return Object.freeze({
    contractVersion: observabilityContractVersion, eventId, eventType, producer,
    sourceObservationId, sequence, observedAt: observedTimestamp(observedAt),
    correlation, causalEventId: identity(causalEventId, 'causalEventId', { event: true }),
    accountPseudonym, data: validateData(eventType, data),
  });
}

export function normalizeProtocolEvent(event, { sequence, accountPseudonym = null } = {}) {
  if (!event || event.contractVersion !== protocolContractVersion) throw new ObservabilityError('protocol-event-version-unsupported', 'protocol event version is unsupported');
  if (!protocolTypes.has(event.eventType)) throw new ObservabilityError('protocol-event-type-unsupported', 'protocol event type is unsupported');
  if (!EVENT_ID.test(event.eventId)) throw new ObservabilityError('event-id-invalid', 'protocol event identity is invalid');
  if (!Number.isSafeInteger(sequence) || sequence < 0) throw new ObservabilityError('event-sequence-invalid', 'event sequence is invalid');
  if (accountPseudonym !== null && !/^acct-[0-9a-f]{16}$/.test(accountPseudonym)) throw new ObservabilityError('account-pseudonym-invalid', 'account pseudonym is invalid');
  const data = {
    protocolData: event.data,
    clientVersion: event.clientVersion,
    upstreamVersion: event.upstreamVersion,
    compatibility: event.compatibility,
  };
  try { assertContentFree(data); } catch (error) { throw new ObservabilityError(error.code ?? 'event-data-forbidden', 'protocol event contains forbidden data', error.details); }
  return Object.freeze({
    contractVersion: observabilityContractVersion,
    eventId: event.eventId.toLowerCase(), eventType: event.eventType, producer: 'M02',
    sourceObservationId: event.eventId.toLowerCase(), sequence, observedAt: observedTimestamp(event.observedAt),
    correlation: Object.freeze({
      requestId: identity(event.requestId, 'requestId'), attemptId: identity(event.attemptId, 'attemptId'),
      turnId: identity(event.turnId, 'turnId'), conversationId: identity(event.conversationId, 'conversationId'), migrationId: null,
    }),
    causalEventId: null, accountPseudonym, data: Object.freeze(structuredClone(data)),
  });
}

export function normalizeAdministrativeAudit(audit, { sequence } = {}) {
  if (!audit || typeof audit.audit_id !== 'string' || !UUID.test(audit.audit_id)) throw new ObservabilityError('audit-record-invalid', 'audit record identity is invalid');
  let payload;
  try { payload = JSON.parse(audit.payload_json); } catch { throw new ObservabilityError('audit-record-invalid', 'audit payload is invalid'); }
  return createOperationalEvent({
    eventType: 'audit.mutation', sourceObservationId: audit.audit_id, sequence,
    observedAt: audit.observed_at, producer: 'M03', accountPseudonym: audit.target_pseudonym,
    data: {
      action: audit.action, actorType: audit.actor_type, targetType: audit.target_type,
      reasonCode: payload.reasonCode, previousVersion: payload.previousVersion, newVersion: payload.newVersion,
    },
  });
}

export function validateObservabilityEvent(event) {
  if (!event || event.contractVersion !== observabilityContractVersion) throw new ObservabilityError('event-version-unsupported', 'observability event version is unsupported');
  if (!allEventTypes.includes(event.eventType)) throw new ObservabilityError('event-type-unsupported', 'event type is unsupported');
  if (!EVENT_ID.test(event.eventId)) throw new ObservabilityError('event-id-invalid', 'event identity is invalid');
  observedTimestamp(event.observedAt);
  if (!Number.isSafeInteger(event.sequence) || event.sequence < 0) throw new ObservabilityError('event-sequence-invalid', 'event sequence is invalid');
  for (const [field, value] of Object.entries(event.correlation ?? {})) identity(value, field);
  identity(event.causalEventId, 'causalEventId', { event: true });
  if (event.accountPseudonym !== null && !/^acct-[0-9a-f]{16}$/.test(event.accountPseudonym)) throw new ObservabilityError('account-pseudonym-invalid', 'account pseudonym is invalid');
  try { assertContentFree({ accountPseudonym: event.accountPseudonym, data: event.data }); }
  catch (error) { throw new ObservabilityError(error.code ?? 'event-data-forbidden', 'event contains forbidden data', error.details); }
  return event;
}

export class EventIngestor {
  constructor(store, { liveHub = null } = {}) {
    this.store = store;
    this.liveHub = liveHub;
  }
  ingest(event) {
    validateObservabilityEvent(event);
    const payload = {
      contractVersion: event.contractVersion,
      producer: event.producer,
      sourceObservationId: event.sourceObservationId,
      migrationId: event.correlation.migrationId,
      accountPseudonym: event.accountPseudonym,
      data: event.data,
    };
    try {
      const result = this.store.ingestEvent({
        eventId: event.eventId, eventType: event.eventType,
        requestId: event.correlation.requestId, turnId: event.correlation.turnId,
        attemptId: event.correlation.attemptId, conversationId: event.correlation.conversationId,
        causalEventId: event.causalEventId, sequence: event.sequence,
        observedAt: event.observedAt, payload,
      });
      if (result.inserted) this.liveHub?.publish(event, result.cursor);
      return result;
    } catch (error) {
      if (error instanceof StorageError) throw new ObservabilityError(error.code, error.message, error.details);
      throw error;
    }
  }
}
