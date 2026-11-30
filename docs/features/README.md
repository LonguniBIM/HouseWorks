# HouseWorks Feature Map & Test Seams

> **Status**: Only **S0 (Harness)** is complete. All 7 product areas (`BA-01..BA-07`), slices (`S1–S8`), and `AC-001–AC-122` remain **`PLANNED / NOT RUN`**.

## 1. Bounded Areas & Slice Ownership

| Area ID | Bounded Area | Core Invariants | Target Slices | Test Seams | Status |
| --- | --- | --- | --- | --- | --- |
| `BA-01` | Household & Auth Boundary | `ED-06`, `ED-07`, `SEC-001`, `ARCH-002`, `ARCH-003` | `S1`, `S2` | API, DEVICE | `PLANNED / NOT RUN` |
| `BA-02` | Task Templates & Daily Scheduling | `ED-01`, `ED-02`, `D06`, `D07` | `S1`, `S3` | CALC, API | `PLANNED / NOT RUN` |
| `BA-03` | Chore Execution & Private Photo Upload | `D01`, `ED-11`, `SEC-002`, `A01` | `S4` | API, DEVICE | `PLANNED / NOT RUN` |
| `BA-04` | Parent Review & Single Redo | `D04`, `ED-02` | `S5` | CALC, API, DEVICE | `PLANNED / NOT RUN` |
| `BA-05` | Points & Exact Weekly Payout Snapshots | `ED-03`, `ED-04`, `ED-05`, `D05` | `S6` | CALC, API | `PLANNED / NOT RUN` |
| `BA-06` | Daily Streaks, Badges & Dashboards | `D09`, `ED-13`, `ED-14` | `S7` | CALC, DEVICE | `PLANNED / NOT RUN` |
| `BA-07` | Retention Purge, Observability & PWA Polish | `ED-12`, `F-05`, `R01–R12` | `S8` | API, DEVICE | `PLANNED / NOT RUN` |

## 2. Test Seam Strategy (Required in Every Feature Task Packet)

- **CALC Seam (`packages/domain/`)**: Pure unit tests covering exact 6-decimal VND math (`ED-03`), `NO_BUDGET` & frozen `S`/`D` (`ED-04`, `ED-05`), household IANA day boundaries (`ED-01`, `ED-02`), streak provisional vs finalized confirmation (`ED-13`, `ED-14`), and state transition guards (`D01`, `D04`).
- **API Seam (`worker/`)**: Isolated Worker handler & storage integration tests covering same-origin session enforcement (`ED-06`), Child PIN slow-hash + rate-limit lockouts (`ED-07`), upload intent TTL (`ED-11`), 72h photo purge queries (`ED-12`), idempotent occurrence creation, and zero secret leakage (`SEC-001`, `SEC-002`).
- **DEVICE Seam (`frontend/`)**: Component/PWA tests verifying mobile viewport workflows (`F-01..F-05`), Before/After capture flow, redo feedback banners, and offline-safe error surfacing.
