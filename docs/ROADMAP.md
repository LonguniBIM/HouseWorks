# HouseWorks MVP Implementation Roadmap & Priority Spikes

> **Authority & Honesty Rule**: Behavioral rules belong to [HouseWorks-MVP-Specification.md](../HouseWorks-MVP-Specification.md) (`D01–D14`, `ED-01–ED-20`, `F-01–F-05`, `R01–R12`) and [HouseWorks-MVP-Implementation-Plan.md](../HouseWorks-MVP-Implementation-Plan.md) (`S0–S8`, `G0–G8`). Only **Phase 0 (`S0` Verification Harness)** is complete; all spikes (`SPK-01–SPK-05`), product slices (`S1–S8`), feasibility gates (`F-01–F-05`), and acceptance scenarios (`AC-001–AC-122`) remain **`PLANNED / NOT RUN`**.

---

## 1. Delivery Principles & Critical Path

HouseWorks targets two real household devices (**ten-year-old's iPhone** and **six-year-old's iPad**, in both mobile Safari and installed Home Screen PWA modes) backed by a Free-tier cloud architecture (**React + TypeScript + Vite PWA → Cloudflare Workers Static Assets + thin gateway → Supabase Auth, PostgreSQL, and private Storage**).

Because several product invariants depend directly on unverified WebKit PWA behavior and Free-tier platform quotas (`F-01–F-05`, `R01–R12`), **technical and device spikes run first inside Phase 1** before broad scheduling, review, or dashboard UI is built:

1. **Prove or bound platform constraints early**: Do not spend weeks building dashboards on top of an unproven Worker CPU budget (`10 ms`), unmeasured iPhone/iPad multi-photo capture (`HEIC`, jetsam reloads), or unverified 72h Storage byte cleanup.
2. **Preserve the authoritative dependency path**:
   - Product critical path: `S0 → S1 → S2 → S3 → S4 → S5 → S7 → S8`.
   - Mandatory retention branch: `S6` integrates against `S2`/`S4`/`S5` contracts and **must merge before `S8`** (cannot be postponed as optional housekeeping).
3. **Allow safe parallel work without faking `G1`**:
   - If real iPhone/iPad devices or non-production Cloudflare/Supabase accounts are unavailable at the start of Phase 1, **Track 1A (Local Spikes + Pure `CALC` Core + DB Schema)** proceeds locally while **`G1` (`S1` Real-Device Gate)** stays explicitly **`BLOCKED`** — desktop emulators never substitute for `G1`.

```mermaid
flowchart TD
    P0["Phase 0: Verification Harness (S0 Part A) — DONE"]
    P1A["Phase 1 Track 1A: Monorepo, Fixtures & Local Spikes (SPK-05, SPK-01-local, SPK-04-local)"]
    P1B["Phase 1 Track 1B: Cloud & Real iPhone/iPad Validation (S1 / G1: SPK-01-cloud, SPK-02, SPK-03, SPK-04-probe)"]
    P2["Phase 2: Persistent Identity Gateway (S2 / G2) -> Scheduling, 4-Month Periods S/D & Coverage (S3 / G3)"]
    P3["Phase 3: Child Execution, Reflection & Day Closure (S4 / G4) -> Parental Review, 6-Dec Awards & Single Redo (S5 / G5)"]
    P4A["Phase 4 Branch A: Unattended +72h Retention & +24h Orphan Ops (S6 / G6)"]
    P4B["Phase 4 Branch B: Lifetime Progress U, 4 Badges, Strict Streak & Dashboards (S7 / G7)"]
    P5["Phase 5: Integrated Family Readiness, Changed-Flow Device Re-Test & Handoff (S8 / G8)"]

    P0 --> P1A
    P0 --> P1B
    P1A --> P2
    P1B --> P2
    P2 --> P3
    P3 --> P4A
    P3 --> P4B
    P4A --> P5
    P4B --> P5
```

---

## 2. Priority Spike Register (`SPK-01` – `SPK-05`)

Each spike targets a concrete platform limit, iOS/iPadOS constraint, or domain-math edge case and produces measurable decision evidence before locking production adapters.

