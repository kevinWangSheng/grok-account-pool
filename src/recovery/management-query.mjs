import { ManagementCursorCodec, stableFiltersHash } from '../management/cursor.mjs';

export class MigrationManagementQuery {
  constructor({ store, cursorKey, pseudonymizer, now = () => new Date() } = {}) {
    if (!store || !pseudonymizer) throw new TypeError('migration management query dependencies are required');
    this.store = store; this.pseudonymizer = pseudonymizer; this.now = now;
    this.cursors = new ManagementCursorCodec({ key: cursorKey, now });
  }

  page({ cursor = null, limit = 50, state = null } = {}) {
    const pageLimit = Number(limit);
    if (!Number.isSafeInteger(pageLimit) || pageLimit < 1 || pageLimit > 200) throw Object.assign(new Error('migration query limit is invalid'), { code: 'invalid-request' });
    const filtersHash = stableFiltersHash({ state });
    const cursorState = cursor ? this.cursors.parse(cursor, { resource: 'migrations', sort: 'updatedAt,id', filtersHash }) : null;
    const snapshot = cursorState?.snapshot ?? { rowid: this.store.managementCollectionSnapshot('migrations'), at: this.now().toISOString() };
    const rows = this.store.listMigrationsForManagement({ snapshotRowid: snapshot.rowid, snapshotAt: snapshot.at, afterUpdatedAt: cursorState?.after?.[0] ?? '', afterId: cursorState?.after?.[1] ?? '', limit: pageLimit + 1, state });
    const hasMore = rows.length > pageLimit;
    const items = rows.slice(0, pageLimit).map(row => this.#safe(row)); const last = items.at(-1);
    return Object.freeze({ items: Object.freeze(items), snapshotId: `migrations:${snapshot.rowid}:${snapshot.at}`, limit: pageLimit, sort: 'updatedAt,id', nextCursor: hasMore && last ? this.cursors.issue({ resource: 'migrations', snapshot, sort: 'updatedAt,id', filtersHash, after: [last.updatedAt, last.id] }) : null });
  }

  detail(migrationId) {
    const migration = this.store.getMigration(migrationId);
    if (!migration) throw Object.assign(new Error('migration does not exist'), { code: 'not-found' });
    return Object.freeze({ ...this.#safe(migration), history: Object.freeze(this.store.migrationHistory(migrationId).map(row => Object.freeze({ from: row.from_state, to: row.to_state, reason: row.reason_code, attemptCount: row.attempt_count, sequence: row.sequence, occurredAt: row.observed_at }))) });
  }

  #safe(row) {
    return Object.freeze({
      id: row.id, conversationId: row.conversation_id, turnId: row.turn_id,
      sourceAccount: this.pseudonymizer.forAccount(row.source_account_id),
      targetAccount: row.target_account_id ? this.pseudonymizer.forAccount(row.target_account_id) : null,
      state: row.state, reason: row.reason_code, contextQuality: row.context_quality,
      ownershipQuality: row.ownership_quality, attemptCount: row.attempt_count,
      version: row.version, createdAt: row.created_at, updatedAt: row.updated_at,
    });
  }
}
