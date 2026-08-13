import crypto from 'node:crypto';
import http from 'node:http';
import path from 'node:path';

import { AccountingLedger } from '../accounting/ledger.mjs';
import { GrokQuotaCollector } from '../accounting/grok-quota.mjs';
import { createManagementRuntimeServices } from '../management/runtime-services.mjs';
import { attachManagementClientError, createManagementHandler } from '../management/transport.mjs';
import { createManagementWebHandler } from '../management/web-assets.mjs';
import { AccountPseudonymizer, EventIngestor } from '../observability/events.mjs';
import { LiveEventHub } from '../observability/query.mjs';
import { SchedulerPolicy } from '../scheduling/policy.mjs';
import { PoolPolicyService } from '../scheduling/pool-policy-service.mjs';
import { SchedulerService } from '../scheduling/service.mjs';
import { CredentialVault } from '../security/credential-vault.mjs';
import { FileMasterKeyProvider } from '../security/key-provider.mjs';
import { SessionService } from '../sessions/service.mjs';
import { Phase2Store } from '../storage/store.mjs';
import { AssembledRequestGateway } from './gateway.mjs';
import { createGrokBillingProbe } from './grok-billing-probe.mjs';
import { RuntimeLifecycle } from './lifecycle.mjs';

export const phase2ApplicationContractVersion = 'grok-pool-phase2-application/v1';

function listen(server, { host, port }) {
  return new Promise((resolve, reject) => {
    const onError = error => { server.off('listening', onListening); reject(error); };
    const onListening = () => { server.off('error', onError); resolve(); };
    server.once('error', onError); server.once('listening', onListening); server.listen(port, host);
  });
}

function close(server) {
  if (!server?.listening) return Promise.resolve();
  return new Promise(resolve => {
    server.close(resolve);
    server.closeIdleConnections?.();
    // Long-lived management streams (notably SSE) remain active during a
    // maintenance handoff. Once lifecycle draining has finished, terminate
    // those sockets so the old listener can release its port for replacement.
    server.closeAllConnections?.();
  });
}

