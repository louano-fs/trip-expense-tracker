// Balance read service (F5.R4, F5.R5, F5.R6, F5.R7). Plain functions that take stores and a logger,
// so tests need no database. Nothing is stored; balances are calculated on each read (F5.R7).

import { ownsTrip } from '../auth/guards.ts';
import { createLogger } from '../logger.ts';
import type { PersonStore, StoredPerson } from '../people/store.ts';
import { sortPeopleInOrder } from '../people/views.ts';
import type { ExpenseStore } from '../expenses/store.ts';
import type { PaymentStore } from '../settle-up/store.ts';
import type { TripStore } from '../trips/store.ts';
import { calculateBalances, checkTotalIsZero, type PersonBalance } from './calculate.ts';

/** Thrown when the balances do not add up to exactly 0 (F5.R4, F5.AC4). Reaches the error handler as a 500. */
export class BalanceTotalError extends Error {
  constructor(totalCents: number) {
    super(`balances do not add up to zero (total ${totalCents} cents)`);
    this.name = 'BalanceTotalError';
  }
}

/** The logger method the service uses. The project logger satisfies this. */
export interface BalanceLogger {
  error(obj: object, msg: string): void;
}

/** One row of the result: the calculated balance and the person it belongs to, in trip order (F5.R5). */
export interface BalanceEntry {
  row: PersonBalance;
  person: StoredPerson;
}

export type GetBalancesResult =
  | { ok: true; balances: BalanceEntry[]; totalCents: 0; expenseCount: number }
  | { ok: false; reason: 'not-found' };

export interface BalanceDeps {
  tripStore: Pick<TripStore, 'findTrip'>;
  peopleStore: Pick<PersonStore, 'listPeopleByTrip'>;
  expenseStore: Pick<ExpenseStore, 'listExpensesByTrip'>;
  /** Recorded payments count in the balances (F6.R7). */
  paymentStore: Pick<PaymentStore, 'listPaymentsByTrip'>;
  logger?: BalanceLogger;
}

const defaultLogger: BalanceLogger = createLogger();

/**
 * Returns the balances of a trip the user owns (F5.R1, F5.R4 to F5.R7). Ownership is checked first, so
 * a missing or another user's trip returns 'not-found' and no people or expenses are read (F5.AC10).
 * If the total is not zero, the balances are not returned; the error is logged with the trip ID and
 * the total only, never names (F5.R4).
 */
export function getBalances(
  input: { ownerId: number; tripId: number },
  deps: BalanceDeps,
): GetBalancesResult {
  const trip = deps.tripStore.findTrip(input.tripId, input.ownerId);
  if (ownsTrip(trip, input.ownerId) !== 'ok') {
    return { ok: false, reason: 'not-found' };
  }

  const people = sortPeopleInOrder(deps.peopleStore.listPeopleByTrip(input.tripId, input.ownerId));
  const expenses = deps.expenseStore.listExpensesByTrip(input.tripId, input.ownerId);
  const payments = deps.paymentStore.listPaymentsByTrip(input.tripId, input.ownerId);
  const rows = calculateBalances(people, expenses, payments);

  if (!checkTotalIsZero(rows)) {
    const totalCents = rows.reduce((sum, row) => sum + row.balanceCents, 0);
    (deps.logger ?? defaultLogger).error(
      { tripId: input.tripId, totalCents },
      'Balance total is not zero',
    );
    throw new BalanceTotalError(totalCents);
  }

  // calculateBalances returns one row per person, in the same order as `people`.
  const balances = rows.map((row, index) => ({ row, person: people[index] }));
  return { ok: true, balances, totalCents: 0, expenseCount: expenses.length };
}
