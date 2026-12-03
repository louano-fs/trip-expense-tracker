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
export type UsageCheck = (db: Db, personId: number) => boolean;

/** In-use checks run before a person can be removed. Empty until F4 and F6 add theirs (F3.R7). */
export const usageChecks: UsageCheck[] = [];

function isPersonNameUniqueViolation(err: unknown): boolean {
  if (!(err instanceof Error)) {
    return false;
  }
  const code = (err as { code?: unknown }).code;
  return code === 'SQLITE_CONSTRAINT_UNIQUE' && err.message.includes('people.name_key');
}

/**
 * Inserts a person and returns the new ID. Throws DuplicatePersonError if the unique index on
 * (trip_id, name_key) rejects the row (F3.R3, F3.AC4).
 */
export function insertPerson(db: Db, person: NewPerson): number {
  try {
    const result = db.run(
      'INSERT INTO people (trip_id, name, name_key, created_at) VALUES (?, ?, ?, ?)',
      [person.tripId, person.name, person.nameKey, person.createdAt],
    );
    return result.lastInsertRowid;
  } catch (err) {
    if (isPersonNameUniqueViolation(err)) {
      throw new DuplicatePersonError();
    }
    throw err;
  }
}

/** Lists the trip's people in the order they were added; ties are ordered by ID (F3.R4). */
export function listPeopleByTrip(db: Db, tripId: number): PersonRecord[] {
  const rows = db.all<PersonRow>(
    'SELECT id, trip_id, name, created_at FROM people WHERE trip_id = ? ORDER BY created_at ASC, id ASC',
    [tripId],
  );
  return rows.map(mapPerson);
}

/**
 * Finds one person only if they are on the given trip (F3.R9). Returns undefined for a missing
 * person and for a person on another trip. The trip's owner is checked through the trip (F3.AC9).
 */
export function findPersonOnTrip(
  db: Db,
  personId: number,
  tripId: number,
): PersonRecord | undefined {
  const row = db.get<PersonRow>(
    'SELECT id, trip_id, name, created_at FROM people WHERE id = ? AND trip_id = ?',
    [personId, tripId],
  );
  if (row === undefined) {
    return undefined;
  }
  return mapPerson(row);
}

/**
 * Deletes one person by ID, only if they are on the given trip (F3.R8, F3.AC9). The trip ID is part of
 * the WHERE clause, so a person on another trip is never deleted even if the ID is passed in. The caller
 * checks ownership and in-use first. Returns true when a row was removed.
 */
export function deletePersonById(db: Db, personId: number, tripId: number): boolean {
  const result = db.run('DELETE FROM people WHERE id = ? AND trip_id = ?', [personId, tripId]);
  return result.changes > 0;
}

/** Runs the given checks and returns true if any of them reports the person is in use (F3.R7). */
export function isPersonInUseBy(checks: readonly UsageCheck[], db: Db, personId: number): boolean {
  return checks.some((check) => check(db, personId));
}

/** Returns true if any registered usage check reports the person is in use (F3.R7). */
export function isPersonInUse(db: Db, personId: number): boolean {
  return isPersonInUseBy(usageChecks, db, personId);
}

function mapPerson(row: PersonRow): PersonRecord {
  return { id: row.id, tripId: row.trip_id, name: row.name, createdAt: row.created_at };
}
