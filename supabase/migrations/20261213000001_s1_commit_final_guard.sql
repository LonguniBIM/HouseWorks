-- 1. Close SEC-P2-01 (hw-p1a-04 review): prevent SQL commit_evidence_intent from attaching
-- evidence objects after the parent task_occurrence has reached FINAL state (ED-12, A20).

CREATE OR REPLACE FUNCTION commit_evidence_intent(
  p_intent_id UUID,
  p_attempt_id UUID,
  p_now TIMESTAMPTZ DEFAULT NOW()
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_intent evidence_intents%ROWTYPE;
  v_handling_state TEXT;
BEGIN
  SELECT * INTO v_intent
  FROM evidence_intents
  WHERE id = p_intent_id
  FOR UPDATE;

  IF NOT FOUND OR v_intent.attempt_id <> p_attempt_id THEN
    RETURN FALSE;
  END IF;

  SELECT handling_state INTO v_handling_state
  FROM task_occurrences
  WHERE id = v_intent.occurrence_id
  FOR UPDATE;

  IF NOT FOUND OR v_handling_state = 'FINAL' THEN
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

REVOKE ALL ON FUNCTION commit_evidence_intent(UUID, UUID, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;

-- 2. Household parent membership & salted slow-hashed child PINs for S1 (SEC-P2-B05, SEC-P2-R2-02)
CREATE TABLE IF NOT EXISTS household_parents (
  household_id UUID NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  parent_user_id UUID NOT NULL,
  parent_email TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (household_id, parent_user_id)
);

CREATE TABLE IF NOT EXISTS s1_child_pins (
  child_profile_id TEXT PRIMARY KEY,
  household_id TEXT NOT NULL,
  pin_hash TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Persistent cross-isolate S1 non-prod state tables (P1-F07, SEC-P2-B07, SEC-P2-R2-04)
CREATE TABLE IF NOT EXISTS s1_devices (
  device_enrollment_id TEXT PRIMARY KEY,
  household_id TEXT NOT NULL,
  session_version INTEGER NOT NULL DEFAULT 1,
  revoked_at_ms BIGINT
);

CREATE TABLE IF NOT EXISTS s1_sessions (
  token_hash_hex TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  csrf_token_sha256 TEXT NOT NULL,
  household_id TEXT NOT NULL,
  device_enrollment_id TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('parent', 'child')),
  child_profile_id TEXT,
  parent_user_id TEXT,
  session_version INTEGER NOT NULL,
  expires_at_ms BIGINT NOT NULL,
  revoked_at_ms BIGINT,
  CHECK (
    (role = 'parent' AND child_profile_id IS NULL AND parent_user_id IS NOT NULL)
    OR (role = 'child' AND child_profile_id IS NOT NULL AND parent_user_id IS NULL)
  )
);

CREATE INDEX IF NOT EXISTS idx_s1_sessions_device_role
  ON s1_sessions (device_enrollment_id, role)
  WHERE revoked_at_ms IS NULL;

CREATE TABLE IF NOT EXISTS s1_pin_throttles (
  scope_key TEXT PRIMARY KEY,
  scope_kind TEXT NOT NULL CHECK (scope_kind IN ('device_profile', 'device_wide')),
  failure_count INTEGER NOT NULL DEFAULT 0 CHECK (failure_count >= 0),
  window_started_at_ms BIGINT NOT NULL,
  locked_until_ms BIGINT
);

CREATE TABLE IF NOT EXISTS s1_occurrences (
  occurrence_id TEXT PRIMARY KEY,
  household_id TEXT NOT NULL,
  child_profile_id TEXT NOT NULL,
  require_images BOOLEAN NOT NULL DEFAULT TRUE,
  handling_state TEXT NOT NULL CHECK (
    handling_state IN ('WAITING_EXECUTION', 'WAITING_REFLECTION', 'PARENT_PENDING', 'FINAL')
  ),
  occurrence_version INTEGER NOT NULL DEFAULT 1,
  server_started_at_ms BIGINT,
  duration_sec INTEGER,
  deadline_at_ms BIGINT,
  submitted_at_ms BIGINT,
  final_review JSONB,
  photo_due_at_ms BIGINT,
  retention_completed BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE IF NOT EXISTS s1_evidence_objects (
  object_id TEXT PRIMARY KEY,
  intent_id TEXT NOT NULL UNIQUE,
  occurrence_id TEXT NOT NULL,
  household_id TEXT NOT NULL,
  child_profile_id TEXT NOT NULL,
  attempt_id TEXT NOT NULL,
  stage TEXT NOT NULL CHECK (stage IN ('BEFORE', 'AFTER', 'REDO')),
  storage_path TEXT NOT NULL UNIQUE,
  mime_type TEXT NOT NULL CHECK (mime_type IN ('image/jpeg', 'image/png', 'image/webp', 'image/heic')),
  byte_size INTEGER NOT NULL CHECK (byte_size > 0),
  status TEXT NOT NULL CHECK (status IN ('OPEN', 'COMMITTED', 'ORPHAN_EXPIRED')),
  expires_at_ms BIGINT NOT NULL,
  photo_due_at_ms BIGINT,
  purged_at_ms BIGINT
);

-- Default-deny RLS and privilege revocation for all S1 tables
ALTER TABLE household_parents ENABLE ROW LEVEL SECURITY;
ALTER TABLE s1_child_pins ENABLE ROW LEVEL SECURITY;
ALTER TABLE s1_devices ENABLE ROW LEVEL SECURITY;
ALTER TABLE s1_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE s1_pin_throttles ENABLE ROW LEVEL SECURITY;
ALTER TABLE s1_occurrences ENABLE ROW LEVEL SECURITY;
ALTER TABLE s1_evidence_objects ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON household_parents, s1_child_pins, s1_devices, s1_sessions, s1_pin_throttles, s1_occurrences, s1_evidence_objects FROM PUBLIC, anon, authenticated;

-- 4. Atomic SECURITY DEFINER S1 RPCs (pgcrypto PIN verify + throttle, atomic commit, atomic CAS occurrence)
CREATE OR REPLACE FUNCTION s1_verify_child_pin_with_throttle(
  p_device_id TEXT,
  p_child_id TEXT,
  p_peppered_digest TEXT,
  p_now_ms BIGINT
)
RETURNS TABLE (
  allowed BOOLEAN,
  matched BOOLEAN,
  locked_until_ms BIGINT,
  reason TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_dp_key TEXT := 'dp:' || p_device_id || ':' || p_child_id;
  v_dw_key TEXT := 'dw:' || p_device_id;
  v_window_ms CONSTANT BIGINT := 900000;
  v_dp s1_pin_throttles%ROWTYPE;
  v_dw s1_pin_throttles%ROWTYPE;
  v_pin_hash TEXT;
  v_is_match BOOLEAN := FALSE;
  v_next_dp_count INTEGER;
  v_next_dp_start BIGINT;
  v_next_dp_lock BIGINT;
  v_next_dw_count INTEGER;
  v_next_dw_start BIGINT;
  v_next_dw_lock BIGINT;
BEGIN
  INSERT INTO s1_pin_throttles (scope_key, scope_kind, failure_count, window_started_at_ms, locked_until_ms)
  VALUES (v_dp_key, 'device_profile', 0, p_now_ms, NULL)
  ON CONFLICT (scope_key) DO NOTHING;

  INSERT INTO s1_pin_throttles (scope_key, scope_kind, failure_count, window_started_at_ms, locked_until_ms)
  VALUES (v_dw_key, 'device_wide', 0, p_now_ms, NULL)
  ON CONFLICT (scope_key) DO NOTHING;

  SELECT * INTO v_dp FROM s1_pin_throttles WHERE scope_key = v_dp_key FOR UPDATE;
  SELECT * INTO v_dw FROM s1_pin_throttles WHERE scope_key = v_dw_key FOR UPDATE;

  IF v_dp.locked_until_ms IS NOT NULL AND p_now_ms < v_dp.locked_until_ms THEN
    RETURN QUERY SELECT FALSE, FALSE, v_dp.locked_until_ms, 'RATE_LIMITED_PROFILE'::TEXT;
    RETURN;
  END IF;

  IF v_dw.locked_until_ms IS NOT NULL AND p_now_ms < v_dw.locked_until_ms THEN
    RETURN QUERY SELECT FALSE, FALSE, v_dw.locked_until_ms, 'RATE_LIMITED_DEVICE'::TEXT;
    RETURN;
  END IF;

  SELECT pin_hash INTO v_pin_hash FROM s1_child_pins WHERE child_profile_id = p_child_id;
  IF v_pin_hash IS NOT NULL THEN
    v_is_match := (crypt(p_peppered_digest, v_pin_hash) = v_pin_hash);
  END IF;

  IF v_is_match THEN
    UPDATE s1_pin_throttles
    SET failure_count = 0, window_started_at_ms = p_now_ms, locked_until_ms = NULL
    WHERE scope_key = v_dp_key;
    RETURN QUERY SELECT TRUE, TRUE, NULL::BIGINT, 'OK'::TEXT;
    RETURN;
  END IF;

  IF v_dp.locked_until_ms IS NOT NULL OR p_now_ms - v_dp.window_started_at_ms >= v_window_ms THEN
    v_next_dp_start := p_now_ms;
    v_next_dp_count := 1;
  ELSE
    v_next_dp_start := v_dp.window_started_at_ms;
    v_next_dp_count := v_dp.failure_count + 1;
  END IF;
  v_next_dp_lock := CASE WHEN v_next_dp_count >= 5 THEN p_now_ms + v_window_ms ELSE NULL END;

  UPDATE s1_pin_throttles
  SET failure_count = v_next_dp_count, window_started_at_ms = v_next_dp_start, locked_until_ms = v_next_dp_lock
  WHERE scope_key = v_dp_key;

  IF v_dw.locked_until_ms IS NOT NULL OR p_now_ms - v_dw.window_started_at_ms >= v_window_ms THEN
    v_next_dw_start := p_now_ms;
    v_next_dw_count := 1;
  ELSE
    v_next_dw_start := v_dw.window_started_at_ms;
    v_next_dw_count := v_dw.failure_count + 1;
  END IF;
  v_next_dw_lock := CASE WHEN v_next_dw_count >= 10 THEN p_now_ms + v_window_ms ELSE NULL END;

  UPDATE s1_pin_throttles
  SET failure_count = v_next_dw_count, window_started_at_ms = v_next_dw_start, locked_until_ms = v_next_dw_lock
  WHERE scope_key = v_dw_key;

  IF v_next_dp_lock IS NOT NULL THEN
    RETURN QUERY SELECT FALSE, FALSE, v_next_dp_lock, 'RATE_LIMITED_PROFILE'::TEXT;
    RETURN;
  END IF;

  IF v_next_dw_lock IS NOT NULL THEN
    RETURN QUERY SELECT FALSE, FALSE, v_next_dw_lock, 'RATE_LIMITED_DEVICE'::TEXT;
    RETURN;
  END IF;

  RETURN QUERY SELECT TRUE, FALSE, NULL::BIGINT, 'INVALID_PIN'::TEXT;
END;
$$;

CREATE OR REPLACE FUNCTION s1_commit_evidence_object(
  p_object_id TEXT,
  p_occurrence_id TEXT,
  p_now_ms BIGINT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_occ_state TEXT;
  v_obj s1_evidence_objects%ROWTYPE;
BEGIN
  SELECT handling_state INTO v_occ_state
  FROM s1_occurrences
  WHERE occurrence_id = p_occurrence_id
  FOR UPDATE;

  IF NOT FOUND OR v_occ_state = 'FINAL' THEN
    RETURN FALSE;
  END IF;

  SELECT * INTO v_obj
  FROM s1_evidence_objects
  WHERE object_id = p_object_id
  FOR UPDATE;

  IF NOT FOUND OR v_obj.occurrence_id <> p_occurrence_id THEN
    RETURN FALSE;
  END IF;

  IF v_obj.status <> 'OPEN' OR p_now_ms >= v_obj.expires_at_ms THEN
    RETURN FALSE;
  END IF;

  UPDATE s1_evidence_objects
  SET status = 'COMMITTED'
  WHERE object_id = p_object_id;

  RETURN TRUE;
END;
$$;

CREATE OR REPLACE FUNCTION s1_transition_occurrence(
  p_occurrence_id TEXT,
  p_expected_version INTEGER,
  p_next_state TEXT,
  p_server_started_at_ms BIGINT,
  p_duration_sec INTEGER,
  p_deadline_at_ms BIGINT,
  p_submitted_at_ms BIGINT,
  p_final_review JSONB,
  p_photo_due_at_ms BIGINT
)
RETURNS TABLE (
  applied BOOLEAN,
  conflict_code TEXT,
  current_version INTEGER,
  handling_state TEXT,
  final_review JSONB,
  photo_due_at_ms BIGINT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_occ s1_occurrences%ROWTYPE;
BEGIN
  SELECT * INTO v_occ
  FROM s1_occurrences
  WHERE occurrence_id = p_occurrence_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN QUERY SELECT FALSE, 'OCCURRENCE_NOT_FOUND'::TEXT, 0, NULL::TEXT, NULL::JSONB, NULL::BIGINT;
    RETURN;
  END IF;

  IF v_occ.handling_state = 'FINAL' THEN
    RETURN QUERY SELECT FALSE, 'ALREADY_FINALIZED'::TEXT, v_occ.occurrence_version, v_occ.handling_state, v_occ.final_review, v_occ.photo_due_at_ms;
    RETURN;
  END IF;

  IF p_expected_version IS NOT NULL AND v_occ.occurrence_version <> p_expected_version THEN
    RETURN QUERY SELECT FALSE, 'VERSION_CONFLICT'::TEXT, v_occ.occurrence_version, v_occ.handling_state, v_occ.final_review, v_occ.photo_due_at_ms;
    RETURN;
  END IF;

  UPDATE s1_occurrences
  SET
    handling_state = p_next_state,
    occurrence_version = v_occ.occurrence_version + 1,
    server_started_at_ms = COALESCE(p_server_started_at_ms, v_occ.server_started_at_ms),
    duration_sec = COALESCE(p_duration_sec, v_occ.duration_sec),
    deadline_at_ms = COALESCE(p_deadline_at_ms, v_occ.deadline_at_ms),
    submitted_at_ms = COALESCE(p_submitted_at_ms, v_occ.submitted_at_ms),
    final_review = COALESCE(p_final_review, v_occ.final_review),
    photo_due_at_ms = COALESCE(p_photo_due_at_ms, v_occ.photo_due_at_ms)
  WHERE occurrence_id = p_occurrence_id
  RETURNING * INTO v_occ;

  IF p_next_state = 'FINAL' AND p_photo_due_at_ms IS NOT NULL THEN
    UPDATE s1_evidence_objects
    SET photo_due_at_ms = p_photo_due_at_ms
    WHERE occurrence_id = p_occurrence_id AND status = 'COMMITTED';
  END IF;

  RETURN QUERY SELECT TRUE, 'OK'::TEXT, v_occ.occurrence_version, v_occ.handling_state, v_occ.final_review, v_occ.photo_due_at_ms;
END;
$$;

CREATE OR REPLACE FUNCTION s1_bump_device_session_version(
  p_device_id TEXT,
  p_expected_version INTEGER,
  p_now_ms BIGINT
)
RETURNS TABLE (
  applied BOOLEAN,
  next_version INTEGER,
  reason TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_device s1_devices%ROWTYPE;
BEGIN
  SELECT * INTO v_device
  FROM s1_devices
  WHERE device_enrollment_id = p_device_id
  FOR UPDATE;

  IF NOT FOUND OR v_device.revoked_at_ms IS NOT NULL THEN
    RETURN QUERY SELECT FALSE, NULL::INTEGER, 'DEVICE_REVOKED'::TEXT;
    RETURN;
  END IF;

  IF v_device.session_version <> p_expected_version THEN
    RETURN QUERY SELECT FALSE, v_device.session_version, 'SESSION_VERSION_CONFLICT'::TEXT;
    RETURN;
  END IF;

  UPDATE s1_devices
  SET session_version = v_device.session_version + 1
  WHERE device_enrollment_id = p_device_id
  RETURNING * INTO v_device;

  UPDATE s1_sessions
  SET revoked_at_ms = p_now_ms
  WHERE device_enrollment_id = p_device_id
    AND role = 'parent'
    AND revoked_at_ms IS NULL;

  RETURN QUERY SELECT TRUE, v_device.session_version, 'OK'::TEXT;
END;
$$;

REVOKE ALL ON FUNCTION s1_verify_child_pin_with_throttle(TEXT, TEXT, TEXT, BIGINT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION s1_commit_evidence_object(TEXT, TEXT, BIGINT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION s1_transition_occurrence(TEXT, INTEGER, TEXT, BIGINT, INTEGER, BIGINT, BIGINT, JSONB, BIGINT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION s1_bump_device_session_version(TEXT, INTEGER, BIGINT) FROM PUBLIC, anon, authenticated;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    GRANT EXECUTE ON FUNCTION commit_evidence_intent(UUID, UUID, TIMESTAMPTZ) TO service_role;
    GRANT EXECUTE ON FUNCTION s1_verify_child_pin_with_throttle(TEXT, TEXT, TEXT, BIGINT) TO service_role;
    GRANT EXECUTE ON FUNCTION s1_commit_evidence_object(TEXT, TEXT, BIGINT) TO service_role;
    GRANT EXECUTE ON FUNCTION s1_transition_occurrence(TEXT, INTEGER, TEXT, BIGINT, INTEGER, BIGINT, BIGINT, JSONB, BIGINT) TO service_role;
    GRANT EXECUTE ON FUNCTION s1_bump_device_session_version(TEXT, INTEGER, BIGINT) TO service_role;
  END IF;
END $$;
