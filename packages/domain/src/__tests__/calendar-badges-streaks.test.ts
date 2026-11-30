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
    try {
      resolveLocalWallTimeToUtcMs("2026-03-08", "02:30:00", nyZone);
      throw new Error("Expected NONEXISTENT_WALL_TIME");
    } catch (err) {
      expect(err).toBeInstanceOf(CalendarWallTimeError);
      expect((err as CalendarWallTimeError).code).toBe("NONEXISTENT_WALL_TIME");
    }

    try {
      resolveLocalWallTimeToUtcMs("2026-11-01", "01:30:00", nyZone);
      throw new Error("Expected AMBIGUOUS_WALL_TIME");
    } catch (err) {
      expect((err as CalendarWallTimeError).code).toBe("AMBIGUOUS_WALL_TIME");
    }
    const earlier = resolveLocalWallTimeToUtcMs("2026-11-01", "01:30:00", nyZone, "earlier");
    const later = resolveLocalWallTimeToUtcMs("2026-11-01", "01:30:00", nyZone, "later");
    expect(later - earlier).toBe(3_600_000);

    const springDay = getLocalDayWindow("2026-03-08", nyZone);
    expect(springDay.durationMs).toBe(23 * 3_600_000);
    const fallDay = getLocalDayWindow("2026-11-01", nyZone);
    expect(fallDay.durationMs).toBe(25 * 3_600_000);

    // Midnight-DST transition zone (America/Santiago skips 00:00 -> 01:00 on 2026-09-06)
    const santiagoDstDay = getLocalDayWindow("2026-09-06", "America/Santiago");
    expect(santiagoDstDay.durationMs).toBe(23 * 3_600_000);
    expect(toLocalDate(santiagoDstDay.startMs, "America/Santiago")).toBe("2026-09-06");
    expect(toLocalDate(santiagoDstDay.startMs - 1, "America/Santiago")).toBe("2026-09-05");

    const santiagoPrevDay = getLocalDayWindow("2026-09-05", "America/Santiago");
    expect(santiagoPrevDay.endMs).toBe(santiagoDstDay.startMs);
    expect(santiagoPrevDay.durationMs).toBe(24 * 3_600_000);

    // UTC instant near midnight resolves to NY local date, independent of host UTC date
    const utc2026Sep15_0200 = Date.UTC(2026, 8, 15, 2, 0, 0, 0); // 22:00 EDT on 2026-09-14
    expect(toLocalDate(utc2026Sep15_0200, nyZone)).toBe("2026-09-14");
  });

  it("enforces strict < for effective on-time boundary min(s+d, h) and day close x (A03, A05, AC-116)", () => {
    const startMs = Date.UTC(2026, 8, 15, 21, 45, 0); // 17:45 EDT
    const durationMs = 30 * 60_000;
    const deadlineMs = Date.UTC(2026, 8, 15, 22, 0, 0);
    const dayCloseMs = Date.UTC(2026, 8, 16, 4, 0, 0);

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

    const exactDeadline = evaluateAttemptTiming({
      startMs,
      durationMs,
      deadlineMs,
      dayCloseMs,
      completionMs: deadlineMs,
    });
    expect(exactDeadline.isTimely).toBe(false);
    expect(exactDeadline.isWithinExecutionDay).toBe(true);

    const exactDayClose = evaluateAttemptTiming({
      startMs,
      durationMs,
      deadlineMs,
      dayCloseMs,
      completionMs: dayCloseMs,
    });
    expect(exactDayClose.isWithinExecutionDay).toBe(false);

    // Duration limit (s + d < h) governs timely boundary when duration expires before deadline
    const earlyDurStart = Date.UTC(2026, 8, 15, 21, 0, 0); // 17:00 EDT
    const earlyDurMs = 15 * 60_000; // s + d = 17:15 EDT < deadline 18:00 EDT
    const durCutoff = evaluateAttemptTiming({
      startMs: earlyDurStart,
      durationMs: earlyDurMs,
      deadlineMs,
      dayCloseMs,
      completionMs: earlyDurStart + earlyDurMs,
    });
    expect(durCutoff.effectiveOnTimeCutoffMs).toBe(earlyDurStart + earlyDurMs);
    expect(durCutoff.isTimely).toBe(false);
    expect(
      evaluateAttemptTiming({
        startMs: earlyDurStart,
        durationMs: earlyDurMs,
        deadlineMs,
        dayCloseMs,
        completionMs: earlyDurStart + earlyDurMs - 1,
      }).isTimely,
    ).toBe(true);

    expect(() =>
      evaluateAttemptTiming({
        startMs,
        durationMs: Number.NaN,
        deadlineMs,
        dayCloseMs,
        completionMs: startMs,
      }),
    ).toThrow(/finite numbers/);
  });
});

