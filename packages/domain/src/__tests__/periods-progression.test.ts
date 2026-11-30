import { describe, expect, it } from "vitest";
import {
  canExecuteOccurrenceInPeriod,
  computeNormalizedU,
  computeStandardPointsMicro,
  derivePeriodBaseline,
  getPeriodForLocalDate,
  levelThreshold,
  MICRO_SCALE,
  rational,
  resolveLevel,
  type PlannedScheduleForBaseline,
} from "../index.js";

describe("SPK-05 Rational progression U & unlimited levels (D09, ED-03, AC-070..AC-079, AC-121)", () => {
  it("computes exact rational U across periods without intermediate rounding (AC-070, AC-071, AC-121)", () => {
    // Period 1: B_1 = 80 (e.g., S_1 = 800, D_1 = 10), P_1 = 160 -> 2
    // Period 2: B_2 = 100 (e.g., S_2 = 1000, D_2 = 10), P_2 = 300 -> 3; U = 5
    const u = computeNormalizedU([
      {
        periodId: "P1",
        awardedPointsMicro: 160n * MICRO_SCALE,
        plannedTotalMicroS: 800n * MICRO_SCALE,
        eligibleDaysCountD: 10,
      },
      {
        periodId: "P2",
        awardedPointsMicro: 300n * MICRO_SCALE,
        plannedTotalMicroS: 1_000n * MICRO_SCALE,
        eligibleDaysCountD: 10,
      },
    ]);
    expect(u).toEqual({ num: 5n, den: 1n });

    // AC-071: delayed 40-pt award in P1 (B_1=80) yields 40/80 = 1/2, NOT 40/100
    const uDelayed = computeNormalizedU([
      {
        periodId: "P1",
        awardedPointsMicro: 40n * MICRO_SCALE,
        plannedTotalMicroS: 800n * MICRO_SCALE,
        eligibleDaysCountD: 10,
      },
    ]);
    expect(uDelayed).toEqual({ num: 1n, den: 2n });

    // AC-121: rational baseline S=400, D=7 -> B_k = 400/7; awarding 400 yields exact U = 7
    const uFraction = computeNormalizedU([
      {
        periodId: "P-FRAC",
        awardedPointsMicro: 400n * MICRO_SCALE,
        plannedTotalMicroS: 400n * MICRO_SCALE,
        eligibleDaysCountD: 7,
      },
    ]);
    expect(uFraction).toEqual({ num: 7n, den: 1n });
    expect(resolveLevel(uFraction).level).toBe(2);
  });

  it("matches every AC-076 threshold and never grants an early level via 2-decimal display rounding", () => {
    const expectedTable: Array<[number, number]> = [
      [0, 1],
      [7, 2],
      [14, 3],
      [21, 4],
      [28, 5],
      [42, 6],
      [56, 7],
      [70, 8],
      [84, 9],
      [98, 10],
      [128, 11],
      [398, 20],
      [1298, 50],
      [2798, 100],
    ];

    for (const [thresholdU, expectedLevel] of expectedTable) {
      expect(levelThreshold(expectedLevel)).toBe(BigInt(thresholdU));
      const exactRes = resolveLevel(rational(BigInt(thresholdU), 1n));
      expect(exactRes.level).toBe(expectedLevel);
      expect(exactRes.withinLevelProgress).toEqual({ num: 0n, den: 1n });

      if (thresholdU > 0) {
        // Just below threshold: displayU rounds to thresholdU.00, yet level remains expectedLevel - 1!
        const justBelow = rational(BigInt(thresholdU) * 1_000_000n - 1n, 1_000_000n);
        const belowRes = resolveLevel(justBelow);
        expect(belowRes.level).toBe(expectedLevel - 1);
        expect(belowRes.displayU).toBe(`${thresholdU}.00`);
      }
    }

    // Within-level progress exact check: U = 113 -> L10 (98), next L11 (128), (113-98)/(128-98) = 15/30 = 1/2
    const midL10 = resolveLevel(rational(113n, 1n));
    expect(midL10.level).toBe(10);
    expect(midL10.withinLevelProgress).toEqual({ num: 1n, den: 2n });
    expect(midL10.withinLevelPercentDisplay).toBe("50.00%");
  });

  it("verifies AC-077 120-day illustration and AC-078 sample day arithmetic", () => {
    // 120-day period: 80%, 100%, 150% -> U = 96 (L9), 120 (L10), 180 (L12)
    expect(resolveLevel(rational(96n, 1n)).level).toBe(9);
    expect(resolveLevel(rational(120n, 1n)).level).toBe(10);
    expect(resolveLevel(rational(180n, 1n)).level).toBe(12);

    // AC-078 sample workload: 20-pt COMMON already includes x2 (base 10 * 2)
    const age6Standard =
      4n * computeStandardPointsMicro({ basePoints: 10, categoryMultiplier: 1 }) +
      2n * computeStandardPointsMicro({ basePoints: 10, categoryMultiplier: 2 });
    expect(age6Standard).toBe(80_000_000n);
    expect((age6Standard * 15n) / 10n).toBe(120_000_000n);

    const age10Standard =
      4n * computeStandardPointsMicro({ basePoints: 10, categoryMultiplier: 1 }) +
      5n * computeStandardPointsMicro({ basePoints: 10, categoryMultiplier: 2 });
    expect(age10Standard).toBe(140_000_000n);
    expect((age10Standard * 15n) / 10n).toBe(210_000_000n);
  });
});

