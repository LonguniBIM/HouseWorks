-- HouseWorks initial schema, concurrency/immutability constraints, and pgcrypto PIN auth
-- Authority: HouseWorks-MVP-Specification.md (D01-D14, ED-01..ED-19, SEC-001, SEC-002)

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Households & Profiles
CREATE TABLE households (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  iana_timezone TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE child_profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id UUID NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  display_name TEXT NOT NULL,
  avatar_key TEXT NOT NULL,
  participation_start_date DATE NOT NULL,
  pin_hash TEXT NOT NULL,
  pin_updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Device Enrollments, Opaque Sessions & Persistent PIN Throttles (ED-06, ED-07)
CREATE TABLE device_enrollments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id UUID NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  device_label TEXT NOT NULL,
  enrollment_version INTEGER NOT NULL DEFAULT 1,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE app_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id UUID NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  device_enrollment_id UUID NOT NULL REFERENCES device_enrollments(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('parent', 'child')),
  child_profile_id UUID REFERENCES child_profiles(id) ON DELETE CASCADE,
  parent_user_id UUID,
  session_version INTEGER NOT NULL DEFAULT 1,
  token_sha256 TEXT NOT NULL UNIQUE,
  csrf_token_sha256 TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (
    (role = 'parent' AND child_profile_id IS NULL AND parent_user_id IS NOT NULL)
    OR (role = 'child' AND child_profile_id IS NOT NULL)
  )
);

CREATE INDEX idx_app_sessions_device_active
  ON app_sessions (device_enrollment_id, role)
  WHERE revoked_at IS NULL;

CREATE TABLE pin_attempt_throttles (
  scope_key TEXT PRIMARY KEY,
  scope_kind TEXT NOT NULL CHECK (scope_kind IN ('device_profile', 'device_wide')),
  device_enrollment_id UUID NOT NULL REFERENCES device_enrollments(id) ON DELETE CASCADE,
  child_profile_id UUID REFERENCES child_profiles(id) ON DELETE CASCADE,
  failure_count INTEGER NOT NULL DEFAULT 0 CHECK (failure_count >= 0),
  window_started_at TIMESTAMPTZ NOT NULL,
  locked_until TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Durable Command Idempotency Ledger (ED-10, A12)
CREATE TABLE idempotency_keys (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_scope TEXT NOT NULL,
  command_kind TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  payload_sha256 TEXT NOT NULL,
  expected_version INTEGER,
  response_status INTEGER NOT NULL,
  response_payload JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (actor_scope, command_kind, idempotency_key)
);

-- 4. Schedules, 4-Month Period Baselines, Occurrences & Attempts (D02, D03, D09, D10, ED-04, ED-05, ED-08)
CREATE TABLE schedules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id UUID NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  child_profile_id UUID NOT NULL REFERENCES child_profiles(id) ON DELETE CASCADE,
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('PERSONAL', 'COMMON')),
  kind TEXT NOT NULL CHECK (kind IN ('DAILY', 'WEEKLY', 'ONE_OFF')),
  weekdays SMALLINT[],
  validity_start_date DATE NOT NULL,
  validity_end_date DATE NOT NULL,
  duration_minutes INTEGER NOT NULL CHECK (duration_minutes > 0),
  deadline_wall_time TIME NOT NULL,
  earliest_start_wall_time TIME,
  base_points_micro BIGINT NOT NULL CHECK (base_points_micro >= 0),
  category_multiplier_micro BIGINT NOT NULL CHECK (category_multiplier_micro > 0),
  require_before_after_images BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (validity_end_date >= validity_start_date)
);

CREATE TABLE period_baselines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id UUID NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  child_profile_id UUID NOT NULL REFERENCES child_profiles(id) ON DELETE CASCADE,
  period_id TEXT NOT NULL,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  planned_total_micro BIGINT NOT NULL CHECK (planned_total_micro >= 0),
  eligible_days_d INTEGER NOT NULL CHECK (eligible_days_d > 0),
  status TEXT NOT NULL CHECK (status IN ('NO_BUDGET', 'FROZEN_READY')),
  derivation_snapshot JSONB NOT NULL,
  frozen_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (child_profile_id, period_id),
  CHECK (
    (status = 'NO_BUDGET' AND planned_total_micro = 0)
    OR (status = 'FROZEN_READY' AND planned_total_micro > 0)
  )
);

