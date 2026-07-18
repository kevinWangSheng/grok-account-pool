import crypto from 'node:crypto';

import { ManagementError } from './errors.mjs';

function encoded(payload) { return Buffer.from(JSON.stringify(payload)).toString('base64url'); }

export class ManagementCursorCodec {
  constructor({ key, now = () => new Date(), ttlMs = 15 * 60_000 } = {}) {
    if ((!Buffer.isBuffer(key) && typeof key !== 'string') || key.length < 32) throw new TypeError('management cursor key must contain at least 32 bytes');
    if (!Number.isSafeInteger(ttlMs) || ttlMs < 1_000) throw new TypeError('management cursor ttl is invalid');
    this.key = key; this.now = now; this.ttlMs = ttlMs;
  }

  issue({ resource, snapshot, sort, filtersHash, after }) {
    const issuedAt = this.now().getTime();
    const body = encoded({ version: 1, resource, snapshot, sort, filtersHash, after, issuedAt, expiresAt: issuedAt + this.ttlMs });
    const signature = crypto.createHmac('sha256', this.key).update(body).digest('base64url');
    return `${body}.${signature}`;
  }

  parse(cursor, { resource, sort, filtersHash } = {}) {
    const [body, signature, extra] = String(cursor ?? '').split('.');
    if (!body || !signature || extra) throw new ManagementError('invalid-cursor', 'cursor is malformed', { status: 400 });
    const expected = crypto.createHmac('sha256', this.key).update(body).digest();
    const actual = Buffer.from(signature, 'base64url');
    if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected)) throw new ManagementError('invalid-cursor', 'cursor authentication failed', { status: 400 });
    let payload;
    try { payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')); } catch { throw new ManagementError('invalid-cursor', 'cursor payload is invalid', { status: 400 }); }
    if (payload.version !== 1 || payload.expiresAt < this.now().getTime()) throw new ManagementError('cursor-expired', 'cursor has expired', { status: 409 });
    if ((resource && payload.resource !== resource) || (sort && payload.sort !== sort) || (filtersHash && payload.filtersHash !== filtersHash)) throw new ManagementError('cursor-context-mismatch', 'cursor does not match the requested collection', { status: 409 });
    return Object.freeze(payload);
  }
}

export function stableFiltersHash(filters) {
  const ordered = Object.fromEntries(Object.entries(filters ?? {}).filter(([, value]) => value !== undefined).sort(([left], [right]) => left.localeCompare(right)));
  return crypto.createHash('sha256').update(JSON.stringify(ordered)).digest('base64url');
}
