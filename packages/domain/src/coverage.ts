import {
  addDaysLocalDate,
  fromEpochDayIndex,
  getIsoWeekday,
  toEpochDayIndex,
  type LocalDate,
  type PlannedScheduleKind,
} from "./periods.js";
import type { TaskCategory } from "./scoring.js";

export interface CoverageScheduleRule {
  scheduleId: string;
  childProfileId: string;
  category: TaskCategory;
  kind: PlannedScheduleKind;
  validityStartDate: LocalDate;
  validityEndDate: LocalDate;
  weekdays?: readonly (1 | 2 | 3 | 4 | 5 | 6 | 7)[];
}

export interface CoverageDayStatus {
  date: LocalDate;
  isoWeekday: 1 | 2 | 3 | 4 | 5 | 6 | 7;
  coveredByRecurring: boolean;
  coveredByOneOff: boolean;
  isCovered: boolean;
}

export interface CommonCoverageReport {
  childProfileId: string;
  fromLocalDate: LocalDate;
  horizonDays: number;
  horizonStatuses: readonly CoverageDayStatus[];
  missingRecurringWeekdaysAtStart: readonly (1 | 2 | 3 | 4 | 5 | 6 | 7)[];
  nextKnownGapDate: LocalDate | null;
  gapRestoredLater: boolean;
  advisoryReminderKey: string;
}

export const COVERAGE_ADVISORY_REMINDER =
  "To give your child an opportunity to maintain a daily streak, assign at least one common chore and use recurring schedules that collectively cover every day of the week.";

/**
 * Evaluate per-child COMMON schedule coverage across the next 28 dates plus
 * any known future gap/expiry even beyond the 28-day display horizon (D12, ED-15, A18, AC-097..AC-100).
 */
export function evaluateCommonCoverage(params: {
  childProfileId: string;
  fromLocalDate: LocalDate;
  schedules: readonly CoverageScheduleRule[];
  horizonDays?: number;
  maxLookaheadDays?: number;
}): CommonCoverageReport {
  const horizonDays = params.horizonDays ?? 28;
  const maxLookaheadDays = params.maxLookaheadDays ?? 730;
  if (!Number.isInteger(horizonDays) || horizonDays < 1) {
    throw new Error(`horizonDays must be integer >= 1, got ${horizonDays}`);
  }

  const commonRules = params.schedules.filter(
    (s) => s.childProfileId === params.childProfileId && s.category === "COMMON",
  );

  const fromIdx = toEpochDayIndex(params.fromLocalDate);
  let maxValidityEndIdx = fromIdx + horizonDays - 1;
  for (const rule of commonRules) {
    const endIdx = toEpochDayIndex(rule.validityEndDate);
    if (endIdx + 1 > maxValidityEndIdx) {
      maxValidityEndIdx = endIdx + 1;
    }
  }
  const scanEndIdx = Math.min(maxValidityEndIdx, fromIdx + maxLookaheadDays);

  const checkDate = (dayIdx: number, date: LocalDate): CoverageDayStatus => {
    const isoWeekday = getIsoWeekday(date);
    let coveredByRecurring = false;
    let coveredByOneOff = false;
    for (const rule of commonRules) {
      if (
        dayIdx < toEpochDayIndex(rule.validityStartDate) ||
        dayIdx > toEpochDayIndex(rule.validityEndDate)
      ) {
        continue;
      }
      if (rule.kind === "DAILY") {
        coveredByRecurring = true;
      } else if (rule.kind === "WEEKLY" && rule.weekdays?.includes(isoWeekday)) {
        coveredByRecurring = true;
      } else if (rule.kind === "ONE_OFF" && rule.validityStartDate === date) {
        coveredByOneOff = true;
      }
    }
    return {
      date,
      isoWeekday,
      coveredByRecurring,
      coveredByOneOff,
      isCovered: coveredByRecurring || coveredByOneOff,
    };
  };

  const horizonStatuses: CoverageDayStatus[] = [];
  for (let offset = 0; offset < horizonDays; offset += 1) {
    const idx = fromIdx + offset;
    horizonStatuses.push(checkDate(idx, fromEpochDayIndex(idx)));
  }

  // Recurring weekday check at fromLocalDate (separating one-offs from recurring weekly coverage, AC-100)
  const coveredWeekdays = new Set<number>();
  for (const rule of commonRules) {
    if (
      fromIdx < toEpochDayIndex(rule.validityStartDate) ||
      fromIdx > toEpochDayIndex(rule.validityEndDate)
    ) {
      continue;
    }
    if (rule.kind === "DAILY") {
      for (const wd of [1, 2, 3, 4, 5, 6, 7] as const) {
        coveredWeekdays.add(wd);
      }
    } else if (rule.kind === "WEEKLY" && rule.weekdays) {
      for (const wd of rule.weekdays) {
        coveredWeekdays.add(wd);
      }
    }
  }
  const missingRecurringWeekdaysAtStart = ([1, 2, 3, 4, 5, 6, 7] as const).filter(
    (wd) => !coveredWeekdays.has(wd),
  );

  // Scan forward through scanEndIdx for the next uncovered date (even beyond 28 days, AC-099)
  let nextKnownGapDate: LocalDate | null = null;
  let gapIdx = -1;
  for (let idx = fromIdx; idx <= scanEndIdx; idx += 1) {
    const status = checkDate(idx, fromEpochDayIndex(idx));
    if (!status.isCovered) {
      nextKnownGapDate = status.date;
      gapIdx = idx;
      break;
    }
  }

  let gapRestoredLater = false;
  if (gapIdx !== -1) {
    for (let idx = gapIdx + 1; idx <= scanEndIdx; idx += 1) {
      if (checkDate(idx, fromEpochDayIndex(idx)).coveredByRecurring) {
        gapRestoredLater = true;
        break;
      }
    }
  }

  // If no schedules cover past scanEndIdx and no gap was found inside scanEndIdx, check one day after last validityEnd
  if (nextKnownGapDate === null) {
    const dayAfterAll = addDaysLocalDate(fromEpochDayIndex(scanEndIdx), 1);
    const afterIdx = toEpochDayIndex(dayAfterAll);
    if (!checkDate(afterIdx, dayAfterAll).isCovered) {
      nextKnownGapDate = dayAfterAll;
      gapRestoredLater = false;
    }
  }

  return {
    childProfileId: params.childProfileId,
    fromLocalDate: params.fromLocalDate,
    horizonDays,
    horizonStatuses,
    missingRecurringWeekdaysAtStart,
    nextKnownGapDate,
    gapRestoredLater,
    advisoryReminderKey: COVERAGE_ADVISORY_REMINDER,
  };
}
