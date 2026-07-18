import crypto from 'node:crypto';

import { assertContentFree } from '../storage/store.mjs';
import { ObservabilityError } from './events.mjs';

export const observabilityQueryContractVersion = 'grok-pool-observability-query/v1';
export const observabilityLimits = Object.freeze({
  defaultPage: 100, maxPage: 1000, cursorTtlMs: 15 * 60 * 1000,
  retentionBatch: 1000, liveRing: 256, subscriberBacklog: 64,
  exportEvents: 10_000, exportBytes: 25 * 1024 * 1024,
});

function stableObject(value) {
  if (Array.isArray(value)) return value.map(stableObject);
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(key => [key, stableObject(value[key])]));
  return value;
}

function filtersHash(filters) {
  return crypto.createHash('sha256').update(JSON.stringify(stableObject(filters))).digest('hex');
}

function encoded(value) {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

export class ObservabilityQueryService {
  constructor({ store, cursorKey, now = () => new Date(), limits = observabilityLimits } = {}) {
    if (!store) throw new ObservabilityError('query-store-required', 'query store is required');
    if ((typeof cursorKey !== 'string' && !Buffer.isBuffer(cursorKey)) || cursorKey.length < 16) throw new ObservabilityError('cursor-key-invalid', 'cursor key must contain at least 16 bytes');
    this.store = store;
    this.cursorKey = cursorKey;
    this.now = now;
    this.limits = Object.freeze({ ...observabilityLimits, ...limits });
  }

  page({ filters = {}, limit = this.limits.defaultPage, cursor = null } = {}) {
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > this.limits.maxPage) throw new ObservabilityError('query-limit-invalid', 'query limit is outside the declared bounds');
    const hash = filtersHash(filters);
    let state;
    if (cursor === null) {
      const created = this.now();
      const expires = new Date(created.getTime() + this.limits.cursorTtlMs);
      const snapshot = this.store.createQuerySnapshot({ snapshotId: crypto.randomUUID(), filtersHash: hash, createdAt: created.toISOString(), expiresAt: expires.toISOString() });
      state = { snapshotId: snapshot.snapshot_id, snapshotRowid: snapshot.max_event_rowid, filtersHash: hash, expiresAt: snapshot.expires_at, afterObservedAt: null, afterEventId: '' };
    } else {
      state = this.#decodeCursor(cursor);
      if (state.filtersHash !== hash) throw new ObservabilityError('cursor-filter-mismatch', 'cursor does not belong to these filters');
      const snapshot = this.store.getQuerySnapshot(state.snapshotId);
      if (!snapshot || snapshot.filters_hash !== hash || snapshot.max_event_rowid !== state.snapshotRowid) throw new ObservabilityError('cursor-snapshot-missing', 'cursor snapshot is unavailable');
      if (Date.parse(state.expiresAt) <= this.now().getTime()) throw new ObservabilityError('cursor-expired', 'cursor has expired');
    }
    const rows = this.store.queryEventsPage({ snapshotRowid: state.snapshotRowid, filters, limit, afterObservedAt: state.afterObservedAt, afterEventId: state.afterEventId });
    const events = rows.map(row => Object.freeze({
      eventId: row.event_id, eventType: row.event_type, observedAt: row.observed_at,
      requestId: row.request_id, turnId: row.turn_id, attemptId: row.attempt_id,
      conversationId: row.conversation_id, causalEventId: row.causal_event_id,
      sequence: row.sequence, cursor: row.event_cursor, payload: Object.freeze(JSON.parse(row.payload_json)),
    }));
    const last = rows.at(-1);
    const nextCursor = rows.length === limit && last ? this.#encodeCursor({ ...state, afterObservedAt: last.observed_at, afterEventId: last.event_id }) : null;
    return Object.freeze({ contractVersion: observabilityQueryContractVersion, snapshotId: state.snapshotId, events: Object.freeze(events), nextCursor, expiresAt: state.expiresAt });
  }

  exportJsonl({ filters = {} } = {}) {
    let cursor = null;
    let count = 0;
    let bytes = 0;
    const lines = [];
    do {
      const page = this.page({ filters, limit: this.limits.maxPage, cursor });
      for (const event of page.events) {
        assertContentFree(event.payload);
        const line = JSON.stringify(event);
        count += 1;
        bytes += Buffer.byteLength(line) + 1;
        if (count > this.limits.exportEvents || bytes > this.limits.exportBytes) throw new ObservabilityError('export-limit-exceeded', 'export exceeds the declared event or byte bound', { count, bytes });
        lines.push(line);
      }
      cursor = page.nextCursor;
    } while (cursor !== null);
    return Object.freeze({ contractVersion: observabilityQueryContractVersion, count, bytes, contentType: 'application/x-ndjson', body: lines.length ? `${lines.join('\n')}\n` : '' });
  }

  retain({ cutoffAt } = {}) {
    const executedAt = this.now().toISOString();
    try {
      return this.store.runEventRetention({ runId: crypto.randomUUID(), cutoffAt, executedAt, batchLimit: this.limits.retentionBatch });
    } catch (error) { throw new ObservabilityError(error.code ?? 'retention-failed', error.message, error.details); }
  }

  diagnostics(liveHub = null) {
    return Object.freeze({ ...this.store.eventDiagnostics(), live: liveHub?.diagnostics() ?? null, limits: this.limits });
  }

  #encodeCursor(payload) {
    const body = encoded({ version: observabilityQueryContractVersion, ...payload });
    const signature = crypto.createHmac('sha256', this.cursorKey).update(body).digest('base64url');
    return `${body}.${signature}`;
  }

  #decodeCursor(cursor) {
    if (typeof cursor !== 'string' || cursor.length > 4096) throw new ObservabilityError('cursor-invalid', 'cursor is invalid');
    const [body, signature, extra] = cursor.split('.');
    if (!body || !signature || extra !== undefined) throw new ObservabilityError('cursor-invalid', 'cursor is invalid');
    const expected = crypto.createHmac('sha256', this.cursorKey).update(body).digest();
    let supplied;
    try { supplied = Buffer.from(signature, 'base64url'); } catch { throw new ObservabilityError('cursor-invalid', 'cursor is invalid'); }
    if (supplied.length !== expected.length || !crypto.timingSafeEqual(supplied, expected)) throw new ObservabilityError('cursor-tampered', 'cursor signature is invalid');
    let payload;
    try { payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')); } catch { throw new ObservabilityError('cursor-invalid', 'cursor is invalid'); }
    if (payload.version !== observabilityQueryContractVersion) throw new ObservabilityError('cursor-version-unsupported', 'cursor version is unsupported');
    return payload;
  }
}

