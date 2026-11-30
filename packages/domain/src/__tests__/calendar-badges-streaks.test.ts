import { describe, expect, it } from "vitest";
import {
  CalendarWallTimeError,
  computeBadges,
  computeCommonStreak,
  computeDashboardMetrics,
  evaluateAttemptTiming,
  evaluateCommonCoverage,
  getLocalDayWindow,
  MICRO_SCALE,
  resolveLocalWallTimeToUtcMs,
  toLocalDate,
  type BadgeCandidateOccurrence,
  type DashboardOccurrenceFact,
  type StreakOccurrenceFact,
} from "../index.js";

describe("SPK-05 Household IANA DST calendar & strict < cutoffs (ED-01, ED-02, AC-116, AC-117)", () => {
  const nyZone = "America/New_York";

  it("rejects nonexistent spring-forward and ambiguous fall-back wall times and measures 23h/25h days", () => {
    // 2026-03-08 02:30:00 does not exist in America/New_York
    expect(() =>
      resolveLocalWallTimeToUtcMs("2026-03-08", "02:30:00", nyZone),
    ).toThrow(CalendarWallTimeError);
    try {
      resolveLocalWallTimeToUtcMs("2026-03-08", "02:30:00", nyZone);
    } catch (err) {
      expect((err as CalendarWallTimeError).code).toBe("NONEXISTENT_WALL_TIME");
    }

    // 2026-11-01 01:30:00 occurs twice unless disambiguated
    try {
      resolveLocalWallTimeToUtcMs("2026-11-01", "01:30:00", nyZone);
      throw new Error("Expected AMBIGUOUS_WALL_TIME");
    } catch (err) {
      expect((err as CalendarWallTimeError).code).toBe("AMBIGUOUS_WALL_TIME");
    }
    const earlier = resolveLocalWallTimeToUtcMs("2026-11-01", "01:30:00", nyZone, "earlier");
    const later = resolveLocalWallTimeToUtcMs("2026-11-01", "01:30:00", nyZone, "later");
    expect(later - earlier).toBe(3_600_000);

    // Day windows: 23h on spring-forward, 25h on fall-back, 24h normal
    const springDay = getLocalDayWindow("2026-03-08", nyZone);
    expect(springDay.durationMs).toBe(23 * 3_600_000);
    const fallDay = getLocalDayWindow("2026-11-01", nyZone);
    expect(fallDay.durationMs).toBe(25 * 3_600_000);

    // UTC instant near midnight resolves to NY local date, independent of host UTC date
    const utc2026Sep15_0200 = Date.UTC(2026, 8, 15, 2, 0, 0, 0); // 22:00 EDT on 2026-09-14
    expect(toLocalDate(utc2026Sep15_0200, nyZone)).toBe("2026-09-14");
  });

  it("enforces strict < for effective on-time boundary min(s+d, h) and day close x (A03, A05, AC-116)", () => {
    const startMs = Date.UTC(2026, 8, 15, 21, 45, 0); // 17:45 EDT
    const durationMs = 30 * 60_000; // s + d = 18:15 EDT
    const deadlineMs = Date.UTC(2026, 8, 15, 22, 0, 0); // h = 18:00 EDT (earlier!)
    const dayCloseMs = Date.UTC(2026, 8, 16, 4, 0, 0); // 00:00 EDT next day

    // Strictly before min(s+d, h) -> timely
    const oneMsEarly = evaluateAttemptTiming({
      startMs,
      durationMs,
      deadlineMs,
      dayCloseMs,
      completionMs: deadlineMs - 1,
    });
    expect(oneMsEarly.effectiveOnTimeCutoffMs).toBe(deadlineMs);
    expect(oneMsEarly.isTimely).toBe(true);
    expect(oneMsEarly.isWithinExecutionDay).toBe(true);

    // Equality at deadline is late (strict <)
    const exactDeadline = evaluateAttemptTiming({
      startMs,
      durationMs,
      deadlineMs,
      dayCloseMs,
      completionMs: deadlineMs,
    });
    expect(exactDeadline.isTimely).toBe(false);
    expect(exactDeadline.isWithinExecutionDay).toBe(true);

    // Equality at day close is rejected (strict <)
    const exactDayClose = evaluateAttemptTiming({
      startMs,
      durationMs,
      deadlineMs,
      dayCloseMs,
      completionMs: dayCloseMs,
    });
    expect(exactDayClose.isWithinExecutionDay).toBe(false);
  });
});

