# Codex Room Review — Pass 1 (Correctness, Domain Invariants & Test Quality)

Review **strictly read-only** against immutable git commit:
- **Candidate SHA**: `{{CANDIDATE_SHA}}`
- **Base SHA**: `{{BASE_SHA}}`
- **Frozen Snapshot Dir**: `{{FROZEN_SRC_DIR}}`
- **Candidate Diff Patch**: `{{PATCH_PATH}}`

## Changed Files
```text
{{CHANGED_FILES}}
```

## Diff Stat
```text
{{DIFF_STAT}}
```

## Task Packet / Acceptance Contract
{{TASK_PACKET}}

## Mandatory Inspection Instructions
1. Inspect ONLY the immutable frozen snapshot at `{{FROZEN_SRC_DIR}}` and the candidate patch at `{{PATCH_PATH}}` (never read dirty working-tree files outside the frozen snapshot):
   - Read changed files inside `{{FROZEN_SRC_DIR}}` and review the diff in `{{PATCH_PATH}}` (or read-only git inspection if `.git` is available).
   - Read surrounding modules (`AGENTS.md`, `HouseWorks-MVP-Specification.md`, `HouseWorks-MVP-Acceptance-Scenarios.md`, `docs/statecharts.md`, `.references/test-required.md`) inside `{{FROZEN_SRC_DIR}}` as needed to verify callers and invariants.
2. Check HouseWorks functional correctness, state transitions, concurrency, and domain invariants:
   - **Execution & Acceptance (`D03`, `A01–A05`, `ED-02`)**: Required Before photos stored before server-accepted start (`A01`); required After photos stored before server-accepted completion; strict timeliness `c < min(s + d, h)` and `c < x` (equality is late/rejected); `23:58` submission surviving `00:05` reflection (`A04`); incomplete upload at day-close rejected without backdating (`A05`).
   - **Timer & Redo (`D03`, `D07`, `A02`, `A09`, `A10`, `A16`, `ED-09`, `ED-19`)**: Unpausable countdown restoration (`A02`); at most one redo, started on child action, original duration, recurring redo restricted to original local day (`A09`), near-midnight redo never extending day close (`A10`), failed redo preserving original facts without Persistence credit.
   - **Exact Scoring & Progression (`D06`, `D09`, `D10`, `A07`, `A17`, `ED-03–ED-05`)**: Exact 6-decimal `B * E` vs `min(0.5 * B * E, 0.5 * B)` without double halving or binary float rounding; exact rational `U = sum(P_k * D_k / S_k)` and frozen original-period baselines (`NO_BUDGET` guard on `S_k = 0`); four cumulative badges (`100/50/50/5`); strict COMMON streak & provisional bridge (`D12`, `A13–A16`, `ED-13`); household IANA timezone calendar boundaries (`ED-01`).
3. Audit every new or modified test against `.references/test-required.md` §§1–5:
   - Flag tests that mock the logic under test, mirror production formulas, assert only truthiness/not-null (`expect(true).toBe(true)`, `assert True`, `assert x == x`), swallow exceptions, or weaken gates.
4. Evidence & Reproduction Contract (mandatory for blocking findings):
   - Every finding MUST provide a non-empty `evidence` string (`>= 1` non-whitespace character) citing exact `file:line` or command observation from `{{FROZEN_SRC_DIR}}`.
   - Every `critical`, `high`, or `medium` finding MUST include a non-null `reproduction` object (`{"kind": "pytest" | "vitest" | "static_assert", "command": "...", "expected_failure_pattern": "..."}`) that fails on `{{FROZEN_SRC_DIR}}` (`static_assert` accepts `"arch_check"` or `"grep:<rel_path>:<regex>"`). Blocking findings without a verified failing reproduction are downgraded to `UNSUPPORTED` (non-blocking) during consolidation. Set `"reproduction": null` when no failing reproduction exists (e.g. `low`/`info` findings).
5. Set `"revision_sha": "{{CANDIDATE_SHA}}"` and `"lens": "correctness_and_tests"`.
6. Output ONLY JSON conforming to the output schema.
