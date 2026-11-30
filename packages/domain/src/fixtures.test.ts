import { describe, expect, it } from "vitest";
import {
  FixedClock,
  SYNTHETIC_BASELINE_EPOCH_MS,
  SYNTHETIC_CHILD_PROFILES,
  SYNTHETIC_HOUSEHOLD,
  SYNTHETIC_MEDIA_FIXTURES,
} from "./index.js";

describe("FixedClock", () => {
  it("tracks deterministic millisecond timestamps and advances monotonically", () => {
    const clock = new FixedClock(SYNTHETIC_BASELINE_EPOCH_MS);
    expect(clock.nowMs()).toBe(Date.UTC(2026, 8, 15, 1, 0, 0, 0));

    const advanced = clock.advanceMs(90_000);
    expect(advanced).toBe(SYNTHETIC_BASELINE_EPOCH_MS + 90_000);
    expect(clock.nowMs()).toBe(SYNTHETIC_BASELINE_EPOCH_MS + 90_000);

    clock.setNowMs(SYNTHETIC_BASELINE_EPOCH_MS + 3_600_000);
    expect(clock.nowMs()).toBe(SYNTHETIC_BASELINE_EPOCH_MS + 3_600_000);
  });

  it("rejects negative advance deltas and non-integer timestamps", () => {
    const clock = new FixedClock(1_000);
    expect(() => clock.advanceMs(-1)).toThrow(/non-negative integer/);
    expect(() => clock.setNowMs(1.5)).toThrow(/integer timestamp/);
    expect(() => new FixedClock(Number.NaN)).toThrow(/integer millisecond/);
  });
});

describe("Synthetic fixtures isolation", () => {
  it("marks household, two independent child profiles, and media as non-production fixtures", () => {
    expect(SYNTHETIC_HOUSEHOLD.isSyntheticFixture).toBe(true);
    expect(SYNTHETIC_HOUSEHOLD.ianaTimezone).toBe("America/New_York");
    expect(SYNTHETIC_CHILD_PROFILES).toHaveLength(2);

    const [sixYo, tenYo] = SYNTHETIC_CHILD_PROFILES;
    expect(sixYo.isSyntheticFixture).toBe(true);
    expect(tenYo.isSyntheticFixture).toBe(true);
    expect(sixYo.childProfileId).not.toBe(tenYo.childProfileId);
    expect(sixYo.targetDeviceClass).toBe("ipad");
    expect(tenYo.targetDeviceClass).toBe("iphone");
    expect(sixYo.householdId).toBe(SYNTHETIC_HOUSEHOLD.householdId);
    expect(tenYo.householdId).toBe(SYNTHETIC_HOUSEHOLD.householdId);
  });

  it("provides bounded non-sensitive synthetic media metadata", () => {
    expect(SYNTHETIC_MEDIA_FIXTURES).toHaveLength(2);
    for (const item of SYNTHETIC_MEDIA_FIXTURES) {
      expect(item.isSyntheticMedia).toBe(true);
      expect(item.byteSize).toBeGreaterThan(0);
      expect(item.byteSize).toBeLessThan(1_000_000);
      expect(item.sha256Hex).toMatch(/^[0-9a-f]{64}$/);
    }
  });
});
