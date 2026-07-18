import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';
import { pipeline } from 'node:stream';

const IDENTITY_HEADERS = Object.freeze({
  client: 'x-grok-pool-client-id',
  conversation: 'x-grok-pool-conversation-id',
  parent: 'x-grok-pool-parent-conversation-id',
  turn: 'x-grok-pool-turn-id',
  operation: 'x-grok-pool-conversation-operation',
  clientVersion: 'x-grok-pool-client-version',
});

function optionValues(args, longName, shortName = null) {
  const values = [];
  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index];
    if (argument === longName || (shortName && argument === shortName)) {
      const next = args[index + 1];
      if (next && !next.startsWith('-')) values.push(next);
      else values.push(null);
    } else if (argument.startsWith(`${longName}=`)) values.push(argument.slice(longName.length + 1));
  }
  return values;
}

function hasOption(args, ...names) {
  return args.some(argument => names.includes(argument) || names.some(name => argument.startsWith(`${name}=`)));
}

function oneValue(values, label, { optional = false } = {}) {
  if (values.length > 1) throw new Error(`duplicate-${label}`);
  if (!optional && values.length === 1 && !values[0]) throw new Error(`missing-${label}`);
  return values[0] ?? null;
}

export function resolveWrapperIdentity(args, {
  recentConversation = null,
  createId = () => crypto.randomUUID(),
  createTurnId = () => crypto.randomUUID(),
  clientId = crypto.randomUUID(),
  clientVersion = '0.2.93',
} = {}) {
  const sessionId = oneValue(optionValues(args, '--session-id', '-s'), 'session-id');
  const resumeValues = optionValues(args, '--resume', '-r');
  if (resumeValues.length > 1) throw new Error('duplicate-resume');
  const resumePresent = hasOption(args, '--resume', '-r');
  const continuePresent = hasOption(args, '--continue', '-c');
  if (resumePresent && continuePresent) throw new Error('conflicting-resume-and-continue');
  const fork = hasOption(args, '--fork-session');
  if (fork && !resumePresent && !continuePresent) throw new Error('fork-requires-source');

  const explicitResume = resumeValues[0] ?? null;
  const source = resumePresent || continuePresent ? explicitResume || recentConversation : null;
  if ((resumePresent || continuePresent) && !source) throw new Error('unresolved-resume-identity');

  let conversationId;
  let parentConversationId = null;
  let operation;
  const forwardedArgs = [...args];
  if (fork) {
    operation = 'fork';
    conversationId = sessionId || createId();
    parentConversationId = source;
    if (!sessionId) forwardedArgs.push('--session-id', conversationId);
  } else if (source) {
    operation = continuePresent ? 'continue' : 'resume';
    if (sessionId && sessionId !== source) throw new Error('resume-session-id-mismatch');
    conversationId = source;
  } else {
    operation = 'new';
    conversationId = sessionId || createId();
    if (!sessionId) forwardedArgs.push('--session-id', conversationId);
  }

  const turnId = createTurnId();
  for (const [label, value] of Object.entries({ clientId, conversationId, turnId, clientVersion })) {
    if (!value || typeof value !== 'string') throw new Error(`invalid-${label}`);
  }
  return {
    forwardedArgs,
    identity: { clientId, clientVersion, conversationId, parentConversationId, turnId, operation },
  };
}

export function loadOrCreateWrapperClientId(filePath, { createId = () => crypto.randomUUID() } = {}) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true, mode: 0o700 });
  fs.chmodSync(path.dirname(filePath), 0o700);
  try {
    const descriptor = fs.openSync(filePath, 'wx', 0o600);
    try { fs.writeFileSync(descriptor, `${createId()}\n`); fs.fsyncSync(descriptor); } finally { fs.closeSync(descriptor); }
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
  }
  let value = '';
  for (let attempt = 0; attempt < 100; attempt += 1) {
    value = fs.readFileSync(filePath, 'utf8').trim();
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)) break;
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5);
  }
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)) throw new Error('invalid-wrapper-client-id');
  fs.chmodSync(filePath, 0o600);
  return value.toLowerCase();
}

export function readRecentConversation(filePath, cwd) {
  try {
    const registry = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return typeof registry.byCwd?.[path.resolve(cwd)] === 'string' ? registry.byCwd[path.resolve(cwd)] : null;
  } catch { return null; }
}