CREATE TABLE task_occurrences (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id UUID NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  child_profile_id UUID NOT NULL REFERENCES child_profiles(id) ON DELETE CASCADE,
  schedule_id UUID NOT NULL REFERENCES schedules(id) ON DELETE RESTRICT,
  schedule_version INTEGER NOT NULL,
  period_baseline_id UUID NOT NULL REFERENCES period_baselines(id) ON DELETE RESTRICT,
  original_execution_date DATE NOT NULL,
  iana_timezone TEXT NOT NULL,
  occurrence_version INTEGER NOT NULL DEFAULT 1 CHECK (occurrence_version >= 1),
  handling_state TEXT NOT NULL CHECK (
    handling_state IN ('WAITING_EXECUTION', 'WAITING_REFLECTION', 'PARENT_PENDING', 'REDO_PENDING', 'FINAL')
  ),
  is_excused BOOLEAN NOT NULL DEFAULT FALSE,
  excuse_reason TEXT,
  redo_used BOOLEAN NOT NULL DEFAULT FALSE,
  redo_purpose TEXT CHECK (redo_purpose IN ('WORK_CORRECTION', 'EVIDENCE_ONLY')),
  snapshot_payload JSONB NOT NULL,
  parent_pending_since TIMESTAMPTZ,
  finalized_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (schedule_id, child_profile_id, original_execution_date)
);

CREATE TABLE task_attempts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  occurrence_id UUID NOT NULL REFERENCES task_occurrences(id) ON DELETE CASCADE,
  child_profile_id UUID NOT NULL REFERENCES child_profiles(id) ON DELETE CASCADE,
  attempt_kind TEXT NOT NULL CHECK (attempt_kind IN ('ORIGINAL', 'REDO')),
  status TEXT NOT NULL CHECK (status IN ('READY', 'RUNNING', 'SUBMITTED', 'CLOSED_UNSUBMITTED')),
  result_claim TEXT CHECK (result_claim IN ('FULL', 'UNFINISHED')),
  started_at TIMESTAMPTZ,
  submitted_at TIMESTAMPTZ,
  closed_at TIMESTAMPTZ,
  duration_ms BIGINT NOT NULL CHECK (duration_ms > 0),
  deadline_at TIMESTAMPTZ NOT NULL,
  day_close_at TIMESTAMPTZ NOT NULL,
  reflection_complete BOOLEAN NOT NULL DEFAULT FALSE,
  reflection_emotion SMALLINT CHECK (reflection_emotion BETWEEN 1 AND 5),
  reflection_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (occurrence_id, attempt_kind)
);

-- ED-08: Enforce at most one active RUNNING attempt per child across all occurrences.
CREATE UNIQUE INDEX idx_one_running_attempt_per_child
  ON task_attempts (child_profile_id)
  WHERE status = 'RUNNING';

-- 5. Private Evidence Intents, Committed Objects & +24h / +72h Retention (SEC-002, ED-11, ED-12, A11, A20)
CREATE TABLE evidence_intents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id UUID NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  occurrence_id UUID NOT NULL REFERENCES task_occurrences(id) ON DELETE CASCADE,
  attempt_id UUID NOT NULL REFERENCES task_attempts(id) ON DELETE CASCADE,
  stage TEXT NOT NULL CHECK (stage IN ('BEFORE', 'AFTER', 'REDO')),
  object_key TEXT NOT NULL UNIQUE,
  mime_type TEXT NOT NULL CHECK (mime_type IN ('image/jpeg', 'image/png', 'image/webp', 'image/heic')),
  expected_bytes INTEGER NOT NULL CHECK (expected_bytes > 0),
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'COMMITTED', 'ORPHAN_EXPIRED', 'PURGED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL,
  committed_at TIMESTAMPTZ,
  purged_at TIMESTAMPTZ,
  CHECK (expires_at = created_at + INTERVAL '24 hours')
);

