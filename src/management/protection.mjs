import crypto from 'node:crypto';
import { isIP } from 'node:net';

import { ManagementError } from './errors.mjs';

function loopback(address) {
  if (address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1') return true;
  return isIP(address ?? '') === 4 && String(address).startsWith('127.');
}

function sameOrigin(value, expected) {
  try { return new URL(value).origin === new URL(expected).origin; } catch { return false; }
}

export class RequestProtection {
  #used = new Set();
  constructor({ key, origin, now = () => new Date(), ttlMs = 5 * 60_000, maxUsed = 10_000 } = {}) {
    if ((!Buffer.isBuffer(key) && typeof key !== 'string') || key.length < 32) throw new TypeError('management protection key must contain at least 32 bytes');
    if (!sameOrigin(origin, origin)) throw new TypeError('management origin is invalid');
    this.key = key; this.origin = new URL(origin).origin; this.now = now; this.ttlMs = ttlMs; this.maxUsed = maxUsed;
  }

  assertLoopback(request) {
    if (!loopback(request.socket?.remoteAddress)) throw new ManagementError('loopback-required', 'management access requires a loopback peer');
  }

  assertOrigin(request, { mutation = false } = {}) {
    const origin = request.headers.origin;
    if (origin && !sameOrigin(origin, this.origin)) throw new ManagementError('forbidden-origin', 'request origin is not allowed');
    if (mutation && !origin) throw new ManagementError('forbidden-origin', 'mutation origin is required');
    if (request.headers['sec-fetch-site'] && !['same-origin', 'none'].includes(request.headers['sec-fetch-site'])) throw new ManagementError('forbidden-origin', 'cross-site request is not allowed');
  }

  issue() {
    const issuedAt = this.now().getTime();
    const payload = Buffer.from(JSON.stringify({ version: 1, audience: this.origin, issuedAt, expiresAt: issuedAt + this.ttlMs, nonce: crypto.randomUUID() })).toString('base64url');
    const signature = crypto.createHmac('sha256', this.key).update(payload).digest('base64url');
    return Object.freeze({ token: `${payload}.${signature}`, expiresAt: new Date(issuedAt + this.ttlMs).toISOString() });
  }

  verifyMutation(request) {
    const token = request.headers['x-management-request-token'];
    if (typeof token !== 'string') throw new ManagementError('request-token-required', 'management request token is required');
    const [payload, signature, extra] = token.split('.');
    if (!payload || !signature || extra) throw new ManagementError('request-token-invalid', 'management request token is invalid');
    const expected = crypto.createHmac('sha256', this.key).update(payload).digest();
    const actual = Buffer.from(signature, 'base64url');
    if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected)) throw new ManagementError('request-token-invalid', 'management request token is invalid');
    let decoded;
    try { decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')); } catch { throw new ManagementError('request-token-invalid', 'management request token is invalid'); }
    if (decoded.version !== 1 || decoded.audience !== this.origin) throw new ManagementError('request-token-invalid', 'management request token audience is invalid');
    if (decoded.expiresAt < this.now().getTime()) throw new ManagementError('request-token-expired', 'management request token has expired');
    if (this.#used.has(decoded.nonce)) throw new ManagementError('request-token-replayed', 'management request token was already used');
    this.#used.add(decoded.nonce);
    while (this.#used.size > this.maxUsed) this.#used.delete(this.#used.values().next().value);
    return Object.freeze({ nonce: decoded.nonce, issuedAt: new Date(decoded.issuedAt).toISOString() });
  }
}

export function validateMutationHeaders(request) {
  const precondition = request.headers['if-match'];
  if (typeof precondition !== 'string' || !precondition || precondition.length > 256) throw new ManagementError('precondition-required', 'If-Match precondition is required');
  const idempotencyKey = request.headers['idempotency-key'];
  if (typeof idempotencyKey !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._:-]{15,127}$/.test(idempotencyKey)) throw new ManagementError('idempotency-key-invalid', 'Idempotency-Key is invalid');
  const actor = request.headers['x-management-actor'];
  if (actor !== undefined && (typeof actor !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(actor))) throw new ManagementError('invalid-request', 'management actor is invalid');
  return Object.freeze({ precondition, idempotencyKey, actor: actor ?? 'local-operator' });
}
