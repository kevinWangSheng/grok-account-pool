export const domainSchemaContractVersion = 'grok-pool-domain-schema/v5';
export const currentSchemaVersion = 5;

export const credentialEnvelopeSchemaSql = `
CREATE TABLE IF NOT EXISTS credential_envelopes (
  account_id TEXT PRIMARY KEY REFERENCES accounts(id),
  generation INTEGER NOT NULL CHECK (generation > 0),
  key_version INTEGER NOT NULL CHECK (key_version > 0),
  nonce BLOB NOT NULL CHECK (length(nonce) = 12),
  ciphertext BLOB NOT NULL CHECK (length(ciphertext) > 0 AND length(ciphertext) <= 1048576),
  auth_tag BLOB NOT NULL CHECK (length(auth_tag) = 16),
  updated_at TEXT NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS credential_envelopes_key_idx ON credential_envelopes(key_version, account_id);`;

export const oauthLifecycleSchemaSql = `
CREATE TABLE IF NOT EXISTS oauth_transactions (
  id TEXT PRIMARY KEY,
  state_hash TEXT NOT NULL UNIQUE CHECK (length(state_hash) = 64),
  redirect_uri_hash TEXT NOT NULL CHECK (length(redirect_uri_hash) = 64),
  status TEXT NOT NULL CHECK (status IN ('pending','exchanging','consumed','denied','expired','failed')),
  key_version INTEGER NOT NULL CHECK (key_version > 0),
  nonce BLOB NOT NULL CHECK (length(nonce) = 12),
  ciphertext BLOB NOT NULL CHECK (length(ciphertext) > 0 AND length(ciphertext) <= 1048576),
  auth_tag BLOB NOT NULL CHECK (length(auth_tag) = 16),
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  consumed_at TEXT,
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0)
) STRICT;
CREATE INDEX IF NOT EXISTS oauth_transactions_expiry_idx ON oauth_transactions(status, expires_at, id);
CREATE INDEX IF NOT EXISTS oauth_transactions_key_idx ON oauth_transactions(key_version, id);

CREATE TABLE IF NOT EXISTS account_authorization_metadata (
  account_id TEXT PRIMARY KEY REFERENCES accounts(id),
  profile_source TEXT NOT NULL,
  plan_class TEXT,
  plan_source TEXT NOT NULL,
  capabilities_json TEXT NOT NULL,
  capabilities_source TEXT NOT NULL,
  quality TEXT NOT NULL CHECK (quality IN ('authoritative','derived','estimated','unknown')),
  freshness_state TEXT NOT NULL CHECK (freshness_state IN ('fresh','stale','unknown')),
  observed_at TEXT NOT NULL,
  fresh_until TEXT,
  authorized_at TEXT,
  refreshed_at TEXT,
  last_error_class TEXT,
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  updated_at TEXT NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS authorization_metadata_freshness_idx ON account_authorization_metadata(freshness_state, fresh_until, account_id);

CREATE TABLE IF NOT EXISTS account_refresh_operations (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id),
  base_generation INTEGER NOT NULL CHECK (base_generation > 0),
  status TEXT NOT NULL CHECK (status IN ('refreshing','committed','failed','rejected')),
  error_class TEXT,
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  completed_at TEXT
) STRICT;
CREATE UNIQUE INDEX IF NOT EXISTS account_refresh_one_active_idx ON account_refresh_operations(account_id) WHERE status='refreshing';
CREATE INDEX IF NOT EXISTS account_refresh_status_idx ON account_refresh_operations(status, updated_at, id);`;

