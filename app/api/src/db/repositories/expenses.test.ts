import { describe, expect, it } from 'vitest';
import {
  deleteExpenseById,
  findExpenseOnTrip,
  insertExpense,
  insertShare,
  listExpensesByTrip,
} from './expenses.ts';
import type { Db, RunResult, SqlValue } from '../open.ts';

interface Call {
  method: 'exec' | 'run' | 'get' | 'all';
  sql: string;
  params: readonly SqlValue[];
}

/**
 * Fake Db. Records every statement and parameter list. Rows are chosen by the SQL text so the list
 * query and the shares query can each return their own rows.
 */
class FakeDb implements Db {
  readonly calls: Call[] = [];
  runResult: RunResult = { changes: 1, lastInsertRowid: 7 };
  rowsFor: (sql: string) => unknown[] = () => [];

  exec(sql: string): void {
    this.calls.push({ method: 'exec', sql, params: [] });
  }

  run(sql: string, params: readonly SqlValue[] = []): RunResult {
    this.calls.push({ method: 'run', sql, params });
    return this.runResult;
  }

  get<T>(sql: string, params: readonly SqlValue[] = []): T | undefined {
    this.calls.push({ method: 'get', sql, params });
    return this.rowsFor(sql)[0] as T | undefined;
  }

  all<T>(sql: string, params: readonly SqlValue[] = []): T[] {
    this.calls.push({ method: 'all', sql, params });
    return this.rowsFor(sql) as T[];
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

const CREATED_AT = '2026-12-02T10:00:00.000Z';
const LATER_AT = '2026-12-03T09:00:00.000Z';
const TRIP_ID = 12;
const OTHER_TRIP_ID = 13;
const EXPENSE_ID = 21;
const PERSON_ID = 5;
const OTHER_PERSON_ID = 6;
const OWNER_ID = 1;
const OTHER_OWNER_ID = 2;

const LIST_SQL_START = 'SELECT e.id, e.trip_id';
const SHARES_SQL_START = 'SELECT ep.expense_id';

describe('F4.R9 insertExpense repository', () => {
  it('F4.AC13 insertExpense uses ? placeholders and passes the values as parameters', () => {
    const db = new FakeDb();

    insertExpense(db, {
      tripId: TRIP_ID,
      ownerId: OWNER_ID,
      description: 'Dinner',
      amountCents: 4550,
      payerId: PERSON_ID,
      createdAt: CREATED_AT,
    });

    expectParameterised(db.lastCall(), ['Dinner', 4550, PERSON_ID, CREATED_AT, TRIP_ID, OWNER_ID]);
    expect(db.lastCall().sql).toContain('INSERT INTO expenses');
  });

  it('F4.AC13 insertExpense only inserts from trips the owner has, by owner_id', () => {
    const db = new FakeDb();

    insertExpense(db, {
      tripId: TRIP_ID,
      ownerId: OTHER_OWNER_ID,
      description: 'Taxi',
      amountCents: 1200,
      payerId: PERSON_ID,
      createdAt: CREATED_AT,
    });

    expect(db.lastCall().sql).toContain(
      'SELECT id, ?, ?, ?, ? FROM trips WHERE id = ? AND owner_id = ?',
    );
    expect(db.lastCall().params).toEqual(['Taxi', 1200, PERSON_ID, CREATED_AT, TRIP_ID, OTHER_OWNER_ID]);
  });

  it('F4.R9 insertExpense returns the new ID', () => {
    const db = new FakeDb();

    expect(
      insertExpense(db, {
        tripId: TRIP_ID,
        ownerId: OWNER_ID,
        description: 'Taxi',
        amountCents: 1200,
        payerId: PERSON_ID,
        createdAt: CREATED_AT,
      }),
    ).toBe(7);
  });

  it('F4.AC13 insertExpense returns undefined when no row was inserted (trip not owned)', () => {
    const db = new FakeDb();
    db.runResult = { changes: 0, lastInsertRowid: 0 };

    expect(
      insertExpense(db, {
        tripId: TRIP_ID,
        ownerId: OTHER_OWNER_ID,
        description: 'Taxi',
        amountCents: 1200,
        payerId: PERSON_ID,
        createdAt: CREATED_AT,
      }),
    ).toBeUndefined();
  });
});

describe('F4.R11 insertShare repository', () => {
  it('F4.AC13 insertShare uses ? placeholders and passes the values as parameters', () => {
    const db = new FakeDb();

    insertShare(db, { expenseId: EXPENSE_ID, ownerId: OWNER_ID, personId: PERSON_ID, shareCents: 2275 });

    expectParameterised(db.lastCall(), [PERSON_ID, 2275, EXPENSE_ID, OWNER_ID]);
    expect(db.lastCall().sql).toContain('INSERT INTO expense_participants');
  });

  it('F4.AC13 insertShare only writes for an expense on a trip the owner has', () => {
    const db = new FakeDb();

    insertShare(db, { expenseId: EXPENSE_ID, ownerId: OTHER_OWNER_ID, personId: PERSON_ID, shareCents: 0 });

    expect(db.lastCall().sql).toContain(
      'SELECT e.id, ?, ? FROM expenses e JOIN trips t ON t.id = e.trip_id WHERE e.id = ? AND t.owner_id = ?',
    );
    expect(db.lastCall().params).toEqual([PERSON_ID, 0, EXPENSE_ID, OTHER_OWNER_ID]);
  });

  it('F4.R11 insertShare returns true when a row was written', () => {
    const db = new FakeDb();

    expect(insertShare(db, { expenseId: EXPENSE_ID, ownerId: OWNER_ID, personId: PERSON_ID, shareCents: 100 })).toBe(
      true,
    );
  });

  it('F4.AC13 insertShare returns false when the fake Db reports zero changes', () => {
    const db = new FakeDb();
    db.runResult = { changes: 0, lastInsertRowid: 0 };

    expect(insertShare(db, { expenseId: EXPENSE_ID, ownerId: OTHER_OWNER_ID, personId: PERSON_ID, shareCents: 100 })).toBe(
      false,
    );
  });
});

describe('F4.AC10 listExpensesByTrip repository', () => {
  it('F4.AC10 listExpensesByTrip orders by created_at DESC, then id DESC', () => {
    const db = new FakeDb();

    listExpensesByTrip(db, TRIP_ID, OWNER_ID);

    expect(db.calls[0]?.sql).toContain('ORDER BY e.created_at DESC, e.id DESC');
  });

  it('F4.AC10 listExpensesByTrip sends the trip ID and owner ID as parameters and joins trips and the payer', () => {
    const db = new FakeDb();

    listExpensesByTrip(db, TRIP_ID, OWNER_ID);

    expect(db.calls[0]).toBeDefined();
    expectParameterised(db.calls[0] as Call, [TRIP_ID, OWNER_ID]);
    expect(db.calls[0]?.sql).toContain('JOIN trips t ON t.id = e.trip_id');
    expect(db.calls[0]?.sql).toContain('JOIN people p ON p.id = e.payer_id');
    expect(db.calls[0]?.sql).toContain('WHERE e.trip_id = ? AND t.owner_id = ?');
  });

  it('F4.AC13 listExpensesByTrip filters every query by owner_id, including the shares query', () => {
    const db = new FakeDb();
    db.rowsFor = (sql) => (sql.startsWith(LIST_SQL_START) ? [expenseRow(EXPENSE_ID)] : []);

    listExpensesByTrip(db, TRIP_ID, OWNER_ID);

    expect(db.calls).toHaveLength(2);
    for (const call of db.calls) {
      expect(call.sql).toContain('owner_id');
      expect(call.params).toEqual([TRIP_ID, OWNER_ID]);
    }
    expect(db.calls[1]?.sql).toContain('JOIN trips t ON t.id = e.trip_id');
    expect(db.calls[1]?.sql).toContain('WHERE e.trip_id = ? AND t.owner_id = ?');
  });

  it('F4.AC10 listExpensesByTrip keeps the row order and maps the payer name and shares', () => {
    const db = new FakeDb();
    db.rowsFor = (sql) => {
      if (sql.startsWith(LIST_SQL_START)) {
        return [
          expenseRow(30, LATER_AT, 'Lee'),
          expenseRow(EXPENSE_ID, CREATED_AT, 'Sam'),
        ];
      }
      if (sql.startsWith(SHARES_SQL_START)) {
        return [
          { expense_id: 30, person_id: PERSON_ID, share_cents: 1000 },
          { expense_id: 30, person_id: OTHER_PERSON_ID, share_cents: 1000 },
          { expense_id: EXPENSE_ID, person_id: PERSON_ID, share_cents: 500 },
        ];
      }
      return [];
    };

    expect(listExpensesByTrip(db, TRIP_ID, OWNER_ID)).toEqual([
      {
        id: 30,
        tripId: TRIP_ID,
        description: 'Dinner',
        amountCents: 2000,
        payerId: PERSON_ID,
        payerName: 'Lee',
        createdAt: LATER_AT,
        shares: [
          { personId: PERSON_ID, shareCents: 1000 },
          { personId: OTHER_PERSON_ID, shareCents: 1000 },
        ],
      },
      {
        id: EXPENSE_ID,
        tripId: TRIP_ID,
        description: 'Dinner',
        amountCents: 2000,
        payerId: PERSON_ID,
        payerName: 'Sam',
        createdAt: CREATED_AT,
        shares: [{ personId: PERSON_ID, shareCents: 500 }],
      },
    ]);
  });

  it('F4.AC13 listExpensesByTrip returns an empty list and skips the shares query when there are no expenses', () => {
    const db = new FakeDb();

    expect(listExpensesByTrip(db, OTHER_TRIP_ID, OWNER_ID)).toEqual([]);
    expect(db.calls).toHaveLength(1);
  });

  it('F4.AC13 listExpensesByTrip passes the other owner ID, so another user gets no expenses', () => {
    const db = new FakeDb();

    expect(listExpensesByTrip(db, TRIP_ID, OTHER_OWNER_ID)).toEqual([]);
    expect(db.calls[0]?.params).toEqual([TRIP_ID, OTHER_OWNER_ID]);
  });
});

describe('F4.AC13 findExpenseOnTrip repository', () => {
  it('F4.AC13 findExpenseOnTrip sends the expense, trip and owner IDs as parameters and filters by owner through trips', () => {
    const db = new FakeDb();

    findExpenseOnTrip(db, EXPENSE_ID, TRIP_ID, OWNER_ID);

    expectParameterised(db.lastCall(), [EXPENSE_ID, TRIP_ID, OWNER_ID]);
    expect(db.lastCall().sql).toContain('JOIN trips t ON t.id = e.trip_id');
    expect(db.lastCall().sql).toContain('WHERE e.id = ? AND e.trip_id = ? AND t.owner_id = ?');
  });

  it('F4.AC13 findExpenseOnTrip returns undefined when no row matches', () => {
    const db = new FakeDb();

    expect(findExpenseOnTrip(db, EXPENSE_ID, OTHER_TRIP_ID, OWNER_ID)).toBeUndefined();
  });

  it('F4.R9 findExpenseOnTrip maps the row to the expense fields', () => {
    const db = new FakeDb();
    db.rowsFor = () => [expenseRow(EXPENSE_ID)];

    expect(findExpenseOnTrip(db, EXPENSE_ID, TRIP_ID, OWNER_ID)).toEqual({
      id: EXPENSE_ID,
      tripId: TRIP_ID,
      description: 'Dinner',
      amountCents: 2000,
      payerId: PERSON_ID,
      createdAt: CREATED_AT,
    });
  });
});

describe('F4.R10 deleteExpenseById repository', () => {
  it('F4.AC13 deleteExpenseById uses ? placeholders and filters by trip and owner', () => {
    const db = new FakeDb();

    deleteExpenseById(db, EXPENSE_ID, TRIP_ID, OWNER_ID);

    expectParameterised(db.lastCall(), [EXPENSE_ID, TRIP_ID, OWNER_ID]);
    expect(db.lastCall().sql).toContain(
      'DELETE FROM expenses WHERE id = ? AND trip_id = ? AND trip_id IN (SELECT id FROM trips WHERE owner_id = ?)',
    );
  });

  it('F4.AC13 deleteExpenseById passes another owner, so another user cannot delete the expense', () => {
    const db = new FakeDb();
    db.runResult = { changes: 0, lastInsertRowid: 0 };

    expect(deleteExpenseById(db, EXPENSE_ID, TRIP_ID, OTHER_OWNER_ID)).toBe(false);
    expect(db.lastCall().params).toEqual([EXPENSE_ID, TRIP_ID, OTHER_OWNER_ID]);
  });

  it('F4.R10 deleteExpenseById returns true when a row was removed and false when none matched', () => {
    const db = new FakeDb();
    expect(deleteExpenseById(db, EXPENSE_ID, TRIP_ID, OWNER_ID)).toBe(true);

    db.runResult = { changes: 0, lastInsertRowid: 0 };
    expect(deleteExpenseById(db, EXPENSE_ID, TRIP_ID, OWNER_ID)).toBe(false);
  });
});

/** A list or find row as better-sqlite3 returns it (snake_case columns). */
function expenseRow(id: number, createdAt: string = CREATED_AT, payerName = 'Sam') {
  return {
    id,
    trip_id: TRIP_ID,
    description: 'Dinner',
    amount_cents: 2000,
    payer_id: PERSON_ID,
    created_at: createdAt,
    payer_name: payerName,
  };
}
