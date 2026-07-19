import crypto from 'node:crypto';

export const oauthTransactionEnvelopeContractVersion = 'grok-pool-oauth-transaction-envelope/v1';

function aad(id, keyVersion) { return Buffer.from(`${oauthTransactionEnvelopeContractVersion}\0${id}\0${keyVersion}`); }

export function sealOAuthTransaction(payload, { id, keyVersion, key, randomBytes = crypto.randomBytes }) {
  const plaintext = Buffer.from(JSON.stringify({ contract: oauthTransactionEnvelopeContractVersion, ...payload })); const nonce = randomBytes(12);
  if (!Buffer.isBuffer(nonce) || nonce.length !== 12) { plaintext.fill(0); throw new Error('oauth-envelope-nonce-invalid'); }
  try { const cipher = crypto.createCipheriv('aes-256-gcm', key, nonce); cipher.setAAD(aad(id, keyVersion)); const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]); return { nonce, ciphertext, authTag: cipher.getAuthTag() }; }
  finally { plaintext.fill(0); }
}

export function openOAuthTransaction(row, key) {
  let plaintext;
  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, row.nonce); decipher.setAAD(aad(row.id, row.key_version)); decipher.setAuthTag(row.auth_tag); plaintext = Buffer.concat([decipher.update(row.ciphertext), decipher.final()]);
    // `state` is optional: envelopes sealed before manual-code completion existed
    // carry only verifier/oidcNonce and remain valid.
    const value = JSON.parse(plaintext); if (value.contract !== oauthTransactionEnvelopeContractVersion || typeof value.verifier !== 'string' || typeof value.oidcNonce !== 'string' || (value.state !== undefined && typeof value.state !== 'string')) throw new Error(); return value;
  } catch { throw new Error('oauth-envelope-authentication-failed'); }
  finally { plaintext?.fill(0); }
}

export function reencryptOAuthTransaction(row, { oldKey, newKey, newKeyVersion, randomBytes = crypto.randomBytes }) {
  const value = openOAuthTransaction(row, oldKey);
  const payload = { verifier: value.verifier, oidcNonce: value.oidcNonce, ...(value.state !== undefined ? { state: value.state } : {}) };
  return { id: row.id, version: row.version, ...sealOAuthTransaction(payload, { id: row.id, keyVersion: newKeyVersion, key: newKey, randomBytes }) };
}
