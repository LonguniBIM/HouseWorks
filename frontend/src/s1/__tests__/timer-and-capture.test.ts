import { describe, expect, it } from "vitest";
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

describe("S1 Server-Anchored Timer (±1h Skew & Foreground Cue Suppression)", () => {
  it("compensates +3600s and -3600s client clock skew without distorting remainingMs (ED-17, AC-112)", () => {
    const trueServerStartMs = 1_800_000_000_000;
    const durationMs = 120_000;
    const deadlineAtMs = trueServerStartMs + durationMs;

    // Client clock is +1 hour (+3,600,000 ms) fast vs server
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

    // Client clock is -1 hour (-3,600,000 ms) slow vs server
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
  });

  it("suppresses 50% and 75% cues crossed in background and prevents burst replay on return", () => {
    const startMs = 1_800_000_000_000;
    const deadlineAtMs = startMs + 100_000;
    let cues: FiredCuesState = { cue50Handled: false, cue75Handled: false };

    // Background tick at 80% elapsed crosses both 50% and 75% while screen is locked/hidden.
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

    // Returning to foreground at 82% must NOT burst-replay missed 50% or 75% cues.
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

    // Last foreground tick before screen lock was at 30% (neither cue handled).
    const preLock = evaluateTimerTick({
      serverStartedAtMs: startMs,
      deadlineAtMs,
      clientNowMs: startMs + 30_000,
      serverOffsetMs: 0,
      isForeground: true,
      firedCues: { cue50Handled: false, cue75Handled: false },
    });
    expect(preLock.nextFiredCues).toEqual({ cue50Handled: false, cue75Handled: false });

    // iOS froze setInterval while locked; user unlocks at 82% elapsed with resumedFromBackground=true.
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

  it("rejects unsupported MIME or non-image fallback files instead of mislabeling as image/jpeg (SEC-P2-02)", async () => {
    expect(resolveAllowedEvidenceMime("image/heic")).toBe("image/heic");
    expect(resolveAllowedEvidenceMime("", "photo.HEIC")).toBe("image/heic");
    expect(resolveAllowedEvidenceMime("image/gif", "anim.gif")).toBeNull();
    expect(resolveAllowedEvidenceMime("text/html", "payload.html")).toBeNull();

    const gifFile = new File([new Uint8Array([0x47, 0x49, 0x46])], "anim.gif", {
      type: "image/gif",
    });
    await expect(compressEvidenceImage(gifFile)).rejects.toThrow("UNSUPPORTED_EVIDENCE_TYPE");
  });

  it("persists clean draft metadata and rejects sensitive keys (SEC-001/SEC-002)", async () => {
    const store = new DraftMetadataStore();
    await store.saveDraft({
      occurrenceId: "s1-occ-default",
      stage: "BEFORE",
      uploadedObjectIds: ["obj-1", "obj-2"],
      durationSec: 120,
      updatedAtMs: 1_800_000_000_000,
    });

    const loaded = await store.loadDraft("s1-occ-default");
    expect(loaded?.uploadedObjectIds).toEqual(["obj-1", "obj-2"]);

    const maliciousDrafts: Array<Record<string, unknown>> = [
      { occurrenceId: "occ-1", stage: "BEFORE", uploadedObjectIds: [], durationSec: 60, updatedAtMs: 1, pin: "2468" },
      { occurrenceId: "occ-1", stage: "BEFORE", uploadedObjectIds: [], durationSec: 60, updatedAtMs: 1, csrfToken: "abc" },
      { occurrenceId: "occ-1", stage: "BEFORE", uploadedObjectIds: [], durationSec: 60, updatedAtMs: 1, cookie: "sid=1" },
      { occurrenceId: "occ-1", stage: "BEFORE", uploadedObjectIds: [], durationSec: 60, updatedAtMs: 1, imageBytes: "raw" },
      { occurrenceId: "occ-1", stage: "BEFORE", uploadedObjectIds: [], durationSec: 60, updatedAtMs: 1, nested: { secretKey: "x" } },
    ];

    for (const bad of maliciousDrafts) {
      await expect(
        store.saveDraft(bad as unknown as Parameters<DraftMetadataStore["saveDraft"]>[0]),
      ).rejects.toThrow("FORBIDDEN_SENSITIVE_KEY");
    }

    await store.clearDraft("s1-occ-default");
    expect(await store.loadDraft("s1-occ-default")).toBeNull();
  });
});
