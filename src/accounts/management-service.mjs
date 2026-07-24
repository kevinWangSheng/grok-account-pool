import crypto from 'node:crypto';

export const accountManagementContractVersion = 'grok-pool-account-management/v1';

export class AccountManagementError extends Error {
  constructor(code, message, details = {}) { super(message); this.name = 'AccountManagementError'; this.code = code; this.details = Object.freeze({ ...details }); Object.defineProperty(this, 'transactionSafe', { value: true }); }
}

function uuidFrom(value) {
  const bytes = Buffer.from(value.slice(0, 32), 'hex');
  bytes[6] = (bytes[6] & 0x0f) | 0x40; bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function freeze(value) {
  if (Array.isArray(value)) return Object.freeze(value.map(freeze));
  if (value && typeof value === 'object') return Object.freeze(Object.fromEntries(Object.entries(value).map(([key, item]) => [key, freeze(item)])));
  return value;
}

export class AccountManagementService {
  constructor({ accountService, oauthService = null, quotaCollector = null, schedulerQuery, accountingQuery, requestQuery = null, sessionQuery = null, observabilityQuery = null, handleKey, managementBase = '/api/management/v1', now = () => new Date(), snapshotTtlMs = 300_000, maxSnapshots = 32, bindingPreviewLimit = 20 } = {}) {
    if (!accountService || !schedulerQuery || !accountingQuery) throw new AccountManagementError('account-management-dependency-missing', 'account management dependencies are required');
    if ((typeof handleKey !== 'string' && !Buffer.isBuffer(handleKey)) || handleKey.length < 16) throw new AccountManagementError('management-handle-key-invalid', 'management handle key must contain at least 16 bytes');
    if (!Number.isSafeInteger(bindingPreviewLimit) || bindingPreviewLimit < 1 || bindingPreviewLimit > 20) throw new AccountManagementError('binding-preview-limit-invalid', 'binding preview limit must be between 1 and 20');
    this.accountService = accountService; this.oauthService = oauthService; this.quotaCollector = quotaCollector; this.schedulerQuery = schedulerQuery; this.accountingQuery = accountingQuery;
    this.requestQuery = requestQuery; this.sessionQuery = sessionQuery; this.observabilityQuery = observabilityQuery;
    this.handleKey = handleKey; this.managementBase = managementBase; this.now = now; this.snapshotTtlMs = snapshotTtlMs; this.maxSnapshots = maxSnapshots; this.bindingPreviewLimit = bindingPreviewLimit;
    this.snapshots = new Map(); this.launches = new Map(); this.idempotentLaunches = new Map(); this.cancelledWorkflows = new Set();
  }

  accountHandle(accountId) { return this.accountService.pseudonym(accountId); }
  workflowHandle(transactionId) { return `oauth-${crypto.createHmac('sha256', this.handleKey).update(`oauth\0${transactionId}`).digest('hex').slice(0, 24)}`; }

  #allAccounts() {
    const rows = []; let afterId = '';
    do { const page = this.accountService.list({ afterId, limit: 1000 }); rows.push(...page); afterId = page.at(-1)?.id ?? ''; if (page.length < 1000) break; } while (true);
    return rows;
  }

  #resolveAccount(handle) {
    if (typeof handle !== 'string' || !/^acct-[0-9a-f]{16}$/.test(handle)) throw new AccountManagementError('account-handle-invalid', 'account handle is invalid');
    const account = this.#allAccounts().find(row => this.accountHandle(row.id) === handle);
    if (!account) throw new AccountManagementError('account-not-found', 'account does not exist');
    return account;
  }

  #resolveWorkflow(handle) {
    if (!this.oauthService || typeof handle !== 'string' || !/^oauth-[0-9a-f]{24}$/.test(handle)) throw new AccountManagementError('oauth-workflow-invalid', 'OAuth workflow handle is invalid');
    const transaction = this.oauthService.listAuthorizationTransactions().find(row => this.workflowHandle(row.id) === handle);
    if (!transaction) throw new AccountManagementError('oauth-workflow-not-found', 'OAuth workflow does not exist');
    return transaction;
  }

  #accountView(account) {
    const authorization = this.oauthService?.authorizationStatus(account.id) ?? Object.freeze({ authorizationState: account.authorization_state, profile: null, credentialPresent: false });
    const accounting = this.accountingQuery.accountSnapshot(account.id);
    const scheduling = this.schedulerQuery.describeAccount(account, { capabilities: authorization.profile?.capabilities ?? [], capacity: accounting.capacity });
    // A live scheduler cooldown (429 rotation) surfaces as health 'cooldown' so the UI
    // resolves the amber self-healing "Cooling down" status; stored M03 health otherwise.
    const health = ['cooldown', 'circuit-open', 'half-open'].includes(scheduling.schedulerHealth?.state) ? 'cooldown' : account.health_state;
    // R2 plan fallback (same resolution as the request-row account ref): OAuth id-token
    // plan claim first, else the latest collected provider.subscription.tier observation.
    const observedTier = authorization.profile?.planClass ? null : this.accountService.store.latestQuotaLabel?.(account.id, 'provider.subscription.tier') ?? null;
    return freeze({
      id: this.accountHandle(account.id), label: account.label, state: account.administrative_state,
      authorization: authorization.authorizationState, health,
      plan: authorization.profile?.planClass ?? observedTier?.label ?? null,
      planQuality: authorization.profile?.planClass ? authorization.profile?.quality ?? 'unknown' : observedTier?.quality ?? 'unknown',
      priority: account.priority, weight: account.weight, revision: account.version,
      profile: authorization.profile, credentialPresent: authorization.credentialPresent,
      quota: accounting.quota, usage: accounting.usage, capacity: accounting.capacity,
      scheduling, updatedAt: account.updated_at,
    });
  }

  #cleanupSnapshots() {
    const now = this.now().getTime();
    for (const [id, snapshot] of this.snapshots) if (snapshot.expiresAt <= now) this.snapshots.delete(id);
    while (this.snapshots.size >= this.maxSnapshots) this.snapshots.delete(this.snapshots.keys().next().value);
  }

  #cursor(payload) {
    const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
    const signature = crypto.createHmac('sha256', this.handleKey).update(body).digest('base64url');
    return `${body}.${signature}`;
  }

  #parseCursor(cursor) {
    try {
      const [body, signature, extra] = cursor.split('.'); if (!body || !signature || extra) throw new Error();
      const expected = crypto.createHmac('sha256', this.handleKey).update(body).digest(); const supplied = Buffer.from(signature, 'base64url');
      if (supplied.length !== expected.length || !crypto.timingSafeEqual(supplied, expected)) throw new Error();
      const payload = JSON.parse(Buffer.from(body, 'base64url')); if (payload.v !== 1 || payload.exp <= this.now().getTime()) throw new Error(); return payload;
    } catch { throw new AccountManagementError('account-cursor-invalid', 'account cursor is invalid or expired'); }
  }

  // Self-heal scheduler cooldowns whose window has elapsed on account reads, so the pool
  // surfaces a recovered account as Serving again (the UI polls these read endpoints).
  #recoverCooldowns() { try { this.accountService.store.recoverElapsedSchedulerCooldowns(this.now().toISOString()); } catch { /* best-effort */ } }

  list({ limit = 100, cursor = null, state = null, search = null, sort = 'label' } = {}) {
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 1000) throw new AccountManagementError('account-limit-invalid', 'account page limit is invalid');
    if (!cursor) this.#recoverCooldowns();
    if (!['label', 'state', 'priority', 'updatedAt'].includes(sort)) throw new AccountManagementError('account-sort-invalid', 'account sort is invalid');
    this.#cleanupSnapshots(); let snapshot; let offset = 0;
    if (cursor) {
      const parsed = this.#parseCursor(cursor); snapshot = this.snapshots.get(parsed.sid); offset = parsed.offset;
      if (!snapshot || snapshot.filter !== JSON.stringify({ state, search, sort })) throw new AccountManagementError('account-cursor-context-mismatch', 'account cursor does not match the query');
    } else {
      const normalizedSearch = search?.trim().toLocaleLowerCase() || null;
      let items = this.#allAccounts().map(account => this.#accountView(account));
      // Removed accounts are soft-deleted for history; they only surface when the
      // caller explicitly filters for them.
      if (state) items = items.filter(item => item.state === state || item.authorization === state || item.health === state);
      else items = items.filter(item => item.state !== 'removed');
      if (normalizedSearch) items = items.filter(item => item.label?.toLocaleLowerCase().includes(normalizedSearch) || item.id.includes(normalizedSearch));
      const compare = sort === 'label' ? (a, b) => (a.label ?? '').localeCompare(b.label ?? '') || a.id.localeCompare(b.id)
        : sort === 'state' ? (a, b) => a.state.localeCompare(b.state) || a.id.localeCompare(b.id)
          : sort === 'priority' ? (a, b) => b.priority - a.priority || a.id.localeCompare(b.id)
            : (a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id);
      items.sort(compare); const id = crypto.randomUUID(); const expiresAt = this.now().getTime() + this.snapshotTtlMs;
      snapshot = { id, expiresAt, filter: JSON.stringify({ state, search, sort }), items: Object.freeze(items) }; this.snapshots.set(id, snapshot);
    }
    const items = snapshot.items.slice(offset, offset + limit); const nextOffset = offset + items.length;
    const nextCursor = nextOffset < snapshot.items.length ? this.#cursor({ v: 1, sid: snapshot.id, offset: nextOffset, exp: snapshot.expiresAt }) : null;
    return freeze({ contractVersion: accountManagementContractVersion, snapshotId: snapshot.id, items, nextCursor, total: snapshot.items.length });
  }

  get(handle) { return this.#accountView(this.#resolveAccount(handle)); }

  // M10-T06 operator projections. Every field maps an owning-module fact (M03 account
  // row, M04 scheduler evaluation/health, M03 OAuth metadata, M07 accounting snapshot,
  // M05 bindings, M02/M08 attempt history); no lifecycle, scheduling or accounting
  // formula is recomputed here.

  #operatorRow(view, observedAt = this.now().toISOString()) {
    const profile = view.profile;
    return {
      id: view.id, label: view.label,
      administrativeState: view.state, authorizationState: view.authorization,
      schedulerState: view.scheduling.schedulerHealth?.state ?? 'unknown', healthState: view.health,
      capacityClass: view.capacity.capacityClass,
      load: { active: view.scheduling.active, limit: view.scheduling.limit ?? null },
      priority: view.priority, weight: view.weight,
      plan: {
        class: profile?.planClass ?? null,
        source: profile?.planSource ?? 'unobserved',
        quality: profile?.quality ?? 'unknown',
        freshness: profile?.freshness ?? 'unknown',
        observedAt: profile?.observedAt ?? null,
      },
      attentionReason: this.#attentionReason(view),
      revision: `revision-${view.revision}`, updatedAt: view.updatedAt, observedAt,
    };
  }

  // Attention maps owner states only: authorization lifecycle failures, an enabled
  // account the scheduler excludes (first owner reason), or a degraded health signal.
  #attentionReason(view) {
    if (['reauthorization-required', 'invalid', 'revoked'].includes(view.authorization)) return `authorization-${view.authorization}`;
    if (view.state === 'enabled' && !view.scheduling.eligible) return view.scheduling.reasons[0] ?? 'scheduler-excluded';
    if (['degraded', 'unavailable', 'cooldown'].includes(view.health)) return `health-${view.health}`;
    return null;
  }

  operatorList({ limit = 100, cursor = null, state = null, search = null, sort = 'label' } = {}) {
    const page = this.list({ limit, cursor, state, search, sort });
    const observedAt = this.now().toISOString();
    return freeze({
      contractVersion: accountManagementContractVersion, snapshotId: page.snapshotId,
      items: page.items.map(item => this.#operatorRow(item, observedAt)),
      nextCursor: page.nextCursor, total: page.total, observedAt,
    });
  }

  async operatorDetail(handle, { failureLimit = 5 } = {}) {
    if (!this.requestQuery || !this.sessionQuery || !this.observabilityQuery) throw new AccountManagementError('operator-query-dependency-missing', 'account operator query dependencies are unavailable');
    const snapshot = this.accountService.readSnapshot(() => {
      const account = this.#resolveAccount(handle);
      const view = this.#accountView(account);
      return Object.freeze({
        account, view,
        attempts: this.requestQuery.accountSummary(account.id, { failureLimit }),
        bindings: this.sessionQuery.accountBindings(account.id, { limit: this.bindingPreviewLimit }),
        audit: this.observabilityQuery.accountAuditSummary(handle),
        observedAt: this.now().toISOString(),
      });
    });
    const { account, view, attempts, bindings, audit, observedAt } = snapshot;
    const credential = this.oauthService?.credentialExpiry ? await this.oauthService.credentialExpiry(account.id) : Object.freeze({ credentialPresent: view.credentialPresent, accessTokenExpiresAt: null, tokenType: null, expiryQuality: 'unknown' });
    const link = (path, query) => Object.freeze({ path: `${this.managementBase}${path}`, query: Object.freeze(query) });
    return freeze({
      contractVersion: accountManagementContractVersion,
      ...this.#operatorRow(view, observedAt),
      consistency: { version: 'owner-read-snapshot/v1', mode: 'sqlite-read-snapshot-plus-post-snapshot-credential-metadata', accountRevision: `revision-${view.revision}`, observedAt },
      profile: view.profile,
      capabilities: {
        values: view.profile?.capabilities ?? [],
        source: view.profile?.capabilitiesSource ?? 'unobserved',
        quality: view.profile?.quality ?? 'unknown',
        freshness: view.profile?.freshness ?? 'unknown',
        observedAt: view.profile?.observedAt ?? null,
      },
      authorization: {
        state: view.authorization, credentialPresent: credential.credentialPresent,
        authorizedAt: view.profile?.authorizedAt ?? null, refreshedAt: view.profile?.refreshedAt ?? null,
        freshUntil: view.profile?.freshUntil ?? null,
        accessTokenExpiresAt: credential.accessTokenExpiresAt,
        tokenType: credential.tokenType,
        expiryQuality: credential.expiryQuality,
        lastErrorClass: view.profile?.lastErrorClass ?? null,
      },
      capacity: view.capacity,
      quota: view.quota,
      tokens: view.usage,
      requests: { requests: attempts.requests, attempts: attempts.attempts, failedAttempts: attempts.failedAttempts },
      scheduling: { ...view.scheduling, limit: view.scheduling.limit ?? null, whyNotServing: view.scheduling.eligible ? null : (view.scheduling.reasons[0] ?? 'scheduler-excluded') },
      bindings,
      recentFailures: {
        consecutive: view.scheduling.schedulerHealth?.consecutiveFailures ?? 0,
        items: attempts.recentFailures,
      },
      related: {
        requests: { count: attempts.requests, link: link('/requests', { account: handle }) },
        sessions: { count: bindings.counts.total, link: link('/sessions', { account: handle }) },
        usage: { count: view.usage.observationCount, link: link('/usage', { account: handle }) },
        audit: { count: audit.count, link: link('/audit', { targetType: 'account', account: handle }) },
      },
    });
  }

  authorizationDetail(workflowId) {
    if (!this.oauthService) throw new AccountManagementError('oauth-service-unavailable', 'OAuth service is unavailable');
    const transaction = this.#resolveWorkflow(workflowId);
    const status = this.authorizationStatus(workflowId);
    const pending = status.status === 'pending';
    const launch = pending && this.launches.has(transaction.id)
      ? `${this.managementBase}/oauth/authorizations/${workflowId}/launch` : null;
    const finalAccount = status.status === 'consumed' ? this.observabilityQuery?.oauthFinalAccount(workflowId) ?? null : null;
    const errorClass = status.status === 'failed' ? 'exchange-or-commit-failed'
      : status.status === 'denied' ? 'provider-denied'
        : status.status === 'expired' ? 'authorization-expired' : null;
    const actions = [];
    if (pending) {
      if (launch) actions.push({ action: 'launch', method: 'GET', path: launch });
      actions.push({ action: 'complete-manual', method: 'POST', path: `${this.managementBase}/oauth/callback` });
      actions.push({ action: 'cancel', method: 'DELETE', path: `${this.managementBase}/oauth/authorizations/${workflowId}` });
    } else if (['failed', 'expired', 'denied', 'cancelled'].includes(status.status)) {
      actions.push({ action: 'retry', method: 'POST', path: `${this.managementBase}/oauth/authorizations` });
    } else if (status.status === 'consumed' && finalAccount) {
      actions.push({ action: 'refresh', method: 'POST', path: `${this.managementBase}/accounts/${finalAccount}/refresh` });
      actions.push({ action: 'reauthorize', method: 'POST', path: `${this.managementBase}/accounts/${finalAccount}/reauthorize` });
    }
    return freeze({
      contractVersion: accountManagementContractVersion,
      workflowId, method: 'authorization-code-pkce', status: status.status, revision: status.revision,
      createdAt: status.createdAt, expiresAt: status.expiresAt, completedAt: status.completedAt,
      countdownSeconds: pending ? Math.max(0, Math.ceil((Date.parse(status.expiresAt) - this.now().getTime()) / 1000)) : null,
      capabilities: { launchUrl: launch, manualCodeEntry: true, callback: true },
      actions, finalAccount, errorClass,
    });
  }


  control(handle, { operation, value, expectedVersion, idempotencyKey, actor = 'operator', reasonCode = `management.account.${operation}` } = {}) {
    const account = this.#resolveAccount(handle);
    const result = this.accountService.control({ accountId: account.id, operation, value, expectedVersion, idempotencyKey, actorType: actor, reasonCode });
    return freeze({ replayed: result.replayed, auditId: result.auditId ?? null, account: this.get(handle), result: result.result });
  }

  // One-click removal. removeAccount succeeds from ANY non-removed state: the service
  // orchestrates disable (if the account still admits traffic) → force-unbind lingering
  // sessions → removeWithCleanup, re-reading the account revision after each mutating
  // sub-step (the version chain increments) and leaving a distinct audit record per step.
  // The caller's expectedVersion gates the FIRST mutating sub-step (409 conflict semantics
  // preserved); later sub-steps gate on the re-read revision. On failure the raised error
  // names the sub-step that failed and preserves the underlying code's HTTP status class.
  remove(handle, { expectedVersion, idempotencyKey, actor = 'operator', reasonCode = 'management.account.remove' } = {}) {
    if (!this.oauthService) throw new AccountManagementError('oauth-service-unavailable', 'OAuth service is unavailable');
    const accountId = this.#resolveAccount(handle).id;
    const store = this.accountService.store;

    let account = store.getAccount(accountId);
    if (!account) throw new AccountManagementError('account-not-found', 'account does not exist');
    let expected = expectedVersion;

    // Step 1 — pre-disable: an enabled/draining account must stop admitting before removal.
    if (['enabled', 'draining'].includes(account.administrative_state)) {
      this.#removeStep('pre-disable', () => this.accountService.control({
        accountId, operation: 'disable', expectedVersion: expected,
        idempotencyKey: this.#removeStepKey(idempotencyKey, 'pre-disable'),
        actorType: actor, reasonCode: 'management.account.remove-pre-disable',
      }));
      account = store.getAccount(accountId); expected = account.version; // re-read revision
    }

    // Step 2 — force-unbind: release any lingering session bindings so removal's
    // zero-binding invariant holds. Conversations rebind on their next request, matching
    // the 429-cooldown release semantics. Idempotent: already-released bindings are skipped.
    this.#removeStep('unbind-sessions', () => this.#releaseAccountBindings({ accountId, idempotencyKey, actor }));
    account = store.getAccount(accountId); expected = account.version;

    // Step 3 — terminal removal + owning credential cleanup.
    const result = this.#removeStep('remove', () => this.accountService.removeWithCleanup({
      accountId, expectedVersion: expected, idempotencyKey, actorType: actor, reasonCode,
      cleanup: () => this.oauthService.removeCredentials(accountId),
    }));
    return freeze({ replayed: result.replayed, auditId: result.auditId ?? null, account: this.get(handle), result: result.result });
  }

  #removeStepKey(idempotencyKey, step) { return `${idempotencyKey}:${step}`; }

  #removeStep(step, fn) {
    try { return fn(); }
    catch (error) {
      if (error instanceof AccountManagementError) throw error;
      // Preserve the underlying code so its HTTP status class (e.g. compare-and-set-conflict
      // → 409) is unchanged, while naming the failing sub-step in message and details.
      const code = typeof error?.code === 'string' ? error.code : 'account-remove-step-failed';
      throw new AccountManagementError(code, `account removal failed during ${step}: ${error?.message ?? 'unknown error'}`, { step, cause: code });
    }
  }

  #releaseAccountBindings({ accountId, idempotencyKey, actor }) {
    const store = this.accountService.store;
    const bindings = store.listUnreleasedBindings(accountId);
    if (!bindings.length) return { released: 0 };
    const at = this.now().toISOString();
    // Release + audit atomically: a committed audit implies zero remaining bindings, so a
    // retry short-circuits above and the stable audit id can never collide.
    store.transaction(() => {
      for (const binding of bindings) store.bindConversation({ conversationId: binding.conversation_id, accountId, expectedVersion: binding.version, state: 'released', at });
      const auditId = uuidFrom(crypto.createHmac('sha256', this.handleKey).update(`account-unbind\0${accountId}\0${idempotencyKey}`).digest('hex'));
      store.appendAudit({ auditId, actorType: actor, action: 'account.sessions-unbound', targetType: 'account', targetPseudonym: this.accountHandle(accountId), observedAt: at, payload: freeze({ reasonCode: 'management.account.remove-force-unbind', releasedBindings: bindings.length }) });
    });
    return { released: bindings.length };
  }

  #oauthAudit({ action, target = 'oauth-workflow', payload, actor = 'operator', idempotencyKey = null }) {
    const at = this.now().toISOString(); const auditId = idempotencyKey
      ? uuidFrom(crypto.createHmac('sha256', this.handleKey).update(`${action}\0${target}\0${idempotencyKey}`).digest('hex'))
      : crypto.randomUUID();
    this.accountService.store.transaction(store => {
      store.appendAudit({ auditId, actorType: actor, action, targetType: 'oauth', targetPseudonym: target, observedAt: at, payload });
      if (idempotencyKey) store.recordIdempotency({ operationKey: idempotencyKey, operationType: action, resultReference: auditId, at });
    });
    return auditId;
  }

  async startAuthorization({ idempotencyKey, actor = 'operator', reauthorizeAccount = null } = {}) {
    if (!this.oauthService) throw new AccountManagementError('oauth-service-unavailable', 'OAuth service is unavailable');
    if (this.idempotentLaunches.has(idempotencyKey)) return freeze({ ...this.idempotentLaunches.get(idempotencyKey), replayed: true });
    const existing = this.accountService.store.getIdempotency(idempotencyKey);
    if (existing) throw new AccountManagementError('oauth-idempotency-replay-unavailable', 'OAuth launch was already committed and must be restarted explicitly');
    const target = reauthorizeAccount ? this.#resolveAccount(reauthorizeAccount) : null;
    const pending = await this.oauthService.beginAuthorization(); const workflowId = this.workflowHandle(pending.transactionId);
    this.launches.set(pending.transactionId, { authorizationUrl: pending.authorizationUrl, state: pending.state, targetAccountId: target?.id ?? null });
    const auditId = this.#oauthAudit({ action: target ? 'oauth.reauthorize-start' : 'oauth.authorization-start', target: workflowId, actor, idempotencyKey, payload: { workflowId, expiresAt: pending.expiresAt, targetResource: target ? this.accountHandle(target.id) : null } });
    const result = freeze({ workflowId, status: 'pending', expiresAt: pending.expiresAt, launchUrl: `${this.managementBase}/oauth/authorizations/${workflowId}/launch`, auditId, replayed: false });
    this.idempotentLaunches.set(idempotencyKey, result); return result;
  }

  consumeLaunch(workflowId) {
    const transaction = this.#resolveWorkflow(workflowId); const launch = this.launches.get(transaction.id);
    if (!launch || transaction.status !== 'pending') throw new AccountManagementError('oauth-launch-unavailable', 'OAuth launch is unavailable or no longer pending');
    return Object.freeze({ location: launch.authorizationUrl, expiresAt: transaction.expiresAt });
  }

  authorizationStatus(workflowId) {
    const transaction = this.#resolveWorkflow(workflowId);
    const cancelled = this.cancelledWorkflows.has(transaction.id) || (transaction.status === 'denied' && this.accountService.store.hasAuditActionForTarget({ action: 'oauth.authorization-cancel', targetType: 'oauth', targetPseudonym: workflowId }));
    // A pending transaction past its deadline is expired. Persist the transition on this
    // read path (write-through) rather than relying on the background sweep — under load
    // the sweep's setInterval can be starved by concurrent sqlite readers (the same
    // starvation the scheduler recovery avoids by being read-driven).
    const lapsed = !cancelled && transaction.status === 'pending' && Date.parse(transaction.expiresAt) <= this.now().getTime();
    let revision = transaction.version;
    if (lapsed) {
      try { revision = this.oauthService.expireTransaction?.(transaction.id, transaction.version) ?? revision; }
      catch { /* concurrent transition — the derived status below is still correct */ }
    }
    const status = cancelled ? 'cancelled' : lapsed ? 'expired' : transaction.status;
    return freeze({ workflowId, status, revision, createdAt: transaction.createdAt, expiresAt: transaction.expiresAt, completedAt: transaction.consumedAt });
  }

  async callback({ state, code = null, error = null, workflowId = null, actor = 'oauth-provider' } = {}) {
    // Two entry shapes: redirect callback carries the raw state; manual copy-code
    // completion carries the workflow handle and reconstructs state server-side.
    const result = workflowId
      ? await this.oauthService.completeWithCode({ transactionId: this.#resolveWorkflow(workflowId).id, code, error })
      : await this.oauthService.handleCallback({ state, code, error });
    const handle = this.accountHandle(result.account.id);
    // A fresh authorization gives the account a clean scheduling slate: any lingering
    // 429 cooldown is cleared so it can serve again immediately (re-cools on real failure).
    try { this.accountService.store.clearSchedulerCooldown(result.account.id); } catch { /* best-effort */ }
    const completedWorkflowId = result.transactionId ? this.workflowHandle(result.transactionId) : null;
    const auditId = this.#oauthAudit({ action: 'oauth.authorization-callback', target: handle, actor, payload: { resource: handle, workflowId: completedWorkflowId, lifecycleState: result.account.authorization_state, deduplicated: result.deduplicated } });
    return freeze({ account: this.get(handle), deduplicated: result.deduplicated, workflowId: completedWorkflowId, auditId });
  }

  cancelAuthorization(workflowId, { actor = 'operator' } = {}) {
    const transaction = this.#resolveWorkflow(workflowId); const cancelled = this.oauthService.cancelAuthorization(transaction.id); this.launches.delete(transaction.id); this.cancelledWorkflows.add(transaction.id);
    const auditId = this.#oauthAudit({ action: 'oauth.authorization-cancel', target: workflowId, actor, payload: { workflowId, status: cancelled.status } });
    return freeze({ workflowId, status: cancelled.status, revision: cancelled.version, auditId });
  }

  async refreshAccount(handle, { actor = 'operator' } = {}) {
    const account = this.#resolveAccount(handle); const refreshed = await this.oauthService.refresh(account.id);
    const auditId = this.#oauthAudit({ action: 'oauth.account-refresh', target: handle, actor, payload: { resource: handle, lifecycleState: refreshed.authorization_state } });
    return freeze({ account: this.get(handle), auditId });
  }

  async reauthorizeAccount(handle, context = {}) { return this.startAuthorization({ ...context, reauthorizeAccount: handle }); }

  // M07-T03 management-refresh trigger: on-demand provider quota collection for one
  // account. The collector deduplicates concurrent refreshes per account and records its
  // own quota_collection_runs; this method only resolves the pseudonymous handle and
  // returns a sanitized per-route outcome summary (never the raw account id or any body).
  async refreshQuota(handle) {
    if (!this.quotaCollector) throw new AccountManagementError('quota-collection-unavailable', 'quota collection is unavailable');
    const account = this.#resolveAccount(handle);
    const result = await this.quotaCollector.collectAccount(account.id, { trigger: 'management-refresh' });
    const routes = Object.fromEntries(Object.entries(result.routes).map(([route, outcome]) => [route, {
      outcome: outcome.outcome, httpStatus: outcome.httpStatus ?? null, reason: outcome.reason ?? null,
      unavailableFields: outcome.unavailableFields ?? [], attempts: outcome.attempts ?? null,
    }]));
    return freeze({ contractVersion: accountManagementContractVersion, account: handle, provider: result.provider, trigger: result.trigger, routes });
  }

  dashboard({ runtimeHealth = null, operational = null } = {}) {
    this.#recoverCooldowns();
    const accounts = this.#allAccounts(); const accounting = this.accountingQuery.poolSnapshot(accounts.map(account => account.id));
    const contexts = Object.fromEntries(accounts.map(account => {
      const authorization = this.oauthService?.authorizationStatus(account.id); return [account.id, { capabilities: authorization?.profile?.capabilities ?? [], capacity: accounting.accounts[account.id].capacity }];
    }));
    const pool = this.schedulerQuery.poolSnapshot(accounts, contexts);
    const states = Object.fromEntries(['enabled', 'disabled', 'draining', 'removed'].map(state => [state, accounts.filter(account => account.administrative_state === state).length]));
    return freeze({ contractVersion: accountManagementContractVersion, observedAt: this.now().toISOString(), runtime: runtimeHealth, pool: { ...pool, accounts: undefined }, accounts: { total: accounts.length, states }, usage: accounting.usageTotals, operational });
  }
}
