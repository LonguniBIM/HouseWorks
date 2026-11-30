import { addDaysLocalDate, formatLocalDate, parseLocalDate, type LocalDate } from "./periods.js";

export type CalendarWallTimeErrorCode =
  | "INVALID_TIMEZONE"
  | "INVALID_WALL_TIME"
  | "NONEXISTENT_WALL_TIME"
  | "AMBIGUOUS_WALL_TIME";

export class CalendarWallTimeError extends Error {
  readonly code: CalendarWallTimeErrorCode;

  constructor(code: CalendarWallTimeErrorCode, message: string) {
    super(message);
    this.name = "CalendarWallTimeError";
    this.code = code;
  }
}

interface ZoneParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

const WALL_TIME_RE = /^(\d{2}):(\d{2})(?::(\d{2}))?$/;
const FORMATTER_CACHE = new Map<string, Intl.DateTimeFormat>();

function getZoneFormatter(ianaZone: string): Intl.DateTimeFormat {
  const cached = FORMATTER_CACHE.get(ianaZone);
  if (cached) {
    return cached;
  }
  let fmt: Intl.DateTimeFormat;
  try {
    fmt = new Intl.DateTimeFormat("en-CA", {
      timeZone: ianaZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    });
  } catch {
    throw new CalendarWallTimeError("INVALID_TIMEZONE", `Unsupported IANA timezone '${ianaZone}'`);
  }
  FORMATTER_CACHE.set(ianaZone, fmt);
  return fmt;
}

function getZoneParts(utcMs: number, ianaZone: string): ZoneParts {
  if (!Number.isFinite(utcMs)) {
    throw new Error(`Invalid UTC millisecond timestamp: ${utcMs}`);
  }
  const fmt = getZoneFormatter(ianaZone);
  const parts = fmt.formatToParts(utcMs);
  let year = 0;
  let month = 0;
  let day = 0;
  let hour = 0;
  let minute = 0;
  let second = 0;

  for (const part of parts) {
    if (part.type === "year") year = Number(part.value);
    else if (part.type === "month") month = Number(part.value);
    else if (part.type === "day") day = Number(part.value);
    else if (part.type === "hour") hour = Number(part.value) % 24;
    else if (part.type === "minute") minute = Number(part.value);
    else if (part.type === "second") second = Number(part.value);
  }
  return { year, month, day, hour, minute, second };
}

