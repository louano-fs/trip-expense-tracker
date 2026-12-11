import { describe, expect, it } from 'vitest';
import {
  DuplicatePersonError,
  deletePersonById,
  expenseUsesPerson,
  findPersonOnTrip,
  insertPerson,
  isPersonInUse,
  isPersonInUseBy,
  listPeopleByTrip,
  paymentUsesPerson,
  type UsageCheck,
} from './people.ts';
import type { Db, RunResult, SqlValue } from '../open.ts';

interface Call {
  method: 'exec' | 'run' | 'get' | 'all';
  sql: string;
  params: readonly SqlValue[];
}

/** Fake Db. Records every statement and parameter list; returns canned rows, run results or an error. */
class FakeDb implements Db {
  readonly calls: Call[] = [];
  rows: unknown[] = [];
  runResult: RunResult = { changes: 1, lastInsertRowid: 7 };
  runError: unknown = undefined;

  exec(sql: string): void {
    this.calls.push({ method: 'exec', sql, params: [] });
  }

  run(sql: string, params: readonly SqlValue[] = []): RunResult {
    this.calls.push({ method: 'run', sql, params });
    if (this.runError !== undefined) {
      throw this.runError;
    }
    return this.runResult;
  }

  get<T>(sql: string, params: readonly SqlValue[] = []): T | undefined {
    this.calls.push({ method: 'get', sql, params });
    return this.rows[0] as T | undefined;
  }

  all<T>(sql: string, params: readonly SqlValue[] = []): T[] {
    this.calls.push({ method: 'all', sql, params });
    return this.rows as T[];
  }

  lastCall(): Call {
    const call = this.calls[this.calls.length - 1];
    if (call === undefined) {
      throw new Error('no call recorded');
    }
    return call;
  }
}

/**
 * Checks that a statement uses one `?` per bound value, that the values are passed as
 * parameters, and that no value was joined into the SQL text.
 */
function expectParameterised(call: Call, values: SqlValue[]): void {
  const placeholders = call.sql.split('?').length - 1;
  expect(placeholders).toBe(values.length);
  expect(call.params).toEqual(values);
  for (const value of values) {
    if (typeof value === 'string') {
      expect(call.sql).not.toContain(value);
    }
  }
}

/** Builds the error shape better-sqlite3 throws for a unique index violation. */
function uniqueViolation(message: string): Error {
  return Object.assign(new Error(message), { code: 'SQLITE_CONSTRAINT_UNIQUE' });
}

const CREATED_AT = '2026-12-02T10:00:00.000Z';
const TRIP_ID = 12;
const OTHER_TRIP_ID = 13;
const PERSON_ID = 5;
const OWNER_ID = 1;
const OTHER_OWNER_ID = 2;