class LiveSubscription {
  constructor(hub, afterCursor) {
    this.hub = hub;
    this.queue = [];
    this.waiters = [];
    this.closed = false;
    this.terminalGap = false;
    this.lastCursor = afterCursor;
  }
  push(notice) {
    if (this.closed || this.terminalGap) return;
    if (this.queue.length >= this.hub.subscriberBacklog) {
      this.queue = [{ kind: 'gap', reason: 'subscriber-backlog-overflow', afterCursor: this.lastCursor, latestCursor: notice.cursor }];
      this.terminalGap = true;
    } else {
      this.queue.push(notice);
      this.lastCursor = notice.cursor;
    }
    this.#flush();
  }
  gap(reason, latestCursor) {
    if (this.closed) return;
    this.queue = [{ kind: 'gap', reason, afterCursor: this.lastCursor, latestCursor }];
    this.terminalGap = true;
    this.#flush();
  }
  next() {
    if (this.queue.length) return Promise.resolve(this.#take());
    if (this.closed) return Promise.resolve({ done: true, value: undefined });
    return new Promise(resolve => this.waiters.push(resolve));
  }
  close() {
    if (this.closed) return;
    this.closed = true;
    this.hub.remove(this);
    while (this.waiters.length) this.waiters.shift()({ done: true, value: undefined });
  }
  #take() {
    const value = this.queue.shift();
    if (value.kind === 'gap') this.close();
    return { done: false, value };
  }
  #flush() {
    while (this.queue.length && this.waiters.length) this.waiters.shift()(this.#take());
  }
}

export class LiveEventHub {
  constructor({ ringSize = observabilityLimits.liveRing, subscriberBacklog = observabilityLimits.subscriberBacklog, latestCursor = 0 } = {}) {
    if (!Number.isSafeInteger(ringSize) || ringSize < 1 || !Number.isSafeInteger(subscriberBacklog) || subscriberBacklog < 1) throw new ObservabilityError('live-limit-invalid', 'live limits are invalid');
    this.ringSize = ringSize;
    this.subscriberBacklog = subscriberBacklog;
    this.latestCursor = latestCursor;
    this.ring = [];
    this.subscribers = new Set();
    this.published = 0;
    this.gaps = 0;
  }
  publish(event, cursor) {
    if (!Number.isSafeInteger(cursor) || cursor <= this.latestCursor) {
      if (cursor === this.latestCursor && this.ring.some(item => item.eventId === event.eventId)) return;
      throw new ObservabilityError('live-cursor-invalid', 'live cursor must increase');
    }
    const notice = Object.freeze({ kind: 'event', cursor, eventId: event.eventId, eventType: event.eventType, observedAt: event.observedAt, correlation: event.correlation, accountPseudonym: event.accountPseudonym });
    assertContentFree(notice);
    this.latestCursor = cursor;
    this.published += 1;
    this.ring.push(notice);
    if (this.ring.length > this.ringSize) this.ring.shift();
    for (const subscriber of this.subscribers) {
      const before = subscriber.terminalGap;
      subscriber.push(notice);
      if (!before && subscriber.terminalGap) this.gaps += 1;
    }
  }
  subscribe({ afterCursor = this.latestCursor } = {}) {
    if (!Number.isSafeInteger(afterCursor) || afterCursor < 0 || afterCursor > this.latestCursor) throw new ObservabilityError('live-resume-invalid', 'live resume cursor is invalid');
    const subscription = new LiveSubscription(this, afterCursor);
    this.subscribers.add(subscription);
    const earliest = this.ring[0]?.cursor ?? this.latestCursor + 1;
    if (afterCursor < this.latestCursor && afterCursor < earliest - 1) {
      subscription.gap('resume-cursor-unavailable', this.latestCursor);
      this.gaps += 1;
    } else {
      for (const notice of this.ring) if (notice.cursor > afterCursor) subscription.push(notice);
    }
    return subscription;
  }
  remove(subscription) { this.subscribers.delete(subscription); }
  diagnostics() {
    return Object.freeze({ latestCursor: this.latestCursor, ringDepth: this.ring.length, subscribers: this.subscribers.size, published: this.published, gaps: this.gaps });
  }
}
