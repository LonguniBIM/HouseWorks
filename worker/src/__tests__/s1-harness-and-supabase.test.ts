import { SYNTHETIC_CHILD_PROFILES, SYNTHETIC_HOUSEHOLD } from "@houseworks/domain";
import { describe, expect, it } from "vitest";
import { createWorkerHandler } from "../index.js";
import {
  createS1DepsFromEnv,
  createS1RouteHandler,
  InMemoryS1Store,
  runRetentionSweep,
} from "../s1/harnessRoutes.js";
import { SupabaseGatewayClient } from "../supabase/client.js";

const ORIGIN = "https://houseworks-dev.example.workers.dev";
const BASE_NOW_MS = 1_797_164_000_000;
const TEST_PEPPER = "nonprod-synthetic-pepper-32bytes-seed";

function extractCookieValue(setCookieHeader: string | null): string {
  if (!setCookieHeader) {
    throw new Error("Missing Set-Cookie header");
  }
  const semiIdx = setCookieHeader.indexOf(";");
  return semiIdx === -1 ? setCookieHeader : setCookieHeader.slice(0, semiIdx);
}

/**
 * Stateful in-test fake Supabase PostgREST + GoTrue + Private Storage backend to verify
 * true cross-isolate persistence across separate Worker fetch() and scheduled() instances.
 */
function createFakeSupabaseFetch(options?: {
  authorizedUserIds?: Set<string>;
  failDeletes?: () => boolean;
  onAfterUpload?: () => Promise<void>;
}) {
  const tables = {
    household_parents: new Map<string, Record<string, unknown>>(),
    s1_devices: new Map<string, Record<string, unknown>>(),
    s1_sessions: new Map<string, Record<string, unknown>>(),
    s1_pin_throttles: new Map<string, Record<string, unknown>>(),
    s1_occurrences: new Map<string, Record<string, unknown>>(),
    s1_evidence_objects: new Map<string, Record<string, unknown>>(),
    idempotency_keys: new Map<string, Record<string, unknown>>(),
  };
  const storageBytes = new Map<string, { bytes: Uint8Array; contentType: string }>();
  const deletedPrefixes: string[] = [];

  for (const uid of options?.authorizedUserIds ?? new Set(["parent-uuid-01"])) {
    tables.household_parents.set(uid, {
      household_id: SYNTHETIC_HOUSEHOLD.householdId,
      parent_user_id: uid,
      parent_email: "parent-dev@houseworks.test",
    });
  }

  function rowKey(table: string, row: Record<string, unknown>): string {
    switch (table) {
      case "s1_devices":
        return String(row.device_enrollment_id);
      case "s1_sessions":
        return String(row.token_hash_hex);
      case "s1_pin_throttles":
        return String(row.scope_key);
      case "s1_occurrences":
        return String(row.occurrence_id);
      case "s1_evidence_objects":
        return String(row.object_id);
      case "idempotency_keys":
        return `${row.actor_scope}:${row.command_kind}:${row.idempotency_key}`;
      default:
        return JSON.stringify(row);
    }
  }

  function matchesFilters(row: Record<string, unknown>, searchParams: URLSearchParams): boolean {
    for (const [col, expr] of searchParams.entries()) {
      if (col === "select" || col === "on_conflict") continue;
      if (expr.startsWith("eq.")) {
        const expected = expr.slice(3);
        const actual = row[col];
        if (expected === "true" || expected === "false") {
          if (String(actual) !== expected) return false;
        } else if (String(actual ?? "") !== expected) {
          return false;
        }
      } else if (expr.startsWith("is.")) {
        if (expr === "is.null" && row[col] !== null && row[col] !== undefined) return false;
      } else if (expr.startsWith("lte.")) {
        const bound = Number(expr.slice(4));
        if (Number(row[col]) > bound) return false;
      }
    }
    return true;
  }

  const fakeFetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = new URL(String(input));
    const method = (init?.method ?? "GET").toUpperCase();

    if (url.pathname === "/auth/v1/token") {
      const parsed = JSON.parse(String(init?.body ?? "{}")) as { email?: string; password?: string };
      const uid = parsed.email === "outsider@example.test" ? "outsider-uuid-99" : "parent-uuid-01";
      return new Response(JSON.stringify({ user: { id: uid } }), { status: 200 });
    }

    if (url.pathname.startsWith("/rest/v1/")) {
      const table = decodeURIComponent(url.pathname.slice("/rest/v1/".length));
      const store = Object.prototype.hasOwnProperty.call(tables, table)
        ? tables[table as keyof typeof tables]
        : undefined;
      if (!store) return new Response("[]", { status: 404 });

      if (method === "GET") {
        const rows = [...store.values()].filter((r) => matchesFilters(r, url.searchParams));
        return new Response(JSON.stringify(rows), { status: 200 });
      }
      if (method === "POST") {
        const row = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
        store.set(rowKey(table, row), row);
        return new Response("", { status: 201 });
      }
      if (method === "PATCH") {
        const patch = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
        for (const [k, r] of store.entries()) {
          if (matchesFilters(r, url.searchParams)) {
            store.set(k, { ...r, ...patch });
          }
        }
        return new Response(null, { status: 204 });
      }
    }

    const storagePrefix = "/storage/v1/object/houseworks-evidence-private";
    if (url.pathname === storagePrefix && method === "DELETE") {
      if (options?.failDeletes?.()) {
        return new Response(JSON.stringify({ error: "transient storage error" }), { status: 500 });
      }
      const parsed = JSON.parse(String(init?.body ?? "{}")) as { prefixes?: string[] };
      for (const p of parsed.prefixes ?? []) {
        deletedPrefixes.push(p);
        storageBytes.delete(p);
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }

    if (url.pathname.startsWith(`${storagePrefix}/`)) {
      const objectPath = decodeURIComponent(url.pathname.slice(`${storagePrefix}/`.length));
      if (method === "POST") {
        const bytes = new Uint8Array(init?.body as ArrayBuffer);
        storageBytes.set(objectPath, { bytes, contentType: "image/jpeg" });
        if (options?.onAfterUpload) {
          await options.onAfterUpload();
        }
        return new Response(JSON.stringify({ Key: objectPath }), { status: 200 });
      }
      if (method === "GET") {
        const entry = storageBytes.get(objectPath);
        if (!entry) return new Response("Not Found", { status: 404 });
        const copy = new ArrayBuffer(entry.bytes.byteLength);
        new Uint8Array(copy).set(entry.bytes);
        return new Response(copy, { status: 200, headers: { "Content-Type": entry.contentType } });
      }
    }

    return new Response("Not Found", { status: 404 });
  };

  return { fakeFetch, tables, storageBytes, deletedPrefixes };
}