CREATE INDEX idx_evidence_intents_open_expiry
  ON evidence_intents (expires_at)
  WHERE status = 'OPEN';

CREATE TABLE evidence_objects (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  intent_id UUID NOT NULL UNIQUE REFERENCES evidence_intents(id) ON DELETE RESTRICT,
  household_id UUID NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  child_profile_id UUID NOT NULL REFERENCES child_profiles(id) ON DELETE CASCADE,
  occurrence_id UUID NOT NULL REFERENCES task_occurrences(id) ON DELETE CASCADE,
  attempt_id UUID NOT NULL REFERENCES task_attempts(id) ON DELETE CASCADE,
  stage TEXT NOT NULL CHECK (stage IN ('BEFORE', 'AFTER', 'REDO')),
  storage_bucket TEXT NOT NULL,
  storage_path TEXT NOT NULL UNIQUE,
  mime_type TEXT NOT NULL CHECK (mime_type IN ('image/jpeg', 'image/png', 'image/webp', 'image/heic')),
  byte_size INTEGER NOT NULL CHECK (byte_size > 0),
  is_committed BOOLEAN NOT NULL DEFAULT TRUE,
  photo_due_at TIMESTAMPTZ,
  purged_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6. Immutable Final Reviews, Awards & +72h Retention Jobs (D05, D06, ED-03, ED-12, A12, A20)
CREATE TABLE final_reviews (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  occurrence_id UUID NOT NULL UNIQUE REFERENCES task_occurrences(id) ON DELETE RESTRICT,
  household_id UUID NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  decided_by_parent_id UUID NOT NULL,
  outcome TEXT NOT NULL CHECK (
    outcome IN ('APPROVED_FULL', 'ACCEPTED_INCOMPLETE', 'REJECTED', 'NOT_COMPLETED')
  ),
  participation TEXT NOT NULL CHECK (participation IN ('NEGATIVE', 'NEUTRAL', 'POSITIVE')),
  negative_explanation TEXT,
  technical_exception_applied BOOLEAN NOT NULL DEFAULT FALSE,
  technical_exception_reason TEXT,
  final_decision_at TIMESTAMPTZ NOT NULL,
  photo_due_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (photo_due_at = final_decision_at + INTERVAL '72 hours'),
  CHECK (participation <> 'NEGATIVE' OR (negative_explanation IS NOT NULL AND length(trim(negative_explanation)) > 0))
);

CREATE TABLE awards (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  occurrence_id UUID NOT NULL UNIQUE REFERENCES task_occurrences(id) ON DELETE RESTRICT,
  final_review_id UUID NOT NULL UNIQUE REFERENCES final_reviews(id) ON DELETE RESTRICT,
  household_id UUID NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  child_profile_id UUID NOT NULL REFERENCES child_profiles(id) ON DELETE CASCADE,
  period_baseline_id UUID NOT NULL REFERENCES period_baselines(id) ON DELETE RESTRICT,
  standard_points_micro BIGINT NOT NULL CHECK (standard_points_micro >= 0),
  award_micro BIGINT NOT NULL CHECK (award_micro >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE retention_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  occurrence_id UUID NOT NULL UNIQUE REFERENCES task_occurrences(id) ON DELETE RESTRICT,
  household_id UUID NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  due_at TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'RETRYING', 'COMPLETED')),
  attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  last_error TEXT,
  next_attempt_at TIMESTAMPTZ NOT NULL,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_retention_jobs_due
  ON retention_jobs (next_attempt_at, due_at)
  WHERE status IN ('PENDING', 'RETRYING');

-- Immutability triggers for final_reviews and awards (D05)
CREATE OR REPLACE FUNCTION prevent_immutable_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'HouseWorks final_reviews and awards are immutable after confirmation';
END;
$$;

CREATE TRIGGER trg_final_reviews_immutable
  BEFORE UPDATE OR DELETE ON final_reviews
  FOR EACH ROW
  EXECUTE FUNCTION prevent_immutable_mutation();

CREATE TRIGGER trg_awards_immutable
  BEFORE UPDATE OR DELETE ON awards
  FOR EACH ROW
  EXECUTE FUNCTION prevent_immutable_mutation();

-- 7. Default-Deny RLS for Client Roles (SEC-001, SEC-002, ED-06)
ALTER TABLE households ENABLE ROW LEVEL SECURITY;
ALTER TABLE child_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE device_enrollments ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE pin_attempt_throttles ENABLE ROW LEVEL SECURITY;
ALTER TABLE idempotency_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE schedules ENABLE ROW LEVEL SECURITY;
ALTER TABLE period_baselines ENABLE ROW LEVEL SECURITY;
ALTER TABLE task_occurrences ENABLE ROW LEVEL SECURITY;
ALTER TABLE task_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE evidence_intents ENABLE ROW LEVEL SECURITY;
ALTER TABLE evidence_objects ENABLE ROW LEVEL SECURITY;
ALTER TABLE final_reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE awards ENABLE ROW LEVEL SECURITY;
ALTER TABLE retention_jobs ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC, anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM PUBLIC, anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM PUBLIC, anon, authenticated;

-- 8. Atomic Trusted Server Functions (pgcrypto PIN verify + throttle, guarded intent commit/orphan)
CREATE OR REPLACE FUNCTION verify_child_pin_with_throttle(
  p_device_id UUID,
  p_child_id UUID,
  p_peppered_digest TEXT,
  p_now TIMESTAMPTZ DEFAULT NOW()
)
RETURNS TABLE (
  allowed BOOLEAN,
  matched BOOLEAN,
  locked_until TIMESTAMPTZ,
  reason TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_dp_key TEXT := 'dp:' || p_device_id::TEXT || ':' || p_child_id::TEXT;
  v_dw_key TEXT := 'dw:' || p_device_id::TEXT;
  v_dp pin_attempt_throttles%ROWTYPE;
  v_dw pin_attempt_throttles%ROWTYPE;
  v_child_household UUID;
  v_device_household UUID;
  v_device_revoked TIMESTAMPTZ;
  v_pin_hash TEXT;
  v_window INTERVAL := INTERVAL '15 minutes';
  v_lock_duration INTERVAL := INTERVAL '15 minutes';
BEGIN
  SELECT household_id, revoked_at INTO v_device_household, v_device_revoked
  FROM device_enrollments WHERE id = p_device_id;
  IF NOT FOUND OR v_device_revoked IS NOT NULL THEN
    RETURN QUERY SELECT FALSE, FALSE, NULL::TIMESTAMPTZ, 'DEVICE_UNREGISTERED_OR_REVOKED';
    RETURN;
  END IF;

  SELECT household_id, pin_hash INTO v_child_household, v_pin_hash
  FROM child_profiles WHERE id = p_child_id;
  IF NOT FOUND OR v_child_household <> v_device_household THEN
    RETURN QUERY SELECT FALSE, FALSE, NULL::TIMESTAMPTZ, 'CHILD_SCOPE_DENIED';
    RETURN;
  END IF;

  INSERT INTO pin_attempt_throttles (
    scope_key, scope_kind, device_enrollment_id, child_profile_id, failure_count, window_started_at
  ) VALUES
    (v_dp_key, 'device_profile', p_device_id, p_child_id, 0, p_now),
    (v_dw_key, 'device_wide', p_device_id, NULL, 0, p_now)
  ON CONFLICT (scope_key) DO NOTHING;

  -- Lock in sorted key order to prevent deadlocks
  SELECT * INTO v_dp FROM pin_attempt_throttles WHERE scope_key = v_dp_key FOR UPDATE;
  SELECT * INTO v_dw FROM pin_attempt_throttles WHERE scope_key = v_dw_key FOR UPDATE;

  IF (v_dp.locked_until IS NOT NULL AND p_now < v_dp.locked_until) THEN
    RETURN QUERY SELECT FALSE, FALSE, v_dp.locked_until, 'RATE_LIMITED_PROFILE';
    RETURN;
  END IF;
  IF (v_dw.locked_until IS NOT NULL AND p_now < v_dw.locked_until) THEN
    RETURN QUERY SELECT FALSE, FALSE, v_dw.locked_until, 'RATE_LIMITED_DEVICE';
    RETURN;
  END IF;

  IF crypt(p_peppered_digest, v_pin_hash) = v_pin_hash THEN
    UPDATE pin_attempt_throttles
    SET failure_count = 0, window_started_at = p_now, locked_until = NULL, updated_at = p_now
    WHERE scope_key = v_dp_key;
    RETURN QUERY SELECT TRUE, TRUE, NULL::TIMESTAMPTZ, 'OK';
    RETURN;
  END IF;

  -- Reset expired windows before incrementing failure counters
  IF v_dp.locked_until IS NOT NULL OR p_now - v_dp.window_started_at >= v_window THEN
    v_dp.failure_count := 0;
    v_dp.window_started_at := p_now;
  END IF;
  v_dp.failure_count := v_dp.failure_count + 1;
  v_dp.locked_until := CASE WHEN v_dp.failure_count >= 5 THEN p_now + v_lock_duration ELSE NULL END;

  UPDATE pin_attempt_throttles
  SET failure_count = v_dp.failure_count,
      window_started_at = v_dp.window_started_at,
      locked_until = v_dp.locked_until,
      updated_at = p_now
  WHERE scope_key = v_dp_key;

  IF v_dw.locked_until IS NOT NULL OR p_now - v_dw.window_started_at >= v_window THEN
    v_dw.failure_count := 0;
    v_dw.window_started_at := p_now;
  END IF;
  v_dw.failure_count := v_dw.failure_count + 1;
  v_dw.locked_until := CASE WHEN v_dw.failure_count >= 10 THEN p_now + v_lock_duration ELSE NULL END;

  UPDATE pin_attempt_throttles
  SET failure_count = v_dw.failure_count,
      window_started_at = v_dw.window_started_at,
      locked_until = v_dw.locked_until,
      updated_at = p_now
  WHERE scope_key = v_dw_key;

  RETURN QUERY SELECT TRUE, FALSE, COALESCE(v_dp.locked_until, v_dw.locked_until), 'INVALID_PIN';
END;
$$;

CREATE OR REPLACE FUNCTION commit_evidence_intent(
  p_intent_id UUID,
  p_attempt_id UUID,
  p_now TIMESTAMPTZ DEFAULT NOW()
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_intent evidence_intents%ROWTYPE;
BEGIN
  SELECT * INTO v_intent
  FROM evidence_intents
  WHERE id = p_intent_id
  FOR UPDATE;

  IF NOT FOUND OR v_intent.attempt_id <> p_attempt_id THEN
    RETURN FALSE;
  END IF;
  IF v_intent.status <> 'OPEN' OR p_now >= v_intent.expires_at THEN
    RETURN FALSE;
  END IF;

  UPDATE evidence_intents
  SET status = 'COMMITTED', committed_at = p_now
  WHERE id = p_intent_id;

  RETURN TRUE;
END;
$$;

CREATE OR REPLACE FUNCTION expire_orphan_intents(
  p_now TIMESTAMPTZ DEFAULT NOW(),
  p_limit INTEGER DEFAULT 100
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_count INTEGER := 0;
BEGIN
  WITH candidates AS (
    SELECT id
    FROM evidence_intents
    WHERE status = 'OPEN' AND p_now >= expires_at
    ORDER BY expires_at ASC
    LIMIT GREATEST(p_limit, 1)
    FOR UPDATE SKIP LOCKED
  )
  UPDATE evidence_intents ei
  SET status = 'ORPHAN_EXPIRED'
  FROM candidates c
  WHERE ei.id = c.id;

  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION verify_child_pin_with_throttle(UUID, UUID, TEXT, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION commit_evidence_intent(UUID, UUID, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION expire_orphan_intents(TIMESTAMPTZ, INTEGER) FROM PUBLIC, anon, authenticated;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    GRANT EXECUTE ON FUNCTION verify_child_pin_with_throttle(UUID, UUID, TEXT, TIMESTAMPTZ) TO service_role;
    GRANT EXECUTE ON FUNCTION commit_evidence_intent(UUID, UUID, TIMESTAMPTZ) TO service_role;
    GRANT EXECUTE ON FUNCTION expire_orphan_intents(TIMESTAMPTZ, INTEGER) TO service_role;
  END IF;
END $$;
