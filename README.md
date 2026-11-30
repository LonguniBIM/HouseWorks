# HouseWorks MVP

HouseWorks is a single-family household chore execution, private photo-evidence review, normalized lifetime progression, core badge, and strict daily `COMMON`-chore streak PWA.

## Planned Architecture

- **Client PWA (`frontend/`)**: React + TypeScript + Vite PWA for mobile Safari and installed iPhone/iPad Home Screen modes, communicating strictly over same-origin Worker API routes (`ED-06`).
- **Pure Domain Core (`packages/domain/`)**: Pure calculation & invariant rules (`CALC` seam) for exact 6-decimal award math (`ED-03`), frozen 4-month period baselines `S_k`/`D_k` (`ED-04`, `ED-05`), IANA household calendar cutoffs (`ED-01`, `ED-02`), 4 core badges (`D11`), and provisional/confirmed `COMMON` streaks (`ED-13`, `ED-14`).
- **Gateway & Auth Boundary (`worker/`)**: Cloudflare Workers gateway enforcing authenticated parent sessions, salted slow-hashed & rate-limited Child PIN entry (`ED-07`), and `no-store` private evidence reads (`SEC-002`).
- **Persistence & Retention**: Supabase Auth, PostgreSQL & Private Storage Bucket with guarded 24h uncommitted upload intent TTL (`ED-11`) and `final_decision_at + 72h` byte-deletion guarantees (`ED-12`).

## Current Repository Status

- **Phase 0 (`S0` Verification Harness)**: **COMPLETE** — S-L-P orchestration, safety hooks, static/AST architecture gates, frozen build verifier, 2-pass Codex Room reviewer (`agy` Opus 5.5 High primary / Gemini Carbon High fallback), and `NC-1..NC-8` negative-control tests are active.
- **Spikes `SPK-01–SPK-05`, Slices `S1–S8` & Scenarios `AC-001–AC-122`**: **PLANNED / NOT RUN** — application implementation has not started yet.

See [docs/ROADMAP.md](docs/ROADMAP.md), [AGENTS.md](AGENTS.md), [task.md](task.md), [docs/WORKSPACE_PROTOCOL.md](docs/WORKSPACE_PROTOCOL.md), and [harness/README.md](harness/README.md) for the spike-first roadmap, operating rules, and command references.

## Quick Verification Commands (Phase 0)

```powershell
python harness/scripts/arch_check.py --root . --json
ruff check harness
pytest harness/tests -q
python harness/scripts/verify_app.py doctor --json
```