function zoneOffsetMsAt(utcMs: number, ianaZone: string): number {
  const p = getZoneParts(utcMs, ianaZone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  const flooredSec = Math.floor(utcMs / 1000) * 1000;
  return asUtc - flooredSec;
}

/** Convert UTC epoch ms to household local YYYY-MM-DD (ED-01). */
export function toLocalDate(utcMs: number, ianaZone: string): LocalDate {
  const p = getZoneParts(utcMs, ianaZone);
  return formatLocalDate(p.year, p.month, p.day);
}

/**
 * Resolve a household local date + wall time (HH:MM or HH:MM:SS) to UTC epoch ms.
 * Explicitly rejects nonexistent (spring-forward) and ambiguous (fall-back without disambiguation)
 * wall times per ED-01 / AC-117.
 */
export function resolveLocalWallTimeToUtcMs(
  localDate: LocalDate,
  wallTime: string,
  ianaZone: string,
  disambiguate?: "earlier" | "later",
): number {
  const { year, month, day } = parseLocalDate(localDate);
  const tm = WALL_TIME_RE.exec(wallTime.trim());
  if (!tm) {
    throw new CalendarWallTimeError(
      "INVALID_WALL_TIME",
      `Invalid wall time '${wallTime}', expected HH:MM or HH:MM:SS`,
    );
  }
  const hour = Number(tm[1]);
  const minute = Number(tm[2]);
  const second = tm[3] !== undefined ? Number(tm[3]) : 0;
  if (hour > 23 || minute > 59 || second > 59) {
    throw new CalendarWallTimeError("INVALID_WALL_TIME", `Out-of-range wall time '${wallTime}'`);
  }

  const targetUtcApprox = Date.UTC(year, month - 1, day, hour, minute, second);
  const candidateOffsets = new Set<number>([
    zoneOffsetMsAt(targetUtcApprox - 86_400_000, ianaZone),
    zoneOffsetMsAt(targetUtcApprox - 3_600_000, ianaZone),
    zoneOffsetMsAt(targetUtcApprox, ianaZone),
    zoneOffsetMsAt(targetUtcApprox + 3_600_000, ianaZone),
    zoneOffsetMsAt(targetUtcApprox + 86_400_000, ianaZone),
  ]);

  const matches: number[] = [];
  for (const offsetMs of candidateOffsets) {
    const candUtc = targetUtcApprox - offsetMs;
    const p = getZoneParts(candUtc, ianaZone);
    if (
      p.year === year &&
      p.month === month &&
      p.day === day &&
      p.hour === hour &&
      p.minute === minute &&
      p.second === second
    ) {
      matches.push(candUtc);
    }
  }

  matches.sort((a, b) => a - b);

  if (matches.length === 0) {
    throw new CalendarWallTimeError(
      "NONEXISTENT_WALL_TIME",
      `Nonexistent local wall time ${localDate}T${wallTime} in ${ianaZone} (ED-01 DST gap)`,
    );
  }

  if (matches.length > 1) {
    if (!disambiguate) {
      throw new CalendarWallTimeError(
        "AMBIGUOUS_WALL_TIME",
        `Ambiguous local wall time ${localDate}T${wallTime} in ${ianaZone} (ED-01 DST overlap)`,
      );
    }
    const chosen = disambiguate === "earlier" ? matches[0] : matches[matches.length - 1];
    if (chosen === undefined) {
      throw new Error("Unexpected empty match list");
    }
    return chosen;
  }

  const single = matches[0];
  if (single === undefined) {
    throw new Error("Unexpected missing match");
  }
  return single;
}

export interface LocalDayWindow {
  localDate: LocalDate;
  ianaZone: string;
  startMs: number;
  endMs: number;
  durationMs: number;
}

/**
 * Resolve the first UTC millisecond belonging to `localDate` in `ianaZone`.
 * Handles DST transitions at 00:00 local midnight (e.g., America/Santiago, America/Havana)
 * where 00:00:00 does not exist and the local day begins at 01:00:00 (ED-01, AC-117).
 */
export function resolveDayStartUtcMs(localDate: LocalDate, ianaZone: string): number {
  try {
    return resolveLocalWallTimeToUtcMs(localDate, "00:00:00", ianaZone, "earlier");
  } catch (err) {
    if (!(err instanceof CalendarWallTimeError) || err.code !== "NONEXISTENT_WALL_TIME") {
      throw err;
    }
  }

  const { year, month, day } = parseLocalDate(localDate);
  const utcMid = Date.UTC(year, month - 1, day, 0, 0, 0);
  // Bounded binary search over [utcMid - 18h, utcMid + 18h] for first instant whose localDate >= target
  let low = utcMid - 18 * 3_600_000;
  let high = utcMid + 18 * 3_600_000;
  while (low < high) {
    const mid = low + Math.floor((high - low) / 2);
    if (toLocalDate(mid, ianaZone) >= localDate) {
      high = mid;
    } else {
      low = mid + 1;
    }
  }
  if (toLocalDate(low, ianaZone) !== localDate) {
    throw new CalendarWallTimeError(
      "NONEXISTENT_WALL_TIME",
      `Unable to resolve day start for ${localDate} in ${ianaZone}`,
    );
  }
  return low;
}

/**
 * Resolve [local midnight inclusive, next local midnight exclusive) in the household IANA zone.
 * Handles 23h spring-forward (including 00:00 DST gaps) and 25h fall-back DST days (ED-01, AC-117).
 */
export function getLocalDayWindow(localDate: LocalDate, ianaZone: string): LocalDayWindow {
  const startMs = resolveDayStartUtcMs(localDate, ianaZone);
  const nextDate = addDaysLocalDate(localDate, 1);
  const endMs = resolveDayStartUtcMs(nextDate, ianaZone);
  return {
    localDate,
    ianaZone,
    startMs,
    endMs,
    durationMs: endMs - startMs,
  };
}

export interface AttemptTimingInput {
  startMs: number;
  durationMs: number;
  deadlineMs: number;
  dayCloseMs: number;
  completionMs: number;
}

export interface AttemptTimingEvaluation {
  effectiveOnTimeCutoffMs: number;
  isTimely: boolean;
  isWithinExecutionDay: boolean;
}

/**
 * Enforce strict `<` boundaries per ED-02 / A03 / A04 / A05 / AC-116:
 * - Timely iff c < min(s + d, h); equality is late.
 * - Executable submission iff c < x; equality at day close is rejected.
 */
export function evaluateAttemptTiming(input: AttemptTimingInput): AttemptTimingEvaluation {
  if (
    !Number.isFinite(input.startMs) ||
    !Number.isFinite(input.durationMs) ||
    !Number.isFinite(input.deadlineMs) ||
    !Number.isFinite(input.dayCloseMs) ||
    !Number.isFinite(input.completionMs)
  ) {
    throw new Error("All attempt timing timestamps and durationMs must be finite numbers");
  }
  if (input.durationMs <= 0) {
    throw new Error("durationMs must be positive");
  }
  const durationLimitMs = input.startMs + input.durationMs;
  const effectiveOnTimeCutoffMs =
    durationLimitMs < input.deadlineMs ? durationLimitMs : input.deadlineMs;

  return {
    effectiveOnTimeCutoffMs,
    isTimely: input.completionMs < effectiveOnTimeCutoffMs,
    isWithinExecutionDay: input.completionMs < input.dayCloseMs,
  };
}
