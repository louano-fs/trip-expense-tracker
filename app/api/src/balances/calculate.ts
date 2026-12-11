// Balance calculation and total check (F5.R1, F5.R3, F5.R4, F5.R5). Plain functions, no I/O.
// Money is whole cents (integers). Balances are calculated from the expenses each time they are read;
// nothing is stored (F5.R7).

/** A person on the trip, passed in the order they were added (F3.R4, F5.R5). */
export interface BalancePerson {
  id: number;
}

/** One person's share of an expense, in whole cents (F4.R7). */
export interface BalanceShare {
  personId: number;
  shareCents: number;
}

/** An expense as the balance needs it: who paid, how much, and the shares. */
export interface BalanceExpense {
  payerId: number;
  /** Whole cents. */
  amountCents: number;
  shares: readonly BalanceShare[];
}

/** A recorded payment as the balance needs it: payer, receiver and amount in whole cents (F6.R7). */
export interface BalancePayment {
  payerId: number;
  receiverId: number;
  /** Whole cents. */
  amountCents: number;
}

/** One person's balance in whole cents. Negative means the person owes (F5.R2). */
export interface PersonBalance {
  personId: number;
  balanceCents: number;
}

/**
 * Calculates each person's balance (F5.R1): what they paid for the expenses minus their shares.
 * A payer with no share keeps the full amount paid (F5.AC3). A share or payment for someone not in
 * `orderedPeople` is ignored; the expense service already rejects such shares (F4.T3), so this
 * function does not guess. Rows come back in the order of `orderedPeople` (F5.R5).
 * Each recorded payment adds its amount to the payer and subtracts it from the receiver (F6.R7),
 * so the total stays at 0.
 * Amounts that are not whole cents are programmer errors, so they throw.
 */
export function calculateBalances(
  orderedPeople: readonly BalancePerson[],
  expenses: readonly BalanceExpense[],
  payments: readonly BalancePayment[] = [],
): PersonBalance[] {
  const balances = new Map<number, number>();
  for (const person of orderedPeople) {
    balances.set(person.id, 0);
  }

  const addCents = (personId: number, deltaCents: number): void => {
    const current = balances.get(personId);
    if (current === undefined) {
      return;
    }
    balances.set(personId, current + deltaCents);
  };

  for (const expense of expenses) {
    if (!Number.isInteger(expense.amountCents)) {
      throw new RangeError('amountCents must be a whole number of cents');
    }
    addCents(expense.payerId, expense.amountCents);
    for (const share of expense.shares) {
      if (!Number.isInteger(share.shareCents)) {
        throw new RangeError('shareCents must be a whole number of cents');
      }
      addCents(share.personId, -share.shareCents);
    }
  }

  for (const payment of payments) {
    if (!Number.isInteger(payment.amountCents)) {
      throw new RangeError('amountCents must be a whole number of cents');
    }
    addCents(payment.payerId, payment.amountCents);
    addCents(payment.receiverId, -payment.amountCents);
  }

  return orderedPeople.map((person) => ({
    personId: person.id,
    balanceCents: balances.get(person.id) ?? 0,
  }));
}

/**
 * Checks that the balances add up to exactly 0 (F5.R4, F5.AC4). Integer sum, no rounding.
 * Returns false when they do not; the caller then fails the request and shows no balances.
 */
export function checkTotalIsZero(balances: readonly PersonBalance[]): boolean {
  let totalCents = 0;
  for (const balance of balances) {
    totalCents += balance.balanceCents;
  }
  return totalCents === 0;
}
