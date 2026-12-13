# S1 Vertical Validation & Real-Device Matrix (`SPK-01`, `SPK-02`, `SPK-03`, `SPK-04`, `G1`)

- **Worker Service**: `houseworks-dev` (`APP_MODE = "s1-nonprod"`, subdomain `https://houseworks-dev.dklong2308.workers.dev`)
- **Database / Private Storage**: Supabase non-prod (`houseworks-evidence-private`, `public: false`)
- **Overall Track 1B Status**: **CODE READY / PENDING STEP 2 DEPLOY & STEP 3 REAL-DEVICE RUN**

---

## 1. Pre-Registered Target Apple Hardware

| Target Device | OS / Runtime | Role / Primary Scenarios | Status |
| --- | --- | --- | --- |
| **`iPhone 12 Pro Max`** (`Long's iPhone`) | **`iOS 26.6`** (Safari & Standalone Home-Screen PWA) | Parent login, Child PIN switch (`min_1`, `min_2`), 1..5 camera capture (`capture="environment"`), foreground timer, background cue suppression | `PLANNED / NOT RUN` |
| **`iPad (9th generation)`** (`iPad`) | **`iPadOS 18.7.8`** (Safari & Standalone Home-Screen PWA) | Shared tablet Parent -> Child downgrade, multi-tab session revocation (`401`), offline draft metadata recovery, Finalize & `+72h`/`override >= 60s` purge read `410` | `PLANNED / NOT RUN` |

---

## 2. Step 2 Deployment & Seed Prerequisites (Execute After Track 1B Step 1 Merge)

### 2.1 Apply Supabase Migrations (`supabase/migrations/`)
Apply both SQL migrations to the non-prod Supabase project via **Supabase Dashboard -> SQL Editor** (or CLI):
1. `supabase/migrations/20261130000001_initial_houseworks_schema.sql`
2. `supabase/migrations/20261213000001_s1_commit_final_guard.sql`

### 2.2 Seed Non-Prod Synthetic Parent & Child PIN Rows in Supabase SQL Editor
Create a non-prod Supabase Auth Parent user in **Authentication -> Users** (record its `<PARENT_AUTH_UUID>` and `<PARENT_EMAIL>`), generate strong random secrets locally (do **NOT** commit secrets):
- `<CHILD_PIN_PEPPER>`: 32+ hex bytes
- `<APP_SESSION_SECRET>`: 32+ hex bytes
- `<DEV_TEST_PIN>`: operator-chosen non-prod PIN (kept offline / never committed to source or bundle)
- `<PEPPERSHA256>` = lowercase hex of **`HMAC-SHA256(key = CHILD_PIN_PEPPER, data = DEV_TEST_PIN)`** (matching `computePepperedPinDigest(DEV_TEST_PIN, CHILD_PIN_PEPPER)` in `worker/src/auth/pinBenchmark.ts`; can be generated directly in Postgres via `encode(extensions.hmac('<DEV_TEST_PIN>', '<CHILD_PIN_PEPPER>', 'sha256'), 'hex')`).

Run in Supabase SQL Editor (using the exact `SYNTHETIC_HOUSEHOLD` and `SYNTHETIC_CHILD_PROFILES` UUIDs from `packages/domain/src/fixtures.ts`):
```sql
INSERT INTO households (id, name, iana_timezone)
VALUES ('00000000-0000-4000-8000-000000000101', 'HouseWorks S1 Non-Prod', 'Asia/Ho_Chi_Minh')
ON CONFLICT (id) DO NOTHING;

INSERT INTO household_parents (household_id, parent_user_id, parent_email)
VALUES ('00000000-0000-4000-8000-000000000101', '<PARENT_AUTH_UUID>', '<PARENT_EMAIL>')
ON CONFLICT (household_id, parent_user_id) DO UPDATE SET parent_email = EXCLUDED.parent_email;

INSERT INTO s1_child_pins (child_profile_id, household_id, pin_hash)
VALUES
  (
    '00000000-0000-4000-8000-000000000201',
    '00000000-0000-4000-8000-000000000101',
    extensions.crypt(encode(extensions.hmac('<DEV_TEST_PIN>', '<CHILD_PIN_PEPPER>', 'sha256'), 'hex'), extensions.gen_salt('bf', 8))
  ),
  (
    '00000000-0000-4000-8000-000000000202',
    '00000000-0000-4000-8000-000000000101',
    extensions.crypt(encode(extensions.hmac('<DEV_TEST_PIN>', '<CHILD_PIN_PEPPER>', 'sha256'), 'hex'), extensions.gen_salt('bf', 8))
  )
ON CONFLICT (child_profile_id) DO UPDATE SET pin_hash = EXCLUDED.pin_hash;
```

