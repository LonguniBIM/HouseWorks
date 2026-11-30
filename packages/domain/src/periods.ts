import { MICRO_SCALE, rational, type MicroPoints, type Rational } from "./decimal.js";
import type { TaskCategory } from "./scoring.js";

/** ISO calendar date string YYYY-MM-DD in the household's IANA timezone. */
export type LocalDate = string;

const LOCAL_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_DAY = 86_400_000;

export interface ParsedLocalDate {
  year: number;
  month: number;
  day: number;
}

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function daysInMonth(year: number, month: number): number {
  switch (month) {
    case 1:
    case 3:
    case 5:
    case 7:
    case 8:
    case 10:
    case 12:
      return 31;
    case 4:
    case 6:
    case 9:
    case 11:
      return 30;
    case 2:
      return isLeapYear(year) ? 29 : 28;
    default:
      throw new Error(`Invalid month ${month}`);
  }
}

export function parseLocalDate(localDate: LocalDate): ParsedLocalDate {
  const m = LOCAL_DATE_RE.exec(localDate);
  if (!m) {
    throw new Error(`Invalid LocalDate format '${localDate}', expected YYYY-MM-DD`);
  }
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12) {
    throw new Error(`Invalid month in LocalDate '${localDate}'`);
  }
  const maxDay = daysInMonth(year, month);
  if (day < 1 || day > maxDay) {
    throw new Error(`Invalid day in LocalDate '${localDate}'`);
  }
  return { year, month, day };
}

