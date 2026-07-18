const HOP_BY_HOP = new Set(['connection', 'content-length', 'host', 'proxy-authorization', 'transfer-encoding']);
const CREDENTIALS = new Set(['authorization', 'cookie', 'x-xai-token-auth']);

export function forwardingContract(headers) {
  const forwarded = {};
  const removed = [];
  for (const [rawName, value] of Object.entries(headers)) {
    const name = rawName.toLowerCase();
    if (HOP_BY_HOP.has(name) || CREDENTIALS.has(name)) removed.push(name);
    else forwarded[name] = value;
  }
  return { forwarded, removed: removed.sort(), replacements: ['authorization', 'x-xai-token-auth'] };
}

export function compatibilityResult(version, supported = ['0.2.93']) {
  if (!version) return { result: 'inconclusive', action: 'warn-undetectable' };
  return supported.includes(version)
    ? { result: 'supported', action: 'allow' }
    : { result: 'unsupported', action: 'fail-detected-version' };
}

export function normalizeFailure({ status = null, outputBytes = 0, toolEvent = false, cancelled = false, malformed = false }) {
  const boundary = toolEvent ? 'side-effect' : outputBytes > 0 ? 'partial-output' : 'no-output';
  if (cancelled) return { class: 'cancelled', boundary };
  if (malformed) return { class: 'protocol', boundary };
  if (status === 401) return { class: 'authorization', boundary };
  if (status === 403) return { class: 'ownership-or-authorization', boundary };
  if (status === 429) return { class: 'rate-limit-or-exhaustion', boundary };
  if (status >= 500) return { class: 'upstream-server', boundary };
  if (status >= 400) return { class: 'upstream-client', boundary };
  return { class: 'transport', boundary };
}

export function migrationDecision({ outputBytes = 0, toolEvent = false, contextComplete = false, replaySafe = false }) {
  if (toolEvent) return 'manual-action';
  if (outputBytes > 0) return 'terminal';
  if (contextComplete && replaySafe) return 'automatic';
  if (contextComplete) return 'conditional';
  return 'inconclusive';
}

export class RotatingCredentialModel {
  #generation = 0;
  #inflight = null;
  #valid = true;
  async refresh(operation) {
    if (!this.#valid) throw new Error('authorization-invalid');
    if (this.#inflight) return this.#inflight;
    this.#inflight = Promise.resolve().then(() => operation(this.#generation)).then(result => {
      if (!result?.rotated) throw new Error('rotation-rejected');
      this.#generation += 1;
      return { generation: this.#generation };
    }).finally(() => { this.#inflight = null; });
    return this.#inflight;
  }
  revoke() { this.#valid = false; }
  get state() { return { generation: this.#generation, valid: this.#valid }; }
}

export class OAuthLifecycleModel {
  #pending = new Set();
  #accounts = new Set();
  begin(state) { this.#pending.add(state); }
  callback({ state, identity = null, denied = false }) {
    if (!this.#pending.delete(state)) return 'invalid-state';
    if (denied) return 'denied';
    if (!identity) return 'missing-identity';
    const existed = this.#accounts.has(identity);
    this.#accounts.add(identity);
    return existed ? 'reauthorized' : 'authorized';
  }
  get accountCount() { return this.#accounts.size; }
}

export class SessionIdentityModel {
  #sessions = new Map();
  create(id, account, parent = null) {
    if (this.#sessions.has(id)) return 'duplicate';
    this.#sessions.set(id, { account, parent, state: 'active' });
    return parent ? 'forked' : 'created';
  }
  continue(id, account) {
    const session = this.#sessions.get(id);
    if (!session) return 'unknown';
    return session.account === account ? 'continued' : 'ownership-mismatch';
  }
  snapshot() { return JSON.stringify([...this.#sessions.entries()].sort()); }
  static restore(snapshot) {
    const model = new SessionIdentityModel();
    model.#sessions = new Map(JSON.parse(snapshot));
    return model;
  }
}

export class MigrationTransactionModel {
  state = 'source-bound';
  advance(next) {
    const allowed = {
      'source-bound': ['proposed'], proposed: ['reconstructing', 'source-bound'],
      reconstructing: ['ready', 'source-bound'], ready: ['committed', 'source-bound'], committed: [],
    };
    if (!allowed[this.state].includes(next)) throw new Error('invalid-migration-transition');
    this.state = next;
  }
  recover() { if (this.state !== 'committed') this.state = 'source-bound'; return this.state; }
}

export class UsageLedger {
  #attempts = new Map();
  record(event) {
    if (this.#attempts.has(event.attemptId)) return false;
    this.#attempts.set(event.attemptId, { ...event });
    return true;
  }
  summarize() {
    return [...this.#attempts.values()].reduce((sum, event) => ({
      attempts: sum.attempts + 1,
      input: sum.input + (event.input ?? 0),
      output: sum.output + (event.output ?? 0),
      unknown: sum.unknown + (event.input == null || event.output == null ? 1 : 0),
    }), { attempts: 0, input: 0, output: 0, unknown: 0 });
  }
}