export function writeRecentConversation(filePath, cwd, conversationId) {
  let registry = { version: 1, byCwd: {} };
  try { registry = JSON.parse(fs.readFileSync(filePath, 'utf8')); } catch {}
  registry = { version: 1, byCwd: { ...(registry.byCwd ?? {}), [path.resolve(cwd)]: conversationId } };
  fs.mkdirSync(path.dirname(filePath), { recursive: true, mode: 0o700 });
  fs.chmodSync(path.dirname(filePath), 0o700);
  const temporary = `${filePath}.${process.pid}.tmp`;
  fs.writeFileSync(temporary, `${JSON.stringify(registry, null, 2)}\n`, { mode: 0o600 });
  fs.chmodSync(temporary, 0o600);
  fs.renameSync(temporary, filePath);
  fs.chmodSync(filePath, 0o600);
}

function safeForwardHeaders(headers, identity) {
  const removed = new Set(Object.values(IDENTITY_HEADERS));
  const result = {};
  for (const [name, value] of Object.entries(headers)) {
    if (!removed.has(name.toLowerCase()) && !['host', 'connection', 'content-length'].includes(name.toLowerCase())) {
      result[name] = value;
    }
  }
  result[IDENTITY_HEADERS.client] = identity.clientId;
  result[IDENTITY_HEADERS.conversation] = identity.conversationId;
  result[IDENTITY_HEADERS.turn] = identity.turnId;
  result[IDENTITY_HEADERS.operation] = identity.operation;
  result[IDENTITY_HEADERS.clientVersion] = identity.clientVersion;
  if (identity.parentConversationId) result[IDENTITY_HEADERS.parent] = identity.parentConversationId;
  return result;
}

function targetForRequest(targetBaseUrl, incomingUrl, mountPath) {
  const incoming = new URL(incomingUrl, 'http://wrapper.local');
  const relativePath = incoming.pathname.startsWith(mountPath)
    ? incoming.pathname.slice(mountPath.length)
    : incoming.pathname;
  const target = new URL(targetBaseUrl);
  target.pathname = `${target.pathname.replace(/\/$/, '')}/${relativePath.replace(/^\//, '')}`;
  target.search = incoming.search;
  return target;
}

export async function startIdentityProxy({ targetBaseUrl, identity, mountPath = '/v1' }) {
  if (!targetBaseUrl || !identity?.conversationId || !identity?.clientId || !identity?.turnId
    || !identity?.clientVersion || !['new', 'resume', 'continue', 'fork'].includes(identity?.operation)) {
    throw new Error('targetBaseUrl and complete identity are required');
  }
  const observations = [];
  const server = http.createServer((request, response) => {
    const target = targetForRequest(targetBaseUrl, request.url, mountPath);
    const transport = target.protocol === 'https:' ? https : http;
    const headers = safeForwardHeaders(request.headers, identity);
    observations.push({
      method: request.method,
      path: target.pathname,
      conversationId: identity.conversationId,
      parentConversationId: identity.parentConversationId,
      turnId: identity.turnId,
    });
    const upstream = transport.request(target, { method: request.method, headers }, upstreamResponse => {
      const responseHeaders = { ...upstreamResponse.headers };
      delete responseHeaders.connection;
      delete responseHeaders['transfer-encoding'];
      response.writeHead(upstreamResponse.statusCode, responseHeaders);
      response.flushHeaders();
      pipeline(upstreamResponse, response, error => {
        if (error && !response.destroyed) response.destroy(error);
      });
    });
    const abortUpstream = () => { if (!upstream.destroyed) upstream.destroy(new Error('client-disconnected')); };
    request.once('aborted', abortUpstream);
    response.once('close', () => { if (!response.writableEnded) abortUpstream(); });
    upstream.once('error', error => {
      if (!response.headersSent) response.writeHead(502, { 'content-type': 'application/json' });
      if (!response.destroyed) response.end(JSON.stringify({ error: 'identity-wrapper-upstream', class: error.message === 'client-disconnected' ? 'cancelled' : 'network' }));
    });
    pipeline(request, upstream, error => {
      if (error && !upstream.destroyed) upstream.destroy(error);
    });
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  return {
    baseUrl: `http://127.0.0.1:${address.port}${mountPath}`,
    observations,
    close: () => new Promise((resolve, reject) => {
      server.closeAllConnections();
      server.close(error => error ? reject(error) : resolve());
    }),
  };
}

export const wrapperIdentityHeaders = IDENTITY_HEADERS;
