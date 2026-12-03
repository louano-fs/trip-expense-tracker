// Expense rules: add, list and delete (F4.R1, F4.R4 to F4.R10, F4.R13, F4.R14). Plain functions that
// take a store and a clock, so tests need no database.

import { ownsTrip } from '../auth/guards.ts';
import type { Clock } from '../auth/sessions.ts';
import type { PersonStore, StoredPerson } from '../people/store.ts';
import { sortPeopleInOrder } from '../people/views.ts';
import type { TripStore } from '../trips/store.ts';
import { parseAmountToCents, splitEqually } from './money.ts';
import type { ExpenseStore, StoredExpense } from './store.ts';
import { validateExpenseDescription } from './validation.ts';
import { expenseView, type ExpensePersonView, type ExpenseView } from './views.ts';

// Copy from docs/specs/features/F4-expenses.md, "States & errors".
export const PAYER_REQUIRED_MESSAGE = 'Choose who paid.';
export const PARTICIPANTS_REQUIRED_MESSAGE = 'Choose at least one person to share this.';
export const PERSON_NOT_ON_TRIP_MESSAGE =
  'One of these people is no longer on this trip. Check the list and try again.';

export type ExpenseField = 'description' | 'amount' | 'payerId' | 'participantIds';

export type AddExpenseResult =
  | { ok: true; expense: ExpenseView }
  | { ok: false; reason: 'not-found' }
  | { ok: false; status: 400; field: ExpenseField; message: string };

export type ListExpensesResult =
  | { ok: true; expenses: ExpenseView[] }
  | { ok: false; reason: 'not-found' };

export type DeleteExpenseResult = { ok: true } | { ok: false; reason: 'not-found' };

export interface ExpenseDeps {
  store: ExpenseStore;
  personStore: Pick<PersonStore, 'listPeopleByTrip'>;
  tripStore: Pick<TripStore, 'findTrip'>;
  clock: Clock;
}

/** Thrown inside the add transaction when a share is not written, so the expense row rolls back (F4.AC13). */
class ShareNotWrittenError extends Error {}

/** True only if the owner has the trip. A missing or another user's trip is not owned (F4.AC13). */
function userOwnsTrip(tripId: number, ownerId: number, deps: ExpenseDeps): boolean {
  const trip = deps.tripStore.findTrip(tripId, ownerId);
  return ownsTrip(trip, ownerId) === 'ok';
}

/**
 * Adds an expense to a trip the user owns (F4.R1, F4.R2, F4.R3, F4.R4, F4.R5, F4.R7, F4.R8).
 * The payer and every participant must be people on that trip (F4.R13, F4.AC14). The payer may be
 * left out of the sharers, and then has no share (F4.R6, F4.AC8). The expense and its shares are
 * written in one transaction; if any share is not written, nothing is kept (F4.AC13).
 */
export function addExpense(
  input: {
    ownerId: number;
    tripId: number;
    description: string;
    amount: string;
    payerId: number | undefined;
    participantIds: readonly number[];
  },
  deps: ExpenseDeps,
): AddExpenseResult {
  if (!userOwnsTrip(input.tripId, input.ownerId, deps)) {
    return { ok: false, reason: 'not-found' };
  }
  const description = validateExpenseDescription(input.description);
  if (!description.ok) {
    return { ok: false, status: 400, field: description.field, message: description.message };
  }
  const amount = parseAmountToCents(input.amount);
  if (!amount.ok) {
    return { ok: false, status: 400, field: amount.field, message: amount.message };
  }
  if (input.payerId === undefined) {
    return { ok: false, status: 400, field: 'payerId', message: PAYER_REQUIRED_MESSAGE };
  }
  const payerId = input.payerId;
  const participantIds = [...new Set(input.participantIds)];
  if (participantIds.length === 0) {
    return {
      ok: false,
      status: 400,
      field: 'participantIds',
      message: PARTICIPANTS_REQUIRED_MESSAGE,
    };
  }

  try {
    return deps.store.transaction<AddExpenseResult>(() => {
      const people = sortPeopleInOrder(
        deps.personStore.listPeopleByTrip(input.tripId, input.ownerId),
      );
      const payer = people.find((person) => person.id === payerId);
      if (payer === undefined) {
        return { ok: false, status: 400, field: 'payerId', message: PERSON_NOT_ON_TRIP_MESSAGE };
      }
      // Participants in trip order, so the leftover cents go to the first people added (F4.R7).
      const wanted = new Set(participantIds);
      const participants = people.filter((person) => wanted.has(person.id));
      if (participants.length !== participantIds.length) {
        return {
          ok: false,
          status: 400,
          field: 'participantIds',
          message: PERSON_NOT_ON_TRIP_MESSAGE,
        };
      }

      const shareAmounts = splitEqually(amount.cents, participants.length);
      const createdAt = deps.clock.now().toISOString();
      const expenseId = deps.store.insertExpense({
        tripId: input.tripId,
        ownerId: input.ownerId,
        description: description.description,
        amountCents: amount.cents,
        payerId,
        createdAt,
      });
      if (expenseId === undefined) {
        return { ok: false, reason: 'not-found' };
      }

      participants.forEach((person, index) => {
        const written = deps.store.insertShare({
          expenseId,
          ownerId: input.ownerId,
          personId: person.id,
          shareCents: shareAmounts[index],
        });
        if (!written) {
          throw new ShareNotWrittenError(`share for person ${person.id} was not written`);
        }
      });

      const stored: StoredExpense = {
        id: expenseId,
        tripId: input.tripId,
        description: description.description,
        amountCents: amount.cents,
        payerId,
        createdAt,
      };
      return {
        ok: true,
        expense: expenseView(stored, personRef(payer), toShareViews(participants, shareAmounts)),
      };
    });
  } catch (err) {
    if (err instanceof ShareNotWrittenError) {
      return { ok: false, reason: 'not-found' };
    }
    throw err;
  }
}

