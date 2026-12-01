/**
 * Fractional-index ordering keys. A key between two neighbours is computed
 * without touching any other row, so a move rewrites exactly one `sort_key`.
 *
 * Keys are strings over a base-62 alphabet compared with plain string
 * comparison (byte order matches digit order) and never end in the zero
 * digit, which is what guarantees a key always exists between two others.
 * Adapted from the midpoint algorithm of the `fractional-indexing` package.
 */

const DIGITS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";

function midpoint(a: string, b: string | null): string {
  if (b !== null && a >= b) {
    throw new Error(`sort-key: ${a} >= ${b}`);
  }
  if (b !== null) {
    let n = 0;
    while ((a[n] ?? "0") === b[n]) {
      n++;
    }
    if (n > 0) {
      return b.slice(0, n) + midpoint(a.slice(n), b.slice(n));
    }
  }
  const digitA = a ? DIGITS.indexOf(a[0]!) : 0;
  const digitB = b !== null ? DIGITS.indexOf(b[0]!) : DIGITS.length;
  if (digitB - digitA > 1) {
    return DIGITS[Math.round(0.5 * (digitA + digitB))]!;
  }
  if (b !== null && b.length > 1) {
    return b.slice(0, 1);
  }
  return DIGITS[digitA]! + midpoint(a.slice(1), null);
}

/**
 * A key strictly between `before` and `after`. `null` means "no neighbour on
 * that side" (start or end of the list).
 */
export function keyBetween(
  before: string | null | undefined,
  after: string | null | undefined,
): string {
  return midpoint(before ?? "", after ?? null);
}

/** `count` increasing keys after `before` (used when appending a batch). */
export function keysAfter(before: string | null, count: number): string[] {
  const keys: string[] = [];
  let prev = before;
  for (let i = 0; i < count; i++) {
    prev = keyBetween(prev, null);
    keys.push(prev);
  }
  return keys;
}
