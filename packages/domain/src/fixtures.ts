/**
 * Deterministic synthetic test fixtures for S0 Part B / Phase 1 local spikes.
 * Strictly separated from real family setup data (D02/ED-01 setup register).
 */

export interface SyntheticHouseholdFixture {
  readonly isSyntheticFixture: true;
  readonly householdId: string;
  readonly label: string;
  readonly ianaTimezone: string;
  readonly note: string;
}

export interface SyntheticChildProfileFixture {
  readonly isSyntheticFixture: true;
  readonly childProfileId: string;
  readonly householdId: string;
  readonly displayName: string;
  readonly avatarKey: string;
  readonly targetDeviceClass: "ipad" | "iphone";
  readonly syntheticParticipationStartDate: string;
}

export interface SyntheticMediaMetadataFixture {
  readonly isSyntheticMedia: true;
  readonly objectId: string;
  readonly stage: "BEFORE" | "AFTER" | "REDO";
  readonly mimeType: "image/jpeg" | "image/heic";
  readonly byteSize: number;
  readonly widthPx: number;
  readonly heightPx: number;
  readonly sha256Hex: string;
}

export const SYNTHETIC_BASELINE_EPOCH_MS = Date.UTC(2026, 8, 15, 1, 0, 0, 0);

export const SYNTHETIC_HOUSEHOLD: SyntheticHouseholdFixture = {
  isSyntheticFixture: true,
  householdId: "00000000-0000-4000-8000-000000000101",
  label: "Synthetic Fixture Household",
  ianaTimezone: "America/New_York",
  note: "Synthetic non-production fixture; uses non-UTC zone to detect accidental host-midnight drift.",
};

export const SYNTHETIC_CHILD_PROFILES: readonly [
  SyntheticChildProfileFixture,
  SyntheticChildProfileFixture,
] = [
  {
    isSyntheticFixture: true,
    childProfileId: "00000000-0000-4000-8000-000000000201",
    householdId: SYNTHETIC_HOUSEHOLD.householdId,
    displayName: "Synthetic Child Six",
    avatarKey: "avatar-synth-bear",
    targetDeviceClass: "ipad",
    syntheticParticipationStartDate: "2026-09-01",
  },
  {
    isSyntheticFixture: true,
    childProfileId: "00000000-0000-4000-8000-000000000202",
    householdId: SYNTHETIC_HOUSEHOLD.householdId,
    displayName: "Synthetic Child Ten",
    avatarKey: "avatar-synth-owl",
    targetDeviceClass: "iphone",
    syntheticParticipationStartDate: "2026-09-01",
  },
] as const;

export const SYNTHETIC_MEDIA_FIXTURES: readonly SyntheticMediaMetadataFixture[] = [
  {
    isSyntheticMedia: true,
    objectId: "synth-before-001",
    stage: "BEFORE",
    mimeType: "image/jpeg",
    byteSize: 245_760,
    widthPx: 1280,
    heightPx: 960,
    sha256Hex: "a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90",
  },
  {
    isSyntheticMedia: true,
    objectId: "synth-after-001",
    stage: "AFTER",
    mimeType: "image/jpeg",
    byteSize: 262_144,
    widthPx: 1280,
    heightPx: 960,
    sha256Hex: "f0e1d2c3b4a5968778695a4b3c2d1e0ff0e1d2c3b4a5968778695a4b3c2d1e0f",
  },
] as const;
