import { describe, expect, it } from "vitest";
import { SYNTHETIC_CHILD_PROFILES, SYNTHETIC_HOUSEHOLD } from "@houseworks/domain";
import {
  buildSessionCookie,
  InMemoryPinThrottleStore,
  PinThrottleController,
  SessionManager,
  validateMutationOriginAndCsrf,
  type PinThrottleStore,
} from "../auth/session.js";
import {
  computePepperedPinDigest,
  runPinHashBenchmark,
  timingSafeEqualHex,
} from "../auth/pinBenchmark.js";

const TEST_PEPPER = "nonprod-synthetic-pepper-32bytes-seed";
const BASE_NOW_MS = 1_796_040_000_000; // 2026-11-30T12:00:00Z

describe("SPK-01 Local: Worker PIN WebCrypto CPU benchmark", () => {
  it("measures HMAC-SHA256(pepper) well under Cloudflare 10 ms CPU limit vs PBKDF2", async () => {
    const stats = await runPinHashBenchmark({
      pbkdf2Iterations: [10_000, 50_000, 100_000],
      runs: 7,
    });

    console.info("[SPK-01 Benchmark]", JSON.stringify(stats));

    expect(stats).toHaveLength(4);
    const hmac = stats[0]!;
    expect(hmac.algorithm).toBe("HMAC-SHA256(pepper)");
    expect(hmac.p95Ms).toBeLessThan(5);

    for (const pbkdf2Stat of stats.slice(1)) {
      expect(pbkdf2Stat.algorithm).toBe("PBKDF2-HMAC-SHA256");
      expect(pbkdf2Stat.runs).toBe(7);
      expect(pbkdf2Stat.p50Ms).toBeGreaterThanOrEqual(0);
    }
  });

  it("computes deterministic peppered digests and rejects invalid PINs without leaking PIN text", async () => {
    const digestA = await computePepperedPinDigest("0426", TEST_PEPPER);
    const digestB = await computePepperedPinDigest("0426", TEST_PEPPER);
    const digestOther = await computePepperedPinDigest("1357", TEST_PEPPER);

    expect(digestA).toHaveLength(64);
    expect(digestA).toBe(digestB);
    expect(digestA).not.toBe(digestOther);
    expect(timingSafeEqualHex(digestA, digestB)).toBe(true);
    expect(timingSafeEqualHex(digestA, digestOther)).toBe(false);

    let thrownMessage = "";
    try {
      await computePepperedPinDigest("98ab", TEST_PEPPER);
    } catch (err) {
      thrownMessage = err instanceof Error ? err.message : String(err);
    }
    expect(thrownMessage).toBe("Child PIN must be exactly 4 ASCII digits");
    expect(thrownMessage).not.toContain("98ab");
  });
});

