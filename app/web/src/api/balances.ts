// Client for the F5 balance endpoint. It uses the browser's fetch, like the F1
// to F4 clients, and throws the same ApiError for failures. A 404 (trip missing
// or owned by another user) is returned as the value 'not-found', so the screen
// can show that the trip is not there. A 401 and any other failure are thrown as
// ApiError with the status.
//
// Amounts are whole cents (integers) in responses (F5.R3). The 200 body is passed
// through unchanged: balances, totalCents and expenseCount.

import { ApiError } from './client';

export interface BalancePerson {
  id: number;
  name: string;
}

export interface PersonBalance {
  person: BalancePerson;
  balanceCents: number;
}

export interface BalancesResponse {
  balances: PersonBalance[];
  totalCents: number;
  expenseCount: number;
}

export type BalancesResult = BalancesResponse | 'not-found';

const GENERIC_MESSAGE = 'Something went wrong. Please try again.';

function balancesPath(tripId: number): string {
  return `/api/trips/${encodeURIComponent(String(tripId))}/balances`;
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
  const error =
    typeof body === 'object' && body !== null ? (body as Record<string, unknown>).error : undefined;
  const message = typeof error === 'string' && error.length > 0 ? error : GENERIC_MESSAGE;
  return new ApiError(response.status, message, null, null);
}

export async function getBalances(tripId: number): Promise<BalancesResult> {
  const response = await fetch(balancesPath(tripId), { credentials: 'same-origin' });
  if (response.status === 404) {
    return 'not-found';
  }
  if (!response.ok) {
    throw await toApiError(response);
  }
  const body = (await response.json()) as BalancesResponse;
  return body;
}
