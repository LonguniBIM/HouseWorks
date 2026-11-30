import type { FinalOutcome, MicroPoints, ParticipationLevel } from "@houseworks/domain";
import { sha256Hex } from "../auth/session.js";

export const INTENT_ORPHAN_TTL_MS = 24 * 3_600_000;
export const FINAL_EVIDENCE_RETENTION_MS = 72 * 3_600_000;
export const ALLOWED_EVIDENCE_MIME_TYPES: ReadonlySet<string> = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
]);

export type EvidenceStage = "BEFORE" | "AFTER" | "REDO";
export type IntentStatus = "OPEN" | "COMMITTED" | "ORPHAN_EXPIRED";
export type OccurrenceHandlingState =
  | "WAITING_EXECUTION"
  | "WAITING_REFLECTION"
  | "PARENT_PENDING"
  | "REDO_PENDING"
  | "FINAL";

export interface EvidenceIntentRecord {
  intentId: string;
  householdId: string;
  childProfileId: string;
  occurrenceId: string;
  attemptId: string;
  stage: EvidenceStage;
  objectKey: string;
  mimeType: string;
  byteSize: number;
  status: IntentStatus;
  createdAtMs: number;
  expiresAtMs: number;
  committedAtMs: number | null;
}

export interface EvidenceObjectRecord {
  objectId: string;
  intentId: string;
  householdId: string;
  childProfileId: string;
  occurrenceId: string;
  attemptId: string;
  stage: EvidenceStage;
  storageBucket: string;
  storagePath: string;
  mimeType: string;
  byteSize: number;
  isCommitted: true;
  photoDueAtMs: number | null;
  purgedAtMs: number | null;
  contentBytes: Uint8Array;
}

export interface FinalReviewRecord {
  reviewId: string;
  occurrenceId: string;
  householdId: string;
  decidedByParentId: string;
  outcome: FinalOutcome;
  participation: ParticipationLevel;
  awardMicro: MicroPoints;
  finalDecisionAtMs: number;
  photoDueAtMs: number;
}

export interface RetentionJobRecord {
  jobId: string;
  occurrenceId: string;
  householdId: string;
  dueAtMs: number;
  status: "PENDING" | "RETRYING" | "COMPLETED";
  attemptCount: number;
}

export interface OccurrenceStateRecord {
  occurrenceId: string;
  householdId: string;
  childProfileId: string;
  occurrenceVersion: number;
  handlingState: OccurrenceHandlingState;
  finalReview: FinalReviewRecord | null;
}

interface IdempotencyEntry {
  payloadHash: string;
  responseStatus: number;
  responseBody: FinalizeResponse;
}

export interface FinalizeCommandInput {
  idempotencyKey: string;
  actorParentId: string;
  householdId: string;
  occurrenceId: string;
  expectedVersion: number;
  outcome: FinalOutcome;
  participation: ParticipationLevel;
  awardMicro: MicroPoints;
  nowMs: number;
}

export interface FinalizeResponse {
  status: 200 | 403 | 404 | 409;
  code:
    | "FINALIZED"
    | "IDEMPOTENT_REPLAY"
    | "ALREADY_FINALIZED"
    | "IDEMPOTENCY_PAYLOAD_MISMATCH"
    | "INVALID_HANDLING_STATE"
    | "INVALID_AWARD_FOR_OUTCOME"
    | "VERSION_CONFLICT"
    | "FORBIDDEN"
    | "NOT_FOUND";
  replayed: boolean;
  finalReview: FinalReviewRecord | null;
  retentionJob: RetentionJobRecord | null;
}

/**
 * Local transactional contract store modeling:
 * 1. Guarded mutual exclusion between +24h orphan cleanup and Start/Submit commit (ED-11, A11, AC-066)
 * 2. Concurrent Finalize idempotency & immutable single-award finality (ED-10, A12, AC-042, AC-119)
 * 3. Instant +72h photo due scheduling on final parental decision (ED-12, A20, AC-064)
 */
export class EvidenceLifecycleStore {
  private readonly intents = new Map<string, EvidenceIntentRecord>();
  private readonly objectsById = new Map<string, EvidenceObjectRecord>();
  private readonly occurrences = new Map<string, OccurrenceStateRecord>();
  private readonly retentionJobsByOccurrence = new Map<string, RetentionJobRecord>();
  private readonly idempotencyLedger = new Map<string, IdempotencyEntry>();
  private seq = 0;

  seedOccurrence(occ: OccurrenceStateRecord): void {
    this.occurrences.set(occ.occurrenceId, { ...occ });
  }

  getOccurrence(occurrenceId: string): OccurrenceStateRecord | null {
    const occ = this.occurrences.get(occurrenceId);
    return occ ? { ...occ } : null;
  }

  getIntent(intentId: string): EvidenceIntentRecord | null {
    const item = this.intents.get(intentId);
    return item ? { ...item } : null;
  }

