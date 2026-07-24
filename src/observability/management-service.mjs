import { assertContentFree } from '../storage/store.mjs';

export const managementObservabilityContractVersion = 'grok-pool-management-observability/v1';

function auditDto(row) {
  const dto = { auditId: row.audit_id, actorType: row.actor_type, action: row.action, targetType: row.target_type, targetPseudonym: row.target_pseudonym, observedAt: row.observed_at, detail: JSON.parse(row.payload_json) };
  assertContentFree(dto); return Object.freeze(dto);
}

function eventDto(row) {
  const payload = JSON.parse(row.payload_json);
  const dto = { kind: 'event', cursor: row.event_cursor, eventId: row.event_id, eventType: row.event_type, observedAt: row.observed_at, correlation: { requestId: row.request_id, turnId: row.turn_id, attemptId: row.attempt_id, conversationId: row.conversation_id }, accountPseudonym: payload.accountPseudonym ?? null, data: payload.data ?? {} };
  assertContentFree({ accountPseudonym: dto.accountPseudonym, data: dto.data }); return Object.freeze(dto);
}

class DurableSubscription {
  constructor({ replay, live, gap = null }) { this.replay = replay; this.live = live; this.gap = gap; this.closed = false; }
  async next() {
    if (this.closed) return { done: true };
    if (this.gap) { const value = this.gap; this.gap = null; this.close(); return { done: false, value }; }
    if (this.replay.length) return { done: false, value: this.replay.shift() };
    return this.live.next();
  }
  close() { this.closed = true; this.live?.close(); }
  [Symbol.asyncIterator]() { return this; }
}

export class ManagementObservabilityService {
  constructor({ store, liveHub } = {}) { if (!store || !liveHub) throw new TypeError('management observability dependencies are required'); this.store = store; this.liveHub = liveHub; }
  auditPage({ limit = 100, cursor = null, action = null, targetType = null, account = null } = {}) {
    if (account !== null && (typeof account !== 'string' || !/^acct-[0-9a-f]{16}$/.test(account))) throw Object.assign(new Error('audit account filter is invalid'), { code: 'invalid-request' });
    const filters = JSON.stringify({ action, targetType, account });
    const after = cursor ? JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) : { observedAt: '', auditId: '', filters };
    if (after.filters !== filters) throw Object.assign(new Error('audit cursor does not match filters'), { code: 'cursor-context-mismatch' });
    const rows = this.store.listAuditForManagement({ limit, afterObservedAt: after.observedAt, afterAuditId: after.auditId, action, targetType, targetPseudonym: account });
    const last = rows.at(-1); const nextCursor = rows.length === limit && last ? Buffer.from(JSON.stringify({ observedAt: last.observed_at, auditId: last.audit_id, filters })).toString('base64url') : null;
    return Object.freeze({ contractVersion: managementObservabilityContractVersion, items: Object.freeze(rows.map(auditDto)), nextCursor });
  }
  accountAuditSummary(accountPseudonym) {
    return Object.freeze({ count: this.store.countAuditForTarget({ targetType: 'account', targetPseudonym: accountPseudonym }) });
  }
  oauthFinalAccount(workflowId) { return this.store.latestOAuthCallbackAccount(workflowId); }
  subscribe({ afterCursor = this.store.eventDiagnostics().latestCursor } = {}) {
    const diagnostics = this.store.eventDiagnostics(); const rows = this.store.listEventsForManagementResume({ afterCursor, limit: 1000 });
    const earliest = rows[0]?.event_cursor ?? diagnostics.latestCursor + 1;
    if (afterCursor < diagnostics.latestCursor && earliest > afterCursor + 1) return new DurableSubscription({ replay: [], live: null, gap: Object.freeze({ kind: 'gap', reason: 'retention-gap', afterCursor, latestCursor: diagnostics.latestCursor }) });
    const replay = rows.map(eventDto); const resume = replay.at(-1)?.cursor ?? afterCursor;
    return new DurableSubscription({ replay, live: this.liveHub.subscribe({ afterCursor: Math.min(resume, this.liveHub.latestCursor) }) });
  }
  diagnostics() { return Object.freeze({ ...this.store.eventDiagnostics(), live: this.liveHub.diagnostics() }); }
}
