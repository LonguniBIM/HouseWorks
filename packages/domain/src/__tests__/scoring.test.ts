import { describe, expect, it } from "vitest";
import {
  calculateAward,
  computeStandardPointsMicro,
  DEFAULT_CATEGORY_MULTIPLIERS,
  formatMicroPoints,
  parseTwoDecimalInput,
  type ParticipationLevel,
} from "../index.js";

describe("SPK-05 Exact 6-decimal scoring (D06, ED-03, ED-18, A07, A08)", () => {
  it("computes the complete normative B = 20 matrix (AC-047a..AC-047e)", () => {
    const b20 = computeStandardPointsMicro({
      basePoints: 10,
      categoryMultiplier: DEFAULT_CATEGORY_MULTIPLIERS.COMMON,
    });
    expect(b20).toBe(20_000_000n);

    const levels: readonly ParticipationLevel[] = ["NEGATIVE", "NEUTRAL", "POSITIVE"];

    // AC-047a: Full, on-time, first-attempt approval -> 10 / 20 / 30
    expect(
      levels.map((participation) =>
        formatMicroPoints(
          calculateAward({
            standardPointsMicro: b20,
            outcome: "APPROVED_FULL",
            participation,
            isRawLate: false,
            isRedo: false,
          }).awardMicro,
        ),
      ),
    ).toEqual(["10", "20", "30"]);

    // AC-047b: Approved late completion -> 5 / 10 / 10
    expect(
      levels.map((participation) =>
        formatMicroPoints(
          calculateAward({
            standardPointsMicro: b20,
            outcome: "APPROVED_FULL",
            participation,
            isRawLate: true,
            isRedo: false,
          }).awardMicro,
        ),
      ),
    ).toEqual(["5", "10", "10"]);

    // AC-047c: Approved full completion after redo -> 5 / 10 / 10
    expect(
      levels.map((participation) =>
        formatMicroPoints(
          calculateAward({
            standardPointsMicro: b20,
            outcome: "APPROVED_FULL",
            participation,
            isRawLate: false,
            isRedo: true,
          }).awardMicro,
        ),
      ),
    ).toEqual(["5", "10", "10"]);

    // AC-047d: Accepted incomplete -> 5 / 10 / 10
    expect(
      levels.map((participation) =>
        formatMicroPoints(
          calculateAward({
            standardPointsMicro: b20,
            outcome: "ACCEPTED_INCOMPLETE",
            participation,
            isRawLate: false,
            isRedo: false,
          }).awardMicro,
        ),
      ),
    ).toEqual(["5", "10", "10"]);

    // AC-047e: Rejected / final not completed -> 0 / 0 / 0
    for (const outcome of ["REJECTED", "NOT_COMPLETED"] as const) {
      expect(
        levels.map((participation) =>
          formatMicroPoints(
            calculateAward({
              standardPointsMicro: b20,
              outcome,
              participation,
              isRawLate: false,
              isRedo: false,
            }).awardMicro,
          ),
        ),
      ).toEqual(["0", "0", "0"]);
    }
  });

  it("never double-halves combined restrictions (A07, AC-048, AC-049)", () => {
    const b20 = 20_000_000n;
    const lateAndRedoPositive = calculateAward({
      standardPointsMicro: b20,
      outcome: "APPROVED_FULL",
      participation: "POSITIVE",
      isRawLate: true,
      isRedo: true,
    });
    expect(lateAndRedoPositive.awardMicro).toBe(10_000_000n);
    expect(lateAndRedoPositive.awardFormatted).toBe("10");
    expect(lateAndRedoPositive.branch).toBe("RESTRICTED");

    const lateRedoIncompleteNegative = calculateAward({
      standardPointsMicro: b20,
      outcome: "ACCEPTED_INCOMPLETE",
      participation: "NEGATIVE",
      isRawLate: true,
      isRedo: true,
    });
    expect(lateRedoIncompleteNegative.awardFormatted).toBe("5");
  });

  it("preserves exact 6-decimal precision for fractional inputs without float drift (AC-052)", () => {
    // 0.01 * 1.01 = 0.0101; restricted negative = 0.5 * 0.0101 * 0.5 = 0.002525
    const bSmall = computeStandardPointsMicro({
      basePoints: "0.01",
      categoryMultiplier: "1.01",
    });
    expect(bSmall).toBe(10_100n);
    const resSmall = calculateAward({
      standardPointsMicro: bSmall,
      outcome: "APPROVED_FULL",
      participation: "NEGATIVE",
      isRawLate: true,
      isRedo: false,
    });
    expect(resSmall.awardMicro).toBe(2_525n);
    expect(resSmall.awardFormatted).toBe("0.002525");

    // 1.01 * 1.01 = 1.0201; restricted negative = 0.255025
    const bMed = computeStandardPointsMicro({
      basePoints: 1.01,
      categoryMultiplier: 1.01,
    });
    expect(bMed).toBe(1_020_100n);
    const resMed = calculateAward({
      standardPointsMicro: bMed,
      outcome: "ACCEPTED_INCOMPLETE",
      participation: "NEGATIVE",
      isRawLate: false,
      isRedo: false,
    });
    expect(resMed.awardMicro).toBe(255_025n);
    expect(resMed.awardFormatted).toBe("0.255025");

    // Zero-base task yields 0 across all branches
    const bZero = computeStandardPointsMicro({
      basePoints: 0,
      categoryMultiplier: 2,
    });
    expect(bZero).toBe(0n);
    expect(
      calculateAward({
        standardPointsMicro: bZero,
        outcome: "APPROVED_FULL",
        participation: "POSITIVE",
        isRawLate: false,
        isRedo: false,
      }).awardMicro,
    ).toBe(0n);
  });

  it("enforces ED-18 technical-lateness exception boundaries (AC-050, AC-051)", () => {
    const b20 = 20_000_000n;

    // Removes lateness penalty on APPROVED_FULL first attempt, but keeps raw lateness & blocks On-time badge
    const excusedLate = calculateAward({
      standardPointsMicro: b20,
      outcome: "APPROVED_FULL",
      participation: "POSITIVE",
      isRawLate: true,
      isRedo: false,
      hasTechnicalLatenessException: true,
      technicalExceptionReason: "Wi-Fi router restarted during After photo upload",
    });
    expect(excusedLate.awardFormatted).toBe("30");
    expect(excusedLate.branch).toBe("UNRESTRICTED");
    expect(excusedLate.technicalExceptionApplied).toBe(true);
    expect(excusedLate.effectiveLateForScoring).toBe(false);
    expect(excusedLate.isRawLate).toBe(true);
    expect(excusedLate.onTimeFirstAttemptBadgeEligible).toBe(false);

    // Cannot remove redo restriction (AC-051)
    const lateWithRedo = calculateAward({
      standardPointsMicro: b20,
      outcome: "APPROVED_FULL",
      participation: "POSITIVE",
      isRawLate: true,
      isRedo: true,
      hasTechnicalLatenessException: true,
      technicalExceptionReason: "Upload lag during original attempt",
    });
    expect(lateWithRedo.awardFormatted).toBe("10");
    expect(lateWithRedo.branch).toBe("RESTRICTED");

    // Cannot remove accepted-incomplete restriction (AC-051)
    const lateIncomplete = calculateAward({
      standardPointsMicro: b20,
      outcome: "ACCEPTED_INCOMPLETE",
      participation: "POSITIVE",
      isRawLate: true,
      isRedo: false,
      hasTechnicalLatenessException: true,
      technicalExceptionReason: "Upload lag",
    });
    expect(lateIncomplete.awardFormatted).toBe("10");
    expect(lateIncomplete.branch).toBe("RESTRICTED");

    // Requires documented reason
    expect(() =>
      calculateAward({
        standardPointsMicro: b20,
        outcome: "APPROVED_FULL",
        participation: "NEUTRAL",
        isRawLate: true,
        isRedo: false,
        hasTechnicalLatenessException: true,
        technicalExceptionReason: "   ",
      }),
    ).toThrow(/technicalExceptionReason/);
  });

  it("rejects >2 decimal inputs, negative, non-finite, and zero multipliers (AC-052)", () => {
    expect(() => parseTwoDecimalInput("1.234", { allowZero: true })).toThrow(/at most 2 fractional digits/);
    expect(() => parseTwoDecimalInput(-1, { allowZero: true })).toThrow(/non-negative/);
    expect(() => parseTwoDecimalInput(Number.NaN, { allowZero: true })).toThrow(/finite/);
    expect(() => parseTwoDecimalInput(Number.POSITIVE_INFINITY, { allowZero: true })).toThrow(/finite/);
    expect(() => parseTwoDecimalInput(0, { allowZero: false })).toThrow(/strictly positive/);
  });
});
