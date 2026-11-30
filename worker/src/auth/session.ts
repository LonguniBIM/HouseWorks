import type { Clock } from "@houseworks/domain";
import { bytesToHex, timingSafeEqualHex } from "./pinBenchmark.js";

export const SESSION_COOKIE_NAME = "hw_session";
const TOKEN_DISALLOWED_RE = /[\s;,\r\n]/;
const FIFTEEN_MINUTES_MS = 15 * 60_000;
const PROFILE_FAILURE_LIMIT = 5;
const DEVICE_FAILURE_LIMIT = 10;

export type SessionRole = "parent" | "child";

export interface DeviceEnrollmentRecord {
  deviceEnrollmentId: string;
  householdId: string;
  revokedAtMs: number | null;
}

export interface SessionRecord {
  sessionId: string;
  tokenHashHex: string;
  csrfToken: string;
  householdId: string;
  deviceEnrollmentId: string;
  role: SessionRole;
  childProfileId: string | null;
  parentUserId: string | null;
  sessionVersion: number;
  expiresAtMs: number;
  revokedAtMs: number | null;
}

export interface PinThrottleRecord {
  scopeKey: string;
  scopeKind: "device_profile" | "device_wide";
  failureCount: number;
  windowStartedAtMs: number;
  lockedUntilMs: number | null;
}

export interface PinThrottleStore {
  getRecord(scopeKey: string): Promise<PinThrottleRecord | null>;
  saveRecord(record: PinThrottleRecord): Promise<void>;
}

export class InMemoryPinThrottleStore implements PinThrottleStore {
  private readonly records = new Map<string, PinThrottleRecord>();

  async getRecord(scopeKey: string): Promise<PinThrottleRecord | null> {
    const found = this.records.get(scopeKey);
    return found ? { ...found } : null;
  }

  async saveRecord(record: PinThrottleRecord): Promise<void> {
    this.records.set(record.scopeKey, { ...record });
  }
}

export interface PinThrottleDecision {
  allowed: boolean;
  lockedUntilMs: number | null;
  reason: "OK" | "RATE_LIMITED_PROFILE" | "RATE_LIMITED_DEVICE" | "THROTTLE_STORE_UNAVAILABLE";
}

/**
 * Fail-closed ED-07 persistent PIN rate limiter:
 * - 5 failures / 15m per (device, childProfile) -> 15m lock
 * - 10 failures / 15m across profiles on same device -> 15m device-wide lock
 * - Store errors fail closed rather than allowing brute force
 */
export class PinThrottleController {
  constructor(
    private readonly store: PinThrottleStore,
    private readonly clock: Clock,
  ) {}

  async checkAndRecordAttempt(params: {
    deviceEnrollmentId: string;
    childProfileId: string;
    pinMatched: boolean;
  }): Promise<PinThrottleDecision> {
    const nowMs = this.clock.nowMs();
    const dpKey = `dp:${params.deviceEnrollmentId}:${params.childProfileId}`;
    const dwKey = `dw:${params.deviceEnrollmentId}`;

    try {
      const dpExisting = await this.store.getRecord(dpKey);
      const dwExisting = await this.store.getRecord(dwKey);

      if (dpExisting?.lockedUntilMs !== null && dpExisting?.lockedUntilMs !== undefined && nowMs < dpExisting.lockedUntilMs) {
        return {
          allowed: false,
          lockedUntilMs: dpExisting.lockedUntilMs,
          reason: "RATE_LIMITED_PROFILE",
        };
      }
      if (dwExisting?.lockedUntilMs !== null && dwExisting?.lockedUntilMs !== undefined && nowMs < dwExisting.lockedUntilMs) {
        return {
          allowed: false,
          lockedUntilMs: dwExisting.lockedUntilMs,
          reason: "RATE_LIMITED_DEVICE",
        };
      }

      if (params.pinMatched) {
        await this.store.saveRecord({
          scopeKey: dpKey,
          scopeKind: "device_profile",
          failureCount: 0,
          windowStartedAtMs: nowMs,
          lockedUntilMs: null,
        });
        return { allowed: true, lockedUntilMs: null, reason: "OK" };
      }

      const dpNext = this.advanceFailureRecord(dpKey, "device_profile", dpExisting, nowMs, PROFILE_FAILURE_LIMIT);
      const dwNext = this.advanceFailureRecord(dwKey, "device_wide", dwExisting, nowMs, DEVICE_FAILURE_LIMIT);
      await this.store.saveRecord(dpNext);
      await this.store.saveRecord(dwNext);

      if (dpNext.lockedUntilMs !== null) {
        return {
          allowed: false,
          lockedUntilMs: dpNext.lockedUntilMs,
          reason: "RATE_LIMITED_PROFILE",
        };
      }
      if (dwNext.lockedUntilMs !== null) {
        return {
          allowed: false,
          lockedUntilMs: dwNext.lockedUntilMs,
          reason: "RATE_LIMITED_DEVICE",
        };
      }

      return { allowed: true, lockedUntilMs: null, reason: "OK" };
    } catch {
      // Fail closed per ED-07 / AC-118
      return {
        allowed: false,
        lockedUntilMs: null,
        reason: "THROTTLE_STORE_UNAVAILABLE",
      };
    }
  }

