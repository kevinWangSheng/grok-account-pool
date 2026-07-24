import type { AccountView, LiveEvent } from './types';
import { fmtTime } from './format';

/**
 * Terminology (content-and-states.md): main copy always uses the operator
 * language below; raw enums appear only as small mono provenance/title text.
 */

export type BadgeTone = 'ok' | 'warn' | 'bad' | 'mute' | 'accent';

export interface BadgeSpec { label: string; tone: BadgeTone; title?: string }

export function accountStateBadge(account: AccountView): BadgeSpec {
  switch (account.state) {
    case 'enabled': return { label: 'enabled', tone: 'ok', title: 'state: enabled' };
    case 'disabled': return { label: 'off', tone: 'mute', title: 'state: disabled' };
    case 'draining': return { label: 'draining', tone: 'mute', title: 'state: draining' };
    case 'removed': return { label: 'removed', tone: 'mute', title: 'state: removed' };
    default: return { label: 'unknown', tone: 'mute', title: `state: ${account.state}` };
  }
}

export function authorizationBadge(authorization: string): BadgeSpec {
  switch (authorization) {
    case 'authorized': return { label: 'authorized', tone: 'ok', title: 'authorization: authorized' };
    case 'refreshing': return { label: 'refreshing', tone: 'warn', title: 'authorization: refreshing' };
    case 'reauthorization-required': return { label: 'reauth-required', tone: 'bad', title: 'authorization: reauthorization-required' };
    case 'invalid': return { label: 'invalid', tone: 'bad', title: 'authorization: invalid' };
    case 'revoked': return { label: 'revoked', tone: 'bad', title: 'authorization: revoked' };
    default: return { label: 'unknown', tone: 'mute', title: 'authorization: unknown' };
  }
}

export function healthBadge(health: string): BadgeSpec {
  switch (health) {
    case 'healthy': return { label: 'healthy', tone: 'ok', title: 'health: healthy' };
    case 'degraded': return { label: 'degraded', tone: 'warn', title: 'health: degraded' };
    case 'cooldown': return { label: 'cooldown', tone: 'warn', title: 'health: cooldown' };
    case 'unavailable': return { label: 'unavailable', tone: 'bad', title: 'health: unavailable' };
    default: return { label: 'unknown', tone: 'mute', title: 'health: unknown' };
  }
}

export function requestStateBadge(state: string): BadgeSpec {
  switch (state) {
    case 'completed': return { label: 'completed', tone: 'ok', title: `state: ${state}` };
    case 'running': case 'admitted': return { label: state, tone: 'accent', title: `state: ${state}` };
    case 'failed': return { label: 'failed', tone: 'bad', title: 'state: failed' };
    case 'cancelled': return { label: 'cancelled', tone: 'mute', title: 'state: cancelled' };
    default: return { label: state || 'unknown', tone: 'mute', title: `state: ${state}` };
  }
}

export function lifecycleBadge(state: string): BadgeSpec {
  switch (state) {
    case 'active': return { label: 'active', tone: 'ok', title: 'state: active' };
    case 'completed': return { label: 'completed', tone: 'mute', title: 'state: completed' };
    case 'failed': return { label: 'failed', tone: 'bad', title: 'state: failed' };
    case 'cancelled': case 'removed': return { label: state, tone: 'mute', title: `state: ${state}` };
    default: return { label: state || 'unknown', tone: 'mute', title: `state: ${state}` };
  }
}

export function migrationBadge(state: string): BadgeSpec {
  switch (state) {
    case 'committed': return { label: 'committed', tone: 'ok', title: 'state: committed' };
    case 'manual-action': return { label: 'needs a manual step', tone: 'bad', title: 'state: manual-action' };
    case 'failed': return { label: 'failed', tone: 'bad', title: 'state: failed' };
    case 'proposed': case 'eligible': case 'reconstructing': case 'ready': return { label: state, tone: 'accent', title: `state: ${state}` };
    default: return { label: state || 'unknown', tone: 'mute', title: `state: ${state}` };
  }
}