  getObject(objectId: string): EvidenceObjectRecord | null {
    const obj = this.objectsById.get(objectId);
    return obj ? { ...obj } : null;
  }

  getRetentionJob(occurrenceId: string): RetentionJobRecord | null {
    const job = this.retentionJobsByOccurrence.get(occurrenceId);
    return job ? { ...job } : null;
  }

  createUploadIntent(params: {
    intentId: string;
    householdId: string;
    childProfileId: string;
    occurrenceId: string;
    attemptId: string;
    stage: EvidenceStage;
    objectKey: string;
    mimeType: string;
    byteSize: number;
    nowMs: number;
  }): EvidenceIntentRecord {
    if (!ALLOWED_EVIDENCE_MIME_TYPES.has(params.mimeType)) {
      throw new Error(`Unsupported evidence MIME type: ${params.mimeType}`);
    }
    const record: EvidenceIntentRecord = {
      ...params,
      status: "OPEN",
      createdAtMs: params.nowMs,
      expiresAtMs: params.nowMs + INTENT_ORPHAN_TTL_MS,
      committedAtMs: null,
    };
    this.intents.set(params.intentId, record);
    return { ...record };
  }

  /**
   * Guarded single-winner commit transition (ED-11, A11, AC-066).
   * Once committed, evidence leaves orphan eligibility permanently.
   */
  commitIntent(params: {
    intentId: string;
    objectId: string;
    householdId: string;
    attemptId: string;
    contentBytes: Uint8Array;
    nowMs: number;
  }): { committed: boolean; reason: string; object?: EvidenceObjectRecord } {
    const intent = this.intents.get(params.intentId);
    if (!intent) {
      return { committed: false, reason: "INTENT_NOT_FOUND" };
    }
    if (intent.householdId !== params.householdId || intent.attemptId !== params.attemptId) {
      return { committed: false, reason: "INTENT_SCOPE_MISMATCH" };
    }
    if (intent.status !== "OPEN") {
      return { committed: false, reason: `INTENT_STATE_${intent.status}` };
    }
    if (params.nowMs >= intent.expiresAtMs) {
      return { committed: false, reason: "INTENT_EXPIRED" };
    }
    const occ = this.occurrences.get(intent.occurrenceId);
    if (occ?.handlingState === "FINAL") {
      return { committed: false, reason: "OCCURRENCE_ALREADY_FINAL" };
    }

    const updatedIntent: EvidenceIntentRecord = {
      ...intent,
      status: "COMMITTED",
      committedAtMs: params.nowMs,
    };
    this.intents.set(params.intentId, updatedIntent);

    const obj: EvidenceObjectRecord = {
      objectId: params.objectId,
      intentId: intent.intentId,
      householdId: intent.householdId,
      childProfileId: intent.childProfileId,
      occurrenceId: intent.occurrenceId,
      attemptId: intent.attemptId,
      stage: intent.stage,
      storageBucket: "houseworks-evidence-private",
      storagePath: `${intent.householdId}/${intent.occurrenceId}/${intent.objectKey}`,
      mimeType: intent.mimeType,
      byteSize: intent.byteSize,
      isCommitted: true,
      photoDueAtMs: null,
      purgedAtMs: null,
      contentBytes: params.contentBytes,
    };
    this.objectsById.set(obj.objectId, obj);
    return { committed: true, reason: "COMMITTED", object: { ...obj } };
  }

  /**
   * Sweep ONLY uncommitted OPEN intents past +24h (ED-11).
   * Committed Before-only evidence (A11) is never touched regardless of age.
   */
  sweepExpiredOrphans(nowMs: number): string[] {
    const expiredIds: string[] = [];
    for (const [id, intent] of this.intents.entries()) {
      if (intent.status === "OPEN" && nowMs >= intent.expiresAtMs) {
        this.intents.set(id, { ...intent, status: "ORPHAN_EXPIRED" });
        expiredIds.push(id);
      }
    }
    return expiredIds;
  }

  /**
   * Simulate physical Storage API byte purge after dueAtMs is reached (ED-12, A20).
   */
  markPhysicalPurgeComplete(occurrenceId: string, nowMs: number): number {
    const job = this.retentionJobsByOccurrence.get(occurrenceId);
    if (!job || nowMs < job.dueAtMs) {
      return 0;
    }
    let purgedCount = 0;
    for (const [objId, obj] of this.objectsById.entries()) {
      if (obj.occurrenceId === occurrenceId && obj.purgedAtMs === null) {
        this.objectsById.set(objId, {
          ...obj,
          purgedAtMs: nowMs,
          contentBytes: new Uint8Array(0),
        });
        purgedCount += 1;
      }
    }
    this.retentionJobsByOccurrence.set(occurrenceId, {
      ...job,
      status: "COMPLETED",
      attemptCount: job.attemptCount + 1,
    });
    return purgedCount;
  }

