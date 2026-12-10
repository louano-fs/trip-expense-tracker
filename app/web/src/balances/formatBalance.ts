// Turns a person's balance into the kind of row and the amount it shows (F5.R2). Money is whole
// cents; the amount is formatted with formatCents from F4, always with Math.abs, because that
// formatter gets negative values wrong. The words ("is owed", "owes", "Settled up") are in copy.ts.

import { formatCents } from '../expenses/expenseInput';

export type BalanceKind = 'owed' | 'owes' | 'settled';

export interface BalanceDisplay {
  kind: BalanceKind;
  /** The amount with two decimals, always positive, for example "50.00". */
  amount: string;
}

/**
 * Positive balance: owed. Negative balance: owes, with the amount as a positive number.
 * Zero: settled, with 0.00 (F5.R2, F5.AC1, F5.AC2).
 */
export function formatBalance(balanceCents: number): BalanceDisplay {
  if (balanceCents > 0) {
    return { kind: 'owed', amount: formatCents(Math.abs(balanceCents)) };
  }
  if (balanceCents < 0) {
    return { kind: 'owes', amount: formatCents(Math.abs(balanceCents)) };
  }
  return { kind: 'settled', amount: formatCents(0) };
}
