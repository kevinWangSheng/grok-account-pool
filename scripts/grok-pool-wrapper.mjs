#!/usr/bin/env node
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';

import {
  loadOrCreateWrapperClientId, readRecentConversation, resolveWrapperIdentity, startIdentityProxy, writeRecentConversation,
} from '../src/protocol/identity-wrapper.mjs';

const args = process.argv.slice(2);
const cwd = process.cwd();
const stateFile = path.resolve(process.env.GROK_POOL_WRAPPER_STATE ?? '.local/wrapper-sessions.json');
const targetBaseUrl = process.env.GROK_POOL_BASE_URL ?? 'http://127.0.0.1:4789/v1';
const executable = process.env.GROK_POOL_GROK_BIN ?? 'grok';
const clientId = loadOrCreateWrapperClientId(`${stateFile}.client-id`);
const versionOutput = spawnSync(executable, ['--version'], { encoding: 'utf8' });
const clientVersion = versionOutput.stdout?.match(/\b(\d+\.\d+\.\d+)\b/)?.[1];
if (!clientVersion || versionOutput.status !== 0) {
  console.error('grok-pool-wrapper: unable-to-detect-client-version');
  process.exit(2);
}

let resolved;
try {
  resolved = resolveWrapperIdentity(args, {
    recentConversation: readRecentConversation(stateFile, cwd),
    clientId,
    clientVersion,
  });
} catch (error) {
  console.error(`grok-pool-wrapper: ${error.message}`);
  process.exit(2);
}

const proxy = await startIdentityProxy({ targetBaseUrl, identity: resolved.identity });
writeRecentConversation(stateFile, cwd, resolved.identity.conversationId);
const child = spawn(executable, resolved.forwardedArgs, {
  cwd,
  env: { ...process.env, GROK_CLI_CHAT_PROXY_BASE_URL: proxy.baseUrl },
  stdio: 'inherit',
});
const signals = ['SIGINT', 'SIGTERM'];
for (const signal of signals) process.once(signal, () => child.kill(signal));
const exit = await new Promise(resolve => child.once('exit', (code, signal) => resolve({ code, signal })));
await proxy.close();
if (exit.signal) process.kill(process.pid, exit.signal);
process.exit(exit.code ?? 1);
