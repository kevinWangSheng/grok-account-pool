import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

import { createOperationalEvent, EventIngestor } from '../src/observability/events.mjs';
import { OAuthLifecycleService } from '../src/accounts/oauth-lifecycle.mjs';
import { startManagedPhase2Application } from '../src/runtime/managed-application.mjs';
import { InMemoryMasterKeyProvider } from '../src/security/key-provider.mjs';

const root = process.env.PHASE3_PRODUCT_DATA_DIR ?? await fs.mkdtemp(path.join(os.tmpdir(), 'grok-pool-phase3-product-'));
const managementPort = Number(process.env.PHASE3_PRODUCT_PORT ?? 4174);
const scaleFixture = process.env.PHASE3_PRODUCT_SCALE === 'large';
const upstream = http.createServer((_request, response) => response.writeHead(404).end());
await new Promise(resolve => upstream.listen(0, '127.0.0.1', resolve));
const keyProvider = new InMemoryMasterKeyProvider();
const oauthServiceFactory = ({ store, vault, keyProvider: oauthKeys, now }) => new OAuthLifecycleService({
  store, vault, keyProvider: oauthKeys, now, clientId: 'phase3-product-client', authorizationEndpoint: 'https://identity.invalid/authorize',
  redirectUri: `http://127.0.0.1:${managementPort}/oauth/callback`, scopes: ['openid', 'profile'],
  provider: {
    exchangeCode: async ({ code }) => ({ accessToken: `fixture-access-${code}`, refreshToken: `fixture-refresh-${code}`, expiresAt: new Date(Date.now() + 3_600_000).toISOString(), tokenType: 'bearer', idToken: `fixture-id-token-${code}` }),
    refresh: async () => ({ accessToken: 'fixture-access-refreshed', refreshToken: 'fixture-refresh-refreshed', expiresAt: new Date(Date.now() + 3_600_000).toISOString(), tokenType: 'bearer' }),
  },
  identityVerifier: async ({ tokens }) => ({ issuer: 'https://identity.invalid', subject: `phase3-product-${tokens.idToken}`, profileSource: 'verified-id-token', planClass: 'test', planSource: 'fixture', capabilities: ['chat'], capabilitiesSource: 'fixture', quality: 'authoritative' }),
});
const supervisor = await startManagedPhase2Application({
  config: {
    dataDir: path.join(root, 'data'), host: '127.0.0.1', modelPort: 0, managementPort,
    schemaMinVersion: 6, schemaMaxVersion: 6, requestTimeoutMs: 10_000, idleStreamTimeoutMs: 5_000,
    shutdownGraceMs: 2_000, modelConcurrency: 8, managementConcurrency: 16,
    managementRateLimit: 2_000, managementRateWindowMs: 60_000,
    modelBodyBytes: 1024 * 1024, managementBodyBytes: 1024 * 1024, headerBytes: 64 * 1024,
  },
  upstreamBaseUrl: `http://127.0.0.1:${upstream.address().port}/v1`, keyProvider,
  pseudonymKey: 'phase3-product-pseudonym-key-32-bytes', managementProtectionKey: 'phase3-product-protection-key-at-least-32-bytes',
  oauthServiceFactory,
});

const application = supervisor.application; const store = application.store;

function fixtureUuid(prefix, index) {
  return `${prefix}-0000-4000-8000-${index.toString(16).padStart(12, '0')}`;
}

function persistEvent(event) {
  return store.ingestEvent({
    eventId: event.eventId, eventType: event.eventType,
    requestId: event.correlation.requestId, turnId: event.correlation.turnId,
    attemptId: event.correlation.attemptId, conversationId: event.correlation.conversationId,
    causalEventId: event.causalEventId, sequence: event.sequence,
    observedAt: event.observedAt,
    payload: {
      contractVersion: event.contractVersion, producer: event.producer,
      sourceObservationId: event.sourceObservationId, migrationId: event.correlation.migrationId,
      accountPseudonym: event.accountPseudonym, data: event.data,
    },
  });
}