describe('F3.R3 insertPerson repository', () => {
  it('F3.R3 insertPerson uses ? placeholders and passes name, name key, time, trip and owner as parameters', () => {
    const db = new FakeDb();

    insertPerson(db, {
      tripId: TRIP_ID,
      ownerId: OWNER_ID,
      name: 'Sam',
      nameKey: 'sam',
      createdAt: CREATED_AT,
    });

    expectParameterised(db.lastCall(), ['Sam', 'sam', CREATED_AT, TRIP_ID, OWNER_ID]);
    expect(db.lastCall().sql).toContain('INSERT INTO people');
  });

  it('F3.AC9 insertPerson only inserts from trips the owner has', () => {
    const db = new FakeDb();

    insertPerson(db, {
      tripId: TRIP_ID,
      ownerId: OTHER_OWNER_ID,
      name: 'Sam',
      nameKey: 'sam',
      createdAt: CREATED_AT,
    });

    expect(db.lastCall().sql).toContain('SELECT id, ?, ?, ? FROM trips WHERE id = ? AND owner_id = ?');
    expect(db.lastCall().params).toEqual(['Sam', 'sam', CREATED_AT, TRIP_ID, OTHER_OWNER_ID]);
  });

  it('F3.R4 insertPerson returns the new ID', () => {
    const db = new FakeDb();

    expect(
      insertPerson(db, {
        tripId: TRIP_ID,
        ownerId: OWNER_ID,
        name: 'Lee',
        nameKey: 'lee',
        createdAt: CREATED_AT,
      }),
    ).toBe(7);
  });

  it('F3.AC9 insertPerson returns undefined when no row was inserted (trip not owned)', () => {
    const db = new FakeDb();
    db.runResult = { changes: 0, lastInsertRowid: 0 };

    expect(
      insertPerson(db, {
        tripId: TRIP_ID,
        ownerId: OTHER_OWNER_ID,
        name: 'Lee',
        nameKey: 'lee',
        createdAt: CREATED_AT,
      }),
    ).toBeUndefined();
  });

  it('F3.AC4 insertPerson throws DuplicatePersonError when the unique index rejects the row', () => {
    const db = new FakeDb();
    db.runError = uniqueViolation('UNIQUE constraint failed: people.trip_id, people.name_key');

    expect(() =>
      insertPerson(db, {
        tripId: TRIP_ID,
        ownerId: OWNER_ID,
        name: 'sam',
        nameKey: 'sam',
        createdAt: CREATED_AT,
      }),
    ).toThrow(DuplicatePersonError);
  });

  it('F3.AC4 insertPerson passes other database errors through unchanged', () => {
    const db = new FakeDb();
    const other = new Error('disk I/O error');
    db.runError = other;

    expect(() =>
      insertPerson(db, {
        tripId: TRIP_ID,
        ownerId: OWNER_ID,
        name: 'Sam',
        nameKey: 'sam',
        createdAt: CREATED_AT,
      }),
    ).toThrow(other);
  });

  it('F3.AC4 insertPerson does not map a unique violation on another table to DuplicatePersonError', () => {
    const db = new FakeDb();
    db.runError = uniqueViolation('UNIQUE constraint failed: users.email');

    expect(() =>
      insertPerson(db, {
        tripId: TRIP_ID,
        ownerId: OWNER_ID,
        name: 'Sam',
        nameKey: 'sam',
        createdAt: CREATED_AT,
      }),
    ).not.toThrow(DuplicatePersonError);
  });
});

describe('F3.AC5 listPeopleByTrip repository', () => {
  it('F3.AC5 listPeopleByTrip sends the trip ID and owner ID as parameters and joins trips to filter by owner', () => {
    const db = new FakeDb();

    listPeopleByTrip(db, TRIP_ID, OWNER_ID);

    expectParameterised(db.lastCall(), [TRIP_ID, OWNER_ID]);
    expect(db.lastCall().sql).toContain('JOIN trips t ON t.id = p.trip_id');
    expect(db.lastCall().sql).toContain('WHERE p.trip_id = ? AND t.owner_id = ?');
  });

  it('F3.AC5 listPeopleByTrip orders by created_at ASC, then id ASC', () => {
    const db = new FakeDb();

    listPeopleByTrip(db, TRIP_ID, OWNER_ID);

    expect(db.lastCall().sql).toContain('ORDER BY p.created_at ASC, p.id ASC');
  });

  it('F3.AC5 listPeopleByTrip keeps the order the rows come back in and maps them', () => {
    const db = new FakeDb();
    db.rows = [
      { id: 1, trip_id: TRIP_ID, name: 'Sam', created_at: '2026-12-01T09:00:00.000Z' },
      { id: 2, trip_id: TRIP_ID, name: 'Lee', created_at: CREATED_AT },
    ];

    expect(listPeopleByTrip(db, TRIP_ID, OWNER_ID)).toEqual([
      { id: 1, tripId: TRIP_ID, name: 'Sam', createdAt: '2026-12-01T09:00:00.000Z' },
      { id: 2, tripId: TRIP_ID, name: 'Lee', createdAt: CREATED_AT },
    ]);
  });

  it('F3.AC5 listPeopleByTrip returns an empty list when the trip has no people', () => {
    const db = new FakeDb();

    expect(listPeopleByTrip(db, OTHER_TRIP_ID, OWNER_ID)).toEqual([]);
    expect(db.lastCall().params).toEqual([OTHER_TRIP_ID, OWNER_ID]);
  });

  it('F3.AC9 listPeopleByTrip passes the other owner ID, so another user gets no rows', () => {
    const db = new FakeDb();

    listPeopleByTrip(db, TRIP_ID, OTHER_OWNER_ID);

    expect(db.lastCall().params).toEqual([TRIP_ID, OTHER_OWNER_ID]);
  });
});