/** Client-side grouping (never the dashboard attention field — see content-and-states). */
export type AccountGroup = 'serving' | 'attention' | 'off';

export function accountGroup(account: AccountView): AccountGroup {
  if (['disabled', 'draining', 'removed'].includes(account.state)) return 'off';
  if (['reauthorization-required', 'invalid', 'revoked'].includes(account.authorization)) return 'attention';
  if (account.health === 'cooldown') return 'attention';
  if (account.scheduling && !account.scheduling.eligible) return 'attention';
  return 'serving';
}

export function accountGroupReason(account: AccountView): 'reauth' | 'cooldown' | 'excluded' | null {
  if (['reauthorization-required', 'invalid', 'revoked'].includes(account.authorization)) return 'reauth';
  if (account.health === 'cooldown') return 'cooldown';
  if (account.scheduling && !account.scheduling.eligible && account.state === 'enabled') return 'excluded';
  return null;
}

/**
 * The single resolved STATUS shown on the Pool table (REDESIGN_V2 §3.1C / G6).
 * Derived from the SAME accountGroup rollup used by the nav badge and verdict —
 * never a second resolution. Coarse by design; the WHAT-TO-DO column carries the
 * precise reason + fix.
 */
export function resolvedStatus(account: AccountView): { label: string; tone: BadgeTone } {
  const group = accountGroup(account);
  if (group === 'off') return { label: account.state === 'draining' ? 'Draining' : 'Off', tone: 'mute' };
  if (group === 'attention') {
    const reason = accountGroupReason(account);
    if (reason === 'reauth') return { label: 'Action needed', tone: 'bad' };
    if (reason === 'cooldown') return { label: 'Cooling down', tone: 'warn' };
    return { label: 'Action needed', tone: 'warn' };
  }
  return { label: 'Serving', tone: 'ok' };
}

export function capacityLabel(capacityClass: string): string {
  return capacityClass || 'unknown';
}

/** scheduling.reasons[] → operator copy (content-and-states.md mapping table). */
export function reasonCopy(reason: string, context: { cooldownUntil?: string | null; resetAt?: string | null } = {}): string | null {
  if (reason === 'eligible' || reason === 'eligible-queue') return null;
  if (reason.startsWith('authorization-')) {
    const state = reason.slice('authorization-'.length);
    if (state === 'reauthorization-required') return 'Sign-in expired — reauthorize to restore serving';
    if (state === 'invalid') return 'Saved sign-in was rejected — reauthorize to restore';
    if (state === 'revoked') return 'Authorization was revoked — reauthorize to restore';
    if (state === 'refreshing') return 'Authorization refresh in progress';
    if (state === 'unknown') return 'Sign-in never completed — authorize to start serving';
    return 'Sign-in expired — reauthorize to restore';
  }
  if (reason === 'health-cooldown') return context.cooldownUntil ? `Cooling down until ${fmtTime(context.cooldownUntil)} — back automatically` : 'Cooling down — back automatically';
  if (reason === 'health-unknown') return 'Health unknown — waiting for the first probe';
  if (reason.startsWith('health-')) return `Unavailable (${reason.slice('health-'.length)}) — back automatically when it recovers`;
  if (reason === 'capacity-quota-exhausted') return context.resetAt ? `Free usage exhausted — resets ${fmtTime(context.resetAt)}` : 'Free usage exhausted — waiting for reset';
  if (reason.startsWith('capacity-')) {
    const capacity = reason.slice('capacity-'.length);
    switch (capacity) {
      case 'rate-limit-or-exhaustion': return 'Rate limited upstream — treated as exhausted for now';
      case 'concurrency-limited': return 'Limited by upstream concurrency';
      case 'authorization-invalid': return 'Authorization invalid — capacity treated as unavailable';
      case 'plan-restricted': return 'Plan restricts this kind of work';
      case 'upstream-overload': return 'Upstream is overloaded — retry pressure reduced';
      case 'unknown': return 'Capacity unknown — treated conservatively';
      default: return `Capacity ${capacity} — treated conservatively`;
    }
  }
  if (reason.startsWith('administrative-')) {
    const state = reason.slice('administrative-'.length);
    return state === 'draining' ? 'Draining by operator' : 'Disabled by operator';
  }
  if (reason === 'capability-missing') return 'Account lacks a required capability';
  if (reason === 'account-concurrency-full') return 'At its concurrent-session limit';
  if (reason === 'recovery-ineligible') return 'Excluded by recovery policy';
  if (reason === 'manual-account-mismatch') return 'Pinned to a different account';
  return `Excluded (${reason})`;
}

