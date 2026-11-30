import { describe, expect, it } from "vitest";
import { HEALTH_ENDPOINT, fetchHealth } from "./health";

describe("Same-origin frontend health client", () => {
  it("calls relative /api/health with same-origin credentials and no-store cache", async () => {
    const capturedCalls: Array<{ input: string | URL | Request; init?: RequestInit }> = [];
    const mockFetch: typeof fetch = async (input, init) => {
      capturedCalls.push({ input, init });
      return new Response(
        JSON.stringify({
          ok: true,
          service: "houseworks-worker",
          mode: "local-baseline",
          timestampMs: 1_789_000_000_000,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    };

    const result = await fetchHealth(mockFetch);
    expect(capturedCalls).toHaveLength(1);
    expect(capturedCalls[0]?.input).toBe(HEALTH_ENDPOINT);
    expect(capturedCalls[0]?.init?.credentials).toBe("same-origin");
    expect(capturedCalls[0]?.init?.cache).toBe("no-store");
    expect(result).toEqual({
      ok: true,
      service: "houseworks-worker",
      mode: "local-baseline",
      timestampMs: 1_789_000_000_000,
    });
  });

  it("throws explicit error when /api/health returns non-OK HTTP status", async () => {
    const failingFetch: typeof fetch = async () =>
      new Response("Service Unavailable", { status: 503 });

    await expect(fetchHealth(failingFetch)).rejects.toThrow("Health check failed with status 503");
  });
});
