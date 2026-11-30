# Codex Room Review — Pass 2 (Security, Privacy & Architectural Invariants)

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
   - Check `HouseWorks-MVP-Specification.md` §§3, 4, 8, `AGENTS.md`, and `docs/WORKSPACE_PROTOCOL.md` inside `{{FROZEN_SRC_DIR}}`.
2. Verify Client & Secret Boundaries (`SEC-001`, `ED-06`, `ED-07`):
   - Confirm zero `SUPABASE_SERVICE_ROLE_KEY`, `CHILD_PIN_PEPPER`, `PIN_PEPPER`, `DATABASE_URL`, raw PINs, or private evidence URLs in browser code (`frontend/`, `public/`, `*.html`), client bundles, logs, or `localStorage`/`sessionStorage`.
   - Confirm browser calls route through the same-origin Worker gateway (`ARCH-003`), never exposing Supabase service-role credentials or bypassing server scope checks.
3. Verify Shared-Device Auth, Evidence Privacy & Finality (`D01`, `D05`, `D08`, `A11`, `A12`, `A20`, `ED-06–ED-12`):
   - **Roles & PINs**: Parent-to-child switching revokes privileged parent session server-side across tabs/replays; `HttpOnly; Secure; SameSite=Strict` cookies + Origin + anti-CSRF checks on mutations; slow-hashed 4-digit PIN with persistent fail-closed rate limiting (5 failures / 15m + device-wide throttle); strict household and child isolation (`AC-001–AC-005`).
   - **Evidence Privacy & Retention (`SEC-002`)**: Private Storage bucket (`public: false`), authenticated `no-store` gateway reads (no service-worker photo cache or long-lived signed URLs), exact `final_decision_at + 72h` read denial, Storage API byte deletion (including variants) vs `+24h` uncommitted upload intent race safety (committed Before-only evidence is never deleted as an orphan, `A11`).
   - **Immutable Finality (`A12`, `ED-10`)**: Atomic, idempotent, immutable final parental decision and single award under retries and concurrent parents; spec contract files (`HouseWorks-MVP-*.md`) untouched unless explicitly authorized.
4. Evidence & Reproduction Contract (mandatory for blocking findings):
   - Every finding MUST provide a non-empty `evidence` string (`>= 1` non-whitespace character) citing exact `file:line` or command observation from `{{FROZEN_SRC_DIR}}`.
   - Every `critical`, `high`, or `medium` finding MUST include a non-null `reproduction` object (`{"kind": "pytest" | "vitest" | "static_assert", "command": "...", "expected_failure_pattern": "..."}`) that fails on `{{FROZEN_SRC_DIR}}` (`static_assert` accepts `"arch_check"` or `"grep:<rel_path>:<regex>"`). Blocking findings without a verified failing reproduction are downgraded to `UNSUPPORTED` (non-blocking) during consolidation. Set `"reproduction": null` when no failing reproduction exists (e.g. `low`/`info` findings).
5. Set `"revision_sha": "{{CANDIDATE_SHA}}"` and `"lens": "security_and_invariants"`.
6. Output ONLY JSON conforming to the output schema.
