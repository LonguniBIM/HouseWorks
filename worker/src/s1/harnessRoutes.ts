import {
  calculateAward,
  computeStandardPointsMicro,
  SYNTHETIC_CHILD_PROFILES,
  SYNTHETIC_HOUSEHOLD,
  SystemClock,
  type Clock,
  type FinalOutcome,
  type ParticipationLevel,
} from "@houseworks/domain";
import { computePepperedPinDigest, runPinHashBenchmark, timingSafeEqualHex } from "../auth/pinBenchmark.js";
import {
  buildSessionCookie,
  InMemoryPinThrottleStore,
  parseSessionCookie,
  PinThrottleController,
  sha256Hex,
  type PinThrottleRecord,
  type PinThrottleStore,
  type SessionRecord,
  type SessionRole,
} from "../auth/session.js";
import type { AppMode, WorkerEnv } from "../env.js";
import { isSupabaseConfigured, resolveAppMode } from "../env.js";
import type { AuditLogger, RedactedAuditEvent } from "../evidence/gateway.js";
import {
  ALLOWED_EVIDENCE_MIME_TYPES,
  FINAL_EVIDENCE_RETENTION_MS,
  INTENT_ORPHAN_TTL_MS,
  type EvidenceStage,
} from "../retention/contracts.js";
import { SupabaseGatewayClient } from "../supabase/client.js";

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const SESSION_TTL_MS = 12 * 3_600_000;
const MIN_OVERRIDE_SEC = 60;
const MAX_OVERRIDE_SEC = 259_200; // 72h cap (ED-12 / A20)
const SAFE_ID_RE = /^[A-Za-z0-9_-]{1,80}$/;

function resolveOptionalSafeId(raw: unknown, defaultValue: string): string | null {
  if (raw === undefined) {
    return defaultValue;
  }
  if (typeof raw === "string" && SAFE_ID_RE.test(raw)) {
    return raw;
  }
  return null;
}

const ALLOWED_OUTCOMES = new Set<FinalOutcome>([
  "APPROVED_FULL",
  "ACCEPTED_INCOMPLETE",
  "REJECTED",
  "NOT_COMPLETED",
]);
const ALLOWED_PARTICIPATIONS = new Set<ParticipationLevel>(["NEGATIVE", "NEUTRAL", "POSITIVE"]);
const S1_STANDARD_POINTS_MICRO = computeStandardPointsMicro({
  basePoints: 10,
  categoryMultiplier: 2,
});
const VALID_CHILD_IDS = new Set<string>(SYNTHETIC_CHILD_PROFILES.map((c) => c.childProfileId));

export interface S1DeviceRecord {
  deviceEnrollmentId: string;
  householdId: string;
  sessionVersion: number;
  revokedAtMs: number | null;
}

export interface S1DeviceBumpResult {
  applied: boolean;
  nextVersion: number | null;
  reason: "OK" | "DEVICE_REVOKED" | "SESSION_VERSION_CONFLICT";
}

export interface S1FinalReviewJson {
  reviewId: string;
  occurrenceId: string;
  householdId: string;
  decidedByParentId: string;
  outcome: FinalOutcome;
  participation: ParticipationLevel;
  awardMicroStr: string;
  awardFormatted: string;
  finalDecisionAtMs: number;
  photoDueAtMs: number;
}

export interface S1OccurrenceRecord {
  occurrenceId: string;
  householdId: string;
  childProfileId: string;
  requireImages: boolean;
  handlingState: "WAITING_EXECUTION" | "WAITING_REFLECTION" | "PARENT_PENDING" | "FINAL";
  occurrenceVersion: number;
  serverStartedAtMs: number | null;
  durationSec: number | null;
  deadlineAtMs: number | null;
  submittedAtMs: number | null;
  finalReview: S1FinalReviewJson | null;
  photoDueAtMs: number | null;
  retentionCompleted: boolean;
}

export interface S1EvidenceObjectRecord {
  objectId: string;
  intentId: string;
  occurrenceId: string;
  householdId: string;
  childProfileId: string;
  attemptId: string;
  stage: EvidenceStage;
  storagePath: string;
  mimeType: string;
  byteSize: number;
  status: "OPEN" | "COMMITTED" | "ORPHAN_EXPIRED";
  expiresAtMs: number;
  photoDueAtMs: number | null;
  purgedAtMs: number | null;
  contentBytes?: Uint8Array;
}

export interface S1IdempotencyRecord {
  actorScope: string;
  commandKind: string;
  idempotencyKey: string;
  payloadSha256: string;
  expectedVersion: number;
  responseStatus: number;
  responsePayload: Record<string, unknown>;
}

export interface S1PinVerifyOutcome {
  allowed: boolean;
  matched: boolean;
  lockedUntilMs: number | null;
  reason: string;
}

export interface S1OccurrenceTransitionInput {
  occurrenceId: string;
  expectedVersion: number | null;
  nextState: S1OccurrenceRecord["handlingState"];
  serverStartedAtMs?: number | null;
  durationSec?: number | null;
  deadlineAtMs?: number | null;
  submittedAtMs?: number | null;
  finalReview?: S1FinalReviewJson | null;
  photoDueAtMs?: number | null;
}

export interface S1OccurrenceTransitionResult {
  applied: boolean;
  conflictCode: "OK" | "OCCURRENCE_NOT_FOUND" | "ALREADY_FINALIZED" | "VERSION_CONFLICT";
  currentVersion: number;
  handlingState: S1OccurrenceRecord["handlingState"] | null;
  finalReview: S1FinalReviewJson | null;
  photoDueAtMs: number | null;
}

export interface S1PersistenceStore extends PinThrottleStore {
  isAuthorizedParent(userId: string, email: string): Promise<boolean>;
  verifyChildPinWithThrottle(params: {
    deviceEnrollmentId: string;
    childProfileId: string;
    pepperedDigest: string;
    nowMs: number;
  }): Promise<S1PinVerifyOutcome>;
  getDevice(deviceEnrollmentId: string): Promise<S1DeviceRecord | null>;
  saveDevice(record: S1DeviceRecord): Promise<void>;
  bumpDeviceSessionVersionAtomic(
    deviceEnrollmentId: string,
    expectedVersion: number,
    nowMs: number,
  ): Promise<S1DeviceBumpResult>;
  getSessionByHash(tokenHashHex: string): Promise<SessionRecord | null>;
  saveSession(record: SessionRecord): Promise<void>;
  revokeActiveParentSessions(deviceEnrollmentId: string, revokedAtMs: number): Promise<void>;
  getOccurrence(occurrenceId: string): Promise<S1OccurrenceRecord | null>;
  saveOccurrenceIfAbsent(record: S1OccurrenceRecord): Promise<void>;
  markOccurrenceRetentionCompleted(occurrenceId: string): Promise<void>;
  compareAndSwapOccurrence(input: S1OccurrenceTransitionInput): Promise<S1OccurrenceTransitionResult>;
  listOccurrencesPendingRetention(): Promise<S1OccurrenceRecord[]>;
  getEvidenceObject(objectId: string): Promise<S1EvidenceObjectRecord | null>;
  saveEvidenceObject(record: S1EvidenceObjectRecord): Promise<void>;
  commitEvidenceObjectAtomic(objectId: string, occurrenceId: string, nowMs: number): Promise<boolean>;
  listEvidenceForOccurrence(occurrenceId: string): Promise<S1EvidenceObjectRecord[]>;
  listExpiredOpenIntents(nowMs: number): Promise<S1EvidenceObjectRecord[]>;
  markObjectPurged(objectId: string, purgedAtMs: number): Promise<void>;
  markOrphanExpiredAndPurged(objectId: string, purgedAtMs: number): Promise<void>;
  getIdempotency(actorScope: string, commandKind: string, idempotencyKey: string): Promise<S1IdempotencyRecord | null>;
  saveIdempotency(record: S1IdempotencyRecord): Promise<void>;
}

/**
 * In-memory S1 persistence store for local Vitest suites only.
 * Never embeds hardcoded PIN secrets in production paths.
 */
export class InMemoryS1Store implements S1PersistenceStore {
  private readonly throttles = new InMemoryPinThrottleStore();
  private readonly devices = new Map<string, S1DeviceRecord>();
  private readonly sessions = new Map<string, SessionRecord>();
  private readonly occurrences = new Map<string, S1OccurrenceRecord>();
  private readonly objects = new Map<string, S1EvidenceObjectRecord>();
  private readonly idempotency = new Map<string, S1IdempotencyRecord>();
  private readonly authorizedParentIds = new Set<string>(["parent-dev-01", "parent-uuid-01"]);
  private readonly expectedPinDigests = new Map<string, string>();

  allowParentUser(userId: string): void {
    this.authorizedParentIds.add(userId);
  }

  setChildPinDigest(childProfileId: string, pepperedDigestHex: string): void {
    this.expectedPinDigests.set(childProfileId, pepperedDigestHex);
  }

  async getRecord(scopeKey: string): Promise<PinThrottleRecord | null> {
    return this.throttles.getRecord(scopeKey);
  }

  async saveRecord(record: PinThrottleRecord): Promise<void> {
    return this.throttles.saveRecord(record);
  }

  async isAuthorizedParent(userId: string): Promise<boolean> {
    return this.authorizedParentIds.has(userId);
  }

  async verifyChildPinWithThrottle(params: {
    deviceEnrollmentId: string;
    childProfileId: string;
    pepperedDigest: string;
    nowMs: number;
  }): Promise<S1PinVerifyOutcome> {
    const controller = new PinThrottleController(this, { nowMs: () => params.nowMs });
    const expected = this.expectedPinDigests.get(params.childProfileId) ?? "";
    const matched = expected.length === params.pepperedDigest.length && expected.length > 0
      ? timingSafeEqualHex(params.pepperedDigest, expected)
      : false;

    const decision = await controller.checkAndRecordAttempt({
      deviceEnrollmentId: params.deviceEnrollmentId,
      childProfileId: params.childProfileId,
      pinMatched: matched,
    });
    if (!decision.allowed) {
      return {
        allowed: false,
        matched: false,
        lockedUntilMs: decision.lockedUntilMs,
        reason: decision.reason,
      };
    }
    return {
      allowed: true,
      matched,
      lockedUntilMs: null,
      reason: matched ? "OK" : "INVALID_PIN",
    };
  }

