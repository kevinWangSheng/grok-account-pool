import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const SENSITIVE_HEADERS = new Set([
  'authorization',
  'cookie',
  'proxy-authorization',
  'set-cookie',
  'x-xai-token-auth',
]);

const CANDIDATE_HEADER_NAMES = new Set([
  'traceparent',
  'x-conversation-id',
  'x-request-id',
  'x-response-id',
  'x-session-id',
  'x-trace-id',
]);

const CANDIDATE_KEY = /^(?:id|conversation|parent|request|response|session|thread|trace)(?:_?id)?$/i;
const MAX_DEPTH = 8;
const MAX_KEYS = 100;

function shortHash(value, salt) {
  return crypto.createHash('sha256').update(salt).update('\0').update(String(value)).digest('hex').slice(0, 16);
}

function summarizeValue(value, currentPath, identifiers, salt, depth = 0) {
  if (value === null) return { type: 'null' };
  if (depth >= MAX_DEPTH) return { type: 'truncated' };

  if (Array.isArray(value)) {
    const itemShapes = value.slice(0, 3).map((item, index) =>
      summarizeValue(item, `${currentPath}[${index}]`, identifiers, salt, depth + 1));
    return { type: 'array', length: value.length, items: itemShapes };
  }

  if (typeof value === 'object') {
    const entries = Object.entries(value).slice(0, MAX_KEYS);
    const fields = {};
    for (const [key, child] of entries) {
      const childPath = currentPath ? `${currentPath}.${key}` : key;
      if (CANDIDATE_KEY.test(key) && ['string', 'number'].includes(typeof child)) {
        identifiers.push({ path: childPath, hash: shortHash(child, salt) });
      }
      fields[key] = summarizeValue(child, childPath, identifiers, salt, depth + 1);
    }
    return {
      type: 'object',
      fields,
      ...(Object.keys(value).length > entries.length ? { truncatedKeys: true } : {}),
    };
  }

  return { type: typeof value };
}

function bodySummary(body, contentType, salt) {
  const bytes = body?.length || 0;
  if (!bytes) return { bytes: 0, kind: 'empty', shape: null, identifiers: [] };
  if (!String(contentType || '').toLowerCase().includes('json')) {
    return { bytes, kind: 'non-json', shape: null, identifiers: [] };
  }

  try {
    const identifiers = [];
    const parsed = JSON.parse(body.toString('utf8'));
    return {
      bytes,
      kind: 'json',
      shape: summarizeValue(parsed, '', identifiers, salt),
      identifiers,
    };
  } catch {
    return { bytes, kind: 'invalid-json', shape: null, identifiers: [] };
  }
}

function headerSummary(headers, salt) {
  const safeNames = [];
  const identifiers = [];
  for (const [rawName, rawValue] of Object.entries(headers || {})) {
    const name = rawName.toLowerCase();
    if (SENSITIVE_HEADERS.has(name)) continue;
    safeNames.push(name);
    if (CANDIDATE_HEADER_NAMES.has(name) && rawValue != null) {
      identifiers.push({ name, hash: shortHash(rawValue, salt) });
    }
  }
  return { names: [...new Set(safeNames)].sort(), identifiers };
}

function querySummary(rawUrl, salt) {
  const url = new URL(rawUrl, 'http://127.0.0.1');
  const names = [];
  const identifiers = [];
  const pathIdentifiers = [];
  const sanitizedPath = url.pathname.replace(/\/sessions\/([^/]+)/g, (_match, sessionId) => {
    pathIdentifiers.push({ name: 'session_id', hash: shortHash(sessionId, salt) });
    return '/sessions/:session_id';
  });
  for (const [name, value] of url.searchParams) {
    names.push(name);
    if (CANDIDATE_KEY.test(name)) identifiers.push({ name, hash: shortHash(value, salt) });
  }
  return { path: sanitizedPath, names: [...new Set(names)].sort(), identifiers, pathIdentifiers };
}

