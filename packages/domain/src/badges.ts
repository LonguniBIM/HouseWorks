import type { FinalOutcome, TaskCategory } from "./scoring.js";

export type CoreBadgeId = "DILIGENCE" | "ON_TIME" | "HOUSEHOLD_HELPER" | "PERSISTENCE";

export const CORE_BADGE_BASES: Record<CoreBadgeId, number> = {
  DILIGENCE: 100,
  ON_TIME: 50,
  HOUSEHOLD_HELPER: 50,
  PERSISTENCE: 5,
};

export interface BadgeCandidateOccurrence {
  occurrenceId: string;
  category: TaskCategory;
  finalOutcome: FinalOutcome | "UNFINALIZED";
  isRawOnTime: boolean;
  hasRedoRequested: boolean;
  hasAcceptedRedo: boolean;
}

export interface BadgeProgress {
  badgeId: CoreBadgeId;
  count: number;
  basePerTier: number;
  tier: number;
  nextTierTarget: number;
}

export type BadgeSummary = Record<CoreBadgeId, BadgeProgress>;

/**
 * Compute the 4 core cumulative badge counts and tiers (D11, ED-18, ED-19, AC-080..AC-085):
 * - Diligence (base 100): any APPROVED_FULL
 * - On-time (base 50): APPROVED_FULL && isRawOnTime && !hasRedoRequested (technical exception cannot grant)
 * - Household helper (base 50): APPROVED_FULL && COMMON
 * - Persistence (base 5): APPROVED_FULL && hasAcceptedRedo (either redo purpose; requested-but-failed excluded)
 * Counts each unique occurrenceId at most once.
 */
export function computeBadges(occurrences: readonly BadgeCandidateOccurrence[]): BadgeSummary {
  const seen = new Map<string, BadgeCandidateOccurrence>();
  const counts: Record<CoreBadgeId, number> = {
    DILIGENCE: 0,
    ON_TIME: 0,
    HOUSEHOLD_HELPER: 0,
    PERSISTENCE: 0,
  };

  for (const occ of occurrences) {
    const existing = seen.get(occ.occurrenceId);
    if (existing) {
      if (
        existing.finalOutcome !== occ.finalOutcome ||
        existing.category !== occ.category ||
        existing.isRawOnTime !== occ.isRawOnTime ||
        existing.hasRedoRequested !== occ.hasRedoRequested ||
        existing.hasAcceptedRedo !== occ.hasAcceptedRedo
      ) {
        throw new Error(`Conflicting duplicate occurrence fact for ${occ.occurrenceId}`);
      }
      continue;
    }
    seen.set(occ.occurrenceId, occ);

    if (occ.finalOutcome !== "APPROVED_FULL") {
      continue;
    }

    counts.DILIGENCE += 1;
    if (occ.isRawOnTime && !occ.hasRedoRequested) {
      counts.ON_TIME += 1;
    }
    if (occ.category === "COMMON") {
      counts.HOUSEHOLD_HELPER += 1;
    }
    if (occ.hasAcceptedRedo) {
      counts.PERSISTENCE += 1;
    }
  }

  return {
    DILIGENCE: makeProgress("DILIGENCE", counts.DILIGENCE),
    ON_TIME: makeProgress("ON_TIME", counts.ON_TIME),
    HOUSEHOLD_HELPER: makeProgress("HOUSEHOLD_HELPER", counts.HOUSEHOLD_HELPER),
    PERSISTENCE: makeProgress("PERSISTENCE", counts.PERSISTENCE),
  };
}

function makeProgress(badgeId: CoreBadgeId, count: number): BadgeProgress {
  const basePerTier = CORE_BADGE_BASES[badgeId];
  const tier = Math.floor(count / basePerTier);
  return {
    badgeId,
    count,
    basePerTier,
    tier,
    nextTierTarget: (tier + 1) * basePerTier,
  };
}