  async getDevice(deviceEnrollmentId: string): Promise<S1DeviceRecord | null> {
    const item = this.devices.get(deviceEnrollmentId);
    return item ? { ...item } : null;
  }

  async saveDevice(record: S1DeviceRecord): Promise<void> {
    this.devices.set(record.deviceEnrollmentId, { ...record });
  }

  async bumpDeviceSessionVersionAtomic(
    deviceEnrollmentId: string,
    expectedVersion: number,
    nowMs: number,
  ): Promise<S1DeviceBumpResult> {
    const device = this.devices.get(deviceEnrollmentId);
    if (!device || device.revokedAtMs !== null) {
      return { applied: false, nextVersion: null, reason: "DEVICE_REVOKED" };
    }
    if (device.sessionVersion !== expectedVersion) {
      return { applied: false, nextVersion: device.sessionVersion, reason: "SESSION_VERSION_CONFLICT" };
    }
    const nextVersion = device.sessionVersion + 1;
    this.devices.set(deviceEnrollmentId, { ...device, sessionVersion: nextVersion });
    for (const [hash, sess] of this.sessions.entries()) {
      if (sess.deviceEnrollmentId === deviceEnrollmentId && sess.role === "parent" && sess.revokedAtMs === null) {
        this.sessions.set(hash, { ...sess, revokedAtMs: nowMs });
      }
    }
    return { applied: true, nextVersion, reason: "OK" };
  }

  async getSessionByHash(tokenHashHex: string): Promise<SessionRecord | null> {
    const item = this.sessions.get(tokenHashHex);
    return item ? { ...item } : null;
  }

  async saveSession(record: SessionRecord): Promise<void> {
    this.sessions.set(record.tokenHashHex, { ...record });
  }

  async revokeActiveParentSessions(deviceEnrollmentId: string, revokedAtMs: number): Promise<void> {
    for (const [hash, sess] of this.sessions.entries()) {
      if (sess.deviceEnrollmentId === deviceEnrollmentId && sess.role === "parent" && sess.revokedAtMs === null) {
        this.sessions.set(hash, { ...sess, revokedAtMs });
      }
    }
  }

  async getOccurrence(occurrenceId: string): Promise<S1OccurrenceRecord | null> {
    const occ = this.occurrences.get(occurrenceId);
    return occ ? { ...occ, finalReview: occ.finalReview ? { ...occ.finalReview } : null } : null;
  }

  async saveOccurrenceIfAbsent(record: S1OccurrenceRecord): Promise<void> {
    if (!this.occurrences.has(record.occurrenceId)) {
      this.occurrences.set(record.occurrenceId, {
        ...record,
        finalReview: record.finalReview ? { ...record.finalReview } : null,
      });
    }
  }

  async markOccurrenceRetentionCompleted(occurrenceId: string): Promise<void> {
    const occ = this.occurrences.get(occurrenceId);
    if (occ) {
      this.occurrences.set(occurrenceId, { ...occ, retentionCompleted: true });
    }
  }

  async compareAndSwapOccurrence(input: S1OccurrenceTransitionInput): Promise<S1OccurrenceTransitionResult> {
    const occ = this.occurrences.get(input.occurrenceId);
    if (!occ) {
      return {
        applied: false,
        conflictCode: "OCCURRENCE_NOT_FOUND",
        currentVersion: 0,
        handlingState: null,
        finalReview: null,
        photoDueAtMs: null,
      };
    }
    if (occ.handlingState === "FINAL") {
      return {
        applied: false,
        conflictCode: "ALREADY_FINALIZED",
        currentVersion: occ.occurrenceVersion,
        handlingState: occ.handlingState,
        finalReview: occ.finalReview ? { ...occ.finalReview } : null,
        photoDueAtMs: occ.photoDueAtMs,
      };
    }
    if (input.expectedVersion !== null && occ.occurrenceVersion !== input.expectedVersion) {
      return {
        applied: false,
        conflictCode: "VERSION_CONFLICT",
        currentVersion: occ.occurrenceVersion,
        handlingState: occ.handlingState,
        finalReview: occ.finalReview ? { ...occ.finalReview } : null,
        photoDueAtMs: occ.photoDueAtMs,
      };
    }

    const updated: S1OccurrenceRecord = {
      ...occ,
      handlingState: input.nextState,
      occurrenceVersion: occ.occurrenceVersion + 1,
      serverStartedAtMs: input.serverStartedAtMs ?? occ.serverStartedAtMs,
      durationSec: input.durationSec ?? occ.durationSec,
      deadlineAtMs: input.deadlineAtMs ?? occ.deadlineAtMs,
      submittedAtMs: input.submittedAtMs ?? occ.submittedAtMs,
      finalReview: input.finalReview ?? occ.finalReview,
      photoDueAtMs: input.photoDueAtMs ?? occ.photoDueAtMs,
    };
    this.occurrences.set(occ.occurrenceId, updated);

    if (input.nextState === "FINAL" && updated.photoDueAtMs !== null) {
      for (const [id, obj] of this.objects.entries()) {
        if (obj.occurrenceId === occ.occurrenceId && obj.status === "COMMITTED") {
          this.objects.set(id, { ...obj, photoDueAtMs: updated.photoDueAtMs });
        }
      }
    }

    return {
      applied: true,
      conflictCode: "OK",
      currentVersion: updated.occurrenceVersion,
      handlingState: updated.handlingState,
      finalReview: updated.finalReview ? { ...updated.finalReview } : null,
      photoDueAtMs: updated.photoDueAtMs,
    };
  }

  async listOccurrencesPendingRetention(): Promise<S1OccurrenceRecord[]> {
    const out: S1OccurrenceRecord[] = [];
    for (const occ of this.occurrences.values()) {
      if (occ.handlingState === "FINAL" && !occ.retentionCompleted) {
        out.push({ ...occ, finalReview: occ.finalReview ? { ...occ.finalReview } : null });
      }
    }
    return out;
  }

  async getEvidenceObject(objectId: string): Promise<S1EvidenceObjectRecord | null> {
    const obj = this.objects.get(objectId);
    return obj ? { ...obj } : null;
  }

  async saveEvidenceObject(record: S1EvidenceObjectRecord): Promise<void> {
    this.objects.set(record.objectId, { ...record });
  }

  async commitEvidenceObjectAtomic(objectId: string, occurrenceId: string, nowMs: number): Promise<boolean> {
    const occ = this.occurrences.get(occurrenceId);
    if (!occ || occ.handlingState === "FINAL") {
      return false;
    }
    const obj = this.objects.get(objectId);
    if (!obj || obj.occurrenceId !== occurrenceId || obj.status !== "OPEN" || nowMs >= obj.expiresAtMs) {
      return false;
    }
    this.objects.set(objectId, { ...obj, status: "COMMITTED" });
    return true;
  }

  async listEvidenceForOccurrence(occurrenceId: string): Promise<S1EvidenceObjectRecord[]> {
    const out: S1EvidenceObjectRecord[] = [];
    for (const obj of this.objects.values()) {
      if (obj.occurrenceId === occurrenceId) {
        out.push({ ...obj });
      }
    }
    return out;
  }

  async listExpiredOpenIntents(nowMs: number): Promise<S1EvidenceObjectRecord[]> {
    const out: S1EvidenceObjectRecord[] = [];
    for (const obj of this.objects.values()) {
      if (obj.status === "OPEN" && obj.purgedAtMs === null && nowMs >= obj.expiresAtMs) {
        out.push({ ...obj });
      }
    }
    return out;
  }

  async markObjectPurged(objectId: string, purgedAtMs: number): Promise<void> {
    const obj = this.objects.get(objectId);
    if (obj) {
      this.objects.set(objectId, { ...obj, purgedAtMs, contentBytes: new Uint8Array(0) });
    }
  }

  async markOrphanExpiredAndPurged(objectId: string, purgedAtMs: number): Promise<void> {
    const obj = this.objects.get(objectId);
    if (obj && obj.status === "OPEN") {
      this.objects.set(objectId, {
        ...obj,
        status: "ORPHAN_EXPIRED",
        purgedAtMs,
        contentBytes: new Uint8Array(0),
      });
    }
  }

  async getIdempotency(
    actorScope: string,
    commandKind: string,
    idempotencyKey: string,
  ): Promise<S1IdempotencyRecord | null> {
    const item = this.idempotency.get(`${actorScope}:${commandKind}:${idempotencyKey}`);
    return item ? { ...item } : null;
  }

  async saveIdempotency(record: S1IdempotencyRecord): Promise<void> {
    this.idempotency.set(
      `${record.actorScope}:${record.commandKind}:${record.idempotencyKey}`,
      { ...record },
    );
  }
}

/**
 * Durable cross-isolate Postgres persistence store via PostgREST + atomic SECURITY DEFINER RPCs.
 * Enforces CAS occurrence locking, pgcrypto salted PIN verification, and cross-isolate Cron retention.
 */
export class PostgresS1Store implements S1PersistenceStore {
  constructor(private readonly supabase: SupabaseGatewayClient) {}

  async getRecord(scopeKey: string): Promise<PinThrottleRecord | null> {
    const res = await this.supabase.restSelect<{
      scope_key: string;
      scope_kind: "device_profile" | "device_wide";
      failure_count: number;
      window_started_at_ms: number;
      locked_until_ms: number | null;
    }>("s1_pin_throttles", `scope_key=eq.${encodeURIComponent(scopeKey)}&select=*`);
    if (!res.ok) {
      throw new Error("Failed to read PIN throttle record");
    }
    const row = res.data?.[0];
    if (!row) {
      return null;
    }
    return {
      scopeKey: row.scope_key,
      scopeKind: row.scope_kind,
      failureCount: row.failure_count,
      windowStartedAtMs: Number(row.window_started_at_ms),
      lockedUntilMs: row.locked_until_ms === null ? null : Number(row.locked_until_ms),
    };
  }