| Spike | Target Gate(s) | Core Constraint / Limitation | Prerequisite Mode | Target Slice | Status |
| --- | --- | --- | --- | --- | --- |
| **`SPK-01`** | `F-02`, `F-05`, `R01`, `R05`, `R06`, `R12`, `ED-06`, `ED-07` | Cloudflare Free `10 ms` Worker CPU limit vs PIN slow-hashing; Supabase JWT revocation & no anonymous child PIN recovery; cross-isolate persistent PIN rate limits | **Local first** (Wrangler + Postgres), then Cloudflare Free dev | `S1` / `S2` | **PARTIAL** (Local + S1 Worker/RPC adapter **DONE**; Cloud dev `PLANNED / NOT RUN`) |
| **`SPK-02`** | `F-01`, `F-03`, `R07`, `D03`, `ED-11` | iOS/iPadOS `<input capture>` captures 1 photo at a time, emits `HEIC`/large EXIF payloads, risks PWA jetsam reloads on 1–5 photo trays; offline/dropped uploads | **Non-prod HTTPS + real iPhone & iPad** | `S1` | `PLANNED / NOT RUN` (`READY FOR DEPLOY & REAL-DEVICE TEST` — [S1 Matrix](spikes/S1-device-validation-matrix.md)) |
| **`SPK-03`** | `F-01`, `R08`, `R09`, `D03`, `ED-17` | WebKit suspends background JS timers (`setTimeout`), locks `AudioContext` without fresh user gesture, and permits device clock skew | **Real iPhone & iPad** (Safari + PWA) | `S1` | `PLANNED / NOT RUN` (`READY FOR DEPLOY & REAL-DEVICE TEST` — [S1 Matrix](spikes/S1-device-validation-matrix.md)) |
| **`SPK-04`** | `F-04`, `F-05`, `R02`, `R03`, `R04`, `R10`, `R11`, `ED-11`, `ED-12` | No long-lived public/signed URLs; SQL delete != Storage byte deletion; Supabase Free pauses after 7d inactivity; unbounded unresolved review storage vs `1 GB` cap | **Local lock/clock tests**, then Cloud Cron + Supabase dev | `S1` / `S6` | **PARTIAL** (Local + S1 Cron/Storage adapter **DONE**; Cloud Cron/Storage `PLANNED / NOT RUN`) |
| **`SPK-05`** | `ED-01–ED-05`, `ED-08`, `ED-13`, `A01–A20` | Exact 6-decimal awards (`0.002525`) & exact rational `U`; household IANA midnight/DST transitions; strict `<` cutoffs; provisional vs confirmed `COMMON` streaks; serialization races | **100% Local (zero cloud/device dependency)** | `S0` / `S2` | **DONE** (100% Local) |

### `SPK-01` — Worker `10 ms` CPU Budget, Child PIN Slow-Hash Placement & Session Revocation
- **Limitation / Risk**:
  - Cloudflare Workers Free restricts CPU time to **`10 ms` per HTTP request** (`R12`). Pure JS/WASM `argon2id` or heavy `scrypt` frequently exceeds `10 ms` and triggers `1102` CPU-limit errors.
  - Supabase anonymous sign-ins (`R06`) do not provide recoverable four-digit child PIN accounts without emails, and Supabase JWTs (`R05`) can outlive local sign-out unless the server verifies opaque session version state.
  - Child PIN throttling (`5 failures / 15 min` per device/profile + `15-minute lockout` + device-wide profile-cycling throttle per `ED-07`) cannot live in ephemeral Worker memory because isolates restart unpredictably.
- **Experiment Scope**:
  1. Measure real CPU wall/compute duration of **WebCrypto `PBKDF2-HMAC-SHA256`** in a local/dev Cloudflare Worker vs **Worker-side `HMAC(PIN, CHILD_PIN_PEPPER)` + PostgreSQL `pgcrypto` (`crypt`/`gen_salt('bf')`) RPC** backed by atomic Postgres rate-limit counters.
  2. Prove `HttpOnly; Secure; SameSite=Strict` opaque session cookies + `Origin`/anti-CSRF validation across `POST` routes (`ED-06`).
  3. Prove immediate **Parent → Child privilege downgrade** by bumping server `session_version`: a retained Parent tab, stale browser request, or replayed parent cookie must receive `401/403` on the next API call (`AC-003`, `AC-113`).
