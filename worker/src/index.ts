import { SystemClock, type Clock } from "@houseworks/domain";
import type { SessionManager } from "./auth/session.js";
import type { AppMode, WorkerEnv } from "./env.js";
import { resolveAppMode } from "./env.js";
import { handleEvidenceRead, type AuditLogger } from "./evidence/gateway.js";
import type { EvidenceLifecycleStore } from "./retention/contracts.js";
import {
  createS1DepsFromEnv,
  createS1RouteHandler,
  runRetentionSweep,
  S1HarnessState,
  type S1HarnessDeps,
} from "./s1/harnessRoutes.js";

export interface HealthPayload {
  ok: true;
  service: "houseworks-worker";
  mode: AppMode;
  timestampMs: number;
}

export interface WorkerDeps {
  clock?: Clock;
  sessionManager?: SessionManager;
  evidenceStore?: EvidenceLifecycleStore;
  logger?: AuditLogger;
  s1State?: S1HarnessState;
  s1Deps?: S1HarnessDeps;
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

function noStoreExpiredResponse(): Response {
  return new Response(JSON.stringify({ ok: false, error: "EVIDENCE_RETENTION_EXPIRED" }), {
    status: 410,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "private, no-store",
      Pragma: "no-cache",
      Vary: "Cookie",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

const defaultS1State = new S1HarnessState(new SystemClock());

export function createWorkerHandler(deps: WorkerDeps = {}): {
  fetch: (request: Request, env?: WorkerEnv) => Promise<Response>;
  scheduled: (event: unknown, env?: WorkerEnv) => Promise<void>;
} {
  const clock = deps.clock ?? new SystemClock();

  return {
    async fetch(request: Request, env?: WorkerEnv): Promise<Response> {
      const url = new URL(request.url);
      const appMode = deps.s1Deps?.appMode ?? resolveAppMode(env);

      if (request.method === "GET" && url.pathname === "/api/health") {
        const payload: HealthPayload = {
          ok: true,
          service: "houseworks-worker",
          mode: appMode,
          timestampMs: clock.nowMs(),
        };
        return jsonResponse(payload, 200);
      }

      if (url.pathname.startsWith("/api/s1/")) {
        const s1State = deps.s1State ?? defaultS1State;
        const s1Deps = deps.s1Deps ?? createS1DepsFromEnv(s1State, env);
        const s1Response = await createS1RouteHandler(s1State, s1Deps)(request);
        if (s1Response) {
          return s1Response;
        }
      }

      const activeState = deps.s1State ?? defaultS1State;
      const activeSessionManager = deps.sessionManager ?? deps.s1Deps?.sessionManager ?? activeState.sessionManager;
      const activeEvidenceStore = deps.evidenceStore ?? deps.s1Deps?.evidenceStore ?? activeState.evidenceStore;

      if (request.method === "GET" && url.pathname.startsWith("/api/evidence/")) {
        const objectId = url.pathname.slice("/api/evidence/".length);
        if (!objectId || objectId.includes("/")) {
          return jsonResponse({ ok: false, error: "INVALID_EVIDENCE_ID" }, 400);
        }
        if (appMode === "s1-nonprod" && activeState.isOverrideExpired(objectId, clock.nowMs())) {
          const authCheck = await handleEvidenceRead(request, objectId, {
            sessionManager: activeSessionManager,
            evidenceStore: activeEvidenceStore,
            clock,
            logger: deps.logger,
          });
          if (authCheck.status === 200) {
            return noStoreExpiredResponse();
          }
          return authCheck;
        }
        return handleEvidenceRead(request, objectId, {
          sessionManager: activeSessionManager,
          evidenceStore: activeEvidenceStore,
          clock,
          logger: deps.logger,
        });
      }

      if (!url.pathname.startsWith("/api/") && env?.ASSETS) {
        return env.ASSETS.fetch(request);
      }

      return jsonResponse({ ok: false, error: "NOT_FOUND" }, 404);
    },

    async scheduled(_event: unknown, env?: WorkerEnv): Promise<void> {
      const s1State = deps.s1State ?? defaultS1State;
      const s1Deps = deps.s1Deps ?? createS1DepsFromEnv(s1State, env);
      await runRetentionSweep({ state: s1State, deps: s1Deps });
    },
  };
}

const defaultWorker = createWorkerHandler();
export default defaultWorker;
