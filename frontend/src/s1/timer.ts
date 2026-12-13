/**
 * Server-anchored countdown timer & foreground-only audio cue evaluator (ED-17, AC-112).
 * Uses UTC epoch timestamps from `/api/s1/time` and `/api/s1/tasks/start` so client wall-clock
 * drift (+/-1h or more) cannot skew remaining time or replay missed background cues.
 */

export interface FiredCuesState {
  cue50Handled: boolean;
  cue75Handled: boolean;
}

export interface TimerTickInput {
  serverStartedAtMs: number;
  deadlineAtMs: number;
  clientNowMs: number;
  serverOffsetMs: number;
  isForeground: boolean;
  /**
   * True on the first tick after returning from a hidden/suspended background interval
   * so thresholds crossed while JS execution was paused are suppressed without burst replay.
   */
  resumedFromBackground?: boolean;
  firedCues: FiredCuesState;
}

export interface TimerTickOutput {
  estimatedServerNowMs: number;
  totalDurationMs: number;
  elapsedMs: number;
  remainingMs: number;
  elapsedPct: number;
  isOverdue: boolean;
  cue50Triggered: boolean;
  cue75Triggered: boolean;
  suppressedWhileBackground: Array<"50" | "75">;
  nextFiredCues: FiredCuesState;
}

/**
 * Computes client-to-server offset so `clientNowMs + serverOffsetMs === serverNowMs`.
 */
export function computeServerOffsetMs(serverNowMs: number, clientNowMs: number): number {
  if (!Number.isFinite(serverNowMs) || !Number.isFinite(clientNowMs)) {
    return 0;
  }
  return serverNowMs - clientNowMs;
}

export function formatRemainingDuration(remainingMs: number): string {
  const clamped = Math.max(0, Math.floor(remainingMs / 1000));
  const hours = Math.floor(clamped / 3600);
  const minutes = Math.floor((clamped % 3600) / 60);
  const seconds = clamped % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return hours > 0 ? `${hours}:${pad(minutes)}:${pad(seconds)}` : `${pad(minutes)}:${pad(seconds)}`;
}

/**
 * Evaluates server-anchored elapsed progress and foreground-only 50%/75% cues.
 * When a threshold is crossed while `isForeground === false`, it is marked handled
 * and suppressed without replaying a burst upon returning to foreground.
 */
export function evaluateTimerTick(input: TimerTickInput): TimerTickOutput {
  const estimatedServerNowMs = input.clientNowMs + input.serverOffsetMs;
  const totalDurationMs = Math.max(1, input.deadlineAtMs - input.serverStartedAtMs);
  const rawElapsedMs = estimatedServerNowMs - input.serverStartedAtMs;
  const elapsedMs = Math.max(0, rawElapsedMs);
  const remainingMs = Math.max(0, input.deadlineAtMs - estimatedServerNowMs);
  const elapsedPct = Math.min(100, Math.max(0, (elapsedMs / totalDurationMs) * 100));
  const isOverdue = estimatedServerNowMs >= input.deadlineAtMs;

  let cue50Triggered = false;
  let cue75Triggered = false;
  const suppressedWhileBackground: Array<"50" | "75"> = [];

  let cue50Handled = input.firedCues.cue50Handled;
  let cue75Handled = input.firedCues.cue75Handled;
  const allowForegroundCue = input.isForeground && !input.resumedFromBackground && !isOverdue;

  if (!cue50Handled && elapsedPct >= 50) {
    cue50Handled = true;
    if (allowForegroundCue) {
      cue50Triggered = true;
    } else {
      suppressedWhileBackground.push("50");
    }
  }

  if (!cue75Handled && elapsedPct >= 75) {
    cue75Handled = true;
    if (allowForegroundCue) {
      cue75Triggered = true;
    } else {
      suppressedWhileBackground.push("75");
    }
  }

  return {
    estimatedServerNowMs,
    totalDurationMs,
    elapsedMs,
    remainingMs,
    elapsedPct,
    isOverdue,
    cue50Triggered,
    cue75Triggered,
    suppressedWhileBackground,
    nextFiredCues: {
      cue50Handled,
      cue75Handled,
    },
  };
}
