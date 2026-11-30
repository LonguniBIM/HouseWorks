import { describe, expect, it } from "vitest";
import { SYNTHETIC_CHILD_PROFILES, SYNTHETIC_HOUSEHOLD } from "@houseworks/domain";
import { SessionManager } from "../auth/session.js";
import type { AuditLogger, RedactedAuditEvent } from "../evidence/gateway.js";
import { createWorkerHandler } from "../index.js";
import { EvidenceLifecycleStore } from "../retention/contracts.js";

const BASE_NOW_MS = 1_796_040_000_000; // 2026-11-30T12:00:00Z
const DAY_MS = 86_400_000;
const THREE_DAYS_MS = 259_200_000;

describe("SPK-04 Local: +24h orphan vs commit mutual exclusion & abandoned Before-only preservation", () => {
  it("protects committed evidence from +24h orphan sweeps while rejecting commits after orphan expiry (ED-11, AC-066)", () => {
    const store = new EvidenceLifecycleStore();
    const householdId = SYNTHETIC_HOUSEHOLD.householdId;
    const childId = SYNTHETIC_CHILD_PROFILES[0].childProfileId;

    // Committed intent stays safe across +24h, +48h, and +720h sweeps
    store.createUploadIntent({
      intentId: "intent-committed",
      householdId,
      childProfileId: childId,
      occurrenceId: "occ-01",
      attemptId: "att-01",
      stage: "BEFORE",
      objectKey: "before-01.jpg",
      mimeType: "image/jpeg",
      byteSize: 4,
      nowMs: BASE_NOW_MS,
    });
    const commitRes = store.commitIntent({
      intentId: "intent-committed",
      objectId: "obj-01",
      householdId,
      attemptId: "att-01",
      contentBytes: new Uint8Array([0xff, 0xd8, 0xff, 0xd9]),
      nowMs: BASE_NOW_MS + DAY_MS - 1_000,
    });
    expect(commitRes.committed).toBe(true);
    expect(commitRes.reason).toBe("COMMITTED");

    // Uncommitted intent sweeps to ORPHAN_EXPIRED at +24h
    store.createUploadIntent({
      intentId: "intent-abandoned-upload",
      householdId,
      childProfileId: childId,
      occurrenceId: "occ-02",
      attemptId: "att-02",
      stage: "BEFORE",
      objectKey: "before-02.jpg",
      mimeType: "image/jpeg",
      byteSize: 4,
      nowMs: BASE_NOW_MS,
    });

    const expiredAt24h = store.sweepExpiredOrphans(BASE_NOW_MS + DAY_MS);
    expect(expiredAt24h).toEqual(["intent-abandoned-upload"]);
    expect(store.getIntent("intent-committed")?.status).toBe("COMMITTED");
    expect(store.getIntent("intent-abandoned-upload")?.status).toBe("ORPHAN_EXPIRED");

    // Even at +720h before parent finalization, committed object remains untouched
    expect(store.sweepExpiredOrphans(BASE_NOW_MS + 30 * DAY_MS)).toEqual([]);
    expect(store.getObject("obj-01")?.isCommitted).toBe(true);

    // Late Start/Submit racing after orphan sweep fails deterministically
    const lateCommit = store.commitIntent({
      intentId: "intent-abandoned-upload",
      objectId: "obj-02",
      householdId,
      attemptId: "att-02",
      contentBytes: new Uint8Array([1, 2, 3, 4]),
      nowMs: BASE_NOW_MS + DAY_MS + 500,
    });
    expect(lateCommit.committed).toBe(false);
    expect(lateCommit.reason).toBe("INTENT_STATE_ORPHAN_EXPIRED");
  });

  it("preserves Before-only abandoned attempts past +48h until zero-only finalization, then starts +72h timer (A11, AC-046)", async () => {
    const store = new EvidenceLifecycleStore();
    const householdId = SYNTHETIC_HOUSEHOLD.householdId;
    const childId = SYNTHETIC_CHILD_PROFILES[0].childProfileId;

    store.seedOccurrence({
      occurrenceId: "occ-before-only",
      householdId,
      childProfileId: childId,
      occurrenceVersion: 1,
      handlingState: "PARENT_PENDING",
      finalReview: null,
    });
    store.createUploadIntent({
      intentId: "intent-before-only",
      householdId,
      childProfileId: childId,
      occurrenceId: "occ-before-only",
      attemptId: "att-before-only",
      stage: "BEFORE",
      objectKey: "before-only.jpg",
      mimeType: "image/jpeg",
      byteSize: 4,
      nowMs: BASE_NOW_MS,
    });
    store.commitIntent({
      intentId: "intent-before-only",
      objectId: "obj-before-only",
      householdId,
      attemptId: "att-before-only",
      contentBytes: new Uint8Array([9, 8, 7, 6]),
      nowMs: BASE_NOW_MS + 60_000,
    });

    // +48h orphan sweep leaves Before-only committed photo intact
    expect(store.sweepExpiredOrphans(BASE_NOW_MS + 2 * DAY_MS)).toEqual([]);
    expect(store.getObject("obj-before-only")?.photoDueAtMs).toBeNull();

    // D06: NOT_COMPLETED with non-zero award fails with 409 INVALID_AWARD_FOR_OUTCOME
    const nonZeroNotCompleted = await store.finalizeOccurrence({
      idempotencyKey: "fin-nonzero-zero-outcome",
      actorParentId: "parent-01",
      householdId,
      occurrenceId: "occ-before-only",
      expectedVersion: 1,
      outcome: "NOT_COMPLETED",
      participation: "NEUTRAL",
      awardMicro: 10_000_000n,
      nowMs: BASE_NOW_MS + 2 * DAY_MS,
    });
    expect(nonZeroNotCompleted.status).toBe(409);
    expect(nonZeroNotCompleted.code).toBe("INVALID_AWARD_FOR_OUTCOME");

    // Zero-only PARENT_PENDING finalizes NOT_COMPLETED with 0n and starts +72h timer
    const finalizedAtMs = BASE_NOW_MS + 2 * DAY_MS + 10_000;
    const zeroFinal = await store.finalizeOccurrence({
      idempotencyKey: "fin-not-completed",
      actorParentId: "parent-01",
      householdId,
      occurrenceId: "occ-before-only",
      expectedVersion: 1,
      outcome: "NOT_COMPLETED",
      participation: "NEUTRAL",
      awardMicro: 0n,
      nowMs: finalizedAtMs,
    });
    expect(zeroFinal.status).toBe(200);
    expect(zeroFinal.code).toBe("FINALIZED");
    expect(zeroFinal.finalReview?.photoDueAtMs).toBe(finalizedAtMs + THREE_DAYS_MS);
    expect(store.getObject("obj-before-only")?.photoDueAtMs).toBe(finalizedAtMs + THREE_DAYS_MS);
  });

  it("enforces Spec §6 WAITING_REFLECTION reject-only and D06 zero-only award guards", async () => {
    const store = new EvidenceLifecycleStore();
    const householdId = SYNTHETIC_HOUSEHOLD.householdId;
    const childId = SYNTHETIC_CHILD_PROFILES[0].childProfileId;

    store.seedOccurrence({
      occurrenceId: "occ-wait-refl",
      householdId,
      childProfileId: childId,
      occurrenceVersion: 1,
      handlingState: "WAITING_REFLECTION",
      finalReview: null,
    });

    // WAITING_REFLECTION rejects NOT_COMPLETED and APPROVED_FULL
    const blockedNotCompleted = await store.finalizeOccurrence({
      idempotencyKey: "fin-wr-not-completed",
      actorParentId: "parent-01",
      householdId,
      occurrenceId: "occ-wait-refl",
      expectedVersion: 1,
      outcome: "NOT_COMPLETED",
      participation: "NEUTRAL",
      awardMicro: 0n,
      nowMs: BASE_NOW_MS,
    });
    expect(blockedNotCompleted.status).toBe(409);
    expect(blockedNotCompleted.code).toBe("INVALID_HANDLING_STATE");

    // WAITING_REFLECTION rejects REJECTED when awardMicro > 0n
    const nonZeroRejected = await store.finalizeOccurrence({
      idempotencyKey: "fin-wr-nonzero-reject",
      actorParentId: "parent-01",
      householdId,
      occurrenceId: "occ-wait-refl",
      expectedVersion: 1,
      outcome: "REJECTED",
      participation: "NEGATIVE",
      awardMicro: 5_000_000n,
      nowMs: BASE_NOW_MS + 1_000,
    });
    expect(nonZeroRejected.status).toBe(409);
    expect(nonZeroRejected.code).toBe("INVALID_AWARD_FOR_OUTCOME");

    // WAITING_REFLECTION accepts REJECTED with 0n
    const validReject = await store.finalizeOccurrence({
      idempotencyKey: "fin-wr-valid-reject",
      actorParentId: "parent-01",
      householdId,
      occurrenceId: "occ-wait-refl",
      expectedVersion: 1,
      outcome: "REJECTED",
      participation: "NEGATIVE",
      awardMicro: 0n,
      nowMs: BASE_NOW_MS + 2_000,
    });
    expect(validReject.status).toBe(200);
    expect(validReject.code).toBe("FINALIZED");
  });
});

