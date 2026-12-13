import {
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
  SessionManager,
  validateMutationOriginAndCsrf,
  type SessionRecord,
} from "../auth/session.js";
import type { AppMode, WorkerEnv } from "../env.js";
import { isSupabaseConfigured, resolveAppMode } from "../env.js";
import type { AuditLogger } from "../evidence/gateway.js";
import {
  ALLOWED_EVIDENCE_MIME_TYPES,
  EvidenceLifecycleStore,
  type EvidenceStage,
} from "../retention/contracts.js";
import { SupabaseGatewayClient } from "../supabase/client.js";

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const DEFAULT_DEV_PIN = "2468";
const DEFAULT_DEV_PEPPER = "s1-nonprod-local-test-pepper-32b";
const SAFE_ID_RE = /^[A-Za-z0-9_-]{1,80}$/;

export interface StartedTaskRecord {
  occurrenceId: string;
  householdId: string;
  childProfileId: string;
  serverStartedAtMs: number;
  durationSec: number;
  deadlineAtMs: number;
  beforeObjectIds: readonly string[];
}

export interface S1HarnessDeps {
  clock: Clock;
  appMode: AppMode;
  sessionManager: SessionManager;
  throttleController: PinThrottleController;
  evidenceStore: EvidenceLifecycleStore;
  supabase: SupabaseGatewayClient | null;
  pinPepper: string;
  expectedChildPin: string;
  expectedParentEmail: string;
  parentVerifier?: (email: string, password: string) => Promise<{ ok: boolean; userId?: string }>;
  logger?: AuditLogger;
}

export class S1HarnessState {
  readonly clock: Clock;
  readonly sessionManager: SessionManager;
  readonly throttleController: PinThrottleController;
  readonly evidenceStore: EvidenceLifecycleStore;
  readonly startedTasks = new Map<string, StartedTaskRecord>();
  readonly objectsByOccurrence = new Map<string, Set<string>>();
  readonly retentionDueOverrideByOccurrence = new Map<string, number>();

  constructor(clock: Clock = new SystemClock()) {
    this.clock = clock;
    this.sessionManager = new SessionManager(clock);
    this.throttleController = new PinThrottleController(new InMemoryPinThrottleStore(), clock);
    this.evidenceStore = new EvidenceLifecycleStore();
  }

  trackObjectForOccurrence(occurrenceId: string, objectId: string): void {
    let set = this.objectsByOccurrence.get(occurrenceId);
    if (!set) {
      set = new Set<string>();
      this.objectsByOccurrence.set(occurrenceId, set);
    }
    set.add(objectId);
  }

  isOverrideExpired(objectId: string, nowMs: number): boolean {
    const obj = this.evidenceStore.getObject(objectId);
    if (!obj) {
      return false;
    }
    const overrideDue = this.retentionDueOverrideByOccurrence.get(obj.occurrenceId);
    return overrideDue !== undefined && nowMs >= overrideDue;
  }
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

function generateId(prefix: string): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  let hex = "";
  for (const b of bytes) {
    hex += b.toString(16).padStart(2, "0");
  }
  return `${prefix}-${hex}`;
}

export function createS1DepsFromEnv(state: S1HarnessState, env?: WorkerEnv): S1HarnessDeps {
  const appMode = resolveAppMode(env);
  const supabase = isSupabaseConfigured(env)
    ? new SupabaseGatewayClient({
        supabaseUrl: env!.SUPABASE_URL!,
        serviceRoleKey: env!.SUPABASE_SERVICE_ROLE_KEY!,
        anonKey: env?.SUPABASE_ANON_KEY,
        evidenceBucket: env?.EVIDENCE_BUCKET_NAME || "houseworks-evidence-private",
      })
    : null;

  const pinPepper =
    env?.CHILD_PIN_PEPPER && env.CHILD_PIN_PEPPER.length >= 16
      ? env.CHILD_PIN_PEPPER
      : appMode === "production"
        ? ""
        : DEFAULT_DEV_PEPPER;

  return {
    clock: state.clock,
    appMode,
    sessionManager: state.sessionManager,
    throttleController: state.throttleController,
    evidenceStore: state.evidenceStore,
    supabase,
    pinPepper,
    expectedChildPin: DEFAULT_DEV_PIN,
    expectedParentEmail: "parent-dev@houseworks.test",
  };
}

