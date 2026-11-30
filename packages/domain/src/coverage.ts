import {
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
 * any known future gap/expiry across arbitrary validity intervals (D12, ED-15, A18, AC-097..AC-100).
 */
export function evaluateCommonCoverage(params: {
  childProfileId: string;
  fromLocalDate: LocalDate;
  schedules: readonly CoverageScheduleRule[];
  horizonDays?: number;
}): CommonCoverageReport {
  const horizonDays = params.horizonDays ?? 28;
  if (!Number.isInteger(horizonDays) || horizonDays < 1) {
    throw new Error(`horizonDays must be integer >= 1, got ${horizonDays}`);
  }

  const commonRules = params.schedules.filter(
    (s) => s.childProfileId === params.childProfileId && s.category === "COMMON",
  );

  const parsedRules = commonRules.map((rule) => ({
    rule,
    startIdx: toEpochDayIndex(rule.validityStartDate),
    endIdx: toEpochDayIndex(rule.validityEndDate),
  }));

  const fromIdx = toEpochDayIndex(params.fromLocalDate);

  const checkDate = (dayIdx: number, date: LocalDate): CoverageDayStatus => {
    const isoWeekday = getIsoWeekday(date);
    let coveredByRecurring = false;
    let coveredByOneOff = false;
    for (const entry of parsedRules) {
      if (dayIdx < entry.startIdx || dayIdx > entry.endIdx) {
        continue;
      }
      if (entry.rule.kind === "DAILY") {
        coveredByRecurring = true;
      } else if (entry.rule.kind === "WEEKLY" && entry.rule.weekdays?.includes(isoWeekday)) {
        coveredByRecurring = true;
      } else if (entry.rule.kind === "ONE_OFF" && entry.rule.validityStartDate === date) {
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
  for (const entry of parsedRules) {
    if (fromIdx < entry.startIdx || fromIdx > entry.endIdx) {
      continue;
    }
    if (entry.rule.kind === "DAILY") {
      for (const wd of [1, 2, 3, 4, 5, 6, 7] as const) {
        coveredWeekdays.add(wd);
      }
    } else if (entry.rule.kind === "WEEKLY" && entry.rule.weekdays) {
      for (const wd of entry.rule.weekdays) {
        coveredWeekdays.add(wd);
      }
    }
  }
  const missingRecurringWeekdaysAtStart = ([1, 2, 3, 4, 5, 6, 7] as const).filter(
    (wd) => !coveredWeekdays.has(wd),
  );

  // Interval-breakpoint scan across all rule validity start/end boundaries (no finite day cap, SI-03)
  const breakpointSet = new Set<number>([fromIdx]);
  let maxEndIdx = fromIdx;
  for (const entry of parsedRules) {
    if (entry.startIdx > fromIdx) {
      breakpointSet.add(entry.startIdx);
    }
    const effectiveEndIdx = entry.rule.kind === "ONE_OFF" ? entry.startIdx : entry.endIdx;
    const afterEnd = effectiveEndIdx + 1;
    if (afterEnd > fromIdx) {
      breakpointSet.add(afterEnd);
    }
    if (effectiveEndIdx > maxEndIdx) {
      maxEndIdx = effectiveEndIdx;
    }
  }
  if (parsedRules.length === 0) {
    breakpointSet.add(fromIdx + 1);
  } else {
    breakpointSet.add(maxEndIdx + 8);
  }
  const breakpoints = Array.from(breakpointSet).sort((a, b) => a - b);

  let nextKnownGapDate: LocalDate | null = null;
  let gapIdx = -1;
  let gapWeekday: (1 | 2 | 3 | 4 | 5 | 6 | 7) | null = null;

  for (let b = 0; b < breakpoints.length - 1; b += 1) {
    const segStart = breakpoints[b];
    const nextBp = breakpoints[b + 1];
    if (segStart === undefined || nextBp === undefined) {
      continue;
    }
    const segEnd = nextBp - 1;
    if (segEnd < segStart) {
      continue;
    }
    const probeEnd = Math.min(segEnd, segStart + 6);
    for (let idx = segStart; idx <= probeEnd; idx += 1) {
      const status = checkDate(idx, fromEpochDayIndex(idx));
      if (!status.isCovered) {
        nextKnownGapDate = status.date;
        gapIdx = idx;
        gapWeekday = status.isoWeekday;
        break;
      }
    }
    if (nextKnownGapDate !== null) {
      break;
    }
  }

  // Determine whether any later recurring schedule restores coverage for the gap's weekday (P1-F3)
  let gapRestoredLater = false;
  if (gapIdx !== -1 && gapWeekday !== null) {
    for (const entry of parsedRules) {
      if (entry.endIdx <= gapIdx) {
        continue;
      }
      if (entry.rule.kind === "ONE_OFF") {
        continue;
      }
      const ruleCoversGapWeekday =
        entry.rule.kind === "DAILY" ||
        (entry.rule.kind === "WEEKLY" && (entry.rule.weekdays?.includes(gapWeekday) ?? false));
      if (!ruleCoversGapWeekday) {
        continue;
      }
      // Must actually take effect after the gap date
      if (entry.startIdx > gapIdx || (entry.startIdx <= gapIdx && entry.endIdx > gapIdx + 6)) {
        // Only restored if it starts after the gap (a rule already active at gapIdx couldn't cover gapWeekday)
        if (entry.startIdx > gapIdx) {
          gapRestoredLater = true;
          break;
        }
      }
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
