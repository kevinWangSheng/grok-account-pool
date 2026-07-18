import crypto from 'node:crypto';
import { recoveryDecisionContractVersion } from './decision-engine.mjs';

export const migrationServiceContractVersion = 'grok-pool-migration-service/v1';
export class MigrationServiceError extends Error { constructor(code, message) { super(message); this.name = 'MigrationServiceError'; this.code = code; } }

export class MigrationService {
  constructor({ store, sessionService, maxAttempts = 2, now = () => new Date() } = {}) { if (!store || !sessionService || !Number.isSafeInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 10) throw new MigrationServiceError('migration-config-invalid', 'migration service configuration is invalid'); this.store = store; this.sessionService = sessionService; this.maxAttempts = maxAttempts; this.now = now; }

  propose({ conversationId, turnId = null, sourceAccountId, targetAccountId, decision, id = crypto.randomUUID() }) {
    if (decision?.contractVersion !== recoveryDecisionContractVersion || decision.action !== 'propose-migration' || decision.automatic !== true) throw new MigrationServiceError('migration-decision-rejected', 'recovery decision does not permit migration');
    const history = this.sessionService.history(conversationId); if (!history || history.binding?.account_id !== sourceAccountId || history.conversation.context_quality !== 'complete-cumulative-text-no-compaction' || history.conversation.ownership_quality !== 'portable') throw new MigrationServiceError('migration-precondition-failed', 'conversation is not eligible for automatic migration');
    if (sourceAccountId === targetAccountId) throw new MigrationServiceError('migration-target-invalid', 'migration target must differ from source');
    return this.store.proposeMigration({ id, conversationId, turnId, sourceAccountId, targetAccountId, reasonCode: decision.reasonCode, contextQuality: history.conversation.context_quality, ownershipQuality: history.conversation.ownership_quality, at: this.now().toISOString() });
  }

  async execute(migrationId, { reconstruct, faultInjector = null } = {}) {
    if (typeof reconstruct !== 'function') throw new MigrationServiceError('reconstructor-required', 'migration reconstructor is required');
    const fault = async point => { if (faultInjector) await faultInjector(point); };
    let migration = this.store.getMigration(migrationId); if (!migration) throw new MigrationServiceError('migration-not-found', 'migration does not exist');
    if (migration.state === 'committed') return Object.freeze({ migration, binding: this.store.getBinding(migration.conversation_id), replayed: true });
    if (['failed', 'manual-action'].includes(migration.state)) throw new MigrationServiceError('migration-terminal', 'migration is terminal');
    if (migration.state === 'proposed') { migration = this.store.transitionMigration({ migrationId, expectedVersion: migration.version, fromState: 'proposed', toState: 'eligible', reasonCode: 'preconditions-accepted', at: this.now().toISOString() }); await fault('after-eligible'); }
    if (migration.state === 'eligible') {
      if (migration.attempt_count >= this.maxAttempts) { migration = this.store.transitionMigration({ migrationId, expectedVersion: migration.version, fromState: 'eligible', toState: 'manual-action', reasonCode: 'attempt-limit', at: this.now().toISOString() }); throw new MigrationServiceError('migration-attempt-limit', 'migration attempt limit reached'); }
      migration = this.store.transitionMigration({ migrationId, expectedVersion: migration.version, fromState: 'eligible', toState: 'reconstructing', reasonCode: 'reconstruction-started', incrementAttempt: true, at: this.now().toISOString() }); await fault('after-reconstructing');
      let proof;
      try { proof = await reconstruct({ conversationId: migration.conversation_id, targetAccountId: migration.target_account_id, attemptCount: migration.attempt_count }); }
      catch {
        const terminal = migration.attempt_count >= this.maxAttempts; this.store.transitionMigration({ migrationId, expectedVersion: migration.version, fromState: 'reconstructing', toState: terminal ? 'manual-action' : 'eligible', reasonCode: terminal ? 'attempt-limit' : 'reconstruction-failed', at: this.now().toISOString() }); throw new MigrationServiceError(terminal ? 'migration-attempt-limit' : 'reconstruction-failed', 'conversation reconstruction failed');
      }
      if (proof?.contextQuality !== 'complete-cumulative-text-no-compaction' || proof?.ownershipQuality !== 'portable' || proof?.applied !== true || proof?.outputBoundary !== 'no-output' || proof?.sideEffectState !== 'none') { this.store.transitionMigration({ migrationId, expectedVersion: migration.version, fromState: 'reconstructing', toState: 'manual-action', reasonCode: 'reconstruction-proof-unsafe', at: this.now().toISOString() }); throw new MigrationServiceError('reconstruction-proof-unsafe', 'conversation reconstruction proof is unsafe'); }
      migration = this.store.transitionMigration({ migrationId, expectedVersion: migration.version, fromState: 'reconstructing', toState: 'ready', reasonCode: 'reconstruction-ready', at: this.now().toISOString() }); await fault('after-ready');
    }
    const binding = this.store.getBinding(migration.conversation_id); const committed = this.store.commitMigrationBinding({ migrationId, expectedMigrationVersion: migration.version, expectedBindingVersion: binding.version, at: this.now().toISOString(), faultInjector: point => { const result = faultInjector?.(point); if (result && typeof result.then === 'function') throw new MigrationServiceError('async-commit-fault-invalid', 'commit fault injector must be synchronous'); } }); await fault('after-commit'); return Object.freeze({ ...committed, replayed: false });
  }

  recover() {
    const outcomes = [];
    for (const migration of this.store.listRecoverableMigrations({ limit: 1000 })) {
      if (migration.state === 'reconstructing') { const terminal = migration.attempt_count >= this.maxAttempts; const recovered = this.store.transitionMigration({ migrationId: migration.id, expectedVersion: migration.version, fromState: 'reconstructing', toState: terminal ? 'manual-action' : 'eligible', reasonCode: terminal ? 'restart-attempt-limit' : 'restart-reconstruct-required', at: this.now().toISOString() }); outcomes.push({ migrationId: migration.id, state: recovered.state }); }
      else outcomes.push({ migrationId: migration.id, state: migration.state });
    }
    return Object.freeze(outcomes.map(Object.freeze));
  }

  recoverOne(migrationId) {
    const migration = this.store.getMigration(migrationId);
    if (!migration) throw new MigrationServiceError('migration-not-found', 'migration does not exist');
    if (migration.state !== 'reconstructing') return Object.freeze({ migrationId: migration.id, state: migration.state, changed: false });
    const terminal = migration.attempt_count >= this.maxAttempts;
    const recovered = this.store.transitionMigration({
      migrationId: migration.id, expectedVersion: migration.version, fromState: 'reconstructing',
      toState: terminal ? 'manual-action' : 'eligible',
      reasonCode: terminal ? 'restart-attempt-limit' : 'restart-reconstruct-required', at: this.now().toISOString(),
    });
    return Object.freeze({ migrationId: recovered.id, state: recovered.state, changed: true });
  }
}
