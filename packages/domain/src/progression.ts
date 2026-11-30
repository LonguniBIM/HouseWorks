import {
  compareRational,
  divRational,
  floorRational,
  formatRationalTwoDecimals,
  rational,
  RATIONAL_ZERO,
  addRational,
  subRational,
  type MicroPoints,
  type Rational,
} from "./decimal.js";

export const LEVEL_THRESHOLDS_L1_TO_L10: readonly bigint[] = [
  0n,
  7n,
  14n,
  21n,
  28n,
  42n,
  56n,
  70n,
  84n,
  98n,
] as const;

export function levelThreshold(level: number): bigint {
  if (!Number.isInteger(level) || level < 1) {
    throw new Error(`Level must be an integer >= 1, got ${level}`);
  }
  if (level <= 10) {
    const val = LEVEL_THRESHOLDS_L1_TO_L10[level - 1];
    if (val === undefined) {
      throw new Error(`Missing level threshold for L${level}`);
    }
    return val;
  }
  return 98n + 30n * BigInt(level - 10);
}

export interface PeriodProgressionInput {
  periodId: string;
  awardedPointsMicro: MicroPoints;
  plannedTotalMicroS: MicroPoints;
  eligibleDaysCountD: number;
}

/**
 * Exact rational lifetime normalized progress: U = sum(P_k * D_k / S_k)
 * without intermediate rounding (D09, ED-03, AC-070, AC-071, AC-121).
 */
export function computeNormalizedU(contributions: readonly PeriodProgressionInput[]): Rational {
  let total = RATIONAL_ZERO;
  for (const item of contributions) {
    if (item.awardedPointsMicro < 0n) {
      throw new Error(`Period ${item.periodId} awardedPointsMicro cannot be negative`);
    }
    if (!Number.isInteger(item.eligibleDaysCountD) || item.eligibleDaysCountD <= 0) {
      throw new Error(`Period ${item.periodId} D_k must be integer > 0`);
    }
    if (item.awardedPointsMicro === 0n) {
      continue;
    }
    if (item.plannedTotalMicroS <= 0n) {
      throw new Error(`Period ${item.periodId} S_k must be > 0 (NO_BUDGET periods cannot contribute awards)`);
    }
    const term = rational(
      item.awardedPointsMicro * BigInt(item.eligibleDaysCountD),
      item.plannedTotalMicroS,
    );
    total = addRational(total, term);
  }
  return total;
}

export interface LevelResolution {
  level: number;
  totalU: Rational;
  displayU: string;
  currentThreshold: bigint;
  nextThreshold: bigint;
  withinLevelProgress: Rational;
  withinLevelPercentDisplay: string;
}

/**
 * Resolve exact level L and within-level progress (U - T(L)) / (T(L+1) - T(L))
 * using exact rational comparisons (D09, ED-03, AC-076).
 */
export function resolveLevel(totalU: Rational): LevelResolution {
  if (compareRational(totalU, RATIONAL_ZERO) < 0) {
    throw new Error("Normalized progress U cannot be negative");
  }

  let level = 1;
  const l10Threshold = rational(98n, 1n);

  if (compareRational(totalU, l10Threshold) >= 0) {
    const excess = subRational(totalU, l10Threshold);
    const stepsAbove10 = floorRational(divRational(excess, rational(30n, 1n)));
    let levelBig = 10n + stepsAbove10;
    while (compareRational(totalU, rational(98n + 30n * (levelBig + 1n - 10n), 1n)) >= 0) {
      levelBig += 1n;
    }
    while (levelBig > 10n && compareRational(totalU, rational(98n + 30n * (levelBig - 10n), 1n)) < 0) {
      levelBig -= 1n;
    }
    if (levelBig > BigInt(Number.MAX_SAFE_INTEGER)) {
      throw new Error(`Resolved level ${levelBig.toString()} exceeds MAX_SAFE_INTEGER`);
    }
    level = Number(levelBig);
  } else {
    for (let candidate = 10; candidate >= 1; candidate -= 1) {
      if (compareRational(totalU, rational(levelThreshold(candidate), 1n)) >= 0) {
        level = candidate;
        break;
      }
    }
  }

  const currentThreshold = levelThreshold(level);
  const nextThreshold = levelThreshold(level + 1);
  const span = nextThreshold - currentThreshold;
  const withinLevelProgress = divRational(
    subRational(totalU, rational(currentThreshold, 1n)),
    rational(span, 1n),
  );
  const pctRational = rational(withinLevelProgress.num * 100n, withinLevelProgress.den);

  return {
    level,
    totalU,
    displayU: formatRationalTwoDecimals(totalU),
    currentThreshold,
    nextThreshold,
    withinLevelProgress,
    withinLevelPercentDisplay: `${formatRationalTwoDecimals(pctRational)}%`,
  };
}
