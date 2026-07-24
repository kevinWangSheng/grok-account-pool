import { assertContentFree } from '../../storage/store.mjs';

export const m10T04DomainContractVersion = 'grok-pool-m10-t04-domain/v1';

export class M10T04DomainService {
  constructor({ settings, maintenance, observability, runtime, restoreOrchestrator = null, compatibility = {}, now = () => new Date() } = {}) {
    if (!settings || !maintenance || !observability || !runtime) throw new TypeError('M10-T04 domain dependencies are required');
    this.settings = settings; this.maintenance = maintenance; this.observability = observability; this.runtime = runtime; this.restoreOrchestrator = restoreOrchestrator; this.compatibilityInfo = compatibility; this.now = now;
  }

  settingsSchema() { return this.settings.read(); }
  updateSettings(input) { return this.settings.update(input); }
  backups() { return Object.freeze({ items: this.maintenance.listBackups() }); }
  createBackup(input) { return this.maintenance.createBackup(input); }
  backupStatus(id) { return this.maintenance.status(id); }
  restorePreflight(input) { return this.maintenance.preflightRestore(input); }
  restoreConfirm(input) { return this.maintenance.confirmRestore(input); }
  async restoreStatus(id) {
    const catalog = this.maintenance.status(id); const handoff = await this.restoreOrchestrator?.status?.();
    if (!handoff || handoff.restoreId !== id) return catalog;
    const status = handoff.phase === 'completed' ? 'succeeded' : ['failed', 'restart-failed'].includes(handoff.phase) ? 'failed' : 'running';
    return Object.freeze({ ...(catalog ?? { kind: 'restore', restoreId: id }), status, phase: handoff.phase, recovered: handoff.recovered, updatedAt: handoff.updatedAt, ...(handoff.reasonCode ? { reasonCode: handoff.reasonCode } : {}) });
  }
  audit(input) { return this.observability.auditPage(input); }
  events(input) { return this.observability.subscribe(input); }

  compatibility() {
    return Object.freeze({ apiVersion: 'v1', schemaVersion: '1.0.0', productVersion: this.compatibilityInfo.productVersion ?? '0.1.0', protocolVersion: this.compatibilityInfo.protocolVersion ?? 'unknown', status: this.compatibilityInfo.status ?? 'supported', conditional: Object.freeze([...(this.compatibilityInfo.conditional ?? [])]) });
  }

  async health() {
    const health = await this.runtime.checkHealth();
    const status = !health.live ? 'unavailable' : health.ready ? 'healthy' : health.degraded ? 'degraded' : 'blocked';
    return Object.freeze({ status, live: health.live, ready: health.ready, degraded: health.degraded, activeRequests: health.activeRequests, dependencies: Object.freeze((health.problems ?? []).map(problem => Object.freeze({ code: problem.code, status: 'degraded' }))) });
  }

  async readiness() { const health = await this.health(); return Object.freeze({ ready: health.ready, status: health.ready ? 'ready' : health.status, blockers: health.dependencies }); }

  async diagnostics() {
    const [health, readiness] = await Promise.all([this.health(), this.readiness()]);
    const dto = { contractVersion: m10T04DomainContractVersion, generatedAt: this.now().toISOString(), compatibility: this.compatibility(), health, readiness, observability: this.observability.diagnostics(), settingsRevision: this.settings.read().revision };
    assertContentFree(dto); return Object.freeze(dto);
  }

  async diagnosticDownload() {
    const body = `${JSON.stringify(await this.diagnostics(), null, 2)}\n`;
    return Object.freeze({ filename: `grok-pool-diagnostics-${this.now().toISOString().slice(0, 10)}.json`, mediaType: 'application/json', bytes: Buffer.byteLength(body), body });
  }

