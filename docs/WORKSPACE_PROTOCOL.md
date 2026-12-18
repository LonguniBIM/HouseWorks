# HouseWorks Workspace Protocol (S-L-P + Codex Room)

This protocol governs all engineering work on `HouseWorks` across **Strategist (Planner)**, **Lead Orchestrator**, **Worktree Peer Implementers**, and **Independent Codex Room Reviewers**.

## 1. Agent Topology & Model Policy

All active roles and banned models are enforced mechanically by [harness/model-policy.json](../harness/model-policy.json), [harness/scripts/codex_room_sync.py](../harness/scripts/codex_room_sync.py), and `MOD-001` checks in [harness/scripts/arch_check.py](../harness/scripts/arch_check.py):

| Role | Model / Selection | Pool / Notes |
| --- | --- | --- |
| **Strategist (Architect)** | `claude-opus-5-5-high` (fallback `gemini-4-neon-medium`) | Owns specifications, Task Packets, risk tags, and escalations |
| **Lead Orchestrator** | `gemini-4-neon-medium` (fallback `claude-sonnet-5-5-high`) | Owns G0–G5 gate transitions, worktree lifecycle, and verification |
| **Peer Implementers** | `gemini-4-hydrogen-high` / `gemini-4-hydrogen-low` | Invoked ONLY in isolated git worktrees via `task_runner.py` (Option 1 HMAC grant for `gemini-4-neon-medium` escalation after `failed_candidates >= 2`) |
| **Independent Reviewer (`G4`)** | **Primary**: AGY CLI `claude-opus-5-5-high` (`anthropic_agy`) | **Fallback**: AGY CLI `gemini-4-neon-medium` (`gemini_agy`, sequential `parallel_passes: false`) ONLY on confirmed quota exhaustion |
| **Advisory Observers (`G0.5b` / `G4.5`)** | `semantic_gate.py` / `semantic_gate_g4.py` (`gemini-decision-1`) | Detached `PostToolUse` Phase 1 advisory-only observers (`advisory_with_fallback`; zero gating authority; kill switch `HOUSEWORKS_SEMANTIC_GATE_DISABLE=1`) |

> **MOD-001 Prohibition**: Legacy `peer-coder` / `flash` subagents and excluded models (`gemini-3.8-flash*`, `gemini-4-argon*`, `gemini-pro-orchestrator-argon*`, `gemini-3.7-flash*`, `gemini-2.5-pro*`) are strictly forbidden in prompts, skills, packets, and code.

## 2. Gate Pipeline (`G0` → `G5`)

Every implementation packet traverses the immutable state machine enforced by `task_runner.py`, `codex_room_review.py`, and `receipt.py`:

1. **`INTAKE_G0` → `BRIEF_GATE_G05` (`brief_gate.py`)**:
   - Validates explicit `Phase` (`0..8`), `Risk Tags` (`persistence`, `concurrency`, `security`, `auth`, `timezone_calendar`, `retention_storage`, `scoring_progression`), file targets, `CALC`/`API`/`DEVICE` seam coverage, `AC-*` targets, and a 5-column `Boundary & Failure Matrix` whenever `persistence`/`concurrency`/`timezone_retention` risks are active.
   - Blocks packets naming excluded models (`MOD-001`), missing `statecharts.md` links on high-risk tags, or missing HouseWorks boundary specs (`ED-01..ED-20`).
   - **Optional `G0.5b` (`semantic_gate.py`)**: Detached `PostToolUse` (`swarm`) advisory-only shadow observer sending only 3 redacted fields (`goal`, `owned_paths`, `interfaces`).
2. **`ACTIVE_PEER_G1` (`task_runner.py` / `swarm(workspace="share")`)**:
   - Dispatches a Peer Implementer inside a clean git worktree (`harness/runs/<task>/worktree` or `workspace="share"`).
   - **Dual Brief Contract**: Because `harness/runs/` is `.gitignore`d, every `swarm(workspace="share")` dispatch must include `harness/runs/<task-id>/packet*.md` + `readiness*.json` in the brief header (for the `G0.5b` hook) **and** inline the full Task Packet contents directly in `brief`.
   - Enforces `$5.00` per-task and `$15.00` per-phase budget circuit breakers and captures raw JSONL token ledgers.
