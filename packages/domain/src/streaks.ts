import { fromEpochDayIndex, toEpochDayIndex, type LocalDate } from "./periods.js";
import type { FinalOutcome, TaskCategory } from "./scoring.js";

export type RedoPurpose = "WORK_CORRECTION" | "EVIDENCE_ONLY";

export type DayStreakState =
  | "QUALIFIED"
  | "PROVISIONAL"
  | "OPEN"
  | "NONQUALIFYING_CLOSED";

export interface StreakOccurrenceFact {
  occurrenceId: string;
  category: TaskCategory;
  originalExecutionDate: LocalDate;
  acceptedOriginalCompletionDate: LocalDate | null;
  acceptedOriginalClaim: "FULL" | "UNFINISHED" | null;
  redoPurpose: RedoPurpose | null;
  acceptedRedoCompletionDate: LocalDate | null;
  acceptedRedoClaim: "FULL" | "UNFINISHED" | null;
  /** True when awaiting reflection/parent review or an unresolved redo opportunity. */
  isUnresolved: boolean;
  /** Optional scheduled redo date for an unresolved one-off WORK_CORRECTION redo. */
  pendingWorkCorrectionRedoDate?: LocalDate | null;
  finalOutcome: FinalOutcome | "UNFINALIZED";
}

/**
 * Determine which single local calendar date a finalized APPROVED_FULL COMMON occurrence
 * contributes to (D12, A16, AC-093, AC-094, AC-095). Fails closed on inconsistent claims.
 */
export function resolveStreakAttributionDate(fact: StreakOccurrenceFact): LocalDate | null {
  if (fact.category !== "COMMON" || fact.finalOutcome !== "APPROVED_FULL") {
    return null;
  }
  if (fact.redoPurpose === "WORK_CORRECTION") {
    if (fact.acceptedRedoClaim === "UNFINISHED") {
      throw new Error(
        `Inconsistent occurrence ${fact.occurrenceId}: APPROVED_FULL WORK_CORRECTION redo cannot have UNFINISHED redo claim`,
      );
    }
    if (fact.acceptedRedoClaim === "FULL") {
      if (!fact.acceptedRedoCompletionDate) {
        throw new Error(
          `Occurrence ${fact.occurrenceId} missing acceptedRedoCompletionDate for WORK_CORRECTION`,
        );
      }
      return fact.acceptedRedoCompletionDate;
    }
    // Failed/expired redo fallback to accepted FULL original result
    if (fact.acceptedOriginalClaim !== "FULL" || !fact.acceptedOriginalCompletionDate) {
      throw new Error(
        `Inconsistent occurrence ${fact.occurrenceId}: APPROVED_FULL fallback requires FULL original claim and date`,
      );
    }
    return fact.acceptedOriginalCompletionDate;
  }

  if (fact.redoPurpose === "EVIDENCE_ONLY") {
    if (fact.acceptedRedoClaim === "UNFINISHED") {
      throw new Error(
        `Inconsistent occurrence ${fact.occurrenceId}: APPROVED_FULL EVIDENCE_ONLY redo cannot have UNFINISHED redo claim`,
      );
    }
    if (fact.acceptedOriginalClaim !== "FULL" || !fact.acceptedOriginalCompletionDate) {
      throw new Error(
        `Occurrence ${fact.occurrenceId} EVIDENCE_ONLY redo requires accepted FULL original submission`,
      );
    }
    return fact.acceptedOriginalCompletionDate;
  }

  if (fact.acceptedOriginalClaim !== "FULL" || !fact.acceptedOriginalCompletionDate) {
    throw new Error(
      `Inconsistent occurrence ${fact.occurrenceId}: APPROVED_FULL requires accepted FULL original submission`,
    );
  }
  return fact.acceptedOriginalCompletionDate;
}

export interface StreakDayEntry {
  date: LocalDate;
  state: DayStreakState;
}

export interface StreakRun {
  length: number;
  startDate: LocalDate;
  endDate: LocalDate;
}

export interface UnresolvedWorkCorrectionAttribution {
  occurrenceId: string;
  originalCompletionDate: LocalDate | null;
  pendingRedoDate: LocalDate | null;
}

