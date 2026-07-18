import crypto from 'node:crypto';

export const sessionLifecycleContractVersion = 'grok-pool-session-lifecycle/v1';
export class SessionLifecycleError extends Error { constructor(code, message) { super(message); this.name = 'SessionLifecycleError'; this.code = code; } }
const CONTEXT = new Set(['unknown', 'complete-cumulative-text-no-compaction', 'incomplete', 'compacted', 'upstream-only']); const OWNERSHIP = new Set(['unknown', 'observed-account-bound', 'portable', 'non-portable']);

export class SessionService {
  constructor({ store, now = () => new Date() } = {}) { if (!store) throw new SessionLifecycleError('session-store-required', 'session store is required'); this.store = store; this.now = now; this.lastTimestamp = Date.parse(store.latestSessionTimestamp?.() ?? 0) || 0; }

  timestamp() { const observed = this.now().getTime(); if (!Number.isFinite(observed)) throw new SessionLifecycleError('session-clock-invalid', 'session clock is invalid'); this.lastTimestamp = Math.max(observed, this.lastTimestamp + 1); return new Date(this.lastTimestamp).toISOString(); }

  begin({ clientId, conversationId, turnId, operation, parentConversationId = null, contextQuality = 'unknown', ownershipQuality = 'unknown', upstreamIdentities = [], faultInjector = null }) {
    if (!CONTEXT.has(contextQuality) || !OWNERSHIP.has(ownershipQuality) || !Array.isArray(upstreamIdentities)) throw new SessionLifecycleError('session-classification-invalid', 'session classification is invalid');
    const identityMappings = upstreamIdentities.map(item => {
      if (typeof item.namespace !== 'string' || typeof item.value !== 'string' || !item.value || typeof item.source !== 'string' || !['authoritative', 'derived', 'unknown'].includes(item.quality)) throw new SessionLifecycleError('session-identity-invalid', 'session upstream identity is invalid');
      return { namespace: item.namespace, identityHash: crypto.createHash('sha256').update(`${item.namespace}\0${item.value}`).digest('hex'), source: item.source, quality: item.quality };
    });
    try { return this.store.beginConversationTurn({ clientId, conversationId, turnId, operation, parentConversationId, contextQuality, ownershipQuality, identityMappings, at: this.timestamp(), faultInjector }); }
    catch (error) { if (typeof error?.code === 'string') throw new SessionLifecycleError(error.code, error.message); throw error; }
  }

  complete({ turnId, outcome = 'completed', completeConversation = false }) { try { return this.store.completeConversationTurn({ turnId, outcome, completeConversation, at: this.timestamp() }); } catch (error) { throw new SessionLifecycleError(error?.code ?? 'session-complete-failed', error?.message ?? 'session completion failed'); } }

  recover() { const recovered = []; while (true) { const page = this.store.listInterruptedTurns({ limit: 1000 }); if (!page.length) break; for (const turn of page) recovered.push(this.store.recoverInterruptedTurn({ turnId: turn.id, at: this.timestamp() }).id); } return Object.freeze({ recoveredTurnIds: Object.freeze(recovered), recoveredCount: recovered.length }); }

  linkUsage(input) { return this.store.linkSessionUsage({ ...input, at: this.timestamp() }); }
  linkMigration(input) { return this.store.linkSessionMigration({ ...input, at: this.timestamp() }); }
  history(conversationId) { return this.store.sessionHistory(conversationId); }

  cleanup(conversationId) {
    const history = this.store.sessionHistory(conversationId); if (!history) throw new SessionLifecycleError('conversation-not-found', 'conversation does not exist');
    if (history.turns.some(turn => ['admitted', 'running'].includes(turn.state))) throw new SessionLifecycleError('conversation-active-turn', 'conversation has an active turn');
    if (history.binding && history.binding.state !== 'released') throw new SessionLifecycleError('conversation-active-binding', 'conversation has an active binding');
    return this.store.updateConversation(conversationId, history.conversation.version, { lifecycleState: 'removed' }, this.timestamp());
  }
}