/** One-line "why it isn't serving" summary for list rows. */
export function exclusionSummary(account: AccountView): string | null {
  const scheduling = account.scheduling;
  if (account.state === 'draining') {
    const active = scheduling?.active ?? 0;
    return `draining · ${active} bound session${active === 1 ? '' : 's'} left`;
  }
  if (account.state === 'disabled' || account.state === 'removed') return 'disabled by operator';
  if (!scheduling || scheduling.eligible) return null;
  const copies = scheduling.reasons
    .map(reason => reasonCopy(reason, { cooldownUntil: scheduling.schedulerHealth?.cooldownUntil ?? null }))
    .filter((copy): copy is string => Boolean(copy));
  return copies.length ? copies.join(' · ') : null;
}

/** Event type → operator-language summary for the event stream. */
export function eventSummary(event: LiveEvent): { text: string; href: string | null } {
  const data = event.data;
  const account = event.accountPseudonym ?? null;
  const requestId = event.correlation?.requestId ?? null;
  const conversationId = event.correlation?.conversationId ?? null;
  const str = (value: unknown) => (typeof value === 'string' ? value : null);
  switch (event.type) {
    case 'runtime.request.admitted':
      return { text: `request admitted · ${str(data.routeClass) ?? 'model route'}`, href: requestId ? `/activity/requests/${requestId}` : null };
    case 'runtime.request.completed': {
      const outcome = str(data.outcome) ?? str(data.status) ?? 'finished';
      const duration = typeof data.durationMs === 'number' ? ` · ${data.durationMs} ms` : '';
      return { text: `request ${outcome}${duration}`, href: requestId ? `/activity/requests/${requestId}` : null };
    }
    case 'account.control.changed':
      return { text: `${account ?? 'account'} ${str(data.operation) ?? 'updated'}${data.reasonCode ? ` · ${String(data.reasonCode)}` : ''}`, href: account ? `/accounts/${account}` : null };
    case 'account.authorization.changed':
      return { text: `${account ?? 'account'} sign-in ${str(data.previousState) ?? '?'} → ${str(data.newState) ?? '?'}`, href: account ? `/accounts/${account}` : null };
    case 'scheduler.candidates.built':
      return { text: `scheduler: ${String(data.candidateCount ?? '?')} eligible · ${String(data.excludedCount ?? '?')} excluded`, href: null };
    case 'scheduler.selection.made':
      return { text: `scheduler selected ${account ?? 'an account'}${data.reasonCode ? ` · ${String(data.reasonCode)}` : ''}`, href: account ? `/accounts/${account}` : null };
    case 'scheduler.binding.changed':
      return { text: `binding ${str(data.state) ?? 'changed'}${account ? ` · ${account}` : ''}`, href: conversationId ? `/activity/sessions/${conversationId}` : null };
    case 'scheduler.health.changed':
      return { text: `${account ?? 'account'} health ${str(data.previousState) ?? '?'} → ${str(data.newState) ?? '?'}`, href: account ? `/accounts/${account}` : null };
    case 'conversation.lifecycle.changed':
      return { text: `session ${str(data.operation) ?? 'updated'}${data.newState ? ` · now ${String(data.newState)}` : ''}`, href: conversationId ? `/activity/sessions/${conversationId}` : null };
    case 'recovery.decision.made':
      return { text: `recovery decision: ${str(data.outcome) ?? 'recorded'}`, href: conversationId ? `/activity/sessions/${conversationId}` : null };
    case 'recovery.migration.changed':
      return { text: `migration ${str(data.previousState) ?? '?'} → ${str(data.newState) ?? '?'}`, href: conversationId ? `/activity/sessions/${conversationId}` : '/activity/sessions/migrations' };
    case 'accounting.quota.observed':
      return { text: `${account ?? 'account'} quota ${str(data.metric) ?? 'observed'}${data.capacityClass ? ` · ${String(data.capacityClass)}` : ''}`, href: '/activity/usage' };
    case 'accounting.usage.observed':
      return { text: `usage observed${data.category ? ` · ${String(data.category)}` : ''}${account ? ` · ${account}` : ''}`, href: '/activity/usage' };
    case 'audit.mutation':
      return { text: `${str(data.action) ?? 'change'} by ${str(data.actorType) ?? 'operator'}`, href: '/activity/log' };
    default:
      return { text: event.type.replaceAll('.', ' '), href: null };
  }
}