describe("SPK-04 Local: Concurrent Finalize idempotency & immutable single-award semantics", () => {
  it("handles replay, payload mismatch, concurrent second-parent canonical return, and version conflict (ED-10, A12, AC-042, AC-119)", async () => {
    const store = new EvidenceLifecycleStore();
    const householdId = SYNTHETIC_HOUSEHOLD.householdId;
    const childId = SYNTHETIC_CHILD_PROFILES[0].childProfileId;

    store.seedOccurrence({
      occurrenceId: "occ-race",
      householdId,
      childProfileId: childId,
      occurrenceVersion: 2,
      handlingState: "PARENT_PENDING",
      finalReview: null,
    });

    // Stale expectedVersion rejected before mutation
    const staleRes = await store.finalizeOccurrence({
      idempotencyKey: "k-stale",
      actorParentId: "parent-a",
      householdId,
      occurrenceId: "occ-race",
      expectedVersion: 1,
      outcome: "APPROVED_FULL",
      participation: "NEUTRAL",
      awardMicro: 20_000_000n,
      nowMs: BASE_NOW_MS,
    });
    expect(staleRes.status).toBe(409);
    expect(staleRes.code).toBe("VERSION_CONFLICT");

    // Parent A wins
    const winner = await store.finalizeOccurrence({
      idempotencyKey: "k-parent-a",
      actorParentId: "parent-a",
      householdId,
      occurrenceId: "occ-race",
      expectedVersion: 2,
      outcome: "APPROVED_FULL",
      participation: "NEUTRAL",
      awardMicro: 20_000_000n,
      nowMs: BASE_NOW_MS + 1_000,
    });
    expect(winner.status).toBe(200);
    expect(winner.code).toBe("FINALIZED");
    expect(winner.replayed).toBe(false);

    // Same key + identical payload replays deterministically
    const replay = await store.finalizeOccurrence({
      idempotencyKey: "k-parent-a",
      actorParentId: "parent-a",
      householdId,
      occurrenceId: "occ-race",
      expectedVersion: 2,
      outcome: "APPROVED_FULL",
      participation: "NEUTRAL",
      awardMicro: 20_000_000n,
      nowMs: BASE_NOW_MS + 2_000,
    });
    expect(replay.status).toBe(200);
    expect(replay.code).toBe("IDEMPOTENT_REPLAY");
    expect(replay.replayed).toBe(true);
    expect(replay.finalReview?.reviewId).toBe(winner.finalReview?.reviewId);

    // Same key + altered payload fails with 409 IDEMPOTENCY_PAYLOAD_MISMATCH
    const tampered = await store.finalizeOccurrence({
      idempotencyKey: "k-parent-a",
      actorParentId: "parent-a",
      householdId,
      occurrenceId: "occ-race",
      expectedVersion: 2,
      outcome: "REJECTED",
      participation: "NEGATIVE",
      awardMicro: 0n,
      nowMs: BASE_NOW_MS + 3_000,
    });
    expect(tampered.status).toBe(409);
    expect(tampered.code).toBe("IDEMPOTENCY_PAYLOAD_MISMATCH");

    // Concurrent Parent B with fresh key receives canonical FINAL result (never overwrites award)
    const secondParent = await store.finalizeOccurrence({
      idempotencyKey: "k-parent-b",
      actorParentId: "parent-b",
      householdId,
      occurrenceId: "occ-race",
      expectedVersion: 2,
      outcome: "NOT_COMPLETED",
      participation: "NEGATIVE",
      awardMicro: 0n,
      nowMs: BASE_NOW_MS + 4_000,
    });
    expect(secondParent.status).toBe(200);
    expect(secondParent.code).toBe("ALREADY_FINALIZED");
    expect(secondParent.finalReview?.decidedByParentId).toBe("parent-a");
    expect(secondParent.finalReview?.awardMicro).toBe(20_000_000n);
  });
});

