// Expense description rules (F4.R2). Plain functions, no I/O.

export const EXPENSE_DESCRIPTION_MAX_LENGTH = 100;

// Copy from docs/specs/features/F4-expenses.md, "States & errors".
export const EXPENSE_DESCRIPTION_MESSAGES = {
  empty: 'Enter a description.',
  tooLong: 'Description must be 100 characters or fewer.',
} as const;

export type ExpenseDescriptionResult =
  | { ok: true; description: string }
  | { ok: false; field: 'description'; message: string };

/**
 * Checks an expense description (F4.R2, F4.AC2, F4.AC3).
 * Trims spaces at both ends, then requires 1 to 100 characters.
 * Each Unicode code point counts as one character (same counting as F2.R2 and F3.R2).
 */
export function validateExpenseDescription(raw: string): ExpenseDescriptionResult {
  const description = raw.trim();
  if (description === '') {
    return { ok: false, field: 'description', message: EXPENSE_DESCRIPTION_MESSAGES.empty };
  }
  if ([...description].length > EXPENSE_DESCRIPTION_MAX_LENGTH) {
    return { ok: false, field: 'description', message: EXPENSE_DESCRIPTION_MESSAGES.tooLong };
  }
  return { ok: true, description };
}
