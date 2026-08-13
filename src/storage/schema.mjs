export const domainSchemaContractVersion = 'grok-pool-domain-schema/v6';
export const currentSchemaVersion = 6;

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

CREATE TABLE IF NOT EXISTS scheduler_decision_envelopes (
  admission_id TEXT PRIMARY KEY REFERENCES scheduler_decisions(admission_id),
  envelope_version INTEGER NOT NULL CHECK (envelope_version = 1),
  envelope_json TEXT NOT NULL CHECK (length(envelope_json) > 1 AND length(envelope_json) <= 1048576 AND json_valid(envelope_json)),
  created_at TEXT NOT NULL
) STRICT;

CREATE TRIGGER IF NOT EXISTS scheduler_decision_envelopes_no_update
BEFORE UPDATE ON scheduler_decision_envelopes BEGIN SELECT RAISE(ABORT, 'scheduler-decision-envelope-immutable'); END;
CREATE TRIGGER IF NOT EXISTS scheduler_decision_envelopes_no_delete
BEFORE DELETE ON scheduler_decision_envelopes BEGIN SELECT RAISE(ABORT, 'scheduler-decision-envelope-immutable'); END;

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

// M08-T03 / schema v5: one compact, transactionally maintained row per logical request.
// Dashboard aggregate misses scan this bounded-width source instead of repeatedly joining
// the full attempt and usage ledgers. The ledgers remain authoritative; this table is a
// rebuildable projection whose migration backfill is independently reconciled in M09.
export const dashboardAnalyticsSchemaSql = `
CREATE TABLE IF NOT EXISTS request_operational_facts (
  request_id TEXT PRIMARY KEY REFERENCES requests(id),
  received_at TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('admitted','running','completed','cancelled','failed')),
  duration_ms INTEGER CHECK (duration_ms IS NULL OR duration_ms >= 0),
  attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  failure_class TEXT,
  failure_ordinal INTEGER CHECK (failure_ordinal IS NULL OR failure_ordinal > 0),
  input_total INTEGER NOT NULL DEFAULT 0, input_known INTEGER NOT NULL DEFAULT 0, input_rows INTEGER NOT NULL DEFAULT 0,
  output_total INTEGER NOT NULL DEFAULT 0, output_known INTEGER NOT NULL DEFAULT 0, output_rows INTEGER NOT NULL DEFAULT 0,
  reasoning_total INTEGER NOT NULL DEFAULT 0, reasoning_known INTEGER NOT NULL DEFAULT 0, reasoning_rows INTEGER NOT NULL DEFAULT 0,
  cached_total INTEGER NOT NULL DEFAULT 0, cached_known INTEGER NOT NULL DEFAULT 0, cached_rows INTEGER NOT NULL DEFAULT 0,
  total_total INTEGER NOT NULL DEFAULT 0, total_known INTEGER NOT NULL DEFAULT 0, total_rows INTEGER NOT NULL DEFAULT 0,
  CHECK (input_known >= 0 AND input_rows >= input_known),
  CHECK (output_known >= 0 AND output_rows >= output_known),
  CHECK (reasoning_known >= 0 AND reasoning_rows >= reasoning_known),
  CHECK (cached_known >= 0 AND cached_rows >= cached_known),
  CHECK (total_known >= 0 AND total_rows >= total_known)
) STRICT;

CREATE TABLE IF NOT EXISTS session_operational_facts (
  conversation_id TEXT PRIMARY KEY REFERENCES conversations(id),
  latest_activity TEXT NOT NULL,
  binding_active INTEGER NOT NULL DEFAULT 0 CHECK (binding_active IN (0,1)),
  active_turn_count INTEGER NOT NULL DEFAULT 0 CHECK (active_turn_count >= 0)
) STRICT;

CREATE INDEX IF NOT EXISTS requests_received_idx ON requests(received_at, id);
CREATE INDEX IF NOT EXISTS usage_request_idx ON usage_observations(request_id, category, token_count, correction_of_id);
CREATE INDEX IF NOT EXISTS attempts_request_idx ON attempts(request_id, ordinal);
CREATE INDEX IF NOT EXISTS request_operational_received_idx ON request_operational_facts(received_at, request_id);
CREATE INDEX IF NOT EXISTS request_operational_rollup_idx ON request_operational_facts(
  received_at,state,duration_ms,attempt_count,
  input_total,input_known,input_rows,output_total,output_known,output_rows,
  reasoning_total,reasoning_known,reasoning_rows,cached_total,cached_known,cached_rows,
  total_total,total_known,total_rows);
CREATE INDEX IF NOT EXISTS request_operational_duration_idx ON request_operational_facts(duration_ms, received_at, request_id) WHERE duration_ms IS NOT NULL;
CREATE INDEX IF NOT EXISTS request_operational_failure_idx ON request_operational_facts(received_at, failure_class) WHERE state='failed' AND failure_class IS NOT NULL;
CREATE INDEX IF NOT EXISTS session_operational_activity_idx ON session_operational_facts(latest_activity,binding_active,active_turn_count);

WITH
  attempt_counts AS (
    SELECT request_id, count(*) AS attempt_count FROM attempts GROUP BY request_id
  ),
  last_failure_ordinals AS (
    SELECT request_id, max(ordinal) AS ordinal FROM attempts WHERE failure_class IS NOT NULL GROUP BY request_id
  ),
  last_failures AS (
    SELECT a.request_id,a.failure_class,a.ordinal FROM attempts a
    JOIN last_failure_ordinals l ON l.request_id=a.request_id AND l.ordinal=a.ordinal
  ),
  active_usage AS (
    SELECT u.* FROM usage_observations u
    WHERE NOT EXISTS (SELECT 1 FROM usage_observations c WHERE c.correction_of_id=u.id)
  ),
  usage_rollup AS (
    SELECT request_id,
      coalesce(sum(CASE WHEN category='input' THEN coalesce(token_count,0) ELSE 0 END),0) AS input_total,
      sum(CASE WHEN category='input' AND token_count IS NOT NULL THEN 1 ELSE 0 END) AS input_known,
      sum(category='input') AS input_rows,
      coalesce(sum(CASE WHEN category='output' THEN coalesce(token_count,0) ELSE 0 END),0) AS output_total,
      sum(CASE WHEN category='output' AND token_count IS NOT NULL THEN 1 ELSE 0 END) AS output_known,
      sum(category='output') AS output_rows,
      coalesce(sum(CASE WHEN category='reasoning' THEN coalesce(token_count,0) ELSE 0 END),0) AS reasoning_total,
      sum(CASE WHEN category='reasoning' AND token_count IS NOT NULL THEN 1 ELSE 0 END) AS reasoning_known,
      sum(category='reasoning') AS reasoning_rows,
      coalesce(sum(CASE WHEN category='cached' THEN coalesce(token_count,0) ELSE 0 END),0) AS cached_total,
      sum(CASE WHEN category='cached' AND token_count IS NOT NULL THEN 1 ELSE 0 END) AS cached_known,
      sum(category='cached') AS cached_rows,
      coalesce(sum(CASE WHEN category='total' THEN coalesce(token_count,0) ELSE 0 END),0) AS total_total,
      sum(CASE WHEN category='total' AND token_count IS NOT NULL THEN 1 ELSE 0 END) AS total_known,
      sum(category='total') AS total_rows
    FROM active_usage GROUP BY request_id
  )
INSERT OR IGNORE INTO request_operational_facts(
  request_id,received_at,state,duration_ms,attempt_count,failure_class,failure_ordinal,
  input_total,input_known,input_rows,output_total,output_known,output_rows,
  reasoning_total,reasoning_known,reasoning_rows,cached_total,cached_known,cached_rows,
  total_total,total_known,total_rows)
SELECT r.id,r.received_at,r.state,
  CASE WHEN r.state IN ('completed','cancelled','failed') AND r.completed_at IS NOT NULL
    AND (julianday(r.completed_at)-julianday(r.received_at)) >= 0
    THEN CAST((julianday(r.completed_at)-julianday(r.received_at))*86400000.0+0.5 AS INTEGER) ELSE NULL END,
  coalesce(ac.attempt_count,0),lf.failure_class,lf.ordinal,
  coalesce(u.input_total,0),coalesce(u.input_known,0),coalesce(u.input_rows,0),
  coalesce(u.output_total,0),coalesce(u.output_known,0),coalesce(u.output_rows,0),
  coalesce(u.reasoning_total,0),coalesce(u.reasoning_known,0),coalesce(u.reasoning_rows,0),
  coalesce(u.cached_total,0),coalesce(u.cached_known,0),coalesce(u.cached_rows,0),
  coalesce(u.total_total,0),coalesce(u.total_known,0),coalesce(u.total_rows,0)
FROM requests r
LEFT JOIN attempt_counts ac ON ac.request_id=r.id
LEFT JOIN last_failures lf ON lf.request_id=r.id
LEFT JOIN usage_rollup u ON u.request_id=r.id;

INSERT OR IGNORE INTO session_operational_facts(conversation_id,latest_activity,binding_active,active_turn_count)
SELECT c.id,max(c.updated_at,
    coalesce((SELECT max(t.updated_at) FROM turns t WHERE t.conversation_id=c.id),''),
    coalesce((SELECT b.updated_at FROM bindings b WHERE b.conversation_id=c.id),'')),
  EXISTS (SELECT 1 FROM bindings b WHERE b.conversation_id=c.id AND b.state IN ('active','draining')),
  (SELECT count(*) FROM turns t WHERE t.conversation_id=c.id AND t.state IN ('admitted','running'))
FROM conversations c;

CREATE TRIGGER IF NOT EXISTS request_operational_request_insert
AFTER INSERT ON requests BEGIN
  INSERT INTO request_operational_facts(request_id,received_at,state,duration_ms)
  VALUES (NEW.id,NEW.received_at,NEW.state,
    CASE WHEN NEW.state IN ('completed','cancelled','failed') AND NEW.completed_at IS NOT NULL
      AND (julianday(NEW.completed_at)-julianday(NEW.received_at)) >= 0
      THEN CAST((julianday(NEW.completed_at)-julianday(NEW.received_at))*86400000.0+0.5 AS INTEGER) ELSE NULL END);
END;

CREATE TRIGGER IF NOT EXISTS request_operational_request_update
AFTER UPDATE OF state,received_at,completed_at ON requests BEGIN
  UPDATE request_operational_facts SET received_at=NEW.received_at,state=NEW.state,
    duration_ms=CASE WHEN NEW.state IN ('completed','cancelled','failed') AND NEW.completed_at IS NOT NULL
      AND (julianday(NEW.completed_at)-julianday(NEW.received_at)) >= 0
      THEN CAST((julianday(NEW.completed_at)-julianday(NEW.received_at))*86400000.0+0.5 AS INTEGER) ELSE NULL END
  WHERE request_id=NEW.id;
END;

CREATE TRIGGER IF NOT EXISTS request_operational_attempt_insert
AFTER INSERT ON attempts BEGIN
  UPDATE request_operational_facts SET attempt_count=attempt_count+1,
    failure_class=CASE WHEN NEW.failure_class IS NOT NULL AND (failure_ordinal IS NULL OR NEW.ordinal >= failure_ordinal) THEN NEW.failure_class ELSE failure_class END,
    failure_ordinal=CASE WHEN NEW.failure_class IS NOT NULL AND (failure_ordinal IS NULL OR NEW.ordinal >= failure_ordinal) THEN NEW.ordinal ELSE failure_ordinal END
  WHERE request_id=NEW.request_id;
END;

CREATE TRIGGER IF NOT EXISTS request_operational_attempt_update
AFTER UPDATE OF failure_class,ordinal ON attempts BEGIN
  UPDATE request_operational_facts SET
    failure_class=(SELECT a.failure_class FROM attempts a WHERE a.request_id=NEW.request_id AND a.failure_class IS NOT NULL ORDER BY a.ordinal DESC LIMIT 1),
    failure_ordinal=(SELECT a.ordinal FROM attempts a WHERE a.request_id=NEW.request_id AND a.failure_class IS NOT NULL ORDER BY a.ordinal DESC LIMIT 1)
  WHERE request_id=NEW.request_id;
END;

CREATE TRIGGER IF NOT EXISTS request_operational_usage_insert
AFTER INSERT ON usage_observations BEGIN
  UPDATE request_operational_facts SET
    input_total=input_total + CASE WHEN NEW.category='input' THEN coalesce(NEW.token_count,0) ELSE 0 END
      - coalesce((SELECT CASE WHEN u.category='input' THEN coalesce(u.token_count,0) ELSE 0 END FROM usage_observations u WHERE u.id=NEW.correction_of_id),0),
    input_known=input_known + CASE WHEN NEW.category='input' AND NEW.token_count IS NOT NULL THEN 1 ELSE 0 END
      - coalesce((SELECT CASE WHEN u.category='input' AND u.token_count IS NOT NULL THEN 1 ELSE 0 END FROM usage_observations u WHERE u.id=NEW.correction_of_id),0),
    input_rows=input_rows + CASE WHEN NEW.category='input' THEN 1 ELSE 0 END
      - coalesce((SELECT CASE WHEN u.category='input' THEN 1 ELSE 0 END FROM usage_observations u WHERE u.id=NEW.correction_of_id),0),
    output_total=output_total + CASE WHEN NEW.category='output' THEN coalesce(NEW.token_count,0) ELSE 0 END
      - coalesce((SELECT CASE WHEN u.category='output' THEN coalesce(u.token_count,0) ELSE 0 END FROM usage_observations u WHERE u.id=NEW.correction_of_id),0),
    output_known=output_known + CASE WHEN NEW.category='output' AND NEW.token_count IS NOT NULL THEN 1 ELSE 0 END
      - coalesce((SELECT CASE WHEN u.category='output' AND u.token_count IS NOT NULL THEN 1 ELSE 0 END FROM usage_observations u WHERE u.id=NEW.correction_of_id),0),
    output_rows=output_rows + CASE WHEN NEW.category='output' THEN 1 ELSE 0 END
      - coalesce((SELECT CASE WHEN u.category='output' THEN 1 ELSE 0 END FROM usage_observations u WHERE u.id=NEW.correction_of_id),0),
    reasoning_total=reasoning_total + CASE WHEN NEW.category='reasoning' THEN coalesce(NEW.token_count,0) ELSE 0 END
      - coalesce((SELECT CASE WHEN u.category='reasoning' THEN coalesce(u.token_count,0) ELSE 0 END FROM usage_observations u WHERE u.id=NEW.correction_of_id),0),
    reasoning_known=reasoning_known + CASE WHEN NEW.category='reasoning' AND NEW.token_count IS NOT NULL THEN 1 ELSE 0 END
      - coalesce((SELECT CASE WHEN u.category='reasoning' AND u.token_count IS NOT NULL THEN 1 ELSE 0 END FROM usage_observations u WHERE u.id=NEW.correction_of_id),0),
    reasoning_rows=reasoning_rows + CASE WHEN NEW.category='reasoning' THEN 1 ELSE 0 END
      - coalesce((SELECT CASE WHEN u.category='reasoning' THEN 1 ELSE 0 END FROM usage_observations u WHERE u.id=NEW.correction_of_id),0),
    cached_total=cached_total + CASE WHEN NEW.category='cached' THEN coalesce(NEW.token_count,0) ELSE 0 END
      - coalesce((SELECT CASE WHEN u.category='cached' THEN coalesce(u.token_count,0) ELSE 0 END FROM usage_observations u WHERE u.id=NEW.correction_of_id),0),
    cached_known=cached_known + CASE WHEN NEW.category='cached' AND NEW.token_count IS NOT NULL THEN 1 ELSE 0 END
      - coalesce((SELECT CASE WHEN u.category='cached' AND u.token_count IS NOT NULL THEN 1 ELSE 0 END FROM usage_observations u WHERE u.id=NEW.correction_of_id),0),
    cached_rows=cached_rows + CASE WHEN NEW.category='cached' THEN 1 ELSE 0 END
      - coalesce((SELECT CASE WHEN u.category='cached' THEN 1 ELSE 0 END FROM usage_observations u WHERE u.id=NEW.correction_of_id),0),
    total_total=total_total + CASE WHEN NEW.category='total' THEN coalesce(NEW.token_count,0) ELSE 0 END
      - coalesce((SELECT CASE WHEN u.category='total' THEN coalesce(u.token_count,0) ELSE 0 END FROM usage_observations u WHERE u.id=NEW.correction_of_id),0),
    total_known=total_known + CASE WHEN NEW.category='total' AND NEW.token_count IS NOT NULL THEN 1 ELSE 0 END
      - coalesce((SELECT CASE WHEN u.category='total' AND u.token_count IS NOT NULL THEN 1 ELSE 0 END FROM usage_observations u WHERE u.id=NEW.correction_of_id),0),
    total_rows=total_rows + CASE WHEN NEW.category='total' THEN 1 ELSE 0 END
      - coalesce((SELECT CASE WHEN u.category='total' THEN 1 ELSE 0 END FROM usage_observations u WHERE u.id=NEW.correction_of_id),0)
  WHERE request_id=NEW.request_id;
END;

CREATE TRIGGER IF NOT EXISTS session_operational_conversation_insert
AFTER INSERT ON conversations BEGIN
  INSERT INTO session_operational_facts(conversation_id,latest_activity) VALUES (NEW.id,NEW.updated_at);
END;

CREATE TRIGGER IF NOT EXISTS session_operational_conversation_update
AFTER UPDATE OF updated_at ON conversations BEGIN
  UPDATE session_operational_facts SET latest_activity=max(NEW.updated_at,
    coalesce((SELECT max(t.updated_at) FROM turns t WHERE t.conversation_id=NEW.id),''),
    coalesce((SELECT b.updated_at FROM bindings b WHERE b.conversation_id=NEW.id),''))
  WHERE conversation_id=NEW.id;
END;

CREATE TRIGGER IF NOT EXISTS session_operational_binding_insert
AFTER INSERT ON bindings BEGIN
  UPDATE session_operational_facts SET binding_active=NEW.state IN ('active','draining'),
    latest_activity=max(latest_activity,NEW.updated_at) WHERE conversation_id=NEW.conversation_id;
END;

CREATE TRIGGER IF NOT EXISTS session_operational_binding_update
AFTER UPDATE OF state,updated_at ON bindings BEGIN
  UPDATE session_operational_facts SET binding_active=NEW.state IN ('active','draining'),
    latest_activity=max((SELECT c.updated_at FROM conversations c WHERE c.id=NEW.conversation_id),NEW.updated_at,
      coalesce((SELECT max(t.updated_at) FROM turns t WHERE t.conversation_id=NEW.conversation_id),''))
  WHERE conversation_id=NEW.conversation_id;
END;

CREATE TRIGGER IF NOT EXISTS session_operational_turn_insert
AFTER INSERT ON turns BEGIN
  UPDATE session_operational_facts SET
    active_turn_count=(SELECT count(*) FROM turns t WHERE t.conversation_id=NEW.conversation_id AND t.state IN ('admitted','running')),
    latest_activity=max(latest_activity,NEW.updated_at) WHERE conversation_id=NEW.conversation_id;
END;

CREATE TRIGGER IF NOT EXISTS session_operational_turn_update
AFTER UPDATE OF state,updated_at ON turns BEGIN
  UPDATE session_operational_facts SET
    active_turn_count=(SELECT count(*) FROM turns t WHERE t.conversation_id=NEW.conversation_id AND t.state IN ('admitted','running')),
    latest_activity=max((SELECT c.updated_at FROM conversations c WHERE c.id=NEW.conversation_id),
      coalesce((SELECT b.updated_at FROM bindings b WHERE b.conversation_id=NEW.conversation_id),''),
      coalesce((SELECT max(t.updated_at) FROM turns t WHERE t.conversation_id=NEW.conversation_id),''))
  WHERE conversation_id=NEW.conversation_id;
END;`;