export const schedulerSchemaSql = `
CREATE TABLE IF NOT EXISTS scheduler_health (
  account_id TEXT PRIMARY KEY REFERENCES accounts(id),
  state TEXT NOT NULL CHECK (state IN ('healthy','cooldown','circuit-open','half-open')),
  consecutive_failures INTEGER NOT NULL DEFAULT 0 CHECK (consecutive_failures >= 0),
  cooldown_until TEXT,
  probe_in_flight INTEGER NOT NULL DEFAULT 0 CHECK (probe_in_flight IN (0,1)),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  updated_at TEXT NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS scheduler_admissions (
  id TEXT PRIMARY KEY,
  request_key TEXT NOT NULL UNIQUE,
  conversation_id TEXT NOT NULL REFERENCES conversations(id),
  account_id TEXT NOT NULL REFERENCES accounts(id),
  state TEXT NOT NULL CHECK (state IN ('queued','active','released','cancelled','timed-out')),
  deadline_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  completed_at TEXT
) STRICT;
CREATE INDEX IF NOT EXISTS scheduler_admissions_active_idx ON scheduler_admissions(state, account_id, created_at, id);
CREATE INDEX IF NOT EXISTS scheduler_admissions_queue_idx ON scheduler_admissions(state, created_at, id);

CREATE TABLE IF NOT EXISTS scheduler_decisions (
  admission_id TEXT PRIMARY KEY REFERENCES scheduler_admissions(id),
  policy_version TEXT NOT NULL,
  selected_account_id TEXT NOT NULL REFERENCES accounts(id),
  reason_code TEXT NOT NULL,
  candidate_count INTEGER NOT NULL CHECK (candidate_count >= 0),
  excluded_count INTEGER NOT NULL CHECK (excluded_count >= 0),
  input_quality TEXT NOT NULL CHECK (input_quality IN ('known','conditional','unknown')),
  created_at TEXT NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS scheduler_candidate_evaluations (
  admission_id TEXT NOT NULL REFERENCES scheduler_admissions(id),
  account_id TEXT NOT NULL REFERENCES accounts(id),
  included INTEGER NOT NULL CHECK (included IN (0,1)),
  reasons_json TEXT NOT NULL,
  priority INTEGER NOT NULL,
  configured_weight REAL NOT NULL CHECK (configured_weight > 0),
  effective_weight REAL NOT NULL CHECK (effective_weight > 0),
  capacity_class TEXT NOT NULL,
  capacity_quality TEXT NOT NULL,
  capacity_freshness TEXT NOT NULL,
  capacity_treatment TEXT NOT NULL,
  active_count INTEGER NOT NULL CHECK (active_count >= 0),
  limit_count INTEGER,
  PRIMARY KEY (admission_id, account_id)
) STRICT;

CREATE TABLE IF NOT EXISTS scheduler_service_state (
  account_id TEXT PRIMARY KEY REFERENCES accounts(id),
  service_count INTEGER NOT NULL DEFAULT 0 CHECK (service_count >= 0),
  updated_at TEXT NOT NULL
) STRICT;`;

export const poolPolicySchemaSql = `
CREATE TABLE IF NOT EXISTS pool_policy_versions (
  policy_id TEXT PRIMARY KEY,
  revision INTEGER NOT NULL UNIQUE CHECK (revision > 0),
  policy_json TEXT NOT NULL,
  content_hash TEXT NOT NULL CHECK (length(content_hash) = 64),
  source_policy_id TEXT REFERENCES pool_policy_versions(policy_id),
  operation TEXT NOT NULL CHECK (operation IN ('create','rollback')),
  actor TEXT NOT NULL,
  reason TEXT NOT NULL,
  created_at TEXT NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS pool_policy_activations (
  activation_id TEXT PRIMARY KEY,
  policy_id TEXT NOT NULL REFERENCES pool_policy_versions(policy_id),
  policy_revision INTEGER NOT NULL CHECK (policy_revision > 0),
  activation_sequence INTEGER NOT NULL UNIQUE CHECK (activation_sequence > 0),
  expected_activation_sequence INTEGER NOT NULL CHECK (expected_activation_sequence >= 0),
  actor TEXT NOT NULL,
  reason TEXT NOT NULL,
  activated_at TEXT NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS pool_policy_state (
  id TEXT PRIMARY KEY CHECK (id = 'active'),
  policy_id TEXT NOT NULL REFERENCES pool_policy_versions(policy_id),
  activation_sequence INTEGER NOT NULL CHECK (activation_sequence > 0),
  updated_at TEXT NOT NULL
) STRICT;

CREATE TRIGGER IF NOT EXISTS pool_policy_versions_no_update
BEFORE UPDATE ON pool_policy_versions BEGIN SELECT RAISE(ABORT, 'pool-policy-immutable'); END;
CREATE TRIGGER IF NOT EXISTS pool_policy_versions_no_delete
BEFORE DELETE ON pool_policy_versions BEGIN SELECT RAISE(ABORT, 'pool-policy-immutable'); END;
CREATE TRIGGER IF NOT EXISTS pool_policy_activations_no_update
BEFORE UPDATE ON pool_policy_activations BEGIN SELECT RAISE(ABORT, 'pool-policy-immutable'); END;
CREATE TRIGGER IF NOT EXISTS pool_policy_activations_no_delete
BEFORE DELETE ON pool_policy_activations BEGIN SELECT RAISE(ABORT, 'pool-policy-immutable'); END;`;