describe("SupabaseGatewayClient private adapter", () => {
  it("requires anonKey for password signIn, enforces Bearer service_role for storage/RPC, and blocks path traversal", async () => {
    const noAnonClient = new SupabaseGatewayClient({
      supabaseUrl: "https://example-nonprod.supabase.co",
      serviceRoleKey: "srk-synthetic-test-key",
      evidenceBucket: "houseworks-evidence-private",
      fetchFn: async () => new Response("{}", { status: 200 }),
    });
    expect(await noAnonClient.signInParentWithPassword("a@b.test", "secret")).toEqual({
      ok: false,
      status: 500,
      error: "SUPABASE_ANON_KEY_REQUIRED",
    });

    const recordedHeaders: Record<string, string>[] = [];
    const client = new SupabaseGatewayClient({
      supabaseUrl: "https://example-nonprod.supabase.co/",
      serviceRoleKey: "srk-synthetic-test-key",
      anonKey: "anon-synthetic-test-key",
      evidenceBucket: "houseworks-evidence-private",
      fetchFn: async (_url, init) => {
        const h: Record<string, string> = {};
        if (init?.headers && !(init.headers instanceof Headers) && !Array.isArray(init.headers)) {
          for (const [k, v] of Object.entries(init.headers)) {
            h[k.toLowerCase()] = String(v);
          }
        }
        recordedHeaders.push(h);
        return new Response(JSON.stringify({ user: { id: "u-1" } }), { status: 200 });
      },
    });

    expect((await client.signInParentWithPassword("p@test.dev", "pw123456")).ok).toBe(true);
    expect(recordedHeaders[0]?.apikey).toBe("anon-synthetic-test-key");
    expect(recordedHeaders[0]?.authorization).toBeUndefined();

    await client.uploadPrivateObject("hh/occ/before.jpg", "image/jpeg", new Uint8Array([1, 2, 3]));
    expect(recordedHeaders[1]?.authorization).toBe("Bearer srk-synthetic-test-key");
    expect(recordedHeaders[1]?.["x-upsert"]).toBe("false");

    await expect(client.downloadPrivateObject("../escape.jpg")).rejects.toThrow(
      "Invalid private storage object path",
    );
  });
});

describe("S1 mode gating, auth membership, device revocation, and CSRF/Origin guards", () => {
  it("blocks /api/s1/* in production/local-baseline modes and rejects non-members & revoked devices", async () => {
    const store = new InMemoryS1Store();
    const clock = { nowMs: () => BASE_NOW_MS };
    const worker = createWorkerHandler({ clock, s1Store: store });

    const prodRes = await worker.fetch(
      new Request(`${ORIGIN}/api/s1/time`),
      { APP_MODE: "production" },
    );
    expect(prodRes.status).toBe(404);

    const baselineRes = await worker.fetch(new Request(`${ORIGIN}/api/s1/time`));
    expect(baselineRes.status).toBe(404);

    const directProdHandler = createS1RouteHandler(
      createS1DepsFromEnv({ env: { APP_MODE: "production" }, clock, inMemoryStore: store }),
    );
    const directRes = await directProdHandler(new Request(`${ORIGIN}/api/s1/time`));
    expect(directRes?.status).toBe(403);

    // Non-member authenticated user receives 403 PARENT_NOT_AUTHORIZED
    const deps = createS1DepsFromEnv({
      env: { APP_MODE: "s1-nonprod", CHILD_PIN_PEPPER: TEST_PEPPER },
      clock,
      inMemoryStore: store,
    });
    deps.parentVerifier = async (email) => ({
      ok: true,
      userId: email === "outsider@example.test" ? "outsider-uuid-99" : "parent-dev-01",
    });
    const gatedWorker = createWorkerHandler({ clock, s1Store: store, s1Deps: deps });

    const outsiderLogin = await gatedWorker.fetch(
      new Request(`${ORIGIN}/api/s1/auth/parent-login`, {
        method: "POST",
        headers: { Origin: ORIGIN, "Content-Type": "application/json" },
        body: JSON.stringify({
          email: "outsider@example.test",
          password: "valid-password",
          deviceEnrollmentId: "dev-01",
        }),
      }),
      { APP_MODE: "s1-nonprod" },
    );
    expect(outsiderLogin.status).toBe(403);
    expect(((await outsiderLogin.json()) as { error: string }).error).toBe("PARENT_NOT_AUTHORIZED");

    // Revoked device stays blocked on subsequent parent-login (P1-F09)
    await store.saveDevice({
      deviceEnrollmentId: "dev-revoked",
      householdId: SYNTHETIC_HOUSEHOLD.householdId,
      sessionVersion: 2,
      revokedAtMs: BASE_NOW_MS - 1_000,
    });
    const revokedLogin = await gatedWorker.fetch(
      new Request(`${ORIGIN}/api/s1/auth/parent-login`, {
        method: "POST",
        headers: { Origin: ORIGIN, "Content-Type": "application/json" },
        body: JSON.stringify({
          email: "parent-dev@houseworks.test",
          password: "valid-password",
          deviceEnrollmentId: "dev-revoked",
        }),
      }),
      { APP_MODE: "s1-nonprod" },
    );
    expect(revokedLogin.status).toBe(403);
    expect(((await revokedLogin.json()) as { error: string }).error).toBe("DEVICE_REVOKED");
  });
});

