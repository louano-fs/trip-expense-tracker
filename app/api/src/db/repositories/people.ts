import type { Db } from '../open.ts';

/** Thrown when the trip already has a person with the same name key. Raised from the unique index, not from a pre-check. */
export class DuplicatePersonError extends Error {
  readonly code = 'DUPLICATE_PERSON';

  constructor() {
    super('Someone with this name is already on this trip.');
    this.name = 'DuplicatePersonError';
  }
}

export interface NewPerson {
  tripId: number;
  /** The trip's owner. The insert only happens when the trip belongs to this user (F3.AC9). */
  ownerId: number;
  /** Already trimmed and checked (1 to 100 characters) by the caller. */
  name: string;
  /** Already trimmed and lowercased by the caller. Unique per trip (F3.R3). */
  nameKey: string;
  /** UTC ISO 8601 text, supplied by the caller's clock. */
  createdAt: string;
}

export interface PersonRecord {
  id: number;
  tripId: number;
  name: string;
  createdAt: string;
}

interface PersonRow {
  id: number;
  trip_id: number;
  name: string;
  created_at: string;
}

/**
 * A check that returns true when the person is used somewhere (F3.R7). F4 (expenses) and F6
 * (payments) add their checks to `usageChecks` below.
 */
export type UsageCheck = (db: Db, personId: number, ownerId: number) => boolean;

/**
 * In-use checks run before a person can be removed (F3.R7). F4 added the expense check;
 * F6 added the payment check.
 */
export const usageChecks: UsageCheck[] = [expenseUsesPerson, paymentUsesPerson];

function isPersonNameUniqueViolation(err: unknown): boolean {
  if (!(err instanceof Error)) {
    return false;
  }
  const code = (err as { code?: unknown }).code;
  return code === 'SQLITE_CONSTRAINT_UNIQUE' && err.message.includes('people.name_key');
}

/**
 * Inserts a person into a trip the owner has, and returns the new ID. The row is written only by
 * INSERT ... SELECT from trips where the owner matches, so nothing is inserted for another user's
 * trip; in that case this returns undefined. Throws DuplicatePersonError if the unique index on
 * (trip_id, name_key) rejects the row (F3.R3, F3.AC4).
 */
export function insertPerson(db: Db, person: NewPerson): number | undefined {
  try {
    const result = db.run(
      'INSERT INTO people (trip_id, name, name_key, created_at) SELECT id, ?, ?, ? FROM trips WHERE id = ? AND owner_id = ?',
      [person.name, person.nameKey, person.createdAt, person.tripId, person.ownerId],
    );
    return result.changes > 0 ? result.lastInsertRowid : undefined;
  } catch (err) {
    if (isPersonNameUniqueViolation(err)) {
      throw new DuplicatePersonError();
    }
    throw err;
  }
}

/**
 * Lists the trip's people in the order they were added; ties are ordered by ID (F3.R4). Only
 * returns people when the trip belongs to the owner (F3.R11, F3.AC9).
 */
export function listPeopleByTrip(db: Db, tripId: number, ownerId: number): PersonRecord[] {
  const rows = db.all<PersonRow>(
    'SELECT p.id, p.trip_id, p.name, p.created_at FROM people p JOIN trips t ON t.id = p.trip_id WHERE p.trip_id = ? AND t.owner_id = ? ORDER BY p.created_at ASC, p.id ASC',
    [tripId, ownerId],
  );
  return rows.map(mapPerson);
}

/**
 * Finds one person only if they are on the given trip and the trip belongs to the owner (F3.R9,
 * F3.AC9). Returns undefined for a missing person, a person on another trip, and another user's trip.
 */
export function findPersonOnTrip(
  db: Db,
  personId: number,
  tripId: number,
  ownerId: number,
): PersonRecord | undefined {
  const row = db.get<PersonRow>(
    'SELECT p.id, p.trip_id, p.name, p.created_at FROM people p JOIN trips t ON t.id = p.trip_id WHERE p.id = ? AND p.trip_id = ? AND t.owner_id = ?',
    [personId, tripId, ownerId],
  );
  if (row === undefined) {
    return undefined;
  }
  return mapPerson(row);
}

/**
 * Deletes one person by ID, only if they are on the given trip and the trip belongs to the owner
 * (F3.R8, F3.AC9). The trip ID and owner are part of the WHERE clause, so a person on another trip
 * is never deleted even if the ID is passed in. The caller checks in-use first. Returns true when a
 * row was removed.
 */
export function deletePersonById(
  db: Db,
  personId: number,
  tripId: number,
  ownerId: number,
): boolean {
  const result = db.run(
    'DELETE FROM people WHERE id = ? AND trip_id = ? AND trip_id IN (SELECT id FROM trips WHERE owner_id = ?)',
    [personId, tripId, ownerId],
  );
  return result.changes > 0;
}

/**
 * F4 usage check (F4.R12, F4.AC12): true while the person is the payer of an expense or a
 * participant in an expense on a trip the owner has. Both halves join trips and filter by owner_id,
 * so another user's expenses never count. Values are bound as parameters only.
 */
export function expenseUsesPerson(db: Db, personId: number, ownerId: number): boolean {
  const row = db.get<{ 1: number }>(
    'SELECT 1 FROM expenses e JOIN trips t ON t.id = e.trip_id WHERE e.payer_id = ? AND t.owner_id = ? ' +
      'UNION ' +
      'SELECT 1 FROM expense_participants ep JOIN expenses e ON e.id = ep.expense_id JOIN trips t ON t.id = e.trip_id WHERE ep.person_id = ? AND t.owner_id = ? ' +
      'LIMIT 1',
    [personId, ownerId, personId, ownerId],
  );
  return row !== undefined;
}

/**
 * F6 usage check (F6.R10, F6.AC8): true while the person is the payer or the receiver of a recorded
 * payment on a trip the owner has. Both halves join trips and filter by owner_id, so another user's
 * payments never count. Values are bound as parameters only.
 */
export function paymentUsesPerson(db: Db, personId: number, ownerId: number): boolean {
  const row = db.get<{ 1: number }>(
    'SELECT 1 FROM payments p JOIN trips t ON t.id = p.trip_id WHERE p.payer_id = ? AND t.owner_id = ? ' +
      'UNION ' +
      'SELECT 1 FROM payments p JOIN trips t ON t.id = p.trip_id WHERE p.receiver_id = ? AND t.owner_id = ? ' +
      'LIMIT 1',
    [personId, ownerId, personId, ownerId],
  );
  return row !== undefined;
}

/** Runs the given checks and returns true if any of them reports the person is in use (F3.R7). */
export function isPersonInUseBy(
  checks: readonly UsageCheck[],
  db: Db,
  personId: number,
  ownerId: number,
): boolean {
  return checks.some((check) => check(db, personId, ownerId));
}

/** Returns true if any registered usage check reports the person is in use for this owner (F3.R7). */
export function isPersonInUse(db: Db, personId: number, ownerId: number): boolean {
  return isPersonInUseBy(usageChecks, db, personId, ownerId);
}

function mapPerson(row: PersonRow): PersonRecord {
  return { id: row.id, tripId: row.trip_id, name: row.name, createdAt: row.created_at };
}
