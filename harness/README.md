# HouseWorks Verification & Gate Harness

This directory implements the fail-closed deterministic gate suite and S-L-P + Codex Room orchestration harness for `HouseWorks`.

## 1. Script Reference & Exit Codes

Convention across gate CLIs: `0` = passed, `1` = code/test/review finding failure (`FAILED` / `CHANGES_REQUESTED`), `2` = blocked/infra/schema/policy error (`BLOCKED*`).

| Script | Gate | Responsibility | Example Command |
| --- | --- | --- | --- |
| `harness/scripts/arch_check.py` | G3 | Static + AST scan for `SEC-001`, `SEC-002`, `ARCH-001..003`, `MOD-001`, `SLOP-001`, `TEST-001` | `python harness/scripts/arch_check.py --root . --json` |
| `harness/scripts/safety_hook.py` | PreToolUse | Runtime hook blocking `.env*`, `HouseWorks-MVP-*.md` edits, client secrets, force pushes, and legacy `peer-coder`/`flash` subagents (forbidden) | Invoked automatically via `.agents/hooks.json` |
| `harness/scripts/brief_gate.py` | G0.5 | Validates Task Packet phase (`0..8`), HouseWorks risk tags, statecharts, boundaries & model selection | `python harness/scripts/brief_gate.py --packet harness/runs/t1/packet.md --json` |
| `harness/scripts/task_runner.py` | G1 | Worktree isolation, peer model dispatch (`gemini-4-hydrogen-high`/`low`), `$5/$15` budget circuit breakers | `python harness/scripts/task_runner.py dispatch ...` |
| `harness/scripts/red_proof_verifier.py` | G2 | Confirms failing-on-base / passing-on-candidate `hw-red-proof-*` reproduction test | `python harness/scripts/red_proof_verifier.py --base <sha> --candidate <sha> --out red-proof.json` |
| `harness/scripts/build_verifier.py` | G3 | Frozen `git archive` verification of `arch_check`, `ruff`, `pytest`, and Node/Vite/Vitest suites (`--phase 0..8`) | `python harness/scripts/build_verifier.py --root . --phase 0 --strict-clean --commit HEAD --json` |
| `harness/scripts/codex_room_sync.py` | Setup | Syncs prompt/config overlays into `~/.codex-runtime/houseworks-review-*` & enforces `MOD-001` | `python harness/scripts/codex_room_sync.py` |
| `harness/scripts/codex_room_review.py` | G4 | Runs 2 isolated read-only review passes (`pass1` correctness/tests, `pass2` security/resilience) | `python harness/scripts/codex_room_review.py --commit HEAD --task-id <id> --dry-run` |
| `harness/scripts/receipt.py` | G5 | Generates SHA-pinned `receipt.json` & safely deletes disposable `frozen/houseworks` trees (`cleanup_frozen`) | `python harness/scripts/receipt.py generate ...` |
| `harness/scripts/reviewer_canary.py` | Qual | Runs 4 synthetic HouseWorks canary repositories against candidate AGY reviewer models | `python harness/scripts/reviewer_canary.py --model gemini-4-neon-medium` |
| `harness/scripts/verify_app.py` | Runtime | Runtime `doctor`, `launch`, `smoke`, and `cleanup` driver | `python harness/scripts/verify_app.py doctor --json` |
| `harness/scripts/semantic_gate.py` | G0.5b | Optional Phase 1 advisory-only post-launch brief observer (`PostToolUse` on `swarm`) | `python harness/scripts/semantic_gate.py --repo-root . --post-tool-use-hook` |
| `harness/scripts/semantic_gate_g4.py` | G4.5 | Optional Phase 1 advisory-only G4 finding triage advisor (`PostToolUse` on `run_command`) | `python harness/scripts/semantic_gate_g4.py --repo-root . --post-tool-use-hook` |
| `harness/scripts/provision_paid_binding.py` | Setup | Interactive-TTY paid-binding & G4.5 grant provisioner (`%LOCALAPPDATA%/houseworks-harness/`) | `python harness/scripts/provision_paid_binding.py --verify-only` |
| `harness/scripts/semantic_gate_report.py` | Report | Offline/reconciled evaluation report for `G0.5b` (default) and `G4.5` (`--g4`) | `python harness/scripts/semantic_gate_report.py --repo-root . --g4` |

## 2. Independent Reviewer Routing (`G4` Codex Room)

Configured in [model-policy.json](model-policy.json) (`v3.0.0`):
- **Primary (`roles.independent_reviewer_primary`)**: Antigravity CLI (`agy --mode plan --sandbox`) running **`claude-opus-5-5-high`** (`anthropic_agy` quota pool, `parallel_passes: false`).
- **Fallback (`roles.independent_reviewer_fallbacks`)**: Antigravity CLI running **`gemini-4-neon-medium`** (`gemini_agy` quota pool, sequential `parallel_passes: false`, matching `topstep-chart-app` `v3.0.0`), triggered **only** when `--backend auto` encounters `CONFIRMED_QUOTA_EXHAUSTED` (never on code findings, auth failures, or schema errors). `gemini-4-carbon-high` is retired in `removed_routes`.
- **Excluded Models (`MOD-001`)**: `gemini-3.8-flash*`, `gemini-4-argon*`, `gemini-pro-orchestrator-argon*`, `gemini-3.7-flash*`, and `gemini-2.5-pro*` are strictly forbidden.