  async saveRecord(record: PinThrottleRecord): Promise<void> {
    const res = await this.supabase.restUpsert(
      "s1_pin_throttles",
      {
        scope_key: record.scopeKey,
        scope_kind: record.scopeKind,
        failure_count: record.failureCount,
        window_started_at_ms: record.windowStartedAtMs,
        locked_until_ms: record.lockedUntilMs,
      },
      "scope_key",
    );
    if (!res.ok) {
      throw new Error("Failed to persist PIN throttle record");
    }
  }

  async isAuthorizedParent(userId: string): Promise<boolean> {
    const res = await this.supabase.restSelect<{ parent_user_id: string }>(
      "household_parents",
      `household_id=eq.${encodeURIComponent(SYNTHETIC_HOUSEHOLD.householdId)}&parent_user_id=eq.${encodeURIComponent(userId)}&select=parent_user_id`,
    );
    if (!res.ok) {
      throw new Error("Failed to verify household parent membership");
    }
    return Boolean(res.data && res.data.length > 0);
  }

  async verifyChildPinWithThrottle(params: {
    deviceEnrollmentId: string;
    childProfileId: string;
    pepperedDigest: string;
    nowMs: number;
  }): Promise<S1PinVerifyOutcome> {
    const res = await this.supabase.callRpc<
      Array<{ allowed: boolean; matched: boolean; locked_until_ms: number | null; reason: string }>
    >("s1_verify_child_pin_with_throttle", {
      p_device_id: params.deviceEnrollmentId,
      p_child_id: params.childProfileId,
      p_peppered_digest: params.pepperedDigest,
      p_now_ms: params.nowMs,
    });
    const row = res.data?.[0];
    if (!res.ok || !row) {
      throw new Error("PIN verification RPC failed");
    }
    return {
      allowed: row.allowed,
      matched: row.matched,
      lockedUntilMs: row.locked_until_ms === null ? null : Number(row.locked_until_ms),
      reason: row.reason,
    };
  }

  async getDevice(deviceEnrollmentId: string): Promise<S1DeviceRecord | null> {
    const res = await this.supabase.restSelect<{
      device_enrollment_id: string;
      household_id: string;
      session_version: number;
      revoked_at_ms: number | null;
    }>("s1_devices", `device_enrollment_id=eq.${encodeURIComponent(deviceEnrollmentId)}&select=*`);
    if (!res.ok) {
      throw new Error("Failed to read device enrollment");
    }
    const row = res.data?.[0];
    if (!row) {
      return null;
    }
    return {
      deviceEnrollmentId: row.device_enrollment_id,
      householdId: row.household_id,
      sessionVersion: row.session_version,
      revokedAtMs: row.revoked_at_ms === null ? null : Number(row.revoked_at_ms),
    };
  }

  async saveDevice(record: S1DeviceRecord): Promise<void> {
    const res = await this.supabase.restUpsert(
      "s1_devices",
      {
        device_enrollment_id: record.deviceEnrollmentId,
        household_id: record.householdId,
        session_version: record.sessionVersion,
        revoked_at_ms: record.revokedAtMs,
      },
      "device_enrollment_id",
    );
    if (!res.ok) {
      throw new Error("Failed to persist device enrollment");
    }
  }

  async bumpDeviceSessionVersionAtomic(
    deviceEnrollmentId: string,
    expectedVersion: number,
    nowMs: number,
  ): Promise<S1DeviceBumpResult> {
    const res = await this.supabase.callRpc<
      Array<{
        applied: boolean;
        next_version: number | null;
        reason: "OK" | "DEVICE_REVOKED" | "SESSION_VERSION_CONFLICT";
      }>
    >("s1_bump_device_session_version", {
      p_device_id: deviceEnrollmentId,
      p_expected_version: expectedVersion,
      p_now_ms: nowMs,
    });
    if (!res.ok || !res.data?.[0]) {
      throw new Error("Failed to atomically bump device session version");
    }
    const row = res.data[0];
    return {
      applied: Boolean(row.applied),
      nextVersion: row.next_version === null ? null : Number(row.next_version),
      reason: row.reason,
    };
  }

  async getSessionByHash(tokenHashHex: string): Promise<SessionRecord | null> {
    const res = await this.supabase.restSelect<{
      token_hash_hex: string;
      session_id: string;
      csrf_token_sha256: string;
      household_id: string;
      device_enrollment_id: string;
      role: SessionRole;
      child_profile_id: string | null;
      parent_user_id: string | null;
      session_version: number;
      expires_at_ms: number;
      revoked_at_ms: number | null;
    }>("s1_sessions", `token_hash_hex=eq.${encodeURIComponent(tokenHashHex)}&select=*`);
    if (!res.ok) {
      throw new Error("Failed to verify session");
    }
    const row = res.data?.[0];
    if (!row) {
      return null;
    }
    return {
      tokenHashHex: row.token_hash_hex,
      sessionId: row.session_id,
      csrfToken: row.csrf_token_sha256,
      householdId: row.household_id,
      deviceEnrollmentId: row.device_enrollment_id,
      role: row.role,
      childProfileId: row.child_profile_id,
      parentUserId: row.parent_user_id,
      sessionVersion: row.session_version,
      expiresAtMs: Number(row.expires_at_ms),
      revokedAtMs: row.revoked_at_ms === null ? null : Number(row.revoked_at_ms),
    };
  }

  async saveSession(record: SessionRecord): Promise<void> {
    const res = await this.supabase.restUpsert(
      "s1_sessions",
      {
        token_hash_hex: record.tokenHashHex,
        session_id: record.sessionId,
        csrf_token_sha256: record.csrfToken,
        household_id: record.householdId,
        device_enrollment_id: record.deviceEnrollmentId,
        role: record.role,
        child_profile_id: record.childProfileId,
        parent_user_id: record.parentUserId,
        session_version: record.sessionVersion,
        expires_at_ms: record.expiresAtMs,
        revoked_at_ms: record.revokedAtMs,
      },
      "token_hash_hex",
    );
    if (!res.ok) {
      throw new Error("Failed to persist session");
    }
  }

  async revokeActiveParentSessions(deviceEnrollmentId: string, revokedAtMs: number): Promise<void> {
    const res = await this.supabase.restPatch(
      "s1_sessions",
      `device_enrollment_id=eq.${encodeURIComponent(deviceEnrollmentId)}&role=eq.parent&revoked_at_ms=is.null`,
      { revoked_at_ms: revokedAtMs },
    );
    if (!res.ok) {
      throw new Error("Failed to revoke parent sessions");
    }
  }

  private mapOccurrenceRow(row: {
    occurrence_id: string;
    household_id: string;
    child_profile_id: string;
    require_images: boolean;
    handling_state: S1OccurrenceRecord["handlingState"];
    occurrence_version: number;
    server_started_at_ms: number | null;
    duration_sec: number | null;
    deadline_at_ms: number | null;
    submitted_at_ms: number | null;
    final_review: S1FinalReviewJson | null;
    photo_due_at_ms: number | null;
    retention_completed: boolean;
  }): S1OccurrenceRecord {
    return {
      occurrenceId: row.occurrence_id,
      householdId: row.household_id,
      childProfileId: row.child_profile_id,
      requireImages: row.require_images,
      handlingState: row.handling_state,
      occurrenceVersion: row.occurrence_version,
      serverStartedAtMs: row.server_started_at_ms === null ? null : Number(row.server_started_at_ms),
      durationSec: row.duration_sec,
      deadlineAtMs: row.deadline_at_ms === null ? null : Number(row.deadline_at_ms),
      submittedAtMs: row.submitted_at_ms === null ? null : Number(row.submitted_at_ms),
      finalReview: row.final_review,
      photoDueAtMs: row.photo_due_at_ms === null ? null : Number(row.photo_due_at_ms),
      retentionCompleted: row.retention_completed,
    };
  }

  async getOccurrence(occurrenceId: string): Promise<S1OccurrenceRecord | null> {
    const res = await this.supabase.restSelect<Parameters<PostgresS1Store["mapOccurrenceRow"]>[0]>(
      "s1_occurrences",
      `occurrence_id=eq.${encodeURIComponent(occurrenceId)}&select=*`,
    );
    if (!res.ok) {
      throw new Error("Failed to load occurrence");
    }
    const row = res.data?.[0];
    return row ? this.mapOccurrenceRow(row) : null;
  }

  async saveOccurrenceIfAbsent(record: S1OccurrenceRecord): Promise<void> {
    const existing = await this.getOccurrence(record.occurrenceId);
    if (existing) {
      return;
    }
    const res = await this.supabase.restUpsert(
      "s1_occurrences",
      {
        occurrence_id: record.occurrenceId,
        household_id: record.householdId,
        child_profile_id: record.childProfileId,
        require_images: record.requireImages,
        handling_state: record.handlingState,
        occurrence_version: record.occurrenceVersion,
        server_started_at_ms: record.serverStartedAtMs,
        duration_sec: record.durationSec,
        deadline_at_ms: record.deadlineAtMs,
        submitted_at_ms: record.submittedAtMs,
        final_review: record.finalReview,
        photo_due_at_ms: record.photoDueAtMs,
        retention_completed: record.retentionCompleted,
      },
      "occurrence_id",
      { ignoreDuplicates: true },
    );
    if (!res.ok) {
      throw new Error("Failed to seed occurrence");
    }
  }

  async markOccurrenceRetentionCompleted(occurrenceId: string): Promise<void> {
    const res = await this.supabase.restPatch(
      "s1_occurrences",
      `occurrence_id=eq.${encodeURIComponent(occurrenceId)}&handling_state=eq.FINAL`,
      { retention_completed: true },
    );
    if (!res.ok) {
      throw new Error("Failed to mark retention completed");
    }
  }