- **Exit Evidence & Fallback**: Recorded CPU `p95`/`p99` timings under Free Worker limits, chosen slow-hash architecture, and automated API tests passing cross-household/stale-parent rejection. If in-Worker hashing exceeds safe margin (`> 5 ms`), standardize on **PEPPER HMAC in Worker + `pgcrypto` verification inside trusted Postgres transaction**.

### `SPK-02` — Real iPhone & iPad 1–5 Camera Capture, HEIC/EXIF & Upload Resilience
- **Limitation / Risk**:
  - Safari/WebKit `<input type="file" capture="environment">` opens the camera for **one photo per tap** even if `multiple` is present (`R07`). Children (ages 6 and 10) need a predictable **1–5 staged capture tray** supporting cancel, retake, and delete before commit.
  - iPhone/iPad cameras output `3–8 MB` `HEIC`/`HEIF` or high-resolution rotated `JPEG` files; holding multiple uncompressed `ImageBitmap`/`Canvas` buffers in an installed Home Screen PWA can trigger WebKit jetsam tab reloads, which would erase unsubmitted drafts or confuse timers.
- **Experiment Scope**:
  1. Test a thin capture screen on **4 required configurations**: `10yo iPhone (Safari)`, `10yo iPhone (Home Screen PWA)`, `6yo iPad (Safari)`, `6yo iPad (Home Screen PWA)`.
  2. Capture 1 image, scale up to 5 images, cancel mid-camera, delete/replace image #2, and confirm server-side rejection of `0` or `6` images (`A01`).
  3. Record actual `MIME` types (`image/heic` vs `image/jpeg`), EXIF orientation behavior, client resize/compression time, resulting byte sizes (`target bounded profile` while keeping chore details legible for parental review), and network upload latency.
  4. Persist pending draft manifest metadata in IndexedDB (never persisting private read URLs or parent credentials) and test recovery after Airplane Mode during `Before`/`After` upload + dropped response after server acceptance (`A05`, `ED-10`, `ED-20`).
- **Exit Evidence & Fallback**: Signed S1 device matrix recording exact OS/iOS/iPadOS versions, measured file sizes/formats, compression settings, and upload reconciliation timestamps. If `HEIC` canvas decoding fails in standalone PWA mode on one device, document the exact server/worker conversion or accept-attribute mitigation before `S4`.

### `SPK-03` — iOS / iPadOS Timer Continuity, Clock Skew & Foreground Web Audio
- **Limitation / Risk**:
  - Background tabs, screen locks, and switched iOS apps throttle or suspend JS `setTimeout`/`setInterval` (`R08`), and iOS `AudioContext` remains locked until an explicit touch/click gesture and often suspends across lock/unlock (`R09`).
  - Device wall-clock offsets cannot grant extra execution time (`ED-01`, `ED-02`, `ED-20`).
- **Experiment Scope**:
  1. Start a server-accepted task, record `server_started_at_ms`, then test: screen lock (`30s+`), switching to Safari/other app, PWA force-close & relaunch, Parent mode entry & return, and skewed device clock (`±1 hour`).
  2. Confirm client restores exact remaining countdown from authoritative `server_started_at_ms + duration_ms` (vs `deadline_at`) and shows `Server Time Offset` resilience (`A02`, `AC-110`, `AC-111`).
  3. Unlock `AudioContext` on **Start** gesture; verify single foreground tone/chime at crossing `50%` and `75%` of original duration, zero missed-cue burst replay upon foreground resume (`ED-17`, `AC-112`).
- **Exit Evidence & Fallback**: Observed timestamp matrix across all 4 device/mode combinations; exact limitation note if OS mutes hardware silent switch.

