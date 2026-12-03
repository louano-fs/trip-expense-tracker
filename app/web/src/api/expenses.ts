// Client for the F4 expense endpoints. It uses the browser's fetch, like the F1
// to F3 clients, and throws the same ApiError for failures. The outcomes the
// screens show differently are returned as values: a 400 when saving an expense
// (field and message), and a 404 when deleting an expense (not-found). A 401 and
// any other failure are thrown as ApiError with the status.
//
// Amounts are whole cents (integers) in responses (F4.R14). The amount the user
// types is sent as text; the server turns it into cents.

import { ApiError } from './client';

export interface ExpensePerson {
  id: number;
  name: string;
}

export interface ExpenseParticipant extends ExpensePerson {
  shareCents: number;
}

export interface Expense {
  id: number;
  description: string;
  amountCents: number;
  payer: ExpensePerson;
  participants: ExpenseParticipant[];
  createdAt: string;
}

export type ExpenseField = 'description' | 'amount' | 'payerId' | 'participantIds';

export interface AddExpenseInput {
  description: string;
  amount: string;
  payerId: number;
  participantIds: number[];
}

export type AddExpenseResult =
  | { ok: true; expense: Expense }
  | { ok: false; field: ExpenseField; message: string };

export type DeleteExpenseResult = 'deleted' | 'not-found';

const GENERIC_MESSAGE = 'Something went wrong. Please try again.';

const EXPENSE_FIELDS: readonly ExpenseField[] = ['description', 'amount', 'payerId', 'participantIds'];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isExpenseField(value: unknown): value is ExpenseField {
  return typeof value === 'string' && (EXPENSE_FIELDS as readonly string[]).includes(value);
}

function expensesPath(tripId: number): string {
  return `/api/trips/${encodeURIComponent(String(tripId))}/expenses`;
}

// Reads a JSON body. A body that is not JSON gives null instead of failing again.
// The body is never logged.
async function readBody(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

// Builds an ApiError from an error response, using the body's error text when there is one.
async function toApiError(response: Response): Promise<ApiError> {
  const body = await readBody(response);
  const error = isRecord(body) ? body.error : undefined;
  const message = typeof error === 'string' && error.length > 0 ? error : GENERIC_MESSAGE;
  return new ApiError(response.status, message, null, null);
}

export async function listExpenses(tripId: number): Promise<Expense[]> {
  const response = await fetch(expensesPath(tripId), { credentials: 'same-origin' });
  if (!response.ok) {
    throw await toApiError(response);
  }
  const body = (await response.json()) as { expenses: Expense[] };
  return body.expenses;
}

export async function addExpense(tripId: number, input: AddExpenseInput): Promise<AddExpenseResult> {
  const response = await fetch(expensesPath(tripId), {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      description: input.description,
      amount: input.amount,
      payerId: input.payerId,
      participantIds: input.participantIds,
    }),
  });
  if (response.status === 400) {
    const body = await readBody(response);
    const message = isRecord(body) ? body.message : undefined;
    if (isRecord(body) && isExpenseField(body.field) && typeof message === 'string') {
      return { ok: false, field: body.field, message };
    }
    throw new ApiError(response.status, GENERIC_MESSAGE, null, null);
  }
  if (!response.ok) {
    throw await toApiError(response);
  }
  const body = (await response.json()) as { expense: Expense };
  return { ok: true, expense: body.expense };
}

export async function deleteExpense(tripId: number, expenseId: number): Promise<DeleteExpenseResult> {
  const response = await fetch(
    `${expensesPath(tripId)}/${encodeURIComponent(String(expenseId))}`,
    { method: 'DELETE', credentials: 'same-origin' },
  );
  if (response.status === 404) {
    return 'not-found';
  }
  if (!response.ok) {
    throw await toApiError(response);
  }
  return 'deleted';
}
