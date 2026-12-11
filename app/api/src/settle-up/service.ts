// Settle-up rules: suggested payments, mark as paid, list and delete recorded payments (F6.R1 to F6.R9,
// F6.R11). Plain functions that take stores, a clock and a transaction helper, so tests need no database.

import { ownsTrip } from '../auth/guards.ts';
import type { Clock } from '../auth/sessions.ts';
import { calculateBalances } from '../balances/calculate.ts';
import type { ExpenseStore } from '../expenses/store.ts';
import { createLogger } from '../logger.ts';
import type { PersonStore, StoredPerson } from '../people/store.ts';
import { sortPeopleInOrder } from '../people/views.ts';
import type { TripStore } from '../trips/store.ts';
import { suggestPayments, type SuggestedPayment } from './suggest.ts';
import type { PaymentStore, StoredPaymentRecord } from './store.ts';
import { validatePaymentInput, type PaymentField } from './validation.ts';
import {
  paymentView,
  suggestionView,
  type PaymentView,
  type SettlePersonView,
  type SuggestionView,
} from './views.ts';

/** The logger method the service uses. The project logger satisfies this. Logs hold IDs only, never names. */
export interface SettleUpLogger {
  info(obj: object, msg: string): void;
}

const defaultLogger: SettleUpLogger = createLogger();

export type GetSettleUpResult =
  | { ok: true; suggestions: SuggestionView[]; payments: PaymentView[] }
  | { ok: false; reason: 'not-found' };

export type MarkPaidResult =
  | { ok: true; payment: PaymentView }
  | { ok: false; reason: 'not-found' }
  | { ok: false; reason: 'invalid'; field: PaymentField; message: string }
  | { ok: false; reason: 'person-not-on-trip' }
  | { ok: false; reason: 'suggestion-changed' };

export type DeletePaymentResult = { ok: true } | { ok: false; reason: 'not-found' };

export interface SettleUpDeps {
  tripStore: Pick<TripStore, 'findTrip'>;
  peopleStore: Pick<PersonStore, 'listPeopleByTrip' | 'findPersonOnTrip'>;
  expenseStore: Pick<ExpenseStore, 'listExpensesByTrip'>;
  paymentStore: PaymentStore;
  clock: Clock;
  /** Runs the work in one database transaction (project-rules.md). */
  transaction: <T>(work: () => T) => T;
  logger?: SettleUpLogger;
}

/** The trip's current state, as the suggestions are calculated from it (F6.R1, F6.R7). */
interface TripState {
  people: StoredPerson[];
  suggestions: SuggestedPayment[];
  /** Newest first, ties by ID (F6.R8). */
  payments: StoredPaymentRecord[];
}

/** True only if the owner has the trip. A missing or another user's trip is not owned (F6.R11, F6.AC10). */
function userOwnsTrip(tripId: number, ownerId: number, deps: SettleUpDeps): boolean {
  const trip = deps.tripStore.findTrip(tripId, ownerId);
  return ownsTrip(trip, ownerId) === 'ok';
}

/** Newest first; payments recorded at the same instant are ordered by ID, descending (F6.R8, F6.AC14). */
function sortPaymentsNewestFirst(payments: readonly StoredPaymentRecord[]): StoredPaymentRecord[] {
  return [...payments].sort((a, b) => {
    const byTime = Date.parse(b.createdAt) - Date.parse(a.createdAt);
    if (byTime !== 0) {
      return byTime;
    }
    return b.id - a.id;
  });
}

/**
 * Reads the trip's people, expenses and payments, then calculates the balances with the payments
 * (F6.R7) and the suggestions from them (F6.R1). The caller must have checked ownership first.
 */
function loadTripState(tripId: number, ownerId: number, deps: SettleUpDeps): TripState {
  const people = sortPeopleInOrder(deps.peopleStore.listPeopleByTrip(tripId, ownerId));
  const expenses = deps.expenseStore.listExpensesByTrip(tripId, ownerId);
  const payments = sortPaymentsNewestFirst(deps.paymentStore.listPaymentsByTrip(tripId, ownerId));
  const balances = calculateBalances(people, expenses, payments);
  const suggestions = suggestPayments(people, balances);
  return { people, suggestions, payments };
}

/** The person as the response shows them. Suggestions only name people from the trip list, so this always finds one. */
function personRef(people: readonly StoredPerson[], personId: number): SettlePersonView {
  const person = people.find((row) => row.id === personId);
  if (person === undefined) {
    throw new Error(`person ${personId} is not on the trip list`);
  }
  return { id: person.id, name: person.name };
}

