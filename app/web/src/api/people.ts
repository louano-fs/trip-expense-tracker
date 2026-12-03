// Client for the F3 people endpoints. It uses the browser's fetch, like the F1
// and F2 clients, and throws the same ApiError for failures. The outcomes the
// screens show differently are returned as values: a 400 or 409 for the person
// name (field and message), a 404 when removing a person, and a 409 when the
// person is in an expense or payment (in-use with the message).

import { ApiError } from './client';

export interface Person {
  id: number;
  name: string;
}

export type AddPersonResult =
  | { ok: true; person: Person }
  | { ok: false; field: 'name'; message: string };

export type RemovePersonResult =
  | 'removed'
  | 'not-found'
  | { result: 'in-use'; message: string };

const GENERIC_MESSAGE = 'Something went wrong. Please try again.';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function peoplePath(tripId: number): string {
  return `/api/trips/${encodeURIComponent(String(tripId))}/people`;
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

export async function listPeople(tripId: number): Promise<Person[]> {
  const response = await fetch(peoplePath(tripId), { credentials: 'same-origin' });
  if (!response.ok) {
    throw await toApiError(response);
  }
  const body = (await response.json()) as { people: Person[] };
  return body.people;
}

export async function addPerson(tripId: number, name: string): Promise<AddPersonResult> {
  const response = await fetch(peoplePath(tripId), {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name }),
  });
  if (response.status === 400 || response.status === 409) {
    const body = await readBody(response);
    const message = isRecord(body) ? body.message : undefined;
    if (isRecord(body) && body.field === 'name' && typeof message === 'string') {
      return { ok: false, field: 'name', message };
    }
    throw new ApiError(response.status, GENERIC_MESSAGE, null, null);
  }
  if (!response.ok) {
    throw await toApiError(response);
  }
  const body = (await response.json()) as { person: Person };
  return { ok: true, person: body.person };
}

export async function removePerson(tripId: number, personId: number): Promise<RemovePersonResult> {
  const response = await fetch(
    `${peoplePath(tripId)}/${encodeURIComponent(String(personId))}`,
    { method: 'DELETE', credentials: 'same-origin' },
  );
  if (response.status === 404) {
    return 'not-found';
  }
  if (response.status === 409) {
    const body = await readBody(response);
    const error = isRecord(body) ? body.error : undefined;
    const message = typeof error === 'string' && error.length > 0 ? error : GENERIC_MESSAGE;
    return { result: 'in-use', message };
  }
  if (!response.ok) {
    throw await toApiError(response);
  }
  return 'removed';
}