describe("SPK-05 Core 4 badges (D11, ED-18, ED-19, AC-080..AC-085)", () => {
  it("verifies exact tier boundaries across 100/50/50/5 bases and rejects conflicting duplicates", () => {
    const makeList = (count: number, opts?: Partial<BadgeCandidateOccurrence>): BadgeCandidateOccurrence[] =>
      Array.from({ length: count }, (_, idx) => ({
        occurrenceId: `${opts?.category ?? "PERSONAL"}-${opts?.hasAcceptedRedo ? "r" : "o"}-${idx}`,
        category: opts?.category ?? "PERSONAL",
        finalOutcome: opts?.finalOutcome ?? "APPROVED_FULL",
        isRawOnTime: opts?.isRawOnTime ?? true,
        hasRedoRequested: opts?.hasRedoRequested ?? false,
        hasAcceptedRedo: opts?.hasAcceptedRedo ?? false,
      }));

    // AC-080 Diligence: 99 -> 0, 100 -> 1, 199 -> 1, 200 -> 2, 299 -> 2, 300 -> 3
    expect(computeBadges(makeList(99)).DILIGENCE.tier).toBe(0);
    expect(computeBadges(makeList(100)).DILIGENCE.tier).toBe(1);
    expect(computeBadges(makeList(199)).DILIGENCE.tier).toBe(1);
    expect(computeBadges(makeList(200)).DILIGENCE.tier).toBe(2);
    expect(computeBadges(makeList(299)).DILIGENCE.tier).toBe(2);
    expect(computeBadges(makeList(300)).DILIGENCE.tier).toBe(3);

    // AC-081 On-time & AC-082 Household helper: 49 -> 0, 50 -> 1, 99 -> 1, 100 -> 2
    expect(computeBadges(makeList(49, { category: "COMMON" })).ON_TIME.tier).toBe(0);
    expect(computeBadges(makeList(50, { category: "COMMON" })).ON_TIME.tier).toBe(1);
    expect(computeBadges(makeList(99, { category: "COMMON" })).HOUSEHOLD_HELPER.tier).toBe(1);
    expect(computeBadges(makeList(100, { category: "COMMON" })).HOUSEHOLD_HELPER.tier).toBe(2);

    // AC-083 Persistence: 4 -> 0, 5 -> 1, 9 -> 1, 10 -> 2
    expect(
      computeBadges(makeList(4, { isRawOnTime: false, hasRedoRequested: true, hasAcceptedRedo: true }))
        .PERSISTENCE.tier,
    ).toBe(0);
    expect(
      computeBadges(makeList(5, { isRawOnTime: false, hasRedoRequested: true, hasAcceptedRedo: true }))
        .PERSISTENCE.tier,
    ).toBe(1);
    expect(
      computeBadges(makeList(9, { isRawOnTime: false, hasRedoRequested: true, hasAcceptedRedo: true }))
        .PERSISTENCE.tier,
    ).toBe(1);
    expect(
      computeBadges(makeList(10, { isRawOnTime: false, hasRedoRequested: true, hasAcceptedRedo: true }))
        .PERSISTENCE.tier,
    ).toBe(2);

    // Conflicting duplicate occurrenceId fails closed
    expect(() =>
      computeBadges([
        {
          occurrenceId: "dup-1",
          category: "COMMON",
          finalOutcome: "UNFINALIZED",
          isRawOnTime: true,
          hasRedoRequested: false,
          hasAcceptedRedo: false,
        },
        {
          occurrenceId: "dup-1",
          category: "COMMON",
          finalOutcome: "APPROVED_FULL",
          isRawOnTime: true,
          hasRedoRequested: false,
          hasAcceptedRedo: false,
        },
      ]),
    ).toThrow(/Conflicting duplicate/);
  });

  it("excludes incomplete and failed-redo entries while counting unique occurrences once (A08, ED-19)", () => {
    const baseOcc: BadgeCandidateOccurrence = {
      occurrenceId: "comm-redo-1",
      category: "COMMON",
      finalOutcome: "APPROVED_FULL",
      isRawOnTime: false,
      hasRedoRequested: true,
      hasAcceptedRedo: true,
    };
    const badges = computeBadges([
      baseOcc,
      baseOcc, // exact replay deduplicated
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
    ]);

    expect(badges.DILIGENCE.count).toBe(2);
    expect(badges.ON_TIME.count).toBe(0);
    expect(badges.HOUSEHOLD_HELPER.count).toBe(1);
    expect(badges.PERSISTENCE.count).toBe(1);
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

  it("matches AC-122 deterministic bridge (today OPEN & today PROVISIONAL), AC-096 both halves, and yesterday PROVISIONAL", () => {
    const facts: StreakOccurrenceFact[] = [
      makeCommonQualified("q1", "2026-09-01"),
      makeCommonQualified("q2", "2026-09-02"),
      makeCommonQualified("q3", "2026-09-03"),
      makeCommonProvisional("p4", "2026-09-04"),
      makeCommonQualified("q5", "2026-09-05"),
      makeCommonQualified("q6", "2026-09-06"),
    ];

    // Today = 2026-09-07 OPEN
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

    // Today = 2026-09-07 PROVISIONAL -> same confirmed best=3, current=2
    const provToday = computeCommonStreak({
      participationStartDate: "2026-09-01",
      todayLocalDate: "2026-09-07",
      occurrences: [...facts, makeCommonProvisional("p7", "2026-09-07")],
    });
    expect(provToday.days[6]?.state).toBe("PROVISIONAL");
    expect(provToday.bestConfirmedStreak).toBe(3);
    expect(provToday.currentConfirmedStreak).toBe(2);

    // Yesterday = PROVISIONAL (2026-09-04 when today = 2026-09-05) -> currentConfirmedStreak=0, earlierConfirmedSegment=3
    const yestProv = computeCommonStreak({
      participationStartDate: "2026-09-01",
      todayLocalDate: "2026-09-05",
      occurrences: facts.slice(0, 4),
    });
    expect(yestProv.currentConfirmedStreak).toBe(0);
    expect(yestProv.bestConfirmedStreak).toBe(3);
    expect(yestProv.provisionalBridge.hasPendingBridge).toBe(true);
    expect(yestProv.provisionalBridge.earlierConfirmedSegment?.length).toBe(3);

    // AC-096 half 1: p4 rejected with no other qualifier -> 2026-09-04 becomes NONQUALIFYING_CLOSED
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

    // AC-096 half 2: p4 rejected, but another qualifier exists on 2026-09-04 -> merged 6-day confirmed run!
    const withSecondQualifier = computeCommonStreak({
      participationStartDate: "2026-09-01",
      todayLocalDate: "2026-09-07",
      occurrences: [...rejectedFacts, makeCommonQualified("q4-alt", "2026-09-04")],
    });
    expect(withSecondQualifier.days[3]?.state).toBe("QUALIFIED");
    expect(withSecondQualifier.bestConfirmedStreak).toBe(6);
    expect(withSecondQualifier.currentConfirmedStreak).toBe(6);
  });

  it("enforces AC-087 (3 COMMON = 1 day), AC-090 (UNFINISHED not provisional), and unresolved WORK_CORRECTION single-date limit", () => {
    const sameDayThree = computeCommonStreak({
      participationStartDate: "2026-09-01",
      todayLocalDate: "2026-09-02",
      occurrences: [
        makeCommonQualified("c1", "2026-09-01"),
        makeCommonQualified("c2", "2026-09-01"),
        makeCommonQualified("c3", "2026-09-01"),
        {
          occurrenceId: "unfinished-prov",
          category: "COMMON",
          originalExecutionDate: "2026-09-02",
          acceptedOriginalCompletionDate: "2026-09-02",
          acceptedOriginalClaim: "UNFINISHED",
          redoPurpose: null,
          acceptedRedoCompletionDate: null,
          acceptedRedoClaim: null,
          isUnresolved: true,
          finalOutcome: "UNFINALIZED",
        },
      ],
    });
    expect(sameDayThree.bestConfirmedStreak).toBe(1);
    expect(sameDayThree.days[1]?.state).toBe("OPEN"); // UNFINISHED claim is NOT PROVISIONAL (AC-090)

    // Unresolved later one-off WORK_CORRECTION redo must NOT promise both dates (P1-F1 / SI-02)
    const wcFact: StreakOccurrenceFact = {
      occurrenceId: "wc-pending",
      category: "COMMON",
      originalExecutionDate: "2026-12-31",
      acceptedOriginalCompletionDate: "2026-12-31",
      acceptedOriginalClaim: "FULL",
      redoPurpose: "WORK_CORRECTION",
      acceptedRedoCompletionDate: null,
      acceptedRedoClaim: null,
      isUnresolved: true,
      pendingWorkCorrectionRedoDate: "2027-01-01",
      finalOutcome: "UNFINALIZED",
    };

    // On 2027-01-01 (OPEN), only 2026-12-31 is PROVISIONAL (1 day), not 2027-01-01
    const unresolvedWcOnJan1 = computeCommonStreak({
      participationStartDate: "2026-12-30",
      todayLocalDate: "2027-01-01",
      occurrences: [makeCommonQualified("q-prev", "2026-12-30"), wcFact],
    });
    expect(unresolvedWcOnJan1.days.map((d) => [d.date, d.state])).toEqual([
      ["2026-12-30", "QUALIFIED"],
      ["2026-12-31", "PROVISIONAL"],
      ["2027-01-01", "OPEN"],
    ]);
    expect(unresolvedWcOnJan1.provisionalBridge.provisionalDates).toEqual(["2026-12-31"]);
    expect(unresolvedWcOnJan1.provisionalBridge.bridgedTotalIfResolvedPositive).toBe(2);
    expect(unresolvedWcOnJan1.provisionalBridge.unresolvedWorkCorrectionAttributions).toEqual([
      {
        occurrenceId: "wc-pending",
        originalCompletionDate: "2026-12-31",
        pendingRedoDate: "2027-01-01",
      },
    ]);

    // On 2027-01-02 (with 2027-01-01 closed without completion), 2027-01-01 is NONQUALIFYING_CLOSED (never PROVISIONAL)
    const unresolvedWcOnJan2 = computeCommonStreak({
      participationStartDate: "2026-12-30",
      todayLocalDate: "2027-01-02",
      occurrences: [makeCommonQualified("q-prev", "2026-12-30"), wcFact],
    });
    expect(unresolvedWcOnJan2.days.map((d) => [d.date, d.state])).toEqual([
      ["2026-12-30", "QUALIFIED"],
      ["2026-12-31", "PROVISIONAL"],
      ["2027-01-01", "NONQUALIFYING_CLOSED"],
      ["2027-01-02", "OPEN"],
    ]);

    // P1-F1: Accepted UNFINISHED WORK_CORRECTION redo removes original PROVISIONAL status (proven break)
    const unfinishedRedoStreak = computeCommonStreak({
      participationStartDate: "2026-09-01",
      todayLocalDate: "2026-09-03",
      occurrences: [
        {
          occurrenceId: "wc-unfinished",
          category: "COMMON",
          originalExecutionDate: "2026-09-01",
          acceptedOriginalCompletionDate: "2026-09-01",
          acceptedOriginalClaim: "FULL",
          redoPurpose: "WORK_CORRECTION",
          acceptedRedoCompletionDate: "2026-09-02",
          acceptedRedoClaim: "UNFINISHED",
          isUnresolved: true,
          finalOutcome: "UNFINALIZED",
        },
      ],
    });
    expect(unfinishedRedoStreak.days[0]?.state).toBe("NONQUALIFYING_CLOSED");
    expect(unfinishedRedoStreak.provisionalBridge.hasPendingBridge).toBe(false);

    // Contradictory APPROVED_FULL + EVIDENCE_ONLY + UNFINISHED redo fails closed
    expect(() =>
      computeCommonStreak({
        participationStartDate: "2026-09-01",
        todayLocalDate: "2026-09-03",
        occurrences: [
          {
            occurrenceId: "bad-eo",
            category: "COMMON",
            originalExecutionDate: "2026-09-01",
            acceptedOriginalCompletionDate: "2026-09-01",
            acceptedOriginalClaim: "FULL",
            redoPurpose: "EVIDENCE_ONLY",
            acceptedRedoCompletionDate: "2026-09-02",
            acceptedRedoClaim: "UNFINISHED",
            isUnresolved: false,
            finalOutcome: "APPROVED_FULL",
          },
        ],
      }),
    ).toThrow(/UNFINISHED redo claim/);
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

  it("detects coverage gaps beyond 28d and >730d, distinguishes one-offs & children, and reports gapRestoredLater accurately", () => {
    // Expired weekend schedule with NO replacement -> gapRestoredLater MUST be false (P1-F3)
    const reportExpired = evaluateCommonCoverage({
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
          validityEndDate: "2026-10-11", // Sun Oct 11 -> next gap Sat 2026-10-17 (>28d)
        },
        {
          scheduleId: "other-child-daily",
          childProfileId: "child-synth-6yo",
          category: "COMMON",
          kind: "DAILY",
          validityStartDate: "2026-09-01",
          validityEndDate: "2026-12-31",
        },
      ],
    });
    expect(reportExpired.horizonStatuses).toHaveLength(28);
    expect(reportExpired.horizonStatuses.every((d) => d.isCovered)).toBe(true);
    expect(reportExpired.missingRecurringWeekdaysAtStart).toEqual([]);
    expect(reportExpired.nextKnownGapDate).toBe("2026-10-17");
    expect(reportExpired.gapRestoredLater).toBe(false);

    // AC-098 per-child separation + AC-100 one-off covers single Saturday without recurring coverage
    const reportOneOff = evaluateCommonCoverage({
      childProfileId: "child-synth-10yo",
      fromLocalDate: "2026-09-01",
      horizonDays: 14,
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
          scheduleId: "one-off-sat",
          childProfileId: "child-synth-10yo",
          category: "COMMON",
          kind: "ONE_OFF",
          validityStartDate: "2026-09-05", // Saturday
          validityEndDate: "2026-09-05",
        },
      ],
    });
    expect(reportOneOff.missingRecurringWeekdaysAtStart).toEqual([6, 7]);
    expect(reportOneOff.horizonStatuses[4]?.coveredByOneOff).toBe(true);
    expect(reportOneOff.nextKnownGapDate).toBe("2026-09-06"); // Sunday uncovered

    // ONE_OFF with wider validityEndDate still detects missing recurring Sunday 7 days later (P1-F2)
    const wideOneOffReport = evaluateCommonCoverage({
      childProfileId: "child-synth-10yo",
      fromLocalDate: "2026-09-01",
      schedules: [
        {
          scheduleId: "mon-sat",
          childProfileId: "child-synth-10yo",
          category: "COMMON",
          kind: "WEEKLY",
          weekdays: [1, 2, 3, 4, 5, 6],
          validityStartDate: "2026-09-01",
          validityEndDate: "2026-12-31",
        },
        {
          scheduleId: "wide-one-off-sun",
          childProfileId: "child-synth-10yo",
          category: "COMMON",
          kind: "ONE_OFF",
          validityStartDate: "2026-09-06",
          validityEndDate: "2026-09-30",
        },
      ],
    });
    expect(wideOneOffReport.nextKnownGapDate).toBe("2026-09-13");

    // SI-03: >730 day expiry still detected
    const longReport = evaluateCommonCoverage({
      childProfileId: "child-synth-6yo",
      fromLocalDate: "2026-09-01",
      schedules: [
        {
          scheduleId: "multi-year",
          childProfileId: "child-synth-6yo",
          category: "COMMON",
          kind: "DAILY",
          validityStartDate: "2026-09-01",
          validityEndDate: "2029-12-31", // >1200 days
        },
      ],
    });
    expect(longReport.nextKnownGapDate).toBe("2030-01-01");
    expect(longReport.gapRestoredLater).toBe(false);
  });

  it("computes exact ED-14 dashboard denominators including AC-105 1/4 on-time rate and N/A", () => {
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
        finalAwardMicro: 20n * MICRO_SCALE,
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
    expect(metrics.unresolvedCount).toBe(2);
    expect(metrics.completionRate).toEqual({ num: 1n, den: 4n });
    expect(metrics.completionRateDisplay).toBe("25.00%");
    expect(metrics.awardedPointsMicro).toBe(30n * MICRO_SCALE);

    // AC-105 separate 4-approval / 1-on-time cohort -> 1/4 = 25.00%
    const onTimeCohort = computeDashboardMetrics([
      {
        occurrenceId: "a1",
        isExcused: false,
        hasAcceptedInitialSubmission: true,
        isClosedWithoutSubmission: false,
        finalOutcome: "APPROVED_FULL",
        isRawOnTimeFirstAttemptNoRedo: true,
        finalAwardMicro: 20n * MICRO_SCALE,
      },
      {
        occurrenceId: "a2",
        isExcused: false,
        hasAcceptedInitialSubmission: true,
        isClosedWithoutSubmission: false,
        finalOutcome: "APPROVED_FULL",
        isRawOnTimeFirstAttemptNoRedo: false,
        finalAwardMicro: 10n * MICRO_SCALE,
      },
      {
        occurrenceId: "a3",
        isExcused: false,
        hasAcceptedInitialSubmission: true,
        isClosedWithoutSubmission: false,
        finalOutcome: "APPROVED_FULL",
        isRawOnTimeFirstAttemptNoRedo: false,
        finalAwardMicro: 10n * MICRO_SCALE,
      },
      {
        occurrenceId: "a4",
        isExcused: false,
        hasAcceptedInitialSubmission: true,
        isClosedWithoutSubmission: false,
        finalOutcome: "APPROVED_FULL",
        isRawOnTimeFirstAttemptNoRedo: false,
        finalAwardMicro: 10n * MICRO_SCALE,
      },
    ]);
    expect(onTimeCohort.onTimeFirstAttemptRate).toEqual({ num: 1n, den: 4n });
    expect(onTimeCohort.onTimeFirstAttemptRateDisplay).toBe("25.00%");

    const empty = computeDashboardMetrics([]);
    expect(empty.completionRate).toBeNull();
    expect(empty.completionRateDisplay).toBe("N/A");
    expect(empty.onTimeFirstAttemptRate).toBeNull();
    expect(empty.onTimeFirstAttemptRateDisplay).toBe("N/A");
  });
});
