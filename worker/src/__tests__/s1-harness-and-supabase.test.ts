import { SYNTHETIC_CHILD_PROFILES, SYNTHETIC_HOUSEHOLD } from "@houseworks/domain";
import { describe, expect, it } from "vitest";
import { computePepperedPinDigest } from "../auth/pinBenchmark.js";
import { createWorkerHandler } from "../index.js";
import {
  createS1DepsFromEnv,
  createS1RouteHandler,
  InMemoryS1Store,
  PostgresS1Store,
  runRetentionSweep,
} from "../s1/harnessRoutes.js";
import { SupabaseGatewayClient } from "../supabase/client.js";

const ORIGIN = "https://houseworks-dev.example.workers.dev";
const BASE_NOW_MS = 1_797_164_000_000;
const TEST_PEPPER = "nonprod-synthetic-pepper-32bytes-seed";
const SYNTHETIC_DEV_PIN = "2468";

function extractCookieValue(setCookieHeader: string | null): string {
  if (!setCookieHeader) {
    throw new Error("Missing Set-Cookie header");
  }
  const semiIdx = setCookieHeader.indexOf(";");
  return semiIdx === -1 ? setCookieHeader : setCookieHeader.slice(0, semiIdx);
}

/**
 * Stateful fake Supabase PostgREST + RPC + GoTrue + Private Storage backend verifying
 * true cross-isolate persistence across separate Worker fetch() and scheduled() instances.
 */
