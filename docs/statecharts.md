# HouseWorks Formal Statecharts

All `concurrency`, `persistence`, `auth`, `timezone_calendar`, `retention_storage`, and `scoring_progression` Task Packets must cite and preserve these statecharts.

## 1. Harness Task Lifecycle (`G0` → `G5`)

```mermaid
stateDiagram-v2
    [*] --> INTAKE_G0
    INTAKE_G0 --> BRIEF_GATE_G05 : packet_submitted
    BRIEF_GATE_G05 --> ESCALATED_STRATEGIST : NEEDS_REPLAN / BLOCKED_BRIEF
    BRIEF_GATE_G05 --> ACTIVE_PEER_G1 : brief_VALID
    ACTIVE_PEER_G1 --> PAUSED_BUDGET : cost_limit_exceeded
    ACTIVE_PEER_G1 --> ESCALATED_STRATEGIST : PEER_ESCALATION_SIGNAL
    ACTIVE_PEER_G1 --> RED_PROOF_G2 : peer_commit_candidate
    RED_PROOF_G2 --> ACTIVE_PEER_G1 : red_proof_missing_or_failed
    RED_PROOF_G2 --> DETERMINISTIC_VERIFY_G3 : red_proof_VERIFIED
    DETERMINISTIC_VERIFY_G3 --> ACTIVE_PEER_G1 : build_or_arch_FAILED
    DETERMINISTIC_VERIFY_G3 --> INDEPENDENT_REVIEW_G4 : verifier_VERIFIED
    INDEPENDENT_REVIEW_G4 --> PAUSED_ROUND_CAP : blocking_after_round_2
    INDEPENDENT_REVIEW_G4 --> PAUSED_INFRA_QUOTA : all_review_pools_exhausted
    INDEPENDENT_REVIEW_G4 --> ACTIVE_PEER_G1 : CHANGES_REQUESTED
    INDEPENDENT_REVIEW_G4 --> RECEIPT_G5 : PASSED
    RECEIPT_G5 --> DONE : immutable_receipt_VERIFIED
```

## 2. Chore Occurrence & Execution Attempt (`D01`, `D04`, `ED-02`)

```mermaid
stateDiagram-v2
    [*] --> OPEN : materialized_for_household_date
    OPEN --> IN_PROGRESS : start_with_committed_Before_photo_D01
    OPEN --> EXPIRED_MISSED : now_gte_day_end_cutoff_ED02
    IN_PROGRESS --> SUBMITTED_PENDING_REVIEW : submit_with_committed_After_photo
    IN_PROGRESS --> EXPIRED_MISSED : now_gte_day_end_cutoff_ED02
    SUBMITTED_PENDING_REVIEW --> APPROVED : parent_approves
    SUBMITTED_PENDING_REVIEW --> REJECTED_REDO : parent_rejects_first_attempt_D04
    REJECTED_REDO --> IN_PROGRESS : child_starts_single_redo_with_new_Before
    REJECTED_REDO --> EXPIRED_MISSED : now_gte_day_end_cutoff_ED02
    SUBMITTED_PENDING_REVIEW --> FINAL_REJECTED : parent_rejects_redo_D04
```

## 3. Private Photo Evidence Retention (`SEC-002`, `ED-11`, `ED-12`)

```mermaid
stateDiagram-v2
    [*] --> UPLOAD_INTENT_OPEN : issue_signed_put_url_ED11
    UPLOAD_INTENT_OPEN --> COMMITTED_ACTIVE : verify_object_and_attach_to_attempt
    UPLOAD_INTENT_OPEN --> ORPHAN_EXPIRED_24H : ttl_24h_elapsed_uncommitted_ED11
    ORPHAN_EXPIRED_24H --> PURGED : worker_cleanup_deletes_object_and_row
    COMMITTED_ACTIVE --> FINALIZED_RETENTION_72H : occurrence_reaches_final_state_ED12
    FINALIZED_RETENTION_72H --> PURGED : now_gt_finalized_at_plus_72h_ED12
```

## 4. Weekly Payout Period & Snapshot (`ED-03`, `ED-04`, `ED-05`)

```mermaid
stateDiagram-v2
    [*] --> DRAFT_CONFIG : parent_sets_weekly_cap_S_and_denominator_D
    DRAFT_CONFIG --> ACTIVE_WEEK : week_start_freezes_S_D_and_NO_BUDGET_flag_ED04_ED05
    ACTIVE_WEEK --> ACTIVE_WEEK : approval_writes_immutable_6dec_award_ED03
    ACTIVE_WEEK --> CLOSED_SNAPSHOT : week_end_seals_payout_ledger
```

## 5. Child Daily Streak Progression (`D09`, `ED-13`, `ED-14`)

```mermaid
stateDiagram-v2
    [*] --> PROVISIONAL_TODAY : scheduled_tasks_pending_or_active_ED13
    PROVISIONAL_TODAY --> CONFIRMED_STREAK_DAY : all_required_approved_with_min_1_ED14
    PROVISIONAL_TODAY --> REST_DAY_EXEMPT : zero_scheduled_tasks_preserves_prior_streak_ED14
    PROVISIONAL_TODAY --> BROKEN_STREAK : cutoff_passed_with_unapproved_required_task_ED02
```

## 6. Child PIN Authentication & Rate Limit (`ARCH-003`, `ED-07`)

```mermaid
stateDiagram-v2
    [*] --> UNAUTHENTICATED
    UNAUTHENTICATED --> VERIFYING_PIN : submit_child_id_and_pin_to_worker
    VERIFYING_PIN --> CHILD_SESSION_ACTIVE : slow_hash_with_CHILD_PIN_PEPPER_matches
    VERIFYING_PIN --> UNAUTHENTICATED : mismatch_below_rate_limit
    VERIFYING_PIN --> RATE_LIMITED_COOLDOWN : failure_threshold_reached_ED07
    RATE_LIMITED_COOLDOWN --> UNAUTHENTICATED : cooldown_window_expires
    CHILD_SESSION_ACTIVE --> UNAUTHENTICATED : child_logout_or_session_ttl
```