describe("S1 Before/After 1..5 bounds, FINAL immutability, award math & compensating rollback", () => {
  async function createAuthenticatedSession() {
    let nowMs = BASE_NOW_MS;
    const clock = { nowMs: () => nowMs };
    const store = new InMemoryS1Store();
    const deps = createS1DepsFromEnv({
      env: { APP_MODE: "s1-nonprod", CHILD_PIN_PEPPER: TEST_PEPPER },
      clock,
      inMemoryStore: store,
    });
    deps.parentVerifier = async () => ({ ok: true, userId: "parent-dev-01" });
    const worker = createWorkerHandler({ clock, s1Store: store, s1Deps: deps });

    const loginRes = await worker.fetch(
      new Request(`${ORIGIN}/api/s1/auth/parent-login`, {
        method: "POST",
        headers: { Origin: ORIGIN, "Content-Type": "application/json" },
        body: JSON.stringify({
          email: "parent-dev@houseworks.test",
          password: "valid-password",
          deviceEnrollmentId: "s1-ipad-9",
        }),
      }),
      { APP_MODE: "s1-nonprod" },
    );
    const cookie = extractCookieValue(loginRes.headers.get("Set-Cookie"));
    const body = (await loginRes.json()) as { csrfToken: string };
    return { worker, store, deps, cookie, csrfToken: body.csrfToken, setNow: (ms: number) => { nowMs = ms; } };
  }

  it("enforces exact 1..5 Before boundary, ignores client requireImages:false, computes exact award math, and protects FINAL", async () => {
    const { worker, cookie, csrfToken, setNow } = await createAuthenticatedSession();

    // Upload 6 committed BEFORE photos on occ-five
    const beforeIds: string[] = [];
    for (let i = 0; i < 6; i += 1) {
      const up = await worker.fetch(
        new Request(`${ORIGIN}/api/s1/evidence/upload`, {
          method: "POST",
          headers: {
            Origin: ORIGIN,
            Cookie: cookie,
            "X-CSRF-Token": csrfToken,
            "Content-Type": "image/jpeg",
            "X-Evidence-Stage": "BEFORE",
            "X-Occurrence-Id": "occ-five",
          },
          body: new Uint8Array([0xff, 0xd8, 0xff, i]),
        }),
        { APP_MODE: "s1-nonprod" },
      );
      expect(up.status).toBe(200);
      beforeIds.push(((await up.json()) as { objectId: string }).objectId);
    }

    // 6 committed photos MUST fail specifically with EVIDENCE_COUNT_OUT_OF_RANGE
    const sixRes = await worker.fetch(
      new Request(`${ORIGIN}/api/s1/tasks/start`, {
        method: "POST",
        headers: {
          Origin: ORIGIN,
          Cookie: cookie,
          "X-CSRF-Token": csrfToken,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ occurrenceId: "occ-five", beforeObjectIds: beforeIds }),
      }),
      { APP_MODE: "s1-nonprod" },
    );
    expect(sixRes.status).toBe(400);
    expect(((await sixRes.json()) as { error: string }).error).toBe("EVIDENCE_COUNT_OUT_OF_RANGE");

    // Client passing requireImages: false on photo occurrence still fails with EVIDENCE_COUNT_OUT_OF_RANGE
    const bypassAttempt = await worker.fetch(
      new Request(`${ORIGIN}/api/s1/tasks/start`, {
        method: "POST",
        headers: {
          Origin: ORIGIN,
          Cookie: cookie,
          "X-CSRF-Token": csrfToken,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ occurrenceId: "occ-five", requireImages: false, beforeObjectIds: [] }),
      }),
      { APP_MODE: "s1-nonprod" },
    );
    expect(bypassAttempt.status).toBe(400);
    expect(((await bypassAttempt.json()) as { error: string }).error).toBe("EVIDENCE_COUNT_OUT_OF_RANGE");

    // 5 committed photos passes start
    const fiveStart = await worker.fetch(
      new Request(`${ORIGIN}/api/s1/tasks/start`, {
        method: "POST",
        headers: {
          Origin: ORIGIN,
          Cookie: cookie,
          "X-CSRF-Token": csrfToken,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          occurrenceId: "occ-five",
          beforeObjectIds: beforeIds.slice(0, 5),
          durationSec: 60,
        }),
      }),
      { APP_MODE: "s1-nonprod" },
    );
    expect(fiveStart.status).toBe(200);
    expect(((await fiveStart.json()) as { beforeCount: number }).beforeCount).toBe(5);

    // Repeat start blocked with 409 TASK_ALREADY_STARTED
    const repeatStart = await worker.fetch(
      new Request(`${ORIGIN}/api/s1/tasks/start`, {
        method: "POST",
        headers: {
          Origin: ORIGIN,
          Cookie: cookie,
          "X-CSRF-Token": csrfToken,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ occurrenceId: "occ-five", beforeObjectIds: beforeIds.slice(0, 1) }),
      }),
      { APP_MODE: "s1-nonprod" },
    );
    expect(repeatStart.status).toBe(409);
    expect(((await repeatStart.json()) as { error: string }).error).toBe("TASK_ALREADY_STARTED");

    // Upload AFTER photo, submit to PARENT_PENDING, finalize ACCEPTED_INCOMPLETE + NEGATIVE -> exact "5"
    const afterUp = await worker.fetch(
      new Request(`${ORIGIN}/api/s1/evidence/upload`, {
        method: "POST",
        headers: {
          Origin: ORIGIN,
          Cookie: cookie,
          "X-CSRF-Token": csrfToken,
          "Content-Type": "image/jpeg",
          "X-Evidence-Stage": "AFTER",
          "X-Occurrence-Id": "occ-five",
        },
        body: new Uint8Array([0xff, 0xd8, 0xff, 0xd9]),
      }),
      { APP_MODE: "s1-nonprod" },
    );
    const afterId = ((await afterUp.json()) as { objectId: string }).objectId;

    const submitRes = await worker.fetch(
      new Request(`${ORIGIN}/api/s1/tasks/submit`, {
        method: "POST",
        headers: {
          Origin: ORIGIN,
          Cookie: cookie,
          "X-CSRF-Token": csrfToken,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ occurrenceId: "occ-five", afterObjectIds: [afterId] }),
      }),
      { APP_MODE: "s1-nonprod" },
    );
    expect(submitRes.status).toBe(200);

    // Reject retentionOverrideSec > 259200 and invalid outcome
    const badOverride = await worker.fetch(
      new Request(`${ORIGIN}/api/s1/tasks/finalize`, {
        method: "POST",
        headers: {
          Origin: ORIGIN,
          Cookie: cookie,
          "X-CSRF-Token": csrfToken,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ occurrenceId: "occ-five", retentionOverrideSec: 999_999 }),
      }),
      { APP_MODE: "s1-nonprod" },
    );
    expect(badOverride.status).toBe(400);

    const finRes = await worker.fetch(
      new Request(`${ORIGIN}/api/s1/tasks/finalize`, {
        method: "POST",
        headers: {
          Origin: ORIGIN,
          Cookie: cookie,
          "X-CSRF-Token": csrfToken,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          occurrenceId: "occ-five",
          idempotencyKey: "fin-key-1",
          outcome: "ACCEPTED_INCOMPLETE",
          participation: "NEGATIVE",
          retentionOverrideSec: 60,
        }),
      }),
      { APP_MODE: "s1-nonprod" },
    );
    expect(finRes.status).toBe(200);
    const finJson = (await finRes.json()) as { awardFormatted: string; photoDueAtMs: number };
    expect(finJson.awardFormatted).toBe("5");

    // Re-start after FINAL blocked (P1-F01 / SEC-P2-B01)
    setNow(BASE_NOW_MS + 10_000);
    const postFinalStart = await worker.fetch(
      new Request(`${ORIGIN}/api/s1/tasks/start`, {
        method: "POST",
        headers: {
          Origin: ORIGIN,
          Cookie: cookie,
          "X-CSRF-Token": csrfToken,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ occurrenceId: "occ-five", beforeObjectIds: beforeIds.slice(0, 1) }),
      }),
      { APP_MODE: "s1-nonprod" },
    );
    expect(postFinalStart.status).toBe(409);
    expect(((await postFinalStart.json()) as { error: string }).error).toBe("OCCURRENCE_ALREADY_FINAL");

    // Second finalize keeps original photoDueAtMs immutably (never extends window)
    const secondFin = await worker.fetch(
      new Request(`${ORIGIN}/api/s1/tasks/finalize`, {
        method: "POST",
        headers: {
          Origin: ORIGIN,
          Cookie: cookie,
          "X-CSRF-Token": csrfToken,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          occurrenceId: "occ-five",
          idempotencyKey: "fin-key-2",
          outcome: "APPROVED_FULL",
          retentionOverrideSec: 120,
        }),
      }),
      { APP_MODE: "s1-nonprod" },
    );
    expect(secondFin.status).toBe(200);
    const secondJson = (await secondFin.json()) as { code: string; photoDueAtMs: number };
    expect(secondJson.code).toBe("ALREADY_FINALIZED");
    expect(secondJson.photoDueAtMs).toBe(finJson.photoDueAtMs);
  });

  it("rejects stale parent cookie with 401 on /finalize after switch-child and enforces sibling isolation", async () => {
    const { worker, store, cookie, csrfToken } = await createAuthenticatedSession();

    const switchRes = await worker.fetch(
      new Request(`${ORIGIN}/api/s1/auth/switch-child`, {
        method: "POST",
        headers: {
          Origin: ORIGIN,
          Cookie: cookie,
          "X-CSRF-Token": csrfToken,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          childProfileId: SYNTHETIC_CHILD_PROFILES[0].childProfileId,
          pin: "2468",
        }),
      }),
      { APP_MODE: "s1-nonprod" },
    );
    expect(switchRes.status).toBe(200);
    const childCookie = extractCookieValue(switchRes.headers.get("Set-Cookie"));
    const childCsrf = ((await switchRes.json()) as { csrfToken: string }).csrfToken;

    // Retained stale parent cookie rejected with 401 UNAUTHENTICATED on /finalize
    const staleFinalize = await worker.fetch(
      new Request(`${ORIGIN}/api/s1/tasks/finalize`, {
        method: "POST",
        headers: {
          Origin: ORIGIN,
          Cookie: cookie,
          "X-CSRF-Token": csrfToken,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ occurrenceId: "occ-any" }),
      }),
      { APP_MODE: "s1-nonprod" },
    );
    expect(staleFinalize.status).toBe(401);

    // Child 1 cannot start or upload onto Child 2's occurrence
    await store.saveOccurrence({
      occurrenceId: "occ-child2",
      householdId: SYNTHETIC_HOUSEHOLD.householdId,
      childProfileId: SYNTHETIC_CHILD_PROFILES[1].childProfileId,
      requireImages: true,
      handlingState: "WAITING_EXECUTION",
      occurrenceVersion: 1,
      serverStartedAtMs: null,
      durationSec: null,
      deadlineAtMs: null,
      finalReview: null,
      photoDueAtMs: null,
      retentionCompleted: false,
    });
    const crossChildUpload = await worker.fetch(
      new Request(`${ORIGIN}/api/s1/evidence/upload`, {
        method: "POST",
        headers: {
          Origin: ORIGIN,
          Cookie: childCookie,
          "X-CSRF-Token": childCsrf,
          "Content-Type": "image/jpeg",
          "X-Occurrence-Id": "occ-child2",
        },
        body: new Uint8Array([1, 2, 3]),
      }),
      { APP_MODE: "s1-nonprod" },
    );
    expect(crossChildUpload.status).toBe(403);
  });

  it("compensates Storage bytes when occurrence becomes FINAL mid-upload (P1-F06)", async () => {
    const store = new InMemoryS1Store();
    let flipFinalNow = false;
    const { fakeFetch, deletedPrefixes } = createFakeSupabaseFetch({
      onAfterUpload: async () => {
        if (flipFinalNow) {
          await store.saveOccurrence({
            occurrenceId: "occ-race",
            householdId: SYNTHETIC_HOUSEHOLD.householdId,
            childProfileId: SYNTHETIC_CHILD_PROFILES[0].childProfileId,
            requireImages: true,
            handlingState: "FINAL",
            occurrenceVersion: 2,
            serverStartedAtMs: BASE_NOW_MS,
            durationSec: 60,
            deadlineAtMs: BASE_NOW_MS + 60_000,
            finalReview: null,
            photoDueAtMs: BASE_NOW_MS + 60_000,
            retentionCompleted: false,
          });
        }
      },
    });
    const fakeSupabase = new SupabaseGatewayClient({
      supabaseUrl: "https://example-nonprod.supabase.co",
      serviceRoleKey: "srk-test",
      anonKey: "anon-test",
      evidenceBucket: "houseworks-evidence-private",
      fetchFn: fakeFetch,
    });

    const clock = { nowMs: () => BASE_NOW_MS };
    const baseDeps = createS1DepsFromEnv({
      env: { APP_MODE: "s1-nonprod", CHILD_PIN_PEPPER: TEST_PEPPER },
      clock,
      inMemoryStore: store,
    });
    const deps = { ...baseDeps, supabase: fakeSupabase, parentVerifier: async () => ({ ok: true, userId: "parent-uuid-01" }) };
    const worker = createWorkerHandler({ clock, s1Store: store, s1Deps: deps });

    const login = await worker.fetch(
      new Request(`${ORIGIN}/api/s1/auth/parent-login`, {
        method: "POST",
        headers: { Origin: ORIGIN, "Content-Type": "application/json" },
        body: JSON.stringify({ email: "parent-dev@houseworks.test", password: "valid-password" }),
      }),
      { APP_MODE: "s1-nonprod" },
    );
    const cookie = extractCookieValue(login.headers.get("Set-Cookie"));
    const csrf = ((await login.json()) as { csrfToken: string }).csrfToken;

    flipFinalNow = true;
    const racingUpload = await worker.fetch(
      new Request(`${ORIGIN}/api/s1/evidence/upload`, {
        method: "POST",
        headers: {
          Origin: ORIGIN,
          Cookie: cookie,
          "X-CSRF-Token": csrf,
          "Content-Type": "image/jpeg",
          "X-Occurrence-Id": "occ-race",
        },
        body: new Uint8Array([0xff, 0xd8, 0xff]),
      }),
      { APP_MODE: "s1-nonprod" },
    );
    expect(racingUpload.status).toBe(409);
    expect(((await racingUpload.json()) as { error: string }).error).toBe("OCCURRENCE_ALREADY_FINAL");
    expect(deletedPrefixes).toHaveLength(1);
    expect(deletedPrefixes[0]).toContain("occ-race/before-");
  });
});

