# HouseWorks Feature Map & Test Seams

> **Status**: Only **Phase 0 (`S0` Verification Harness)** is complete. All 7 bounded areas (`BA-01..BA-07`), spikes (`SPK-01..SPK-05`), slices (`S1–S8`), and scenarios (`AC-001–AC-122`) remain **`PLANNED / NOT RUN`**. See [../ROADMAP.md](../ROADMAP.md).

## 1. Bounded Areas & Slice Ownership

| Area ID | Bounded Area | Core Invariants | Target Slices | Test Seams | Status |
| --- | --- | --- | --- | --- | --- |
| `BA-01` | Identity & Authorization Gateway | `ED-06`, `ED-07`, `SEC-001`, `ARCH-003`, `F-02` | `S1`, `S2` | `API`, `DEVICE` | `PLANNED / NOT RUN` |
| `BA-02` | Scheduling, Snapshots & 4-Month Baselines | `D02`, `D09`, `D10`, `ED-01`, `ED-04`, `ED-05`, `ED-15` | `S3` | `CALC`, `API` | `PLANNED / NOT RUN` |
| `BA-03` | Execution, Focus Timer & Staged Photo Evidence | `D03`, `A01–A05`, `ED-11`, `ED-17`, `SEC-002`, `F-01`, `F-03` | `S1`, `S4` | `API`, `DEVICE` | `PLANNED / NOT RUN` |
| `BA-04` | Parental Review, Exact Scoring & Single Redo | `D04–D07`, `ED-03`, `ED-09`, `ED-10`, `ED-18`, `ED-19` | `S5` | `CALC`, `API`, `DEVICE` | `PLANNED / NOT RUN` |
| `BA-05` | Private Evidence Retention & Unattended Cleanup | `D08`, `ED-11`, `ED-12`, `F-04`, `F-05` | `S6` | `API` | `PLANNED / NOT RUN` |
| `BA-06` | Normalized Progression `U`, 4 Badges, Streak & Dashboards | `D09–D13`, `ED-13`, `ED-14`, `A13–A18` | `S7` | `CALC`, `DEVICE` | `PLANNED / NOT RUN` |
| `BA-07` | Integrated Family Readiness & Handoff | `AC-001–AC-122`, `R01–R12` | `S8` | `CALC`, `API`, `DEVICE` | `PLANNED / NOT RUN` |

## 2. Test Seam Strategy (Required in Every Feature Task Packet)

- **CALC Seam (`packages/domain/`)**: Pure unit tests covering exact 6-decimal award matrices (`ED-03`), exact rational `U` & unlimited `T(L) = 98 + 30 * (L - 10)` (`D09`), `NO_BUDGET` & frozen 4-month `S_k`/`D_k` (`ED-04`, `ED-05`), household IANA day boundaries (`ED-01`, `ED-02`), 4 badge tiers (`D11`), and `ED-13`/`ED-14` streak/dashboard denominators.
- **API Seam (`worker/`)**: Isolated Worker handler & Postgres/Storage integration tests covering same-origin session enforcement & immediate Parent → Child downgrade (`ED-06`), Child PIN slow-hash + durable throttling (`ED-07`), idempotent commands (`ED-10`), upload intent TTL (`ED-11`), `+72h` Storage API byte purge (`ED-12`), and zero secret leakage (`SEC-001`, `SEC-002`).
- **DEVICE Seam (`frontend/` + Real iPhone & iPad)**: Real mobile Safari and Home Screen PWA validation (`F-01`, `F-03`) for 1–5 camera capture, HEIC/size bounds, server-timestamp countdown restore, foreground 50%/75% audio cues, interrupted uploads, and shared-device privilege revocation.
