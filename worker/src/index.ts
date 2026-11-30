import { SystemClock, type Clock } from "@houseworks/domain";
import type { SessionManager } from "./auth/session.js";
import { handleEvidenceRead, type AuditLogger } from "./evidence/gateway.js";
import type { EvidenceLifecycleStore } from "./retention/contracts.js";

export interface HealthPayload {
  ok: true;
  service: "houseworks-worker";
  mode: "local-baseline";
  timestampMs: number;
}

export interface WorkerDeps {
  clock?: Clock;
  sessionManager?: SessionManager;
  evidenceStore?: EvidenceLifecycleStore;
  logger?: AuditLogger;
}

function jsonResponse(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export function createWorkerHandler(deps: WorkerDeps = {}): {
  fetch: (request: Request) => Promise<Response>;
} {
  const clock = deps.clock ?? new SystemClock();

  return {
    async fetch(request: Request): Promise<Response> {
      const url = new URL(request.url);

      if (request.method === "GET" && url.pathname === "/api/health") {
        const payload: HealthPayload = {
          ok: true,
          service: "houseworks-worker",
          mode: "local-baseline",
          timestampMs: clock.nowMs(),
        };
        return jsonResponse(payload, 200);
      }

      if (
        request.method === "GET" &&
        url.pathname.startsWith("/api/evidence/") &&
        deps.sessionManager &&
        deps.evidenceStore
      ) {
        const objectId = url.pathname.slice("/api/evidence/".length);
        if (!objectId || objectId.includes("/")) {
          return jsonResponse({ ok: false, error: "INVALID_EVIDENCE_ID" }, 400);
        }
        return handleEvidenceRead(request, objectId, {
          sessionManager: deps.sessionManager,
          evidenceStore: deps.evidenceStore,
          clock,
          logger: deps.logger,
        });
      }

      return jsonResponse({ ok: false, error: "NOT_FOUND" }, 404);
    },
  };
}

const defaultWorker = createWorkerHandler();
export default defaultWorker;
