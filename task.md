# HouseWorks Delivery & Gate Tracker

> **Honesty Rule**: Only **Phase 0 (`S0` Verification Harness)** is complete. All priority spikes (`SPK-01–SPK-05`), product slices (`S1–S8`), feasibility gates (`F-01–F-05`), and acceptance scenarios (`AC-001–AC-122`) remain **`PLANNED / NOT RUN`** until implemented and verified via immutable receipts (`receipt.py`). See [docs/ROADMAP.md](docs/ROADMAP.md) for full phase sequencing and spike exit criteria.

## 1. Phase & Priority Spike Tracker (`Phase 0` – `Phase 5`)

| Phase | Target Work | Hard Prerequisites | Status |
| --- | --- | --- | --- |
| **Phase 0** | Verification harness, hooks, AST/static rules, `NC-1..NC-8` tests & Codex Room (`S0` Part A) | Repo baseline | **DONE** (`317d5b7`) |
| **Phase 1** | Workspace + fixture baseline (`S0` Part B) & Priority Spikes (`SPK-01..SPK-05` / `S1`) | Track 1A local now; Track 1B needs non-prod HTTPS + iPhone/iPad | `PLANNED / NOT RUN` |
| **Phase 2** | `S2` Identity/Session Gateway + `S3` Scheduling, 4-Month Periods (`S`/`D`) & Coverage | Phase 1 (`G0` + `G1`, or local Track 1A while `G1` marked `BLOCKED`) | `PLANNED / NOT RUN` |
| **Phase 3** | `S4` Execution/Reflection/Day Closure + `S5` Parent Review, Exact 6-Dec Awards & Single Redo | `G2`, `G3` | `PLANNED / NOT RUN` |
| **Phase 4** | `S6` Unattended `+72h` Retention/Ops (`∥` mandatory) + `S7` Lifetime `U`, Badges, Streak & Dashboards | `G4`, `G5` | `PLANNED / NOT RUN` |
| **Phase 5** | `S8` Integrated Family Readiness, Full `AC-001–AC-122` Regression & Handoff | `G1–G7` | `PLANNED / NOT RUN` |

### Priority Spikes (`SPK-01` – `SPK-05`)

| Spike ID | Constraint / Limitation Clarified | Spec Refs | Mode | Status |
| --- | --- | --- | --- | --- |
| **`SPK-01`** | Worker `10 ms` CPU limit vs child PIN slow-hash (`pgcrypto`/PBKDF2), cross-isolate rate limits & session revocation | `F-02`, `F-05`, `R05`, `R06`, `R12`, `ED-06`, `ED-07` | Local first, then Cloud dev | `PLANNED / NOT RUN` |
| **`SPK-02`** | Real iPhone & iPad `1–5` sequential camera capture, `HEIC`/EXIF sizing, PWA memory stability & upload recovery | `F-01`, `F-03`, `R07`, `D03`, `ED-11` | Real iPhone/iPad + HTTPS dev | `PLANNED / NOT RUN` |
| **`SPK-03`** | iOS/iPadOS background timer suspension, device clock skew resilience & foreground gesture Web Audio (`50%`/`75%`) | `F-01`, `R08`, `R09`, `D03`, `ED-17` | Real iPhone/iPad | `PLANNED / NOT RUN` |
| **`SPK-04`** | Worker `no-store` private evidence reads, `+72h` byte deletion (`5m` poll / `15m` SLA), `+24h` orphan lock & Supabase 7d pause | `F-04`, `F-05`, `R02–R04`, `R10–R11`, `ED-11`, `ED-12` | Local races + Cloud Cron | `PLANNED / NOT RUN` |
| **`SPK-05`** | Exact 6-decimal awards (`0.002525`) & rational `U`, household IANA/DST cutoffs (`<`), `ED-13` streak bridge & DB locks | `ED-01–ED-05`, `ED-08`, `ED-13`, `A01–A20` | 100% Local | `PLANNED / NOT RUN` |

## 2. Slice Roadmap (`S0` – `S8`)

| Slice | Scope Summary | Gate | Status | Notes |
| --- | --- | --- | --- | --- |
| **S0** | Harness setup (DONE) + repo monorepo/fixture baseline & platform doc verification (Part B) | G0 | **PARTIAL** | Harness complete (`317d5b7`); app baseline `PLANNED / NOT RUN` |
| **S1** | Narrow real iPhone & iPad vertical validation across Safari & Home Screen PWA (`SPK-01..SPK-04`) | G1 | `PLANNED / NOT RUN` | Cannot be replaced by desktop emulation |
| **S2** | Persistent household/child identity, Supabase parent Auth adapter, revocable sessions, PIN throttling, idempotency & DB locks | G2 | `PLANNED / NOT RUN` | `F-02` |
| **S3** | Task templates/schedules (`PERSONAL`/`COMMON`), recurrences, versioned edits, excuses, 4-month periods (`S`/`D`, `NO_BUDGET`), 28d coverage | G3 | `PLANNED / NOT RUN` | `D02`, `D09`, `D10`, `ED-04`, `ED-05`, `ED-15` |
| **S4** | Ordered timeline, `1–5` Before/After stored evidence gates, focus timer + foreground audio, 5-emotion reflection & midnight closure | G4 | `PLANNED / NOT RUN` | `A01–A06`, `A11`, `ED-01`, `ED-02`, `ED-17` |
| **S5** | Oldest-first parent review, `>24h` flags, immutable `B × E` / `min(0.5×B×E, 0.5×B)` 6-dec awards, technical exception & single redo | G5 | `PLANNED / NOT RUN` | `A07–A10`, `A12`, `A16`, `A19`, `ED-03`, `ED-09`, `ED-18`, `ED-19` |
| **S6** | Private media reads with due denial, unattended `+72h` Storage API byte purge (`5m`/`15m`), `+24h` orphan cleanup & quota alerts | G6 | `PLANNED / NOT RUN` | `F-04`, `F-05`, `A11`, `A20`, `ED-11`, `ED-12`; mandatory before `S8` |
| **S7** | Lifetime points, exact `U` & unlimited `T(L)` levels, 4 core badges (`100/50/50/5`), strict streak + provisional bridge & dashboards | G7 | `PLANNED / NOT RUN` | `A13–A18`, `A20`, `ED-13`, `ED-14` |
| **S8** | Integrated family-day rehearsal, full `AC-001–AC-122` regression, changed-flow device re-test, bundle/capacity check & handoff | G8 | `PLANNED / NOT RUN` | Deployment remains separate decision |

## 3. Feasibility Gates (`F-01` – `F-05`)

- `F-01` Real iPhone/iPad capture, audio, PWA/Safari behavior & timer restoration (`PLANNED / NOT RUN`)
- `F-02` Safe parent/device/PIN/session adapter & PIN-hash CPU benchmark (`PLANNED / NOT RUN`)
- `F-03` Network acceptance, real media compression profile & interrupted upload recovery (`PLANNED / NOT RUN`)
- `F-04` Unattended 72-hour Storage API byte retention, due denial & orphan race protection (`PLANNED / NOT RUN`)
- `F-05` Free-tier Cloudflare/Supabase quota, egress, pending-review storage & 7d inactivity envelope (`PLANNED / NOT RUN`)

## 4. Acceptance Coverage (`AC-001` – `AC-122`)

- **Total Acceptance Scenarios**: `122` (`AC-001` through `AC-122` in [HouseWorks-MVP-Acceptance-Scenarios.md](HouseWorks-MVP-Acceptance-Scenarios.md))
- **Passed**: `0`
- **Planned / Not Run**: `122` (`AC-001–AC-122`)