function suggestionViews(state: TripState): SuggestionView[] {
  return state.suggestions.map((suggestion) =>
    suggestionView(
      suggestion,
      personRef(state.people, suggestion.payerId),
      personRef(state.people, suggestion.receiverId),
    ),
  );
}

/**
 * Returns the suggested payments and the recorded payments of a trip the user owns (F6.R1, F6.R8, F6.R11).
 * Ownership is checked first, so a missing or another user's trip returns 'not-found' and nothing is read (F6.AC10).
 * With every balance at zero, the suggestions are empty (F6.AC3).
 */
export function getSettleUp(input: { ownerId: number; tripId: number }, deps: SettleUpDeps): GetSettleUpResult {
  if (!userOwnsTrip(input.tripId, input.ownerId, deps)) {
    return { ok: false, reason: 'not-found' };
  }
  const state = loadTripState(input.tripId, input.ownerId, deps);
  return {
    ok: true,
    suggestions: suggestionViews(state),
    payments: state.payments.map((payment) => paymentView(payment)),
  };
}

/**
 * Records a suggested payment as paid, for its full amount (F6.R4, F6.R5, F6.R6, F6.R11). Ownership is checked
 * first (F6.AC10), then the input (F6.AC6). Inside one transaction: the payer and receiver must be people on the
 * trip (F6.AC9), and the posted payer, receiver and amount must equal a current suggestion (F6.AC5). Only then
 * is the payment inserted, with its time from the injected clock. Nothing is saved on any refusal.
 */
export function markPaid(
  input: { ownerId: number; tripId: number; body: unknown },
  deps: SettleUpDeps,
): MarkPaidResult {
  if (!userOwnsTrip(input.tripId, input.ownerId, deps)) {
    return { ok: false, reason: 'not-found' };
  }
  const checked = validatePaymentInput(input.body);
  if (!checked.ok) {
    return { ok: false, reason: 'invalid', field: checked.field, message: checked.message };
  }
  const { payerId, receiverId, amountCents } = checked.value;

  const result = deps.transaction<MarkPaidResult>(() => {
    const payer = deps.peopleStore.findPersonOnTrip(payerId, input.tripId, input.ownerId);
    const receiver = deps.peopleStore.findPersonOnTrip(receiverId, input.tripId, input.ownerId);
    if (payer === undefined || receiver === undefined) {
      return { ok: false, reason: 'person-not-on-trip' };
    }

    const state = loadTripState(input.tripId, input.ownerId, deps);
    const matches = state.suggestions.some(
      (suggestion) =>
        suggestion.payerId === payerId &&
        suggestion.receiverId === receiverId &&
        suggestion.amountCents === amountCents,
    );
    if (!matches) {
      return { ok: false, reason: 'suggestion-changed' };
    }

    const createdAt = deps.clock.now().toISOString();
    const paymentId = deps.paymentStore.insertPayment({
      tripId: input.tripId,
      ownerId: input.ownerId,
      payerId,
      receiverId,
      amountCents,
      createdAt,
    });
    if (paymentId === undefined) {
      return { ok: false, reason: 'not-found' };
    }

    return {
      ok: true,
      payment: paymentView({
        id: paymentId,
        tripId: input.tripId,
        payerId,
        receiverId,
        amountCents,
        createdAt,
        payerName: payer.name,
        receiverName: receiver.name,
      }),
    };
  });

  if (result.ok) {
    (deps.logger ?? defaultLogger).info(
      { tripId: input.tripId, paymentId: result.payment.id },
      'Payment recorded',
    );
  }
  return result;
}

/**
 * Deletes one recorded payment (F6.R9, F6.R11). Ownership is checked first. A payment that is missing, on another
 * trip, or on another user's trip gives 'not-found' and nothing is deleted (F6.AC10).
 */
export function deletePayment(
  input: { ownerId: number; tripId: number; paymentId: number },
  deps: SettleUpDeps,
): DeletePaymentResult {
  if (!userOwnsTrip(input.tripId, input.ownerId, deps)) {
    return { ok: false, reason: 'not-found' };
  }
  const payment = deps.paymentStore.findPaymentOnTrip(input.paymentId, input.tripId, input.ownerId);
  if (payment === undefined) {
    return { ok: false, reason: 'not-found' };
  }
  const removed = deps.paymentStore.deletePaymentById(input.paymentId, input.tripId, input.ownerId);
  if (!removed) {
    return { ok: false, reason: 'not-found' };
  }
  (deps.logger ?? defaultLogger).info(
    { tripId: input.tripId, paymentId: input.paymentId },
    'Payment deleted',
  );
  return { ok: true };
}
