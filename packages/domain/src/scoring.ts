import {
  formatMicroPoints,
  MICRO_SCALE,
  multiplyMicroExact,
  parseTwoDecimalInput,
  type MicroPoints,
} from "./decimal.js";

export type TaskCategory = "PERSONAL" | "COMMON";
export type ParticipationLevel = "NEGATIVE" | "NEUTRAL" | "POSITIVE";
export type FinalOutcome =
  | "APPROVED_FULL"
  | "ACCEPTED_INCOMPLETE"
  | "REJECTED"
  | "NOT_COMPLETED";

export const DEFAULT_CATEGORY_MULTIPLIERS: Record<TaskCategory, string> = {
  PERSONAL: "1",
  COMMON: "2",
};

export const PARTICIPATION_FACTORS_MICRO: Record<ParticipationLevel, MicroPoints> = {
  NEGATIVE: 500_000n,
  NEUTRAL: 1_000_000n,
  POSITIVE: 1_500_000n,
};

const HALF_MICRO = 500_000n;

export interface StandardPointsInput {
  basePoints: string | number;
  categoryMultiplier: string | number;
}

/**
 * Compute B = basePoints * categoryMultiplier in exact 10^-6 MicroPoints (D06, ED-03).
 */
export function computeStandardPointsMicro(input: StandardPointsInput): MicroPoints {
  const baseMicro = parseTwoDecimalInput(input.basePoints, {
    allowZero: true,
    label: "basePoints",
  });
  const multMicro = parseTwoDecimalInput(input.categoryMultiplier, {
    allowZero: false,
    label: "categoryMultiplier",
  });
  return multiplyMicroExact(baseMicro, multMicro);
}

export interface AwardCalculationInput {
  standardPointsMicro: MicroPoints;
  outcome: FinalOutcome;
  participation: ParticipationLevel;
  isRawLate: boolean;
  isRedo: boolean;
  hasTechnicalLatenessException?: boolean;
  technicalExceptionReason?: string;
}

export interface AwardCalculationResult {
  standardPointsMicro: MicroPoints;
  awardMicro: MicroPoints;
  awardFormatted: string;
  branch: "UNRESTRICTED" | "RESTRICTED" | "ZERO";
  effectiveLateForScoring: boolean;
  technicalExceptionApplied: boolean;
  isRawLate: boolean;
  onTimeFirstAttemptBadgeEligible: boolean;
}

/**
 * Exact D06 / ED-03 / ED-18 scoring engine:
 * - REJECTED / NOT_COMPLETED -> 0
 * - Unrestricted (APPROVED_FULL && !effectiveLate && !isRedo) -> B * E
 * - Restricted (effectiveLate || isRedo || ACCEPTED_INCOMPLETE) -> min(0.5 * B * E, 0.5 * B)
 *   applied strictly once (no double halving for late + redo + incomplete).
 * - Technical lateness exception (ED-18) clears scoring lateness penalty on APPROVED_FULL only,
 *   preserving raw lateness and withholding On-time first-attempt badge eligibility.
 */
export function calculateAward(input: AwardCalculationInput): AwardCalculationResult {
  if (input.standardPointsMicro < 0n) {
    throw new Error("standardPointsMicro cannot be negative");
  }

  if (input.outcome === "REJECTED" || input.outcome === "NOT_COMPLETED") {
    return {
      standardPointsMicro: input.standardPointsMicro,
      awardMicro: 0n,
      awardFormatted: "0",
      branch: "ZERO",
      effectiveLateForScoring: input.isRawLate,
      technicalExceptionApplied: false,
      isRawLate: input.isRawLate,
      onTimeFirstAttemptBadgeEligible: false,
    };
  }

  const wantsTechException = input.hasTechnicalLatenessException === true;
  if (wantsTechException && (!input.technicalExceptionReason || !input.technicalExceptionReason.trim())) {
    throw new Error("Documented technicalExceptionReason is required when hasTechnicalLatenessException is true");
  }

  const technicalExceptionApplied =
    wantsTechException && input.isRawLate && input.outcome === "APPROVED_FULL";
  const effectiveLateForScoring = technicalExceptionApplied ? false : input.isRawLate;

  const isRestricted =
    effectiveLateForScoring || input.isRedo || input.outcome === "ACCEPTED_INCOMPLETE";

  const factorE = PARTICIPATION_FACTORS_MICRO[input.participation];
  const onTimeFirstAttemptBadgeEligible =
    input.outcome === "APPROVED_FULL" && !input.isRawLate && !input.isRedo;

  if (!isRestricted) {
    const awardMicro = multiplyMicroExact(input.standardPointsMicro, factorE);
    return {
      standardPointsMicro: input.standardPointsMicro,
      awardMicro,
      awardFormatted: formatMicroPoints(awardMicro),
      branch: "UNRESTRICTED",
      effectiveLateForScoring,
      technicalExceptionApplied,
      isRawLate: input.isRawLate,
      onTimeFirstAttemptBadgeEligible,
    };
  }

  // Restricted branch: min(0.5 * B * E, 0.5 * B) calculated in exact 10^-12 then checked exact to 10^-6.
  const halfBProduct = input.standardPointsMicro * HALF_MICRO;
  if (halfBProduct % MICRO_SCALE !== 0n) {
    throw new Error("Non-exact half-B calculation");
  }
  const halfB = halfBProduct / MICRO_SCALE;

  const halfBEProduct = halfBProduct * factorE;
  const scale12 = MICRO_SCALE * MICRO_SCALE;
  if (halfBEProduct % scale12 !== 0n) {
    throw new Error("Non-exact 0.5 * B * E calculation");
  }
  const halfBE = halfBEProduct / scale12;

  const awardMicro = halfBE < halfB ? halfBE : halfB;
  return {
    standardPointsMicro: input.standardPointsMicro,
    awardMicro,
    awardFormatted: formatMicroPoints(awardMicro),
    branch: "RESTRICTED",
    effectiveLateForScoring,
    technicalExceptionApplied,
    isRawLate: input.isRawLate,
    onTimeFirstAttemptBadgeEligible: false,
  };
}
