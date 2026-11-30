/**
 * SPK-01 Local WebCrypto PIN CPU benchmark and peppered digest helpers.
 * Measures Worker-runtime PBKDF2-HMAC-SHA256 vs HMAC-SHA256(PIN, CHILD_PIN_PEPPER)
 * against the Cloudflare Free 10 ms CPU budget (R12, F-02, ARCH-003).
 */

const PIN_PATTERN = /^\d{4}$/;

export interface PinBenchmarkStats {
  algorithm: string;
  iterations: number;
  runs: number;
  minMs: number;
  p50Ms: number;
  p95Ms: number;
  maxMs: number;
}

export function assertValidFourDigitPin(pin: string): void {
  if (!PIN_PATTERN.test(pin)) {
    // Never include the PIN value in errors or logs (SEC-001)
    throw new Error("Child PIN must be exactly 4 ASCII digits");
  }
}

export function bytesToHex(bytes: Uint8Array): string {
  let out = "";
  for (const byte of bytes) {
    out += byte.toString(16).padStart(2, "0");
  }
  return out;
}

export function timingSafeEqualHex(aHex: string, bHex: string): boolean {
  if (aHex.length !== bHex.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < aHex.length; i += 1) {
    diff |= aHex.charCodeAt(i) ^ bHex.charCodeAt(i);
  }
  return diff === 0;
}

/**
 * Compute Worker-side fast HMAC-SHA256(PIN, CHILD_PIN_PEPPER) digest before
 * delegating slow verification (pgcrypto bcrypt) to trusted Postgres (SPK-01).
 */
export async function computePepperedPinDigest(pin: string, pepper: string): Promise<string> {
  assertValidFourDigitPin(pin);
  if (!pepper || pepper.length < 16) {
    throw new Error("CHILD_PIN_PEPPER must be configured with at least 16 characters");
  }
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(pepper),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, encoder.encode(pin));
  return bytesToHex(new Uint8Array(sig));
}

export async function derivePbkdf2Sha256Hex(
  pin: string,
  saltUtf8: string,
  iterations: number,
): Promise<string> {
  assertValidFourDigitPin(pin);
  if (!Number.isInteger(iterations) || iterations < 1) {
    throw new Error(`iterations must be positive integer, got ${iterations}`);
  }
  const encoder = new TextEncoder();
  const baseKey = await crypto.subtle.importKey(
    "raw",
    encoder.encode(pin),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      salt: encoder.encode(saltUtf8),
      iterations,
      hash: "SHA-256",
    },
    baseKey,
    256,
  );
  return bytesToHex(new Uint8Array(bits));
}

function summarizeTimings(
  algorithm: string,
  iterations: number,
  samples: readonly number[],
): PinBenchmarkStats {
  const sorted = [...samples].sort((a, b) => a - b);
  const p50Idx = Math.min(sorted.length - 1, Math.floor(sorted.length * 0.5));
  const p95Idx = Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95));
  return {
    algorithm,
    iterations,
    runs: sorted.length,
    minMs: sorted[0] ?? 0,
    p50Ms: sorted[p50Idx] ?? 0,
    p95Ms: sorted[p95Idx] ?? 0,
    maxMs: sorted[sorted.length - 1] ?? 0,
  };
}

export async function runPinHashBenchmark(options?: {
  pbkdf2Iterations?: readonly number[];
  runs?: number;
}): Promise<PinBenchmarkStats[]> {
  const runs = options?.runs ?? 7;
  const iterationList = options?.pbkdf2Iterations ?? [10_000, 50_000, 100_000];
  const results: PinBenchmarkStats[] = [];

  // Warmup + measure Worker-side HMAC-SHA256(PIN, CHILD_PIN_PEPPER)
  await computePepperedPinDigest("0426", "synthetic-nonprod-pepper-32bytes-ok");
  const hmacSamples: number[] = [];
  for (let i = 0; i < runs; i += 1) {
    const t0 = performance.now();
    await computePepperedPinDigest("0426", "synthetic-nonprod-pepper-32bytes-ok");
    hmacSamples.push(performance.now() - t0);
  }
  results.push(summarizeTimings("HMAC-SHA256(pepper)", 1, hmacSamples));

  for (const iterations of iterationList) {
    const samples: number[] = [];
    for (let i = 0; i < runs; i += 1) {
      const t0 = performance.now();
      await derivePbkdf2Sha256Hex("0426", "synthetic-salt-value", iterations);
      samples.push(performance.now() - t0);
    }
    results.push(summarizeTimings("PBKDF2-HMAC-SHA256", iterations, samples));
  }

  return results;
}