async function createFakeSupabaseFetch(options?: {
  authorizedUserIds?: Set<string>;
  failDeletes?: () => boolean;
  onAfterUpload?: () => Promise<void>;
}) {
  const tables = {
    household_parents: new Map<string, Record<string, unknown>>(),
    s1_child_pins: new Map<string, Record<string, unknown>>(),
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

  const expectedDigest = await computePepperedPinDigest(SYNTHETIC_DEV_PIN, TEST_PEPPER);
  for (const child of SYNTHETIC_CHILD_PROFILES) {
    tables.s1_child_pins.set(child.childProfileId, {
      child_profile_id: child.childProfileId,
      household_id: SYNTHETIC_HOUSEHOLD.householdId,
      pin_hash: expectedDigest,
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
      const parsed = JSON.parse(String(init?.body ?? "{}")) as { email?: string };
      const uid = parsed.email === "outsider@example.test" ? "outsider-uuid-99" : "parent-uuid-01";
      return new Response(JSON.stringify({ user: { id: uid } }), { status: 200 });
    }

    if (url.pathname.startsWith("/rest/v1/rpc/") && method === "POST") {
      const fnName = decodeURIComponent(url.pathname.slice("/rest/v1/rpc/".length));
      const args = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;

      if (fnName === "s1_verify_child_pin_with_throttle") {
        const childId = String(args.p_child_id);
        const digest = String(args.p_peppered_digest);
        const nowMs = Number(args.p_now_ms);
        const deviceId = String(args.p_device_id);
        const dpKey = `dp:${deviceId}:${childId}`;
        const pinRow = tables.s1_child_pins.get(childId);
        const matched = pinRow?.pin_hash === digest;
        if (!matched) {
          const prev = tables.s1_pin_throttles.get(dpKey);
          const count = Number(prev?.failure_count ?? 0) + 1;
          const lockedUntil = count >= 5 ? nowMs + 900_000 : null;
          tables.s1_pin_throttles.set(dpKey, {
            scope_key: dpKey,
            scope_kind: "device_profile",
            failure_count: count,
            window_started_at_ms: Number(prev?.window_started_at_ms ?? nowMs),
            locked_until_ms: lockedUntil,
          });
          return new Response(
            JSON.stringify([
              {
                allowed: lockedUntil === null,
                matched: false,
                locked_until_ms: lockedUntil,
                reason: lockedUntil ? "RATE_LIMITED_PROFILE" : "INVALID_PIN",
              },
            ]),
            { status: 200 },
          );
        }
        return new Response(
          JSON.stringify([{ allowed: true, matched: true, locked_until_ms: null, reason: "OK" }]),
          { status: 200 },
        );
      }

      if (fnName === "s1_commit_evidence_object") {
        const occId = String(args.p_occurrence_id);
        const objId = String(args.p_object_id);
        const nowMs = Number(args.p_now_ms);
        const occ = tables.s1_occurrences.get(occId);
        const obj = tables.s1_evidence_objects.get(objId);
        if (!occ || occ.handling_state === "FINAL" || !obj || obj.status !== "OPEN" || nowMs >= Number(obj.expires_at_ms)) {
          return new Response(JSON.stringify(false), { status: 200 });
        }
        tables.s1_evidence_objects.set(objId, { ...obj, status: "COMMITTED" });
        return new Response(JSON.stringify(true), { status: 200 });
      }

      if (fnName === "s1_transition_occurrence") {
        const occId = String(args.p_occurrence_id);
        const expectedVer = args.p_expected_version === null ? null : Number(args.p_expected_version);
        const nextState = String(args.p_next_state);
        const occ = tables.s1_occurrences.get(occId);
        if (!occ) {
          return new Response(
            JSON.stringify([{ applied: false, conflict_code: "OCCURRENCE_NOT_FOUND", current_version: 0, handling_state: null, final_review: null, photo_due_at_ms: null }]),
            { status: 200 },
          );
        }
        if (occ.handling_state === "FINAL") {
          return new Response(
            JSON.stringify([
              {
                applied: false,
                conflict_code: "ALREADY_FINALIZED",
                current_version: occ.occurrence_version,
                handling_state: occ.handling_state,
                final_review: occ.final_review,
                photo_due_at_ms: occ.photo_due_at_ms,
              },
            ]),
            { status: 200 },
          );
        }
        if (expectedVer !== null && Number(occ.occurrence_version) !== expectedVer) {
          return new Response(
            JSON.stringify([
              {
                applied: false,
                conflict_code: "VERSION_CONFLICT",
                current_version: occ.occurrence_version,
                handling_state: occ.handling_state,
                final_review: occ.final_review,
                photo_due_at_ms: occ.photo_due_at_ms,
              },
            ]),
            { status: 200 },
          );
        }
        const updated = {
          ...occ,
          handling_state: nextState,
          occurrence_version: Number(occ.occurrence_version) + 1,
          server_started_at_ms: args.p_server_started_at_ms ?? occ.server_started_at_ms,
          duration_sec: args.p_duration_sec ?? occ.duration_sec,
          deadline_at_ms: args.p_deadline_at_ms ?? occ.deadline_at_ms,
          submitted_at_ms: args.p_submitted_at_ms ?? occ.submitted_at_ms,
          final_review: args.p_final_review ?? occ.final_review,
          photo_due_at_ms: args.p_photo_due_at_ms ?? occ.photo_due_at_ms,
        };
        tables.s1_occurrences.set(occId, updated);
        if (nextState === "FINAL" && updated.photo_due_at_ms !== null) {
          for (const [k, obj] of tables.s1_evidence_objects.entries()) {
            if (obj.occurrence_id === occId && obj.status === "COMMITTED") {
              tables.s1_evidence_objects.set(k, { ...obj, photo_due_at_ms: updated.photo_due_at_ms });
            }
          }
        }
        return new Response(
          JSON.stringify([
            {
              applied: true,
              conflict_code: "OK",
              current_version: updated.occurrence_version,
              handling_state: updated.handling_state,
              final_review: updated.final_review,
              photo_due_at_ms: updated.photo_due_at_ms,
            },
          ]),
          { status: 200 },
        );
      }

      if (fnName === "s1_bump_device_session_version") {
        const deviceId = String(args.p_device_id);
        const expectedVer = Number(args.p_expected_version);
        const nowMs = Number(args.p_now_ms);
        const device = tables.s1_devices.get(deviceId);
        if (!device || device.revoked_at_ms !== null) {
          return new Response(
            JSON.stringify([{ applied: false, next_version: null, reason: "DEVICE_REVOKED" }]),
            { status: 200 },
          );
        }
        if (Number(device.session_version) !== expectedVer) {
          return new Response(
            JSON.stringify([{ applied: false, next_version: device.session_version, reason: "SESSION_VERSION_CONFLICT" }]),
            { status: 200 },
          );
        }
        const nextVer = Number(device.session_version) + 1;
        tables.s1_devices.set(deviceId, { ...device, session_version: nextVer });
        for (const [k, s] of tables.s1_sessions.entries()) {
          if (s.device_enrollment_id === deviceId && s.role === "parent" && s.revoked_at_ms === null) {
            tables.s1_sessions.set(k, { ...s, revoked_at_ms: nowMs });
          }
        }
        return new Response(
          JSON.stringify([{ applied: true, next_version: nextVer, reason: "OK" }]),
          { status: 200 },
        );
      }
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
        const key = rowKey(table, row);
        const preferHeader =
          init?.headers && !(init.headers instanceof Headers) && !Array.isArray(init.headers)
            ? String((init.headers as Record<string, string>).Prefer ?? "")
            : "";
        if (!(preferHeader.includes("ignore-duplicates") && store.has(key))) {
          store.set(key, row);
        }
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

describe("S1 Before/After 1..5 bounds, CAS concurrency, completion lateness, and compensating rollback", () => {
  async function createAuthenticatedSession() {
    let nowMs = BASE_NOW_MS;
    const clock = { nowMs: () => nowMs };
    const store = new InMemoryS1Store();
    const expectedDigest = await computePepperedPinDigest(SYNTHETIC_DEV_PIN, TEST_PEPPER);
    for (const child of SYNTHETIC_CHILD_PROFILES) {
      store.setChildPinDigest(child.childProfileId, expectedDigest);
    }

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

  it("enforces 1..5 Before boundary, duplicate rejection, submittedAtMs lateness, CAS version conflict, and FINAL immutability", async () => {
    const { worker, cookie, csrfToken, setNow } = await createAuthenticatedSession();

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

    // Duplicate IDs rejected (P1-COR-05)
    const dupRes = await worker.fetch(
      new Request(`${ORIGIN}/api/s1/tasks/start`, {
        method: "POST",
        headers: { Origin: ORIGIN, Cookie: cookie, "X-CSRF-Token": csrfToken, "Content-Type": "application/json" },
        body: JSON.stringify({ occurrenceId: "occ-five", beforeObjectIds: [beforeIds[0], beforeIds[0]] }),
      }),
      { APP_MODE: "s1-nonprod" },
    );
    expect(dupRes.status).toBe(400);
    expect(((await dupRes.json()) as { error: string }).error).toBe("DUPLICATE_EVIDENCE_ID");

    // 6 committed photos MUST fail specifically with EVIDENCE_COUNT_OUT_OF_RANGE
    const sixRes = await worker.fetch(
      new Request(`${ORIGIN}/api/s1/tasks/start`, {
        method: "POST",
        headers: { Origin: ORIGIN, Cookie: cookie, "X-CSRF-Token": csrfToken, "Content-Type": "application/json" },
        body: JSON.stringify({ occurrenceId: "occ-five", beforeObjectIds: beforeIds }),
      }),
      { APP_MODE: "s1-nonprod" },
    );
    expect(sixRes.status).toBe(400);
    expect(((await sixRes.json()) as { error: string }).error).toBe("EVIDENCE_COUNT_OUT_OF_RANGE");

    // Client passing requireImages: false on photo occurrence is ignored
    const bypassAttempt = await worker.fetch(
      new Request(`${ORIGIN}/api/s1/tasks/start`, {
        method: "POST",
        headers: { Origin: ORIGIN, Cookie: cookie, "X-CSRF-Token": csrfToken, "Content-Type": "application/json" },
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
        headers: { Origin: ORIGIN, Cookie: cookie, "X-CSRF-Token": csrfToken, "Content-Type": "application/json" },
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

    // Upload AFTER photo and submit strictly BEFORE deadline (+30s < 60s)
    setNow(BASE_NOW_MS + 30_000);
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
        headers: { Origin: ORIGIN, Cookie: cookie, "X-CSRF-Token": csrfToken, "Content-Type": "application/json" },
        body: JSON.stringify({ occurrenceId: "occ-five", afterObjectIds: [afterId] }),
      }),
      { APP_MODE: "s1-nonprod" },
    );
    expect(submitRes.status).toBe(200);
    const submitVersion = ((await submitRes.json()) as { occurrenceVersion: number }).occurrenceVersion;

    // Advance parent review AFTER task deadline (+120s > 60s): child submitted on time -> UNRESTRICTED "20" (P1-COR-01)
    setNow(BASE_NOW_MS + 120_000);

    // Stale expectedVersion rejected cleanly (409 VERSION_CONFLICT)
    const staleFin = await worker.fetch(
      new Request(`${ORIGIN}/api/s1/tasks/finalize`, {
        method: "POST",
        headers: { Origin: ORIGIN, Cookie: cookie, "X-CSRF-Token": csrfToken, "Content-Type": "application/json" },
        body: JSON.stringify({
          occurrenceId: "occ-five",
          idempotencyKey: "fin-stale",
          expectedVersion: submitVersion - 1,
          outcome: "APPROVED_FULL",
          participation: "NEUTRAL",
        }),
      }),
      { APP_MODE: "s1-nonprod" },
    );
    expect(staleFin.status).toBe(409);
    expect(((await staleFin.json()) as { error: string }).error).toBe("VERSION_CONFLICT");

    const finRes = await worker.fetch(
      new Request(`${ORIGIN}/api/s1/tasks/finalize`, {
        method: "POST",
        headers: { Origin: ORIGIN, Cookie: cookie, "X-CSRF-Token": csrfToken, "Content-Type": "application/json" },
        body: JSON.stringify({
          occurrenceId: "occ-five",
          idempotencyKey: "fin-key-1",
          expectedVersion: submitVersion,
          outcome: "APPROVED_FULL",
          participation: "NEUTRAL",
          retentionOverrideSec: 60,
        }),
      }),
      { APP_MODE: "s1-nonprod" },
    );
    expect(finRes.status).toBe(200);
    const finJson = (await finRes.json()) as { awardFormatted: string; photoDueAtMs: number };
    expect(finJson.awardFormatted).toBe("20");

    // Reusing same idempotencyKey with different retentionOverrideSec triggers 409 IDEMPOTENCY_PAYLOAD_MISMATCH (P1-COR-04)
    const mismatchOverride = await worker.fetch(
      new Request(`${ORIGIN}/api/s1/tasks/finalize`, {
        method: "POST",
        headers: { Origin: ORIGIN, Cookie: cookie, "X-CSRF-Token": csrfToken, "Content-Type": "application/json" },
        body: JSON.stringify({
          occurrenceId: "occ-five",
          idempotencyKey: "fin-key-1",
          outcome: "APPROVED_FULL",
          participation: "NEUTRAL",
          retentionOverrideSec: 120,
        }),
      }),
      { APP_MODE: "s1-nonprod" },
    );
    expect(mismatchOverride.status).toBe(409);
    expect(((await mismatchOverride.json()) as { error: string }).error).toBe("IDEMPOTENCY_PAYLOAD_MISMATCH");

    // Second finalize with fresh key returns canonical ALREADY_FINALIZED with original photoDueAtMs
    const secondFin = await worker.fetch(
      new Request(`${ORIGIN}/api/s1/tasks/finalize`, {
        method: "POST",
        headers: { Origin: ORIGIN, Cookie: cookie, "X-CSRF-Token": csrfToken, "Content-Type": "application/json" },
        body: JSON.stringify({
          occurrenceId: "occ-five",
          idempotencyKey: "fin-key-2",
          outcome: "ACCEPTED_INCOMPLETE",
          participation: "NEGATIVE",
          retentionOverrideSec: 120,
        }),
      }),
      { APP_MODE: "s1-nonprod" },
    );
    expect(secondFin.status).toBe(200);
    const secondJson = (await secondFin.json()) as { code: string; awardFormatted: string; photoDueAtMs: number };
    expect(secondJson.code).toBe("ALREADY_FINALIZED");
    expect(secondJson.awardFormatted).toBe("20");
    expect(secondJson.photoDueAtMs).toBe(finJson.photoDueAtMs);
  });

  it("rejects stale parent cookie with 401 on /finalize AND /api/evidence/:id after switch-child (P1-COR-06)", async () => {
    const { worker, store, cookie, csrfToken } = await createAuthenticatedSession();

    const up = await worker.fetch(
      new Request(`${ORIGIN}/api/s1/evidence/upload`, {
        method: "POST",
        headers: {
          Origin: ORIGIN,
          Cookie: cookie,
          "X-CSRF-Token": csrfToken,
          "Content-Type": "image/jpeg",
          "X-Occurrence-Id": "occ-own",
        },
        body: new Uint8Array([0x11, 0x22, 0x33]),
      }),
      { APP_MODE: "s1-nonprod" },
    );
    const objId = ((await up.json()) as { objectId: string }).objectId;

    const switchRes = await worker.fetch(
      new Request(`${ORIGIN}/api/s1/auth/switch-child`, {
        method: "POST",
        headers: { Origin: ORIGIN, Cookie: cookie, "X-CSRF-Token": csrfToken, "Content-Type": "application/json" },
        body: JSON.stringify({
          childProfileId: SYNTHETIC_CHILD_PROFILES[0].childProfileId,
          pin: SYNTHETIC_DEV_PIN,
        }),
      }),
      { APP_MODE: "s1-nonprod" },
    );
    expect(switchRes.status).toBe(200);
    const childCookie = extractCookieValue(switchRes.headers.get("Set-Cookie"));
    const childCsrf = ((await switchRes.json()) as { csrfToken: string }).csrfToken;

    const staleFinalize = await worker.fetch(
      new Request(`${ORIGIN}/api/s1/tasks/finalize`, {
        method: "POST",
        headers: { Origin: ORIGIN, Cookie: cookie, "X-CSRF-Token": csrfToken, "Content-Type": "application/json" },
        body: JSON.stringify({ occurrenceId: "occ-own" }),
      }),
      { APP_MODE: "s1-nonprod" },
    );
    expect(staleFinalize.status).toBe(401);

    const staleEvidenceRead = await worker.fetch(
      new Request(`${ORIGIN}/api/evidence/${objId}`, { headers: { Cookie: cookie } }),
      { APP_MODE: "s1-nonprod" },
    );
    expect(staleEvidenceRead.status).toBe(401);

    // Child 1 cannot upload onto OR start Child 2's occurrence
    await store.saveOccurrenceIfAbsent({
      occurrenceId: "occ-child2",
      householdId: SYNTHETIC_HOUSEHOLD.householdId,
      childProfileId: SYNTHETIC_CHILD_PROFILES[1].childProfileId,
      requireImages: true,
      handlingState: "WAITING_EXECUTION",
      occurrenceVersion: 1,
      serverStartedAtMs: null,
      durationSec: null,
      deadlineAtMs: null,
      submittedAtMs: null,
      finalReview: null,
      photoDueAtMs: null,
      retentionCompleted: false,
    });
    const crossChildUpload = await worker.fetch(
      new Request(`${ORIGIN}/api/s1/evidence/upload`, {
        method: "POST",
        headers: { Origin: ORIGIN, Cookie: childCookie, "X-CSRF-Token": childCsrf, "Content-Type": "image/jpeg", "X-Occurrence-Id": "occ-child2" },
        body: new Uint8Array([1, 2, 3]),
      }),
      { APP_MODE: "s1-nonprod" },
    );
    expect(crossChildUpload.status).toBe(403);

    const crossChildStart = await worker.fetch(
      new Request(`${ORIGIN}/api/s1/tasks/start`, {
        method: "POST",
        headers: { Origin: ORIGIN, Cookie: childCookie, "X-CSRF-Token": childCsrf, "Content-Type": "application/json" },
        body: JSON.stringify({ occurrenceId: "occ-child2", beforeObjectIds: [objId] }),
      }),
      { APP_MODE: "s1-nonprod" },
    );
    expect(crossChildStart.status).toBe(403);
  });

  it("compensates Storage bytes when occurrence becomes FINAL mid-upload (P1-F06, P1-COR-03)", async () => {
    const store = new InMemoryS1Store();
    let flipFinalNow = false;
    const { fakeFetch, deletedPrefixes } = await createFakeSupabaseFetch({
      onAfterUpload: async () => {
        if (flipFinalNow) {
          await store.compareAndSwapOccurrence({
            occurrenceId: "occ-race",
            expectedVersion: 1,
            nextState: "FINAL",
            photoDueAtMs: BASE_NOW_MS + 60_000,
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

describe("Cross-isolate PostgresS1Store RPCs, Cron retry & orphan deletion (P1-F07, SEC-P2-R2-02)", () => {
  it("persists fetch() session/evidence/retention across independent Worker isolates via atomic RPCs and retries failed Storage deletes", async () => {
    let nowMs = BASE_NOW_MS;
    let shouldFailDelete = true;
    const { fakeFetch, tables, storageBytes, deletedPrefixes } = await createFakeSupabaseFetch({
      failDeletes: () => shouldFailDelete,
    });

    const supabase = new SupabaseGatewayClient({
      supabaseUrl: "https://example-nonprod.supabase.co",
      serviceRoleKey: "srk-test",
      anonKey: "anon-test",
      evidenceBucket: "houseworks-evidence-private",
      fetchFn: fakeFetch,
    });

    const clock = { nowMs: () => nowMs };
    const fetchWorker = createWorkerHandler({
      clock,
      s1Deps: {
        ...createS1DepsFromEnv({ env: { APP_MODE: "s1-nonprod", CHILD_PIN_PEPPER: TEST_PEPPER }, clock }),
        store: new PostgresS1Store(supabase),
        supabase,
      },
    });
    const secondWorker = createWorkerHandler({
      clock,
      s1Deps: {
        ...createS1DepsFromEnv({ env: { APP_MODE: "s1-nonprod", CHILD_PIN_PEPPER: TEST_PEPPER }, clock }),
        store: new PostgresS1Store(supabase),
        supabase,
      },
    });
    const cronDeps = {
      ...createS1DepsFromEnv({ env: { APP_MODE: "s1-nonprod", CHILD_PIN_PEPPER: TEST_PEPPER }, clock }),
      store: new PostgresS1Store(supabase),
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

    const finWinner = await fetchWorker.fetch(
      new Request(`${ORIGIN}/api/s1/tasks/finalize`, {
        method: "POST",
        headers: { Origin: ORIGIN, Cookie: cookie, "X-CSRF-Token": csrf, "Content-Type": "application/json" },
        body: JSON.stringify({
          occurrenceId: "occ-cross-isolate",
          outcome: "ACCEPTED_INCOMPLETE",
          participation: "NEGATIVE",
          retentionOverrideSec: 60,
        }),
      }),
      { APP_MODE: "s1-nonprod" },
    );
    expect(((await finWinner.json()) as { awardFormatted: string }).awardFormatted).toBe("5");

    // Second isolate attempting concurrent/late overwrite receives canonical ALREADY_FINALIZED (never overwrites "5")
    const finSecond = await secondWorker.fetch(
      new Request(`${ORIGIN}/api/s1/tasks/finalize`, {
        method: "POST",
        headers: { Origin: ORIGIN, Cookie: cookie, "X-CSRF-Token": csrf, "Content-Type": "application/json" },
        body: JSON.stringify({
          occurrenceId: "occ-cross-isolate",
          outcome: "APPROVED_FULL",
          participation: "POSITIVE",
          retentionOverrideSec: 3600,
        }),
      }),
      { APP_MODE: "s1-nonprod" },
    );
    const finSecondJson = (await finSecond.json()) as { code: string; awardFormatted: string };
    expect(finSecondJson.code).toBe("ALREADY_FINALIZED");
    expect(finSecondJson.awardFormatted).toBe("5");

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

    nowMs = BASE_NOW_MS + 61_000;
    const expiredRead = await secondWorker.fetch(
      new Request(`${ORIGIN}/api/evidence/${beforeId}`, { headers: { Cookie: cookie } }),
      { APP_MODE: "s1-nonprod" },
    );
    expect(expiredRead.status).toBe(410);

    const firstSweep = await runRetentionSweep(cronDeps);
    expect(firstSweep.deletedObjectCount).toBe(0);
    expect(firstSweep.storageErrors.length).toBe(2);

    shouldFailDelete = false;
    const secondSweep = await runRetentionSweep(cronDeps);
    expect(secondSweep.storageErrors).toEqual([]);
    expect(secondSweep.expiredOrphanIntentIds).toEqual(["int-orphan-1"]);
    expect(secondSweep.purgedOccurrences).toEqual(["occ-cross-isolate"]);
    expect(secondSweep.deletedObjectCount).toBe(3);
    expect(deletedPrefixes).toContain(orphanPath);
    expect(tables.s1_evidence_objects.get("obj-orphan-1")?.purged_at_ms).toBe(BASE_NOW_MS + 61_000);
    expect(tables.s1_occurrences.get("occ-cross-isolate")?.retention_completed).toBe(true);
  });

  it("enforces switch-child RPC verification, Origin/CSRF/ASSETS, and streams private bytes across isolates", async () => {
    const { fakeFetch } = await createFakeSupabaseFetch();
    const supabase = new SupabaseGatewayClient({
      supabaseUrl: "https://example-nonprod.supabase.co",
      serviceRoleKey: "srk-test",
      anonKey: "anon-test",
      evidenceBucket: "houseworks-evidence-private",
      fetchFn: fakeFetch,
    });
    const clock = { nowMs: () => BASE_NOW_MS };
    const fetchWorker = createWorkerHandler({
      clock,
      s1Deps: {
        ...createS1DepsFromEnv({ env: { APP_MODE: "s1-nonprod", CHILD_PIN_PEPPER: TEST_PEPPER }, clock }),
        store: new PostgresS1Store(supabase),
        supabase,
      },
    });
    const readerWorker = createWorkerHandler({
      clock,
      s1Deps: {
        ...createS1DepsFromEnv({ env: { APP_MODE: "s1-nonprod", CHILD_PIN_PEPPER: TEST_PEPPER }, clock }),
        store: new PostgresS1Store(supabase),
        supabase,
      },
    });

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
        headers: { Origin: ORIGIN, Cookie: parentCookie, "X-CSRF-Token": "wrong-csrf-token" },
      }),
      { APP_MODE: "s1-nonprod" },
    );
    expect(badCsrf.status).toBe(403);
    expect(((await badCsrf.json()) as { error: string }).error).toBe("CSRF_TOKEN_INVALID");

    const badMime = await fetchWorker.fetch(
      new Request(`${ORIGIN}/api/s1/evidence/upload`, {
        method: "POST",
        headers: {
          Origin: ORIGIN,
          Cookie: parentCookie,
          "X-CSRF-Token": parentCsrf,
          "Content-Type": "text/html",
          "X-Occurrence-Id": "occ-read",
        },
        body: new TextEncoder().encode("<script>alert(1)</script>"),
      }),
      { APP_MODE: "s1-nonprod" },
    );
    expect(badMime.status).toBe(415);
    expect(((await badMime.json()) as { error: string }).error).toBe("UNSUPPORTED_MEDIA_TYPE");

    const emptyUpload = await fetchWorker.fetch(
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
    expect(emptyUpload.status).toBe(400);
    expect(((await emptyUpload.json()) as { error: string }).error).toBe("INVALID_EVIDENCE_SIZE");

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

    const readRes = await readerWorker.fetch(
      new Request(`${ORIGIN}/api/evidence/${objId}`, { headers: { Cookie: parentCookie } }),
      { APP_MODE: "s1-nonprod" },
    );
    expect(readRes.status).toBe(200);
    expect(readRes.headers.get("Cache-Control")).toBe("private, no-store");
    expect(readRes.headers.get("Content-Security-Policy")).toBe("sandbox");
    expect(new Uint8Array(await readRes.arrayBuffer())).toEqual(new Uint8Array([0x12, 0x34, 0x56]));

    const switchRes = await fetchWorker.fetch(
      new Request(`${ORIGIN}/api/s1/auth/switch-child`, {
        method: "POST",
        headers: { Origin: ORIGIN, Cookie: parentCookie, "X-CSRF-Token": parentCsrf, "Content-Type": "application/json" },
        body: JSON.stringify({ childProfileId: SYNTHETIC_CHILD_PROFILES[0].childProfileId, pin: SYNTHETIC_DEV_PIN }),
      }),
      { APP_MODE: "s1-nonprod" },
    );
    expect(switchRes.status).toBe(200);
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

    const childFinalize = await fetchWorker.fetch(
      new Request(`${ORIGIN}/api/s1/tasks/finalize`, {
        method: "POST",
        headers: { Origin: ORIGIN, Cookie: childCookie, "X-CSRF-Token": childCsrf, "Content-Type": "application/json" },
        body: JSON.stringify({ occurrenceId: "occ-read", expectedVersion: 1, outcome: "APPROVED" }),
      }),
      { APP_MODE: "s1-nonprod" },
    );
    expect(childFinalize.status).toBe(403);

    const childRetention = await fetchWorker.fetch(
      new Request(`${ORIGIN}/api/s1/retention/run-now`, {
        method: "POST",
        headers: { Origin: ORIGIN, Cookie: childCookie, "X-CSRF-Token": childCsrf },
      }),
      { APP_MODE: "s1-nonprod" },
    );
    expect(childRetention.status).toBe(403);
  });

  it("enforces atomic switch-child CAS and rejects malformed IDs with 400 INVALID_IDENTIFIER (P1-COR-R4-01/02/04)", async () => {
    const store = new InMemoryS1Store();
    const expectedDigest = await computePepperedPinDigest(SYNTHETIC_DEV_PIN, TEST_PEPPER);
    for (const child of SYNTHETIC_CHILD_PROFILES) {
      store.setChildPinDigest(child.childProfileId, expectedDigest);
    }
    const clock = { nowMs: () => BASE_NOW_MS };
    const deps = createS1DepsFromEnv({
      env: { APP_MODE: "s1-nonprod", CHILD_PIN_PEPPER: TEST_PEPPER },
      clock,
      inMemoryStore: store,
    });
    deps.parentVerifier = async () => ({ ok: true, userId: "parent-uuid-01" });
    const worker = createWorkerHandler({ clock, s1Store: store, s1Deps: deps });

    const badDeviceLogin = await worker.fetch(
      new Request(`${ORIGIN}/api/s1/auth/parent-login`, {
        method: "POST",
        headers: { Origin: ORIGIN, "Content-Type": "application/json" },
        body: JSON.stringify({
          email: "parent-dev@houseworks.test",
          password: "valid-password",
          deviceEnrollmentId: "bad.dev.id",
        }),
      }),
      { APP_MODE: "s1-nonprod" },
    );
    expect(badDeviceLogin.status).toBe(400);
    expect(((await badDeviceLogin.json()) as { error: string }).error).toBe("INVALID_IDENTIFIER");

    const loginRes = await worker.fetch(
      new Request(`${ORIGIN}/api/s1/auth/parent-login`, {
        method: "POST",
        headers: { Origin: ORIGIN, "Content-Type": "application/json" },
        body: JSON.stringify({
          email: "parent-dev@houseworks.test",
          password: "valid-password",
          deviceEnrollmentId: "dev-cas-01",
        }),
      }),
      { APP_MODE: "s1-nonprod" },
    );
    expect(loginRes.status).toBe(200);
    const parentCookie = extractCookieValue(loginRes.headers.get("Set-Cookie"));
    const parentCsrf = ((await loginRes.json()) as { csrfToken: string }).csrfToken;

    const badStart = await worker.fetch(
      new Request(`${ORIGIN}/api/s1/tasks/start`, {
        method: "POST",
        headers: { Origin: ORIGIN, Cookie: parentCookie, "X-CSRF-Token": parentCsrf, "Content-Type": "application/json" },
        body: JSON.stringify({ occurrenceId: "bad.id", beforeObjectIds: [] }),
      }),
      { APP_MODE: "s1-nonprod" },
    );
    expect(badStart.status).toBe(400);
    expect(((await badStart.json()) as { error: string }).error).toBe("INVALID_IDENTIFIER");
    expect(await store.getOccurrence("s1-occ-default")).toBeNull();

    const badSubmit = await worker.fetch(
      new Request(`${ORIGIN}/api/s1/tasks/submit`, {
        method: "POST",
        headers: { Origin: ORIGIN, Cookie: parentCookie, "X-CSRF-Token": parentCsrf, "Content-Type": "application/json" },
        body: JSON.stringify({ occurrenceId: "bad.id", afterObjectIds: [] }),
      }),
      { APP_MODE: "s1-nonprod" },
    );
    expect(badSubmit.status).toBe(400);
    expect(((await badSubmit.json()) as { error: string }).error).toBe("INVALID_IDENTIFIER");

    const badFinalize = await worker.fetch(
      new Request(`${ORIGIN}/api/s1/tasks/finalize`, {
        method: "POST",
        headers: { Origin: ORIGIN, Cookie: parentCookie, "X-CSRF-Token": parentCsrf, "Content-Type": "application/json" },
        body: JSON.stringify({ occurrenceId: 12345, outcome: "APPROVED_FULL" }),
      }),
      { APP_MODE: "s1-nonprod" },
    );
    expect(badFinalize.status).toBe(400);
    expect(((await badFinalize.json()) as { error: string }).error).toBe("INVALID_IDENTIFIER");

    const [switchA, switchB] = await Promise.all([
      worker.fetch(
        new Request(`${ORIGIN}/api/s1/auth/switch-child`, {
          method: "POST",
          headers: { Origin: ORIGIN, Cookie: parentCookie, "X-CSRF-Token": parentCsrf, "Content-Type": "application/json" },
          body: JSON.stringify({ childProfileId: SYNTHETIC_CHILD_PROFILES[0].childProfileId, pin: SYNTHETIC_DEV_PIN }),
        }),
        { APP_MODE: "s1-nonprod" },
      ),
      worker.fetch(
        new Request(`${ORIGIN}/api/s1/auth/switch-child`, {
          method: "POST",
          headers: { Origin: ORIGIN, Cookie: parentCookie, "X-CSRF-Token": parentCsrf, "Content-Type": "application/json" },
          body: JSON.stringify({ childProfileId: SYNTHETIC_CHILD_PROFILES[1].childProfileId, pin: SYNTHETIC_DEV_PIN }),
        }),
        { APP_MODE: "s1-nonprod" },
      ),
    ]);
    const statuses = [switchA.status, switchB.status].sort((a, b) => a - b);
    expect(statuses).toEqual([200, 409]);

    const { fakeFetch } = await createFakeSupabaseFetch();
    const pgSupabase = new SupabaseGatewayClient({
      supabaseUrl: "https://example-nonprod.supabase.co",
      serviceRoleKey: "srk-test",
      anonKey: "anon-test",
      evidenceBucket: "houseworks-evidence-private",
      fetchFn: fakeFetch,
    });
    const pgStore = new PostgresS1Store(pgSupabase);
    await pgStore.saveDevice({
      deviceEnrollmentId: "pg-dev-cas",
      householdId: SYNTHETIC_HOUSEHOLD.householdId,
      sessionVersion: 1,
      revokedAtMs: null,
    });
    const [pgA, pgB] = await Promise.all([
      pgStore.bumpDeviceSessionVersionAtomic("pg-dev-cas", 1, BASE_NOW_MS + 10),
      pgStore.bumpDeviceSessionVersionAtomic("pg-dev-cas", 1, BASE_NOW_MS + 11),
    ]);
    expect([pgA.applied, pgB.applied].sort()).toEqual([false, true]);
    const conflictResult = pgA.applied ? pgB : pgA;
    expect(conflictResult.reason).toBe("SESSION_VERSION_CONFLICT");
  });
});