export function formatLocalDate(year: number, month: number, day: number): LocalDate {
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function toEpochDayIndex(localDate: LocalDate): number {
  const { year, month, day } = parseLocalDate(localDate);
  return Math.floor(Date.UTC(year, month - 1, day) / MS_PER_DAY);
}

export function fromEpochDayIndex(dayIndex: number): LocalDate {
  const dt = new Date(dayIndex * MS_PER_DAY);
  return formatLocalDate(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

export function addDaysLocalDate(localDate: LocalDate, deltaDays: number): LocalDate {
  if (!Number.isInteger(deltaDays)) {
    throw new Error(`deltaDays must be integer, got ${deltaDays}`);
  }
  return fromEpochDayIndex(toEpochDayIndex(localDate) + deltaDays);
}

export function diffDaysInclusive(startDate: LocalDate, endDate: LocalDate): number {
  const startIdx = toEpochDayIndex(startDate);
  const endIdx = toEpochDayIndex(endDate);
  if (endIdx < startIdx) {
    throw new Error(`endDate (${endDate}) precedes startDate (${startDate})`);
  }
  return endIdx - startIdx + 1;
}

/** ISO weekday: 1 = Monday .. 7 = Sunday. */
export function getIsoWeekday(localDate: LocalDate): 1 | 2 | 3 | 4 | 5 | 6 | 7 {
  const { year, month, day } = parseLocalDate(localDate);
  const utcDay = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return (utcDay === 0 ? 7 : utcDay) as 1 | 2 | 3 | 4 | 5 | 6 | 7;
}

export type ReviewPeriodIndex = 1 | 2 | 3;

export interface ReviewPeriodWindow {
  periodId: string;
  schoolYearStartYear: number;
  periodIndex: ReviewPeriodIndex;
  canonicalStartDate: LocalDate;
  startDate: LocalDate;
  endDate: LocalDate;
  eligibleDaysD: number;
  isClippedFirstPeriod: boolean;
}

/**
 * Resolve the canonical 4-month period containing `localDate` (D10):
 * - Period 1: Sep 1 – Dec 31 (122d)
 * - Period 2: Jan 1 – Apr 30 (120d, or 121d in leap year)
 * - Period 3: May 1 – Aug 31 (123d)
 * Clips the start of the first participation period to `participationStartDate` with zero prehistory.
 */
export function getPeriodForLocalDate(
  localDate: LocalDate,
  participationStartDate: LocalDate,
): ReviewPeriodWindow {
  if (toEpochDayIndex(localDate) < toEpochDayIndex(participationStartDate)) {
    throw new Error(
      `Date ${localDate} precedes child participationStartDate ${participationStartDate} (D10 forbids prehistory)`,
    );
  }

  const { year, month } = parseLocalDate(localDate);
  let periodIndex: ReviewPeriodIndex;
  let schoolYearStartYear: number;
  let canonicalStartDate: LocalDate;
  let endDate: LocalDate;

  if (month >= 9) {
    periodIndex = 1;
    schoolYearStartYear = year;
    canonicalStartDate = formatLocalDate(year, 9, 1);
    endDate = formatLocalDate(year, 12, 31);
  } else if (month <= 4) {
    periodIndex = 2;
    schoolYearStartYear = year - 1;
    canonicalStartDate = formatLocalDate(year, 1, 1);
    endDate = formatLocalDate(year, 4, 30);
  } else {
    periodIndex = 3;
    schoolYearStartYear = year - 1;
    canonicalStartDate = formatLocalDate(year, 5, 1);
    endDate = formatLocalDate(year, 8, 31);
  }

  const partIdx = toEpochDayIndex(participationStartDate);
  const canonIdx = toEpochDayIndex(canonicalStartDate);
  const isClippedFirstPeriod = partIdx > canonIdx;
  const startDate = isClippedFirstPeriod ? participationStartDate : canonicalStartDate;

  return {
    periodId: `SY${schoolYearStartYear}-P${periodIndex}`,
    schoolYearStartYear,
    periodIndex,
    canonicalStartDate,
    startDate,
    endDate,
    eligibleDaysD: diffDaysInclusive(startDate, endDate),
    isClippedFirstPeriod,
  };
}

export type PlannedScheduleKind = "DAILY" | "WEEKLY" | "ONE_OFF";

export interface PlannedScheduleForBaseline {
  scheduleId: string;
  category: TaskCategory;
  kind: PlannedScheduleKind;
  standardPointsMicro: MicroPoints;
  validityStartDate: LocalDate;
  validityEndDate: LocalDate;
  weekdays?: readonly (1 | 2 | 3 | 4 | 5 | 6 | 7)[];
  excludedDates?: readonly LocalDate[];
}

export type PeriodBaselineStatus = "NO_BUDGET" | "FROZEN_READY";

export interface PeriodBaseline {
  periodId: string;
  status: PeriodBaselineStatus;
  plannedTotalMicroS: MicroPoints;
  eligibleDaysCountD: number;
  dailyBudgetPointsRational: Rational;
  window: ReviewPeriodWindow;
}

/**
 * Derive exact S_k and D_k baseline over the period's eligible dates (ED-04, ED-05, AC-073, AC-074).
 * Zero planned total yields explicit NO_BUDGET rather than inventing a divisor.
 */
export function derivePeriodBaseline(
  window: ReviewPeriodWindow,
  plannedSchedules: readonly PlannedScheduleForBaseline[],
): PeriodBaseline {
  const startIdx = toEpochDayIndex(window.startDate);
  const endIdx = toEpochDayIndex(window.endDate);

  let totalMicroS = 0n;
  for (let dayIdx = startIdx; dayIdx <= endIdx; dayIdx += 1) {
    const curDate = fromEpochDayIndex(dayIdx);
    const weekday = getIsoWeekday(curDate);

    for (const sched of plannedSchedules) {
      if (sched.standardPointsMicro < 0n) {
        throw new Error(`Schedule ${sched.scheduleId} has negative standardPointsMicro`);
      }
      if (
        dayIdx < toEpochDayIndex(sched.validityStartDate) ||
        dayIdx > toEpochDayIndex(sched.validityEndDate)
      ) {
        continue;
      }
      if (sched.excludedDates?.includes(curDate)) {
        continue;
      }
      if (sched.kind === "DAILY") {
        totalMicroS += sched.standardPointsMicro;
      } else if (sched.kind === "WEEKLY") {
        if (sched.weekdays?.includes(weekday)) {
          totalMicroS += sched.standardPointsMicro;
        }
      } else if (sched.kind === "ONE_OFF") {
        if (sched.validityStartDate === curDate) {
          totalMicroS += sched.standardPointsMicro;
        }
      }
    }
  }

  if (totalMicroS === 0n) {
    return {
      periodId: window.periodId,
      status: "NO_BUDGET",
      plannedTotalMicroS: 0n,
      eligibleDaysCountD: window.eligibleDaysD,
      dailyBudgetPointsRational: rational(0n, 1n),
      window,
    };
  }

  return {
    periodId: window.periodId,
    status: "FROZEN_READY",
    plannedTotalMicroS: totalMicroS,
    eligibleDaysCountD: window.eligibleDaysD,
    dailyBudgetPointsRational: rational(totalMicroS, BigInt(window.eligibleDaysD) * MICRO_SCALE),
    window,
  };
}

/**
 * ED-05 / A17 guard: always checks the occurrence's ORIGINAL period baseline,
 * even when the current calendar period is NO_BUDGET.
 * NO_BUDGET blocks new own-period original starts while preserving prior-period delayed reviews
 * and valid later-date one-off redos belonging to an earlier FROZEN_READY period.
 */
export function canExecuteOccurrenceInPeriod(params: {
  occurrenceOriginalPeriodBaseline: PeriodBaseline;
  currentCalendarPeriodBaseline?: PeriodBaseline;
}): { allowed: boolean; reason?: string } {
  const { occurrenceOriginalPeriodBaseline, currentCalendarPeriodBaseline } = params;
  if (occurrenceOriginalPeriodBaseline.status === "FROZEN_READY") {
    return { allowed: true };
  }
  const isPrior =
    currentCalendarPeriodBaseline !== undefined &&
    currentCalendarPeriodBaseline.periodId !== occurrenceOriginalPeriodBaseline.periodId;
  return {
    allowed: false,
    reason: isPrior
      ? "NO_BUDGET: original period also has zero baseline"
      : "NO_BUDGET: positive original-period plan required before activating own-period original execution",
  };
}
