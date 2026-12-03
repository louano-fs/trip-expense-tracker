// Response shape for expenses (F4.R14, F4.AC17). Only the fields the API sends: never owner_id or
// trip data. Amounts are whole cents (integers).

import type { StoredExpense } from './store.ts';

/** A person as the expense response shows them: ID and name only. */
export interface ExpensePersonView {
  id: number;
  name: string;
}

/** One participant of an expense: who, and their share in whole cents (F4.R7, F4.R14). */
export interface ExpenseParticipantView extends ExpensePersonView {
  shareCents: number;
}

/** The expense as sent to the browser (F4.R14). The same shape is used by the list and the add response. */
export interface ExpenseView {
  id: number;
  description: string;
  amountCents: number;
  payer: ExpensePersonView;
  participants: ExpenseParticipantView[];
  createdAt: string;
}

/**
 * Builds the response shape for one expense (F4.R14, F4.AC17). Takes the fields by name, so no
 * owner_id or trip data can leak through. `shares` must already be in the order to show (trip order).
 */
export function expenseView(
  expense: StoredExpense,
  payer: ExpensePersonView,
  shares: ReadonlyArray<{ person: ExpensePersonView; shareCents: number }>,
): ExpenseView {
  return {
    id: expense.id,
    description: expense.description,
    amountCents: expense.amountCents,
    payer: { id: payer.id, name: payer.name },
    participants: shares.map((share) => ({
      id: share.person.id,
      name: share.person.name,
      shareCents: share.shareCents,
    })),
    createdAt: expense.createdAt,
  };
}