describe("SPK-05 Core 4 badges (D11, ED-18, ED-19, AC-080..AC-085)", () => {
  it("computes cumulative n*base tiers, single occurrence credit, and Persistence rules", () => {
    const occurrences: BadgeCandidateOccurrence[] = [];

    // 100 Diligence: 50 on-time PERSONAL + 50 COMMON (5 of which are accepted EVIDENCE_ONLY/WORK_CORRECTION redos, 45 on-time)
    for (let i = 1; i <= 50; i += 1) {
      occurrences.push({
        occurrenceId: `pers-${i}`,
        category: "PERSONAL",
        finalOutcome: "APPROVED_FULL",
        isRawOnTime: true,
        hasRedoRequested: false,
        hasAcceptedRedo: false,
      });
    }
    for (let i = 1; i <= 45; i += 1) {
      occurrences.push({
        occurrenceId: `comm-ot-${i}`,
        category: "COMMON",
        finalOutcome: "APPROVED_FULL",
        isRawOnTime: true,
        hasRedoRequested: false,
        hasAcceptedRedo: false,
      });
    }
    for (let i = 1; i <= 5; i += 1) {
      occurrences.push({
        occurrenceId: `comm-redo-${i}`,
        category: "COMMON",
        finalOutcome: "APPROVED_FULL",
        isRawOnTime: false,
        hasRedoRequested: true,
        hasAcceptedRedo: true,
      });
    }

    // Add duplicate occurrenceId (must not double-count), accepted incomplete (excluded),
    // and requested-but-failed redo (excluded from Persistence)
    occurrences.push(
      {
        occurrenceId: "comm-redo-1",
        category: "COMMON",
        finalOutcome: "APPROVED_FULL",
        isRawOnTime: false,
        hasRedoRequested: true,
        hasAcceptedRedo: true,
      },
      {
        occurrenceId: "incomplete-1",
        category: "COMMON",
        finalOutcome: "ACCEPTED_INCOMPLETE",
        isRawOnTime: true,
        hasRedoRequested: false,
        hasAcceptedRedo: false,
      },
      {
        occurrenceId: "failed-redo-1",
        category: "PERSONAL",
        finalOutcome: "APPROVED_FULL",
        isRawOnTime: false,
        hasRedoRequested: true,
        hasAcceptedRedo: false,
      },
    );

    const badges = computeBadges(occurrences);
    expect(badges.DILIGENCE.count).toBe(101);
    expect(badges.DILIGENCE.tier).toBe(1);
    expect(badges.DILIGENCE.nextTierTarget).toBe(200);

    expect(badges.ON_TIME.count).toBe(95);
    expect(badges.ON_TIME.tier).toBe(1);
    expect(badges.ON_TIME.nextTierTarget).toBe(100);

    expect(badges.HOUSEHOLD_HELPER.count).toBe(50);
    expect(badges.HOUSEHOLD_HELPER.tier).toBe(1);

    expect(badges.PERSISTENCE.count).toBe(5);
    expect(badges.PERSISTENCE.tier).toBe(1);
    expect(badges.PERSISTENCE.nextTierTarget).toBe(10);
  });
});