3. **`RED_PROOF_G2` (`red_proof_verifier.py`)**:
   - For behavior changes and bugfixes, requires a `hw-red-proof-*` (or `test_red_proof_*`) test that fails cleanly on `base_sha` with domain/assertion failure and passes on `candidate_sha`. Zero skipped assertions or test skips.
4. **`DETERMINISTIC_VERIFY_G3` (`build_verifier.py --commit <sha>`)**:
   - Exports an isolated frozen git archive of `<sha>` and runs `arch_check.py`, `ruff check harness`, scope-aware `harness_pytest` (parallel `-n 8` with `pytest-xdist` + short `--basetemp` when `needs_full_harness_suite` is true, else core guard suite), plus app `typecheck`/`build`/`lint`/JSON-validated Vitest checks (and fails `BLOCKED` if `phase >= 1` lacks app verification suites).
   - On `VERIFIED` under `harness/runs/`, automatically syncs `ledger.json` to `REVIEW_FROZEN_G4` for `<sha>`.
5. **`INDEPENDENT_REVIEW_G4` (`codex_room_review.py --backend auto`)**:
   - Runs 2 isolated read-only review passes against the **immutable frozen commit tree**:
     - **Pass 1**: Correctness, state transitions (`D01–D14`, `ED-01–ED-20`), concurrency, and `TEST-001` test strength.
     - **Pass 2**: Security (`SEC-001`, `SEC-002`, `ED-06`, `ED-07`, `ED-11`, `ED-12`), `F-01–F-05` & `R01–R12` failure resilience.
   - **Consolidation Law**: No majority-vote dismissal; any blocking finding from either pass produces `CHANGES_REQUESTED`. Stale `revision_sha` fails closed (`BLOCKED`).
   - **Round Caps & Scope Freeze**: Round 2 unlocks scope-freeze deferral ONLY for *new, non-critical* findings strictly outside Round 2's fix diff (never deferring critical `SEC-001`/`SEC-002` secrets/auth defects). Round 3 escalates cleanly to `PAUSED_ROUND_CAP` for Strategist intervention.
   - **Provider Routing**: Runs `agy --mode plan --sandbox --model claude-opus-5-5-high` first; switches to `gemini-4-neon-medium` (`parallel_passes: false`, `gemini_agy` pool) ONLY upon `CONFIRMED_QUOTA_EXHAUSTED` (never on code findings, auth failures, or schema violations), preserving verified completed passes via 7-tuple provenance reuse.
   - **Optional `G4.5` (`semantic_gate_g4.py`)**: Detached `PostToolUse` (`run_command`) advisory-only triage observer using standalone `harness/semantic-gate-g4-policy.json` (`1.0.0-structured-only` <= 1,024B projection, interactive-TTY grants via `provision_paid_binding.py`, write-once `record-decision`, kill switch `HOUSEWORKS_SEMANTIC_GATE_DISABLE=1`).
6. **`RECEIPT_G5` (`receipt.py`)**:
   - Writes an immutable SHA-pinned `receipt.json` requiring matching `candidate_sha` across `verifier.json`, `consolidated-review.json`, and `red-proof.json` before cleanup of disposable `frozen/` trees (`cleanup_frozen`).

## 3. Protected Files & PreToolUse Guardrails

- `.agents/hooks.json` binds `PreToolUse` to `harness/scripts/safety_hook.py` and `PostToolUse` to `semantic_gate.py` (`G0.5b`) and `semantic_gate_g4.py` (`G4.5`).
- `safety_hook.py` also enforces the `git push` `G4/G5 VERIFIED` receipt gate for product code (`frontend/`, `worker/`, `packages/`, `supabase/`) and Option 1 single-use HMAC `[ESCALATION_GRANT:...]` checks for escalated Peer dispatch.
- Edits or destructive writes to `.env*`, the 5 `HouseWorks-MVP-*.md` files, `.agents/hooks.json`, `harness/runs/**`, or invalid `harness/model-policy.json` are denied or require explicit Owner confirmation (`ask`/`deny`).
- Browser/frontend writes containing `SUPABASE_SERVICE_ROLE_KEY`, `APP_SESSION_SECRET`, `CHILD_PIN_PEPPER`, or public evidence bucket config (`SEC-001`/`SEC-002`) are hard-denied.
