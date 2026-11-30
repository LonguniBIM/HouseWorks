/**
 * Controllable server/domain clock abstraction (Testing Decisions / S0).
 * Pure domain modules and tests inject Clock rather than reading wall-clock globals.
 */
export interface Clock {
  nowMs(): number;
}

export class SystemClock implements Clock {
  nowMs(): number {
    return Date.now();
  }
}

export class FixedClock implements Clock {
  private currentMs: number;

  constructor(initialMs: number) {
    if (!Number.isFinite(initialMs) || !Number.isInteger(initialMs)) {
      throw new Error(`FixedClock requires an integer millisecond timestamp, got ${initialMs}`);
    }
    this.currentMs = initialMs;
  }

  nowMs(): number {
    return this.currentMs;
  }

  setNowMs(nextMs: number): void {
    if (!Number.isFinite(nextMs) || !Number.isInteger(nextMs)) {
      throw new Error(`FixedClock.setNowMs requires an integer timestamp, got ${nextMs}`);
    }
    this.currentMs = nextMs;
  }

  advanceMs(deltaMs: number): number {
    if (!Number.isFinite(deltaMs) || !Number.isInteger(deltaMs) || deltaMs < 0) {
      throw new Error(`FixedClock.advanceMs requires a non-negative integer delta, got ${deltaMs}`);
    }
    this.currentMs += deltaMs;
    return this.currentMs;
  }
}