  async finalizeOccurrence(cmd: FinalizeCommandInput): Promise<FinalizeResponse> {
    const occ = this.occurrences.get(cmd.occurrenceId);
    if (!occ) {
      return {
        status: 404,
        code: "NOT_FOUND",
        replayed: false,
        finalReview: null,
        retentionJob: null,
      };
    }
    if (occ.householdId !== cmd.householdId) {
      return {
        status: 403,
        code: "FORBIDDEN",
        replayed: false,
        finalReview: null,
        retentionJob: null,
      };
    }

    const payloadHash = await sha256Hex(
      JSON.stringify({
        occurrenceId: cmd.occurrenceId,
        outcome: cmd.outcome,
        participation: cmd.participation,
        awardMicro: cmd.awardMicro.toString(),
      }),
    );
    const ledgerKey = `${cmd.actorParentId}:FINALIZE_OCCURRENCE:${cmd.idempotencyKey}`;
    const existingIdem = this.idempotencyLedger.get(ledgerKey);
    if (existingIdem) {
      if (existingIdem.payloadHash !== payloadHash) {
        return {
          status: 409,
          code: "IDEMPOTENCY_PAYLOAD_MISMATCH",
          replayed: false,
          finalReview: occ.finalReview,
          retentionJob: this.getRetentionJob(cmd.occurrenceId),
        };
      }
      return {
        ...existingIdem.responseBody,
        code: "IDEMPOTENT_REPLAY",
        replayed: true,
      };
    }

    if (occ.handlingState === "FINAL" && occ.finalReview !== null) {
      // Losing concurrent parent receives the existing immutable canonical result (Spec §8, A12)
      const canonicalResp: FinalizeResponse = {
        status: 200,
        code: "ALREADY_FINALIZED",
        replayed: false,
        finalReview: { ...occ.finalReview },
        retentionJob: this.getRetentionJob(cmd.occurrenceId),
      };
      this.idempotencyLedger.set(ledgerKey, {
        payloadHash,
        responseStatus: 200,
        responseBody: canonicalResp,
      });
      return canonicalResp;
    }

    if (occ.handlingState !== "PARENT_PENDING" && occ.handlingState !== "WAITING_REFLECTION") {
      return {
        status: 409,
        code: "INVALID_HANDLING_STATE",
        replayed: false,
        finalReview: null,
        retentionJob: null,
      };
    }
    if (occ.handlingState === "WAITING_REFLECTION" && cmd.outcome !== "REJECTED") {
      return {
        status: 409,
        code: "INVALID_HANDLING_STATE",
        replayed: false,
        finalReview: null,
        retentionJob: null,
      };
    }
    if ((cmd.outcome === "REJECTED" || cmd.outcome === "NOT_COMPLETED") && cmd.awardMicro !== 0n) {
      return {
        status: 409,
        code: "INVALID_AWARD_FOR_OUTCOME",
        replayed: false,
        finalReview: null,
        retentionJob: null,
      };
    }
    if (occ.occurrenceVersion !== cmd.expectedVersion) {
      return {
        status: 409,
        code: "VERSION_CONFLICT",
        replayed: false,
        finalReview: null,
        retentionJob: null,
      };
    }

    this.seq += 1;
    const photoDueAtMs = cmd.nowMs + FINAL_EVIDENCE_RETENTION_MS;
    const finalReview: FinalReviewRecord = {
      reviewId: `rev-${this.seq}`,
      occurrenceId: cmd.occurrenceId,
      householdId: cmd.householdId,
      decidedByParentId: cmd.actorParentId,
      outcome: cmd.outcome,
      participation: cmd.participation,
      awardMicro: cmd.awardMicro,
      finalDecisionAtMs: cmd.nowMs,
      photoDueAtMs,
    };

    const retentionJob: RetentionJobRecord = {
      jobId: `ret-${this.seq}`,
      occurrenceId: cmd.occurrenceId,
      householdId: cmd.householdId,
      dueAtMs: photoDueAtMs,
      status: "PENDING",
      attemptCount: 0,
    };

    this.occurrences.set(cmd.occurrenceId, {
      ...occ,
      handlingState: "FINAL",
      occurrenceVersion: occ.occurrenceVersion + 1,
      finalReview,
    });
    this.retentionJobsByOccurrence.set(cmd.occurrenceId, retentionJob);

    for (const [objId, obj] of this.objectsById.entries()) {
      if (obj.occurrenceId === cmd.occurrenceId) {
        this.objectsById.set(objId, { ...obj, photoDueAtMs });
      }
    }

    const createdResp: FinalizeResponse = {
      status: 200,
      code: "FINALIZED",
      replayed: false,
      finalReview: { ...finalReview },
      retentionJob: { ...retentionJob },
    };
    this.idempotencyLedger.set(ledgerKey, {
      payloadHash,
      responseStatus: 200,
      responseBody: createdResp,
    });
    return createdResp;
  }
}
