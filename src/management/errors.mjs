import crypto from 'node:crypto';

const STATUS_BY_CODE = Object.freeze({
  'route-not-found': 404,
  'method-not-allowed': 405,
  'unsupported-api-version': 404,
  'invalid-request': 400,
  'invalid-content-type': 415,
  'request-too-large': 413,
  'forbidden-origin': 403,
  'loopback-required': 403,
  'request-token-required': 403,
  'request-token-invalid': 403,
  'request-token-expired': 403,
  'request-token-replayed': 409,
  'precondition-required': 428,
  'idempotency-key-invalid': 400,
  'management-overloaded': 429,
  'management-rate-limited': 429,
  'endpoint-not-executable': 503,
  'admission-closed': 503,
  'request-timeout': 504,
});

export class ManagementError extends Error {
  constructor(code, message, { status = STATUS_BY_CODE[code] ?? 500, retryable = status >= 500 || status === 429, fields = [], details = {} } = {}) {
    super(message);
    this.name = 'ManagementError';
    this.code = code;
    this.status = status;
    this.retryable = retryable;
    this.fields = Object.freeze(fields.map(field => Object.freeze({ ...field })));
    this.details = Object.freeze({ ...details });
  }
}

export function correlationId(value) {
  return typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(value)
    ? value : crypto.randomUUID();
}

export function toManagementError(error) {
  if (error instanceof ManagementError) return error;
  if (typeof error?.code === 'string' && STATUS_BY_CODE[error.code]) {
    return new ManagementError(error.code, 'management dependency rejected the request', { status: STATUS_BY_CODE[error.code] });
  }
  if (typeof error?.code === 'string' && /^[a-z0-9][a-z0-9-]{1,127}$/.test(error.code)) {
    const status = error.code.endsWith('-not-found') || error.code.includes('does-not-exist') ? 404
      : error.code.includes('conflict') || error.code.includes('replay') || error.code.includes('stale') ? 409
        : error.code.includes('unavailable') || error.code.includes('dependency-missing') || error.code.includes('orchestrator-required') ? 503
          : error.code.includes('invalid') || error.code.includes('required') || error.code.includes('mismatch') || error.code.includes('expired') || error.code.includes('denied') ? 400
            : 500;
    return new ManagementError(error.code, 'management dependency rejected the request', { status });
  }
  return new ManagementError('internal-error', 'management request failed');
}

export function problemDocument(error, requestCorrelationId) {
  const safe = toManagementError(error);
  const allowedDetails = {};
  for (const name of ['limit', 'implementationTask', 'allowed']) {
    const value = safe.details[name];
    if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) allowedDetails[name] = value;
    else if (typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(value)) allowedDetails[name] = value;
    else if (Array.isArray(value) && value.every(item => typeof item === 'string' && /^[A-Z]+$/.test(item))) allowedDetails[name] = Object.freeze([...value]);
  }
  return Object.freeze({
    type: `https://grok-pool.local/problems/${safe.code}`,
    title: safe.message,
    status: safe.status,
    code: safe.code,
    correlationId: requestCorrelationId,
    retryable: safe.retryable,
    ...(safe.fields.length ? { fields: safe.fields } : {}),
    ...(Object.keys(allowedDetails).length ? { details: Object.freeze(allowedDetails) } : {}),
  });
}