describe('F3.AC9 findPersonOnTrip repository', () => {
  it('F3.AC9 findPersonOnTrip sends the person, trip and owner IDs as parameters and filters by owner through trips', () => {
    const db = new FakeDb();

    findPersonOnTrip(db, PERSON_ID, TRIP_ID, OWNER_ID);

    expectParameterised(db.lastCall(), [PERSON_ID, TRIP_ID, OWNER_ID]);
    expect(db.lastCall().sql).toContain('JOIN trips t ON t.id = p.trip_id');
    expect(db.lastCall().sql).toContain('WHERE p.id = ? AND p.trip_id = ? AND t.owner_id = ?');
  });

  it('F3.AC9 findPersonOnTrip returns undefined when the row is missing or on another trip', () => {
    const db = new FakeDb();

    expect(findPersonOnTrip(db, PERSON_ID, OTHER_TRIP_ID, OWNER_ID)).toBeUndefined();
  });

  it('F3.AC9 findPersonOnTrip maps the row to id, tripId, name and createdAt only', () => {
    const db = new FakeDb();
    db.rows = [{ id: PERSON_ID, trip_id: TRIP_ID, name: 'Sam', created_at: CREATED_AT, name_key: 'sam' }];

    expect(findPersonOnTrip(db, PERSON_ID, TRIP_ID, OWNER_ID)).toEqual({
      id: PERSON_ID,
      tripId: TRIP_ID,
      name: 'Sam',
      createdAt: CREATED_AT,
    });
  });
});

describe('F3.R9 deletePersonById repository', () => {
  it('F3.R9 deletePersonById uses ? placeholders and passes the person, trip and owner IDs as parameters', () => {
    const db = new FakeDb();

    deletePersonById(db, PERSON_ID, TRIP_ID, OWNER_ID);

    expectParameterised(db.lastCall(), [PERSON_ID, TRIP_ID, OWNER_ID]);
    expect(db.lastCall().sql).toContain(
      'DELETE FROM people WHERE id = ? AND trip_id = ? AND trip_id IN (SELECT id FROM trips WHERE owner_id = ?)',
    );
  });

  it('F3.AC9 deletePersonById filters by trip, so a person on another trip is not deleted', () => {
    const db = new FakeDb();
    db.runResult = { changes: 0, lastInsertRowid: 0 };

    expect(deletePersonById(db, PERSON_ID, OTHER_TRIP_ID, OWNER_ID)).toBe(false);
    expect(db.lastCall().params).toEqual([PERSON_ID, OTHER_TRIP_ID, OWNER_ID]);
  });

  it('F3.AC9 deletePersonById filters by owner, so another user cannot delete the person', () => {
    const db = new FakeDb();
    db.runResult = { changes: 0, lastInsertRowid: 0 };

    expect(deletePersonById(db, PERSON_ID, TRIP_ID, OTHER_OWNER_ID)).toBe(false);
    expect(db.lastCall().params).toEqual([PERSON_ID, TRIP_ID, OTHER_OWNER_ID]);
  });

  it('F3.R9 deletePersonById returns true when a row was removed and false when none matched', () => {
    const db = new FakeDb();
    db.runResult = { changes: 1, lastInsertRowid: 0 };
    expect(deletePersonById(db, PERSON_ID, TRIP_ID, OWNER_ID)).toBe(true);

    db.runResult = { changes: 0, lastInsertRowid: 0 };
    expect(deletePersonById(db, PERSON_ID, TRIP_ID, OWNER_ID)).toBe(false);
  });
});

