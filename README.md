# HouseWorks MVP

HouseWorks is a household chore execution, photo-evidence review, points/VND payout tracking, and daily streak web application built for families.

## Planned Architecture

- **Client PWA**: React + TypeScript + Vite (`frontend/`) communicating strictly over same-origin Worker API routes (`ED-06`).
- **Pure Domain Core**: Pure calculation & invariant rules (`packages/domain/`) for exact 6-decimal reward math (`ED-03`), frozen weekly payout snapshots (`ED-04`, `ED-05`), IANA household calendar windows (`ED-01`, `ED-02`), and streak progression (`ED-13`, `ED-14`).
- **Gateway & Auth Boundary**: Cloudflare Workers (`worker/`) enforcing authenticated parent sessions, salted slow-hashed & rate-limited Child PIN entry (`ED-07`), and short-lived private storage signed URLs (`SEC-002`).
- **Persistence & Retention**: Supabase PostgreSQL + Private Storage Bucket with 24h uncommitted upload intent TTL (`ED-11`) and `finalized_at + 72h` evidence purge guarantees (`ED-12`).

## Current Repository Status

- **Phase S0 (Verification Harness)**: **COMPLETE** — S-L-P orchestration, safety hooks, static/AST architecture gates, frozen build verifier, 2-pass Codex Room reviewer, and negative-control test suite are active.
- **Slices S1–S8 & Scenarios `AC-001–AC-122`**: **PLANNED / NOT RUN** — application implementation has not started yet.

See [AGENTS.md](AGENTS.md), [task.md](task.md), [docs/WORKSPACE_PROTOCOL.md](docs/WORKSPACE_PROTOCOL.md), and [harness/README.md](harness/README.md) for operating rules and command references.

## Quick Verification Commands (S0)

```powershell
python harness/scripts/arch_check.py --root . --json
ruff check harness
pytest harness/tests -q
python harness/scripts/verify_app.py doctor --json
```