### `SPK-04` — Private Media Gateway, Unattended `+72h` Byte Purge & Free-Tier Envelope
- **Limitation / Risk**:
  - Pre-signed storage URLs with long TTLs bypass instant revocation when switching Parent → Child or passing `final_decision_at + 72h` (`R03`, `ED-06`).
  - Deleting SQL metadata leaves bytes orphaned in Supabase Storage (`R04`); Storage bucket versioning (`if enabled`) leaves hidden retained versions.
  - Supabase Free (`R02`: `500 MB DB`, `1 GB Storage`, `5 GB Egress + 5 GB Cached Egress`, **pauses after 7 days of inactivity**) and Edge Function runtime limits (`R11`) require bounded batch cleanup and active risk surfacing when unresolved parent reviews hold photos indefinitely (`F-05`).
- **Experiment Scope**:
  1. Prototype private media read via Worker `GET /api/evidence/:objectId` returning `Cache-Control: private, no-store` (or ultra-short-lived server-verified stream) and confirm zero Service Worker caching (`SEC-002`, `ED-20`) plus instant `403/410` denial at `now >= final_decision_at + 72h`.
  2. Benchmark **Cloudflare Worker Cron Trigger (`*/5 * * * *`)** invoking idempotent bounded cleanup (`+72h` finalized photo removal via Storage API with bucket versioning disabled, plus guarded `+24h` uncommitted orphan intent cleanup `ED-11`). Prove race safety against committed Before-only evidence (`A11`).
  3. Measure actual deletion lag (`target <= 15 minutes` per `ED-12`), verify retry state on transient errors, and model total monthly storage/egress/dynamic-Worker requests from `SPK-02` measured image sizes.
- **Exit Evidence & Fallback**: Measured byte-deletion proof + Free-tier capacity sheet. Surface a clear operational choice to Long if projected family usage approaches Supabase 7-day inactivity pause or 1 GB / 5 GB Free limits.

### `SPK-05` — Exact 6-Decimal / Rational `CALC` Kernel, IANA/DST Calendar & Concurrency Primitives
- **Limitation / Risk**:
  - Standard IEEE-754 floating-point math produces rounding drift in `B × E`, `min(0.5 × B × E, 0.5 × B)`, 6-decimal storage (`0.01 × 1.01 × 0.5 × 0.5 = 0.002525`), and exact period ratio sums `U = sum(P_k * D_k / S_k)` (`ED-03`).
  - UTC-day or host-local `Date.getHours()` logic breaks household IANA midnights, DST transitions, and leap-year Period 2 (`121` days, `D10`).
  - Competing `Start` vs `Edit/Excuse` (`ED-08`) and concurrent dual-parent `Finalize` (`A12`) risk mixed conditions or duplicate awards.
- **Experiment Scope**:
  1. Implement `packages/domain/` pure TypeScript modules using exact `BigInt` scaled integers (`10^-6` micro-points) + exact rational arithmetic (`BigInt` numerator/denominator reduction) for `U` and `T(L) = 98 + 30 * (L - 10)`.
  2. Verify household IANA calendar boundaries (`c < min(s+d, h)`, `c < x` strict `<` per `ED-02`), nonexistent/ambiguous DST wall-time rejection (`ED-01`), and the `ED-13` `QUALIFIED`/`PROVISIONAL`/`OPEN`/`NONQUALIFYING_CLOSED` streak state machine (`AC-122`).
  3. Validate Postgres row-locking (`SELECT ... FOR UPDATE` / `occurrence_version` CAS) + durable idempotency table semantics (`key + payload_hash -> canonical response`).
- **Exit Evidence & Fallback**: Independent fixture-driven Vitest `CALC` suite passing all boundary cases (`B=20` matrix, `0.002525`, `NO_BUDGET`, `AC-122` deterministic streak bridge).

---

## 3. Phased Implementation Plan (`Phase 0` → `Phase 5`)

