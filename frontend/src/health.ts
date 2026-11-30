export interface WorkerHealthResponse {
  ok: boolean;
  service: string;
  mode: string;
  timestampMs: number;
}

export const HEALTH_ENDPOINT = "/api/health";

export async function fetchHealth(
  fetcher: typeof fetch = fetch,
): Promise<WorkerHealthResponse> {
  const response = await fetcher(HEALTH_ENDPOINT, {
    method: "GET",
    credentials: "same-origin",
    cache: "no-store",
  });

  if (!response.ok) {
    throw new Error(`Health check failed with status ${response.status}`);
  }

  let payload: Partial<WorkerHealthResponse>;
  try {
    payload = (await response.json()) as Partial<WorkerHealthResponse>;
  } catch {
    throw new Error("Invalid JSON response from /api/health");
  }
  if (
    typeof payload.ok !== "boolean" ||
    typeof payload.service !== "string" ||
    typeof payload.mode !== "string" ||
    typeof payload.timestampMs !== "number"
  ) {
    throw new Error("Invalid health payload shape from /api/health");
  }

  return {
    ok: payload.ok,
    service: payload.service,
    mode: payload.mode,
    timestampMs: payload.timestampMs,
  };
}