export interface ProvisionalBridgeSummary {
  hasPendingBridge: boolean;
  provisionalDates: readonly LocalDate[];
  bridgedTotalIfResolvedPositive: number;
  earlierConfirmedSegment: StreakRun | null;
  unresolvedWorkCorrectionAttributions: readonly UnresolvedWorkCorrectionAttribution[];
}

export interface CommonStreakProjection {
  days: readonly StreakDayEntry[];
  bestConfirmedStreak: number;
  currentConfirmedStreak: number;
  currentConfirmedRun: StreakRun | null;
  provisionalBridge: ProvisionalBridgeSummary;
}

interface ProvisionalResolution {
  provisionalDate: LocalDate | null;
  unresolvedWorkCorrection: UnresolvedWorkCorrectionAttribution | null;
}

function getProvisionalCandidate(fact: StreakOccurrenceFact): ProvisionalResolution {
  if (fact.category !== "COMMON" || !fact.isUnresolved || fact.finalOutcome !== "UNFINALIZED") {
    return { provisionalDate: null, unresolvedWorkCorrection: null };
  }
  if (fact.redoPurpose === "WORK_CORRECTION") {
    if (fact.acceptedRedoClaim === "FULL" && fact.acceptedRedoCompletionDate) {
      return { provisionalDate: fact.acceptedRedoCompletionDate, unresolvedWorkCorrection: null };
    }
    if (fact.acceptedRedoClaim === "UNFINISHED") {
      // Accepted UNFINISHED redo replaces review basis and can never earn APPROVED_FULL (Spec §7, ED-13)
      return { provisionalDate: null, unresolvedWorkCorrection: null };
    }
    // ED-13: An unresolved later one-off WORK_CORRECTION redo must NEVER provisionally promise both dates.
    // Surface the unresolved original-vs-redo attribution separately while attributing at most one date
    // (the already-accepted original FULL completion date, if any, when no redo submission exists yet).
    const origDate =
      fact.acceptedOriginalClaim === "FULL" ? fact.acceptedOriginalCompletionDate : null;
    const pendingRedoDate = fact.pendingWorkCorrectionRedoDate ?? null;
    const hasDistinctDates =
      origDate !== null && pendingRedoDate !== null && origDate !== pendingRedoDate;
    return {
      provisionalDate: origDate,
      unresolvedWorkCorrection: hasDistinctDates
        ? {
            occurrenceId: fact.occurrenceId,
            originalCompletionDate: origDate,
            pendingRedoDate,
          }
        : null,
    };
  }

  if (fact.redoPurpose === "EVIDENCE_ONLY") {
    if (fact.acceptedRedoClaim === "UNFINISHED") {
      return { provisionalDate: null, unresolvedWorkCorrection: null };
    }
    if (fact.acceptedOriginalClaim === "FULL" && fact.acceptedOriginalCompletionDate) {
      return { provisionalDate: fact.acceptedOriginalCompletionDate, unresolvedWorkCorrection: null };
    }
    return { provisionalDate: null, unresolvedWorkCorrection: null };
  }

  if (fact.acceptedOriginalClaim === "FULL" && fact.acceptedOriginalCompletionDate) {
    return { provisionalDate: fact.acceptedOriginalCompletionDate, unresolvedWorkCorrection: null };
  }
  return { provisionalDate: null, unresolvedWorkCorrection: null };
}

/**
 * Strict daily COMMON streak engine with ED-13 provisional bridge separation (AC-086..AC-096, AC-122).
 */