// M07-T03 / schema v6: provider-scoped quota windows (M07-E03/V03 CLI OAuth contract).
// quota_observations gains provider/period/label/fetch-correlation columns (see
// quotaWindowColumnMigrations for the forward-migration ALTERs applied to pre-v6 stores);
// quota_collection_runs records one row per provider collection route attempt so partial
// failure keeps an explicit unavailable reason instead of silently dropping the window.
// M08-T04 historical Reports analytics (additive, reader-compatible): covering indexes so
// the report distributions (account, model, session, route class) over the accepted
// 100k-request/30-day scale dataset stay index-only instead of fetching one table row per
// joined attempt/usage/turn/request row. Measured need: scripts/m08-t04-profile.mjs showed
// the 30d report at 5.7 s without them (model distribution alone 2.4 s on table-row
// fetches). CREATE INDEX IF NOT EXISTS applies idempotently on every store open, so no
// schema version bump and no backfill are required; older readers ignore unknown indexes.
export const reportAnalyticsSchemaSql = `
DROP INDEX IF EXISTS usage_report_covering_idx;
DROP INDEX IF EXISTS requests_report_covering_idx;
CREATE INDEX IF NOT EXISTS usage_report_covering2_idx ON usage_observations(request_id, model_id, category, token_count, correction_of_id, id);
CREATE INDEX IF NOT EXISTS attempts_report_covering_idx ON attempts(request_id, account_id, state);
CREATE INDEX IF NOT EXISTS turns_report_covering_idx ON turns(id, conversation_id);
CREATE INDEX IF NOT EXISTS requests_report_covering2_idx ON requests(received_at, turn_id, route_class, state, id);`;

