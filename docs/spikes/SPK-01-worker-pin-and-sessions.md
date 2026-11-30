# SPK-01 (Local) — Worker PIN CPU Benchmark, Fail-Closed Throttling & Session Revocation

- **Packet**: `hw-p1a-03` (Phase 1 — Track 1A, local baseline)
- **Status**: Local code, SQL schema, and tests `PASSED`; **Cloud validation (`wrangler dev` / deployed Cloudflare Free Worker + live Supabase Postgres `pgcrypto`) remains `PLANNED / NOT RUN` for Track 1B**.
- **Covered Invariants**: `ARCH-002`, `ARCH-003`, `SEC-001`, `ED-06`, `ED-07`, `R12`, `F-02`, `AC-003`, `AC-113`, `AC-118`.

## 1. Local WebCrypto CPU Benchmark Results

Measured in `worker/src/__tests__/spk01-auth-and-benchmark.test.ts` calling `runPinHashBenchmark({ pbkdf2Iterations: [10_000, 50_000, 100_000], runs: 7 })` in the local Node.js WebCrypto runtime (`performance.now()` after warmup):

| Algorithm | Iterations | Runs | Min (ms) | p50 (ms) | p95 (ms) | Max (ms) | vs 10 ms Cloudflare Free CPU Limit |
|---|---:|---:|---:|---:|---:|---:|---|
| `HMAC-SHA256(pepper)` | 1 | 7 | 0.0724 | 0.1147 | 0.2808 | 0.2808 | Safe (~1–3% of 10 ms budget) |
| `PBKDF2-HMAC-SHA256` | 10,000 | 7 | 1.2497 | 1.2990 | 2.7880 | 2.7880 | Weak work factor; ~13–28% CPU |
| `PBKDF2-HMAC-SHA256` | 50,000 | 7 | 5.8706 | 6.0836 | 6.3555 | 6.3555 | Marginal (~61–64% CPU before I/O JSON) |
| `PBKDF2-HMAC-SHA256` | 100,000 | 7 | 11.5127 | 11.7130 | 12.2780 | 12.2780 | Exceeds 10 ms Cloudflare Free CPU cap |

> Note: These timings are from the local Node.js WebCrypto test runner, not deployed Cloudflare Edge hardware. Track 1B must re-measure inside deployed Cloudflare Workers Free before claiming `F-02` closed on target infrastructure.

## 2. Architecture Decision Record: PIN Hash Placement

- **Decision**: Compute `HMAC-SHA256(pin, CHILD_PIN_PEPPER)` inside the trusted Cloudflare Worker (`computePepperedPinDigest` in `worker/src/auth/pinBenchmark.ts`), then pass the peppered hex digest over RPC to trusted Postgres `verify_child_pin_with_throttle` (`supabase/migrations/20261130000001_initial_houseworks_schema.sql`), which verifies `crypt(p_peppered_pin_digest, cp.pin_hash)` (`pgcrypto` Blowfish/bcrypt) inside the same transaction as atomic throttling.
- **Rationale**:
  1. Keeps `CHILD_PIN_PEPPER` exclusively in Worker runtime secrets so a Postgres database snapshot alone cannot mount an offline 4-digit brute-force attack without the Worker pepper (`SEC-001`, `ARCH-003`).
  2. Avoids exceeding Cloudflare Free's `10 ms` CPU limit (`R12`, `F-02`) caused by high-iteration Worker-side `PBKDF2`.
  3. Performs rate-limit checking, counter incrementing, and bcrypt verification atomically in SQL (`pin_attempt_throttles` keyed by `device_profile` and `device_wide`).

## 3. Verified Local Security Contracts

Implemented in `worker/src/auth/session.ts` and `supabase/migrations/20261130000001_initial_houseworks_schema.sql`:

1. **Same-Origin Opaque Session Cookie & CSRF Defense (`ED-06`)**:
   - `buildSessionCookie` emits `hw_session=<token>; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=<sec>` and rejects control/delimiter characters.
   - `validateMutationOriginAndCsrf` validates exact `Origin` match and constant-time `X-CSRF-Token` comparison (`timingSafeEqualHex`).
2. **Fail-Closed Persistent PIN Throttling (`ED-07`, `AC-118`)**:
   - `PinThrottleController` enforces 5 failures / 15m per `(device, childProfile)` (`RATE_LIMITED_PROFILE`, 15m lock) and 10 failures / 15m across profiles on a single shared device (`RATE_LIMITED_DEVICE`, 15m lock), resetting cleanly after cooldown.
   - Store failures catch and return `{ allowed: false, reason: "THROTTLE_STORE_UNAVAILABLE" }` rather than failing open.
3. **Instant Parent -> Child Privilege Downgrade (`AC-003`, `AC-113`, `AC-118`)**:
   - `SessionManager.downgradeParentToChild` atomically bumps `sessionVersion` for the device, marks all active parent sessions on that device revoked across tabs, and mints a child-scoped session token (`role: "child"`).
   - `verifySessionToken` immediately rejects retained parent tokens from other tabs, as well as all tokens on a revoked device.
4. **Database Default-Deny Posture (`ARCH-002`)**:
   - All 15 tables enable `ROW LEVEL SECURITY` with zero permissive client policies and explicit `REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon, authenticated`.

## 4. Track 1B Remaining Verification

- Run `SPK-01` benchmark & `verify_child_pin_with_throttle` integration against non-production Cloudflare Workers Free + Supabase Postgres (`F-02`).
