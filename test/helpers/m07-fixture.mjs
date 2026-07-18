import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { AccountingLedger } from '../../src/accounting/ledger.mjs';
import { AccountingReconciler } from '../../src/accounting/reconciliation.mjs';
import { Phase2Store } from '../../src/storage/store.mjs';

export const fixedAt = '2026-07-17T12:00:00.000Z';

export async function accountingFixture(t, { now = fixedAt } = {}) {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'grok-pool-m07-'));
  const clock = { value: now };
  const store = await Phase2Store.open({ dataDir, now: () => new Date(clock.value) });
  t.after(async () => { await store.close(); await fs.rm(dataDir, { recursive: true, force: true }); });
  const ledger = new AccountingLedger({ store, now: () => new Date(clock.value) });
  const reconciler = new AccountingReconciler({ store, now: () => new Date(clock.value) });
  return { dataDir, store, ledger, reconciler, clock };
}

export function createGraph(store, { accountId = crypto.randomUUID(), conversationId = crypto.randomUUID(), clientId = crypto.randomUUID(), turnId = crypto.randomUUID(), requestId = crypto.randomUUID(), attemptId = crypto.randomUUID(), ordinal = 1, at = fixedAt, createAccount = true } = {}) {
  if (createAccount) store.createAccount({ id: accountId, upstreamIdentityHash: crypto.createHash('sha256').update(accountId).digest('hex'), at });
  if (!store.rawForVerification('SELECT id FROM conversations WHERE id=?', conversationId).length) {
    store.createConversation({ id: conversationId, clientId, contextQuality: 'complete-cumulative-text-no-compaction', at });
    store.bindConversation({ conversationId, accountId, at });
  }
  store.createTurn({ id: turnId, conversationId, operation: 'continue', contextQuality: 'complete-cumulative-text-no-compaction', at });
  store.createRequest({ id: requestId, turnId, routeClass: 'model', at });
  store.createAttempt({ id: attemptId, requestId, accountId, ordinal, outputBoundary: 'no-output', sideEffectState: 'none', at });
  return { accountId, conversationId, clientId, turnId, requestId, attemptId };
}
