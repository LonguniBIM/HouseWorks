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

## 2. Chore Occurrence & Execution Attempt (`D03`, `D05`, `D07`, `ED-02`)

```mermaid
stateDiagram-v2
    [*] --> READY : materialized_for_household_date
    READY --> EXCUSED : parent_excuses_unstarted_D02
    READY --> RUNNING : start_after_Before_storage_or_no_photo_A01
    READY --> CLOSED_UNSUBMITTED : now_gte_day_end_cutoff_ED02
    RUNNING --> SUBMITTED_WAITING_REFLECTION : submit_after_stored_evidence_strict_lt_x
    RUNNING --> CLOSED_UNSUBMITTED_WITH_BEFORE : now_gte_day_end_cutoff_ED02_A11
    SUBMITTED_WAITING_REFLECTION --> PARENT_PENDING : reflection_complete_ED09
    PARENT_PENDING --> FINAL_APPROVED_OR_INCOMPLETE_OR_REJECTED : parent_finalizes_atomically_D05
    PARENT_PENDING --> REDO_PENDING : parent_requests_single_redo_D07
    REDO_PENDING --> RUNNING : child_starts_redo_with_original_duration
    REDO_PENDING --> PARENT_PENDING : redo_cutoff_passed_fallback_to_original_ED19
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

## 4. Four-Month Review Period & Frozen Baseline (`D09`, `D10`, `ED-03`, `ED-04`, `ED-05`)

```mermaid
stateDiagram-v2
    [*] --> DRAFT_OR_NO_BUDGET : period_cycle_Sep_Jan_May_or_first_join
    DRAFT_OR_NO_BUDGET --> NO_BUDGET_BLOCKED : S_k_equals_0_blocks_own_period_starts_ED05
    DRAFT_OR_NO_BUDGET --> FROZEN_ACTIVE_PERIOD : freeze_actual_S_k_and_D_k_before_first_execution_ED04
    FROZEN_ACTIVE_PERIOD --> FROZEN_ACTIVE_PERIOD : atomic_6dec_awards_attributed_to_original_period_ED03
    FROZEN_ACTIVE_PERIOD --> HISTORICAL_PERIOD : period_end_reached_baselines_remain_immutable
```

## 5. Child Daily COMMON Streak Progression (`D12`, `ED-13`, `ED-14`)

```mermaid
stateDiagram-v2
    [*] --> OPEN_TODAY : current_household_local_date_ED13
    OPEN_TODAY --> PROVISIONAL : plausible_accepted_COMMON_submission_awaiting_review
    OPEN_TODAY --> NONQUALIFYING_CLOSED : day_end_passed_without_qualifying_or_pending_COMMON
    PROVISIONAL --> QUALIFIED : parent_approves_at_least_one_full_COMMON_D12
    PROVISIONAL --> NONQUALIFYING_CLOSED : parent_rejects_or_accepts_incomplete_only
    QUALIFIED --> NONQUALIFYING_CLOSED : next_day_has_no_qualifying_COMMON_no_freezes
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