  async compareAndSwapOccurrence(input: S1OccurrenceTransitionInput): Promise<S1OccurrenceTransitionResult> {
    const res = await this.supabase.callRpc<
      Array<{
        applied: boolean;
        conflict_code: S1OccurrenceTransitionResult["conflictCode"];
        current_version: number;
        handling_state: S1OccurrenceRecord["handlingState"] | null;
        final_review: S1FinalReviewJson | null;
        photo_due_at_ms: number | null;
      }>
    >("s1_transition_occurrence", {
      p_occurrence_id: input.occurrenceId,
      p_expected_version: input.expectedVersion,
      p_next_state: input.nextState,
      p_server_started_at_ms: input.serverStartedAtMs ?? null,
      p_duration_sec: input.durationSec ?? null,
      p_deadline_at_ms: input.deadlineAtMs ?? null,
      p_submitted_at_ms: input.submittedAtMs ?? null,
      p_final_review: input.finalReview ?? null,
      p_photo_due_at_ms: input.photoDueAtMs ?? null,
    });
    const row = res.data?.[0];
    if (!res.ok || !row) {
      throw new Error("Occurrence transition RPC failed");
    }
    return {
      applied: row.applied,
      conflictCode: row.conflict_code,
      currentVersion: row.current_version,
      handlingState: row.handling_state,
      finalReview: row.final_review,
      photoDueAtMs: row.photo_due_at_ms === null ? null : Number(row.photo_due_at_ms),
    };
  }

  async listOccurrencesPendingRetention(): Promise<S1OccurrenceRecord[]> {
    const res = await this.supabase.restSelect<Parameters<PostgresS1Store["mapOccurrenceRow"]>[0]>(
      "s1_occurrences",
      "handling_state=eq.FINAL&retention_completed=eq.false&select=*",
    );
    if (!res.ok || !res.data) {
      throw new Error("Failed to list occurrences pending retention");
    }
    return res.data.map((row) => this.mapOccurrenceRow(row));
  }

  private mapEvidenceRow(row: {
    object_id: string;
    intent_id: string;
    occurrence_id: string;
    household_id: string;
    child_profile_id: string;
    attempt_id: string;
    stage: EvidenceStage;
    storage_path: string;
    mime_type: string;
    byte_size: number;
    status: "OPEN" | "COMMITTED" | "ORPHAN_EXPIRED";
    expires_at_ms: number;
    photo_due_at_ms: number | null;
    purged_at_ms: number | null;
  }): S1EvidenceObjectRecord {
    return {
      objectId: row.object_id,
      intentId: row.intent_id,
      occurrenceId: row.occurrence_id,
      householdId: row.household_id,
      childProfileId: row.child_profile_id,
      attemptId: row.attempt_id,
      stage: row.stage,
      storagePath: row.storage_path,
      mimeType: row.mime_type,
      byteSize: row.byte_size,
      status: row.status,
      expiresAtMs: Number(row.expires_at_ms),
      photoDueAtMs: row.photo_due_at_ms === null ? null : Number(row.photo_due_at_ms),
      purgedAtMs: row.purged_at_ms === null ? null : Number(row.purged_at_ms),
    };
  }

  async getEvidenceObject(objectId: string): Promise<S1EvidenceObjectRecord | null> {
    const res = await this.supabase.restSelect<Parameters<PostgresS1Store["mapEvidenceRow"]>[0]>(
      "s1_evidence_objects",
      `object_id=eq.${encodeURIComponent(objectId)}&select=*`,
    );
    if (!res.ok) {
      throw new Error("Failed to load evidence metadata");
    }
    const row = res.data?.[0];
    return row ? this.mapEvidenceRow(row) : null;
  }

  async saveEvidenceObject(record: S1EvidenceObjectRecord): Promise<void> {
    const res = await this.supabase.restUpsert(
      "s1_evidence_objects",
      {
        object_id: record.objectId,
        intent_id: record.intentId,
        occurrence_id: record.occurrenceId,
        household_id: record.householdId,
        child_profile_id: record.childProfileId,
        attempt_id: record.attemptId,
        stage: record.stage,
        storage_path: record.storagePath,
        mime_type: record.mimeType,
        byte_size: record.byteSize,
        status: record.status,
        expires_at_ms: record.expiresAtMs,
        photo_due_at_ms: record.photoDueAtMs,
        purged_at_ms: record.purgedAtMs,
      },
      "object_id",
    );
    if (!res.ok) {
      throw new Error("Failed to persist evidence object");
    }
  }

  async commitEvidenceObjectAtomic(objectId: string, occurrenceId: string, nowMs: number): Promise<boolean> {
    const res = await this.supabase.callRpc<boolean>("s1_commit_evidence_object", {
      p_object_id: objectId,
      p_occurrence_id: occurrenceId,
      p_now_ms: nowMs,
    });
    if (!res.ok || typeof res.data !== "boolean") {
      throw new Error("Evidence commit RPC failed");
    }
    return res.data;
  }

  async listEvidenceForOccurrence(occurrenceId: string): Promise<S1EvidenceObjectRecord[]> {
    const res = await this.supabase.restSelect<Parameters<PostgresS1Store["mapEvidenceRow"]>[0]>(
      "s1_evidence_objects",
      `occurrence_id=eq.${encodeURIComponent(occurrenceId)}&select=*`,
    );
    if (!res.ok || !res.data) {
      throw new Error("Failed to list occurrence evidence");
    }
    return res.data.map((row) => this.mapEvidenceRow(row));
  }

  async listExpiredOpenIntents(nowMs: number): Promise<S1EvidenceObjectRecord[]> {
    const res = await this.supabase.restSelect<Parameters<PostgresS1Store["mapEvidenceRow"]>[0]>(
      "s1_evidence_objects",
      `status=eq.OPEN&purged_at_ms=is.null&expires_at_ms=lte.${nowMs}&select=*`,
    );
    if (!res.ok || !res.data) {
      throw new Error("Failed to list expired open intents");
    }
    return res.data.map((row) => this.mapEvidenceRow(row));
  }

  async markObjectPurged(objectId: string, purgedAtMs: number): Promise<void> {
    const res = await this.supabase.restPatch(
      "s1_evidence_objects",
      `object_id=eq.${encodeURIComponent(objectId)}`,
      { purged_at_ms: purgedAtMs },
    );
    if (!res.ok) {
      throw new Error("Failed to mark evidence purged");
    }
  }

  async markOrphanExpiredAndPurged(objectId: string, purgedAtMs: number): Promise<void> {
    const res = await this.supabase.restPatch(
      "s1_evidence_objects",
      `object_id=eq.${encodeURIComponent(objectId)}&status=eq.OPEN`,
      { status: "ORPHAN_EXPIRED", purged_at_ms: purgedAtMs },
    );
    if (!res.ok) {
      throw new Error("Failed to mark orphan intent expired");
    }
  }

  async getIdempotency(
    actorScope: string,
    commandKind: string,
    idempotencyKey: string,
  ): Promise<S1IdempotencyRecord | null> {
    const res = await this.supabase.restSelect<{
      actor_scope: string;
      command_kind: string;
      idempotency_key: string;
      payload_sha256: string;
      expected_version: number;
      response_status: number;
      response_payload: Record<string, unknown>;
    }>(
      "idempotency_keys",
      `actor_scope=eq.${encodeURIComponent(actorScope)}&command_kind=eq.${encodeURIComponent(commandKind)}&idempotency_key=eq.${encodeURIComponent(idempotencyKey)}&select=*`,
    );
    if (!res.ok) {
      throw new Error("Failed to read idempotency ledger");
    }
    const row = res.data?.[0];
    if (!row) {
      return null;
    }
    return {
      actorScope: row.actor_scope,
      commandKind: row.command_kind,
      idempotencyKey: row.idempotency_key,
      payloadSha256: row.payload_sha256,
      expectedVersion: row.expected_version,
      responseStatus: row.response_status,
      responsePayload: row.response_payload,
    };
  }

  async saveIdempotency(record: S1IdempotencyRecord): Promise<void> {
    const res = await this.supabase.restUpsert(
      "idempotency_keys",
      {
        actor_scope: record.actorScope,
        command_kind: record.commandKind,
        idempotency_key: record.idempotencyKey,
        payload_sha256: record.payloadSha256,
        expected_version: record.expectedVersion,
        response_status: record.responseStatus,
        response_payload: record.responsePayload,
      },
      "actor_scope,command_kind,idempotency_key",
    );
    if (!res.ok) {
      throw new Error("Failed to write idempotency ledger");
    }
  }
}

export interface S1HarnessDeps {
  clock: Clock;
  appMode: AppMode;
  store: S1PersistenceStore;
  supabase: SupabaseGatewayClient | null;
  pinPepper: string;
  parentVerifier?: (email: string, password: string) => Promise<{ ok: boolean; userId?: string }>;
  logger?: AuditLogger;
}

export interface RetentionSweepSummary {
  ok: true;
  timestampMs: number;
  expiredOrphanIntentIds: string[];
  purgedOccurrences: string[];
  deletedObjectCount: number;
  storageErrors: string[];
}

function noStoreJson(body: unknown, status: number, extraHeaders?: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      ...extraHeaders,
    },
  });
}

function privateNoStoreJson(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "private, no-store",
      Pragma: "no-cache",
      Vary: "Cookie",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

function parseMimeBase(contentTypeHeader: string | null): string {
  if (!contentTypeHeader) {
    return "";
  }
  return contentTypeHeader.split(";")[0]?.trim().toLowerCase() ?? "";
}

function extensionForMime(mimeType: string): string {
  switch (mimeType) {
    case "image/png":
      return "png";
    case "image/webp":
      return "webp";
    case "image/heic":
      return "heic";
    default:
      return "jpg";
  }
}

function generateHex(byteLength: number): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  let out = "";
  for (const b of bytes) {
    out += b.toString(16).padStart(2, "0");
  }
  return out;
}

function resolveServerRequireImages(occurrenceId: string): boolean {
  return occurrenceId !== "s1-occ-nophoto";
}

export function createS1DepsFromEnv(params: {
  env?: WorkerEnv;
  clock?: Clock;
  inMemoryStore?: InMemoryS1Store;
  logger?: AuditLogger;
}): S1HarnessDeps {
  const clock = params.clock ?? new SystemClock();
  const appMode = resolveAppMode(params.env);
  const supabase = isSupabaseConfigured(params.env)
    ? new SupabaseGatewayClient({
        supabaseUrl: params.env!.SUPABASE_URL!,
        serviceRoleKey: params.env!.SUPABASE_SERVICE_ROLE_KEY!,
        anonKey: params.env?.SUPABASE_ANON_KEY,
        evidenceBucket: params.env?.EVIDENCE_BUCKET_NAME || "houseworks-evidence-private",
      })
    : null;

  const store: S1PersistenceStore = supabase
    ? new PostgresS1Store(supabase)
    : (params.inMemoryStore ?? new InMemoryS1Store());

  return {
    clock,
    appMode,
    store,
    supabase,
    pinPepper: params.env?.CHILD_PIN_PEPPER ?? "",
    logger: params.logger,
  };
}

