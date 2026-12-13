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
SET search_path = public, pg_temp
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

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    GRANT EXECUTE ON FUNCTION commit_evidence_intent(UUID, UUID, TIMESTAMPTZ) TO service_role;
  END IF;
END $$;

-- 2. Household parent membership table for authorized login verification (SEC-P2-B05)
CREATE TABLE IF NOT EXISTS household_parents (
  household_id UUID NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  parent_user_id UUID NOT NULL,
  parent_email TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (household_id, parent_user_id)
);

-- 3. Persistent cross-isolate S1 non-prod state tables (P1-F07, SEC-P2-B07, F-04)
CREATE TABLE IF NOT EXISTS s1_devices (
  device_enrollment_id TEXT PRIMARY KEY,
  household_id TEXT NOT NULL,
  session_version INTEGER NOT NULL DEFAULT 1,
  revoked_at_ms BIGINT
);

CREATE TABLE IF NOT EXISTS s1_sessions (
  token_hash_hex TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  csrf_token TEXT NOT NULL,
  household_id TEXT NOT NULL,
  device_enrollment_id TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('parent', 'child')),
  child_profile_id TEXT,
  parent_user_id TEXT,
  session_version INTEGER NOT NULL,
  expires_at_ms BIGINT NOT NULL,
  revoked_at_ms BIGINT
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

-- Default-deny RLS and privilege revocation for all new tables
ALTER TABLE household_parents ENABLE ROW LEVEL SECURITY;
ALTER TABLE s1_devices ENABLE ROW LEVEL SECURITY;
ALTER TABLE s1_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE s1_pin_throttles ENABLE ROW LEVEL SECURITY;
ALTER TABLE s1_occurrences ENABLE ROW LEVEL SECURITY;
ALTER TABLE s1_evidence_objects ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON household_parents, s1_devices, s1_sessions, s1_pin_throttles, s1_occurrences, s1_evidence_objects FROM PUBLIC, anon, authenticated;