### 2.3 Upload Cloudflare Worker Secrets & Deploy `houseworks-dev`
Run from repo root (`D:\01_DCMvn\Workspace\HouseWorks`):
```powershell
npx wrangler secret put SUPABASE_URL --config worker/wrangler.toml
npx wrangler secret put SUPABASE_ANON_KEY --config worker/wrangler.toml
npx wrangler secret put SUPABASE_SERVICE_ROLE_KEY --config worker/wrangler.toml
npx wrangler secret put APP_SESSION_SECRET --config worker/wrangler.toml
npx wrangler secret put CHILD_PIN_PEPPER --config worker/wrangler.toml

pnpm --dir frontend build
npx wrangler deploy --config worker/wrangler.toml
```

---

## 3. Real-Device Validation Matrix (`PLANNED / NOT RUN`)

> **Honesty Rule**: Keep every cell below `PLANNED / NOT RUN` until verified live on `iPhone 12 Pro Max` (`iOS 26.6`) and `iPad (9th generation)` (`iPadOS 18.7.8`) against `https://houseworks-dev.dklong2308.workers.dev`.

| Check ID & Criterion | `iPhone 12 Pro Max` (`iOS 26.6`) — Safari | `iPhone 12 Pro Max` (`iOS 26.6`) — Standalone PWA | `iPad (9th generation)` (`iPadOS 18.7.8`) — Safari | `iPad (9th generation)` (`iPadOS 18.7.8`) — Standalone PWA |
| --- | --- | --- | --- | --- |
| **F-02 / `SPK-01` Auth & Downgrade**: Parent login (`POST /api/s1/auth/parent-login`), Child PIN switch (`POST /api/s1/auth/switch-child`), stale parent tab gets `401`, PIN benchmark p95 `< 10 ms` | `PLANNED / NOT RUN` | `PLANNED / NOT RUN` | `PLANNED / NOT RUN` | `PLANNED / NOT RUN` |
| **F-01 / `SPK-02` Camera & 1..5 Tray**: `capture="environment"` camera photo + compression `<= 1600px`, `HEIC` fallback safe, `0`/`6` blocked, offline draft metadata survives reload without secrets | `PLANNED / NOT RUN` | `PLANNED / NOT RUN` | `PLANNED / NOT RUN` | `PLANNED / NOT RUN` |
| **F-03 / `SPK-03` Timer & Cues**: Server `/api/s1/time` offset handles skewed device clock, WebAudio chime unlocked on tap plays `50%`/`75%` foreground-only, zero burst replay after lock/background | `PLANNED / NOT RUN` | `PLANNED / NOT RUN` | `PLANNED / NOT RUN` | `PLANNED / NOT RUN` |
| **F-04 / F-05 / `SPK-04` Finalize & Purge**: Finalize returns `FINALIZED` & exact `20.000000` award, `GET /api/evidence/:id` has `Cache-Control: private, no-store`, purge past `photoDueAtMs` (60s override) returns `410` | `PLANNED / NOT RUN` | `PLANNED / NOT RUN` | `PLANNED / NOT RUN` | `PLANNED / NOT RUN` |

---

## 4. Captured Real-Device Telemetry Notes (`Pending Step 3`)
- `iPhone 12 Pro Max` (`iOS 26.6`): _Awaiting live execution._
- `iPad (9th generation)` (`iPadOS 18.7.8`): _Awaiting live execution._