export async function verifyS1SessionRequest(
  request: Request,
  deps: S1HarnessDeps,
): Promise<{ ok: true; token: string; session: SessionRecord } | { ok: false; response: Response }> {
  const token = parseSessionCookie(request.headers.get("Cookie"));
  if (!token) {
    return { ok: false, response: privateNoStoreJson({ ok: false, error: "UNAUTHENTICATED" }, 401) };
  }
  const tokenHashHex = await sha256Hex(token);
  const session = await deps.store.getSessionByHash(tokenHashHex);
  if (!session || session.revokedAtMs !== null || deps.clock.nowMs() >= session.expiresAtMs) {
    return { ok: false, response: privateNoStoreJson({ ok: false, error: "UNAUTHENTICATED" }, 401) };
  }
  const device = await deps.store.getDevice(session.deviceEnrollmentId);
  if (!device || device.revokedAtMs !== null || session.sessionVersion !== device.sessionVersion) {
    return { ok: false, response: privateNoStoreJson({ ok: false, error: "UNAUTHENTICATED" }, 401) };
  }
  return { ok: true, token, session };
}

export async function handleS1EvidenceRead(
  request: Request,
  objectId: string,
  deps: S1HarnessDeps,
): Promise<Response> {
  const nowMs = deps.clock.nowMs();
  const emitLog = (status: number, outcome: string, actorRole: RedactedAuditEvent["actorRole"]) => {
    deps.logger?.log({
      timestampMs: nowMs,
      route: "/api/evidence/:id",
      objectId,
      actorRole,
      status,
      outcome,
    });
  };

  const auth = await verifyS1SessionRequest(request, deps);
  if (!auth.ok) {
    emitLog(401, "UNAUTHENTICATED", "anonymous");
    return auth.response;
  }

  const obj = await deps.store.getEvidenceObject(objectId);
  if (!obj || obj.status !== "COMMITTED") {
    emitLog(404, "EVIDENCE_NOT_FOUND", auth.session.role);
    return privateNoStoreJson({ ok: false, error: "EVIDENCE_NOT_FOUND" }, 404);
  }
  if (obj.householdId !== auth.session.householdId) {
    emitLog(403, "CROSS_HOUSEHOLD_DENIED", auth.session.role);
    return privateNoStoreJson({ ok: false, error: "FORBIDDEN" }, 403);
  }
  if (auth.session.role === "child" && obj.childProfileId !== auth.session.childProfileId) {
    emitLog(403, "CROSS_CHILD_DENIED", auth.session.role);
    return privateNoStoreJson({ ok: false, error: "FORBIDDEN" }, 403);
  }
  if (!ALLOWED_EVIDENCE_MIME_TYPES.has(obj.mimeType)) {
    emitLog(415, "UNSUPPORTED_MEDIA_TYPE", auth.session.role);
    return privateNoStoreJson({ ok: false, error: "UNSUPPORTED_MEDIA_TYPE" }, 415);
  }

  const occ = await deps.store.getOccurrence(obj.occurrenceId);
  const effectiveDueAtMs = obj.photoDueAtMs ?? occ?.photoDueAtMs ?? occ?.finalReview?.photoDueAtMs ?? null;
  if (obj.purgedAtMs !== null || (effectiveDueAtMs !== null && nowMs >= effectiveDueAtMs)) {
    emitLog(410, "RETENTION_EXPIRED", auth.session.role);
    return privateNoStoreJson({ ok: false, error: "EVIDENCE_RETENTION_EXPIRED" }, 410);
  }

  let bytes = obj.contentBytes;
  if ((!bytes || bytes.byteLength === 0) && deps.supabase) {
    const dl = await deps.supabase.downloadPrivateObject(obj.storagePath);
    if (!dl.ok || !dl.bytes) {
      emitLog(404, "STORAGE_OBJECT_MISSING", auth.session.role);
      return privateNoStoreJson({ ok: false, error: "EVIDENCE_NOT_FOUND" }, 404);
    }
    bytes = dl.bytes;
  }

  if (!bytes) {
    emitLog(404, "EVIDENCE_BYTES_MISSING", auth.session.role);
    return privateNoStoreJson({ ok: false, error: "EVIDENCE_NOT_FOUND" }, 404);
  }

  emitLog(200, "SERVED_PRIVATE", auth.session.role);
  const bodyCopy = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(bodyCopy).set(bytes);
  return new Response(bodyCopy, {
    status: 200,
    headers: {
      "Content-Type": obj.mimeType,
      "Cache-Control": "private, no-store",
      Pragma: "no-cache",
      Vary: "Cookie",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "sandbox",
    },
  });
}

async function deleteStorageWithErrorCapture(
  supabase: SupabaseGatewayClient | null,
  storagePaths: string[],
  label: string,
  storageErrors: string[],
): Promise<boolean> {
  if (!supabase || storagePaths.length === 0) {
    return true;
  }
  try {
    const res = await supabase.deletePrivateObjects(storagePaths);
    if (!res.ok) {
      storageErrors.push(`${label}:status_${res.status}`);
      return false;
    }
    return true;
  } catch (err) {
    const msg = err instanceof Error ? err.message : "delete_threw";
    storageErrors.push(`${label}:${msg}`);
    return false;
  }
}

export async function runRetentionSweep(deps: S1HarnessDeps): Promise<RetentionSweepSummary> {
  const nowMs = deps.clock.nowMs();
  const expiredOrphanIntentIds: string[] = [];
  const purgedOccurrences: string[] = [];
  const storageErrors: string[] = [];
  let deletedObjectCount = 0;

  const expiredOpen = await deps.store.listExpiredOpenIntents(nowMs);
  for (const orphan of expiredOpen) {
    const deleted = await deleteStorageWithErrorCapture(
      deps.supabase,
      [orphan.storagePath],
      `orphan:${orphan.intentId}`,
      storageErrors,
    );
    if (!deleted) {
      continue;
    }
    await deps.store.markOrphanExpiredAndPurged(orphan.objectId, nowMs);
    expiredOrphanIntentIds.push(orphan.intentId);
    deletedObjectCount += 1;
  }

  const pendingOccs = await deps.store.listOccurrencesPendingRetention();
  for (const occ of pendingOccs) {
    const dueAtMs = occ.photoDueAtMs ?? occ.finalReview?.photoDueAtMs ?? null;
    if (dueAtMs === null || nowMs < dueAtMs) {
      continue;
    }

    const objs = await deps.store.listEvidenceForOccurrence(occ.occurrenceId);
    const toPurge = objs.filter((o) => o.status === "COMMITTED" && o.purgedAtMs === null);
    const storagePaths = toPurge.map((o) => o.storagePath);

    const deleted = await deleteStorageWithErrorCapture(
      deps.supabase,
      storagePaths,
      occ.occurrenceId,
      storageErrors,
    );
    if (!deleted) {
      continue;
    }

    for (const obj of toPurge) {
      await deps.store.markObjectPurged(obj.objectId, nowMs);
      deletedObjectCount += 1;
    }
    await deps.store.markOccurrenceRetentionCompleted(occ.occurrenceId);
    purgedOccurrences.push(occ.occurrenceId);
  }

  return {
    ok: true,
    timestampMs: nowMs,
    expiredOrphanIntentIds,
    purgedOccurrences,
    deletedObjectCount,
    storageErrors,
  };
}

async function validateMutationHeaders(
  request: Request,
  expectedOrigin: string,
  storedCsrfHashHex: string,
): Promise<Response | null> {
  const origin = request.headers.get("Origin");
  if (!origin || origin !== expectedOrigin) {
    return noStoreJson({ ok: false, error: "ORIGIN_MISMATCH" }, 403);
  }
  const csrfHeader = request.headers.get("X-CSRF-Token");
  if (!csrfHeader) {
    return noStoreJson({ ok: false, error: "CSRF_TOKEN_INVALID" }, 403);
  }
  const headerHashHex = await sha256Hex(csrfHeader);
  if (!timingSafeEqualHex(headerHashHex, storedCsrfHashHex)) {
    return noStoreJson({ ok: false, error: "CSRF_TOKEN_INVALID" }, 403);
  }
  return null;
}

async function parseJsonBody(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const parsed: unknown = await request.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return null;
    }
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
}

