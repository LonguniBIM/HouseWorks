-- Close SEC-P2-01 (hw-p1a-04 review): prevent SQL commit_evidence_intent from attaching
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
