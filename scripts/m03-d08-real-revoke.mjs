#!/usr/bin/env node
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const ACK = 'REVOKE_ACCOUNT_2_AND_REQUIRE_REAUTHORIZATION';
if (process.env.GROK_POOL_REAL_D08 !== ACK || process.env.GROK_POOL_D08_ACCOUNT_SLOT !== '2') {
  console.error(`m03-d08-real-revoke: set GROK_POOL_REAL_D08=${ACK} and GROK_POOL_D08_ACCOUNT_SLOT=2`);
  process.exit(2);
}

const storePath = path.resolve(process.env.GROK_POOL_STORE ?? 'accounts.json');
const stateDir = path.resolve('.local/d08');
const statePath = path.join(stateDir, 'pending-reauthorization.json');
const issuer = process.env.GROK_POOL_OIDC_ISSUER ?? 'https://auth.x.ai';
const clientId = 'b1a00492-073a-47ea-816f-4c329264a828';

function readAccounts() {
  const accounts = JSON.parse(fs.readFileSync(storePath, 'utf8'));
  if (!Array.isArray(accounts) || accounts.length !== 2) throw new Error('exactly two accounts are required');
  if (new Set(accounts.map(account => account?.id)).size !== 2) throw new Error('two distinct account identities are required');
  if (accounts.some(account => typeof account?.refresh_token !== 'string' || !account.refresh_token)) throw new Error('complete refresh credentials are required');
  return accounts;
}

function writeAccounts(accounts) {
  const temporary = `${storePath}.d08-tmp`;
  const fd = fs.openSync(temporary, 'w', 0o600);
  try {
    fs.writeFileSync(fd, `${JSON.stringify(accounts, null, 2)}\n`);
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  fs.chmodSync(temporary, 0o600);
  fs.renameSync(temporary, storePath);
  fs.chmodSync(storePath, 0o600);
}

function digest(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

async function formPost(url, values) {
  return fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(values),
  });
}

const discoveryResponse = await fetch(`${issuer}/.well-known/openid-configuration`);
if (!discoveryResponse.ok) throw new Error(`OIDC discovery failed with ${discoveryResponse.status}`);
const discovery = await discoveryResponse.json();
if (!discovery.token_endpoint || !discovery.revocation_endpoint) throw new Error('OIDC token/revocation endpoint is unavailable');

const accounts = readAccounts();
const target = accounts[1];
const originalCredential = target.refresh_token;
const refreshResponse = await formPost(discovery.token_endpoint, {
  grant_type: 'refresh_token',
  refresh_token: originalCredential,
  client_id: clientId,
});
if (!refreshResponse.ok) throw new Error(`pre-revocation refresh failed with ${refreshResponse.status}`);
const refreshed = await refreshResponse.json();
if (typeof refreshed.access_token !== 'string' || !refreshed.access_token) throw new Error('pre-revocation access token is missing');
const activeRefreshCredential = typeof refreshed.refresh_token === 'string' && refreshed.refresh_token
  ? refreshed.refresh_token : originalCredential;
if (activeRefreshCredential !== originalCredential) {
  accounts[1] = { ...target, refresh_token: activeRefreshCredential };
  writeAccounts(accounts);
}

fs.mkdirSync(stateDir, { recursive: true, mode: 0o700 });
fs.chmodSync(stateDir, 0o700);
fs.writeFileSync(statePath, `${JSON.stringify({
  schemaVersion: 1,
  createdAt: new Date().toISOString(),
  accountSlot: 2,
  accountIdentityHash: digest(String(target.id)),
  revokedCredentialHash: digest(activeRefreshCredential),
  accountCountBefore: accounts.length,
}, null, 2)}\n`, { mode: 0o600 });
fs.chmodSync(statePath, 0o600);

const revokeResponse = await formPost(discovery.revocation_endpoint, {
  token: activeRefreshCredential,
  token_type_hint: 'refresh_token',
  client_id: clientId,
});
const rejectedRefresh = await formPost(discovery.token_endpoint, {
  grant_type: 'refresh_token',
  refresh_token: activeRefreshCredential,
  client_id: clientId,
});
let rejectedClass = null;
try {
  const body = await rejectedRefresh.json();
  rejectedClass = typeof body?.error === 'string' && /^[a-z0-9_.-]{1,80}$/i.test(body.error) ? body.error : 'unclassified';
} catch {
  rejectedClass = 'non-json';
}

const report = {
  taskId: 'M03-D08-real-revoke',
  date: new Date().toISOString(),
  fixture: 'account-2-explicit-disposable',
  effects: ['real-refresh', 'possible-server-refresh-rotation', 'remote-refresh-token-revocation', 'account-2-requires-reauthorization'],
  observations: {
    preRevocationRefreshStatus: refreshResponse.status,
    serverRotatedRefreshCredential: activeRefreshCredential !== originalCredential,
    revocationStatus: revokeResponse.status,
    rejectedRefreshStatus: rejectedRefresh.status,
    rejectedRefreshClass: rejectedClass,
    accountCountPreserved: readAccounts().length === 2,
    pendingRecoveryMarkerPrivate: (fs.statSync(statePath).mode & 0o777) === 0o600,
  },
};
report.accepted = revokeResponse.ok && !rejectedRefresh.ok && report.observations.accountCountPreserved;
console.log(JSON.stringify(report, null, 2));
if (!report.accepted) process.exitCode = 1;