export function createProtocolObserver({ filePath, label = null, now = () => Date.now() } = {}) {
  if (!filePath) {
    return {
      enabled: false,
      startRequest() {
        return { captureResponse() {}, observeChunk() {}, finish() {} };
      },
    };
  }

  const resolved = path.resolve(filePath);
  fs.mkdirSync(path.dirname(resolved), { recursive: true, mode: 0o700 });
  const fd = fs.openSync(resolved, 'a', 0o600);
  fs.fchmodSync(fd, 0o600);
  const salt = crypto.randomBytes(32);
  const runId = crypto.randomUUID();

  function write(event) {
    fs.writeSync(fd, `${JSON.stringify(event)}\n`);
  }

  write({ schemaVersion: 1, type: 'run-start', runId, label, at: new Date(now()).toISOString() });

  return {
    enabled: true,
    startRequest({ method, url, headers, body, sessionKey, accountId }) {
      const requestId = crypto.randomUUID();
      const startedAt = now();
      const header = headerSummary(headers, salt);
      const query = querySummary(url, salt);
      const bodyInfo = bodySummary(body, headers?.['content-type'], salt);
      const responseInfo = { contentType: null, headerNames: [], eventNames: new Set(), pending: '' };

      function consumeSse(text, final = false) {
        responseInfo.pending += text;
        const lines = responseInfo.pending.split(/\r?\n/);
        responseInfo.pending = final ? '' : lines.pop();
        for (const line of lines) {
          if (line.startsWith('event:')) {
            const name = line.slice(6).trim();
            if (/^[a-z0-9_.-]{1,80}$/i.test(name)) responseInfo.eventNames.add(name);
          } else if (line.startsWith('data:')) {
            try {
              const parsed = JSON.parse(line.slice(5).trim());
              if (typeof parsed?.type === 'string' && /^[a-z0-9_.-]{1,80}$/i.test(parsed.type)) {
                responseInfo.eventNames.add(parsed.type);
              }
            } catch { /* data content is intentionally discarded */ }
          }
        }
      }

      write({
        schemaVersion: 1,
        type: 'request',
        runId,
        requestId,
        at: new Date(startedAt).toISOString(),
        method,
        path: query.path,
        pathIdentifiers: query.pathIdentifiers,
        queryNames: query.names,
        queryIdentifiers: query.identifiers,
        headerNames: header.names,
        headerIdentifiers: header.identifiers,
        body: bodyInfo,
        route: {
          sessionKeyKind: sessionKey === 'default' ? 'default' : 'session',
          sessionKeyHash: sessionKey === 'default' ? null : shortHash(sessionKey, salt),
          accountHash: accountId ? shortHash(accountId, salt) : null,
        },
      });

      let finished = false;
      return {
        captureResponse({ headers: responseHeaders } = {}) {
          const summary = headerSummary(Object.fromEntries(responseHeaders?.entries?.() ?? Object.entries(responseHeaders ?? {})), salt);
          responseInfo.headerNames = summary.names;
          const contentType = responseHeaders?.get?.('content-type') ?? responseHeaders?.['content-type'] ?? null;
          responseInfo.contentType = contentType ? String(contentType).split(';', 1)[0].toLowerCase() : null;
        },
        observeChunk(chunk) {
          if (responseInfo.contentType === 'text/event-stream') consumeSse(Buffer.from(chunk).toString('utf8'));
        },
        finish({ status = null, outcome = 'complete', errorClass = null } = {}) {
          if (finished) return;
          finished = true;
          if (responseInfo.contentType === 'text/event-stream') consumeSse('', true);
          write({
            schemaVersion: 1,
            type: 'response',
            runId,
            requestId,
            at: new Date(now()).toISOString(),
            status,
            outcome,
            errorClass,
            durationMs: now() - startedAt,
            response: {
              contentType: responseInfo.contentType,
              headerNames: responseInfo.headerNames,
              eventNames: [...responseInfo.eventNames].sort(),
            },
          });
        },
      };
    },
  };
}

export const _test = { bodySummary, headerSummary, querySummary };
