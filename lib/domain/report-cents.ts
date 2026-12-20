// Exact integer arithmetic for the app's own Clover reports. No financial policy changes.
export function requireCents(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) throw new RangeError('Invalid or unsafe cent amount.');
  return value;
}

export function optionalCents(value: unknown): number {
  return value == null ? 0 : requireCents(value);
}

/** Sum as integers before converting back to a representable number. */
export function sumCents(...values: number[]): number {
  let total = 0n;
  for (const value of values) total += BigInt(requireCents(value));
  return requireCents(Number(total));
}

/** Round an exact rational to the nearest integer; ties toward positive infinity (Math.round). */
export function roundRatio(numerator: bigint, denominator: bigint): number {
  if (denominator <= 0n) throw new RangeError('Invalid tax rate denominator.');
  let quotient = numerator / denominator;
  const remainder = numerator % denominator;
  if (remainder >= 0n && remainder * 2n >= denominator) quotient++;
  if (remainder < 0n && -remainder * 2n > denominator) quotient--;
  return requireCents(Number(quotient));
}

/** Decimal dollars without floating-point division or rounding. */
export function decimalCents(value: number): string {
  const cents = BigInt(requireCents(value));
  const absolute = cents < 0n ? -cents : cents;
  return (cents < 0n ? '-' : '') + String(absolute / 100n) + '.' + String(absolute % 100n).padStart(2, '0');
}
