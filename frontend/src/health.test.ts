import { describe, expect, it } from "vitest";
import { fetchHealth } from "./health";

describe("Same-origin frontend health client", () => {
  it("calls literal relative /api/health with same-origin credentials and no-store cache", async () => {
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
    const requestedUrl = String(capturedCalls[0]?.input);
    expect(requestedUrl).toBe("/api/health");
    expect(new URL(requestedUrl, "https://app.local").origin).toBe("https://app.local");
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

  it("throws explicit error on non-JSON 200 response or invalid payload shape", async () => {
    const htmlFetch: typeof fetch = async () =>
      new Response("<html><body>Not JSON</body></html>", { status: 200 });
    await expect(fetchHealth(htmlFetch)).rejects.toThrow("Invalid JSON response from /api/health");

    const badShapeFetch: typeof fetch = async () =>
      new Response(JSON.stringify({ ok: true }), { status: 200 });
    await expect(fetchHealth(badShapeFetch)).rejects.toThrow(
      "Invalid health payload shape from /api/health",
    );
  });
});
