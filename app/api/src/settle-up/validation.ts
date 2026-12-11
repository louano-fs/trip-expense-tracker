// Payment input rules (F6.R5). Plain function, no I/O.
// Money is whole cents (integers). Person IDs are positive integers, as elsewhere in the app.
// Whether the people are on the trip is checked by the service, not here (F6.R11).

// Copy for the 400 cases. The spec does not yet hold approved wording for these; a person must confirm it.
export const PAYMENT_MESSAGES = {
  payerMissing: 'Choose who paid.',
  receiverMissing: 'Choose who received the payment.',
  samePerson: 'The payer and receiver must be different people.',
  amountNotPositive: 'Amount must be more than zero.',
  amountNotWholeCents: 'Amount must be a whole number of cents.',
} as const;

export interface PaymentInput {
  payerId: number;
  receiverId: number;
  /** Whole cents, greater than zero, at most Number.MAX_SAFE_INTEGER. */
  amountCents: number;
}

export type PaymentField = 'payerId' | 'receiverId' | 'amountCents';

export type PaymentInputResult =
  | { ok: true; value: PaymentInput }
  | { ok: false; field: PaymentField; message: string };

function isPersonId(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

/**
 * Checks a payment before it is saved (F6.R5, F6.AC6). Refuses:
 * - a payer or receiver that is not a positive whole ID;
 * - the same person as payer and receiver (a payment to oneself);
 * - an amount that is zero, negative, not a whole number of cents, or above Number.MAX_SAFE_INTEGER.
 * Nothing is changed by this check; the caller saves only when `ok` is true.
 */
export function validatePaymentInput(raw: unknown): PaymentInputResult {
  const body = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};

  if (!isPersonId(body['payerId'])) {
    return { ok: false, field: 'payerId', message: PAYMENT_MESSAGES.payerMissing };
  }
  if (!isPersonId(body['receiverId'])) {
    return { ok: false, field: 'receiverId', message: PAYMENT_MESSAGES.receiverMissing };
  }
  if (body['payerId'] === body['receiverId']) {
    return { ok: false, field: 'receiverId', message: PAYMENT_MESSAGES.samePerson };
  }

  const amount = body['amountCents'];
  if (typeof amount !== 'number' || !Number.isFinite(amount)) {
    return { ok: false, field: 'amountCents', message: PAYMENT_MESSAGES.amountNotWholeCents };
  }
  if (!Number.isInteger(amount)) {
    return { ok: false, field: 'amountCents', message: PAYMENT_MESSAGES.amountNotWholeCents };
  }
  if (amount <= 0 || amount > Number.MAX_SAFE_INTEGER) {
    return { ok: false, field: 'amountCents', message: PAYMENT_MESSAGES.amountNotPositive };
  }

  return {
    ok: true,
    value: { payerId: body['payerId'], receiverId: body['receiverId'], amountCents: amount },
  };
}
