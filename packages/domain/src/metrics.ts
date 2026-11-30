import {
  formatRationalTwoDecimals,
  rational,
  type MicroPoints,
  type Rational,
} from "./decimal.js";
import type { FinalOutcome } from "./scoring.js";

export interface DashboardOccurrenceFact {
  occurrenceId: string;
  isExcused: boolean;
  hasAcceptedInitialSubmission: boolean;
  isClosedWithoutSubmission: boolean;
  finalOutcome: FinalOutcome | "UNFINALIZED";
  isRawOnTimeFirstAttemptNoRedo: boolean;
  finalAwardMicro: MicroPoints | null;
}

export interface DashboardCohortMetrics {
  assigned: number;
  excused: number;
  eligible: number;
  submitted: number;
  approvedFull: number;
  acceptedIncomplete: number;
  closedWithoutSubmission: number;
  pendingCount: number;
  unresolvedCount: number;
  completionRate: Rational | null;
  completionRateDisplay: string;
  onTimeFirstAttemptRate: Rational | null;
  onTimeFirstAttemptRateDisplay: string;
  awardedPointsMicro: MicroPoints;
}

/**
 * Compute exact ED-14 dashboard counts and metric denominators over unique original occurrences
 * (AC-104, AC-105, AC-122). Empty denominators yield null and "N/A".
 */
export function computeDashboardMetrics(
  occurrences: readonly DashboardOccurrenceFact[],
): DashboardCohortMetrics {
  const seen = new Set<string>();
  let assigned = 0;
  let excused = 0;
  let submitted = 0;
  let approvedFull = 0;
  let acceptedIncomplete = 0;
  let closedWithoutSubmission = 0;
  let pendingCount = 0;
  let unresolvedCount = 0;
  let onTimeFirstAttemptFullApprovals = 0;
  let awardedPointsMicro = 0n;

  for (const occ of occurrences) {
    if (seen.has(occ.occurrenceId)) {
      continue;
    }
    seen.add(occ.occurrenceId);
    assigned += 1;

    if (occ.isExcused) {
      excused += 1;
      continue;
    }

    if (occ.hasAcceptedInitialSubmission) {
      submitted += 1;
    }
    if (occ.isClosedWithoutSubmission) {
      closedWithoutSubmission += 1;
    }

    if (occ.finalOutcome === "APPROVED_FULL") {
      approvedFull += 1;
      if (occ.isRawOnTimeFirstAttemptNoRedo) {
        onTimeFirstAttemptFullApprovals += 1;
      }
    } else if (occ.finalOutcome === "ACCEPTED_INCOMPLETE") {
      acceptedIncomplete += 1;
    } else if (occ.finalOutcome === "UNFINALIZED") {
      unresolvedCount += 1;
      if (occ.hasAcceptedInitialSubmission) {
        pendingCount += 1;
      }
    }

    if (occ.finalOutcome !== "UNFINALIZED" && occ.finalAwardMicro !== null) {
      awardedPointsMicro += occ.finalAwardMicro;
    }
  }

  const eligible = assigned - excused;
  const completionRate = eligible > 0 ? rational(BigInt(approvedFull), BigInt(eligible)) : null;
  const onTimeFirstAttemptRate =
    approvedFull > 0
      ? rational(BigInt(onTimeFirstAttemptFullApprovals), BigInt(approvedFull))
      : null;

  return {
    assigned,
    excused,
    eligible,
    submitted,
    approvedFull,
    acceptedIncomplete,
    closedWithoutSubmission,
    pendingCount,
    unresolvedCount,
    completionRate,
    completionRateDisplay: formatRatePercent(completionRate),
    onTimeFirstAttemptRate,
    onTimeFirstAttemptRateDisplay: formatRatePercent(onTimeFirstAttemptRate),
    awardedPointsMicro,
  };
}

function formatRatePercent(rate: Rational | null): string {
  if (rate === null) {
    return "N/A";
  }
  const pct = rational(rate.num * 100n, rate.den);
  return `${formatRationalTwoDecimals(pct)}%`;
}
