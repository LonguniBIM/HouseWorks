import { SystemClock, type Clock } from "@houseworks/domain";
import type { SessionManager } from "./auth/session.js";
import type { AppMode, WorkerEnv } from "./env.js";
import { resolveAppMode } from "./env.js";
import { handleEvidenceRead, type AuditLogger } from "./evidence/gateway.js";
import type { EvidenceLifecycleStore } from "./retention/contracts.js";
import {
  createS1DepsFromEnv,
  createS1RouteHandler,
  handleS1EvidenceRead,
  runRetentionSweep,
  type InMemoryS1Store,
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
  s1Store?: InMemoryS1Store;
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
        if (appMode !== "s1-nonprod") {
          return jsonResponse({ ok: false, error: "NOT_FOUND" }, 404);
        }
        const s1Deps =
          deps.s1Deps ??
          createS1DepsFromEnv({
            env,
            clock,
            inMemoryStore: deps.s1Store,
            logger: deps.logger,
          });
        const s1Response = await createS1RouteHandler(s1Deps)(request);
        if (s1Response) {
          return s1Response;
        }
      }

      if (request.method === "GET" && url.pathname.startsWith("/api/evidence/")) {
        const objectId = url.pathname.slice("/api/evidence/".length);
        if (!objectId || objectId.includes("/")) {
          return jsonResponse({ ok: false, error: "INVALID_EVIDENCE_ID" }, 400);
        }
        if (deps.sessionManager && deps.evidenceStore) {
          return handleEvidenceRead(request, objectId, {
            sessionManager: deps.sessionManager,
            evidenceStore: deps.evidenceStore,
            clock,
            logger: deps.logger,
          });
        }
        if (appMode === "s1-nonprod" || deps.s1Deps || deps.s1Store) {
          const s1Deps =
            deps.s1Deps ??
            createS1DepsFromEnv({
              env,
              clock,
              inMemoryStore: deps.s1Store,
              logger: deps.logger,
            });
          return handleS1EvidenceRead(request, objectId, s1Deps);
        }
        return jsonResponse({ ok: false, error: "NOT_FOUND" }, 404);
      }

      if (!url.pathname.startsWith("/api/") && env?.ASSETS) {
        return env.ASSETS.fetch(request);
      }

      return jsonResponse({ ok: false, error: "NOT_FOUND" }, 404);
    },

    async scheduled(_event: unknown, env?: WorkerEnv): Promise<void> {
      const appMode = deps.s1Deps?.appMode ?? resolveAppMode(env);
      if (appMode !== "s1-nonprod") {
        return;
      }
      const s1Deps =
        deps.s1Deps ??
        createS1DepsFromEnv({
          env,
          clock,
          inMemoryStore: deps.s1Store,
          logger: deps.logger,
        });
      await runRetentionSweep(s1Deps);
    },
  };
}

const defaultWorker = createWorkerHandler();
export default defaultWorker;
