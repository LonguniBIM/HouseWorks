import { FixedClock } from "@houseworks/domain";
import { describe, expect, it } from "vitest";
import { createWorkerHandler } from "./index.js";

describe("Worker same-origin health endpoint", () => {
  it("returns 200 JSON with Cache-Control: no-store and deterministic clock timestamp", async () => {
    const fixedTs = Date.UTC(2026, 8, 15, 12, 30, 0, 0);
    const worker = createWorkerHandler({ clock: new FixedClock(fixedTs) });

    const response = await worker.fetch(new Request("https://local.houseworks.test/api/health"));
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(response.headers.get("Content-Type")).toContain("application/json");

    const data = (await response.json()) as {
      ok: boolean;
      service: string;
      mode: string;
      timestampMs: number;
    };
    expect(data).toEqual({
      ok: true,
      service: "houseworks-worker",
      mode: "local-baseline",
      timestampMs: fixedTs,
    });
  });

  it("returns 404 NOT_FOUND for unknown routes and non-GET requests", async () => {
    const worker = createWorkerHandler({ clock: new FixedClock(1_000) });
    const response = await worker.fetch(new Request("https://local.houseworks.test/api/unknown"));

    expect(response.status).toBe(404);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
    const body = (await response.json()) as { ok: boolean; error: string };
    expect(body).toEqual({ ok: false, error: "NOT_FOUND" });

    const postHealth = await worker.fetch(
      new Request("https://local.houseworks.test/api/health", { method: "POST" }),
    );
    expect(postHealth.status).toBe(404);
  });
});