describe("SPK-05 Strict COMMON streak, pending bridge, coverage & ED-14 metrics", () => {
  function makeCommonQualified(id: string, date: string): StreakOccurrenceFact {
    return {
      occurrenceId: id,
      category: "COMMON",
      originalExecutionDate: date,
      acceptedOriginalCompletionDate: date,
      acceptedOriginalClaim: "FULL",
      redoPurpose: null,
      acceptedRedoCompletionDate: null,
      acceptedRedoClaim: null,
      isUnresolved: false,
      finalOutcome: "APPROVED_FULL",
    };
  }

  function makeCommonProvisional(id: string, date: string): StreakOccurrenceFact {
    return {
      occurrenceId: id,
      category: "COMMON",
      originalExecutionDate: date,
      acceptedOriginalCompletionDate: date,
      acceptedOriginalClaim: "FULL",
      redoPurpose: null,
      acceptedRedoCompletionDate: null,
      acceptedRedoClaim: null,
      isUnresolved: true,
      finalOutcome: "UNFINALIZED",
    };
  }

  it("matches the AC-122 deterministic streak bridge fixture (3Q + 1P + 2Q -> best=3, current=2)", () => {
    const facts: StreakOccurrenceFact[] = [
      makeCommonQualified("q1", "2026-09-01"),
      makeCommonQualified("q2", "2026-09-02"),
      makeCommonQualified("q3", "2026-09-03"),
      makeCommonProvisional("p4", "2026-09-04"),
      makeCommonQualified("q5", "2026-09-05"),
      makeCommonQualified("q6", "2026-09-06"),
    ];

    const openToday = computeCommonStreak({
      participationStartDate: "2026-09-01",
      todayLocalDate: "2026-09-07",
      occurrences: facts,
    });
    expect(openToday.bestConfirmedStreak).toBe(3);
    expect(openToday.currentConfirmedStreak).toBe(2);
    expect(openToday.provisionalBridge.hasPendingBridge).toBe(true);
    expect(openToday.provisionalBridge.provisionalDates).toEqual(["2026-09-04"]);
    expect(openToday.provisionalBridge.earlierConfirmedSegment?.length).toBe(3);
    expect(openToday.provisionalBridge.bridgedTotalIfResolvedPositive).toBe(6);

    // AC-096: if p4 is rejected, chain recomputes around NONQUALIFYING_CLOSED 2026-09-04
    const rejectedFacts = facts.map((f) =>
      f.occurrenceId === "p4"
        ? { ...f, isUnresolved: false, finalOutcome: "REJECTED" as const }
        : f,
    );
    const recomputed = computeCommonStreak({
      participationStartDate: "2026-09-01",
      todayLocalDate: "2026-09-07",
      occurrences: rejectedFacts,
    });
    expect(recomputed.days[3]?.state).toBe("NONQUALIFYING_CLOSED");
    expect(recomputed.bestConfirmedStreak).toBe(3);
    expect(recomputed.currentConfirmedStreak).toBe(2);
    expect(recomputed.provisionalBridge.hasPendingBridge).toBe(false);
  });

  it("attributes WORK_CORRECTION vs EVIDENCE_ONLY redo to the exact single day (A16, AC-094, AC-095)", () => {
    const workCorrection: StreakOccurrenceFact = {
      occurrenceId: "redo-wc",
      category: "COMMON",
      originalExecutionDate: "2026-12-31",
      acceptedOriginalCompletionDate: "2026-12-31",
      acceptedOriginalClaim: "FULL",
      redoPurpose: "WORK_CORRECTION",
      acceptedRedoCompletionDate: "2027-01-01",
      acceptedRedoClaim: "FULL",
      isUnresolved: false,
      finalOutcome: "APPROVED_FULL",
    };
    const wcProj = computeCommonStreak({
      participationStartDate: "2026-12-31",
      todayLocalDate: "2027-01-02",
      occurrences: [workCorrection],
    });
    expect(wcProj.days.map((d) => [d.date, d.state])).toEqual([
      ["2026-12-31", "NONQUALIFYING_CLOSED"],
      ["2027-01-01", "QUALIFIED"],
      ["2027-01-02", "OPEN"],
    ]);

    const evidenceOnly: StreakOccurrenceFact = {
      ...workCorrection,
      occurrenceId: "redo-eo",
      redoPurpose: "EVIDENCE_ONLY",
    };
    const eoProj = computeCommonStreak({
      participationStartDate: "2026-12-31",
      todayLocalDate: "2027-01-02",
      occurrences: [evidenceOnly],
    });
    expect(eoProj.days.map((d) => [d.date, d.state])).toEqual([
      ["2026-12-31", "QUALIFIED"],
      ["2027-01-01", "NONQUALIFYING_CLOSED"],
      ["2027-01-02", "OPEN"],
    ]);
  });

  it("detects future COMMON coverage gaps beyond 28 days and separates one-offs (ED-15, AC-099, AC-100)", () => {
    const report = evaluateCommonCoverage({
      childProfileId: "child-synth-10yo",
      fromLocalDate: "2026-09-01",
      horizonDays: 28,
      schedules: [
        {
          scheduleId: "weekdays",
          childProfileId: "child-synth-10yo",
          category: "COMMON",
          kind: "WEEKLY",
          weekdays: [1, 2, 3, 4, 5],
          validityStartDate: "2026-09-01",
          validityEndDate: "2026-12-31",
        },
        {
          scheduleId: "weekends-expiring",
          childProfileId: "child-synth-10yo",
          category: "COMMON",
          kind: "WEEKLY",
          weekdays: [6, 7],
          validityStartDate: "2026-09-01",
          validityEndDate: "2026-10-11", // Sun Oct 11 -> next gap is Sat 2026-10-17 (>28d!)
        },
      ],
    });
    expect(report.horizonStatuses).toHaveLength(28);
    expect(report.horizonStatuses.every((d) => d.isCovered)).toBe(true);
    expect(report.missingRecurringWeekdaysAtStart).toEqual([]);
    expect(report.nextKnownGapDate).toBe("2026-10-17");
    expect(report.gapRestoredLater).toBe(true);
  });

  it("computes exact ED-14 dashboard denominators including N/A on zero denominator (AC-104, AC-105)", () => {
    const facts: DashboardOccurrenceFact[] = [
      {
        occurrenceId: "o1",
        isExcused: true,
        hasAcceptedInitialSubmission: false,
        isClosedWithoutSubmission: false,
        finalOutcome: "UNFINALIZED",
        isRawOnTimeFirstAttemptNoRedo: false,
        finalAwardMicro: null,
      },
      {
        occurrenceId: "o2",
        isExcused: true,
        hasAcceptedInitialSubmission: false,
        isClosedWithoutSubmission: false,
        finalOutcome: "UNFINALIZED",
        isRawOnTimeFirstAttemptNoRedo: false,
        finalAwardMicro: null,
      },
      {
        occurrenceId: "o3",
        isExcused: false,
        hasAcceptedInitialSubmission: true,
        isClosedWithoutSubmission: false,
        finalOutcome: "APPROVED_FULL",
        isRawOnTimeFirstAttemptNoRedo: true,
        finalAwardMicro: 20n * MICRO_SCALE,
      },
      {
        occurrenceId: "o4",
        isExcused: false,
        hasAcceptedInitialSubmission: true,
        isClosedWithoutSubmission: false,
        finalOutcome: "ACCEPTED_INCOMPLETE",
        isRawOnTimeFirstAttemptNoRedo: false,
        finalAwardMicro: 10n * MICRO_SCALE,
      },
      {
        occurrenceId: "o5",
        isExcused: false,
        hasAcceptedInitialSubmission: true,
        isClosedWithoutSubmission: false,
        finalOutcome: "UNFINALIZED",
        isRawOnTimeFirstAttemptNoRedo: false,
        finalAwardMicro: 20n * MICRO_SCALE, // preview must be excluded
      },
      {
        occurrenceId: "o6",
        isExcused: false,
        hasAcceptedInitialSubmission: false,
        isClosedWithoutSubmission: true,
        finalOutcome: "UNFINALIZED",
        isRawOnTimeFirstAttemptNoRedo: false,
        finalAwardMicro: null,
      },
    ];

    const metrics = computeDashboardMetrics(facts);
    expect(metrics.assigned).toBe(6);
    expect(metrics.excused).toBe(2);
    expect(metrics.eligible).toBe(4);
    expect(metrics.submitted).toBe(3);
    expect(metrics.approvedFull).toBe(1);
    expect(metrics.acceptedIncomplete).toBe(1);
    expect(metrics.closedWithoutSubmission).toBe(1);
    expect(metrics.pendingCount).toBe(1);
    expect(metrics.completionRate).toEqual({ num: 1n, den: 4n });
    expect(metrics.completionRateDisplay).toBe("25.00%");
    expect(metrics.onTimeFirstAttemptRate).toEqual({ num: 1n, den: 1n });
    expect(metrics.awardedPointsMicro).toBe(30n * MICRO_SCALE);

    const empty = computeDashboardMetrics([]);
    expect(empty.completionRate).toBeNull();
    expect(empty.completionRateDisplay).toBe("N/A");
    expect(empty.onTimeFirstAttemptRate).toBeNull();
    expect(empty.onTimeFirstAttemptRateDisplay).toBe("N/A");
  });
});
