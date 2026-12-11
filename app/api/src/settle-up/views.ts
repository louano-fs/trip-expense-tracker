// Response shapes for settle-up (F6.R14, F6.AC13). Only the fields the API sends: never owner_id,
// trip ID or data about other users. Amounts are whole cents (integers).

import type { StoredPaymentRecord } from './store.ts';

/** A person as the settle-up response shows them: ID and name only. */
export interface SettlePersonView {
  id: number;
  name: string;
}

/** A suggested payment as sent to the browser (F6.R1, F6.R2). */
export interface SuggestionView {
  payer: SettlePersonView;
  receiver: SettlePersonView;
  /** Whole cents. */
  amountCents: number;
}

/** A recorded payment as sent to the browser (F6.R14). */
export interface PaymentView {
  id: number;
  payer: SettlePersonView;
  receiver: SettlePersonView;
  /** Whole cents. */
  amountCents: number;
  /** UTC ISO 8601 text. */
  createdAt: string;
}

function assertWholeCents(amountCents: number): void {
  if (!Number.isInteger(amountCents)) {
    throw new RangeError('amountCents must be a whole number of cents');
  }
}

/**
 * Builds the response shape for one recorded payment (F6.R14, F6.AC13). Takes the fields by name, so no
 * owner_id or trip ID can leak through. Throws if the amount is not a whole number of cents.
 */
export function paymentView(payment: StoredPaymentRecord): PaymentView {
  assertWholeCents(payment.amountCents);
  return {
    id: payment.id,
    payer: { id: payment.payerId, name: payment.payerName },
    receiver: { id: payment.receiverId, name: payment.receiverName },
    amountCents: payment.amountCents,
    createdAt: payment.createdAt,
  };
}

/**
 * Builds the response shape for one suggested payment (F6.R1, F6.AC13). The names come from the trip's
 * people, passed in by the service. Throws if the amount is not a whole number of cents.
 */
export function suggestionView(
  suggestion: { payerId: number; receiverId: number; amountCents: number },
  payer: SettlePersonView,
  receiver: SettlePersonView,
): SuggestionView {
  assertWholeCents(suggestion.amountCents);
  return {
    payer: { id: payer.id, name: payer.name },
    receiver: { id: receiver.id, name: receiver.name },
    amountCents: suggestion.amountCents,
  };
}