  handlerCandidates() {
    return Object.freeze({
      getCompatibility: async () => { const value = this.compatibility(); return { status: 200, body: { apiVersion: value.apiVersion, schemaVersion: value.schemaVersion, productVersion: value.productVersion, status: value.status, namespace: '/api/management/v1', capabilities: { transport: 'executable', domainApis: 'executable' } } }; },
      getHealth: async () => ({ status: 200, body: await this.health() }),
      getReadiness: async () => ({ status: 200, body: await this.readiness() }),
      getSettings: async () => ({ status: 200, body: this.settingsSchema() }),
      updateSettings: async ({ body, mutationContext }) => ({ status: 200, body: await this.updateSettings({ changes: body.changes, expectedRevision: Number(String(mutationContext.precondition).replace(/^revision-/, '')), idempotencyKey: mutationContext.idempotencyKey, actor: mutationContext.actor }) }),
      listBackups: async () => ({ status: 200, body: this.backups() }),
      createBackup: async ({ mutationContext }) => ({ status: 202, body: await this.createBackup({ actor: mutationContext.actor }) }),
      getBackupStatus: async ({ pathParameters }) => { const body = this.backupStatus(pathParameters.backupId); if (!body) throw Object.assign(new Error('backup does not exist'), { code: 'backup-not-found' }); return { status: 200, body }; },
      preflightRestore: async ({ body, mutationContext }) => ({ status: 200, body: await this.restorePreflight({ ...body, actor: mutationContext.actor }) }),
      confirmRestore: async ({ body, mutationContext }) => {
        const result = await this.restoreConfirm({ ...body, idempotencyKey: mutationContext.idempotencyKey, actor: mutationContext.actor });
        return { status: 202, body: result, ...(result?.pending && result?.handoffId && this.restoreOrchestrator ? { afterResponse: () => void this.restoreOrchestrator.acknowledgeResponse(result.handoffId).then(() => this.restoreOrchestrator.executePending()) } : {}) };
      },
      getRestoreStatus: async ({ pathParameters }) => { const body = await this.restoreStatus(pathParameters.restoreId); if (!body) throw Object.assign(new Error('restore does not exist'), { code: 'restore-not-found' }); return { status: 200, body }; },
      getDiagnostics: async () => ({ status: 200, body: await this.diagnostics() }),
      downloadDiagnostics: async () => { const artifact = await this.diagnosticDownload(); return { status: 200, body: artifact.body, rawBody: true, contentType: artifact.mediaType, headers: { 'content-disposition': `attachment; filename="${artifact.filename}"` } }; },
      listAuditEvents: async ({ url }) => ({ status: 200, body: this.audit({ limit: Number(url.searchParams.get('limit') ?? 100), cursor: url.searchParams.get('cursor'), action: url.searchParams.get('action'), targetType: url.searchParams.get('targetType'), account: url.searchParams.get('account') }) }),
      exportAuditEvents: async ({ url }) => {
        const lines = []; let cursor = null; let count = 0; let bytes = 0;
        do {
          const page = this.audit({ limit: 200, cursor, action: url.searchParams.get('action'), targetType: url.searchParams.get('targetType') });
          for (const item of page.items) { const line = JSON.stringify(item); count += 1; bytes += Buffer.byteLength(line) + 1; if (count > 10_000 || bytes > 25 * 1024 * 1024) throw Object.assign(new Error('audit export exceeds declared bounds'), { code: 'export-limit-exceeded' }); lines.push(line); }
          cursor = page.nextCursor;
        } while (cursor);
        return { status: 200, body: lines.length ? `${lines.join('\n')}\n` : '', rawBody: true, contentType: 'application/jsonl', headers: { 'content-disposition': 'attachment; filename="grok-pool-audit.jsonl"' } };
      },
      subscribeEvents: async ({ url }) => ({ status: 200, stream: this.events({ afterCursor: Number(url.searchParams.get('cursor') ?? this.observability.store.eventDiagnostics().latestCursor) }), contentType: 'text/event-stream' }),
    });
  }
}
