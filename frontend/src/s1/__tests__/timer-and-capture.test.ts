import { describe, expect, it } from "vitest";
import { S1_SYNTHETIC_CHILD_OPTIONS } from "../../App";
import { ForegroundChimePlayer } from "../audio";
import { DraftMetadataStore } from "../draftStore";
import {
  compressEvidenceImage,
  resolveAllowedEvidenceMime,
  validateTrayCount,
} from "../imageCompress";
import {
  computeServerOffsetMs,
  evaluateTimerTick,
  formatRemainingDuration,
  type FiredCuesState,
} from "../timer";

describe("S1 Domain/Worker Child UUID Contract & Foreground Audio Guard", () => {
  it("matches @houseworks/domain SYNTHETIC_CHILD_PROFILES UUIDs so /api/s1/auth/switch-child accepts UI choices (P1-COR-01)", () => {
    expect(S1_SYNTHETIC_CHILD_OPTIONS.map((c) => c.id)).toEqual([
      "00000000-0000-4000-8000-000000000201",
      "00000000-0000-4000-8000-000000000202",
    ]);
  });

  it("reports AUDIO_UNAVAILABLE cleanly when AudioContext is absent", async () => {
    const player = new ForegroundChimePlayer();
    expect(player.isUnlocked).toBe(false);
    expect(await player.unlock()).toBe(false);
    expect(await player.playCue("50")).toEqual({
      played: false,
      reason: "AUDIO_UNAVAILABLE",
      frequencyHz: 660,
    });
    expect(await player.playCue("75")).toEqual({
      played: false,
      reason: "AUDIO_UNAVAILABLE",
      frequencyHz: 880,
    });
  });
});

describe("S1 Server-Anchored Timer (±1h Skew, Overdue Equality & Foreground Cue Suppression)", () => {
  it("compensates +3600s and -3600s client clock skew without distorting remainingMs (ED-17, AC-112)", () => {
    const trueServerStartMs = 1_800_000_000_000;
    const durationMs = 120_000;
    const deadlineAtMs = trueServerStartMs + durationMs;

    const fastClientAtStart = trueServerStartMs + 3_600_000;
    const fastOffset = computeServerOffsetMs(trueServerStartMs, fastClientAtStart);
    expect(fastOffset).toBe(-3_600_000);

    const fastMidTick = evaluateTimerTick({
      serverStartedAtMs: trueServerStartMs,
      deadlineAtMs,
      clientNowMs: fastClientAtStart + 60_000,
      serverOffsetMs: fastOffset,
      isForeground: true,
      firedCues: { cue50Handled: false, cue75Handled: false },
    });
    expect(fastMidTick.remainingMs).toBe(60_000);
    expect(fastMidTick.elapsedPct).toBe(50);
    expect(fastMidTick.cue50Triggered).toBe(true);
    expect(fastMidTick.cue75Triggered).toBe(false);

    const slowClientAtStart = trueServerStartMs - 3_600_000;
    const slowOffset = computeServerOffsetMs(trueServerStartMs, slowClientAtStart);
    expect(slowOffset).toBe(3_600_000);

    const slow75Tick = evaluateTimerTick({
      serverStartedAtMs: trueServerStartMs,
      deadlineAtMs,
      clientNowMs: slowClientAtStart + 90_000,
      serverOffsetMs: slowOffset,
      isForeground: true,
      firedCues: { cue50Handled: true, cue75Handled: false },
    });
    expect(slow75Tick.remainingMs).toBe(30_000);
    expect(slow75Tick.elapsedPct).toBe(75);
    expect(slow75Tick.cue50Triggered).toBe(false);
    expect(slow75Tick.cue75Triggered).toBe(true);
    expect(formatRemainingDuration(slow75Tick.remainingMs)).toBe("00:30");

    // Exact ED-02 equality boundary: estimatedServerNowMs === deadlineAtMs -> overdue=true & cues suppressed
    const overdueTick = evaluateTimerTick({
      serverStartedAtMs: trueServerStartMs,
      deadlineAtMs,
      clientNowMs: slowClientAtStart + 120_000,
      serverOffsetMs: slowOffset,
      isForeground: true,
      firedCues: { cue50Handled: false, cue75Handled: false },
    });
    expect(overdueTick.isOverdue).toBe(true);
    expect(overdueTick.remainingMs).toBe(0);
    expect(overdueTick.cue50Triggered).toBe(false);
    expect(overdueTick.cue75Triggered).toBe(false);
  });

  it("suppresses 50% and 75% cues crossed in background and prevents burst replay on return", () => {
    const startMs = 1_800_000_000_000;
    const deadlineAtMs = startMs + 100_000;
    let cues: FiredCuesState = { cue50Handled: false, cue75Handled: false };

    const bgTick = evaluateTimerTick({
      serverStartedAtMs: startMs,
      deadlineAtMs,
      clientNowMs: startMs + 80_000,
      serverOffsetMs: 0,
      isForeground: false,
      firedCues: cues,
    });
    expect(bgTick.cue50Triggered).toBe(false);
    expect(bgTick.cue75Triggered).toBe(false);
    expect(bgTick.suppressedWhileBackground).toEqual(["50", "75"]);
    cues = bgTick.nextFiredCues;

    const returnFgTick = evaluateTimerTick({
      serverStartedAtMs: startMs,
      deadlineAtMs,
      clientNowMs: startMs + 82_000,
      serverOffsetMs: 0,
      isForeground: true,
      firedCues: cues,
    });
    expect(returnFgTick.cue50Triggered).toBe(false);
    expect(returnFgTick.cue75Triggered).toBe(false);
    expect(returnFgTick.remainingMs).toBe(18_000);
  });

  it("suppresses 50%+75% burst when iOS/iPadOS suspends JS during hidden gap (no background tick)", () => {
    const startMs = 1_800_000_000_000;
    const deadlineAtMs = startMs + 100_000;

    const preLock = evaluateTimerTick({
      serverStartedAtMs: startMs,
      deadlineAtMs,
      clientNowMs: startMs + 30_000,
      serverOffsetMs: 0,
      isForeground: true,
      firedCues: { cue50Handled: false, cue75Handled: false },
    });
    expect(preLock.nextFiredCues).toEqual({ cue50Handled: false, cue75Handled: false });

    const resumed = evaluateTimerTick({
      serverStartedAtMs: startMs,
      deadlineAtMs,
      clientNowMs: startMs + 82_000,
      serverOffsetMs: 0,
      isForeground: true,
      resumedFromBackground: true,
      firedCues: preLock.nextFiredCues,
    });
    expect(resumed.cue50Triggered).toBe(false);
    expect(resumed.cue75Triggered).toBe(false);
    expect(resumed.suppressedWhileBackground).toEqual(["50", "75"]);
    expect(resumed.nextFiredCues).toEqual({ cue50Handled: true, cue75Handled: true });
  });
});

