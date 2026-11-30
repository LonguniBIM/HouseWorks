# Task Packet: `<TASK-ID>` — `<Title>`

- **Phase**: `<0..8>`
- **Slice / Feature IDs**: `<S1..S8 / F-01..F-05 / AC-...>`
- **Selected Peer Model**: `gemini-4-hydrogen-high`
- **Task Type**: `<feature | bugfix | refactor>`
- **Risk Tags**: `<persistence, concurrency, security, auth, timezone_calendar, retention_storage, scoring_progression>`

## 1. Objective & Domain Invariants
- State exact `D01–D14`, `ED-01–ED-20`, `SEC-001`, `SEC-002`, and `ARCH-001..003` requirements in scope.

## 2. Statechart Reference
- Cite exact section in `docs/statecharts.md` (mandatory for `concurrency`, `persistence`, `auth`, `timezone_calendar`, `retention_storage`, `scoring_progression`).

## 3. Target Files & Boundary Constraints
- List exact editable files and forbidden paths (`HouseWorks-MVP-*.md`, `.env*`, out-of-slice files).
- For `timezone_calendar`: specify household IANA zone lookup + strict `<` day cutoff.
- For `retention_storage`: specify 24h intent TTL (`ED-11`) and `finalized_at + 72h` purge (`ED-12`).
- For `scoring_progression`: specify 6-decimal award math, frozen `S`/`D`, `NO_BUDGET`, and provisional streak rules.

## 4. Test Seams & Red-Proof (`TEST-001`)
- **CALC / API / DEVICE** assertions required.
- Specify `hw-red-proof-<task-id>` test failing on `base_sha` and passing on `candidate_sha`.

## 5. Rollback & Verification Commands
- `python harness/scripts/arch_check.py --root . --json`
- `python harness/scripts/build_verifier.py --commit <sha> --phase <phase> --strict-clean`
- `python harness/scripts/codex_room_review.py --backend auto --commit <sha> --task-id <task-id>`
