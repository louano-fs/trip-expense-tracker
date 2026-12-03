// Expense amount parsing and equal split (F4.R3, F4.R7). Plain functions, no I/O.
// Money is whole cents (integers) everywhere. No floats: amounts are parsed from text.

// Copy from docs/specs/features/F4-expenses.md, "States & errors".
export const AMOUNT_MESSAGES = {
  empty: 'Enter an amount.',
  format: 'Enter an amount like 12 or 12.50, without commas.',
  notPositive: 'Amount must be more than zero.',
  tooLarge: 'Amount is too large.',
} as const;

export type AmountResult =
  | { ok: true; cents: number }
  | { ok: false; field: 'amount'; message: string };

// Digits, optional minus sign, optional decimal part of digits. No commas, no spaces, no other text.
const AMOUNT_PATTERN = /^(-?)(\d*)(?:\.(\d+))?$/;

/**
 * Parses a typed decimal amount into whole cents (F4.R3, F4.AC4).
 * Trims spaces, allows at most 2 decimal places (never rounds), and converts with string logic,
 * never parseFloat. The result must be greater than zero and not above Number.MAX_SAFE_INTEGER cents.
 */
export function parseAmountToCents(raw: string): AmountResult {
  const text = raw.trim();
  if (text === '') {
    return { ok: false, field: 'amount', message: AMOUNT_MESSAGES.empty };
  }
  const match = AMOUNT_PATTERN.exec(text);
  if (!match) {
    return { ok: false, field: 'amount', message: AMOUNT_MESSAGES.format };
  }
  const [, sign = '', wholePart = '', fractionPart = ''] = match;
  if (wholePart === '' && fractionPart === '') {
    return { ok: false, field: 'amount', message: AMOUNT_MESSAGES.format };
  }
  if (fractionPart.length > 2) {
    return { ok: false, field: 'amount', message: AMOUNT_MESSAGES.format };
  }

  // BigInt keeps the arithmetic exact for long inputs; the result is checked against the safe limit.
  const cents =
    BigInt(wholePart === '' ? '0' : wholePart) * 100n +
    BigInt(fractionPart.padEnd(2, '0'));
  if (sign === '-' || cents <= 0n) {
    return { ok: false, field: 'amount', message: AMOUNT_MESSAGES.notPositive };
  }
  if (cents > BigInt(Number.MAX_SAFE_INTEGER)) {
    return { ok: false, field: 'amount', message: AMOUNT_MESSAGES.tooLarge };
  }
  return { ok: true, cents: Number(cents) };
}

/**
 * Splits whole cents equally between participants (F4.R7, F4.AC5, F4.AC6).
 * Each share is the floor of cents / count. The leftover cents go one each to the first entries,
 * in the order given (the order the people were added to the trip).
 * The shares always add up to exactly cents. Bad inputs are programmer errors, so they throw.
 */
export function splitEqually(cents: number, count: number): number[] {
  if (!Number.isInteger(cents) || cents < 0) {
    throw new RangeError('cents must be a whole number of zero or more');
  }
  if (!Number.isInteger(count) || count < 1) {
    throw new RangeError('count must be a whole number of one or more');
  }
  const base = Math.floor(cents / count);
  const leftover = cents % count;
  return Array.from({ length: count }, (_, index) => (index < leftover ? base + 1 : base));
}
