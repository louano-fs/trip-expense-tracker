// Client for the F6 settle-up endpoints (F6.R11, F6.R6). It uses the browser's fetch, like the F1
// to F5 clients, and throws the same ApiError for failures. Mapping:
//   404 -> 'not-found' (the trip or payment is missing or belongs to another user)
//   409 on a mark -> 'suggestion-changed' (F6.R6: the suggestion no longer matches the balances)
//   400 on a mark -> { kind: 'invalid', field, message } (field is set only when the server names one)
//   401 and any other failure -> thrown as ApiError with the status, for the screen to handle.
//
// Amounts are whole cents (integers) in responses and requests (F6 contract). The 200 and 201 bodies
// are passed through unchanged. The body of an error is never logged.

import { ApiError } from './client';

export interface SettleUpPerson {
  id: number;
  name: string;
}

export interface SuggestedPayment {
  payer: SettleUpPerson;
  receiver: SettleUpPerson;
  amountCents: number;
}

export interface RecordedPayment {
  id: number;
  payer: SettleUpPerson;
  receiver: SettleUpPerson;
  amountCents: number;
  createdAt: string;
}

export interface SettleUpResponse {
  suggested: SuggestedPayment[];
  payments: RecordedPayment[];
}

export type SettleUpResult = SettleUpResponse | 'not-found';

export interface MarkPaidInput {
  payerId: number;
  receiverId: number;
  amountCents: number;
}

export type PaymentField = 'payerId' | 'receiverId' | 'amountCents';

export type MarkPaidResult =
  | { kind: 'saved'; payment: RecordedPayment }
  | { kind: 'not-found' }
  | { kind: 'suggestion-changed' }
  | { kind: 'invalid'; field: PaymentField | null; message: string };

export type DeletePaymentResult = 'deleted' | 'not-found';

const GENERIC_MESSAGE = 'Something went wrong. Please try again.';

const PAYMENT_FIELDS: readonly PaymentField[] = ['payerId', 'receiverId', 'amountCents'];

function tripPath(tripId: number): string {
  return `/api/trips/${encodeURIComponent(String(tripId))}`;
}

function settleUpPath(tripId: number): string {
  return `${tripPath(tripId)}/settle-up`;
}

function paymentsPath(tripId: number): string {
  return `${tripPath(tripId)}/payments`;
}

function deletePaymentPath(tripId: number, paymentId: number): string {
  return `${paymentsPath(tripId)}/${encodeURIComponent(String(paymentId))}`;
}

// Reads a JSON body. A body that is not JSON gives null instead of failing again.
async function readBody(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

function asRecord(body: unknown): Record<string, unknown> {
  return typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {};
}

function textOrNull(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function readPaymentField(value: unknown): PaymentField | null {
  return PAYMENT_FIELDS.find((field) => field === value) ?? null;
}

// Builds an ApiError from an error response, using the body's error text when there is one.
async function toApiError(response: Response): Promise<ApiError> {
  const record = asRecord(await readBody(response));
  const message = textOrNull(record.error) ?? GENERIC_MESSAGE;
  return new ApiError(response.status, message, null, null);
}

export async function getSettleUp(tripId: number): Promise<SettleUpResult> {
  const response = await fetch(settleUpPath(tripId), { credentials: 'same-origin' });
  if (response.status === 404) {
    return 'not-found';
  }
  if (!response.ok) {
    throw await toApiError(response);
  }
  const body = (await response.json()) as SettleUpResponse;
  return body;
}

export async function markPaid(tripId: number, input: MarkPaidInput): Promise<MarkPaidResult> {
  const response = await fetch(paymentsPath(tripId), {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  if (response.status === 404) {
    return { kind: 'not-found' };
  }
  if (response.status === 409) {
    return { kind: 'suggestion-changed' };
  }
  if (response.status === 400) {
    const record = asRecord(await readBody(response));
    return {
      kind: 'invalid',
      field: readPaymentField(record.field),
      message: textOrNull(record.message) ?? textOrNull(record.error) ?? GENERIC_MESSAGE,
    };
  }
  if (!response.ok) {
    throw await toApiError(response);
  }
  const body = (await response.json()) as { payment: RecordedPayment };
  return { kind: 'saved', payment: body.payment };
}

export async function deletePayment(tripId: number, paymentId: number): Promise<DeletePaymentResult> {
  const response = await fetch(deletePaymentPath(tripId, paymentId), {
    method: 'DELETE',
    credentials: 'same-origin',
  });
  if (response.status === 404) {
    return 'not-found';
  }
  if (!response.ok) {
    throw await toApiError(response);
  }
  return 'deleted';
}