export async function startPhase2Application({
  config,
  upstreamBaseUrl,
  keyProvider = new FileMasterKeyProvider({ keyDir: path.join(config.dataDir, 'keys') }),
  pseudonymKey,
  fetchImpl = fetch,
  scheduler = {},
  now = () => new Date(),
  managementProtectionKey = crypto.randomBytes(32),
  managementHandlers = {},
  managementAuditSink = null,
  oauthService = null,
  oauthServiceFactory = null,
  managementRestoreExecutor = null,
  managementRestoreOrchestrator = null,
  managementSecretWriter = async () => {},
  managementSecretConfigured = () => false,
  managementWebRoot = path.resolve('dist/web'),
  quotaCollector = null,
  accessLogger = null,
  retentionLogger = null,
} = {}) {
  if (!config || typeof upstreamBaseUrl !== 'string' || !upstreamBaseUrl || (typeof pseudonymKey !== 'string' && !Buffer.isBuffer(pseudonymKey)) || pseudonymKey.length < 16) {
    throw new TypeError('phase2 application configuration is incomplete');
  }
  let store = null; let vault = null; let server = null; let managementServer = null; let gateway = null; let sessions = null; let poolPolicyService = null; let schedulerService = null; let management = null;
  let quotaTimer = null; let retentionTimer = null; let activeQuotaCollector = quotaCollector;
  const module = {
    name: 'phase2-request-gateway',
    async start() {
      try {
        if (!['127.0.0.1', '::1', 'localhost'].includes(config.host)) throw new TypeError('management server host must be loopback');
        store = await Phase2Store.open({ dataDir: config.dataDir, lease: runtime.lease, acquireLease: false, now });
        vault = await CredentialVault.open({ store, keyProvider, now });
        sessions = new SessionService({ store, now });
        poolPolicyService = new PoolPolicyService({ store, now });
        schedulerService = new SchedulerService({ store, policy: new SchedulerPolicy({ seed: 'phase2-application' }), poolPolicyService, now, ...scheduler });
        const pseudonymizer = new AccountPseudonymizer(pseudonymKey);
        const liveHub = new LiveEventHub({ latestCursor: store.eventDiagnostics().latestCursor });
        const derivedKey = label => crypto.createHmac('sha256', managementProtectionKey).update(label).digest();
        const activeOAuthService = oauthServiceFactory ? await oauthServiceFactory({ store, vault, keyProvider, now }) : oauthService;
        // M07-T03: provider-scoped quota collection. The ledger instance is shared with
        // the gateway; the collector deduplicates concurrent refreshes per account and
        // never touches scheduler capacity state.
        const accountingLedger = new AccountingLedger({ store, now });
        if (!activeQuotaCollector) {
          activeQuotaCollector = new GrokQuotaCollector({
            store, ledger: accountingLedger,
            probe: createGrokBillingProbe({ vault, fetchImpl, upstreamBaseUrl }),
            credentialRefresher: activeOAuthService ? accountId => activeOAuthService.refresh(accountId) : null,
            now,
          });
        }
        const refreshWithQuota = activeOAuthService ? async accountId => {
          const result = await activeOAuthService.refresh(accountId);
          activeQuotaCollector.collectAccount(accountId, { trigger: 'authorization' }).catch(() => {});
          return result;
        } : null;
        // Methods must be re-bound to the real instance: forwarding them with the proxy
        // as receiver fails the private-field brand check inside the OAuth service class.
        const quotaAwareOAuthService = activeOAuthService && refreshWithQuota
          ? new Proxy(activeOAuthService, {
            get: (target, property) => {
              if (property === 'refresh') return refreshWithQuota;
              const value = Reflect.get(target, property, target);
              return typeof value === 'function' ? value.bind(target) : value;
            },
          })
          : activeOAuthService;
        const collectAll = async () => {
          let afterId = '';
          for (;;) {
            const page = store.listAccounts({ afterId, limit: 100 });
            for (const account of page) {
              if (account.administrative_state !== 'enabled' || account.authorization_state !== 'authorized') continue;
              await activeQuotaCollector.collectAccount(account.id, { trigger: 'periodic' }).catch(() => {});
            }
            if (page.length < 100) break;
            afterId = page.at(-1).id;
          }
        };
        const quotaIntervalMs = Number.isSafeInteger(config.quotaObservationIntervalMs) && config.quotaObservationIntervalMs > 0 ? config.quotaObservationIntervalMs : 900_000;
        quotaTimer = setInterval(() => { void collectAll(); }, quotaIntervalMs);
        quotaTimer.unref();
        // The collector above is the only unbounded writer in the pool: the provider re-reports
        // every billing cycle it remembers on every poll, so quota_observations grew to 47k rows
        // in 20 days and nothing ever pruned it. Every O(n) read of that table — the dashboard's
        // among them — is a slower repeat of the same incident, so the pruning runs here, on the
        // same clock the collection does.
        const retentionIntervalMs = Number.isSafeInteger(config.quotaRetentionIntervalMs) && config.quotaRetentionIntervalMs > 0 ? config.quotaRetentionIntervalMs : 3_600_000;
        const retentionHorizonMs = Number.isSafeInteger(config.quotaRetentionHorizonMs) && config.quotaRetentionHorizonMs > 0 ? config.quotaRetentionHorizonMs : 604_800_000;
        const retentionBatchLimit = Number.isSafeInteger(config.quotaRetentionBatchLimit) && config.quotaRetentionBatchLimit > 0 ? config.quotaRetentionBatchLimit : 2_000;
        const compactQuota = () => {
          const executedAt = now();
          const summary = store.runQuotaRetention({
            cutoffAt: new Date(executedAt.getTime() - retentionHorizonMs).toISOString(),
            executedAt: executedAt.toISOString(), batchLimit: retentionBatchLimit,
          });
          if (summary.deleted > 0) retentionLogger?.(summary);
        };
        retentionTimer = setInterval(() => { try { compactQuota(); } catch { /* a failed pass retries on the next tick */ } }, retentionIntervalMs);
        retentionTimer.unref();
        // Lazily resolved so it reflects the actually-bound model port even when
        // config.modelPort is 0; the model server binds below before any request lands.
        const modelOrigin = () => {
          const address = server?.address();
          if (!address || typeof address !== 'object') return null;
          return `http://${config.host === '::1' ? '[::1]' : config.host}:${address.port}`;
        };
        management = createManagementRuntimeServices({
          store, vault, keyProvider, runtime, config, pseudonymizer, pseudonymKey, schedulerService, sessionService: sessions,
          oauthService: quotaAwareOAuthService, quotaCollector: activeQuotaCollector, liveHub, cursorKey: derivedKey('cursor'), handleKey: derivedKey('handle'),
          confirmationKey: derivedKey('restore-confirmation'), restoreExecutor: managementRestoreExecutor,
          restoreOrchestrator: managementRestoreOrchestrator, secretWriter: managementSecretWriter,
          secretConfigured: managementSecretConfigured, modelOrigin, now,
        });
        gateway = new AssembledRequestGateway({
          runtime, store, sessionService: sessions, schedulerService, credentialVault: vault,
          accountingLedger, eventIngestor: new EventIngestor(store, { liveHub }),
          accountPseudonymizer: pseudonymizer, upstreamBaseUrl, config, fetchImpl, now,
          credentialRefresher: refreshWithQuota,
          quotaCollector: activeQuotaCollector,
        });
        // Optional proxy access log. Requests rejected before admission (unsupported client
        // version, unclassified route) and stateless auxiliary passthroughs never reach the
        // requests table, so without this a retrying client is invisible in stored state.
        // Method, path, status and duration only — no headers, no bodies.
        const handleModelRequest = accessLogger
          ? (request, response) => {
            const startedAt = now().getTime();
            response.once('finish', () => accessLogger({ method: request.method, path: request.url, status: response.statusCode, durationMs: now().getTime() - startedAt }));
            return gateway.handle(request, response);
          }
          : gateway.handle;
        server = http.createServer({ maxHeaderSize: config.headerBytes }, handleModelRequest);
        await listen(server, { host: config.host, port: config.modelPort });
        let resolveManagementHandler;
        const managementHandlerReady = new Promise(resolve => { resolveManagementHandler = resolve; });
        managementServer = http.createServer({ maxHeaderSize: config.headerBytes }, async (request, response) => {
          const handlers = await managementHandlerReady;
          return request.url?.startsWith('/api/management/') ? handlers.api(request, response) : handlers.web(request, response);
        });
        attachManagementClientError(managementServer);
        await listen(managementServer, { host: config.host, port: config.managementPort });
        const managementOrigin = `http://${config.host === '::1' ? '[::1]' : config.host}:${managementServer.address().port}`;
        resolveManagementHandler({
          api: createManagementHandler({
            origin: managementOrigin, runtime, config, protectionKey: managementProtectionKey,
            handlers: { ...management.handlers, ...managementHandlers }, auditSink: managementAuditSink ?? management.auditSink, now,
          }),
          web: createManagementWebHandler({ webRoot: managementWebRoot }),
        });
      } catch (error) {
        if (quotaTimer) { clearInterval(quotaTimer); quotaTimer = null; }
        if (retentionTimer) { clearInterval(retentionTimer); retentionTimer = null; }
        await close(managementServer); managementServer = null;
        await close(server); server = null;
        vault?.close(); vault = null;
        await store?.close(); store = null;
        poolPolicyService = null;
        management = null;
        throw error;
      }
    },
    async check() { return { ready: Boolean(store && vault && server?.listening && managementServer?.listening) }; },
    async stop() {
      if (quotaTimer) { clearInterval(quotaTimer); quotaTimer = null; }
      if (retentionTimer) { clearInterval(retentionTimer); retentionTimer = null; }
      await close(managementServer); managementServer = null;
      await close(server); server = null;
      vault?.close(); vault = null;
      await store?.close(); store = null;
      poolPolicyService = null;
      management = null;
    },
  };
  const runtime = new RuntimeLifecycle(config, {
    modules: [module],
    schemaPreparer: async ({ dataDir, lease }) => {
      const bootstrap = await Phase2Store.open({ dataDir, lease, acquireLease: false, now });
      await bootstrap.close();
    },
  });
  await runtime.start();
  return Object.freeze({
    contractVersion: phase2ApplicationContractVersion,
    runtime,
    address: () => server?.address() ?? null,
    managementAddress: () => managementServer?.address() ?? null,
    managementOrigin: () => {
      const address = managementServer?.address();
      return address ? `http://${config.host === '::1' ? '[::1]' : config.host}:${address.port}` : null;
    },
    get store() { return store; },
    get vault() { return vault; },
    get gateway() { return gateway; },
    get sessions() { return sessions; },
    get poolPolicy() { return poolPolicyService; },
    get scheduler() { return schedulerService; },
    get management() { return management; },
    get quotaCollector() { return activeQuotaCollector; },
    shutdown: options => runtime.shutdown(options),
  });
}
