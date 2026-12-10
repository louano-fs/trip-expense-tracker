// Response shape for one balance row (F5.R11). Only the person's ID and name, and the balance in whole
// cents. Never owner_id or data about other users.

import type { PersonBalance } from './calculate.ts';

/** One balance row as sent to the browser (F5.R11). */
export interface BalanceView {
  person: { id: number; name: string };
  /** Whole cents. Negative means the person owes (F5.R2). */
  balanceCents: number;
}

/** Builds the response row. Throws if the balance is not a whole number of cents (F5.R3, F5.AC11). */
export function balanceView(
  row: PersonBalance,
  person: { id: number; name: string },
): BalanceView {
  if (!Number.isInteger(row.balanceCents)) {
    throw new RangeError('balanceCents must be a whole number of cents');
  }
  return {
    person: { id: person.id, name: person.name },
    balanceCents: row.balanceCents,
  };
}