describe('F4.AC12 expense usage check', () => {
  it('F4.AC12 expenseUsesPerson sends the person ID and owner ID twice, checks payers and participants, and is false when no row is found', () => {
    const db = new FakeDb();

    expect(expenseUsesPerson(db, PERSON_ID, OWNER_ID)).toBe(false);

    expectParameterised(db.lastCall(), [PERSON_ID, OWNER_ID, PERSON_ID, OWNER_ID]);
    expect(db.lastCall().sql).toContain('FROM expenses e JOIN trips t ON t.id = e.trip_id WHERE e.payer_id = ? AND t.owner_id = ?');
    expect(db.lastCall().sql).toContain('FROM expense_participants ep JOIN expenses e ON e.id = ep.expense_id JOIN trips t ON t.id = e.trip_id WHERE ep.person_id = ? AND t.owner_id = ?');

    db.rows = [{ 1: 1 }];
    expect(expenseUsesPerson(db, PERSON_ID, OWNER_ID)).toBe(true);
  });

  it('F4.AC12 expenseUsesPerson joins trips in both halves and filters each half by the owner ID', () => {
    const db = new FakeDb();

    expenseUsesPerson(db, PERSON_ID, OWNER_ID);

    const [payerHalf, participantHalf] = db.lastCall().sql.split('UNION');
    expect(payerHalf).toContain('JOIN trips t ON t.id = e.trip_id');
    expect(payerHalf).toContain('t.owner_id = ?');
    expect(participantHalf).toContain('JOIN trips t ON t.id = e.trip_id');
    expect(participantHalf).toContain('t.owner_id = ?');
  });

  it('F4.AC12 expenseUsesPerson sends the owner ID as a parameter in both halves, not in the SQL text', () => {
    const db = new FakeDb();
    const otherOwner = 99;

    expenseUsesPerson(db, PERSON_ID, otherOwner);

    expect(db.lastCall().params).toEqual([PERSON_ID, otherOwner, PERSON_ID, otherOwner]);
    expect(db.lastCall().sql).not.toContain(String(otherOwner));
  });

  it('F4.AC12 isPersonInUse reports true when the registered expense check finds a row, and false when it finds none', () => {
    const db = new FakeDb();

    expect(isPersonInUse(db, PERSON_ID, OWNER_ID)).toBe(false);
    expect(db.calls).toHaveLength(2);
    expect(db.calls[0]).toBeDefined();
    expectParameterised(db.calls[0] as Call, [PERSON_ID, OWNER_ID, PERSON_ID, OWNER_ID]);
    expect(db.calls[0]?.sql).toContain('FROM expenses e JOIN trips t');
    expect(db.calls[1]?.params).toEqual([PERSON_ID, OWNER_ID, PERSON_ID, OWNER_ID]);
    expect(db.calls[1]?.sql).toContain('FROM payments p JOIN trips t');

    db.rows = [{ 1: 1 }];
    expect(isPersonInUse(db, PERSON_ID, OWNER_ID)).toBe(true);
  });
});

describe('F6.AC8 payment usage check', () => {
  it('F6.AC8 paymentUsesPerson is true for a payer or receiver row, false when neither matches, and filters both halves by owner through trips', () => {
    const db = new FakeDb();

    expect(paymentUsesPerson(db, PERSON_ID, OWNER_ID)).toBe(false);
    expectParameterised(db.lastCall(), [PERSON_ID, OWNER_ID, PERSON_ID, OWNER_ID]);

    const [payerHalf, receiverHalf] = db.lastCall().sql.split('UNION');
    expect(payerHalf).toContain('FROM payments p JOIN trips t ON t.id = p.trip_id WHERE p.payer_id = ? AND t.owner_id = ?');
    expect(receiverHalf).toContain('FROM payments p JOIN trips t ON t.id = p.trip_id WHERE p.receiver_id = ? AND t.owner_id = ?');

    db.rows = [{ 1: 1 }];
    expect(paymentUsesPerson(db, PERSON_ID, OWNER_ID)).toBe(true);
  });

  it('F6.AC8 paymentUsesPerson sends the owner ID as a parameter, not in the SQL text, so another user never counts', () => {
    const db = new FakeDb();
    const otherOwner = 99;

    expect(paymentUsesPerson(db, PERSON_ID, otherOwner)).toBe(false);

    expect(db.lastCall().params).toEqual([PERSON_ID, otherOwner, PERSON_ID, otherOwner]);
    expect(db.lastCall().sql).not.toContain(String(otherOwner));
  });
});

describe('F3.AC8 in-use check (base case)', () => {
  it('F3.AC8 isPersonInUse returns false when no usage checks are registered', () => {
    const db = new FakeDb();

    expect(isPersonInUseBy([], db, PERSON_ID, OWNER_ID)).toBe(false);
    expect(db.calls).toHaveLength(0);
  });

  it('F3.AC8 isPersonInUseBy returns true when any check reports the person is in use', () => {
    const db = new FakeDb();
    const unused: UsageCheck = () => false;
    const used: UsageCheck = () => true;

    expect(isPersonInUseBy([unused, used], db, PERSON_ID, OWNER_ID)).toBe(true);
  });

  it('F3.AC8 isPersonInUseBy passes the database, person ID and owner ID to each check', () => {
    const db = new FakeDb();
    const seen: Array<{ db: Db; personId: number; ownerId: number }> = [];
    const check: UsageCheck = (checkDb, personId, ownerId) => {
      seen.push({ db: checkDb, personId, ownerId });
      return false;
    };

    expect(isPersonInUseBy([check], db, PERSON_ID, OWNER_ID)).toBe(false);
    expect(seen).toEqual([{ db, personId: PERSON_ID, ownerId: OWNER_ID }]);
  });
});