  private advanceFailureRecord(
    scopeKey: string,
    scopeKind: "device_profile" | "device_wide",
    existing: PinThrottleRecord | null,
    nowMs: number,
    threshold: number,
  ): PinThrottleRecord {
    const expiredWindow =
      existing === null ||
      existing.lockedUntilMs !== null ||
      nowMs - existing.windowStartedAtMs >= FIFTEEN_MINUTES_MS;

    const windowStartedAtMs = expiredWindow ? nowMs : existing.windowStartedAtMs;
    const failureCount = (expiredWindow ? 0 : existing.failureCount) + 1;
    const lockedUntilMs = failureCount >= threshold ? nowMs + FIFTEEN_MINUTES_MS : null;

    return {
      scopeKey,
      scopeKind,
      failureCount,
      windowStartedAtMs,
      lockedUntilMs,
    };
  }
}

export async function sha256Hex(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return bytesToHex(new Uint8Array(digest));
}

export function buildSessionCookie(token: string, maxAgeSec: number): string {
  if (!token || TOKEN_DISALLOWED_RE.test(token)) {
    throw new Error("Invalid session token format");
  }
  if (!Number.isInteger(maxAgeSec) || maxAgeSec < 0) {
    throw new Error(`Invalid Max-Age seconds: ${maxAgeSec}`);
  }
  return `${SESSION_COOKIE_NAME}=${token}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=${maxAgeSec}`;
}

export function parseSessionCookie(cookieHeader: string | null): string | null {
  if (!cookieHeader) {
    return null;
  }
  const parts = cookieHeader.split(";");
  for (const rawPart of parts) {
    const eqIdx = rawPart.indexOf("=");
    if (eqIdx === -1) continue;
    const name = rawPart.slice(0, eqIdx).trim();
    const val = rawPart.slice(eqIdx + 1).trim();
    if (name === SESSION_COOKIE_NAME && val.length > 0) {
      return val;
    }
  }
  return null;
}

export function validateMutationOriginAndCsrf(params: {
  request: Request;
  expectedOrigin: string;
  sessionCsrfToken: string;
}): { ok: boolean; reason?: string } {
  const origin = params.request.headers.get("Origin");
  if (!origin || origin !== params.expectedOrigin) {
    return { ok: false, reason: "ORIGIN_MISMATCH" };
  }
  const csrfHeader = params.request.headers.get("X-CSRF-Token");
  if (!csrfHeader || !timingSafeEqualHex(csrfHeader, params.sessionCsrfToken)) {
    return { ok: false, reason: "CSRF_TOKEN_INVALID" };
  }
  return { ok: true };
}

function generateOpaqueHex(byteLength: number): string {
  const buf = new Uint8Array(byteLength);
  crypto.getRandomValues(buf);
  return bytesToHex(buf);
}

/**
 * Server-side opaque session manager enforcing session_version revocation
 * and instant Parent -> Child privilege downgrade (ED-06, ED-07, AC-003, AC-113, AC-118).
 */
export class SessionManager {
  private readonly devices = new Map<string, DeviceEnrollmentRecord>();
  private readonly deviceSessionVersions = new Map<string, number>();
  private readonly sessionsByHash = new Map<string, SessionRecord>();

  constructor(private readonly clock: Clock) {}

  registerDevice(record: DeviceEnrollmentRecord): void {
    this.devices.set(record.deviceEnrollmentId, { ...record });
    if (!this.deviceSessionVersions.has(record.deviceEnrollmentId)) {
      this.deviceSessionVersions.set(record.deviceEnrollmentId, 1);
    }
  }