describe("S1 Tray Bounds, Strict MIME Validation & Metadata-Only Draft Store", () => {
  it("validates 1..5 photo tray bounds strictly", () => {
    expect(validateTrayCount(0)).toEqual({ ok: false, count: 0, reason: "EMPTY_TRAY" });
    expect(validateTrayCount(1)).toEqual({ ok: true, count: 1, reason: "OK" });
    expect(validateTrayCount(5)).toEqual({ ok: true, count: 5, reason: "OK" });
    expect(validateTrayCount(6)).toEqual({ ok: false, count: 6, reason: "EXCEEDS_MAX_TRAY" });
  });

  it("allows image/heic fallback with telemetry and rejects unsupported MIME types (SEC-P2-02)", async () => {
    expect(resolveAllowedEvidenceMime("image/heic")).toBe("image/heic");
    expect(resolveAllowedEvidenceMime("", "photo.HEIC")).toBe("image/heic");
    expect(resolveAllowedEvidenceMime("image/gif", "anim.gif")).toBeNull();
    expect(resolveAllowedEvidenceMime("text/html", "payload.html")).toBeNull();

    const heicBytes = new Uint8Array([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70]);
    const heicFile = new File([heicBytes], "IMG_0001.HEIC", { type: "image/heic" });
    const heicResult = await compressEvidenceImage(heicFile);
    expect(heicResult.mimeType).toBe("image/heic");
    expect(heicResult.usedFallback).toBe(true);
    expect(heicResult.originalBytes).toBe(8);
    expect(heicResult.compressedBytes).toBe(8);

    const gifFile = new File([new Uint8Array([0x47, 0x49, 0x46])], "anim.gif", {
      type: "image/gif",
    });
    await expect(compressEvidenceImage(gifFile)).rejects.toThrow("UNSUPPORTED_EVIDENCE_TYPE");
  });

  it("persists separate BEFORE/AFTER drafts without overwriting and leaves store untouched on rejected keys (SEC-001/SEC-002, P1-COR-03)", async () => {
    const store = new DraftMetadataStore();
    await store.saveDraft({
      occurrenceId: "s1-occ-default",
      beforeObjectIds: ["obj-b1", "obj-b2"],
      afterObjectIds: ["obj-a1"],
      occurrenceVersion: 3,
      durationSec: 120,
      updatedAtMs: 1_800_000_000_000,
    });
    await store.saveDraft({
      occurrenceId: "s1-occ-custom",
      beforeObjectIds: ["obj-custom-1"],
      afterObjectIds: [],
      occurrenceVersion: 2,
      durationSec: 90,
      updatedAtMs: 1_800_000_005_000,
    });

    const loadedDefault = await store.loadDraft("s1-occ-default");
    expect(loadedDefault?.beforeObjectIds).toEqual(["obj-b1", "obj-b2"]);
    expect(loadedDefault?.afterObjectIds).toEqual(["obj-a1"]);
    expect(loadedDefault?.occurrenceVersion).toBe(3);

    const latest = await store.loadLatestDraft();
    expect(latest?.occurrenceId).toBe("s1-occ-custom");

    const maliciousDrafts: Array<Record<string, unknown>> = [
      { occurrenceId: "occ-1", beforeObjectIds: [], afterObjectIds: [], occurrenceVersion: 1, durationSec: 60, updatedAtMs: 1, pin: "0000" },
      { occurrenceId: "occ-1", beforeObjectIds: [], afterObjectIds: [], occurrenceVersion: 1, durationSec: 60, updatedAtMs: 1, csrfToken: "abc" },
      { occurrenceId: "s1-occ-default", beforeObjectIds: [], afterObjectIds: [], occurrenceVersion: 1, durationSec: 60, updatedAtMs: 9999999999999, secret: "leak" },
    ];

    for (const bad of maliciousDrafts) {
      await expect(
        store.saveDraft(bad as unknown as Parameters<DraftMetadataStore["saveDraft"]>[0]),
      ).rejects.toThrow("FORBIDDEN_SENSITIVE_KEY");
    }

    // Rejected inserts did not persist "occ-1" and did not overwrite existing "s1-occ-default"
    expect(await store.loadDraft("occ-1")).toBeNull();
    expect((await store.loadDraft("s1-occ-default"))?.beforeObjectIds).toEqual(["obj-b1", "obj-b2"]);

    await store.clearDraft("s1-occ-default");
    expect(await store.loadDraft("s1-occ-default")).toBeNull();
  });
});