export const capacityClassCopy: Record<string, string> = {
  available: 'available',
  'quota-exhausted': 'quota-exhausted',
  'rate-limit-or-exhaustion': 'rate-limit',
  'concurrency-limited': 'concurrency-limited',
  'authorization-invalid': 'authorization-invalid',
  'plan-restricted': 'plan-restricted',
  'upstream-overload': 'upstream-overload',
  unknown: 'unknown',
};

/* ---------------- M11-T06 operator-row copy ---------------- */

/**
 * One-line list-row summary for a typed operator row. The server's
 * attentionReason is an owner fact (authorization-*, health-*, or the first
 * scheduler exclusion reason); it maps through the same reasonCopy table as
 * the detail, so the row and the why-block never disagree.
 */
export function operatorRowSummary(row: import('./types').OperatorAccountRow): string | null {
  if (row.administrativeState === 'draining') {
    const active = row.load.active;
    return `draining · ${active} bound session${active === 1 ? '' : 's'} left`;
  }
  if (row.administrativeState === 'disabled' || row.administrativeState === 'removed') return 'disabled by operator';
  if (!row.attentionReason) return null;
  return reasonCopy(row.attentionReason) ?? `Excluded (${row.attentionReason})`;
}

/**
 * The next action an operator can take for this row (the WHAT-TO-DO line):
 * derived from the server-computed attentionReason, never re-computed here.
 */
export function operatorNextAction(row: import('./types').OperatorAccountRow): { label: string; action: 'reauthorize' | 'enable' | 'review' | 'wait' | 'none'; title: string } {
  const reason = row.attentionReason;
  if (row.administrativeState === 'removed') return { label: 'Removed', action: 'none', title: 'Removed accounts keep their history under the anonymous id' };
  if (row.administrativeState === 'disabled') return { label: 'Enable', action: 'enable', title: 'Enable the account to make it schedulable again' };
  if (row.administrativeState === 'draining') return { label: 'Finish draining', action: 'review', title: 'Drain releases bound sessions, then the account can be disabled' };
  if (reason?.startsWith('authorization-')) return { label: 'Reauthorize', action: 'reauthorize', title: reasonCopy(reason) ?? 'Reauthorize to restore serving' };
  if (reason === 'health-cooldown') return { label: 'Wait for cooldown', action: 'wait', title: reasonCopy(reason) ?? 'Back automatically when the cooldown elapses' };
  if (reason?.startsWith('health-')) return { label: 'Investigate', action: 'review', title: reasonCopy(reason) ?? 'Back automatically when health recovers' };
  if (reason?.startsWith('capacity-quota-exhausted') || reason === 'capacity-quota-exhausted') return { label: 'Wait for quota reset', action: 'wait', title: reasonCopy(reason) ?? 'Serving resumes when the quota window resets' };
  if (reason) return { label: 'Review', action: 'review', title: reasonCopy(reason) ?? `Excluded (${reason})` };
  return { label: 'Serving', action: 'none', title: 'Eligible for scheduling' };
}
