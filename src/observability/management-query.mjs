import { assertContentFree } from '../storage/store.mjs';
import { ManagementCursorCodec, stableFiltersHash } from '../management/cursor.mjs';
import { resolveOpaqueAccountFilter } from '../management/account-filter.mjs';

function bounded(value, fallback = 50) {
  const parsed = value === undefined || value === null ? fallback : Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > 200) throw Object.assign(new Error('request query limit is invalid'), { code: 'invalid-request' });
  return parsed;
}

// One list-row token cell per category from the request_operational_facts rollup. `rows` counts
// usage observations for the category; zero rows means the value was never observed (null, not 0),
// and `complete` is false while any observation is still missing its token count.
function tokenCell(row, category) {
  const rows = row[`${category}_rows`];
  if (!Number.isSafeInteger(rows) || rows < 1) return Object.freeze({ value: null, complete: false });
  return Object.freeze({ value: row[`${category}_total`], complete: row[`${category}_known`] === rows });
}

function safeAttempt(row, pseudonymizer) {
  return Object.freeze({
    id: row.id, ordinal: row.ordinal, state: row.state,
    account: row.account_id ? pseudonymizer.forAccount(row.account_id) : null,
    failureClass: row.failure_class, outputBoundary: row.output_boundary,
    sideEffectState: row.side_effect_state, startedAt: row.started_at, completedAt: row.completed_at,
  });
}

export class RequestManagementQuery {
  constructor({ store, cursorKey, pseudonymizer, now = () => new Date() } = {}) {
    if (!store || !pseudonymizer) throw new TypeError('request management query dependencies are required');
    this.store = store; this.pseudonymizer = pseudonymizer; this.now = now;
    this.cursors = new ManagementCursorCodec({ key: cursorKey, now });
  }

  page({ cursor = null, limit, state = null, routeClass = null, search = null, observedFrom = null, observedTo = null, sort = 'receivedAt', account = null } = {}) {
    const pageLimit = bounded(limit);
    if (!['receivedAt', '-receivedAt'].includes(sort)) throw Object.assign(new Error('request sort is invalid'), { code: 'invalid-request' });
    const direction = sort.startsWith('-') ? 'desc' : 'asc'; const sortKey = `${sort},id`;
    const filters = { state, routeClass, search, observedFrom, observedTo, account }; const filtersHash = stableFiltersHash(filters);
    const cursorState = cursor ? this.cursors.parse(cursor, { resource: 'requests', sort: sortKey, filtersHash }) : null;
    const snapshotRowid = cursorState?.snapshot ?? this.store.managementCollectionSnapshot('requests');
    const rows = this.store.listRequestsForManagement({
      snapshotRowid, afterReceivedAt: cursorState?.after?.[0] ?? '', afterId: cursorState?.after?.[1] ?? '',
      limit: pageLimit + 1, state, routeClass, search, observedFrom, observedTo, direction,
      accountId: resolveOpaqueAccountFilter({ store: this.store, pseudonymizer: this.pseudonymizer, account }),
    });
    const hasMore = rows.length > pageLimit;
    const labels = new Map();
    const items = rows.slice(0, pageLimit).map(row => Object.freeze({
      id: row.id, turnId: row.turn_id, routeClass: row.route_class, state: row.state, receivedAt: row.received_at,
      ...this.#operationalFields(row, labels),
    }));
    const last = items.at(-1);
    return Object.freeze({
      items: Object.freeze(items), snapshotId: `requests:${snapshotRowid}`, limit: pageLimit, sort: sortKey,
      nextCursor: hasMore && last ? this.cursors.issue({ resource: 'requests', snapshot: snapshotRowid, sort: sortKey, filtersHash, after: [last.receivedAt, last.id] }) : null,
    });
  }