function seedLargeFixture() {
  const observedBase = Date.parse('2026-07-17T12:00:00.000Z');
  store.transaction(() => {
    for (let index = 0; index < 1_000; index += 1) {
      const accountId = fixtureUuid('a0000000', index);
      store.createAccount({
        id: accountId,
        upstreamIdentityHash: crypto.createHash('sha256').update(`phase3-scale-account-${index}`).digest('hex'),
        label: `Scale account ${index.toString().padStart(4, '0')}`,
        authorizationState: 'authorized', healthState: 'healthy', priority: index % 11,
        at: new Date(observedBase + index).toISOString(),
      });
    }
    for (let index = 0; index < 1_000; index += 1) {
      store.createConversation({
        id: fixtureUuid('c0000000', index), clientId: fixtureUuid('b0000000', index),
        contextQuality: 'complete-cumulative-text-no-compaction', ownershipQuality: 'portable',
        at: new Date(observedBase + index).toISOString(),
      });
    }
    for (let index = 0; index < 10_000; index += 1) {
      const sessionIndex = index % 1_000;
      const accountId = fixtureUuid('a0000000', sessionIndex);
      const conversationId = fixtureUuid('c0000000', sessionIndex);
      const turnId = fixtureUuid('d0000000', index);
      const requestId = fixtureUuid('e0000000', index);
      const attemptId = fixtureUuid('f0000000', index);
      const observedAt = new Date(observedBase + index).toISOString();
      store.createTurn({ id: turnId, conversationId, operation: 'continue', state: 'completed', contextQuality: 'complete-cumulative-text-no-compaction', at: observedAt });
      store.createRequest({ id: requestId, turnId, routeClass: 'model', state: 'completed', at: observedAt });
      store.createAttempt({ id: attemptId, requestId, accountId, ordinal: 1, state: 'completed', outputBoundary: 'complete', sideEffectState: 'none', at: observedAt });
      persistEvent(createOperationalEvent({
        eventType: 'runtime.request.completed', sourceObservationId: `phase3-scale-completed-${index}`, sequence: 1,
        observedAt, producer: 'M01', requestId, attemptId, turnId, conversationId,
        accountPseudonym: application.management.accountService.pseudonym(accountId),
        data: { outcome: 'completed', status: 200, durationMs: index % 23 },
      }));
    }
  });
}

function seedRegularFixture() {
  const account = crypto.randomUUID();
  application.management.accountService.register({ id: account, upstreamIdentityHash: '8'.repeat(64), label: 'Northstar', idempotencyKey: 'phase3-product-register-0001', actorType: 'fixture-owner', reasonCode: 'fixture.register' });
  const conversation = crypto.randomUUID(); const client = crypto.randomUUID(); const turn = crypto.randomUUID(); const request = crypto.randomUUID(); const attempt = crypto.randomUUID();
  const observedAt = new Date().toISOString();
  store.createConversation({ id: conversation, clientId: client, at: observedAt });
  store.createTurn({ id: turn, conversationId: conversation, operation: 'new', at: observedAt });
  store.createRequest({ id: request, turnId: turn, routeClass: 'model', at: observedAt });
  store.createAttempt({ id: attempt, requestId: request, accountId: account, ordinal: 1, at: observedAt });
  store.createMigration({ id: crypto.randomUUID(), conversationId: conversation, turnId: turn, sourceAccountId: account, targetAccountId: null, state: 'manual-action', reasonCode: 'phase3-product-recovery', contextQuality: 'complete', ownershipQuality: 'authoritative', at: observedAt });
  store.recordUsageObservation({ id: crypto.randomUUID(), sourceObservationId: 'phase3-product-usage', attemptId: attempt, category: 'total', tokenCount: 128, source: 'synthetic-upstream', quality: 'authoritative', freshnessState: 'fresh', observedAt });
  store.recordQuotaObservation({ id: crypto.randomUUID(), sourceObservationId: 'phase3-product-quota', accountId: account, metric: 'remaining-percent', numericValue: 84, unit: 'percent', source: 'synthetic-upstream', quality: 'authoritative', freshnessState: 'fresh', capacityClass: 'available', observedAt });
  new EventIngestor(store, { liveHub: application.management.liveHub }).ingest(createOperationalEvent({
    eventType: 'runtime.request.completed', sourceObservationId: 'phase3-product-completed', sequence: 1,
    observedAt, producer: 'M01', requestId: request, attemptId: attempt, turnId: turn, conversationId: conversation,
    accountPseudonym: application.management.accountService.pseudonym(account), data: { outcome: 'completed', status: 200, durationMs: 12 },
  }));
}

if (scaleFixture) seedLargeFixture(); else seedRegularFixture();

process.stdout.write(`phase3 product http://127.0.0.1:${managementPort} fixture=${scaleFixture ? 'large' : 'regular'}\n`);
let closing = false;
async function close() {
  if (closing) return; closing = true;
  await supervisor.shutdown(); upstream.closeAllConnections?.(); await new Promise(resolve => upstream.close(resolve));
  if (!process.env.PHASE3_PRODUCT_DATA_DIR) await fs.rm(root, { recursive: true, force: true });
  process.exit(0);
}
for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => void close());
