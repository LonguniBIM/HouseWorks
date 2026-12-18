---
name: codex-room-review
description: Runs the isolated 2-pass independent G4 code review on HouseWorks commits using AGY Claude Opus 5.5 High primary and Gemini 4 Neon Medium quota fallback.
---

# HouseWorks Codex Room Review Skill (`G4`)

Use this skill to execute independent read-only verification on an immutable candidate commit SHA.

## 1. Reviewer Backend & Fallback Policy

- **Primary Reviewer**: `agy --mode plan --sandbox --model claude-opus-5-5-high` (`anthropic_agy` quota pool) configured in `roles.independent_reviewer_primary` of `harness/model-policy.json`.
- **Quota-Only Fallback**: `agy --mode plan --sandbox --model gemini-4-neon-medium` (`gemini_agy` quota pool, sequential `parallel_passes: false`) configured in `roles.independent_reviewer_fallbacks.qualified_routes`.
- **Strict Fallback Rule**: `--backend auto` switches to `gemini-4-neon-medium` **ONLY** when `claude-opus-5-5-high` returns `CONFIRMED_QUOTA_EXHAUSTED`. Code findings (`CHANGES_REQUESTED`), auth failures (`AUTH_ERROR`), and schema errors **never** trigger fallback.
- **Excluded Models (`MOD-001`)**: `gemini-3.8-flash*`, `gemini-4-argon*`, `gemini-pro-orchestrator-argon*`, `gemini-3.7-flash*`, and `gemini-2.5-pro*` are strictly forbidden.

## 2. Two-Pass Isolation & Consolidation Laws

1. `pass1` (`pass1-correctness.md`): verifies functional correctness, `D01–D14` / `ED-01–ED-20` invariants, concurrency atomicity, and `TEST-001` test strength.
2. `pass2` (`pass2-security.md`): verifies `SEC-001` (zero secrets in browser), `SEC-002` (private bucket + short-lived signed URLs + retention purge), `ED-06` same-origin gateway, `ED-07` PIN rate limits, and `F-01–F-05` / `R01–R12` resilience.
3. Both passes inspect a read-only `git archive` snapshot + exact diff of `<candidate_sha>`. Any blocking finding from either pass fails consolidation (`CHANGES_REQUESTED`) — zero majority-vote dismissal.
4. Critical `SEC-001`/`SEC-002` findings can never be deferred during Round 2 scope freeze.

## 3. Command Usage

```powershell
# Dry-run configuration check on a commit
python harness/scripts/codex_room_review.py --commit HEAD --task-id <id> --dry-run

# Full G4 review execution (primary Opus 5.5 High -> fallback Neon Medium on quota exhaustion)
python harness/scripts/codex_room_review.py --backend auto --commit <sha> --base <base-sha> --task-id <id> --task-packet <packet.md> --out-dir harness/runs/<id>/review
```

## 4. Mandatory Advisory-Only G4.5 Finding Triage Observer

- **Zero Authority Over G4/G5**: `harness/scripts/semantic_gate_g4.py` is strictly advisory-only and never alters 2-pass `codex_room_review.py` verdicts, `receipt.py` exact-SHA acceptance, or Coordinator-owned `dispositions.json`.
- **Causal Decision Barrier & Auto-Triggered `observe`**: `build_verifier.py` (`G3`) automatically initializes/advances `harness/runs/<root_task_id>/ledger.json` into `REVIEW_FROZEN_G4` on every `VERIFIED` run under `harness/runs/`. On every finalized G4 `CHANGES_REQUESTED` (unless `HOUSEWORKS_SEMANTIC_GATE_DISABLE=1`), Coordinator **must** commit write-once `g4_triage_decision.json` via:
  `python harness/scripts/semantic_gate_g4.py record-decision --review-json <CONSOLIDATED_REVIEW_JSON> --ledger-json <LEDGER_JSON> --tracker-json <G4_TRACKER_JSON> --readiness-json <READINESS_JSON> --decisions-json <DECISIONS_JSON>`
  (automatically bootstrapping missing retry ledgers atomically unless `--no-auto-bootstrap-ledger` is passed). Immediately after `record-decision` exits `0`, `.agents/hooks.json` (`houseworks-semantic-gate-g4-observer` `PostToolUse` on `run_command`) automatically spawns detached `semantic_gate_g4.py observe`.