  // Shared operator projection for list rows and detail (R2 batch 1). Account labels resolve
  // through one store lookup per distinct account per call (memoized only within the call so a
  // relabel is visible on the next page); the raw account id never leaves this layer — rows expose
  // the pseudonym plus the operator-facing `label` (the M10-T06 precedent field; `email`/
  // `accountId` field names are storage-forbidden by assertContentFree).
  #accountRef(accountId, labels) {
    if (!accountId) return null;
    if (!labels.has(accountId)) {
      const metadata = this.store.getAuthorizationMetadata(accountId);
      // Provider-scoped plan label (M07-V03: a label, never a capacity claim). The OAuth id-token
      // rarely carries a plan claim on this provider, so fall back to the latest collected
      // provider.subscription.tier observation; null only when neither source observed a plan.
      const observedTier = metadata?.plan_class ? null : this.store.latestQuotaLabel(accountId, 'provider.subscription.tier');
      labels.set(accountId, Object.freeze({
        label: this.store.getAccount(accountId)?.label ?? null,
        plan: metadata?.plan_class ?? observedTier?.label ?? null,
        planQuality: metadata?.plan_class ? (metadata?.quality ?? 'unknown') : (observedTier?.quality ?? 'unknown'),
      }));
    }
    const cached = labels.get(accountId);
    return Object.freeze({ pseudonym: this.pseudonymizer.forAccount(accountId), label: cached.label, plan: cached.plan, planQuality: cached.planQuality });
  }

  #operationalFields(row, labels = new Map()) {
    return {
      account: this.#accountRef(row.last_account_id, labels), accountCount: row.account_count ?? 0,
      model: row.last_model_id ?? null, modelCount: row.model_count ?? 0,
      attemptCount: row.attempt_count ?? 0, durationMs: row.duration_ms ?? null,
      failureClass: row.failure_class ?? null,
      tokens: Object.freeze({
        input: tokenCell(row, 'input'), output: tokenCell(row, 'output'), reasoning: tokenCell(row, 'reasoning'),
        cached: tokenCell(row, 'cached'), total: tokenCell(row, 'total'),
      }),
    };
  }

  detail(requestId) {
    const request = this.store.getRequestForManagement(requestId);
    if (!request) throw Object.assign(new Error('request does not exist'), { code: 'not-found' });
    const attempts = this.store.listAttemptsForRequest(requestId).map(row => safeAttempt(row, this.pseudonymizer));
    const events = this.store.listEvents({ requestId, limit: 1000 }).map(row => {
      const payload = JSON.parse(row.payload_json); assertContentFree(payload);
      return Object.freeze({ id: row.event_id, type: row.event_type, sequence: row.sequence, occurredAt: row.observed_at, causalEventId: row.causal_event_id, payload });
    });
    const diagnostics = this.store.eventDiagnostics();
    const timelineCompleteness = diagnostics.retentionDeleted > 0 && (!diagnostics.oldestObservedAt || diagnostics.oldestObservedAt > request.received_at) ? 'retention-gap' : 'complete';
    return Object.freeze({
      id: request.id, turnId: request.turn_id, routeClass: request.route_class, state: request.state,
      receivedAt: request.received_at, ...this.#operationalFields(request),
      attempts: Object.freeze(attempts), timeline: Object.freeze(events), timelineCompleteness,
    });
  }

  accountSummary(accountId, { failureLimit = 5 } = {}) {
    const summary = this.store.accountAttemptSummary(accountId, { failureLimit });
    return Object.freeze({
      requests: summary.requests,
      attempts: summary.attempts,
      failedAttempts: summary.failedAttempts,
      recentFailures: Object.freeze(summary.recentFailures.map(row => Object.freeze({
        attemptId: row.id,
        requestId: row.request_id,
        state: row.state,
        failureClass: row.failure_class,
        occurredAt: row.completed_at ?? row.started_at,
      }))),
    });
  }

  exportJsonl(filters = {}) {
    let cursor = null; let count = 0; let bytes = 0; const lines = [];
    do {
      const page = this.page({ ...filters, cursor, limit: 200 });
      for (const item of page.items) {
        // Exports may be attached to evidence bundles: keep them pseudonymous by stripping the
        // operator-facing account label (the UI-only email surface) from the exported detail.
        const detail = this.detail(item.id);
        const line = JSON.stringify({ ...detail, account: detail.account ? { pseudonym: detail.account.pseudonym } : null });
        assertContentFree(JSON.parse(line));
        count += 1; bytes += Buffer.byteLength(line) + 1;
        if (count > 10_000 || bytes > 25 * 1024 * 1024) throw Object.assign(new Error('request export exceeds declared bounds'), { code: 'export-limit-exceeded' });
        lines.push(line);
      }
      cursor = page.nextCursor;
    } while (cursor);
    return Object.freeze({ count, bytes, contentType: 'application/x-ndjson', body: lines.length ? `${lines.join('\n')}\n` : '' });
  }
}