export async function runRetentionSweep(params: {
  state: S1HarnessState;
  deps: S1HarnessDeps;
}): Promise<RetentionSweepSummary> {
  const nowMs = params.deps.clock.nowMs();
  const expiredOrphanIntentIds = params.deps.evidenceStore.sweepExpiredOrphans(nowMs);
  const purgedOccurrences: string[] = [];
  const storageErrors: string[] = [];
  let deletedObjectCount = 0;

  for (const [occurrenceId, objectIds] of params.state.objectsByOccurrence.entries()) {
    const job = params.deps.evidenceStore.getRetentionJob(occurrenceId);
    const overrideDueAtMs = params.state.retentionDueOverrideByOccurrence.get(occurrenceId);
    const dueAtMs = overrideDueAtMs ?? job?.dueAtMs ?? null;
    if (dueAtMs === null || nowMs < dueAtMs) {
      continue;
    }

    const storagePaths: string[] = [];
    for (const objId of objectIds) {
      const obj = params.deps.evidenceStore.getObject(objId);
      if (obj && obj.purgedAtMs === null) {
        storagePaths.push(obj.storagePath);
      }
    }

    if (storagePaths.length > 0 && params.deps.supabase) {
      const delRes = await params.deps.supabase.deletePrivateObjects(storagePaths);
      if (!delRes.ok) {
        storageErrors.push(`${occurrenceId}:status_${delRes.status}`);
        continue;
      }
    }

    const effectivePurgeNowMs =
      job && overrideDueAtMs !== undefined && nowMs >= overrideDueAtMs
        ? Math.max(nowMs, job.dueAtMs)
        : nowMs;
    const purgedHere = params.deps.evidenceStore.markPhysicalPurgeComplete(
      occurrenceId,
      effectivePurgeNowMs,
    );
    if (purgedHere > 0 || storagePaths.length > 0) {
      purgedOccurrences.push(occurrenceId);
      deletedObjectCount += purgedHere;
    }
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

async function requireSession(
  request: Request,
  deps: S1HarnessDeps,
): Promise<{ ok: true; token: string; session: SessionRecord } | { ok: false; response: Response }> {
  const token = parseSessionCookie(request.headers.get("Cookie"));
  const session = await deps.sessionManager.verifySessionToken(token);
  if (!token || !session) {
    return {
      ok: false,
      response: noStoreJson({ ok: false, error: "UNAUTHENTICATED" }, 401),
    };
  }
  return { ok: true, token, session };
}

function validateMutationHeaders(
  request: Request,
  expectedOrigin: string,
  csrfToken: string,
): Response | null {
  const check = validateMutationOriginAndCsrf({
    request,
    expectedOrigin,
    sessionCsrfToken: csrfToken,
  });
  if (!check.ok) {
    return noStoreJson({ ok: false, error: check.reason ?? "FORBIDDEN" }, 403);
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

export function createS1RouteHandler(state: S1HarnessState, deps: S1HarnessDeps) {
  return async function handleS1Request(request: Request): Promise<Response | null> {
    const url = new URL(request.url);
    const path = url.pathname;
    if (!path.startsWith("/api/s1/")) {
      return null;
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
      const deviceEnrollmentId =
        typeof body.deviceEnrollmentId === "string" && SAFE_ID_RE.test(body.deviceEnrollmentId)
          ? body.deviceEnrollmentId
          : "s1-shared-ipad-01";

      if (!email || !password) {
        return noStoreJson({ ok: false, error: "CREDENTIALS_REQUIRED" }, 400);
      }

      let parentUserId = "parent-dev-01";
      if (deps.parentVerifier) {
        const res = await deps.parentVerifier(email, password);
        if (!res.ok) {
          return noStoreJson({ ok: false, error: "INVALID_CREDENTIALS" }, 401);
        }
        parentUserId = res.userId ?? parentUserId;
      } else if (deps.supabase) {
        const res = await deps.supabase.signInParentWithPassword(email, password);
        if (!res.ok) {
          return noStoreJson({ ok: false, error: "INVALID_CREDENTIALS" }, 401);
        }
        parentUserId = res.userId ?? parentUserId;
      } else if (email !== deps.expectedParentEmail || password.length < 8) {
        return noStoreJson({ ok: false, error: "INVALID_CREDENTIALS" }, 401);
      }

      deps.sessionManager.registerDevice({
        deviceEnrollmentId,
        householdId: SYNTHETIC_HOUSEHOLD.householdId,
        revokedAtMs: null,
      });

      const issued = await deps.sessionManager.issueParentSession({
        householdId: SYNTHETIC_HOUSEHOLD.householdId,
        deviceEnrollmentId,
        parentUserId,
      });

      return noStoreJson(
        {
          ok: true,
          role: issued.session.role,
          householdId: issued.session.householdId,
          deviceEnrollmentId: issued.session.deviceEnrollmentId,
          sessionVersion: issued.session.sessionVersion,
          csrfToken: issued.session.csrfToken,
        },
        200,
        {
          "Set-Cookie": buildSessionCookie(issued.token, 43_200),
        },
      );
    }

    if (request.method === "GET" && path === "/api/s1/auth/me") {
      const auth = await requireSession(request, deps);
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
          csrfToken: auth.session.csrfToken,
        },
        200,
      );
    }

    if (request.method === "POST" && path === "/api/s1/auth/switch-child") {
      const auth = await requireSession(request, deps);
      if (!auth.ok) {
        return auth.response;
      }
      if (auth.session.role !== "parent") {
        return noStoreJson({ ok: false, error: "PARENT_ROLE_REQUIRED" }, 403);
      }
      const csrfFail = validateMutationHeaders(request, url.origin, auth.session.csrfToken);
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

      if (!deps.pinPepper || deps.pinPepper.length < 16) {
        return noStoreJson({ ok: false, error: "PIN_PEPPER_NOT_CONFIGURED" }, 500);
      }

      let submittedDigest: string;
      let expectedDigest: string;
      try {
        submittedDigest = await computePepperedPinDigest(pin, deps.pinPepper);
        expectedDigest = await computePepperedPinDigest(deps.expectedChildPin, deps.pinPepper);
      } catch {
        return noStoreJson({ ok: false, error: "INVALID_PIN_FORMAT" }, 400);
      }

      const pinMatched = timingSafeEqualHex(submittedDigest, expectedDigest);
      const decision = await deps.throttleController.checkAndRecordAttempt({
        deviceEnrollmentId: auth.session.deviceEnrollmentId,
        childProfileId,
        pinMatched,
      });

      if (!decision.allowed) {
        return noStoreJson(
          {
            ok: false,
            error: decision.reason,
            lockedUntilMs: decision.lockedUntilMs,
          },
          429,
        );
      }
      if (!pinMatched) {
        return noStoreJson({ ok: false, error: "INVALID_PIN" }, 401);
      }

      const downgraded = await deps.sessionManager.downgradeParentToChild({
        parentToken: auth.token,
        childProfileId,
      });

      return noStoreJson(
        {
          ok: true,
          role: downgraded.childSession.role,
          householdId: downgraded.childSession.householdId,
          childProfileId: downgraded.childSession.childProfileId,
          deviceEnrollmentId: downgraded.childSession.deviceEnrollmentId,
          sessionVersion: downgraded.newSessionVersion,
          csrfToken: downgraded.childSession.csrfToken,
        },
        200,
        {
          "Set-Cookie": buildSessionCookie(downgraded.childToken, 43_200),
        },
      );
    }

    if (request.method === "POST" && path === "/api/s1/benchmark/pin") {
      const auth = await requireSession(request, deps);
      if (!auth.ok) {
        return auth.response;
      }
      if (auth.session.role !== "parent") {
        return noStoreJson({ ok: false, error: "PARENT_ROLE_REQUIRED" }, 403);
      }
      const csrfFail = validateMutationHeaders(request, url.origin, auth.session.csrfToken);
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
          runtime: deps.appMode === "s1-nonprod" ? "cloudflare-worker" : "local-node",
          cpuLimitMs: 10,
          stats,
        },
        200,
      );
    }

    if (request.method === "POST" && path === "/api/s1/evidence/upload") {
      const auth = await requireSession(request, deps);
      if (!auth.ok) {
        return auth.response;
      }
      const csrfFail = validateMutationHeaders(request, url.origin, auth.session.csrfToken);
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

      const existingOcc = deps.evidenceStore.getOccurrence(rawOccId);
      if (existingOcc?.handlingState === "FINAL") {
        return noStoreJson({ ok: false, error: "OCCURRENCE_ALREADY_FINAL" }, 409);
      }

      const childProfileId =
        auth.session.childProfileId ?? SYNTHETIC_CHILD_PROFILES[0].childProfileId;
      if (!existingOcc) {
        deps.evidenceStore.seedOccurrence({
          occurrenceId: rawOccId,
          householdId: auth.session.householdId,
          childProfileId,
          occurrenceVersion: 1,
          handlingState: "WAITING_EXECUTION",
          finalReview: null,
        });
      }

      const nowMs = deps.clock.nowMs();
      const intentId = generateId("int");
      const objectId = generateId("obj");
      const ext = extensionForMime(mimeType);
      const objectKey = `${stage.toLowerCase()}-${objectId}.${ext}`;
      const storagePath = `${auth.session.householdId}/${rawOccId}/${objectKey}`;

      deps.evidenceStore.createUploadIntent({
        intentId,
        householdId: auth.session.householdId,
        childProfileId,
        occurrenceId: rawOccId,
        attemptId: rawAttId,
        stage,
        objectKey,
        mimeType,
        byteSize: bytes.byteLength,
        nowMs,
      });

      if (deps.supabase) {
        const uploadRes = await deps.supabase.uploadPrivateObject(storagePath, mimeType, bytes);
        if (!uploadRes.ok) {
          return noStoreJson({ ok: false, error: "SUPABASE_STORAGE_ERROR" }, 502);
        }
      }

      const committed = deps.evidenceStore.commitIntent({
        intentId,
        objectId,
        householdId: auth.session.householdId,
        attemptId: rawAttId,
        contentBytes: bytes,
        nowMs,
      });
      if (!committed.committed || !committed.object) {
        return noStoreJson({ ok: false, error: committed.reason }, 409);
      }

      state.trackObjectForOccurrence(rawOccId, committed.object.objectId);
      return noStoreJson(
        {
          ok: true,
          objectId: committed.object.objectId,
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
      const auth = await requireSession(request, deps);
      if (!auth.ok) {
        return auth.response;
      }
      const csrfFail = validateMutationHeaders(request, url.origin, auth.session.csrfToken);
      if (csrfFail) {
        return csrfFail;
      }

      const body = await parseJsonBody(request);
      if (!body) {
        return noStoreJson({ ok: false, error: "INVALID_JSON" }, 400);
      }
      const occurrenceId =
        typeof body.occurrenceId === "string" && SAFE_ID_RE.test(body.occurrenceId)
          ? body.occurrenceId
          : "s1-occ-default";
      const requireImages = body.requireImages !== false;
      const beforeObjectIds = Array.isArray(body.beforeObjectIds)
        ? body.beforeObjectIds.filter((item): item is string => typeof item === "string")
        : [];
      const rawDurationSec = typeof body.durationSec === "number" ? body.durationSec : 120;
      if (!Number.isInteger(rawDurationSec) || rawDurationSec < 10 || rawDurationSec > 7200) {
        return noStoreJson({ ok: false, error: "INVALID_DURATION" }, 400);
      }

      if (requireImages && (beforeObjectIds.length < 1 || beforeObjectIds.length > 5)) {
        return noStoreJson({ ok: false, error: "EVIDENCE_COUNT_OUT_OF_RANGE" }, 400);
      }

      for (const objectId of beforeObjectIds) {
        const obj = deps.evidenceStore.getObject(objectId);
        if (!obj || !obj.isCommitted || obj.stage !== "BEFORE" || obj.occurrenceId !== occurrenceId) {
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
      const childProfileId =
        auth.session.childProfileId ?? SYNTHETIC_CHILD_PROFILES[0].childProfileId;
      deps.evidenceStore.seedOccurrence({
        occurrenceId,
        householdId: auth.session.householdId,
        childProfileId,
        occurrenceVersion: 1,
        handlingState: "PARENT_PENDING",
        finalReview: null,
      });

      state.startedTasks.set(occurrenceId, {
        occurrenceId,
        householdId: auth.session.householdId,
        childProfileId,
        serverStartedAtMs: nowMs,
        durationSec: rawDurationSec,
        deadlineAtMs,
        beforeObjectIds,
      });

      return noStoreJson(
        {
          ok: true,
          occurrenceId,
          serverStartedAtMs: nowMs,
          durationSec: rawDurationSec,
          deadlineAtMs,
          beforeCount: beforeObjectIds.length,
        },
        200,
      );
    }

    if (request.method === "POST" && path === "/api/s1/tasks/finalize") {
      const auth = await requireSession(request, deps);
      if (!auth.ok) {
        return auth.response;
      }
      if (auth.session.role !== "parent") {
        return noStoreJson({ ok: false, error: "PARENT_ROLE_REQUIRED" }, 403);
      }
      const csrfFail = validateMutationHeaders(request, url.origin, auth.session.csrfToken);
      if (csrfFail) {
        return csrfFail;
      }

      const body = await parseJsonBody(request);
      if (!body) {
        return noStoreJson({ ok: false, error: "INVALID_JSON" }, 400);
      }
      const occurrenceId =
        typeof body.occurrenceId === "string" && SAFE_ID_RE.test(body.occurrenceId)
          ? body.occurrenceId
          : "s1-occ-default";
      const idempotencyKey =
        typeof body.idempotencyKey === "string" && body.idempotencyKey.trim().length > 0
          ? body.idempotencyKey.trim()
          : generateId("fin");
      const outcome = (typeof body.outcome === "string" ? body.outcome : "APPROVED_FULL") as FinalOutcome;
      const participation = (
        typeof body.participation === "string" ? body.participation : "NEUTRAL"
      ) as ParticipationLevel;
      const retentionOverrideSec = body.retentionOverrideSec;

      if (retentionOverrideSec !== undefined) {
        if (deps.appMode !== "s1-nonprod") {
          return noStoreJson({ ok: false, error: "RETENTION_OVERRIDE_FORBIDDEN" }, 403);
        }
        if (
          typeof retentionOverrideSec !== "number" ||
          !Number.isInteger(retentionOverrideSec) ||
          retentionOverrideSec < 60
        ) {
          return noStoreJson({ ok: false, error: "INVALID_RETENTION_OVERRIDE" }, 400);
        }
      }

      const occ = deps.evidenceStore.getOccurrence(occurrenceId);
      if (!occ) {
        return noStoreJson({ ok: false, error: "OCCURRENCE_NOT_FOUND" }, 404);
      }

      const nowMs = deps.clock.nowMs();
      const awardMicro =
        outcome === "REJECTED" || outcome === "NOT_COMPLETED" ? 0n : 20_000_000n;
      const result = await deps.evidenceStore.finalizeOccurrence({
        idempotencyKey,
        actorParentId: auth.session.parentUserId ?? "parent-dev-01",
        householdId: auth.session.householdId,
        occurrenceId,
        expectedVersion: occ.occurrenceVersion,
        outcome,
        participation,
        awardMicro,
        nowMs,
      });

      if (result.status !== 200) {
        return noStoreJson({ ok: false, error: result.code }, result.status);
      }

      let effectiveDueAtMs = result.finalReview?.photoDueAtMs ?? nowMs + 259_200_000;
      if (typeof retentionOverrideSec === "number") {
        effectiveDueAtMs = nowMs + retentionOverrideSec * 1_000;
        state.retentionDueOverrideByOccurrence.set(occurrenceId, effectiveDueAtMs);
      }

      return noStoreJson(
        {
          ok: true,
          code: result.code,
          occurrenceId,
          finalDecisionAtMs: result.finalReview?.finalDecisionAtMs ?? nowMs,
          photoDueAtMs: effectiveDueAtMs,
        },
        200,
      );
    }

    if (request.method === "POST" && path === "/api/s1/retention/run-now") {
      const auth = await requireSession(request, deps);
      if (!auth.ok) {
        return auth.response;
      }
      if (auth.session.role !== "parent") {
        return noStoreJson({ ok: false, error: "PARENT_ROLE_REQUIRED" }, 403);
      }
      const csrfFail = validateMutationHeaders(request, url.origin, auth.session.csrfToken);
      if (csrfFail) {
        return csrfFail;
      }

      const summary = await runRetentionSweep({ state, deps });
      return noStoreJson(summary, 200);
    }

    return noStoreJson({ ok: false, error: "NOT_FOUND" }, 404);
  };
}
