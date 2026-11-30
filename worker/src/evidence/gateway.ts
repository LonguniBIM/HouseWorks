import type { Clock } from "@houseworks/domain";
import { parseSessionCookie, type SessionManager } from "../auth/session.js";
import { ALLOWED_EVIDENCE_MIME_TYPES, type EvidenceLifecycleStore } from "../retention/contracts.js";

export interface RedactedAuditEvent {
  timestampMs: number;
  route: "/api/evidence/:id";
  objectId: string;
  actorRole: "parent" | "child" | "anonymous";
  status: number;
  outcome: string;
}

export interface AuditLogger {
  log(event: RedactedAuditEvent): void;
}

function noStoreJson(body: unknown, status: number): Response {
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

/**
 * Authenticated private evidence read gateway for GET /api/evidence/:id (SEC-001, SEC-002, ED-06, ED-12, A20).
 * Enforces household/child scope, Cache-Control: private, no-store, redacted audit logs,
 * and instant 410 denial at now >= final_decision_at + 72h even before physical byte removal.
 */
export async function handleEvidenceRead(
  request: Request,
  objectId: string,
  deps: {
    sessionManager: SessionManager;
    evidenceStore: EvidenceLifecycleStore;
    clock: Clock;
    logger?: AuditLogger;
  },
): Promise<Response> {
  const nowMs = deps.clock.nowMs();
  const token = parseSessionCookie(request.headers.get("Cookie"));
  const session = await deps.sessionManager.verifySessionToken(token);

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

  if (!session) {
    emitLog(401, "UNAUTHENTICATED", "anonymous");
    return noStoreJson({ ok: false, error: "UNAUTHENTICATED" }, 401);
  }

  const obj = deps.evidenceStore.getObject(objectId);
  if (!obj || !obj.isCommitted) {
    emitLog(404, "EVIDENCE_NOT_FOUND", session.role);
    return noStoreJson({ ok: false, error: "EVIDENCE_NOT_FOUND" }, 404);
  }

  if (obj.householdId !== session.householdId) {
    emitLog(403, "CROSS_HOUSEHOLD_DENIED", session.role);
    return noStoreJson({ ok: false, error: "FORBIDDEN" }, 403);
  }

  if (session.role === "child" && obj.childProfileId !== session.childProfileId) {
    emitLog(403, "CROSS_CHILD_DENIED", session.role);
    return noStoreJson({ ok: false, error: "FORBIDDEN" }, 403);
  }

  if (!ALLOWED_EVIDENCE_MIME_TYPES.has(obj.mimeType)) {
    emitLog(415, "UNSUPPORTED_MEDIA_TYPE", session.role);
    return noStoreJson({ ok: false, error: "UNSUPPORTED_MEDIA_TYPE" }, 415);
  }

  const occ = deps.evidenceStore.getOccurrence(obj.occurrenceId);
  const effectiveDueAtMs = obj.photoDueAtMs ?? occ?.finalReview?.photoDueAtMs ?? null;
  if (obj.purgedAtMs !== null || (effectiveDueAtMs !== null && nowMs >= effectiveDueAtMs)) {
    emitLog(410, "RETENTION_EXPIRED", session.role);
    return noStoreJson({ ok: false, error: "EVIDENCE_RETENTION_EXPIRED" }, 410);
  }

  emitLog(200, "SERVED_PRIVATE", session.role);
  const bodyBuffer = new ArrayBuffer(obj.contentBytes.byteLength);
  new Uint8Array(bodyBuffer).set(obj.contentBytes);
  return new Response(bodyBuffer, {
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