export const quotaWindowSchemaSql = `
CREATE TABLE IF NOT EXISTS quota_collection_runs (
  id TEXT PRIMARY KEY,
  run_id TEXT NOT NULL,
  account_id TEXT NOT NULL REFERENCES accounts(id),
  provider TEXT NOT NULL,
  collection_trigger TEXT NOT NULL CHECK (collection_trigger IN ('authorization','periodic','management-refresh')),
  route TEXT NOT NULL,
  attempt INTEGER NOT NULL CHECK (attempt >= 1),
  outcome TEXT NOT NULL CHECK (outcome IN ('ok','empty','authorization','unsupported','rate-limit-or-exhaustion','upstream-server','client-error','timeout','network-error','malformed')),
  http_status INTEGER,
  reason TEXT,
  unavailable_fields_json TEXT NOT NULL DEFAULT '[]',
  observed_at TEXT NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS quota_collection_runs_account_idx ON quota_collection_runs(account_id, observed_at, id);
CREATE INDEX IF NOT EXISTS quota_collection_runs_run_idx ON quota_collection_runs(run_id, route, attempt);
CREATE INDEX IF NOT EXISTS quota_window_observations_idx ON quota_observations(account_id, provider, period_kind, period_start, metric, observed_at, id);

-- Retention rollup. Compaction drops a closed window's redundant interior samples but the
-- window's observation count is reported to operators, so the dropped rows are counted here
-- before they are deleted and quotaWindowSummaries adds the tally back. Without this the
-- count would silently fall from "how often we sampled this cycle" to "how many rows we
-- still hold", which is a different number with the same name.
-- reset_key is coalesce(reset_at,''): a window is identified by the (period_start, reset_at)
-- pair the rows carry, and NULLs do not compare equal inside a primary key.
CREATE TABLE IF NOT EXISTS quota_window_rollups (
  account_id TEXT NOT NULL REFERENCES accounts(id),
  provider TEXT NOT NULL,
  period_start TEXT NOT NULL,
  reset_key TEXT NOT NULL,
  compacted_count INTEGER NOT NULL CHECK (compacted_count >= 0),
  compacted_through TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (account_id, provider, period_start, reset_key)
) STRICT;`;

