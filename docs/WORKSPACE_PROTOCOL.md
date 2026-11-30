# HouseWorks Workspace Protocol (S-L-P + Codex Room)

This protocol governs all engineering work on `HouseWorks` across **Strategist (Planner)**, **Lead Orchestrator**, **Worktree Peer Implementers**, and **Independent Codex Room Reviewers**.

## 1. Agent Topology & Model Policy

All active roles and banned models are enforced mechanically by [harness/model-policy.json](../harness/model-policy.json), [harness/scripts/codex_room_sync.py](../harness/scripts/codex_room_sync.py), and `MOD-001` checks in [harness/scripts/arch_check.py](../harness/scripts/arch_check.py):

| Role | Model / Selection | Pool / Notes |
| --- | --- | --- |
| **Strategist (Architect)** | `claude-opus-5-5-high` (fallback `gemini-4-carbon-high`) | Owns specifications, Task Packets, risk tags, and escalations |
| **Lead Orchestrator** | `gemini-4-neon-medium` (fallback `claude-sonnet-5-5-high`) | Owns G0–G5 gate transitions, worktree lifecycle, and verification |
| **Peer Implementers** | `gemini-4-hydrogen-high` / `gemini-4-hydrogen-low` | Invoked ONLY in isolated git worktrees via `task_runner.py` |
| **Independent Reviewer (`G4`)** | **Primary**: AGY CLI `claude-opus-5-5-high` (`anthropic_agy`) | **Fallback**: AGY CLI `gemini-4-carbon-high` (`gemini_agy`) ONLY on confirmed quota exhaustion |

> **MOD-001 Prohibition**: Legacy `peer-coder` / `flash` subagents and excluded models (`gemini-3.8-flash*`, `gemini-4-argon*`, `gemini-pro-orchestrator-argon*`, `gemini-3.7-flash*`, `gemini-2.5-pro*`) are strictly forbidden in prompts, skills, packets, and code.

## 2. Gate Pipeline (`G0` → `G5`)

Every implementation packet traverses the immutable state machine enforced by `task_runner.py`, `codex_room_review.py`, and `receipt.py`:

1. **`INTAKE_G0` → `BRIEF_GATE_G05` (`brief_gate.py`)**:
   - Validates explicit `Phase` (`0..8`), `Risk Tags` (`persistence`, `concurrency`, `security`, `auth`, `timezone_calendar`, `retention_storage`, `scoring_progression`), file targets, `CALC`/`API`/`DEVICE` seam coverage, and `AC-*` targets.
   - Blocks packets naming excluded models (`MOD-001`), missing `statecharts.md` links on high-risk tags, or missing HouseWorks boundary specs (`ED-01..ED-20`).
2. **`ACTIVE_PEER_G1` (`task_runner.py`)**:
   - Dispatches a Peer Implementer inside a clean git worktree (`harness/runs/<task>/worktree`).
   - Enforces `$5.00` per-task and `$15.00` per-phase budget circuit breakers and captures raw JSONL token ledgers.
3. **`RED_PROOF_G2` (`red_proof_verifier.py`)**:
   - For behavior changes and bugfixes, requires a `hw-red-proof-*` (or `test_red_proof_*`) test that fails cleanly on `base_sha` with domain/assertion failure and passes on `candidate_sha`. Zero skipped assertions or test skips.
4. **`DETERMINISTIC_VERIFY_G3` (`build_verifier.py --commit <sha>`)**:
   - Exports an isolated frozen git archive of `<sha>` and runs `arch_check.py`, `ruff check harness`, `pytest harness/tests -q`, plus app `typecheck`/`build`/`lint`/JSON-validated Vitest checks (and fails `BLOCKED` if `phase >= 1` lacks app verification suites).
5. **`INDEPENDENT_REVIEW_G4` (`codex_room_review.py --backend auto`)**:
   - Runs 2 isolated read-only review passes against the **immutable frozen commit tree**:
     - **Pass 1**: Correctness, state transitions (`D01–D14`, `ED-01–ED-20`), concurrency, and `TEST-001` test strength.
     - **Pass 2**: Security (`SEC-001`, `SEC-002`, `ED-06`, `ED-07`, `ED-11`, `ED-12`), `F-01–F-05` & `R01–R12` failure resilience.
   - **Consolidation Law**: No majority-vote dismissal; any blocking finding from either pass produces `CHANGES_REQUESTED`. Stale `revision_sha` fails closed (`BLOCKED`).
   - **Round Caps & Scope Freeze**: Round 2 unlocks scope-freeze deferral ONLY for *new, non-critical* findings strictly outside Round 2's fix diff (never deferring critical `SEC-001`/`SEC-002` secrets/auth defects). Round 3 escalates cleanly to `PAUSED_ROUND_CAP` for Strategist intervention.
   - **Provider Routing**: Runs `agy --mode plan --sandbox --model claude-opus-5-5-high` first; switches to `gemini-4-carbon-high` ONLY upon `CONFIRMED_QUOTA_EXHAUSTED` (never on code findings, auth failures, or schema violations), preserving verified completed passes via 7-tuple provenance reuse.
6. **`RECEIPT_G5` (`receipt.py`)**:
   - Writes an immutable SHA-pinned `receipt.json` requiring matching `candidate_sha` across `verifier.json`, `consolidated-review.json`, and `red-proof.json` before cleanup of disposable `frozen/` trees (`cleanup_frozen`).

## 3. Protected Files & PreToolUse Guardrails

- `.agents/hooks.json` binds `PreToolUse` to `harness/scripts/safety_hook.py`.
- Edits or destructive writes to `.env*`, the 5 `HouseWorks-MVP-*.md` files, `.agents/hooks.json`, `harness/runs/**`, or invalid `harness/model-policy.json` are denied or require explicit Owner confirmation (`ask`/`deny`).
- Browser/frontend writes containing `SUPABASE_SERVICE_ROLE_KEY`, `APP_SESSION_SECRET`, `CHILD_PIN_PEPPER`, or public evidence bucket config (`SEC-001`/`SEC-002`) are hard-denied.
