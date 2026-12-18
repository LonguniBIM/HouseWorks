# HouseWorks — Agent Operating Guide

## 1. Authority Order & Immutability

1. [HouseWorks-MVP-Specification.md](HouseWorks-MVP-Specification.md) — product specification (`D01–D14`, `ED-01–ED-20`, `F-01–F-05`, `R01–R12`)
2. [HouseWorks-MVP-To-Spec-Handoff-2026-11-30.md](HouseWorks-MVP-To-Spec-Handoff-2026-11-30.md) — design & architecture decisions (`D01–D14`, `A01–A20`)
3. [HouseWorks-MVP-Implementation-Plan.md](HouseWorks-MVP-Implementation-Plan.md) — phased slices (`S0–S8`), gates (`G0–G8`), CALC/API/DEVICE seams
4. [HouseWorks-MVP-Acceptance-Scenarios.md](HouseWorks-MVP-Acceptance-Scenarios.md) — acceptance criteria (`AC-001–AC-122`, currently `PLANNED / NOT RUN`)
5. [HouseWorks-MVP-Implementation-Agent-Prompt.md](HouseWorks-MVP-Implementation-Agent-Prompt.md) — implementation guardrails

- The five `HouseWorks-MVP-*.md` files above are **protected Owner artifacts** (locked by `.agents/hooks.json`). Do not edit them unless explicitly unlocked by the Owner.
- **Language rule**: Communicate with the Owner in **Vietnamese**; write all repository files, code, comments, documentation, tests, Task Packets, and commit messages in **English**.

## 2. Non-Negotiable Architecture & Domain Invariants

- **SEC-001 / ED-06 (Same-Origin Gateway & Zero Secret Exposure)**: The browser PWA communicates only with same-origin Worker API routes. Never import `SUPABASE_SERVICE_ROLE_KEY`, `APP_SESSION_SECRET`, or `CHILD_PIN_PEPPER` into browser bundles, client storage, logs, or unredacted API responses. Never instantiate direct browser DB/service-role Supabase clients (`ARCH-002`).
- **SEC-002 / ED-11 / ED-12 (Private Evidence Bucket & Retention)**: Household evidence photos reside exclusively in private storage accessed via short-lived Worker-signed URLs (`public: true` is forbidden). Uncommitted upload intents expire after 24h (`ED-11`); committed photos expire strictly at `finalized_at + 72h` (`ED-12`).
- **ARCH-001 (Pure Domain Core)**: `packages/domain/` must stay pure TypeScript/Python domain logic with zero React, DOM, Vite, Cloudflare Worker, or Supabase SDK imports.
- **ARCH-003 / ED-07 (Trusted Child PIN Verification)**: Child PIN verification runs exclusively in trusted server code using salted slow hashing (`CHILD_PIN_PEPPER`) and server-enforced rate limits.
- **ED-01..ED-05 / ED-13..ED-14 (Household Timezone & Exact Math)**: Daily boundaries use the household's IANA timezone (`ED-01`) with strict `<` completion checks (`ED-02`). Point awards `B × E` and restricted `min(0.5 × B × E, 0.5 × B)` preserve exact 6 decimal places (`ED-03`), normalized against frozen 4-month period baselines `S_k`/`D_k` (`Sep–Dec`, `Jan–Apr`, `May–Aug`) or explicit `NO_BUDGET` (`ED-04`, `ED-05`). Pending review days remain `PROVISIONAL` without distorting confirmed streaks (`ED-13`).
- **D01–D14**: Enforce pre-start stored Before photo validation (`D03`, `A01`), single redo per rejected/incomplete occurrence (`D07`), immutable parental finalization (`D05`, `A01–A20`), and exact 4 badges / strict `COMMON` streaks (`D11`, `D12`).
- **TEST-001 / SLOP-001**: Real boundary and failure tests only (Vitest/Pytest). Zero mocking the SUT, zero `assert x == x`, zero `it.skip`/`pytest.mark.skip`, zero swallowed exceptions, zero `debugger`/`TODO` placeholders.

## 3. Model Routing & S-L-P + Codex Room Topology

Machine authority lives in [harness/model-policy.json](harness/model-policy.json):
- **Strategist (Planner)**: `claude-opus-5-5-high` (fallback `gemini-4-neon-medium`)
- **Lead Orchestrator (S-L-P Control Plane)**: `gemini-4-neon-medium` (fallback `claude-sonnet-5-5-high`)
- **Peer Implementers (Worktree-Isolated `G1`)**: `gemini-4-hydrogen-high` / `gemini-4-hydrogen-low` via `harness/scripts/task_runner.py` (bounded Option 1 HMAC escalation grant to `gemini-4-neon-medium` only after `failed_candidates >= 2`)
- **Independent Reviewer (`G4` Codex Room)**: **Primary** Antigravity CLI (`agy --mode plan --sandbox`) running **`claude-opus-5-5-high`** (`anthropic_agy` pool). Falls back to **`gemini-4-neon-medium`** (`gemini_agy` pool, sequential `parallel_passes: false`, matching `topstep-chart-app` `v3.0.0`) **only** on confirmed quota exhaustion (`CONFIRMED_QUOTA_EXHAUSTED`), never on code findings, auth errors, or schema failures.
- **Advisory Semantic Observers (`G0.5b` / `G4.5`, Optional Phase 1)**: Detached `PostToolUse` observers (`semantic_gate.py` on `swarm`, `semantic_gate_g4.py` on `run_command`) active in `advisory_with_fallback` (`redacted_packet_allowed` / `redacted_g4_allowed`) mode with zero gating authority over `G0.5`/`G3`/`G4`/`G5` (instant kill switch: `HOUSEWORKS_SEMANTIC_GATE_DISABLE=1`).
- **Excluded / Forbidden Models (`MOD-001`)**: `gemini-3.8-flash*`, `gemini-4-argon*`, `gemini-pro-orchestrator-argon*`, `gemini-3.7-flash*`, `gemini-2.5-pro*`, plus legacy `peer-coder` / `flash` subagents are strictly forbidden and discontinued.

## 4. Reference Map

- [docs/ROADMAP.md](docs/ROADMAP.md) — Spike-first phased implementation roadmap (`Phase 0–5`, `SPK-01–SPK-05`)
- [docs/WORKSPACE_PROTOCOL.md](docs/WORKSPACE_PROTOCOL.md) — End-to-end S-L-P gates (`G0`–`G5`), budgets, scope freeze & escalation
- [docs/statecharts.md](docs/statecharts.md) — Formal statecharts for harness tasks & core HouseWorks lifecycles
- [docs/features/README.md](docs/features/README.md) — 7 bounded areas, CALC/API/DEVICE seams & slices `S1–S8` (`PLANNED / NOT RUN`)
- [harness/README.md](harness/README.md) — Deterministic gate scripts (`arch_check`, `brief_gate`, `red_proof_verifier`, `build_verifier`, `codex_room_review`, `receipt`)
- [task.md](task.md) — Live phase, spike (`SPK-01–SPK-05`), slice (`S0–S8`), feasibility (`F-01–F-05`), and acceptance (`AC-001–AC-122`) status tracker
- [harness/lessons.md](harness/lessons.md) — Defect-to-prevention ledger