// Column additions applied to pre-v6 stores by migrateStore; fresh stores receive the
// same columns inline from the quota_observations CREATE TABLE above.
export const quotaWindowColumnMigrations = Object.freeze([
  Object.freeze({ name: 'provider', ddl: 'provider TEXT' }),
  Object.freeze({ name: 'period_kind', ddl: 'period_kind TEXT' }),
  Object.freeze({ name: 'period_start', ddl: 'period_start TEXT' }),
  Object.freeze({ name: 'label', ddl: 'label TEXT' }),
  Object.freeze({ name: 'source_fetch_id', ddl: 'source_fetch_id TEXT' }),
]);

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
  provider TEXT,
  period_kind TEXT,
  period_start TEXT,
  label TEXT,
  source_fetch_id TEXT,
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

${dashboardAnalyticsSchemaSql}

${reportAnalyticsSchemaSql}

${quotaWindowSchemaSql}

CREATE INDEX IF NOT EXISTS accounts_state_idx ON accounts(administrative_state, authorization_state, health_state, id);
CREATE INDEX IF NOT EXISTS turns_conversation_idx ON turns(conversation_id, created_at, id);
CREATE INDEX IF NOT EXISTS requests_turn_idx ON requests(turn_id, received_at, id);
-- M08-T03 dashboard analytics (measured need, DSH-PERF-001): half-open received_at window
-- scans and request-attributed usage aggregation over 100k-request/30-day datasets.
CREATE INDEX IF NOT EXISTS quota_account_metric_idx ON quota_observations(account_id, metric, observed_at, id);
CREATE INDEX IF NOT EXISTS usage_attempt_idx ON usage_observations(attempt_id, category);
CREATE INDEX IF NOT EXISTS usage_attribution_idx ON usage_observations(account_id,conversation_id,model_id,observed_at,id);
CREATE INDEX IF NOT EXISTS events_request_idx ON events(request_id, sequence, event_id);
CREATE INDEX IF NOT EXISTS audit_target_idx ON audit_events(target_type, target_pseudonym, observed_at, audit_id);
CREATE INDEX IF NOT EXISTS events_time_idx ON events(observed_at, event_id);
CREATE INDEX IF NOT EXISTS query_snapshots_expiry_idx ON query_snapshots(expires_at, snapshot_id);
`;
