import { describe, expect, it } from 'vitest';
import {
  deletePaymentById,
  findPaymentOnTrip,
  insertPayment,
  listPaymentsByTrip,
} from './payments.ts';
import type { Db, RunResult, SqlValue } from '../open.ts';

interface Call {
  method: 'exec' | 'run' | 'get' | 'all';
  sql: string;
  params: readonly SqlValue[];
}

/**
 * Fake Db. Records every statement and parameter list. Rows are chosen by the SQL text so each
 * query can return its own rows.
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
const PAYMENT_ID = 21;
const PAYER_ID = 5;
const RECEIVER_ID = 6;
const OWNER_ID = 1;
const OTHER_OWNER_ID = 2;
const AMOUNT_CENTS = 1500;

const LIST_SQL_START = 'SELECT p.id, p.trip_id';

describe('F6.R8 insertPayment repository', () => {
  it('F6.AC10 insertPayment uses ? placeholders and passes the values as parameters', () => {
    const db = new FakeDb();

    insertPayment(db, {
      tripId: TRIP_ID,
      ownerId: OWNER_ID,
      payerId: PAYER_ID,
      receiverId: RECEIVER_ID,
      amountCents: AMOUNT_CENTS,
      createdAt: CREATED_AT,
    });

    expectParameterised(db.lastCall(), [PAYER_ID, RECEIVER_ID, AMOUNT_CENTS, CREATED_AT, TRIP_ID, OWNER_ID]);
    expect(db.lastCall().sql).toContain('INSERT INTO payments');
  });

  it('F6.AC10 insertPayment only inserts from a trip the owner has, joining trips on t.owner_id', () => {
    const db = new FakeDb();

    insertPayment(db, {
      tripId: TRIP_ID,
      ownerId: OTHER_OWNER_ID,
      payerId: PAYER_ID,
      receiverId: RECEIVER_ID,
      amountCents: AMOUNT_CENTS,
      createdAt: CREATED_AT,
    });

    expect(db.lastCall().sql).toContain('FROM trips t WHERE t.id = ? AND t.owner_id = ?');
    expect(db.lastCall().params).toEqual([PAYER_ID, RECEIVER_ID, AMOUNT_CENTS, CREATED_AT, TRIP_ID, OTHER_OWNER_ID]);
  });

  it('F6.R8 insertPayment returns the new ID', () => {
    const db = new FakeDb();

    expect(
      insertPayment(db, {
        tripId: TRIP_ID,
        ownerId: OWNER_ID,
        payerId: PAYER_ID,
        receiverId: RECEIVER_ID,
        amountCents: AMOUNT_CENTS,
        createdAt: CREATED_AT,
      }),
    ).toBe(7);
  });

  it('F6.AC10 insertPayment returns undefined when no row was inserted (trip not owned)', () => {
    const db = new FakeDb();
    db.runResult = { changes: 0, lastInsertRowid: 0 };

    expect(
      insertPayment(db, {
        tripId: TRIP_ID,
        ownerId: OTHER_OWNER_ID,
        payerId: PAYER_ID,
        receiverId: RECEIVER_ID,
        amountCents: AMOUNT_CENTS,
        createdAt: CREATED_AT,
      }),
    ).toBeUndefined();
  });
});

describe('F6.AC14 listPaymentsByTrip repository', () => {
  it('F6.AC14 listPaymentsByTrip orders by created_at DESC, then id DESC', () => {
    const db = new FakeDb();

    listPaymentsByTrip(db, TRIP_ID, OWNER_ID);

    expect(db.calls[0]?.sql).toContain('ORDER BY p.created_at DESC, p.id DESC');
  });

  it('F6.AC10 listPaymentsByTrip sends the trip ID and owner ID as parameters and joins trips on t.owner_id', () => {
    const db = new FakeDb();

    listPaymentsByTrip(db, TRIP_ID, OWNER_ID);

    expect(db.calls[0]).toBeDefined();
    expectParameterised(db.calls[0] as Call, [TRIP_ID, OWNER_ID]);
    expect(db.calls[0]?.sql).toContain('JOIN trips t ON t.id = p.trip_id');
    expect(db.calls[0]?.sql).toContain('WHERE p.trip_id = ? AND t.owner_id = ?');
  });

  it('F6.AC14 listPaymentsByTrip joins people for the payer and receiver names', () => {
    const db = new FakeDb();

    listPaymentsByTrip(db, TRIP_ID, OWNER_ID);

    expect(db.calls[0]?.sql).toContain('JOIN people pa ON pa.id = p.payer_id');
    expect(db.calls[0]?.sql).toContain('JOIN people pr ON pr.id = p.receiver_id');
  });

  it('F6.AC14 listPaymentsByTrip keeps the row order and maps the names, IDs and amount', () => {
    const db = new FakeDb();
    db.rowsFor = (sql) =>
      sql.startsWith(LIST_SQL_START)
        ? [
            {
              id: 30,
              trip_id: TRIP_ID,
              payer_id: PAYER_ID,
              receiver_id: RECEIVER_ID,
              amount_cents: 900,
              created_at: LATER_AT,
              payer_name: 'Sam',
              receiver_name: 'Lee',
            },
            {
              id: PAYMENT_ID,
              trip_id: TRIP_ID,
              payer_id: RECEIVER_ID,
              receiver_id: PAYER_ID,
              amount_cents: 400,
              created_at: CREATED_AT,
              payer_name: 'Lee',
              receiver_name: 'Sam',
            },
          ]
        : [];

    expect(listPaymentsByTrip(db, TRIP_ID, OWNER_ID)).toEqual([
      {
        id: 30,
        tripId: TRIP_ID,
        payerId: PAYER_ID,
        payerName: 'Sam',
        receiverId: RECEIVER_ID,
        receiverName: 'Lee',
        amountCents: 900,
        createdAt: LATER_AT,
      },
      {
        id: PAYMENT_ID,
        tripId: TRIP_ID,
        payerId: RECEIVER_ID,
        payerName: 'Lee',
        receiverId: PAYER_ID,
        receiverName: 'Sam',
        amountCents: 400,
        createdAt: CREATED_AT,
      },
    ]);
  });

  it('F6.AC10 listPaymentsByTrip passes the other owner ID, so another user gets no payments', () => {
    const db = new FakeDb();

    expect(listPaymentsByTrip(db, TRIP_ID, OTHER_OWNER_ID)).toEqual([]);
    expect(db.calls[0]?.params).toEqual([TRIP_ID, OTHER_OWNER_ID]);
  });
});

describe('F6.AC10 findPaymentOnTrip repository', () => {
  it('F6.AC10 findPaymentOnTrip sends the payment, trip and owner IDs as parameters and joins trips on t.owner_id', () => {
    const db = new FakeDb();

    findPaymentOnTrip(db, PAYMENT_ID, TRIP_ID, OWNER_ID);

    expectParameterised(db.lastCall(), [PAYMENT_ID, TRIP_ID, OWNER_ID]);
    expect(db.lastCall().sql).toContain('JOIN trips t ON t.id = p.trip_id');
    expect(db.lastCall().sql).toContain('WHERE p.id = ? AND p.trip_id = ? AND t.owner_id = ?');
  });

  it('F6.AC10 findPaymentOnTrip returns undefined when no row matches', () => {
    const db = new FakeDb();

    expect(findPaymentOnTrip(db, PAYMENT_ID, OTHER_TRIP_ID, OWNER_ID)).toBeUndefined();
  });

  it('F6.R8 findPaymentOnTrip maps the row to the payment fields', () => {
    const db = new FakeDb();
    db.rowsFor = () => [
      {
        id: PAYMENT_ID,
        trip_id: TRIP_ID,
        payer_id: PAYER_ID,
        receiver_id: RECEIVER_ID,
        amount_cents: AMOUNT_CENTS,
        created_at: CREATED_AT,
      },
    ];

    expect(findPaymentOnTrip(db, PAYMENT_ID, TRIP_ID, OWNER_ID)).toEqual({
      id: PAYMENT_ID,
      tripId: TRIP_ID,
      payerId: PAYER_ID,
      receiverId: RECEIVER_ID,
      amountCents: AMOUNT_CENTS,
      createdAt: CREATED_AT,
    });
  });
});

describe('F6.R9 deletePaymentById repository', () => {
  it('F6.AC10 deletePaymentById uses ? placeholders and sends the owner ID through trips', () => {
    const db = new FakeDb();

    deletePaymentById(db, PAYMENT_ID, TRIP_ID, OWNER_ID);

    expectParameterised(db.lastCall(), [PAYMENT_ID, TRIP_ID, OWNER_ID]);
    expect(db.lastCall().sql).toContain('DELETE FROM payments WHERE id = ? AND trip_id = ?');
    expect(db.lastCall().sql).toContain('FROM trips t WHERE t.owner_id = ?');
  });

  it('F6.AC10 deletePaymentById passes another owner, so another user cannot delete the payment', () => {
    const db = new FakeDb();
    db.runResult = { changes: 0, lastInsertRowid: 0 };

    expect(deletePaymentById(db, PAYMENT_ID, TRIP_ID, OTHER_OWNER_ID)).toBe(false);
    expect(db.lastCall().params).toEqual([PAYMENT_ID, TRIP_ID, OTHER_OWNER_ID]);
  });

  it('F6.R9 deletePaymentById returns true when a row was removed and false when none matched', () => {
    const db = new FakeDb();
    expect(deletePaymentById(db, PAYMENT_ID, TRIP_ID, OWNER_ID)).toBe(true);

    db.runResult = { changes: 0, lastInsertRowid: 0 };
    expect(deletePaymentById(db, PAYMENT_ID, TRIP_ID, OWNER_ID)).toBe(false);
  });
});