export const sessionContinuitySchemaSql = `
CREATE UNIQUE INDEX IF NOT EXISTS turns_one_active_conversation_idx ON turns(conversation_id) WHERE state IN ('admitted','running');

CREATE TABLE IF NOT EXISTS conversation_identity_mappings (
  conversation_id TEXT NOT NULL REFERENCES conversations(id),
  namespace TEXT NOT NULL,
  identity_hash TEXT NOT NULL CHECK (length(identity_hash) = 64),
  source TEXT NOT NULL,
  quality TEXT NOT NULL CHECK (quality IN ('authoritative','derived','unknown')),
  observed_at TEXT NOT NULL,
  PRIMARY KEY (conversation_id, namespace),
  UNIQUE (namespace, identity_hash)
) STRICT;

CREATE TABLE IF NOT EXISTS turn_recovery_records (
  turn_id TEXT PRIMARY KEY REFERENCES turns(id),
  reason_code TEXT NOT NULL,
  recovered_at TEXT NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS session_usage_links (
  conversation_id TEXT NOT NULL REFERENCES conversations(id),
  usage_observation_id TEXT NOT NULL UNIQUE REFERENCES usage_observations(id),
  linked_at TEXT NOT NULL,
  PRIMARY KEY (conversation_id, usage_observation_id)
) STRICT;

CREATE TABLE IF NOT EXISTS session_migration_links (
  conversation_id TEXT NOT NULL REFERENCES conversations(id),
  migration_id TEXT NOT NULL UNIQUE REFERENCES migrations(id),
  linked_at TEXT NOT NULL,
  PRIMARY KEY (conversation_id, migration_id)
) STRICT;

CREATE TABLE IF NOT EXISTS migration_transitions (
  transition_id TEXT PRIMARY KEY,
  migration_id TEXT NOT NULL REFERENCES migrations(id),
  from_state TEXT,
  to_state TEXT NOT NULL,
  reason_code TEXT NOT NULL,
  attempt_count INTEGER NOT NULL CHECK (attempt_count >= 0),
  sequence INTEGER NOT NULL CHECK (sequence > 0),
  observed_at TEXT NOT NULL,
  UNIQUE (migration_id, sequence)
) STRICT;
CREATE INDEX IF NOT EXISTS migration_transitions_history_idx ON migration_transitions(migration_id, sequence);`;

