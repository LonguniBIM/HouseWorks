# Spike Report: `SPK-05` — Pure Domain `CALC` Kernel & IANA/DST Calendar

- **Status**: **COMPLETED (100% Local)**
- **Target Slice / Gate**: `S0` / `S2` (`ED-01`–`ED-05`, `ED-13`–`ED-15`, `ED-18`, `ED-19`, `A03`–`A08`, `A13`–`A18`)
- **Package**: `packages/domain/` (pure ES2022 TypeScript; zero React, DOM, Worker, Supabase, `fetch`, or naive wall-clock Date getters per `ARCH-001` & `ARCH-002`).

## 1. Design Choices & Exact Arithmetic Guarantees

1. **Exact 6-Decimal Points (`decimal.ts`, `scoring.ts`)**:
   - Configurable inputs (`basePoints`, `categoryMultiplier`) are parsed strictly as strings/finite numbers with at most 2 fractional digits into `BigInt` `MicroPoints` (`10^-6` scale).
   - Because `B` has at most 4 fractional digits and `0.5 * E` has at most 2 fractional digits (`0.25`, `0.5`, `0.75`), every approved award (`B * E` and `min(0.5 * B * E, 0.5 * B)`) has an exact `10^-6` integer representation with zero division remainder (`multiplyMicroExact` fails closed on non-exact remainders).
   - Technical-lateness exceptions (`ED-18`) clear the scoring lateness flag on `APPROVED_FULL` occurrences only (requiring a documented reason), while keeping `isRawLate = true` and `onTimeFirstAttemptBadgeEligible = false`, and never overriding `isRedo` or `ACCEPTED_INCOMPLETE` restrictions.

2. **Exact Rational Progression & Unlimited Levels (`progression.ts`, `periods.ts`)**:
   - Normalized lifetime progress `U = sum(P_k * D_k / S_k)` is maintained as a reduced `BigInt` `Rational` (`{ num, den }`) with zero intermediate rounding (`ED-03`, `AC-121`).
   - Level resolution compares exact rationals against `L1..L10` (`0, 7, 14, 21, 28, 42, 56, 70, 84, 98`) and `T(L) = 98 + 30 * (L - 10)` for `L >= 10`. Display rounding (`formatRationalTwoDecimals`) is decoupled from threshold checks so `U = 98 - 10^-6` displays `"98.00"` yet stays Level 9.
   - Four-month periods (`Sep 1–Dec 31`, `Jan 1–Apr 30` leap-aware, `May 1–Aug 31`) clip the first participation period to `participationStartDate` with zero prehistory (`AC-074`) and yield explicit `NO_BUDGET` when `S_k = 0`, blocking new own-period original starts while preserving prior-period reviews/one-off redos under their original positive baselines (`ED-05`, `A17`).

3. **Household IANA Calendar & Strict `<` Cutoffs (`calendar.ts`)**:
   - Uses `Intl.DateTimeFormat(..., { timeZone })` exclusively to convert UTC millisecond instants and resolve `[midnight, nextMidnight)` windows (verified 23h spring-forward and 25h fall-back days in `America/New_York`, plus 00:00 midnight-DST transitions in `America/Santiago`).
   - Explicitly throws `NONEXISTENT_WALL_TIME` on spring-forward gaps and `AMBIGUOUS_WALL_TIME` on fall-back overlaps unless disambiguated (`ED-01`, `AC-117`), while `resolveDayStartUtcMs` advances past nonexistent `00:00` local midnights cleanly.
   - Enforces strict `<` (`c < min(s + d, h)` and `c < x`) so exact cutoff equality is marked late / rejected (`ED-02`, `AC-116`).

4. **Four Badges, Strict Daily Streak & Coverage (`badges.ts`, `streaks.ts`, `coverage.ts`, `metrics.ts`)**:
   - Four cumulative badges (`100 / 50 / 50 / 5`, `n * base`, single occurrence count, `ED-19` Persistence rule), failing closed on conflicting duplicate facts.
   - Daily `COMMON` streak follows strict `QUALIFIED > PROVISIONAL > OPEN / NONQUALIFYING_CLOSED` precedence (`ED-13`), separates provisional bridges from confirmed runs (`AC-122`), handles `WORK_CORRECTION` vs `EVIDENCE_ONLY` date attribution (`A16`), surfaces unresolved `WORK_CORRECTION` attribution without promising two days (`ED-13`), and recomputes chains on rejection (`AC-096`).
   - `evaluateCommonCoverage` checks 28 local dates plus interval-breakpoint future gaps/expiries across arbitrary validity horizons (`ED-15`, `A18`, `AC-099`), reporting `gapRestoredLater` strictly when a later recurring rule covers the gap weekday, and `computeDashboardMetrics` preserves exact `ED-14` denominators with `"N/A"` on empty denominators.

## 2. Verification Summary

- Verified via `packages/domain/src/__tests__/scoring.test.ts`, `periods-progression.test.ts`, and `calendar-badges-streaks.test.ts` (all passing under Vitest, `tsc --noEmit`, `eslint`, `arch_check.py`, and frozen `build_verifier.py`).
-Note: DB-level row locking (`SELECT ... FOR UPDATE`) and idempotency ledger enforcement are verified in `SPK-01` / `SPK-04` (`hw-p1a-03`).
