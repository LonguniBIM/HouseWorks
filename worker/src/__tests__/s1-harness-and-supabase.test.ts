import { SYNTHETIC_CHILD_PROFILES, SYNTHETIC_HOUSEHOLD } from "@houseworks/domain";
import { describe, expect, it } from "vitest";
import { createWorkerHandler } from "../index.js";
import { createS1DepsFromEnv, runRetentionSweep, S1HarnessState } from "../s1/harnessRoutes.js";
import { SupabaseGatewayClient } from "../supabase/client.js";

const ORIGIN = "https://houseworks-dev.example.workers.dev";
const BASE_NOW_MS = 1_797_164_000_000;

function extractCookieValue(setCookieHeader: string | null): string {
  if (!setCookieHeader) {
    throw new Error("Missing Set-Cookie header");
  }
  const semiIdx = setCookieHeader.indexOf(";");
  return semiIdx === -1 ? setCookieHeader : setCookieHeader.slice(0, semiIdx);
}

describe("SupabaseGatewayClient private adapter", () => {
  it("calls auth, rpc, private object upload/download/delete without public URLs", async () => {
    const calls: Array<{ url: string; method: string; headers: Record<string, string>; bodyText?: string }> = [];

    const fakeFetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const reqUrl = String(input);
      const headersRecord: Record<string, string> = {};
      if (init?.headers && !(init.headers instanceof Headers) && !Array.isArray(init.headers)) {
        for (const [k, v] of Object.entries(init.headers)) {
          headersRecord[k.toLowerCase()] = String(v);
        }
      }
      const bodyText = typeof init?.body === "string" ? init.body : undefined;
      calls.push({ url: reqUrl, method: init?.method ?? "GET", headers: headersRecord, bodyText });

      if (reqUrl.includes("/auth/v1/token")) {
        return new Response(JSON.stringify({ user: { id: "uuid-parent-dev" } }), { status: 200 });
      }
      if (reqUrl.includes("/rest/v1/rpc/")) {
        return new Response(JSON.stringify([{ allowed: true, matched: true }]), { status: 200 });
      }
      if (reqUrl.includes("/storage/v1/object/houseworks-evidence-private/") && (init?.method ?? "GET") === "GET") {
        return new Response(new Uint8Array([0xff, 0xd8, 0xff]), {
          status: 200,
          headers: { "Content-Type": "image/jpeg" },
        });
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    };

    const client = new SupabaseGatewayClient({
      supabaseUrl: "https://example-nonprod.supabase.co/",
      serviceRoleKey: "srk-synthetic-test-key",
      anonKey: "anon-synthetic-test-key",
      evidenceBucket: "houseworks-evidence-private",
      fetchFn: fakeFetch,
    });

    const authRes = await client.signInParentWithPassword("parent@example.test", "secret123");
    expect(authRes).toEqual({ ok: true, status: 200, userId: "uuid-parent-dev" });

    const rpcRes = await client.callRpc<Array<{ allowed: boolean }>>("verify_child_pin_with_throttle", {
      p_device_id: "dev-1",
    });
    expect(rpcRes.ok).toBe(true);
    expect(rpcRes.data?.[0]?.allowed).toBe(true);

    const upRes = await client.uploadPrivateObject(
      "hh-1/occ-1/before-1.jpg",
      "image/jpeg",
      new Uint8Array([1, 2, 3]),
    );
    expect(upRes).toEqual({ ok: true, status: 200 });

    const dlRes = await client.downloadPrivateObject("hh-1/occ-1/before-1.jpg");
    expect(dlRes.ok).toBe(true);
    expect(dlRes.bytes).toEqual(new Uint8Array([0xff, 0xd8, 0xff]));

    const delRes = await client.deletePrivateObjects(["hh-1/occ-1/before-1.jpg"]);
    expect(delRes).toEqual({ ok: true, status: 200 });

    expect(calls[1]?.headers.authorization).toBe("Bearer srk-synthetic-test-key");
    expect(calls[2]?.url).toBe(
      "https://example-nonprod.supabase.co/storage/v1/object/houseworks-evidence-private/hh-1/occ-1/before-1.jpg",
    );
    expect(calls[2]?.headers["x-upsert"]).toBe("false");
    expect(calls[4]?.method).toBe("DELETE");
    expect(calls[4]?.bodyText).toBe('{"prefixes":["hh-1/occ-1/before-1.jpg"]}');
  });

  it("rejects path traversal on private storage paths", async () => {
    const client = new SupabaseGatewayClient({
      supabaseUrl: "https://example-nonprod.supabase.co",
      serviceRoleKey: "srk-synthetic-test-key",
      evidenceBucket: "houseworks-evidence-private",
      fetchFn: async () => new Response("{}", { status: 200 }),
    });

    await expect(client.downloadPrivateObject("../secret.txt")).rejects.toThrow(
      "Invalid private storage object path",
    );
  });
});