/**
 * Lists the trip's expenses, newest first (F4.R9, F4.AC10), if the user owns the trip (F4.R13,
 * F4.AC13). Ties on time are ordered by ID, descending, so the order is stable.
 */
export function listExpenses(
  input: { ownerId: number; tripId: number },
  deps: ExpenseDeps,
): ListExpensesResult {
  if (!userOwnsTrip(input.tripId, input.ownerId, deps)) {
    return { ok: false, reason: 'not-found' };
  }
  const tripOrder = sortPeopleInOrder(
    deps.personStore.listPeopleByTrip(input.tripId, input.ownerId),
  );
  const orderById = new Map(tripOrder.map((person, index) => [person.id, index]));
  const peopleById = new Map(tripOrder.map((person) => [person.id, person]));

  const records = sortNewestFirst(deps.store.listExpensesByTrip(input.tripId, input.ownerId));
  const expenses = records.map((record) => {
    const shares = record.shares
      .map((share) => {
        const person = peopleById.get(share.personId);
        if (person === undefined) {
          throw new Error(`share of expense ${record.id} refers to a person not on its trip`);
        }
        return { person: personRef(person), shareCents: share.shareCents };
      })
      .sort(
        (a, b) => (orderById.get(a.person.id) ?? 0) - (orderById.get(b.person.id) ?? 0),
      );
    return expenseView(
      record,
      { id: record.payerId, name: record.payerName },
      shares,
    );
  });
  return { ok: true, expenses };
}

/**
 * Deletes an expense from a trip the user owns (F4.R10, F4.AC11, F4.AC13). The expense must be on
 * that trip. The delete runs in one transaction; its shares go with it by cascade.
 */
export function deleteExpense(
  input: { ownerId: number; tripId: number; expenseId: number },
  deps: ExpenseDeps,
): DeleteExpenseResult {
  if (!userOwnsTrip(input.tripId, input.ownerId, deps)) {
    return { ok: false, reason: 'not-found' };
  }
  const expense = deps.store.findExpenseOnTrip(input.expenseId, input.tripId, input.ownerId);
  if (expense === undefined) {
    return { ok: false, reason: 'not-found' };
  }
  return deps.store.transaction<DeleteExpenseResult>(() => {
    const removed = deps.store.deleteExpenseById(input.expenseId, input.tripId, input.ownerId);
    return removed ? { ok: true } : { ok: false, reason: 'not-found' };
  });
}

/** Pure sort: createdAt descending, then id descending (F4.R9, F4.AC10). Returns a new array. */
export function sortNewestFirst<T extends { id: number; createdAt: string }>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => {
    const byTime = Date.parse(b.createdAt) - Date.parse(a.createdAt);
    if (byTime !== 0) {
      return byTime;
    }
    return b.id - a.id;
  });
}

function personRef(person: StoredPerson): ExpensePersonView {
  return { id: person.id, name: person.name };
}

function toShareViews(
  participants: readonly StoredPerson[],
  shareAmounts: readonly number[],
): Array<{ person: ExpensePersonView; shareCents: number }> {
  return participants.map((person, index) => ({
    person: personRef(person),
    shareCents: shareAmounts[index],
  }));
}
