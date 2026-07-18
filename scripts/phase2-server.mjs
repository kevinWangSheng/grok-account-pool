import crypto from 'node:crypto';
import path from 'node:path';

import { loadRuntimeConfig } from '../src/runtime/config.mjs';
import { startPhase2Application } from '../src/runtime/application.mjs';
import { FileMasterKeyProvider } from '../src/security/key-provider.mjs';

const loaded = await loadRuntimeConfig({ file: process.env.GROK_POOL_CONFIG || undefined });
const config = loaded.values;
const upstreamBaseUrl = process.env.GROK_POOL_UPSTREAM || 'https://cli-chat-proxy.grok.com/v1';
const keyProvider = new FileMasterKeyProvider({ keyDir: path.join(config.dataDir, 'keys') });
const master = await keyProvider.ensure(1);
let pseudonymKey;
try { pseudonymKey = crypto.createHmac('sha256', master).update('grok-pool/account-pseudonym/v1').digest(); }
finally { master.fill(0); }

const application = await startPhase2Application({ config, upstreamBaseUrl, keyProvider, pseudonymKey });
pseudonymKey.fill(0);
const address = application.address();
process.stdout.write(`phase2-ready:${address.address}:${address.port}\n`);
process.stdout.write(`management-ready:${application.managementOrigin()}\n`);

let stopping = false;
const stop = async signal => {
  if (stopping) return;
  stopping = true;
  try { await application.shutdown(); process.stdout.write(`phase2-stopped:${signal}\n`); process.exitCode = 0; }
  catch { process.exitCode = 1; }
};
process.once('SIGINT', () => void stop('SIGINT'));
process.once('SIGTERM', () => void stop('SIGTERM'));
