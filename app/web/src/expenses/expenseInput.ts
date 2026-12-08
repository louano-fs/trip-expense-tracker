// Checks for the Add expense form (F4.R2, F4.R3, F4.R5), for instant feedback. The server
// stays authoritative. These rules mirror app/api/src/expenses/validation.ts and money.ts
// (F4.T1); the web app cannot import from the API folder, so the same rules live here, as
// personName.ts does for F3. Money is whole cents (integers); text is parsed, never parseFloat.

import { copy } from '../copy';

export const EXPENSE_DESCRIPTION_MAX_LENGTH = 100;

export type FieldCheck<T> = { ok: true; value: T } | { ok: false; message: string };

/**
 * Checks an expense description (F4.R2, F4.AC2, F4.AC3). Trims spaces at both ends, then
 * requires 1 to 100 characters. Each Unicode code point counts as one character.
 */
export function checkDescription(raw: string): FieldCheck<string> {
  const description = raw.trim();
  if (description === '') {
    return { ok: false, message: copy.expenseDescriptionEmpty };
  }
  if ([...description].length > EXPENSE_DESCRIPTION_MAX_LENGTH) {
    return { ok: false, message: copy.expenseDescriptionTooLong };
  }
  return { ok: true, value: description };
}

// Digits, optional minus sign, optional decimal part of digits. No commas, spaces or other text.
const AMOUNT_PATTERN = /^(-?)(\d*)(?:\.(\d+))?$/;

/**
 * Checks a typed amount and returns whole cents (F4.R3, F4.AC4). At most 2 decimal places,
 * never rounded. Must be more than zero and not above Number.MAX_SAFE_INTEGER cents.
 */
export function checkAmount(raw: string): FieldCheck<number> {
  const text = raw.trim();
  if (text === '') {
    return { ok: false, message: copy.expenseAmountEmpty };
  }
  const match = AMOUNT_PATTERN.exec(text);
  if (!match) {
    return { ok: false, message: copy.expenseAmountFormat };
  }
  const [, sign = '', wholePart = '', fractionPart = ''] = match;
  if (wholePart === '' && fractionPart === '') {
    return { ok: false, message: copy.expenseAmountFormat };
  }
  if (fractionPart.length > 2) {
    return { ok: false, message: copy.expenseAmountFormat };
  }
  // BigInt keeps the arithmetic exact for long inputs; the result is checked against the safe limit.
  const cents =
    BigInt(wholePart === '' ? '0' : wholePart) * 100n + BigInt(fractionPart.padEnd(2, '0'));
  if (sign === '-' || cents <= 0n) {
    return { ok: false, message: copy.expenseAmountNotPositive };
  }
  if (cents > BigInt(Number.MAX_SAFE_INTEGER)) {
    return { ok: false, message: copy.expenseAmountTooLarge };
  }
  return { ok: true, value: Number(cents) };
}

/**
 * Checks the Shared by boxes (F4.R5, F4.AC7). At least one person must stay checked.
 * Returns the checked person IDs in the order given.
 */
export function checkSharers(checkedIds: readonly number[]): FieldCheck<number[]> {
  if (checkedIds.length === 0) {
    return { ok: false, message: copy.expenseSharersEmpty };
  }
  return { ok: true, value: [...checkedIds] };
}

/** Formats whole cents for display with two decimals (for example 1250 gives "12.50"). */
export function formatCents(cents: number): string {
  const whole = Math.floor(cents / 100);
  const fraction = String(cents % 100).padStart(2, '0');
  return `${whole}.${fraction}`;
}
