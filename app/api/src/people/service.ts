// People rules: add, list and remove (F3.R1, F3.R4, F3.R5, F3.R6, F3.R7, F3.R8, F3.R11).
// Plain functions that take a store and a clock, so tests need no database.

import { ownsTrip } from '../auth/guards.ts';
import type { Clock } from '../auth/sessions.ts';
import { DuplicatePersonError } from '../db/repositories/people.ts';
import type { TripStore } from '../trips/store.ts';
import type { PersonStore, StoredPerson } from './store.ts';
import { personNameKey, validatePersonName } from './validation.ts';
import { sortPeopleInOrder } from './views.ts';

/** Stable code for a person who cannot be removed because they are in use (F3.R7, F3.AC8). */
export const IN_USE = 'in-use' as const;

export type AddPersonResult =
  | { ok: true; person: StoredPerson }
  | { ok: false; reason: 'not-found' }
  | { ok: false; status: 400 | 409; field: 'name'; message: string };

export type ListPeopleResult =
  | { ok: true; people: StoredPerson[] }
  | { ok: false; reason: 'not-found' };

export type RemovePersonResult =
  | { ok: true }
  | { ok: false; reason: 'not-found' }
  | { ok: false; status: 409; message: typeof IN_USE };

export interface PeopleDeps {
  store: PersonStore;
  tripStore: TripStore;
}

export interface AddPersonDeps extends PeopleDeps {
  clock: Clock;
}

/** True only if the owner has the trip. A missing or another user's trip is not owned (F3.R8, F3.AC9). */
function userOwnsTrip(tripId: number, ownerId: number, deps: PeopleDeps): boolean {
  const trip = deps.tripStore.findTrip(tripId, ownerId);
  return ownsTrip(trip, ownerId) === 'ok';
}

/**
 * Adds a person to a trip the user owns (F3.R1, F3.R2, F3.R3). The name is trimmed and checked
 * first. The created time is the clock's UTC instant. A name already on the trip is refused with a
 * 409 and nothing is saved (F3.R3, F3.AC4).
 */
export function addPerson(
  input: { ownerId: number; tripId: number; rawName: string },
  deps: AddPersonDeps,
): AddPersonResult {
  if (!userOwnsTrip(input.tripId, input.ownerId, deps)) {
    return { ok: false, reason: 'not-found' };
  }
  const checked = validatePersonName(input.rawName);
  if (!checked.ok) {
    return { ok: false, status: 400, field: checked.field, message: checked.message };
  }
  const createdAt = deps.clock.now().toISOString();
  try {
    const id = deps.store.insertPerson({
      tripId: input.tripId,
      ownerId: input.ownerId,
      name: checked.name,
      nameKey: personNameKey(checked.name),
      createdAt,
    });
    if (id === undefined) {
      return { ok: false, reason: 'not-found' };
    }
    return {
      ok: true,
      person: { id, tripId: input.tripId, name: checked.name, createdAt },
    };
  } catch (err) {
    if (err instanceof DuplicatePersonError) {
      return {
        ok: false,
        status: 409,
        field: 'name',
        message: 'Someone with this name is already on this trip.',
      };
    }
    throw err;
  }
}

/** Lists the trip's people in the order they were added (F3.R4, F3.AC5), if the user owns the trip (F3.R8). */
export function listPeople(
  input: { ownerId: number; tripId: number },
  deps: PeopleDeps,
): ListPeopleResult {
  if (!userOwnsTrip(input.tripId, input.ownerId, deps)) {
    return { ok: false, reason: 'not-found' };
  }
  return {
    ok: true,
    people: sortPeopleInOrder(deps.store.listPeopleByTrip(input.tripId, input.ownerId)),
  };
}

/**
 * Removes a person from a trip the user owns (F3.R5, F3.R7, F3.R8). The person must be on that
 * trip. The in-use check and the delete run in one store transaction, so nothing changes between
 * them. A person in use is refused with 409 and nothing is deleted (F3.AC7, F3.AC8).
 */
export function removePerson(
  input: { ownerId: number; tripId: number; personId: number },
  deps: PeopleDeps,
): RemovePersonResult {
  if (!userOwnsTrip(input.tripId, input.ownerId, deps)) {
    return { ok: false, reason: 'not-found' };
  }
  return deps.store.transaction<RemovePersonResult>(() => {
    const person = deps.store.findPersonOnTrip(input.personId, input.tripId, input.ownerId);
    if (person === undefined) {
      return { ok: false, reason: 'not-found' };
    }
    if (deps.store.isPersonInUse(input.personId, input.ownerId)) {
      return { ok: false, status: 409, message: IN_USE };
    }
    deps.store.deletePerson(input.personId, input.tripId, input.ownerId);
    return { ok: true };
  });
}