export function createS1RouteHandler(deps: S1HarnessDeps) {
  return async function handleS1Request(request: Request): Promise<Response | null> {
    const url = new URL(request.url);
    const path = url.pathname;
    if (!path.startsWith("/api/s1/")) {
      return null;
    }

    if (deps.appMode !== "s1-nonprod") {
      return noStoreJson({ ok: false, error: "S1_HARNESS_DISABLED" }, 403);
    }

    if (request.method === "GET" && path === "/api/s1/time") {
      return noStoreJson(
        {
          ok: true,
          serverNowMs: deps.clock.nowMs(),
          appMode: deps.appMode,
          supabaseConfigured: deps.supabase !== null,
        },
        200,
      );
    }

    if (request.method === "POST" && path === "/api/s1/auth/parent-login") {
      const origin = request.headers.get("Origin");
      if (!origin || origin !== url.origin) {
        return noStoreJson({ ok: false, error: "ORIGIN_MISMATCH" }, 403);
      }

      const body = await parseJsonBody(request);
      if (!body) {
        return noStoreJson({ ok: false, error: "INVALID_JSON" }, 400);
      }
      const email = typeof body.email === "string" ? body.email.trim() : "";
      const password = typeof body.password === "string" ? body.password : "";
      const deviceEnrollmentId = resolveOptionalSafeId(body.deviceEnrollmentId, "s1-shared-ipad-01");
      if (!deviceEnrollmentId) {
        return noStoreJson({ ok: false, error: "INVALID_IDENTIFIER" }, 400);
      }

      if (!email || !password) {
        return noStoreJson({ ok: false, error: "CREDENTIALS_REQUIRED" }, 400);
      }

      let parentUserId = "";
      if (deps.parentVerifier) {
        const res = await deps.parentVerifier(email, password);
        if (!res.ok || !res.userId) {
          return noStoreJson({ ok: false, error: "INVALID_CREDENTIALS" }, 401);
        }
        parentUserId = res.userId;
      } else if (deps.supabase) {
        const res = await deps.supabase.signInParentWithPassword(email, password);
        if (!res.ok || !res.userId) {
          return noStoreJson({ ok: false, error: "INVALID_CREDENTIALS" }, 401);
        }
        parentUserId = res.userId;
      } else {
        return noStoreJson({ ok: false, error: "AUTH_NOT_CONFIGURED" }, 503);
      }

      const authorized = await deps.store.isAuthorizedParent(parentUserId, email);
      if (!authorized) {
        return noStoreJson({ ok: false, error: "PARENT_NOT_AUTHORIZED" }, 403);
      }

      const existingDevice = await deps.store.getDevice(deviceEnrollmentId);
      if (existingDevice && existingDevice.revokedAtMs !== null) {
        return noStoreJson({ ok: false, error: "DEVICE_REVOKED" }, 403);
      }

      const device: S1DeviceRecord = existingDevice ?? {
        deviceEnrollmentId,
        householdId: SYNTHETIC_HOUSEHOLD.householdId,
        sessionVersion: 1,
        revokedAtMs: null,
      };
      if (!existingDevice) {
        await deps.store.saveDevice(device);
      }

      const nowMs = deps.clock.nowMs();
      const token = generateHex(32);
      const rawCsrfToken = generateHex(24);
      const csrfTokenSha256 = await sha256Hex(rawCsrfToken);
      const session: SessionRecord = {
        sessionId: generateHex(16),
        tokenHashHex: await sha256Hex(token),
        csrfToken: csrfTokenSha256,
        householdId: SYNTHETIC_HOUSEHOLD.householdId,
        deviceEnrollmentId,
        role: "parent",
        childProfileId: null,
        parentUserId,
        sessionVersion: device.sessionVersion,
        expiresAtMs: nowMs + SESSION_TTL_MS,
        revokedAtMs: null,
      };
      await deps.store.saveSession(session);

      return noStoreJson(
        {
          ok: true,
          role: session.role,
          householdId: session.householdId,
          deviceEnrollmentId: session.deviceEnrollmentId,
          sessionVersion: session.sessionVersion,
          csrfToken: rawCsrfToken,
        },
        200,
        {
          "Set-Cookie": buildSessionCookie(token, 43_200),
        },
      );
    }

    if (request.method === "GET" && path === "/api/s1/auth/me") {
      const auth = await verifyS1SessionRequest(request, deps);
      if (!auth.ok) {
        return auth.response;
      }
      return noStoreJson(
        {
          ok: true,
          role: auth.session.role,
          householdId: auth.session.householdId,
          childProfileId: auth.session.childProfileId,
          deviceEnrollmentId: auth.session.deviceEnrollmentId,
          sessionVersion: auth.session.sessionVersion,
        },
        200,
      );
    }

    if (request.method === "POST" && path === "/api/s1/auth/switch-child") {
      const auth = await verifyS1SessionRequest(request, deps);
      if (!auth.ok) {
        return auth.response;
      }
      if (auth.session.role !== "parent") {
        return noStoreJson({ ok: false, error: "PARENT_ROLE_REQUIRED" }, 403);
      }
      const csrfFail = await validateMutationHeaders(request, url.origin, auth.session.csrfToken);
      if (csrfFail) {
        return csrfFail;
      }

      const body = await parseJsonBody(request);
      if (!body) {
        return noStoreJson({ ok: false, error: "INVALID_JSON" }, 400);
      }
      const pin = typeof body.pin === "string" ? body.pin : "";
      const childProfileId =
        typeof body.childProfileId === "string" && body.childProfileId.trim().length > 0
          ? body.childProfileId.trim()
          : SYNTHETIC_CHILD_PROFILES[0].childProfileId;

      if (!VALID_CHILD_IDS.has(childProfileId)) {
        return noStoreJson({ ok: false, error: "INVALID_CHILD_PROFILE" }, 400);
      }

      if (!deps.pinPepper || deps.pinPepper.length < 16) {
        return noStoreJson({ ok: false, error: "PIN_PEPPER_NOT_CONFIGURED" }, 500);
      }

      let submittedDigest: string;
      try {
        submittedDigest = await computePepperedPinDigest(pin, deps.pinPepper);
      } catch {
        return noStoreJson({ ok: false, error: "INVALID_PIN_FORMAT" }, 400);
      }

      const nowMs = deps.clock.nowMs();
      let pinOutcome: S1PinVerifyOutcome;
      try {
        pinOutcome = await deps.store.verifyChildPinWithThrottle({
          deviceEnrollmentId: auth.session.deviceEnrollmentId,
          childProfileId,
          pepperedDigest: submittedDigest,
          nowMs,
        });
      } catch {
        return noStoreJson({ ok: false, error: "THROTTLE_STORE_UNAVAILABLE" }, 503);
      }

      if (!pinOutcome.allowed) {
        return noStoreJson(
          {
            ok: false,
            error: pinOutcome.reason,
            lockedUntilMs: pinOutcome.lockedUntilMs,
          },
          429,
        );
      }
      if (!pinOutcome.matched) {
        return noStoreJson({ ok: false, error: "INVALID_PIN" }, 401);
      }

      const bump = await deps.store.bumpDeviceSessionVersionAtomic(
        auth.session.deviceEnrollmentId,
        auth.session.sessionVersion,
        nowMs,
      );
      if (bump.reason === "DEVICE_REVOKED") {
        return noStoreJson({ ok: false, error: "DEVICE_REVOKED" }, 403);
      }
      if (!bump.applied || bump.nextVersion === null) {
        return noStoreJson({ ok: false, error: "SESSION_VERSION_CONFLICT" }, 409);
      }
      const nextVersion = bump.nextVersion;

      const childToken = generateHex(32);
      const rawChildCsrf = generateHex(24);
      const childSession: SessionRecord = {
        sessionId: generateHex(16),
        tokenHashHex: await sha256Hex(childToken),
        csrfToken: await sha256Hex(rawChildCsrf),
        householdId: auth.session.householdId,
        deviceEnrollmentId: auth.session.deviceEnrollmentId,
        role: "child",
        childProfileId,
        parentUserId: null,
        sessionVersion: nextVersion,
        expiresAtMs: nowMs + SESSION_TTL_MS,
        revokedAtMs: null,
      };
      await deps.store.saveSession(childSession);

      return noStoreJson(
        {
          ok: true,
          role: childSession.role,
          householdId: childSession.householdId,
          childProfileId: childSession.childProfileId,
          deviceEnrollmentId: childSession.deviceEnrollmentId,
          sessionVersion: nextVersion,
          csrfToken: rawChildCsrf,
        },
        200,
        {
          "Set-Cookie": buildSessionCookie(childToken, 43_200),
        },
      );
    }

    if (request.method === "POST" && path === "/api/s1/benchmark/pin") {
      const auth = await verifyS1SessionRequest(request, deps);
      if (!auth.ok) {
        return auth.response;
      }
      if (auth.session.role !== "parent") {
        return noStoreJson({ ok: false, error: "PARENT_ROLE_REQUIRED" }, 403);
      }
      const csrfFail = await validateMutationHeaders(request, url.origin, auth.session.csrfToken);
      if (csrfFail) {
        return csrfFail;
      }

      const stats = await runPinHashBenchmark({
        pbkdf2Iterations: [10_000, 50_000, 100_000],
        runs: 5,
      });
      return noStoreJson(
        {
          ok: true,
          runtime: deps.supabase ? "cloudflare-worker" : "local-node",
          cpuLimitMs: 10,
          stats,
        },
        200,
      );
    }

    if (request.method === "POST" && path === "/api/s1/evidence/upload") {
      const auth = await verifyS1SessionRequest(request, deps);
      if (!auth.ok) {
        return auth.response;
      }
      const csrfFail = await validateMutationHeaders(request, url.origin, auth.session.csrfToken);
      if (csrfFail) {
        return csrfFail;
      }

      const mimeType = parseMimeBase(request.headers.get("Content-Type"));
      if (!ALLOWED_EVIDENCE_MIME_TYPES.has(mimeType)) {
        return noStoreJson({ ok: false, error: "UNSUPPORTED_MEDIA_TYPE" }, 415);
      }

      const stageHeader = (request.headers.get("X-Evidence-Stage") ?? "BEFORE").trim().toUpperCase();
      if (stageHeader !== "BEFORE" && stageHeader !== "AFTER" && stageHeader !== "REDO") {
        return noStoreJson({ ok: false, error: "INVALID_EVIDENCE_STAGE" }, 400);
      }
      const stage: EvidenceStage = stageHeader;

      const rawOccId = request.headers.get("X-Occurrence-Id")?.trim() || "s1-occ-default";
      const rawAttId = request.headers.get("X-Attempt-Id")?.trim() || "s1-att-default";
      if (!SAFE_ID_RE.test(rawOccId) || !SAFE_ID_RE.test(rawAttId)) {
        return noStoreJson({ ok: false, error: "INVALID_IDENTIFIER" }, 400);
      }

      const bytes = new Uint8Array(await request.arrayBuffer());
      if (bytes.byteLength < 1) {
        return noStoreJson({ ok: false, error: "INVALID_EVIDENCE_SIZE" }, 400);
      }
      if (bytes.byteLength > MAX_UPLOAD_BYTES) {
        return noStoreJson({ ok: false, error: "PAYLOAD_TOO_LARGE" }, 413);
      }

      const existingOcc = await deps.store.getOccurrence(rawOccId);
      if (existingOcc) {
        if (existingOcc.householdId !== auth.session.householdId) {
          return noStoreJson({ ok: false, error: "FORBIDDEN" }, 403);
        }
        if (auth.session.role === "child" && existingOcc.childProfileId !== auth.session.childProfileId) {
          return noStoreJson({ ok: false, error: "FORBIDDEN" }, 403);
        }
        if (existingOcc.handlingState === "FINAL") {
          return noStoreJson({ ok: false, error: "OCCURRENCE_ALREADY_FINAL" }, 409);
        }
      }

      const childProfileId =
        existingOcc?.childProfileId ??
        auth.session.childProfileId ??
        SYNTHETIC_CHILD_PROFILES[0].childProfileId;

      if (!existingOcc) {
        await deps.store.saveOccurrenceIfAbsent({
          occurrenceId: rawOccId,
          householdId: auth.session.householdId,
          childProfileId,
          requireImages: resolveServerRequireImages(rawOccId),
          handlingState: "WAITING_EXECUTION",
          occurrenceVersion: 1,
          serverStartedAtMs: null,
          durationSec: null,
          deadlineAtMs: null,
          submittedAtMs: null,
          finalReview: null,
          photoDueAtMs: null,
          retentionCompleted: false,
        });
      }

      const nowMs = deps.clock.nowMs();
      const intentId = `int-${generateHex(8)}`;
      const objectId = `obj-${generateHex(8)}`;
      const ext = extensionForMime(mimeType);
      const storagePath = `${auth.session.householdId}/${rawOccId}/${stage.toLowerCase()}-${objectId}.${ext}`;

      const openIntent: S1EvidenceObjectRecord = {
        objectId,
        intentId,
        occurrenceId: rawOccId,
        householdId: auth.session.householdId,
        childProfileId,
        attemptId: rawAttId,
        stage,
        storagePath,
        mimeType,
        byteSize: bytes.byteLength,
        status: "OPEN",
        expiresAtMs: nowMs + INTENT_ORPHAN_TTL_MS,
        photoDueAtMs: null,
        purgedAtMs: null,
        contentBytes: deps.supabase ? undefined : bytes,
      };
      await deps.store.saveEvidenceObject(openIntent);

      if (deps.supabase) {
        const uploadRes = await deps.supabase.uploadPrivateObject(storagePath, mimeType, bytes);
        if (!uploadRes.ok) {
          return noStoreJson({ ok: false, error: "SUPABASE_STORAGE_ERROR" }, 502);
        }
      }

      // Atomic commit locking s1_occurrences FOR UPDATE so post-FINAL uploads cannot stick (P1-COR-03)
      const committed = await deps.store.commitEvidenceObjectAtomic(
        objectId,
        rawOccId,
        deps.clock.nowMs(),
      );
      if (!committed) {
        let deleted = false;
        if (deps.supabase) {
          try {
            const delRes = await deps.supabase.deletePrivateObjects([storagePath]);
            deleted = delRes.ok;
          } catch {
            deleted = false;
          }
        } else {
          deleted = true;
        }
        if (deleted) {
          await deps.store.markOrphanExpiredAndPurged(objectId, deps.clock.nowMs());
        } else {
          await deps.store.saveEvidenceObject({
            ...openIntent,
            expiresAtMs: deps.clock.nowMs(),
          });
        }
        return noStoreJson({ ok: false, error: "OCCURRENCE_ALREADY_FINAL" }, 409);
      }

      return noStoreJson(
        {
          ok: true,
          objectId,
          occurrenceId: rawOccId,
          attemptId: rawAttId,
          stage,
          mimeType,
          byteSize: bytes.byteLength,
          uploadedAtMs: nowMs,
        },
        200,
      );
    }

    if (request.method === "POST" && path === "/api/s1/tasks/start") {
      const auth = await verifyS1SessionRequest(request, deps);
      if (!auth.ok) {
        return auth.response;
      }
      const csrfFail = await validateMutationHeaders(request, url.origin, auth.session.csrfToken);
      if (csrfFail) {
        return csrfFail;
      }

      const body = await parseJsonBody(request);
      if (!body) {
        return noStoreJson({ ok: false, error: "INVALID_JSON" }, 400);
      }
      const occurrenceId = resolveOptionalSafeId(body.occurrenceId, "s1-occ-default");
      if (!occurrenceId) {
        return noStoreJson({ ok: false, error: "INVALID_IDENTIFIER" }, 400);
      }
      const beforeObjectIds = Array.isArray(body.beforeObjectIds)
        ? body.beforeObjectIds.filter((item): item is string => typeof item === "string")
        : [];
      if (new Set(beforeObjectIds).size !== beforeObjectIds.length) {
        return noStoreJson({ ok: false, error: "DUPLICATE_EVIDENCE_ID" }, 400);
      }

      const rawDurationSec = typeof body.durationSec === "number" ? body.durationSec : 120;
      if (!Number.isInteger(rawDurationSec) || rawDurationSec < 10 || rawDurationSec > 7200) {
        return noStoreJson({ ok: false, error: "INVALID_DURATION" }, 400);
      }

      const childProfileId =
        auth.session.childProfileId ?? SYNTHETIC_CHILD_PROFILES[0].childProfileId;
      let existingOcc = await deps.store.getOccurrence(occurrenceId);
      if (!existingOcc) {
        await deps.store.saveOccurrenceIfAbsent({
          occurrenceId,
          householdId: auth.session.householdId,
          childProfileId,
          requireImages: resolveServerRequireImages(occurrenceId),
          handlingState: "WAITING_EXECUTION",
          occurrenceVersion: 1,
          serverStartedAtMs: null,
          durationSec: null,
          deadlineAtMs: null,
          submittedAtMs: null,
          finalReview: null,
          photoDueAtMs: null,
          retentionCompleted: false,
        });
        existingOcc = await deps.store.getOccurrence(occurrenceId);
      }
      if (!existingOcc) {
        return noStoreJson({ ok: false, error: "OCCURRENCE_NOT_FOUND" }, 404);
      }
      if (existingOcc.householdId !== auth.session.householdId) {
        return noStoreJson({ ok: false, error: "FORBIDDEN" }, 403);
      }
      if (auth.session.role === "child" && existingOcc.childProfileId !== auth.session.childProfileId) {
        return noStoreJson({ ok: false, error: "FORBIDDEN" }, 403);
      }
      if (existingOcc.handlingState === "FINAL") {
        return noStoreJson({ ok: false, error: "OCCURRENCE_ALREADY_FINAL" }, 409);
      }
      if (existingOcc.serverStartedAtMs !== null) {
        return noStoreJson({ ok: false, error: "TASK_ALREADY_STARTED" }, 409);
      }

      const requireImages = existingOcc.requireImages;
      if (requireImages && (beforeObjectIds.length < 1 || beforeObjectIds.length > 5)) {
        return noStoreJson({ ok: false, error: "EVIDENCE_COUNT_OUT_OF_RANGE" }, 400);
      }

      for (const objectId of beforeObjectIds) {
        const obj = await deps.store.getEvidenceObject(objectId);
        if (!obj || obj.status !== "COMMITTED" || obj.stage !== "BEFORE" || obj.occurrenceId !== occurrenceId) {
          return noStoreJson({ ok: false, error: "INVALID_BEFORE_EVIDENCE" }, 400);
        }
        if (obj.householdId !== auth.session.householdId) {
          return noStoreJson({ ok: false, error: "FORBIDDEN" }, 403);
        }
        if (auth.session.role === "child" && obj.childProfileId !== auth.session.childProfileId) {
          return noStoreJson({ ok: false, error: "FORBIDDEN" }, 403);
        }
      }

      const nowMs = deps.clock.nowMs();
      const deadlineAtMs = nowMs + rawDurationSec * 1_000;
      const cas = await deps.store.compareAndSwapOccurrence({
        occurrenceId,
        expectedVersion: existingOcc.occurrenceVersion,
        nextState: "WAITING_REFLECTION",
        serverStartedAtMs: nowMs,
        durationSec: rawDurationSec,
        deadlineAtMs,
      });
      if (!cas.applied) {
        return noStoreJson(
          { ok: false, error: cas.conflictCode === "ALREADY_FINALIZED" ? "OCCURRENCE_ALREADY_FINAL" : "TASK_ALREADY_STARTED" },
          409,
        );
      }

      return noStoreJson(
        {
          ok: true,
          occurrenceId,
          occurrenceVersion: cas.currentVersion,
          serverStartedAtMs: nowMs,
          durationSec: rawDurationSec,
          deadlineAtMs,
          beforeCount: beforeObjectIds.length,
        },
        200,
      );
    }

    if (request.method === "POST" && path === "/api/s1/tasks/submit") {
      const auth = await verifyS1SessionRequest(request, deps);
      if (!auth.ok) {
        return auth.response;
      }
      const csrfFail = await validateMutationHeaders(request, url.origin, auth.session.csrfToken);
      if (csrfFail) {
        return csrfFail;
      }

      const body = await parseJsonBody(request);
      if (!body) {
        return noStoreJson({ ok: false, error: "INVALID_JSON" }, 400);
      }
      const occurrenceId = resolveOptionalSafeId(body.occurrenceId, "s1-occ-default");
      if (!occurrenceId) {
        return noStoreJson({ ok: false, error: "INVALID_IDENTIFIER" }, 400);
      }
      const afterObjectIds = Array.isArray(body.afterObjectIds)
        ? body.afterObjectIds.filter((item): item is string => typeof item === "string")
        : [];
      if (new Set(afterObjectIds).size !== afterObjectIds.length) {
        return noStoreJson({ ok: false, error: "DUPLICATE_EVIDENCE_ID" }, 400);
      }

      const occ = await deps.store.getOccurrence(occurrenceId);
      if (!occ) {
        return noStoreJson({ ok: false, error: "OCCURRENCE_NOT_FOUND" }, 404);
      }
      if (occ.householdId !== auth.session.householdId) {
        return noStoreJson({ ok: false, error: "FORBIDDEN" }, 403);
      }
      if (auth.session.role === "child" && occ.childProfileId !== auth.session.childProfileId) {
        return noStoreJson({ ok: false, error: "FORBIDDEN" }, 403);
      }
      if (occ.handlingState !== "WAITING_REFLECTION") {
        return noStoreJson({ ok: false, error: "INVALID_HANDLING_STATE" }, 409);
      }

      if (occ.requireImages && (afterObjectIds.length < 1 || afterObjectIds.length > 5)) {
        return noStoreJson({ ok: false, error: "EVIDENCE_COUNT_OUT_OF_RANGE" }, 400);
      }
      for (const objectId of afterObjectIds) {
        const obj = await deps.store.getEvidenceObject(objectId);
        if (!obj || obj.status !== "COMMITTED" || obj.stage !== "AFTER" || obj.occurrenceId !== occurrenceId) {
          return noStoreJson({ ok: false, error: "INVALID_AFTER_EVIDENCE" }, 400);
        }
        if (obj.householdId !== auth.session.householdId) {
          return noStoreJson({ ok: false, error: "FORBIDDEN" }, 403);
        }
        if (auth.session.role === "child" && obj.childProfileId !== auth.session.childProfileId) {
          return noStoreJson({ ok: false, error: "FORBIDDEN" }, 403);
        }
      }

      const submittedAtMs = deps.clock.nowMs();
      const cas = await deps.store.compareAndSwapOccurrence({
        occurrenceId,
        expectedVersion: occ.occurrenceVersion,
        nextState: "PARENT_PENDING",
        submittedAtMs,
      });
      if (!cas.applied) {
        return noStoreJson({ ok: false, error: cas.conflictCode }, 409);
      }

      return noStoreJson(
        {
          ok: true,
          occurrenceId,
          occurrenceVersion: cas.currentVersion,
          handlingState: "PARENT_PENDING",
          submittedAtMs,
          afterCount: afterObjectIds.length,
        },
        200,
      );
    }

    if (request.method === "POST" && path === "/api/s1/tasks/finalize") {
      const auth = await verifyS1SessionRequest(request, deps);
      if (!auth.ok) {
        return auth.response;
      }
      if (auth.session.role !== "parent") {
        return noStoreJson({ ok: false, error: "PARENT_ROLE_REQUIRED" }, 403);
      }
      const csrfFail = await validateMutationHeaders(request, url.origin, auth.session.csrfToken);
      if (csrfFail) {
        return csrfFail;
      }

      const body = await parseJsonBody(request);
      if (!body) {
        return noStoreJson({ ok: false, error: "INVALID_JSON" }, 400);
      }
      const occurrenceId = resolveOptionalSafeId(body.occurrenceId, "s1-occ-default");
      if (!occurrenceId) {
        return noStoreJson({ ok: false, error: "INVALID_IDENTIFIER" }, 400);
      }
      const idempotencyKey =
        typeof body.idempotencyKey === "string" && body.idempotencyKey.trim().length > 0
          ? body.idempotencyKey.trim()
          : `fin-${generateHex(8)}`;

      const rawOutcome = typeof body.outcome === "string" ? body.outcome : "APPROVED_FULL";
      const rawParticipation = typeof body.participation === "string" ? body.participation : "NEUTRAL";
      if (
        !ALLOWED_OUTCOMES.has(rawOutcome as FinalOutcome) ||
        !ALLOWED_PARTICIPATIONS.has(rawParticipation as ParticipationLevel)
      ) {
        return noStoreJson({ ok: false, error: "INVALID_FINALIZE_INPUT" }, 400);
      }
      const outcome = rawOutcome as FinalOutcome;
      const participation = rawParticipation as ParticipationLevel;

      const retentionOverrideSec = body.retentionOverrideSec;
      if (retentionOverrideSec !== undefined) {
        if (
          typeof retentionOverrideSec !== "number" ||
          !Number.isInteger(retentionOverrideSec) ||
          retentionOverrideSec < MIN_OVERRIDE_SEC ||
          retentionOverrideSec > MAX_OVERRIDE_SEC
        ) {
          return noStoreJson({ ok: false, error: "INVALID_RETENTION_OVERRIDE" }, 400);
        }
      }

      const requestedExpectedVersion = body.expectedVersion;
      if (
        requestedExpectedVersion !== undefined &&
        (typeof requestedExpectedVersion !== "number" ||
          !Number.isInteger(requestedExpectedVersion) ||
          requestedExpectedVersion < 1)
      ) {
        return noStoreJson({ ok: false, error: "INVALID_EXPECTED_VERSION" }, 400);
      }

      const occ = await deps.store.getOccurrence(occurrenceId);
      if (!occ) {
        return noStoreJson({ ok: false, error: "OCCURRENCE_NOT_FOUND" }, 404);
      }
      if (occ.householdId !== auth.session.householdId) {
        return noStoreJson({ ok: false, error: "FORBIDDEN" }, 403);
      }

      const actorScope = auth.session.parentUserId ?? "parent-dev-01";
      const payloadSha256 = await sha256Hex(
        JSON.stringify({
          occurrenceId,
          outcome,
          participation,
          retentionOverrideSec: retentionOverrideSec ?? null,
        }),
      );
      const existingIdem = await deps.store.getIdempotency(
        actorScope,
        "S1_FINALIZE",
        idempotencyKey,
      );
      if (existingIdem) {
        if (!timingSafeEqualHex(existingIdem.payloadSha256, payloadSha256)) {
          return noStoreJson({ ok: false, error: "IDEMPOTENCY_PAYLOAD_MISMATCH" }, 409);
        }
        return noStoreJson(
          {
            ...existingIdem.responsePayload,
            code: "IDEMPOTENT_REPLAY",
            replayed: true,
          },
          existingIdem.responseStatus,
        );
      }

      if (occ.handlingState === "FINAL" && occ.finalReview !== null) {
        const canonicalPayload = {
          ok: true,
          code: "ALREADY_FINALIZED",
          replayed: false,
          occurrenceId,
          outcome: occ.finalReview.outcome,
          participation: occ.finalReview.participation,
          awardFormatted: occ.finalReview.awardFormatted,
          finalDecisionAtMs: occ.finalReview.finalDecisionAtMs,
          photoDueAtMs: occ.finalReview.photoDueAtMs,
        };
        await deps.store.saveIdempotency({
          actorScope,
          commandKind: "S1_FINALIZE",
          idempotencyKey,
          payloadSha256,
          expectedVersion: occ.occurrenceVersion,
          responseStatus: 200,
          responsePayload: canonicalPayload,
        });
        return noStoreJson(canonicalPayload, 200);
      }

      if (occ.handlingState !== "PARENT_PENDING" && occ.handlingState !== "WAITING_REFLECTION") {
        return noStoreJson({ ok: false, error: "INVALID_HANDLING_STATE" }, 409);
      }
      if (occ.handlingState === "WAITING_REFLECTION" && outcome !== "REJECTED") {
        return noStoreJson({ ok: false, error: "INVALID_HANDLING_STATE" }, 409);
      }
      if (requestedExpectedVersion !== undefined && requestedExpectedVersion !== occ.occurrenceVersion) {
        return noStoreJson({ ok: false, error: "VERSION_CONFLICT" }, 409);
      }

      const nowMs = deps.clock.nowMs();
      // ED-02 strict < deadline check evaluated at child completion/submission time (P1-COR-01)
      const effectiveCompletionMs = occ.submittedAtMs ?? nowMs;
      const isRawLate = occ.deadlineAtMs !== null && effectiveCompletionMs >= occ.deadlineAtMs;
      const calc = calculateAward({
        standardPointsMicro: S1_STANDARD_POINTS_MICRO,
        outcome,
        participation,
        isRawLate,
        isRedo: false,
      });

      const retentionMs =
        typeof retentionOverrideSec === "number"
          ? retentionOverrideSec * 1_000
          : FINAL_EVIDENCE_RETENTION_MS;
      const photoDueAtMs = nowMs + retentionMs;

      const finalReview: S1FinalReviewJson = {
        reviewId: `rev-${generateHex(8)}`,
        occurrenceId,
        householdId: occ.householdId,
        decidedByParentId: actorScope,
        outcome,
        participation,
        awardMicroStr: calc.awardMicro.toString(),
        awardFormatted: calc.awardFormatted,
        finalDecisionAtMs: nowMs,
        photoDueAtMs,
      };

      const cas = await deps.store.compareAndSwapOccurrence({
        occurrenceId,
        expectedVersion: requestedExpectedVersion ?? occ.occurrenceVersion,
        nextState: "FINAL",
        finalReview,
        photoDueAtMs,
      });

      if (!cas.applied) {
        if (cas.conflictCode === "ALREADY_FINALIZED" && cas.finalReview) {
          const canonicalPayload = {
            ok: true,
            code: "ALREADY_FINALIZED",
            replayed: false,
            occurrenceId,
            outcome: cas.finalReview.outcome,
            participation: cas.finalReview.participation,
            awardFormatted: cas.finalReview.awardFormatted,
            finalDecisionAtMs: cas.finalReview.finalDecisionAtMs,
            photoDueAtMs: cas.photoDueAtMs ?? cas.finalReview.photoDueAtMs,
          };
          await deps.store.saveIdempotency({
            actorScope,
            commandKind: "S1_FINALIZE",
            idempotencyKey,
            payloadSha256,
            expectedVersion: cas.currentVersion,
            responseStatus: 200,
            responsePayload: canonicalPayload,
          });
          return noStoreJson(canonicalPayload, 200);
        }
        return noStoreJson({ ok: false, error: cas.conflictCode }, 409);
      }

      const responsePayload = {
        ok: true,
        code: "FINALIZED",
        replayed: false,
        occurrenceId,
        occurrenceVersion: cas.currentVersion,
        outcome,
        participation,
        awardFormatted: calc.awardFormatted,
        finalDecisionAtMs: nowMs,
        photoDueAtMs,
      };
      await deps.store.saveIdempotency({
        actorScope,
        commandKind: "S1_FINALIZE",
        idempotencyKey,
        payloadSha256,
        expectedVersion: occ.occurrenceVersion,
        responseStatus: 200,
        responsePayload,
      });

      return noStoreJson(responsePayload, 200);
    }

    if (request.method === "POST" && path === "/api/s1/retention/run-now") {
      const auth = await verifyS1SessionRequest(request, deps);
      if (!auth.ok) {
        return auth.response;
      }
      if (auth.session.role !== "parent") {
        return noStoreJson({ ok: false, error: "PARENT_ROLE_REQUIRED" }, 403);
      }
      const csrfFail = await validateMutationHeaders(request, url.origin, auth.session.csrfToken);
      if (csrfFail) {
        return csrfFail;
      }

      const summary = await runRetentionSweep(deps);
      return noStoreJson(summary, 200);
    }

    return noStoreJson({ ok: false, error: "NOT_FOUND" }, 404);
  };
}