describe("Cross-isolate PostgresS1Store + Cron retry & orphan deletion (P1-F07, SEC-P2-B07)", () => {
  it("persists fetch() session/evidence/retention across independent Worker isolates and retries failed Storage deletes", async () => {
    let nowMs = BASE_NOW_MS;
    let shouldFailDelete = true;
    const { fakeFetch, tables, storageBytes, deletedPrefixes } = createFakeSupabaseFetch({
      failDeletes: () => shouldFailDelete,
    });

    const supabase = new SupabaseGatewayClient({
      supabaseUrl: "https://example-nonprod.supabase.co",
      serviceRoleKey: "srk-test",
      anonKey: "anon-test",
      evidenceBucket: "houseworks-evidence-private",
      fetchFn: fakeFetch,
    });

    // Separate Worker deps with ZERO shared JS memory (all state goes through PostgresS1Store)
    const clock = { nowMs: () => nowMs };
    const fetchWorker = createWorkerHandler({
      clock,
      s1Deps: {
        ...createS1DepsFromEnv({ env: { APP_MODE: "s1-nonprod", CHILD_PIN_PEPPER: TEST_PEPPER }, clock }),
        store: new (await import("../s1/harnessRoutes.js")).PostgresS1Store(supabase),
        supabase,
      },
    });
    const cronDeps = {
      ...createS1DepsFromEnv({ env: { APP_MODE: "s1-nonprod", CHILD_PIN_PEPPER: TEST_PEPPER }, clock }),
      store: new (await import("../s1/harnessRoutes.js")).PostgresS1Store(supabase),
      supabase,
    };

    const loginRes = await fetchWorker.fetch(
      new Request(`${ORIGIN}/api/s1/auth/parent-login`, {
        method: "POST",
        headers: { Origin: ORIGIN, "Content-Type": "application/json" },
        body: JSON.stringify({ email: "parent-dev@houseworks.test", password: "valid-password" }),
      }),
      { APP_MODE: "s1-nonprod" },
    );
    expect(loginRes.status).toBe(200);
    const cookie = extractCookieValue(loginRes.headers.get("Set-Cookie"));
    const csrf = ((await loginRes.json()) as { csrfToken: string }).csrfToken;

    const upBefore = await fetchWorker.fetch(
      new Request(`${ORIGIN}/api/s1/evidence/upload`, {
        method: "POST",
        headers: {
          Origin: ORIGIN,
          Cookie: cookie,
          "X-CSRF-Token": csrf,
          "Content-Type": "image/jpeg",
          "X-Evidence-Stage": "BEFORE",
          "X-Occurrence-Id": "occ-cross-isolate",
        },
        body: new Uint8Array([0xaa, 0xbb, 0xcc]),
      }),
      { APP_MODE: "s1-nonprod" },
    );
    const beforeId = ((await upBefore.json()) as { objectId: string }).objectId;

    await fetchWorker.fetch(
      new Request(`${ORIGIN}/api/s1/tasks/start`, {
        method: "POST",
        headers: { Origin: ORIGIN, Cookie: cookie, "X-CSRF-Token": csrf, "Content-Type": "application/json" },
        body: JSON.stringify({ occurrenceId: "occ-cross-isolate", beforeObjectIds: [beforeId], durationSec: 60 }),
      }),
      { APP_MODE: "s1-nonprod" },
    );

    const upAfter = await fetchWorker.fetch(
      new Request(`${ORIGIN}/api/s1/evidence/upload`, {
        method: "POST",
        headers: {
          Origin: ORIGIN,
          Cookie: cookie,
          "X-CSRF-Token": csrf,
          "Content-Type": "image/jpeg",
          "X-Evidence-Stage": "AFTER",
          "X-Occurrence-Id": "occ-cross-isolate",
        },
        body: new Uint8Array([0xdd, 0xee]),
      }),
      { APP_MODE: "s1-nonprod" },
    );
    const afterId = ((await upAfter.json()) as { objectId: string }).objectId;

    await fetchWorker.fetch(
      new Request(`${ORIGIN}/api/s1/tasks/submit`, {
        method: "POST",
        headers: { Origin: ORIGIN, Cookie: cookie, "X-CSRF-Token": csrf, "Content-Type": "application/json" },
        body: JSON.stringify({ occurrenceId: "occ-cross-isolate", afterObjectIds: [afterId] }),
      }),
      { APP_MODE: "s1-nonprod" },
    );

    await fetchWorker.fetch(
      new Request(`${ORIGIN}/api/s1/tasks/finalize`, {
        method: "POST",
        headers: { Origin: ORIGIN, Cookie: cookie, "X-CSRF-Token": csrf, "Content-Type": "application/json" },
        body: JSON.stringify({ occurrenceId: "occ-cross-isolate", retentionOverrideSec: 60 }),
      }),
      { APP_MODE: "s1-nonprod" },
    );

    // Seed an expired OPEN orphan object directly in storage + Postgres table
    const orphanPath = `${SYNTHETIC_HOUSEHOLD.householdId}/occ-orphan/before-orphan.jpg`;
    storageBytes.set(orphanPath, { bytes: new Uint8Array([1, 2]), contentType: "image/jpeg" });
    tables.s1_evidence_objects.set("obj-orphan-1", {
      object_id: "obj-orphan-1",
      intent_id: "int-orphan-1",
      occurrence_id: "occ-orphan",
      household_id: SYNTHETIC_HOUSEHOLD.householdId,
      child_profile_id: SYNTHETIC_CHILD_PROFILES[0].childProfileId,
      attempt_id: "att-orphan",
      stage: "BEFORE",
      storage_path: orphanPath,
      mime_type: "image/jpeg",
      byte_size: 2,
      status: "OPEN",
      expires_at_ms: BASE_NOW_MS + 10_000,
      photo_due_at_ms: null,
      purged_at_ms: null,
    });

    // Advance past 60s override: read immediately returns 410, first cron fails Storage delete (retryable)
    nowMs = BASE_NOW_MS + 61_000;
    const expiredRead = await fetchWorker.fetch(
      new Request(`${ORIGIN}/api/evidence/${beforeId}`, { headers: { Cookie: cookie } }),
      { APP_MODE: "s1-nonprod" },
    );
    expect(expiredRead.status).toBe(410);

    const firstSweep = await runRetentionSweep(cronDeps);
    expect(firstSweep.deletedObjectCount).toBe(0);
    expect(firstSweep.storageErrors.length).toBe(2);
    expect(tables.s1_occurrences.get("occ-cross-isolate")?.retention_completed).toBe(false);

    // Recovery: second sweep deletes orphan + finalized objects cleanly with real nowMs (never future)
    shouldFailDelete = false;
    const secondSweep = await runRetentionSweep(cronDeps);
    expect(secondSweep.storageErrors).toEqual([]);
    expect(secondSweep.expiredOrphanIntentIds).toEqual(["int-orphan-1"]);
    expect(secondSweep.purgedOccurrences).toEqual(["occ-cross-isolate"]);
    expect(secondSweep.deletedObjectCount).toBe(3);
    expect(deletedPrefixes).toContain(orphanPath);
    expect(tables.s1_evidence_objects.get("obj-orphan-1")?.purged_at_ms).toBe(BASE_NOW_MS + 61_000);
    expect(tables.s1_occurrences.get("occ-cross-isolate")?.retention_completed).toBe(true);

    // Third sweep is an idempotent no-op (P1-F11)
    const thirdSweep = await runRetentionSweep(cronDeps);
    expect(thirdSweep.purgedOccurrences).toEqual([]);
    expect(thirdSweep.deletedObjectCount).toBe(0);
  });

  it("enforces MIME/size/Origin/CSRF/ASSETS, child 403 on benchmark/retention, and serves committed private bytes before due", async () => {
    const { fakeFetch } = createFakeSupabaseFetch();
    const supabase = new SupabaseGatewayClient({
      supabaseUrl: "https://example-nonprod.supabase.co",
      serviceRoleKey: "srk-test",
      anonKey: "anon-test",
      evidenceBucket: "houseworks-evidence-private",
      fetchFn: fakeFetch,
    });
    const clock = { nowMs: () => BASE_NOW_MS };
    const { PostgresS1Store } = await import("../s1/harnessRoutes.js");
    const fetchWorker = createWorkerHandler({
      clock,
      s1Deps: {
        ...createS1DepsFromEnv({ env: { APP_MODE: "s1-nonprod", CHILD_PIN_PEPPER: TEST_PEPPER }, clock }),
        store: new PostgresS1Store(supabase),
        supabase,
      },
    });

    // ASSETS serving works for non-/api paths
    const assetRes = await fetchWorker.fetch(new Request(`${ORIGIN}/`), {
      APP_MODE: "s1-nonprod",
      ASSETS: { fetch: async () => new Response("<html>s1</html>", { status: 200 }) },
    });
    expect(assetRes.status).toBe(200);
    expect(await assetRes.text()).toBe("<html>s1</html>");

    const loginRes = await fetchWorker.fetch(
      new Request(`${ORIGIN}/api/s1/auth/parent-login`, {
        method: "POST",
        headers: { Origin: ORIGIN, "Content-Type": "application/json" },
        body: JSON.stringify({ email: "parent-dev@houseworks.test", password: "valid-password" }),
      }),
      { APP_MODE: "s1-nonprod" },
    );
    const parentCookie = extractCookieValue(loginRes.headers.get("Set-Cookie"));
    const parentCsrf = ((await loginRes.json()) as { csrfToken: string }).csrfToken;

    // Missing X-CSRF-Token or mismatched Origin -> 403
    const badOrigin = await fetchWorker.fetch(
      new Request(`${ORIGIN}/api/s1/benchmark/pin`, {
        method: "POST",
        headers: { Origin: "https://evil.example", Cookie: parentCookie, "X-CSRF-Token": parentCsrf },
      }),
      { APP_MODE: "s1-nonprod" },
    );
    expect(badOrigin.status).toBe(403);

    const badCsrf = await fetchWorker.fetch(
      new Request(`${ORIGIN}/api/s1/benchmark/pin`, {
        method: "POST",
        headers: { Origin: ORIGIN, Cookie: parentCookie, "X-CSRF-Token": "wrong-csrf" },
      }),
      { APP_MODE: "s1-nonprod" },
    );
    expect(badCsrf.status).toBe(403);

    // Parent benchmark returns 4 algorithm entries
    const benchRes = await fetchWorker.fetch(
      new Request(`${ORIGIN}/api/s1/benchmark/pin`, {
        method: "POST",
        headers: { Origin: ORIGIN, Cookie: parentCookie, "X-CSRF-Token": parentCsrf },
      }),
      { APP_MODE: "s1-nonprod" },
    );
    expect(benchRes.status).toBe(200);
    expect(((await benchRes.json()) as { stats: unknown[] }).stats).toHaveLength(4);

    // Upload rejects text/html (415) and 0 bytes (400), accepts image/jpeg
    const htmlUp = await fetchWorker.fetch(
      new Request(`${ORIGIN}/api/s1/evidence/upload`, {
        method: "POST",
        headers: {
          Origin: ORIGIN,
          Cookie: parentCookie,
          "X-CSRF-Token": parentCsrf,
          "Content-Type": "text/html",
          "X-Occurrence-Id": "occ-read",
        },
        body: new TextEncoder().encode("<b>bad</b>"),
      }),
      { APP_MODE: "s1-nonprod" },
    );
    expect(htmlUp.status).toBe(415);

    const emptyUp = await fetchWorker.fetch(
      new Request(`${ORIGIN}/api/s1/evidence/upload`, {
        method: "POST",
        headers: {
          Origin: ORIGIN,
          Cookie: parentCookie,
          "X-CSRF-Token": parentCsrf,
          "Content-Type": "image/jpeg",
          "X-Occurrence-Id": "occ-read",
        },
        body: new Uint8Array(0),
      }),
      { APP_MODE: "s1-nonprod" },
    );
    expect(emptyUp.status).toBe(400);

    const goodUp = await fetchWorker.fetch(
      new Request(`${ORIGIN}/api/s1/evidence/upload`, {
        method: "POST",
        headers: {
          Origin: ORIGIN,
          Cookie: parentCookie,
          "X-CSRF-Token": parentCsrf,
          "Content-Type": "image/jpeg",
          "X-Occurrence-Id": "occ-read",
        },
        body: new Uint8Array([0x12, 0x34, 0x56]),
      }),
      { APP_MODE: "s1-nonprod" },
    );
    const objId = ((await goodUp.json()) as { objectId: string }).objectId;

    // Fresh reader isolate streams private bytes from Storage with CSP sandbox + private no-store
    const readerWorker = createWorkerHandler({
      clock,
      s1Deps: {
        ...createS1DepsFromEnv({ env: { APP_MODE: "s1-nonprod", CHILD_PIN_PEPPER: TEST_PEPPER }, clock }),
        store: new PostgresS1Store(supabase),
        supabase,
      },
    });
    const readRes = await readerWorker.fetch(
      new Request(`${ORIGIN}/api/evidence/${objId}`, { headers: { Cookie: parentCookie } }),
      { APP_MODE: "s1-nonprod" },
    );
    expect(readRes.status).toBe(200);
    expect(readRes.headers.get("Cache-Control")).toBe("private, no-store");
    expect(readRes.headers.get("Content-Security-Policy")).toBe("sandbox");
    expect(new Uint8Array(await readRes.arrayBuffer())).toEqual(new Uint8Array([0x12, 0x34, 0x56]));

    // Child role receives 403 on benchmark/pin and retention/run-now
    const switchRes = await fetchWorker.fetch(
      new Request(`${ORIGIN}/api/s1/auth/switch-child`, {
        method: "POST",
        headers: {
          Origin: ORIGIN,
          Cookie: parentCookie,
          "X-CSRF-Token": parentCsrf,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ childProfileId: SYNTHETIC_CHILD_PROFILES[0].childProfileId, pin: "2468" }),
      }),
      { APP_MODE: "s1-nonprod" },
    );
    const childCookie = extractCookieValue(switchRes.headers.get("Set-Cookie"));
    const childCsrf = ((await switchRes.json()) as { csrfToken: string }).csrfToken;

    const childBench = await fetchWorker.fetch(
      new Request(`${ORIGIN}/api/s1/benchmark/pin`, {
        method: "POST",
        headers: { Origin: ORIGIN, Cookie: childCookie, "X-CSRF-Token": childCsrf },
      }),
      { APP_MODE: "s1-nonprod" },
    );
    expect(childBench.status).toBe(403);

    const childSweep = await fetchWorker.fetch(
      new Request(`${ORIGIN}/api/s1/retention/run-now`, {
        method: "POST",
        headers: { Origin: ORIGIN, Cookie: childCookie, "X-CSRF-Token": childCsrf },
      }),
      { APP_MODE: "s1-nonprod" },
    );
    expect(childSweep.status).toBe(403);
  });
});