describe("S1 Vertical Harness Worker API & Cron retention", () => {
  it("runs login -> upload (MIME & 1..5 gate) -> start -> child switch (session_version revoke) -> finalize -> cron purge -> 410", async () => {
    let nowMs = BASE_NOW_MS;
    const clock = { nowMs: () => nowMs };
    const state = new S1HarnessState(clock);
    const deletedPrefixes: string[] = [];

    const fakeSupabase = new SupabaseGatewayClient({
      supabaseUrl: "https://example-nonprod.supabase.co",
      serviceRoleKey: "srk-synthetic-test-key",
      evidenceBucket: "houseworks-evidence-private",
      fetchFn: async (input, init) => {
        const url = String(input);
        if (url.includes("/auth/v1/token")) {
          return new Response(JSON.stringify({ user: { id: "parent-uuid-01" } }), { status: 200 });
        }
        if ((init?.method ?? "GET") === "DELETE" && typeof init?.body === "string") {
          const parsed = JSON.parse(init.body) as { prefixes?: string[] };
          if (parsed.prefixes) {
            deletedPrefixes.push(...parsed.prefixes);
          }
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      },
    });

    const baseDeps = createS1DepsFromEnv(state, {
      APP_MODE: "s1-nonprod",
      CHILD_PIN_PEPPER: "nonprod-synthetic-pepper-32bytes-seed",
    });
    const deps = { ...baseDeps, supabase: fakeSupabase };
    const worker = createWorkerHandler({ clock, s1State: state, s1Deps: deps });

    // 1. Server time endpoint
    const timeRes = await worker.fetch(new Request(`${ORIGIN}/api/s1/time`));
    expect(timeRes.status).toBe(200);
    expect(await timeRes.json()).toEqual({
      ok: true,
      serverNowMs: BASE_NOW_MS,
      appMode: "s1-nonprod",
      supabaseConfigured: true,
    });

    // 2. Parent login sets HttpOnly/Secure/SameSite=Strict cookie
    const loginRes = await worker.fetch(
      new Request(`${ORIGIN}/api/s1/auth/parent-login`, {
        method: "POST",
        headers: {
          Origin: ORIGIN,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          email: "parent-dev@houseworks.test",
          password: "synthetic-dev-password",
          deviceEnrollmentId: "s1-iphone-12-pro-max",
        }),
      }),
    );
    expect(loginRes.status).toBe(200);
    const setCookie = loginRes.headers.get("Set-Cookie");
    expect(setCookie).toContain("HttpOnly; Secure; SameSite=Strict");
    const parentCookie = extractCookieValue(setCookie);
    const loginJson = (await loginRes.json()) as {
      role: string;
      csrfToken: string;
      sessionVersion: number;
      householdId: string;
    };
    expect(loginJson.role).toBe("parent");
    expect(loginJson.householdId).toBe(SYNTHETIC_HOUSEHOLD.householdId);
    expect(loginJson.sessionVersion).toBe(1);

    // 3. Upload rejects text/html (415) and empty bytes (400), accepts image/jpeg (200)
    const htmlUpload = await worker.fetch(
      new Request(`${ORIGIN}/api/s1/evidence/upload`, {
        method: "POST",
        headers: {
          Origin: ORIGIN,
          Cookie: parentCookie,
          "X-CSRF-Token": loginJson.csrfToken,
          "Content-Type": "text/html",
          "X-Occurrence-Id": "occ-s1-01",
          "X-Attempt-Id": "att-s1-01",
        },
        body: new TextEncoder().encode("<script>alert(1)</script>"),
      }),
    );
    expect(htmlUpload.status).toBe(415);

    const emptyUpload = await worker.fetch(
      new Request(`${ORIGIN}/api/s1/evidence/upload`, {
        method: "POST",
        headers: {
          Origin: ORIGIN,
          Cookie: parentCookie,
          "X-CSRF-Token": loginJson.csrfToken,
          "Content-Type": "image/jpeg",
          "X-Occurrence-Id": "occ-s1-01",
          "X-Attempt-Id": "att-s1-01",
        },
        body: new Uint8Array(0),
      }),
    );
    expect(emptyUpload.status).toBe(400);

    const goodUpload = await worker.fetch(
      new Request(`${ORIGIN}/api/s1/evidence/upload`, {
        method: "POST",
        headers: {
          Origin: ORIGIN,
          Cookie: parentCookie,
          "X-CSRF-Token": loginJson.csrfToken,
          "Content-Type": "image/jpeg",
          "X-Evidence-Stage": "BEFORE",
          "X-Occurrence-Id": "occ-s1-01",
          "X-Attempt-Id": "att-s1-01",
        },
        body: new Uint8Array([0xff, 0xd8, 0xff, 0xd9]),
      }),
    );
    expect(goodUpload.status).toBe(200);
    const uploaded = (await goodUpload.json()) as { ok: boolean; objectId: string };
    expect(uploaded.ok).toBe(true);

    // 4. Start enforces 1..5 Before photos when requireImages=true (0 and 6 rejected)
    const zeroStart = await worker.fetch(
      new Request(`${ORIGIN}/api/s1/tasks/start`, {
        method: "POST",
        headers: {
          Origin: ORIGIN,
          Cookie: parentCookie,
          "X-CSRF-Token": loginJson.csrfToken,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ occurrenceId: "occ-s1-01", requireImages: true, beforeObjectIds: [] }),
      }),
    );
    expect(zeroStart.status).toBe(400);
    expect(((await zeroStart.json()) as { error: string }).error).toBe("EVIDENCE_COUNT_OUT_OF_RANGE");

    const sixStart = await worker.fetch(
      new Request(`${ORIGIN}/api/s1/tasks/start`, {
        method: "POST",
        headers: {
          Origin: ORIGIN,
          Cookie: parentCookie,
          "X-CSRF-Token": loginJson.csrfToken,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          occurrenceId: "occ-s1-01",
          requireImages: true,
          beforeObjectIds: ["a", "b", "c", "d", "e", "f"],
        }),
      }),
    );
    expect(sixStart.status).toBe(400);

    const validStart = await worker.fetch(
      new Request(`${ORIGIN}/api/s1/tasks/start`, {
        method: "POST",
        headers: {
          Origin: ORIGIN,
          Cookie: parentCookie,
          "X-CSRF-Token": loginJson.csrfToken,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          occurrenceId: "occ-s1-01",
          requireImages: true,
          beforeObjectIds: [uploaded.objectId],
          durationSec: 60,
        }),
      }),
    );
    expect(validStart.status).toBe(200);
    const startJson = (await validStart.json()) as {
      serverStartedAtMs: number;
      deadlineAtMs: number;
      beforeCount: number;
    };
    expect(startJson.serverStartedAtMs).toBe(BASE_NOW_MS);
    expect(startJson.deadlineAtMs).toBe(BASE_NOW_MS + 60_000);
    expect(startJson.beforeCount).toBe(1);

    // 5. Edge PIN benchmark works under parent session
    const benchRes = await worker.fetch(
      new Request(`${ORIGIN}/api/s1/benchmark/pin`, {
        method: "POST",
        headers: {
          Origin: ORIGIN,
          Cookie: parentCookie,
          "X-CSRF-Token": loginJson.csrfToken,
        },
      }),
    );
    expect(benchRes.status).toBe(200);
    const benchJson = (await benchRes.json()) as { stats: Array<{ algorithm: string }> };
    expect(benchJson.stats).toHaveLength(4);
    expect(benchJson.stats[0]?.algorithm).toBe("HMAC-SHA256(pepper)");

    // 6. Parent -> Child switch revokes stale parentCookie immediately (401 on finalize & evidence read)
    const switchRes = await worker.fetch(
      new Request(`${ORIGIN}/api/s1/auth/switch-child`, {
        method: "POST",
        headers: {
          Origin: ORIGIN,
          Cookie: parentCookie,
          "X-CSRF-Token": loginJson.csrfToken,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          childProfileId: SYNTHETIC_CHILD_PROFILES[0].childProfileId,
          pin: "2468",
        }),
      }),
    );
    expect(switchRes.status).toBe(200);
    const childCookie = extractCookieValue(switchRes.headers.get("Set-Cookie"));
    const childJson = (await switchRes.json()) as { role: string; sessionVersion: number; csrfToken: string };
    expect(childJson.role).toBe("child");
    expect(childJson.sessionVersion).toBe(2);

    const staleEvidenceRead = await worker.fetch(
      new Request(`${ORIGIN}/api/evidence/${uploaded.objectId}`, {
        headers: { Cookie: parentCookie },
      }),
    );
    expect(staleEvidenceRead.status).toBe(401);

    // Child can read own evidence (200) but cannot finalize (403)
    const childEvidenceRead = await worker.fetch(
      new Request(`${ORIGIN}/api/evidence/${uploaded.objectId}`, {
        headers: { Cookie: childCookie },
      }),
    );
    expect(childEvidenceRead.status).toBe(200);

    const childFinalizeAttempt = await worker.fetch(
      new Request(`${ORIGIN}/api/s1/tasks/finalize`, {
        method: "POST",
        headers: {
          Origin: ORIGIN,
          Cookie: childCookie,
          "X-CSRF-Token": childJson.csrfToken,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ occurrenceId: "occ-s1-01" }),
      }),
    );
    expect(childFinalizeAttempt.status).toBe(403);

    // 7. Re-login parent, finalize with non-prod 60s retentionOverrideSec, advance clock, run sweep -> deleted & 410
    const reloginRes = await worker.fetch(
      new Request(`${ORIGIN}/api/s1/auth/parent-login`, {
        method: "POST",
        headers: { Origin: ORIGIN, "Content-Type": "application/json" },
        body: JSON.stringify({
          email: "parent-dev@houseworks.test",
          password: "synthetic-dev-password",
          deviceEnrollmentId: "s1-iphone-12-pro-max",
        }),
      }),
    );
    const freshParentCookie = extractCookieValue(reloginRes.headers.get("Set-Cookie"));
    const freshParentJson = (await reloginRes.json()) as { csrfToken: string };

    const finRes = await worker.fetch(
      new Request(`${ORIGIN}/api/s1/tasks/finalize`, {
        method: "POST",
        headers: {
          Origin: ORIGIN,
          Cookie: freshParentCookie,
          "X-CSRF-Token": freshParentJson.csrfToken,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          occurrenceId: "occ-s1-01",
          outcome: "APPROVED_FULL",
          participation: "NEUTRAL",
          retentionOverrideSec: 60,
        }),
      }),
    );
    expect(finRes.status).toBe(200);

    // Past 60s override: gateway immediately returns 410, and scheduled sweep purges Supabase storage object
    nowMs = BASE_NOW_MS + 61_000;
    const dueRead = await worker.fetch(
      new Request(`${ORIGIN}/api/evidence/${uploaded.objectId}`, {
        headers: { Cookie: freshParentCookie },
      }),
    );
    expect(dueRead.status).toBe(410);

    const sweep = await runRetentionSweep({ state, deps });
    expect(sweep.purgedOccurrences).toEqual(["occ-s1-01"]);
    expect(sweep.deletedObjectCount).toBe(1);
    expect(deletedPrefixes).toHaveLength(1);
    expect(deletedPrefixes[0]).toContain("occ-s1-01/before-");
  });

  it("delegates non-/api routes to ASSETS binding when present", async () => {
    const worker = createWorkerHandler();
    const res = await worker.fetch(new Request(`${ORIGIN}/`), {
      ASSETS: {
        fetch: async () => new Response("<html>pwa</html>", { status: 200 }),
      },
    });
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("<html>pwa</html>");
  });
});
