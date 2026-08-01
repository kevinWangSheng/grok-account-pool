import crypto from 'node:crypto';
import path from 'node:path';

import { AccountingQueryService } from '../accounting/query-service.mjs';
import { AccountManagementService } from '../accounts/management-service.mjs';
import { AccountService } from '../accounts/service.mjs';
import { ManagementObservabilityService } from '../observability/management-service.mjs';
import { RequestManagementQuery } from '../observability/management-query.mjs';
import { OperationalAnalyticsQuery } from '../observability/operational-analytics.mjs';
import { HistoricalReportQuery } from '../observability/report-analytics.mjs';
import { LiveEventHub } from '../observability/query.mjs';
import { MigrationManagementQuery } from '../recovery/management-query.mjs';
import { MigrationService } from '../recovery/migration-service.mjs';
import { SchedulerQueryService } from '../scheduling/query-service.mjs';
import { SessionManagementQuery } from '../sessions/management-query.mjs';
import { ManagementMaintenanceService } from '../storage/maintenance-service.mjs';
import { ManagementSettingsService } from '../storage/settings-service.mjs';
import { createT02Handlers } from './domains/t02.mjs';
import { createT03ManagementHandlers } from './domains/t03.mjs';
import { M10T04DomainService } from './domains/t04-service.mjs';

function key(value, label) {
  if ((typeof value !== 'string' && !Buffer.isBuffer(value)) || value.length < 16) throw new TypeError(`${label} must contain at least 16 bytes`);
  return value;
}

export function createManagementRuntimeServices({
  store, vault, keyProvider, runtime, config, pseudonymizer, pseudonymKey, schedulerService, sessionService,
  oauthService = null, quotaCollector = null, liveHub = null, cursorKey, handleKey, confirmationKey,
  backupRoot = null, restoreExecutor = null,
  restoreOrchestrator = null, secretWriter = async () => {}, secretConfigured = () => false,
  modelOrigin = null,
  now = () => new Date(),
} = {}) {
  if (!store || !vault || !keyProvider || !runtime || !config || !pseudonymizer || !sessionService) throw new TypeError('management runtime dependencies are required');
  const cursors = key(cursorKey, 'management cursor key');
  const handles = key(handleKey, 'management handle key');
  const confirmations = key(confirmationKey, 'restore confirmation key');
  const accountService = new AccountService({ store, pseudonymKey: key(pseudonymKey, 'account pseudonym key'), now });
  const schedulerQuery = new SchedulerQueryService({ store, schedulerService });
  const accountingQuery = new AccountingQueryService({ store, pseudonymizer, cursorKey: cursors, now });
  const requests = new RequestManagementQuery({ store, cursorKey: cursors, pseudonymizer, now });
  const sessions = new SessionManagementQuery({ store, cursorKey: cursors, pseudonymizer, now });
  const migrations = new MigrationManagementQuery({ store, cursorKey: cursors, pseudonymizer, now });
  const migrationService = new MigrationService({ store, sessionService, now });
  const hub = liveHub ?? new LiveEventHub({ latestCursor: store.eventDiagnostics().latestCursor });
  const observability = new ManagementObservabilityService({ store, liveHub: hub });
  const accountManagement = new AccountManagementService({ accountService, oauthService, quotaCollector, schedulerQuery, accountingQuery, requestQuery: requests, sessionQuery: sessions, observabilityQuery: observability, handleKey: handles, now });
  const settings = new ManagementSettingsService({ store, secretWriter, secretConfigured, now });
  const maintenance = new ManagementMaintenanceService({ store, keyProvider, backupRoot: backupRoot ?? `${path.resolve(config.dataDir)}.backups`, confirmationKey: confirmations, restoreExecutor, now });
  const t04 = new M10T04DomainService({ settings, maintenance, observability, runtime, restoreOrchestrator, now });
  const operationalQuery = new OperationalAnalyticsQuery({ store, sessions, now });
  const reports = new HistoricalReportQuery({ store, analytics: operationalQuery, pseudonymizer, now });
  const t02 = createT02Handlers({ accountManagement, runtime, operationalQuery, accountingQuery, snapshotScope: operation => store.readSnapshot(operation), modelOrigin });
  const migrationActions = {
    recover: ({ migrationId, expectedRevision, idempotencyKey, actor, correlationId }) => store.transaction(() => {
      const operationType = `migration.recover:${migrationId}:${expectedRevision}`;
      const replay = store.getIdempotency(idempotencyKey);
      if (replay) {
        if (replay.operation_type !== operationType) throw Object.assign(new Error('migration recovery idempotency conflict'), { code: 'idempotency-conflict' });
        return Object.freeze({ replayed: true, operationId: 'recoverMigration', status: 'succeeded', auditId: replay.result_reference, migration: migrations.detail(migrationId) });
      }
      const before = store.getMigration(migrationId);
      if (!before) throw Object.assign(new Error('migration does not exist'), { code: 'not-found' });
      const revision = Number(String(expectedRevision).replace(/^revision-/, ''));
      if (!Number.isSafeInteger(revision) || revision !== before.version) throw Object.assign(new Error('migration revision changed'), { code: 'compare-and-set-conflict' });
      const outcome = migrationService.recoverOne(migrationId);
      const observedAt = now().toISOString(); const auditId = crypto.randomUUID();
      store.appendAudit({ auditId, actorType: actor, action: 'migration.recover', targetType: 'migration', targetPseudonym: migrationId, observedAt, payload: { previousState: before.state, state: outcome.state, correlationId } });
      store.recordIdempotency({ operationKey: idempotencyKey, operationType, resultReference: auditId, at: observedAt });
      return Object.freeze({ replayed: false, operationId: 'recoverMigration', status: outcome.state === 'manual-action' ? 'recoverable' : 'succeeded', auditId, migration: migrations.detail(migrationId) });
    }),
  };
  const t03 = createT03ManagementHandlers({ requests, sessions, migrations, accounting: accountingQuery, reports, migrationActions });
  const handlers = Object.freeze({ ...t02, ...t03, ...t04.handlerCandidates() });
  const auditSink = record => {
    const observedAt = now().toISOString();
    store.appendAudit({
      auditId: crypto.randomUUID(), actorType: record.actor ?? 'unknown', action: `management.${record.operationId}.${record.outcome}`,
      targetType: 'management-operation', targetPseudonym: record.operationId, observedAt,
      payload: { correlationId: record.correlationId, outcome: record.outcome, code: record.code ?? null },
    });
  };
  return Object.freeze({ handlers, auditSink, liveHub: hub, accountService, accountManagement, accountingQuery, schedulerQuery, requests, sessions, migrations, migrationService, observability, operationalQuery, reports, settings, maintenance, t04 });
}
