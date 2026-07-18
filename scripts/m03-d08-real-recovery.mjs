#!/usr/bin/env node
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const storePath = path.resolve(process.env.GROK_POOL_STORE ?? 'accounts.json');
const statePath = path.resolve('.local/d08/pending-reauthorization.json');
const issuer = process.env.GROK_POOL_OIDC_ISSUER ?? 'https://auth.x.ai';
const clientId = 'b1a00492-073a-47ea-816f-4c329264a828';

if (process.env.GROK_POOL_REAL_D08_RECOVERY !== 'VERIFY_REAUTHORIZED_ACCOUNT_2') {
  console.error('m03-d08-real-recovery: set GROK_POOL_REAL_D08_RECOVERY=VERIFY_REAUTHORIZED_ACCOUNT_2');
  process.exit(2);
}
if (!fs.existsSync(statePath)) throw new Error('pending D08 reauthorization marker is missing');

const marker = JSON.parse(fs.readFileSync(statePath, 'utf8'));
const accounts = JSON.parse(fs.readFileSync(storePath, 'utf8'));
if (!Array.isArray(accounts) || accounts.length !== marker.accountCountBefore || accounts.length !== 2) throw new Error('account count changed during D08 recovery');
const target = accounts[1];
const digest = value => crypto.createHash('sha256').update(value).digest('hex');
if (digest(String(target?.id)) !== marker.accountIdentityHash) throw new Error('reauthorized account identity does not match the revoked fixture');
if (typeof target?.refresh_token !== 'string' || !target.refresh_token) throw new Error('reauthorized refresh credential is missing');
if (digest(target.refresh_token) === marker.revokedCredentialHash) throw new Error('reauthorization did not replace the revoked credential');

const discoveryResponse = await fetch(`${issuer}/.well-known/openid-configuration`);
if (!discoveryResponse.ok) throw new Error(`OIDC discovery failed with ${discoveryResponse.status}`);
const discovery = await discoveryResponse.json();
const refreshResponse = await fetch(discovery.token_endpoint, {
  method: 'POST',
  headers: { 'content-type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: target.refresh_token, client_id: clientId }),
});
if (!refreshResponse.ok) throw new Error(`reauthorized refresh failed with ${refreshResponse.status}`);
const refreshed = await refreshResponse.json();
if (typeof refreshed.access_token !== 'string' || !refreshed.access_token) throw new Error('reauthorized access token is missing');

const replacement = typeof refreshed.refresh_token === 'string' && refreshed.refresh_token ? refreshed.refresh_token : target.refresh_token;
if (replacement !== target.refresh_token) {
  accounts[1] = { ...target, refresh_token: replacement };
  const temporary = `${storePath}.d08-recovery-tmp`;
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

const report = {
  taskId: 'M03-D08-real-recovery',
  date: new Date().toISOString(),
  fixture: 'reauthorized-account-2',
  observations: {
    identityDeduplicated: true,
    accountCountPreserved: accounts.length === 2,
    revokedCredentialReplaced: true,
    refreshStatus: refreshResponse.status,
    serverRotatedRefreshCredential: replacement !== target.refresh_token,
  },
  accepted: true,
};
fs.unlinkSync(statePath);
console.log(JSON.stringify(report, null, 2));