export const schemaSql = `
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS schema_migrations (
  version INTEGER PRIMARY KEY CHECK (version > 0),
  contract_version TEXT NOT NULL,
  applied_at TEXT NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS accounts (
  id TEXT PRIMARY KEY,
  upstream_identity_hash TEXT NOT NULL UNIQUE,
  label TEXT,
  administrative_state TEXT NOT NULL CHECK (administrative_state IN ('enabled','disabled','draining','removed')),
  authorization_state TEXT NOT NULL CHECK (authorization_state IN ('unknown','authorized','refreshing','reauthorization-required','invalid','revoked')),
  health_state TEXT NOT NULL CHECK (health_state IN ('unknown','healthy','degraded','cooldown','unavailable')),
  priority INTEGER NOT NULL DEFAULT 0,
  weight REAL NOT NULL DEFAULT 1 CHECK (weight > 0),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS credential_references (
  account_id TEXT PRIMARY KEY REFERENCES accounts(id),
  generation INTEGER NOT NULL CHECK (generation > 0),
  vault_reference TEXT NOT NULL UNIQUE,
  updated_at TEXT NOT NULL
) STRICT;

${credentialEnvelopeSchemaSql}

${oauthLifecycleSchemaSql}

${schedulerSchemaSql}

${poolPolicySchemaSql}

CREATE TABLE IF NOT EXISTS conversations (
  id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL,
  parent_conversation_id TEXT REFERENCES conversations(id),
  lifecycle_state TEXT NOT NULL CHECK (lifecycle_state IN ('active','completed','cancelled','failed','removed')),
  context_quality TEXT NOT NULL CHECK (context_quality IN ('unknown','complete-cumulative-text-no-compaction','incomplete','compacted','upstream-only')),
  ownership_quality TEXT NOT NULL CHECK (ownership_quality IN ('unknown','observed-account-bound','portable','non-portable')),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK (parent_conversation_id IS NULL OR parent_conversation_id <> id)
) STRICT;

CREATE TABLE IF NOT EXISTS bindings (
  conversation_id TEXT PRIMARY KEY REFERENCES conversations(id),
  account_id TEXT NOT NULL REFERENCES accounts(id),
  state TEXT NOT NULL CHECK (state IN ('active','draining','migration-pending','released')),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  bound_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS turns (
  id TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL REFERENCES conversations(id),
  operation TEXT NOT NULL CHECK (operation IN ('new','resume','continue','fork')),
  state TEXT NOT NULL CHECK (state IN ('admitted','running','completed','cancelled','failed')),
  context_quality TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS requests (
  id TEXT PRIMARY KEY,
  turn_id TEXT NOT NULL REFERENCES turns(id),
  route_class TEXT NOT NULL CHECK (route_class IN ('model','model-auxiliary','management')),
  state TEXT NOT NULL CHECK (state IN ('admitted','running','completed','cancelled','failed')),
  received_at TEXT NOT NULL,
  completed_at TEXT
) STRICT;

CREATE TABLE IF NOT EXISTS attempts (
  id TEXT PRIMARY KEY,
  request_id TEXT NOT NULL REFERENCES requests(id),
  account_id TEXT REFERENCES accounts(id),
  ordinal INTEGER NOT NULL CHECK (ordinal > 0),
  state TEXT NOT NULL CHECK (state IN ('started','completed','failed','cancelled','disconnected')),
  failure_class TEXT,
  output_boundary TEXT NOT NULL CHECK (output_boundary IN ('unknown','no-output','partial-output','side-effect','complete')),
  side_effect_state TEXT NOT NULL CHECK (side_effect_state IN ('unknown','none','possible','observed')),
  started_at TEXT NOT NULL,
  completed_at TEXT,
  UNIQUE (request_id, ordinal)
) STRICT;

CREATE TABLE IF NOT EXISTS quota_observations (
  id TEXT PRIMARY KEY,
  source_observation_id TEXT NOT NULL UNIQUE,
  account_id TEXT NOT NULL REFERENCES accounts(id),
  conversation_id TEXT REFERENCES conversations(id),
  model_id TEXT,
  scope TEXT NOT NULL CHECK (scope IN ('account','model','conversation','request','unknown')),
  metric TEXT NOT NULL,
  numeric_value REAL,
  unit TEXT NOT NULL,
  source TEXT NOT NULL,
  quality TEXT NOT NULL CHECK (quality IN ('authoritative','derived','estimated','unknown')),
  freshness_state TEXT NOT NULL CHECK (freshness_state IN ('fresh','stale','unknown')),
  fresh_until TEXT,
  reset_at TEXT,
  capacity_class TEXT NOT NULL CHECK (capacity_class IN ('available','quota-exhausted','rate-limit-or-exhaustion','concurrency-limited','authorization-invalid','plan-restricted','upstream-overload','unknown')),
  correction_of_id TEXT UNIQUE REFERENCES quota_observations(id),
  observed_at TEXT NOT NULL,
  CHECK (quality <> 'unknown' OR numeric_value IS NULL),
  CHECK (correction_of_id IS NULL OR correction_of_id <> id)
) STRICT;

CREATE TABLE IF NOT EXISTS usage_observations (
  id TEXT PRIMARY KEY,
  source_observation_id TEXT NOT NULL,
  attempt_id TEXT NOT NULL REFERENCES attempts(id),
  request_id TEXT NOT NULL REFERENCES requests(id),
  account_id TEXT NOT NULL REFERENCES accounts(id),
  conversation_id TEXT NOT NULL REFERENCES conversations(id),
  model_id TEXT,
  category TEXT NOT NULL CHECK (category IN ('input','output','reasoning','cached','total','unknown')),
  token_count INTEGER CHECK (token_count IS NULL OR token_count >= 0),
  source TEXT NOT NULL,
  quality TEXT NOT NULL CHECK (quality IN ('authoritative','derived','estimated','unknown')),
  freshness_state TEXT NOT NULL CHECK (freshness_state IN ('fresh','stale','unknown')),
  correction_of_id TEXT UNIQUE REFERENCES usage_observations(id),
  observed_at TEXT NOT NULL,
  UNIQUE (source_observation_id, category),
  CHECK (quality <> 'unknown' OR token_count IS NULL),
  CHECK (correction_of_id IS NULL OR correction_of_id <> id)
) STRICT;

CREATE TABLE IF NOT EXISTS decisions (
  id TEXT PRIMARY KEY,
  request_id TEXT REFERENCES requests(id),
  turn_id TEXT REFERENCES turns(id),
  decision_type TEXT NOT NULL,
  policy_version TEXT NOT NULL,
  outcome TEXT NOT NULL,
  reason_code TEXT NOT NULL,
  input_quality TEXT NOT NULL CHECK (input_quality IN ('known','conditional','unknown')),
  created_at TEXT NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS migrations (
  id TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL REFERENCES conversations(id),
  turn_id TEXT REFERENCES turns(id),
  source_account_id TEXT NOT NULL REFERENCES accounts(id),
  target_account_id TEXT REFERENCES accounts(id),
  state TEXT NOT NULL CHECK (state IN ('proposed','eligible','reconstructing','ready','committed','failed','manual-action')),
  reason_code TEXT NOT NULL,
  attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  context_quality TEXT NOT NULL,
  ownership_quality TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK (target_account_id IS NULL OR target_account_id <> source_account_id)
) STRICT;

CREATE TABLE IF NOT EXISTS events (
  event_id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  request_id TEXT REFERENCES requests(id),
  turn_id TEXT REFERENCES turns(id),
  attempt_id TEXT REFERENCES attempts(id),
  conversation_id TEXT REFERENCES conversations(id),
  causal_event_id TEXT REFERENCES events(event_id),
  sequence INTEGER NOT NULL CHECK (sequence >= 0),
  observed_at TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  UNIQUE (request_id, sequence, event_type)
) STRICT;

CREATE TABLE IF NOT EXISTS audit_events (
  audit_id TEXT PRIMARY KEY,
  actor_type TEXT NOT NULL,
  action TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_pseudonym TEXT NOT NULL,
  observed_at TEXT NOT NULL,
  payload_json TEXT NOT NULL
) STRICT;

CREATE TRIGGER IF NOT EXISTS audit_events_no_update
BEFORE UPDATE ON audit_events BEGIN SELECT RAISE(ABORT, 'audit-immutable'); END;
CREATE TRIGGER IF NOT EXISTS audit_events_no_delete
BEFORE DELETE ON audit_events BEGIN SELECT RAISE(ABORT, 'audit-immutable'); END;

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  updated_at TEXT NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS idempotency_records (
  operation_key TEXT PRIMARY KEY,
  operation_type TEXT NOT NULL,
  result_reference TEXT NOT NULL,
  created_at TEXT NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS entity_leases (
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  owner_id TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  expires_at TEXT NOT NULL,
  PRIMARY KEY (entity_type, entity_id)
) STRICT;

CREATE TABLE IF NOT EXISTS query_snapshots (
  snapshot_id TEXT PRIMARY KEY,
  max_event_rowid INTEGER NOT NULL CHECK (max_event_rowid >= 0),
  filters_hash TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS retention_runs (
  run_id TEXT PRIMARY KEY,
  cutoff_at TEXT NOT NULL,
  considered_count INTEGER NOT NULL CHECK (considered_count >= 0),
  deleted_count INTEGER NOT NULL CHECK (deleted_count >= 0),
  protected_count INTEGER NOT NULL CHECK (protected_count >= 0),
  executed_at TEXT NOT NULL
) STRICT;

${sessionContinuitySchemaSql}

CREATE INDEX IF NOT EXISTS accounts_state_idx ON accounts(administrative_state, authorization_state, health_state, id);
CREATE INDEX IF NOT EXISTS turns_conversation_idx ON turns(conversation_id, created_at, id);
CREATE INDEX IF NOT EXISTS requests_turn_idx ON requests(turn_id, received_at, id);
-- M08-T03 dashboard analytics (measured need, DSH-PERF-001): half-open received_at window
-- scans and request-attributed usage aggregation over 100k-request/30-day datasets.
CREATE INDEX IF NOT EXISTS requests_received_idx ON requests(received_at, id);
CREATE INDEX IF NOT EXISTS usage_request_idx ON usage_observations(request_id, category, token_count, correction_of_id);
CREATE INDEX IF NOT EXISTS attempts_request_idx ON attempts(request_id, ordinal);
CREATE INDEX IF NOT EXISTS quota_account_metric_idx ON quota_observations(account_id, metric, observed_at, id);
CREATE INDEX IF NOT EXISTS usage_attempt_idx ON usage_observations(attempt_id, category);
CREATE INDEX IF NOT EXISTS usage_attribution_idx ON usage_observations(account_id,conversation_id,model_id,observed_at,id);
CREATE INDEX IF NOT EXISTS events_request_idx ON events(request_id, sequence, event_id);
CREATE INDEX IF NOT EXISTS audit_target_idx ON audit_events(target_type, target_pseudonym, observed_at, audit_id);
CREATE INDEX IF NOT EXISTS events_time_idx ON events(observed_at, event_id);
CREATE INDEX IF NOT EXISTS query_snapshots_expiry_idx ON query_snapshots(expires_at, snapshot_id);
`;