describe("SPK-05 4-month periods, S_k/D_k baselines & NO_BUDGET guard (D10, ED-04, ED-05)", () => {
  it("computes canonical Sep/Jan/May day counts including leap-year Period 2 (AC-079)", () => {
    const p1 = getPeriodForLocalDate("2025-10-15", "2025-09-01");
    expect(p1.periodIndex).toBe(1);
    expect(p1.eligibleDaysD).toBe(122);

    const p2NonLeap = getPeriodForLocalDate("2026-02-10", "2025-09-01");
    expect(p2NonLeap.periodIndex).toBe(2);
    expect(p2NonLeap.eligibleDaysD).toBe(120);

    const p2Leap = getPeriodForLocalDate("2028-02-29", "2025-09-01");
    expect(p2Leap.periodIndex).toBe(2);
    expect(p2Leap.eligibleDaysD).toBe(121);

    const p3 = getPeriodForLocalDate("2026-06-01", "2025-09-01");
    expect(p3.periodIndex).toBe(3);
    expect(p3.eligibleDaysD).toBe(123);
  });

  it("clips first participation period with zero prehistory and includes 0-task days in D_k (AC-073, AC-074)", () => {
    expect(() => getPeriodForLocalDate("2026-12-14", "2026-12-15")).toThrow(/precedes child participationStartDate/);

    const clipped = getPeriodForLocalDate("2026-12-20", "2026-12-15");
    expect(clipped.isClippedFirstPeriod).toBe(true);
    expect(clipped.startDate).toBe("2026-12-15");
    expect(clipped.endDate).toBe("2026-12-31");
    expect(clipped.eligibleDaysD).toBe(17);

    const baseline = derivePeriodBaseline(clipped, [
      {
        scheduleId: "sched-daily-10",
        category: "PERSONAL",
        kind: "DAILY",
        standardPointsMicro: 10_000_000n,
        validityStartDate: "2026-12-15",
        validityEndDate: "2026-12-31",
      },
    ]);
    expect(baseline.status).toBe("FROZEN_READY");
    expect(baseline.plannedTotalMicroS).toBe(170_000_000n);
    expect(baseline.eligibleDaysCountD).toBe(17);
    expect(baseline.dailyBudgetPointsRational).toEqual({ num: 10n, den: 1n });

    // AC-073: 7-day eligible window with 5 planned days at 80 and 2 at 0 -> B_k = 400/7
    const sevenDayWindow = getPeriodForLocalDate("2026-12-25", "2026-12-25");
    const weekdaysOnly: PlannedScheduleForBaseline = {
      scheduleId: "sched-5d",
      category: "COMMON",
      kind: "WEEKLY",
      weekdays: [1, 2, 3, 4, 5], // Mon..Fri in Dec 25..31, 2026: Fri 25, Mon 28, Tue 29, Wed 30, Thu 31 = 5 days
      standardPointsMicro: 80_000_000n,
      validityStartDate: "2026-12-25",
      validityEndDate: "2026-12-31",
    };
    const b7 = derivePeriodBaseline(sevenDayWindow, [weekdaysOnly]);
    expect(b7.eligibleDaysCountD).toBe(7);
    expect(b7.plannedTotalMicroS).toBe(400_000_000n);
    expect(b7.dailyBudgetPointsRational).toEqual({ num: 400n, den: 7n });
  });

  it("enforces NO_BUDGET when S_k=0 while preserving prior-period reviews/redos (ED-05, A17, AC-075)", () => {
    const priorWindow = getPeriodForLocalDate("2026-12-20", "2026-12-15");
    const priorBaseline = derivePeriodBaseline(priorWindow, [
      {
        scheduleId: "sched-old",
        category: "COMMON",
        kind: "DAILY",
        standardPointsMicro: 20_000_000n,
        validityStartDate: "2026-12-15",
        validityEndDate: "2026-12-31",
      },
    ]);
    expect(priorBaseline.status).toBe("FROZEN_READY");

    const newWindow = getPeriodForLocalDate("2027-01-01", "2026-12-15");
    const emptyBaseline = derivePeriodBaseline(newWindow, []);
    expect(emptyBaseline.status).toBe("NO_BUDGET");
    expect(emptyBaseline.plannedTotalMicroS).toBe(0n);

    // Own-period new original occurrence blocked
    const ownCheck = canExecuteOccurrenceInPeriod({
      originalPeriodBaseline: emptyBaseline,
      isPriorPeriodAction: false,
    });
    expect(ownCheck.allowed).toBe(false);
    expect(ownCheck.reason).toContain("NO_BUDGET");

    // Prior-period delayed review or one-off redo under its original positive baseline remains allowed
    const priorCheck = canExecuteOccurrenceInPeriod({
      originalPeriodBaseline: priorBaseline,
      isPriorPeriodAction: true,
    });
    expect(priorCheck.allowed).toBe(true);
  });
});
