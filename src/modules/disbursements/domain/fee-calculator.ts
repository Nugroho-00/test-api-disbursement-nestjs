/**
 * Admin fee calculation — isolated as a pure function so it is trivially
 * unit-testable and free of I/O.
 *
 * Rule: a flat 0.5% of the transfer amount, rounded to the nearest rupiah,
 * with an optional minimum floor. This matches the aggregate example in the
 * spec (142,500,000 * 0.5% = 712,500).
 */
export const ADMIN_FEE_RATE = 0.005; // 0.5%
export const ADMIN_FEE_MIN = 0n; // no floor by default

export function calculateAdminFee(
  amount: bigint,
  rate: number = ADMIN_FEE_RATE,
  minFee: bigint = ADMIN_FEE_MIN,
): bigint {
  if (amount <= 0n) {
    throw new Error('amount must be positive');
  }
  // Compute with integer-safe rounding: round(amount * rate).
  // rate is expressed in basis-point precision (0.005 -> 5 / 1000).
  const numerator = amount * BigInt(Math.round(rate * 1_000_000));
  const denominator = 1_000_000n;
  const rounded = roundDiv(numerator, denominator);
  return rounded > minFee ? rounded : minFee;
}

/** Rounds a BigInt division to the nearest integer (half-up). */
function roundDiv(numerator: bigint, denominator: bigint): bigint {
  const quotient = numerator / denominator;
  const remainder = numerator % denominator;
  return remainder * 2n >= denominator ? quotient + 1n : quotient;
}
