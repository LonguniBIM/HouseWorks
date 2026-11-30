# HouseWorks Delivery & Gate Tracker

> **Honesty Rule**: Only `S0` (Harness Setup) is complete. Product slices `S1–S8`, flow packs `F-01–F-05`, and acceptance scenarios `AC-001–AC-122` remain `PLANNED / NOT RUN` until implemented and verified via immutable receipts (`receipt.py`).

## 1. Slice Roadmap (`S0`–`S8`)

| Slice | Scope Summary | Gate | Status | Notes |
| --- | --- | --- | --- | --- |
| **S0** | Multi-agent S-L-P + AGY Codex Room harness, hooks, static/AST gates & `NC-1..NC-8` tests | G0 | **DONE** | Primary reviewer: `agy` `claude-opus-5-5-high`; fallback: `gemini-4-carbon-high` |
| **S1** | Core DB schema, Supabase private bucket, same-origin Worker skeleton & pure `packages/domain` scaffold | G1 | `PLANNED / NOT RUN` | Spec `D01–D14`, `ED-01–ED-14`, `SEC-001/002` |
| **S2** | Auth & Household Foundation (Parent Supabase login + rate-limited slow-hashed Child PIN sessions `ED-07`) | G2 | `PLANNED / NOT RUN` | `F-01` partial |
| **S3** | Task Templates, Daily Materialization & Household IANA Calendar (`ED-01`, `ED-02`) | G3 | `PLANNED / NOT RUN` | `F-01` complete |
| **S4** | Child Task Execution & Private Photo Evidence Flow (`D01`, `D04`, `ED-11`, `A01`) | G4 | `PLANNED / NOT RUN` | `F-02` |
| **S5** | Parent Review, Single Redo Enforcement & Approval Atomic Ledger (`D04`, `ED-03`) | G5 | `PLANNED / NOT RUN` | `F-03` |
| **S6** | Weekly Payout Period, Frozen `S`/`D` Snapshots & `NO_BUDGET` Handling (`ED-04`, `ED-05`) | G6 | `PLANNED / NOT RUN` | `F-04` |
| **S7** | Daily Streaks (`ED-13`, `ED-14`), Badges & Child/Parent Dashboards | G7 | `PLANNED / NOT RUN` | `F-04` / `F-05` |
| **S8** | Retention Cron Purge (`ED-12` 72h), Observability, PWA Offline Polish & End-to-End Verification | G8 | `PLANNED / NOT RUN` | `F-05` & full `R01–R12` |

## 2. Core Flow Packs (`F-01`–`F-05`)

- `F-01` Household onboarding, Parent auth, Child PIN auth & daily chore schedule (`PLANNED / NOT RUN`)
- `F-02` Pre-start Before photo capture, task execution & After photo submission (`PLANNED / NOT RUN`)
- `F-03` Parent review queue, Approve vs single Redo rejection (`PLANNED / NOT RUN`)
- `F-04` Frozen weekly budget (`S`/`D`), 6-decimal VND payout close & streak/badge updates (`PLANNED / NOT RUN`)
- `F-05` 24h intent cleanup, 72h finalized photo purge, rate-limit cooldown & PWA resilience (`PLANNED / NOT RUN`)

## 3. Acceptance Coverage (`AC-001`–`AC-122`)

- **Total Acceptance Scenarios**: `122` (`AC-001` through `AC-122` in [HouseWorks-MVP-Acceptance-Scenarios.md](HouseWorks-MVP-Acceptance-Scenarios.md))
- **Passed**: `0`
- **Planned / Not Run**: `122` (`AC-001–AC-122`)