| Phase | Included Slices & Spikes | Exit Gate | Primary Focus | Target Seams | Status |
| --- | --- | --- | --- | --- | --- |
| **Phase 0** | `S0` (Part A — Harness) | `G0-harness` | S-L-P orchestration, safety hooks, `arch_check` AST rules, Codex Room (`agy` Opus 5.5 High / Carbon High fallback), `NC-1..NC-8` tests | Harness | **DONE** (`317d5b7`) |
| **Phase 1** | `S0` (Part B) + `S1` (`SPK-01..SPK-05`) | `G0`, `G1` | **Track 1A (Local — DONE)**: Workspace scaffold, pure `CALC` kernel (`SPK-05`), Worker/Postgres auth & retention spikes (`SPK-01`/`SPK-04` local). **Track 1B (Step 1 Code READY FOR DEPLOY & REAL-DEVICE TEST)**: S1 Worker/Supabase gateway, PWA harness & device matrix ready (`hw-p1b-01b`, `hw-p1b-02b`); real `iPhone 12 Pro Max` (`iOS 26.6`) & `iPad (9th generation)` (`iPadOS 18.7.8`) `G1` validation remains `PLANNED / NOT RUN` | `CALC`, `API`, `DEVICE` | **PARTIAL** (Track 1A **DONE**; Track 1B Step 1 code **READY**, `G1` `PLANNED / NOT RUN`) |
| **Phase 2** | `S2` → `S3` | `G2`, `G3` | Parent Auth, child PIN + rate limiting, session revocation, idempotency; schedules (`PERSONAL`/`COMMON`), recurrences, versioned edits, excuses, 4-month periods (`S_k`/`D_k`, `NO_BUDGET`), 28d+gap coverage | `CALC`, `API`, `DEVICE` | `PLANNED / NOT RUN` |
| **Phase 3** | `S4` → `S5` | `G4`, `G5` | Ordered child timeline, 1–5 Before/After gates, focus timer, 5-emotion reflection & midnight closure (`A04`/`A05`/`A11`); parent oldest-first review, >24h flags, immutable 6-dec awards, technical exception, single redo | `CALC`, `API`, `DEVICE` | `PLANNED / NOT RUN` |
| **Phase 4** | `S6` ∥ `S7` | `G6`, `G7` | **Mandatory `S6`**: Private media gateway, `+72h` read block & 5m/15m Storage byte purge, `+24h` orphan lock, retry telemetry. **`S7`**: Lifetime `U` & unlimited levels, 4 core badges (`100/50/50/5`), strict streak + provisional bridge, Child & Parent dashboards (`ED-14`) | `CALC`, `API`, `DEVICE` | `PLANNED / NOT RUN` |
| **Phase 5** | `S8` | `G8` | Full `AC-001–AC-122` regression, end-to-end family-day rehearsal, changed-flow re-verification on actual iPhone/iPad, secret/bundle audit, capacity report & English/Vietnamese readiness handoff | `CALC`, `API`, `DEVICE` | `PLANNED / NOT RUN` |

### Phase 1 Details — Baseline & Priority Spikes (`S0` Part B + `S1` / `G0`, `G1`)
- **Track 1A — Zero-Blocker Local Work (can start immediately)**:
  - Initialize `pnpm` monorepo (`packages/domain/`, `worker/`, `frontend/`) matching [harness/scripts/build_verifier.py](../harness/scripts/build_verifier.py) (`typecheck`, `lint`, `build`, JSON-validated Vitest).
  - Execute **`SPK-05`**: Implement pure `packages/domain/` calculators (`scoring.ts`, `periods.ts`, `calendar.ts`, `streaks.ts`, `badges.ts`) with independent `CALC` boundary fixtures.
  - Execute **`SPK-01` (local)** & **`SPK-04` (local SQL/clock)**: Draft initial Supabase SQL schema + idempotency ledger + Wrangler local tests verifying `Origin`/CSRF/session-version revocation and commit-vs-orphan state transitions.
- **Track 1B — Cloud & Real-Device Vertical Validation (`S1` / `G1`)**:
  - Provision **non-production** Cloudflare Workers + Supabase Free dev project (same-origin static assets + gateway, private `evidence` bucket with versioning disabled).
  - Deploy the **minimal fixed-task harness** (1 synthetic household, 1 photo-enabled fixture + 1 no-photo fixture, parent/child session toggle, focus timer, 1–5 upload tray, foreground sound, reconnect banner).
  - Execute **`SPK-02`**, **`SPK-03`**, **`SPK-01` (cloud CPU benchmark)**, and **`SPK-04` (private read/storage probe)** across all 4 device/browser cells (`iPhone Safari`, `iPhone PWA`, `iPad Safari`, `iPad PWA`).
