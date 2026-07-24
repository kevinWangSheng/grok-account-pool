import { ManagementCursorCodec, stableFiltersHash } from '../management/cursor.mjs';
import { resolveOpaqueAccountFilter } from '../management/account-filter.mjs';

// Fixed M08-T03 active-session definition (DASHBOARD_TEST_PLAN §3.2): a conversation counts
// as active when it has an active/draining binding or an admitted/running turn and its
// latest activity (conversation, binding, or turn update) is inside [at-ttl, at).
export const activeSessionDefinition = Object.freeze({
  ttlSeconds: 1800,
  bindingStates: Object.freeze(['active', 'draining']),
  turnStates: Object.freeze(['admitted', 'running']),
  activityWindowSeconds: 1800,
  rule: 'conversation with an active/draining binding or an admitted/running turn whose latest activity is within [snapshotAt-ttl, snapshotAt)',
});

function limitOf(value) {
  const limit = value === undefined || value === null ? 50 : Number(value);
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 200) throw Object.assign(new Error('session query limit is invalid'), { code: 'invalid-request' });
  return limit;
}

export class SessionManagementQuery {
  constructor({ store, cursorKey, pseudonymizer, now = () => new Date() } = {}) {
    if (!store || !pseudonymizer) throw new TypeError('session management query dependencies are required');
    this.store = store; this.pseudonymizer = pseudonymizer; this.now = now;
    this.cursors = new ManagementCursorCodec({ key: cursorKey, now });
  }

  page({ cursor = null, limit, lifecycleState = null, account = null } = {}) {
    const pageLimit = limitOf(limit); const filtersHash = stableFiltersHash({ lifecycleState, account });
    const state = cursor ? this.cursors.parse(cursor, { resource: 'sessions', sort: 'updatedAt,id', filtersHash }) : null;
    const snapshot = state?.snapshot ?? { rowid: this.store.managementCollectionSnapshot('sessions'), at: this.now().toISOString() };
    const rows = this.store.listConversationsForManagement({ snapshotRowid: snapshot.rowid, snapshotAt: snapshot.at, afterUpdatedAt: state?.after?.[0] ?? '', afterId: state?.after?.[1] ?? '', limit: pageLimit + 1, lifecycleState, accountId: resolveOpaqueAccountFilter({ store: this.store, pseudonymizer: this.pseudonymizer, account }) });
    const hasMore = rows.length > pageLimit;
    const items = rows.slice(0, pageLimit).map(row => Object.freeze({ id: row.id, parentId: row.parent_conversation_id, state: row.lifecycle_state, contextQuality: row.context_quality, ownershipQuality: row.ownership_quality, version: row.version, updatedAt: row.updated_at }));
    const last = items.at(-1);
    return Object.freeze({ items: Object.freeze(items), snapshotId: `sessions:${snapshot.rowid}:${snapshot.at}`, limit: pageLimit, sort: 'updatedAt,id', nextCursor: hasMore && last ? this.cursors.issue({ resource: 'sessions', snapshot, sort: 'updatedAt,id', filtersHash, after: [last.updatedAt, last.id] }) : null });
  }

  // Point-in-time active-session count under the fixed M08-T03 definition. Runs inside the
  // caller's snapshot boundary when invoked within one (it issues plain reads only).
  activeSummary({ at = this.now().toISOString(), ttlSeconds = activeSessionDefinition.ttlSeconds } = {}) {
    if (typeof at !== 'string' || !Number.isFinite(Date.parse(at))) throw Object.assign(new Error('session activity timestamp is invalid'), { code: 'invalid-request' });
    if (!Number.isSafeInteger(ttlSeconds) || ttlSeconds < 1) throw Object.assign(new Error('session activity TTL is invalid'), { code: 'invalid-request' });
    const activityFrom = new Date(Date.parse(at) - ttlSeconds * 1000).toISOString();
    const counts = this.store.operationalSessionCounts({ activityFrom, activityTo: at });
    return Object.freeze({
      total: counts.total, active: counts.active, ttlSeconds,
      definition: Object.freeze({ ...activeSessionDefinition, ttlSeconds, activityWindowSeconds: ttlSeconds }),
    });
  }

  accountBindings(accountId, { limit = 20 } = {}) {
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 20) throw Object.assign(new Error('binding preview limit is invalid'), { code: 'invalid-request' });
    const rows = this.store.listUnreleasedBindingsForManagement(accountId, { limit: limit + 1 });
    const items = rows.slice(0, limit).map(binding => Object.freeze({
      sessionId: binding.conversation_id,
      state: binding.state,
      version: binding.version,
      boundAt: binding.bound_at,
      updatedAt: binding.updated_at,
    }));
    const counts = this.store.accountBindingCounts(accountId);
    const total = counts.active + counts.draining + counts.migrationPending;
    return Object.freeze({ preview: Object.freeze(items), previewLimit: limit, total, truncated: total > items.length, counts });
  }

  detail(conversationId) {
    const history = this.store.sessionHistory(conversationId);
    if (!history) throw Object.assign(new Error('session does not exist'), { code: 'not-found' });
    return Object.freeze({
      id: history.conversation.id, parentId: history.conversation.parent_conversation_id,
      state: history.conversation.lifecycle_state, contextQuality: history.conversation.context_quality,
      ownershipQuality: history.conversation.ownership_quality, version: history.conversation.version,
      binding: history.binding ? Object.freeze({ account: this.pseudonymizer.forAccount(history.binding.account_id), state: history.binding.state, version: history.binding.version }) : null,
      turns: Object.freeze(history.turns.map(turn => Object.freeze({ id: turn.id, operation: turn.operation, state: turn.state, contextQuality: turn.context_quality, createdAt: turn.created_at, updatedAt: turn.updated_at }))),
      recoveries: Object.freeze(history.recoveries.map(row => Object.freeze({ turnId: row.turn_id, previousState: row.previous_state, recoveredState: row.recovered_state, reason: row.reason_code, recoveredAt: row.recovered_at }))),
      usage: Object.freeze(history.usageLinks.map(row => Object.freeze({ observationId: row.usage_observation_id, linkedAt: row.linked_at }))),
      migrations: Object.freeze(history.migrationLinks.map(row => Object.freeze({ migrationId: row.migration_id, linkedAt: row.linked_at }))),
    });
  }
}
