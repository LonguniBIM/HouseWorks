/**
 * WebAudio foreground-only chime synthesizer for iOS/iPadOS Safari gesture unlock & 50%/75% cues.
 */

export type CueThreshold = "50" | "75";

export interface ChimePlayResult {
  played: boolean;
  reason: "PLAYED" | "AUDIO_UNAVAILABLE" | "LOCKED_OR_FAILED";
  frequencyHz: number;
}

interface WebkitAudioGlobal {
  AudioContext?: typeof AudioContext;
  webkitAudioContext?: typeof AudioContext;
}

export class ForegroundChimePlayer {
  private ctx: AudioContext | null = null;
  private unlocked = false;

  get isUnlocked(): boolean {
    return this.unlocked;
  }

  async unlock(): Promise<boolean> {
    const win = globalThis as unknown as WebkitAudioGlobal;
    const AudioCtor = win.AudioContext ?? win.webkitAudioContext;
    if (!AudioCtor) {
      return false;
    }
    try {
      if (!this.ctx) {
        this.ctx = new AudioCtor();
      }
      if (this.ctx.state === "suspended") {
        await this.ctx.resume();
      }
      // Play a minimal silent gain pulse to satisfy iOS Safari WebAudio gesture policy.
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      gain.gain.value = 0.0001;
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start();
      osc.stop(this.ctx.currentTime + 0.02);
      this.unlocked = this.ctx.state === "running";
      return this.unlocked;
    } catch {
      return false;
    }
  }

  async playCue(threshold: CueThreshold): Promise<ChimePlayResult> {
    const frequencyHz = threshold === "50" ? 660 : 880;
    if (!this.ctx) {
      return { played: false, reason: "AUDIO_UNAVAILABLE", frequencyHz };
    }
    try {
      if (this.ctx.state === "suspended") {
        await this.ctx.resume();
      }
      if (this.ctx.state !== "running") {
        return { played: false, reason: "LOCKED_OR_FAILED", frequencyHz };
      }
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(frequencyHz, now);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.exponentialRampToValueAtTime(0.16, now + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 0.27);
      return { played: true, reason: "PLAYED", frequencyHz };
    } catch {
      return { played: false, reason: "LOCKED_OR_FAILED", frequencyHz };
    }
  }
}