  revokeDevice(deviceEnrollmentId: string): void {
    const existing = this.devices.get(deviceEnrollmentId);
    if (!existing) {
      return;
    }
    this.devices.set(deviceEnrollmentId, {
      ...existing,
      revokedAtMs: this.clock.nowMs(),
    });
    const curVer = this.deviceSessionVersions.get(deviceEnrollmentId) ?? 1;
    this.deviceSessionVersions.set(deviceEnrollmentId, curVer + 1);
  }

  getDeviceSessionVersion(deviceEnrollmentId: string): number {
    return this.deviceSessionVersions.get(deviceEnrollmentId) ?? 1;
  }

  async issueParentSession(params: {
    householdId: string;
    deviceEnrollmentId: string;
    parentUserId: string;
    ttlMs?: number;
  }): Promise<{ token: string; session: SessionRecord }> {
    const device = this.devices.get(params.deviceEnrollmentId);
    if (!device || device.revokedAtMs !== null || device.householdId !== params.householdId) {
      throw new Error("Cannot issue session for missing, revoked, or cross-household device");
    }
    const token = generateOpaqueHex(32);
    const csrfToken = generateOpaqueHex(24);
    const tokenHashHex = await sha256Hex(token);
    const sessionVersion = this.getDeviceSessionVersion(params.deviceEnrollmentId);
    const session: SessionRecord = {
      sessionId: generateOpaqueHex(16),
      tokenHashHex,
      csrfToken,
      householdId: params.householdId,
      deviceEnrollmentId: params.deviceEnrollmentId,
      role: "parent",
      childProfileId: null,
      parentUserId: params.parentUserId,
      sessionVersion,
      expiresAtMs: this.clock.nowMs() + (params.ttlMs ?? 12 * 3_600_000),
      revokedAtMs: null,
    };
    this.sessionsByHash.set(tokenHashHex, session);
    return { token, session: { ...session } };
  }

  async verifySessionToken(token: string | null): Promise<SessionRecord | null> {
    if (!token) {
      return null;
    }
    const tokenHashHex = await sha256Hex(token);
    const session = this.sessionsByHash.get(tokenHashHex);
    if (!session) {
      return null;
    }
    if (session.revokedAtMs !== null) {
      return null;
    }
    if (this.clock.nowMs() >= session.expiresAtMs) {
      return null;
    }
    const device = this.devices.get(session.deviceEnrollmentId);
    if (!device || device.revokedAtMs !== null) {
      return null;
    }
    const currentVersion = this.getDeviceSessionVersion(session.deviceEnrollmentId);
    if (session.sessionVersion !== currentVersion) {
      return null;
    }
    return { ...session };
  }

  /**
   * Immediately revoke all parent sessions on the shared device, bump session_version,
   * and issue a fresh child-scoped opaque session (AC-003, AC-113, AC-118).
   */
  async downgradeParentToChild(params: {
    parentToken: string;
    childProfileId: string;
    ttlMs?: number;
  }): Promise<{ childToken: string; childSession: SessionRecord; newSessionVersion: number }> {
    const activeParent = await this.verifySessionToken(params.parentToken);
    if (!activeParent || activeParent.role !== "parent") {
      throw new Error("Valid parent session required to switch to child profile");
    }

    const nowMs = this.clock.nowMs();
    const nextVersion = this.getDeviceSessionVersion(activeParent.deviceEnrollmentId) + 1;
    this.deviceSessionVersions.set(activeParent.deviceEnrollmentId, nextVersion);

    // Revoke every parent session tied to this device across tabs
    for (const [hash, sess] of this.sessionsByHash.entries()) {
      if (
        sess.deviceEnrollmentId === activeParent.deviceEnrollmentId &&
        sess.role === "parent" &&
        sess.revokedAtMs === null
      ) {
        this.sessionsByHash.set(hash, { ...sess, revokedAtMs: nowMs });
      }
    }

    const childToken = generateOpaqueHex(32);
    const csrfToken = generateOpaqueHex(24);
    const childHash = await sha256Hex(childToken);
    const childSession: SessionRecord = {
      sessionId: generateOpaqueHex(16),
      tokenHashHex: childHash,
      csrfToken,
      householdId: activeParent.householdId,
      deviceEnrollmentId: activeParent.deviceEnrollmentId,
      role: "child",
      childProfileId: params.childProfileId,
      parentUserId: null,
      sessionVersion: nextVersion,
      expiresAtMs: nowMs + (params.ttlMs ?? 12 * 3_600_000),
      revokedAtMs: null,
    };
    this.sessionsByHash.set(childHash, childSession);

    return {
      childToken,
      childSession: { ...childSession },
      newSessionVersion: nextVersion,
    };
  }
}