describe("SPK-04 Local: Private evidence gateway access control, +72h denial & redacted audit logs", () => {
  it("enforces household/child scoping, private no-store headers, instant 410 at +72h before purge, and zero secret logs (SEC-001, SEC-002, ED-12, A20)", async () => {
    let nowMs = BASE_NOW_MS;
    const clock = { nowMs: () => nowMs };
    const sessionManager = new SessionManager(clock);
    const evidenceStore = new EvidenceLifecycleStore();
    const auditLogs: RedactedAuditEvent[] = [];
    const logger: AuditLogger = {
      log(event) {
        auditLogs.push(event);
      },
    };
    const handler = createWorkerHandler({ clock, sessionManager, evidenceStore, logger });

    const hh1 = SYNTHETIC_HOUSEHOLD.householdId;
    const hh2 = "hh-other-family-02";
    const childA = SYNTHETIC_CHILD_PROFILES[0].childProfileId;
    const childB = SYNTHETIC_CHILD_PROFILES[1].childProfileId;

    sessionManager.registerDevice({
      deviceEnrollmentId: "dev-hh1",
      householdId: hh1,
      revokedAtMs: null,
    });
    sessionManager.registerDevice({
      deviceEnrollmentId: "dev-hh2",
      householdId: hh2,
      revokedAtMs: null,
    });

    const parentHh1 = await sessionManager.issueParentSession({
      householdId: hh1,
      deviceEnrollmentId: "dev-hh1",
      parentUserId: "parent-hh1",
      ttlMs: 10 * DAY_MS,
    });
    const parentHh2 = await sessionManager.issueParentSession({
      householdId: hh2,
      deviceEnrollmentId: "dev-hh2",
      parentUserId: "parent-hh2",
      ttlMs: 10 * DAY_MS,
    });

    evidenceStore.seedOccurrence({
      occurrenceId: "occ-ev",
      householdId: hh1,
      childProfileId: childA,
      occurrenceVersion: 1,
      handlingState: "PARENT_PENDING",
      finalReview: null,
    });
    evidenceStore.createUploadIntent({
      intentId: "int-ev",
      householdId: hh1,
      childProfileId: childA,
      occurrenceId: "occ-ev",
      attemptId: "att-ev",
      stage: "AFTER",
      objectKey: "secret-after-path.jpg",
      mimeType: "image/jpeg",
      byteSize: 4,
      nowMs: BASE_NOW_MS,
    });
    evidenceStore.commitIntent({
      intentId: "int-ev",
      objectId: "obj-ev",
      householdId: hh1,
      attemptId: "att-ev",
      contentBytes: new Uint8Array([0xde, 0xad, 0xbe, 0xef]),
      nowMs: BASE_NOW_MS + 1_000,
    });

    // 1. Unauthenticated request returns 401
    const unauthRes = await handler.fetch(new Request("https://houseworks.example/api/evidence/obj-ev"));
    expect(unauthRes.status).toBe(401);
    expect(unauthRes.headers.get("Cache-Control")).toBe("private, no-store");

    // 1.5 MIME allowlist rejects text/html and image/svg+xml at intent creation
    expect(() =>
      evidenceStore.createUploadIntent({
        intentId: "int-html",
        householdId: hh1,
        childProfileId: childA,
        occurrenceId: "occ-ev",
        attemptId: "att-html",
        stage: "BEFORE",
        objectKey: "xss.html",
        mimeType: "text/html",
        byteSize: 12,
        nowMs: BASE_NOW_MS,
      }),
    ).toThrow("Unsupported evidence MIME type: text/html");
    expect(() =>
      evidenceStore.createUploadIntent({
        intentId: "int-svg",
        householdId: hh1,
        childProfileId: childA,
        occurrenceId: "occ-ev",
        attemptId: "att-svg",
        stage: "BEFORE",
        objectKey: "xss.svg",
        mimeType: "image/svg+xml",
        byteSize: 12,
        nowMs: BASE_NOW_MS,
      }),
    ).toThrow("Unsupported evidence MIME type: image/svg+xml");

    // 2. Authorized parent reads 200 with private + CSP sandbox headers
    const parentRes = await handler.fetch(
      new Request("https://houseworks.example/api/evidence/obj-ev", {
        headers: { Cookie: `hw_session=${parentHh1.token}` },
      }),
    );
    expect(parentRes.status).toBe(200);
    expect(parentRes.headers.get("Cache-Control")).toBe("private, no-store");
    expect(parentRes.headers.get("Pragma")).toBe("no-cache");
    expect(parentRes.headers.get("Vary")).toBe("Cookie");
    expect(parentRes.headers.get("Content-Security-Policy")).toBe("sandbox");
    expect(new Uint8Array(await parentRes.arrayBuffer())).toEqual(new Uint8Array([0xde, 0xad, 0xbe, 0xef]));

    // 3. Cross-household parent denied with 403 (AC-005)
    const crossHhRes = await handler.fetch(
      new Request("https://houseworks.example/api/evidence/obj-ev", {
        headers: { Cookie: `hw_session=${parentHh2.token}` },
      }),
    );
    expect(crossHhRes.status).toBe(403);

    // 4. Downgrade to childB (wrong child in same household) -> stale parentHh1 gives 401, childB gives 403 (AC-004)
    const childBSession = await sessionManager.downgradeParentToChild({
      parentToken: parentHh1.token,
      childProfileId: childB,
      ttlMs: 10 * DAY_MS,
    });
    const staleParentRes = await handler.fetch(
      new Request("https://houseworks.example/api/evidence/obj-ev", {
        headers: { Cookie: `hw_session=${parentHh1.token}` },
      }),
    );
    expect(staleParentRes.status).toBe(401);

    const wrongChildRes = await handler.fetch(
      new Request("https://houseworks.example/api/evidence/obj-ev", {
        headers: { Cookie: `hw_session=${childBSession.childToken}` },
      }),
    );
    expect(wrongChildRes.status).toBe(403);

    // 5. Authorized parent after re-login, then finalize -> instant 410 at +72h even before physical purge
    const freshParent = await sessionManager.issueParentSession({
      householdId: hh1,
      deviceEnrollmentId: "dev-hh1",
      parentUserId: "parent-hh1",
      ttlMs: 10 * DAY_MS,
    });
    const finalAtMs = BASE_NOW_MS + 10_000;
    await evidenceStore.finalizeOccurrence({
      idempotencyKey: "fin-ev",
      actorParentId: "parent-hh1",
      householdId: hh1,
      occurrenceId: "occ-ev",
      expectedVersion: 1,
      outcome: "APPROVED_FULL",
      participation: "NEUTRAL",
      awardMicro: 20_000_000n,
      nowMs: finalAtMs,
    });

    // At +72h - 1ms still readable (200)
    nowMs = finalAtMs + THREE_DAYS_MS - 1;
    const beforeDueRes = await handler.fetch(
      new Request("https://houseworks.example/api/evidence/obj-ev", {
        headers: { Cookie: `hw_session=${freshParent.token}` },
      }),
    );
    expect(beforeDueRes.status).toBe(200);

    // Exactly at +72h while purgedAtMs is still null -> immediate 410 (ED-12, A20)
    nowMs = finalAtMs + THREE_DAYS_MS;
    expect(evidenceStore.getObject("obj-ev")?.purgedAtMs).toBeNull();
    const atDueRes = await handler.fetch(
      new Request("https://houseworks.example/api/evidence/obj-ev", {
        headers: { Cookie: `hw_session=${freshParent.token}` },
      }),
    );
    expect(atDueRes.status).toBe(410);

    // Audit log contains zero tokens, storagePath, or signed URLs
    const serializedAudit = JSON.stringify(auditLogs);
    expect(serializedAudit).not.toContain(freshParent.token);
    expect(serializedAudit).not.toContain(parentHh1.token);
    expect(serializedAudit).not.toContain("secret-after-path.jpg");

    // 6. Late commit after occurrence FINAL is rejected (OCCURRENCE_ALREADY_FINAL)
    evidenceStore.createUploadIntent({
      intentId: "int-post-final",
      householdId: hh1,
      childProfileId: childA,
      occurrenceId: "occ-ev",
      attemptId: "att-post-final",
      stage: "AFTER",
      objectKey: "late-after.jpg",
      mimeType: "image/jpeg",
      byteSize: 4,
      nowMs: finalAtMs + 1_000,
    });
    const postFinalCommit = evidenceStore.commitIntent({
      intentId: "int-post-final",
      objectId: "obj-post-final",
      householdId: hh1,
      attemptId: "att-post-final",
      contentBytes: new Uint8Array([1, 2, 3, 4]),
      nowMs: finalAtMs + 2_000,
    });
    expect(postFinalCommit.committed).toBe(false);
    expect(postFinalCommit.reason).toBe("OCCURRENCE_ALREADY_FINAL");
  });
});
