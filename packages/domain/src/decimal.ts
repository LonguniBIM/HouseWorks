/**
 * Exact 6-decimal scaled integer (MicroPoints, 10^-6) and exact BigInt Rational arithmetic.
 * Zero IEEE-754 floating-point drift in awards, baselines, or level thresholds (ED-03, AC-121).
 */

export type MicroPoints = bigint;

export const MICRO_SCALE = 1_000_000n;
const TWO_DECIMAL_SCALE = 10_000n;
const INPUT_PATTERN = /^\d+(?:\.(\d+))?$/;

export interface Rational {
  readonly num: bigint;
  readonly den: bigint;
}

export function absBigInt(value: bigint): bigint {
  return value < 0n ? -value : value;
}

export function gcdBigInt(a: bigint, b: bigint): bigint {
  let x = absBigInt(a);
  let y = absBigInt(b);
  while (y !== 0n) {
    const rem = x % y;
    x = y;
    y = rem;
  }
  return x === 0n ? 1n : x;
}

/**
 * Parse a configurable base-point or multiplier input with at most 2 fractional digits
 * into exact 10^-6 MicroPoints (ED-03, AC-052).
 */
export function parseTwoDecimalInput(
  value: string | number,
  options: { allowZero: boolean; label?: string },
): MicroPoints {
  const label = options.label ?? "value";
  let raw: string;

  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new Error(`${label} must be a finite number`);
    }
    if (value < 0) {
      throw new Error(`${label} must be non-negative`);
    }
    raw = value.toString();
    if (raw.includes("e") || raw.includes("E")) {
      throw new Error(`${label} scientific notation is unsupported; pass fixed decimal string`);
    }
  } else if (typeof value === "string") {
    raw = value.trim();
  } else {
    throw new Error(`${label} must be a string or finite number`);
  }

  const match = INPUT_PATTERN.exec(raw);
  if (!match) {
    throw new Error(`${label} must be a non-negative decimal string, got '${raw}'`);
  }

  const parts = raw.split(".");
  const wholePart = parts[0] ?? "0";
  const fracPart = parts[1] ?? "";
  if (fracPart.length > 2) {
    throw new Error(`${label} supports at most 2 fractional digits (ED-03), got '${raw}'`);
  }

  const paddedFrac = fracPart.padEnd(2, "0");
  const cents = BigInt(wholePart) * 100n + BigInt(paddedFrac);
  const micro = cents * TWO_DECIMAL_SCALE;

  if (!options.allowZero && micro === 0n) {
    throw new Error(`${label} must be strictly positive (> 0)`);
  }
  return micro;
}

/**
 * Multiply two MicroPoints values and divide by 10^6, failing closed if any remainder exists.
 */
export function multiplyMicroExact(aMicro: MicroPoints, bMicro: MicroPoints): MicroPoints {
  const product = aMicro * bMicro;
  if (product % MICRO_SCALE !== 0n) {
    throw new Error(
      `Non-exact MicroPoints multiplication encountered (${aMicro.toString()} * ${bMicro.toString()})`,
    );
  }
  return product / MICRO_SCALE;
}

/**
 * Format exact 10^-6 MicroPoints as decimal string, stripping redundant trailing zeroes (ED-03).
 */
export function formatMicroPoints(micro: MicroPoints): string {
  const sign = micro < 0n ? "-" : "";
  const absVal = absBigInt(micro);
  const whole = absVal / MICRO_SCALE;
  const frac = absVal % MICRO_SCALE;
  if (frac === 0n) {
    return `${sign}${whole.toString()}`;
  }
  const fracStr = frac.toString().padStart(6, "0").replace(/0+$/, "");
  return `${sign}${whole.toString()}.${fracStr}`;
}

export function rational(num: bigint, den: bigint = 1n): Rational {
  if (den === 0n) {
    throw new Error("Rational denominator cannot be zero");
  }
  let n = num;
  let d = den;
  if (d < 0n) {
    n = -n;
    d = -d;
  }
  if (n === 0n) {
    return { num: 0n, den: 1n };
  }
  const divisor = gcdBigInt(n, d);
  return { num: n / divisor, den: d / divisor };
}

export const RATIONAL_ZERO: Rational = { num: 0n, den: 1n };
export const RATIONAL_ONE: Rational = { num: 1n, den: 1n };

export function addRational(a: Rational, b: Rational): Rational {
  return rational(a.num * b.den + b.num * a.den, a.den * b.den);
}

export function subRational(a: Rational, b: Rational): Rational {
  return rational(a.num * b.den - b.num * a.den, a.den * b.den);
}

export function mulRational(a: Rational, b: Rational): Rational {
  return rational(a.num * b.num, a.den * b.den);
}

export function divRational(a: Rational, b: Rational): Rational {
  if (b.num === 0n) {
    throw new Error("Division by zero rational");
  }
  return rational(a.num * b.den, a.den * b.num);
}

export function compareRational(a: Rational, b: Rational): -1 | 0 | 1 {
  const lhs = a.num * b.den;
  const rhs = b.num * a.den;
  if (lhs < rhs) return -1;
  if (lhs > rhs) return 1;
  return 0;
}

export function floorRational(r: Rational): bigint {
  if (r.num >= 0n) {
    return r.num / r.den;
  }
  const absFloor = (-r.num) / r.den;
  return (-r.num) % r.den === 0n ? -absFloor : -(absFloor + 1n);
}

/**
 * Display-only 2-decimal formatter (half-up rounding). Never use for level/threshold comparisons (ED-03).
 */
export function formatRationalTwoDecimals(r: Rational): string {
  const sign = r.num < 0n ? "-" : "";
  const absNum = absBigInt(r.num);
  const scaledTimes2 = absNum * 200n;
  const quotient = scaledTimes2 / r.den;
  const rem = scaledTimes2 % r.den;
  // Half-up: round up when 2 * remainder >= denominator -> (absNum * 100 / den) fractional half
  const scaled100 = absNum * 100n;
  const baseCents = scaled100 / r.den;
  const rem100 = scaled100 % r.den;
  const roundedCents = rem100 * 2n >= r.den ? baseCents + 1n : baseCents;
  void quotient;
  void rem;

  const whole = roundedCents / 100n;
  const frac = (roundedCents % 100n).toString().padStart(2, "0");
  return `${sign}${whole.toString()}.${frac}`;
}
