// Suggested payments (F6.R1, F6.R2, F6.R3). Plain function, no I/O.
// Money is whole cents (integers). Suggestions are calculated from the balances each time they are
// read; nothing is stored (F6.R1).

import type { BalancePerson, PersonBalance } from '../balances/calculate.ts';

/** One suggested payment from the person who owes to the person who is owed, in whole cents. */
export interface SuggestedPayment {
  payerId: number;
  receiverId: number;
  amountCents: number;
}

interface OpenBalance {
  personId: number;
  /** Position in the trip order; used to break ties (F6.R3). */
  order: number;
  /** Whole cents still owed (debtors) or still to receive (creditors). Always above zero here. */
  cents: number;
}

/**
 * Picks the entry with the largest amount; on a tie, the one earliest in the trip order (F6.R3).
 * The list must not be empty.
 */
function pickLargest(entries: readonly OpenBalance[]): number {
  let best = 0;
  for (let index = 1; index < entries.length; index += 1) {
    const candidate = entries[index];
    const current = entries[best];
    if (candidate === undefined || current === undefined) {
      continue;
    }
    if (
      candidate.cents > current.cents ||
      (candidate.cents === current.cents && candidate.order < current.order)
    ) {
      best = index;
    }
  }
  return best;
}

/**
 * Suggests the payments that settle the balances (F6.R2, product.md R6). Greedy:
 * the person who owes the most pays the person who is owed the most, for the smaller of the two
 * amounts. Both amounts are reduced and the process repeats until no one owes anything.
 * Ties go to the person earlier in `orderedPeople` (F6.R3). The result is not required to be the
 * fewest possible payments (F6.R2, Decisions log).
 * Balances for people not in `orderedPeople` are ignored. A balance that is not a whole number of
 * cents is a programmer error, so it throws.
 */
export function suggestPayments(
  orderedPeople: readonly BalancePerson[],
  balances: readonly PersonBalance[],
): SuggestedPayment[] {
  const orderById = new Map<number, number>();
  orderedPeople.forEach((person, index) => {
    orderById.set(person.id, index);
  });

  const debtors: OpenBalance[] = [];
  const creditors: OpenBalance[] = [];
  for (const balance of balances) {
    if (!Number.isInteger(balance.balanceCents)) {
      throw new RangeError('balanceCents must be a whole number of cents');
    }
    const order = orderById.get(balance.personId);
    if (order === undefined || balance.balanceCents === 0) {
      continue;
    }
    if (balance.balanceCents < 0) {
      debtors.push({ personId: balance.personId, order, cents: -balance.balanceCents });
    } else {
      creditors.push({ personId: balance.personId, order, cents: balance.balanceCents });
    }
  }

  const suggestions: SuggestedPayment[] = [];
  while (debtors.length > 0 && creditors.length > 0) {
    const debtorIndex = pickLargest(debtors);
    const creditorIndex = pickLargest(creditors);
    const debtor = debtors[debtorIndex];
    const creditor = creditors[creditorIndex];
    if (debtor === undefined || creditor === undefined) {
      break;
    }
    const amountCents = Math.min(debtor.cents, creditor.cents);
    suggestions.push({
      payerId: debtor.personId,
      receiverId: creditor.personId,
      amountCents,
    });

    debtor.cents -= amountCents;
    creditor.cents -= amountCents;
    if (debtor.cents === 0) {
      debtors.splice(debtorIndex, 1);
    }
    if (creditor.cents === 0) {
      creditors.splice(creditorIndex, 1);
    }
  }

  return suggestions;
}