- **Exit Gate (`G0` & `G1`)**: Observed iPhone/iPad evidence matrices saved (or exact blocker logged without weakening requirements); `build_verifier.py --phase 1 --strict-clean --commit <sha>` passes cleanly.

### Phase 2 Details — Identity Foundation & Scheduling/Baseline Engine (`S2` → `S3`)
- **`S2` (Persistent Identity & Service Foundation / `G2`)**:
  - Household, device enrollment & revocable device keys; Parent Supabase Auth adapter; server-side Child PIN verify + durable 5-in-15m rate limits; immediate Parent → Child privilege downgrade (`AC-001..AC-009`).
  - Command idempotency middleware (key + actor scope + payload SHA-256 + `occurrence_version` lock); single-active-attempt partial unique index per child; domain fact ledger tables.
- **`S3` (Scheduling, 4-Month Period Baselines & `COMMON` Coverage / `G3`)**:
  - Task template CRUD (`PERSONAL ×1` default, `COMMON ×2` default, `duration`, `deadline`, optional `earliest_start`, daily/weekday/one-off, inclusive `validity_start..validity_end`, `required_before_after_images`, bulk independent child assignment).
  - Scope edits (`this occurrence only` unstarted vs `from selected date onward` new schedule version) serialized against active `Start` (`ED-08`).
  - Unstarted occurrence excusing (`single` or `day batch`, explicit reason, `COMMON` last-opportunity warning).
  - Four-month periods (`Sep 1–Dec 31`, `Jan 1–Apr 30`, `May 1–Aug 31`; clipped first period from actual participation start), pre-activation `S_k` / `D_k` derivation preview, frozen baseline lock, and strict `NO_BUDGET` guard (`ED-04`, `ED-05`).
  - Advisory `COMMON` coverage engine: next 28 local dates + known future gap/expiry after schedule end dates (`ED-15`).

### Phase 3 Details — Execution Lifecycle, Reflection & Final Review (`S4` → `S5`)
- **`S4` (Execution, Reflection & Day Closure / `G4`)**:
  - Ordered daily child timeline (`upcoming` / `available` / `active` / `submitted` / `redo` / `excused` / `closed`).
  - Staged `1–5 Before` uploads + stored object verification prior to server `Start`; no-photo `Start` parity.
  - Focus screen blocking other child app navigation (retaining separate Parent auth entry), continuous countdown restored from server timestamps, foreground `50%` & `75%` cues (`ED-17`), and explicit `effective_on_time_cutoff = min(s+d, h)` vs `day_close = x`.
  - Staged `1–5 After` uploads + result claim (`FULL` / `UNFINISHED`) verified strictly `< x`; 5-choice Vietnamese emotion + mandatory reason (`raw-late` or `UNFINISHED`, `Other` free text) decoupled from execution timestamp (`A04`).
  - Authoritative midnight day closure (`A05`, `A11`): expired active `Before`-only attempts move to parental zero-handling queue with evidence retained; unstarted tasks close visibly without false pending-review noise.
- **`S5` (Final Parental Review, Exact 6-Decimal Awards & Single Redo / `G5`)**:
  - Parent review queue grouped by child/day, oldest-first pending interval since reflection completion (`> 24h` badge flag per `ED-09`).
  - Review inspection card showing Before/After + Redo evidence, raw vs effective timestamps, emotion, reasons, neutral-default participation assessment (mandatory child-readable explanation if negative), optional documented technical-lateness exception (`ED-18`), and live exact score preview (`B × E` vs `min(0.5 × B × E, 0.5 × B)` rounded/stored exact to 6 decimals per `ED-03`).
  - Atomic, idempotent finalization (`A12`) preventing concurrent/duplicate awards and prohibiting finalization while `RUNNING` or `REDO_PENDING`.
  - Single `Request redo` (`WORK_CORRECTION` vs `EVIDENCE_ONLY`, requiring completed original reflection): enforces same-original-day only for daily/weekly (`A09`), optional future date/deadline for one-offs, child-initiated redo start keeping original duration, `1–5` new redo photos (or 0 if disabled, `A19`), and fallback to accepted original evidence if redo expires (`ED-19`).