export function computeCommonStreak(params: {
  participationStartDate: LocalDate;
  todayLocalDate: LocalDate;
  occurrences: readonly StreakOccurrenceFact[];
}): CommonStreakProjection {
  const startIdx = toEpochDayIndex(params.participationStartDate);
  const todayIdx = toEpochDayIndex(params.todayLocalDate);
  if (todayIdx < startIdx) {
    throw new Error("todayLocalDate cannot precede participationStartDate");
  }

  const qualifiedSet = new Set<LocalDate>();
  const provisionalSet = new Set<LocalDate>();
  const unresolvedWorkCorrectionAttributions: UnresolvedWorkCorrectionAttribution[] = [];

  for (const occ of params.occurrences) {
    const attrDate = resolveStreakAttributionDate(occ);
    if (attrDate !== null) {
      qualifiedSet.add(attrDate);
      continue;
    }
    const cand = getProvisionalCandidate(occ);
    if (cand.provisionalDate !== null) {
      provisionalSet.add(cand.provisionalDate);
    }
    if (cand.unresolvedWorkCorrection !== null) {
      unresolvedWorkCorrectionAttributions.push(cand.unresolvedWorkCorrection);
    }
  }

  const days: StreakDayEntry[] = [];
  for (let idx = startIdx; idx <= todayIdx; idx += 1) {
    const date = fromEpochDayIndex(idx);
    let state: DayStreakState;
    if (qualifiedSet.has(date)) {
      state = "QUALIFIED";
    } else if (provisionalSet.has(date)) {
      state = "PROVISIONAL";
    } else if (idx === todayIdx) {
      state = "OPEN";
    } else {
      state = "NONQUALIFYING_CLOSED";
    }
    days.push({ date, state });
  }

  // Confirmed best: longest consecutive run of QUALIFIED dates only.
  let bestConfirmedStreak = 0;
  let running = 0;
  for (const entry of days) {
    if (entry.state === "QUALIFIED") {
      running += 1;
      if (running > bestConfirmedStreak) {
        bestConfirmedStreak = running;
      }
    } else {
      running = 0;
    }
  }

  // Current confirmed suffix: ends today if QUALIFIED, else ends yesterday while today is OPEN/PROVISIONAL.
  const todayEntry = days[days.length - 1];
  const anchorIdx =
    todayEntry?.state === "QUALIFIED" ? days.length - 1 : days.length - 2;

  let currentConfirmedStreak = 0;
  let currentConfirmedRun: StreakRun | null = null;
  if (anchorIdx >= 0 && days[anchorIdx]?.state === "QUALIFIED") {
    let runStart = anchorIdx;
    while (runStart > 0 && days[runStart - 1]?.state === "QUALIFIED") {
      runStart -= 1;
    }
    currentConfirmedStreak = anchorIdx - runStart + 1;
    const startEntry = days[runStart];
    const endEntry = days[anchorIdx];
    if (startEntry && endEntry) {
      currentConfirmedRun = {
        length: currentConfirmedStreak,
        startDate: startEntry.date,
        endDate: endEntry.date,
      };
    }
  }

  const bridgeCheckEndIdx =
    currentConfirmedRun !== null
      ? anchorIdx - currentConfirmedStreak
      : anchorIdx;

  const provisionalDatesReversed: LocalDate[] = [];
  let cursor = bridgeCheckEndIdx;
  while (cursor >= 0 && days[cursor]?.state === "PROVISIONAL") {
    const d = days[cursor];
    if (d) provisionalDatesReversed.push(d.date);
    cursor -= 1;
  }

  let earlierConfirmedSegment: StreakRun | null = null;
  if (provisionalDatesReversed.length > 0 && cursor >= 0 && days[cursor]?.state === "QUALIFIED") {
    const segEnd = cursor;
    let segStart = segEnd;
    while (segStart > 0 && days[segStart - 1]?.state === "QUALIFIED") {
      segStart -= 1;
    }
    const sEntry = days[segStart];
    const eEntry = days[segEnd];
    if (sEntry && eEntry) {
      earlierConfirmedSegment = {
        length: segEnd - segStart + 1,
        startDate: sEntry.date,
        endDate: eEntry.date,
      };
    }
  }

  const hasPendingBridge = provisionalDatesReversed.length > 0;
  const bridgedTotalIfResolvedPositive = hasPendingBridge
    ? currentConfirmedStreak +
      provisionalDatesReversed.length +
      (earlierConfirmedSegment?.length ?? 0)
    : currentConfirmedStreak;

  return {
    days,
    bestConfirmedStreak,
    currentConfirmedStreak,
    currentConfirmedRun,
    provisionalBridge: {
      hasPendingBridge,
      provisionalDates: provisionalDatesReversed.reverse(),
      bridgedTotalIfResolvedPositive,
      earlierConfirmedSegment,
      unresolvedWorkCorrectionAttributions,
    },
  };
}