describe("SPK-01 Local: Cookie security, Origin/CSRF check, fail-closed PIN throttle, and Session Downgrade", () => {
  it("builds strict HttpOnly/Secure/SameSite=Strict session cookies and enforces Origin + X-CSRF-Token", () => {
    const cookie = buildSessionCookie("opaque-session-token-1234", 43_200);
    expect(cookie).toBe(
      "hw_session=opaque-session-token-1234; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=43200",
    );
    expect(() => buildSessionCookie("bad\rtoken", 60)).toThrow();

    const expectedOrigin = "https://houseworks.example";
    const csrfToken = "abcdef1234567890abcdef12";

    const validReq = new Request("https://houseworks.example/api/tasks/start", {
      method: "POST",
      headers: {
        Origin: expectedOrigin,
        "X-CSRF-Token": csrfToken,
      },
    });
    expect(
      validateMutationOriginAndCsrf({ request: validReq, expectedOrigin, sessionCsrfToken: csrfToken }),
    ).toEqual({ ok: true });

    const crossOriginReq = new Request("https://houseworks.example/api/tasks/start", {
      method: "POST",
      headers: {
        Origin: "https://attacker.example",
        "X-CSRF-Token": csrfToken,
      },
    });
    expect(
      validateMutationOriginAndCsrf({ request: crossOriginReq, expectedOrigin, sessionCsrfToken: csrfToken }),
    ).toEqual({ ok: false, reason: "ORIGIN_MISMATCH" });

    const missingCsrfReq = new Request("https://houseworks.example/api/tasks/start", {
      method: "POST",
      headers: {
        Origin: expectedOrigin,
      },
    });
    expect(
      validateMutationOriginAndCsrf({ request: missingCsrfReq, expectedOrigin, sessionCsrfToken: csrfToken }),
    ).toEqual({ ok: false, reason: "CSRF_TOKEN_INVALID" });
  });

  it("enforces ED-07 profile 5-failure lock, device-wide 10-failure lock, 15m expiry, and fail-closed on store errors", async () => {
    let nowMs = BASE_NOW_MS;
    const clock = { nowMs: () => nowMs };
    const store = new InMemoryPinThrottleStore();
    const controller = new PinThrottleController(store, clock);

    const deviceId = "dev-shared-ipad-01";
    const childA = SYNTHETIC_CHILD_PROFILES[0].childProfileId;
    const childB = SYNTHETIC_CHILD_PROFILES[1].childProfileId;

    // 4 bad guesses still return OK (failureCount < 5), 5th triggers 15m profile lock
    for (let attempt = 1; attempt <= 4; attempt += 1) {
      const dec = await controller.checkAndRecordAttempt({
        deviceEnrollmentId: deviceId,
        childProfileId: childA,
        pinMatched: false,
      });
      expect(dec).toEqual({ allowed: true, lockedUntilMs: null, reason: "OK" });
    }

    const fifth = await controller.checkAndRecordAttempt({
      deviceEnrollmentId: deviceId,
      childProfileId: childA,
      pinMatched: false,
    });
    expect(fifth.allowed).toBe(false);
    expect(fifth.reason).toBe("RATE_LIMITED_PROFILE");
    expect(fifth.lockedUntilMs).toBe(BASE_NOW_MS + 900_000);

    // Locked even if the real PIN is entered before 15m elapses
    const blockedValidPin = await controller.checkAndRecordAttempt({
      deviceEnrollmentId: deviceId,
      childProfileId: childA,
      pinMatched: true,
    });
    expect(blockedValidPin.allowed).toBe(false);
    expect(blockedValidPin.reason).toBe("RATE_LIMITED_PROFILE");

    // Cross-profile cycling across childB (4x) and childC (1x) reaches 10 total device failures -> RATE_LIMITED_DEVICE
    for (let attempt = 6; attempt <= 9; attempt += 1) {
      const dec = await controller.checkAndRecordAttempt({
        deviceEnrollmentId: deviceId,
        childProfileId: childB,
        pinMatched: false,
      });
      expect(dec).toEqual({ allowed: true, lockedUntilMs: null, reason: "OK" });
    }
    const tenth = await controller.checkAndRecordAttempt({
      deviceEnrollmentId: deviceId,
      childProfileId: "child-synthetic-03",
      pinMatched: false,
    });
    expect(tenth.allowed).toBe(false);
    expect(tenth.reason).toBe("RATE_LIMITED_DEVICE");
    expect(tenth.lockedUntilMs).toBe(BASE_NOW_MS + 900_000);

    // Even a fresh child profile with valid PIN is now blocked device-wide
    const freshProfileBlocked = await controller.checkAndRecordAttempt({
      deviceEnrollmentId: deviceId,
      childProfileId: childB,
      pinMatched: true,
    });
    expect(freshProfileBlocked.allowed).toBe(false);
    expect(freshProfileBlocked.reason).toBe("RATE_LIMITED_DEVICE");

    // Advance clock past 15 minutes -> lock resets cleanly
    nowMs = BASE_NOW_MS + 900_001;
    const afterCooldown = await controller.checkAndRecordAttempt({
      deviceEnrollmentId: deviceId,
      childProfileId: childA,
      pinMatched: true,
    });
    expect(afterCooldown).toEqual({ allowed: true, lockedUntilMs: null, reason: "OK" });

    // Failing throttle persistence must fail closed (ED-07)
    const failingStore: PinThrottleStore = {
      async getRecord() {
        throw new Error("DB connection timeout");
      },
      async saveRecord() {
        throw new Error("DB connection timeout");
      },
    };
    const failClosedController = new PinThrottleController(failingStore, clock);
    const unavailable = await failClosedController.checkAndRecordAttempt({
      deviceEnrollmentId: deviceId,
      childProfileId: childA,
      pinMatched: true,
    });
    expect(unavailable).toEqual({
      allowed: false,
      lockedUntilMs: null,
      reason: "THROTTLE_STORE_UNAVAILABLE",
    });
  });

  it("revokes all parent tokens via session_version bump on Parent->Child downgrade and on device revocation (AC-003, AC-113)", async () => {
    const nowMs = BASE_NOW_MS;
    const manager = new SessionManager({ nowMs: () => nowMs });
    const deviceId = "dev-family-ipad-01";
    const childA = SYNTHETIC_CHILD_PROFILES[0].childProfileId;

    manager.registerDevice({
      deviceEnrollmentId: deviceId,
      householdId: SYNTHETIC_HOUSEHOLD.householdId,
      revokedAtMs: null,
    });

    const parentTab1 = await manager.issueParentSession({
      householdId: SYNTHETIC_HOUSEHOLD.householdId,
      deviceEnrollmentId: deviceId,
      parentUserId: "parent-01",
    });
    const parentTab2 = await manager.issueParentSession({
      householdId: SYNTHETIC_HOUSEHOLD.householdId,
      deviceEnrollmentId: deviceId,
      parentUserId: "parent-01",
    });

    expect((await manager.verifySessionToken(parentTab1.token))?.role).toBe("parent");
    expect((await manager.verifySessionToken(parentTab2.token))?.role).toBe("parent");

    const downgraded = await manager.downgradeParentToChild({
      parentToken: parentTab1.token,
      childProfileId: childA,
    });

    expect(downgraded.newSessionVersion).toBe(2);
    expect(downgraded.childSession.role).toBe("child");
    expect(downgraded.childSession.childProfileId).toBe(childA);
    expect(downgraded.childSession.parentUserId).toBeNull();

    // Both retained parent tabs are immediately invalid after session_version bump
    expect(await manager.verifySessionToken(parentTab1.token)).toBeNull();
    expect(await manager.verifySessionToken(parentTab2.token)).toBeNull();

    // Fresh child token verifies cleanly until device is revoked
    const verifiedChild = await manager.verifySessionToken(downgraded.childToken);
    expect(verifiedChild?.role).toBe("child");
    expect(verifiedChild?.sessionVersion).toBe(2);

    manager.revokeDevice(deviceId);
    expect(manager.getDeviceSessionVersion(deviceId)).toBe(3);
    expect(await manager.verifySessionToken(downgraded.childToken)).toBeNull();
  });
});
