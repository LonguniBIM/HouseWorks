import { SystemClock, type Clock } from "@houseworks/domain";

export interface HealthPayload {
  ok: true;
  service: "houseworks-worker";
  mode: "local-baseline";
  timestampMs: number;
}

export interface WorkerDeps {
  clock?: Clock;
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

      return jsonResponse({ ok: false, error: "NOT_FOUND" }, 404);
    },
  };
}

const defaultWorker = createWorkerHandler();
export default defaultWorker;