### Phase 4 Details — Unattended Retention Operations & Progression/Dashboards (`S6` ∥ `S7`)
- **`S6` (Private Retention, Orphan Cleanup & Ops / `G6` — Mandatory Branch)**:
  - Enforce read denial at exact `final_decision_at + 72h` even prior to physical deletion (`ED-12`).
  - Worker Cron (`5-minute` polling) invoking bounded Storage API deletion of committed photos & variants targeting completion on first run (`<= 15 min` SLA), persisting retry counters/errors without ever wiping non-photo history (`A20`) or deleting unresolved pending reviews.
  - Separate guarded `+24h` uncommitted intent sweeper race-safe against `Start`/`Submit`/`Redo` commit transitions (`ED-11`).
  - Storage/egress pressure indicators surfacing aged unresolved reviews and DB/Storage quota utilization (`R02`, `R04`, `F-05`).
- **`S7` (Lifetime Progression, Four Badges, Strict Streak & Dashboards / `G7`)**:
  - Normalized progress `U = sum(P_k * D_k / S_k)` with exact comparison against `0..98` and `T(L) = 98 + 30*(L-10)`, within-level ratio, lifetime continuity across Sep/Jan/May & birthdays, and 4-month historical period views (`D09`, `D10`).
  - Exactly four cumulative badges (`100 / 50 / 50 / 5`, `n × base` tier counts, one contribution per occurrence, `ED-19` Persistence rule).
  - Strict daily `COMMON` streak projection separating confirmed best/current runs from `PROVISIONAL` pending bridges and `OPEN` today, including retroactive chain recomputation on rejection and `WORK_CORRECTION` vs `EVIDENCE_ONLY` date attribution (`A13–A16`, `AC-122`).
  - Complete Child & Parent dashboards with exact `ED-14` cohort counts/denominators (`Assigned`, `Excused`, `Eligible`, `Submitted`, `Approved full`, `Accepted incomplete`, `Closed without submission`, `Completion rate`, `On-time first-attempt rate`, `Awarded points`), `Today` / `7-day` / `custom range` filters, and `"photo removed after retention"` placeholder UX.

### Phase 5 Details — Integrated Family Readiness & Handoff (`S8` / `G8`)
- End-to-end scripted family-day rehearsal + complete **122-scenario (`AC-001–AC-122`)** evidence matrix (`PASS`/`FAIL`/`BLOCKED`) across `CALC`, `API`, and real-device `DEVICE` seams.
- Re-run all changed interactive flows on both real target devices (`10yo iPhone` + `6yo iPad`) after `S4–S7` integration.
- Production-bundle hygiene audit (`vite build` + Worker bundle inspected for zero secrets/admin routes, zero SW private-photo caching), measured Free-tier capacity summary, English operator setup/recovery notes, and final Vietnamese readiness report. Production deployment and live family data population stay separate Owner decisions.

---

## 4. Setup Data & Access Prerequisites (Asked Only When Needed)

| Prerequisite | Needed For | When Required | Notes |
| --- | --- | --- | --- |
| Local `pnpm` workspace + local Postgres/Wrangler | **Phase 1 Track 1A (`SPK-05`, `SPK-01` local)** | Immediate | Zero external accounts or device hardware required |
| Authorized non-production Cloudflare Workers + Supabase Free dev project | **Phase 1 Track 1B (`S1` Cloud/HTTPS origin)** | Before `SPK-01` cloud / `SPK-02` / `SPK-04` | Keeps testing isolated from production; no paid plan assumed |
| Physical access + OS/Safari/PWA notes for 10yo iPhone & 6yo iPad | **Phase 1 Track 1B (`G1`) & Phase 5 (`G8`)** | Before closing `G1` | Synthetic test fixtures & harmless test images only |
| Real family setup (child names, avatars, PINs, DOsB, participation start, household IANA timezone, real weekly schedules) | **Phase 5 (`S8` Real Setup / Separate Release)** | Not needed until pre-launch setup | Never stored in git or test fixtures |
