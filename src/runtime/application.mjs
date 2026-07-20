import crypto from 'node:crypto';
import http from 'node:http';
import path from 'node:path';

import { AccountingLedger } from '../accounting/ledger.mjs';
import { createManagementRuntimeServices } from '../management/runtime-services.mjs';
import { attachManagementClientError, createManagementHandler } from '../management/transport.mjs';
import { createManagementWebHandler } from '../management/web-assets.mjs';
import { AccountPseudonymizer, EventIngestor } from '../observability/events.mjs';
import { LiveEventHub } from '../observability/query.mjs';
import { SchedulerPolicy } from '../scheduling/policy.mjs';
import { SchedulerService } from '../scheduling/service.mjs';
import { CredentialVault } from '../security/credential-vault.mjs';
import { FileMasterKeyProvider } from '../security/key-provider.mjs';
import { SessionService } from '../sessions/service.mjs';
import { Phase2Store } from '../storage/store.mjs';
import { AssembledRequestGateway } from './gateway.mjs';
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
} = {}) {
  if (!config || typeof upstreamBaseUrl !== 'string' || !upstreamBaseUrl || (typeof pseudonymKey !== 'string' && !Buffer.isBuffer(pseudonymKey)) || pseudonymKey.length < 16) {
    throw new TypeError('phase2 application configuration is incomplete');
  }
  let store = null; let vault = null; let server = null; let managementServer = null; let gateway = null; let sessions = null; let schedulerService = null; let management = null;
  const module = {
    name: 'phase2-request-gateway',
    async start() {
      try {
        if (!['127.0.0.1', '::1', 'localhost'].includes(config.host)) throw new TypeError('management server host must be loopback');
        store = await Phase2Store.open({ dataDir: config.dataDir, lease: runtime.lease, acquireLease: false, now });
        vault = await CredentialVault.open({ store, keyProvider, now });
        sessions = new SessionService({ store, now });
        schedulerService = new SchedulerService({ store, policy: new SchedulerPolicy({ seed: 'phase2-application' }), now, ...scheduler });
        const pseudonymizer = new AccountPseudonymizer(pseudonymKey);
        const liveHub = new LiveEventHub({ latestCursor: store.eventDiagnostics().latestCursor });
        const derivedKey = label => crypto.createHmac('sha256', managementProtectionKey).update(label).digest();
        const activeOAuthService = oauthServiceFactory ? await oauthServiceFactory({ store, vault, keyProvider, now }) : oauthService;
        // Lazily resolved so it reflects the actually-bound model port even when
        // config.modelPort is 0; the model server binds below before any request lands.
        const modelOrigin = () => {
          const address = server?.address();
          if (!address || typeof address !== 'object') return null;
          return `http://${config.host === '::1' ? '[::1]' : config.host}:${address.port}`;
        };
        management = createManagementRuntimeServices({
          store, vault, keyProvider, runtime, config, pseudonymizer, pseudonymKey, schedulerService, sessionService: sessions,
          oauthService: activeOAuthService, liveHub, cursorKey: derivedKey('cursor'), handleKey: derivedKey('handle'),
          confirmationKey: derivedKey('restore-confirmation'), restoreExecutor: managementRestoreExecutor,
          restoreOrchestrator: managementRestoreOrchestrator, secretWriter: managementSecretWriter,
          secretConfigured: managementSecretConfigured, modelOrigin, now,
        });
        gateway = new AssembledRequestGateway({
          runtime, store, sessionService: sessions, schedulerService, credentialVault: vault,
          accountingLedger: new AccountingLedger({ store, now }), eventIngestor: new EventIngestor(store, { liveHub }),
          accountPseudonymizer: pseudonymizer, upstreamBaseUrl, config, fetchImpl, now,
          credentialRefresher: activeOAuthService ? accountId => activeOAuthService.refresh(accountId) : null,
        });
        server = http.createServer({ maxHeaderSize: config.headerBytes }, gateway.handle);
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
        await close(managementServer); managementServer = null;
        await close(server); server = null;
        vault?.close(); vault = null;
        await store?.close(); store = null;
        management = null;
        throw error;
      }
    },
    async check() { return { ready: Boolean(store && vault && server?.listening && managementServer?.listening) }; },
    async stop() {
      await close(managementServer); managementServer = null;
      await close(server); server = null;
      vault?.close(); vault = null;
      await store?.close(); store = null;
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
    get scheduler() { return schedulerService; },
    get management() { return management; },
    shutdown: options => runtime.shutdown(options),
  });
}
