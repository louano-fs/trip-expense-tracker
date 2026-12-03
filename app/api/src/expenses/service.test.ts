import { describe, expect, it } from 'vitest';
import type { Clock } from '../auth/sessions.ts';
import type { PersonStore, StoredPerson } from '../people/store.ts';
import type { StoredTrip, TripStore } from '../trips/store.ts';
import {
  addExpense,
  deleteExpense,
  listExpenses,
  PARTICIPANTS_REQUIRED_MESSAGE,
  PAYER_REQUIRED_MESSAGE,
  PERSON_NOT_ON_TRIP_MESSAGE,
  type ExpenseDeps,
} from './service.ts';
import type {
  ExpenseStore,
  NewStoredExpense,
  NewStoredShare,
  StoredExpense,
  StoredExpenseRecord,
} from './store.ts';
import { AMOUNT_MESSAGES } from './money.ts';
import { EXPENSE_DESCRIPTION_MESSAGES } from './validation.ts';

const OWNER_ID = 7;
const OTHER_USER_ID = 8;
const TRIP_ID = 10;
const OTHER_TRIP_ID = 20;
const SAM = 1;
const ALEX = 2;
const JO = 3;
const KIM = 4; // on another trip

const TRIPS: StoredTrip[] = [
  { id: TRIP_ID, owner_id: OWNER_ID, name: 'Lisbon', createdAt: '2026-11-01T08:00:00.000Z' },
  { id: OTHER_TRIP_ID, owner_id: OTHER_USER_ID, name: 'Rome', createdAt: '2026-11-01T08:00:00.000Z' },
];

// Stored in a different order from the order they were added, so the sort is tested.
const PEOPLE: StoredPerson[] = [
  { id: JO, tripId: TRIP_ID, name: 'Jo', createdAt: '2026-11-01T09:02:00.000Z' },
  { id: SAM, tripId: TRIP_ID, name: 'Sam', createdAt: '2026-11-01T09:00:00.000Z' },
  { id: ALEX, tripId: TRIP_ID, name: 'Alex', createdAt: '2026-11-01T09:01:00.000Z' },
  { id: KIM, tripId: OTHER_TRIP_ID, name: 'Kim', createdAt: '2026-11-01T09:00:00.000Z' },
];

/** A clock the test moves by hand. It never reads the real time (project test rules). */
class SteppedClock implements Clock {
  private current: Date;

  constructor(iso: string) {
    this.current = new Date(iso);
  }

  set(iso: string): void {
    this.current = new Date(iso);
  }

  now(): Date {
    return new Date(this.current.getTime());
  }
}

/** Fake people store: reads only, and only for trips the owner has, as the real query does (F3.R8). */
class FakePersonStore implements Pick<PersonStore, 'listPeopleByTrip'> {
  constructor(
    private readonly trips: readonly StoredTrip[],
    private readonly people: readonly StoredPerson[],
  ) {}

  listPeopleByTrip(tripId: number, ownerId: number): StoredPerson[] {
    const owned = this.trips.some((trip) => trip.id === tripId && trip.owner_id === ownerId);
    if (!owned) {
      return [];
    }
    return this.people.filter((person) => person.tripId === tripId).map((person) => ({ ...person }));
  }
}

/** Fake trip store: finds only trips with the given owner, as the real query does (F1.R11). */
class FakeTripStore implements Pick<TripStore, 'findTrip'> {
  constructor(private readonly trips: readonly StoredTrip[]) {}

  findTrip(id: number, ownerId: number): StoredTrip | undefined {
    const trip = this.trips.find((row) => row.id === id && row.owner_id === ownerId);
    return trip === undefined ? undefined : { ...trip };
  }
}

interface ShareRow {
  expenseId: number;
  personId: number;
  shareCents: number;
}

interface Call {
  method: string;
  ownerId: number;
}

// Fake expense store: in memory, IDs 1, 2, 3 ... in insert order. It keeps the owner check the real
// queries make (F4.R13), records the owner ID on every call (F4.AC13), and runs `transaction` with
// rollback on a throw, as the real database does. A list returns rows oldest first, so the service's
// newest-first sort is what puts them in order.
class FakeExpenseStore implements ExpenseStore {
  expenses: StoredExpense[] = [];
  shares: ShareRow[] = [];
  calls: Call[] = [];
  transactionCalls = 0;
  /** Test hook: the expense insert writes nothing. */
  refuseExpenseInsert = false;
  /** Test hook: the share insert writes nothing for these people. */
  refuseSharesFor = new Set<number>();
  private nextId = 1;

  constructor(
    private readonly trips: readonly StoredTrip[],
    private readonly people: readonly StoredPerson[],
  ) {}

  insertExpense(expense: NewStoredExpense): number | undefined {
    this.calls.push({ method: 'insertExpense', ownerId: expense.ownerId });
    if (this.refuseExpenseInsert || !this.owns(expense.tripId, expense.ownerId)) {
      return undefined;
    }
    const id = this.nextId;
    this.nextId += 1;
    this.expenses.push({
      id,
      tripId: expense.tripId,
      description: expense.description,
      amountCents: expense.amountCents,
      payerId: expense.payerId,
      createdAt: expense.createdAt,
    });
    return id;
  }

  insertShare(share: NewStoredShare): boolean {
    this.calls.push({ method: 'insertShare', ownerId: share.ownerId });
    const expense = this.expenses.find((row) => row.id === share.expenseId);
    if (
      expense === undefined ||
      !this.owns(expense.tripId, share.ownerId) ||
      this.refuseSharesFor.has(share.personId)
    ) {
      return false;
    }
    this.shares.push({
      expenseId: share.expenseId,
      personId: share.personId,
      shareCents: share.shareCents,
    });
    return true;
  }

  listExpensesByTrip(tripId: number, ownerId: number): StoredExpenseRecord[] {
    this.calls.push({ method: 'listExpensesByTrip', ownerId });
    if (!this.owns(tripId, ownerId)) {
      return [];
    }
    return this.expenses
      .filter((row) => row.tripId === tripId)
      .map((row) => ({
        ...row,
        payerName: this.nameOf(row.payerId),
        shares: this.shares
          .filter((share) => share.expenseId === row.id)
          .map((share) => ({ personId: share.personId, shareCents: share.shareCents })),
      }));
  }

  findExpenseOnTrip(expenseId: number, tripId: number, ownerId: number): StoredExpense | undefined {
    this.calls.push({ method: 'findExpenseOnTrip', ownerId });
    const row = this.expenses.find((r) => r.id === expenseId && r.tripId === tripId);
    if (row === undefined || !this.owns(tripId, ownerId)) {
      return undefined;
    }
    return { ...row };
  }

  deleteExpenseById(expenseId: number, tripId: number, ownerId: number): boolean {
    this.calls.push({ method: 'deleteExpenseById', ownerId });
    const row = this.expenses.find((r) => r.id === expenseId && r.tripId === tripId);
    if (row === undefined || !this.owns(tripId, ownerId)) {
      return false;
    }
    this.expenses = this.expenses.filter((r) => r.id !== expenseId);
    // The real schema cascades the shares when their expense is deleted (F4.R10).
    this.shares = this.shares.filter((share) => share.expenseId !== expenseId);
    return true;
  }

  transaction<T>(work: () => T): T {
    this.transactionCalls += 1;
    const saved = this.snapshot();
    try {
      return work();
    } catch (err) {
      this.expenses = saved.expenses;
      this.shares = saved.shares;
      throw err;
    }
  }

  /** A copy of the stored rows, for "the store is unchanged" checks. */
  snapshot(): { expenses: StoredExpense[]; shares: ShareRow[] } {
    return structuredClone({ expenses: this.expenses, shares: this.shares });
  }

  /** Calls that would change data. */
  writeCalls(): Call[] {
    return this.calls.filter(
      (call) => call.method === 'insertExpense' || call.method === 'insertShare' || call.method === 'deleteExpenseById',
    );
  }

  private owns(tripId: number, ownerId: number): boolean {
    return this.trips.some((trip) => trip.id === tripId && trip.owner_id === ownerId);
  }

  private nameOf(personId: number): string {
    return this.people.find((person) => person.id === personId)?.name ?? '';
  }
}

function makeWorld(): { store: FakeExpenseStore; deps: ExpenseDeps; clock: SteppedClock } {
  const clock = new SteppedClock('2026-12-03T10:00:00.000Z');
  const store = new FakeExpenseStore(TRIPS, PEOPLE);
  const deps: ExpenseDeps = {
    store,
    personStore: new FakePersonStore(TRIPS, PEOPLE),
    tripStore: new FakeTripStore(TRIPS),
    clock,
  };
  return { store, deps, clock };
}

interface AddInput {
  ownerId?: number;
  tripId?: number;
  description?: string;
  amount?: string;
  payerId?: number | undefined;
  participantIds?: number[];
}

function add(deps: ExpenseDeps, input: AddInput = {}) {
  return addExpense(
    {
      ownerId: input.ownerId ?? OWNER_ID,
      tripId: input.tripId ?? TRIP_ID,
      description: input.description ?? 'Dinner',
      amount: input.amount ?? '90.00',
      // An explicit `payerId: undefined` in the input means "no payer chosen" (F4.R4).
      payerId: 'payerId' in input ? input.payerId : SAM,
      participantIds: input.participantIds ?? [SAM, ALEX, JO],
    },
    deps,
  );
}

describe('addExpense (F4.R1, F4.R7, F4.AC1, F4.AC8)', () => {
  it('F4.AC1 saves Dinner with trip, trimmed description, payer and UTC time, and three 30.00 shares', () => {
    const { store, deps } = makeWorld();

    const result = add(deps, { description: '  Dinner  ', amount: '90.00' });

    expect(result).toMatchObject({
      ok: true,
      expense: {
        description: 'Dinner',
        amountCents: 9000,
        payer: { id: SAM, name: 'Sam' },
        createdAt: '2026-12-03T10:00:00.000Z',
      },
    });
    expect(store.expenses).toEqual([
      {
        id: 1,
        tripId: TRIP_ID,
        description: 'Dinner',
        amountCents: 9000,
        payerId: SAM,
        createdAt: '2026-12-03T10:00:00.000Z',
      },
    ]);
    expect(store.shares).toEqual([
      { expenseId: 1, personId: SAM, shareCents: 3000 },
      { expenseId: 1, personId: ALEX, shareCents: 3000 },
      { expenseId: 1, personId: JO, shareCents: 3000 },
    ]);
    if (result.ok) {
      expect(result.expense.participants).toEqual([
        { id: SAM, name: 'Sam', shareCents: 3000 },
        { id: ALEX, name: 'Alex', shareCents: 3000 },
        { id: JO, name: 'Jo', shareCents: 3000 },
      ]);
    }
  });

  it('F4.AC1 writes the owner ID on the expense and on each share', () => {
    const { store, deps } = makeWorld();

    add(deps);

    expect(store.calls.filter((call) => call.method === 'insertExpense')).toEqual([
      { method: 'insertExpense', ownerId: OWNER_ID },
    ]);
    expect(store.calls.filter((call) => call.method === 'insertShare')).toHaveLength(3);
    expect(store.calls.every((call) => call.ownerId === OWNER_ID)).toBe(true);
  });

  it('F4.AC1 runs the save in one transaction', () => {
    const { store, deps } = makeWorld();

    add(deps);

    expect(store.transactionCalls).toBe(1);
  });

  it('F4.AC8 saves an expense whose payer is not a participant, with no share for the payer', () => {
    const { store, deps } = makeWorld();

    const result = add(deps, { amount: '10.00', participantIds: [ALEX, JO] });

    expect(result.ok).toBe(true);
    expect(store.expenses).toHaveLength(1);
    expect(store.expenses[0]?.payerId).toBe(SAM);
    expect(store.shares.map((share) => share.personId)).toEqual([ALEX, JO]);
    expect(store.shares.some((share) => share.personId === SAM)).toBe(false);
  });

  it('F4.AC6 gives the extra cent to the first person in trip order, not the first ID typed', () => {
    const { store, deps } = makeWorld();

    add(deps, { amount: '10.00', participantIds: [JO, ALEX, SAM] });

    // Trip order is Sam, Alex, Jo, so Sam gets the extra cent (F4.R7).
    expect(store.shares).toEqual([
      { expenseId: 1, personId: SAM, shareCents: 334 },
      { expenseId: 1, personId: ALEX, shareCents: 333 },
      { expenseId: 1, personId: JO, shareCents: 333 },
    ]);
  });

  it('F4.AC7 rejects zero participants with the spec message and saves nothing', () => {
    const { store, deps } = makeWorld();

    const result = add(deps, { participantIds: [] });

    expect(result).toEqual({
      ok: false,
      status: 400,
      field: 'participantIds',
      message: PARTICIPANTS_REQUIRED_MESSAGE,
    });
    expect(store.writeCalls()).toEqual([]);
  });

  it('F4.R4 requires a payer with the spec message and saves nothing', () => {
    const { store, deps } = makeWorld();

    const result = add(deps, { payerId: undefined });

    expect(result).toEqual({
      ok: false,
      status: 400,
      field: 'payerId',
      message: PAYER_REQUIRED_MESSAGE,
    });
    expect(store.writeCalls()).toEqual([]);
  });

  it('F4.AC2 rejects an empty description on the description field and saves nothing', () => {
    const { store, deps } = makeWorld();

    const result = add(deps, { description: '   ' });

    expect(result).toEqual({
      ok: false,
      status: 400,
      field: 'description',
      message: EXPENSE_DESCRIPTION_MESSAGES.empty,
    });
    expect(store.writeCalls()).toEqual([]);
  });

  it('F4.AC4 rejects an amount of zero on the amount field and saves nothing', () => {
    const { store, deps } = makeWorld();

    const result = add(deps, { amount: '0' });

    expect(result).toEqual({
      ok: false,
      status: 400,
      field: 'amount',
      message: AMOUNT_MESSAGES.notPositive,
    });
    expect(store.writeCalls()).toEqual([]);
  });

  it('F4.AC17 returns whole-cent integers and no owner_id or trip data', () => {
    const { deps } = makeWorld();

    const result = add(deps, { amount: '10.00', participantIds: [SAM, ALEX, JO] });
    const json = JSON.stringify(result);

    expect(result.ok).toBe(true);
    expect(json).not.toContain('owner');
    expect(json).not.toContain('tripId');
    if (result.ok) {
      expect(Number.isInteger(result.expense.amountCents)).toBe(true);
      for (const participant of result.expense.participants) {
        expect(Number.isInteger(participant.shareCents)).toBe(true);
      }
    }
  });
});

describe('listExpenses (F4.R9, F4.AC10)', () => {
  it('F4.AC10 lists three expenses at different times newest first, with payer and sharer count', () => {
    const { deps, clock } = makeWorld();
    clock.set('2026-12-03T09:00:00.000Z');
    add(deps, { description: 'Breakfast', amount: '5.00', participantIds: [SAM] });
    clock.set('2026-12-03T12:00:00.000Z');
    add(deps, { description: 'Lunch', amount: '12.00', payerId: ALEX, participantIds: [SAM, ALEX] });
    clock.set('2026-12-03T19:00:00.000Z');
    add(deps, { description: 'Dinner', amount: '90.00' });

    const result = listExpenses({ ownerId: OWNER_ID, tripId: TRIP_ID }, deps);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.expenses.map((expense) => expense.description)).toEqual([
        'Dinner',
        'Lunch',
        'Breakfast',
      ]);
      expect(result.expenses[0]).toMatchObject({
        description: 'Dinner',
        amountCents: 9000,
        payer: { id: SAM, name: 'Sam' },
      });
      expect(result.expenses[0]?.participants).toHaveLength(3);
      expect(result.expenses[1]?.payer).toEqual({ id: ALEX, name: 'Alex' });
      expect(result.expenses[2]?.participants).toHaveLength(1);
    }
  });

  it('F4.AC10 orders two expenses recorded at the same instant by ID, newest ID first', () => {
    const { deps, clock } = makeWorld();
    clock.set('2026-12-03T12:00:00.000Z');
    const first = add(deps, { description: 'First', amount: '5.00', participantIds: [SAM] });
    const second = add(deps, { description: 'Second', amount: '6.00', participantIds: [SAM] });

    const result = listExpenses({ ownerId: OWNER_ID, tripId: TRIP_ID }, deps);

    expect(first.ok && second.ok).toBe(true);
    if (result.ok) {
      expect(result.expenses.map((expense) => expense.description)).toEqual(['Second', 'First']);
    }
  });

  it('F4.AC17 the list response has no owner_id and no trip fields', () => {
    const { deps } = makeWorld();
    add(deps);

    const result = listExpenses({ ownerId: OWNER_ID, tripId: TRIP_ID }, deps);

    expect(JSON.stringify(result)).not.toMatch(/owner|tripId|trip_id/);
  });
});

describe('deleteExpense (F4.R10, F4.AC11)', () => {
  it('F4.AC11 removes the expense and its shares in one transaction', () => {
    const { store, deps } = makeWorld();
    const added = add(deps);
    if (!added.ok) {
      throw new Error('setup: add failed');
    }
    const transactionsBefore = store.transactionCalls;

    const result = deleteExpense(
      { ownerId: OWNER_ID, tripId: TRIP_ID, expenseId: added.expense.id },
      deps,
    );

    expect(result).toEqual({ ok: true });
    expect(store.expenses).toEqual([]);
    expect(store.shares).toEqual([]);
    expect(store.transactionCalls - transactionsBefore).toBe(1);
    expect(store.calls).toContainEqual({ method: 'deleteExpenseById', ownerId: OWNER_ID });
  });

  it('F4.AC11 leaves the other expenses on the trip in place', () => {
    const { store, deps } = makeWorld();
    const keep = add(deps, { description: 'Keep', amount: '5.00', participantIds: [SAM] });
    const drop = add(deps, { description: 'Drop', amount: '6.00', participantIds: [SAM] });
    if (!keep.ok || !drop.ok) {
      throw new Error('setup: add failed');
    }

    deleteExpense({ ownerId: OWNER_ID, tripId: TRIP_ID, expenseId: drop.expense.id }, deps);

    expect(store.expenses.map((row) => row.description)).toEqual(['Keep']);
    expect(store.shares.map((share) => share.expenseId)).toEqual([keep.expense.id]);
  });

  it('F4.AC11 returns not-found and deletes nothing for an expense that is not on the trip', () => {
    const { store, deps } = makeWorld();
    add(deps);

    const result = deleteExpense({ ownerId: OWNER_ID, tripId: TRIP_ID, expenseId: 999 }, deps);

    expect(result).toEqual({ ok: false, reason: 'not-found' });
    expect(store.expenses).toHaveLength(1);
  });
});

describe('expense ownership (F4.AC13)', () => {
  it('F4.AC13 returns not-found when user B lists expenses on user A trip, and the store is unchanged', () => {
    const { store, deps } = makeWorld();
    add(deps);
    const before = store.snapshot();

    const result = listExpenses({ ownerId: OTHER_USER_ID, tripId: TRIP_ID }, deps);

    expect(result).toEqual({ ok: false, reason: 'not-found' });
    expect(store.snapshot()).toEqual(before);
    expect(store.calls.some((call) => call.method === 'listExpensesByTrip')).toBe(false);
  });

  it('F4.AC13 returns not-found when user B adds an expense to user A trip, and nothing is written', () => {
    const { store, deps } = makeWorld();
    const before = store.snapshot();

    const result = add(deps, { ownerId: OTHER_USER_ID });

    expect(result).toEqual({ ok: false, reason: 'not-found' });
    expect(store.snapshot()).toEqual(before);
    expect(store.writeCalls()).toEqual([]);
    expect(store.transactionCalls).toBe(0);
  });

  it('F4.AC13 returns not-found when user B deletes an expense on user A trip, and it stays', () => {
    const { store, deps } = makeWorld();
    const added = add(deps);
    if (!added.ok) {
      throw new Error('setup: add failed');
    }
    const before = store.snapshot();

    const result = deleteExpense(
      { ownerId: OTHER_USER_ID, tripId: TRIP_ID, expenseId: added.expense.id },
      deps,
    );

    expect(result).toEqual({ ok: false, reason: 'not-found' });
    expect(store.snapshot()).toEqual(before);
    expect(store.writeCalls().filter((call) => call.method === 'deleteExpenseById')).toEqual([]);
  });

  it('F4.AC13 returns not-found and keeps nothing when the store writes no expense row', () => {
    const { store, deps } = makeWorld();
    store.refuseExpenseInsert = true;

    const result = add(deps);

    expect(result).toEqual({ ok: false, reason: 'not-found' });
    expect(store.expenses).toEqual([]);
    expect(store.shares).toEqual([]);
    expect(store.calls.some((call) => call.method === 'insertShare')).toBe(false);
  });

  it('F4.AC13 returns not-found and rolls back the expense when a share is not written', () => {
    const { store, deps } = makeWorld();
    store.refuseSharesFor.add(ALEX);

    const result = add(deps);

    expect(result).toEqual({ ok: false, reason: 'not-found' });
    expect(store.transactionCalls).toBe(1);
    expect(store.expenses).toEqual([]);
    expect(store.shares).toEqual([]);
  });
});

describe('payer and participants must be on the trip (F4.AC14)', () => {
  it('F4.AC14 refuses a payer who is not on the trip with 400 on payerId and saves nothing', () => {
    const { store, deps } = makeWorld();

    const result = add(deps, { payerId: 999 });

    expect(result).toEqual({
      ok: false,
      status: 400,
      field: 'payerId',
      message: PERSON_NOT_ON_TRIP_MESSAGE,
    });
    expect(store.calls.some((call) => call.method === 'insertExpense')).toBe(false);
  });

  it('F4.AC14 refuses a participant who is not on the trip with 400 on participantIds and saves nothing', () => {
    const { store, deps } = makeWorld();

    const result = add(deps, { participantIds: [SAM, 999] });

    expect(result).toEqual({
      ok: false,
      status: 400,
      field: 'participantIds',
      message: PERSON_NOT_ON_TRIP_MESSAGE,
    });
    expect(store.calls.some((call) => call.method === 'insertExpense')).toBe(false);
  });

  it('F4.AC14 refuses a participant who is on another trip with 400 and saves nothing', () => {
    const { store, deps } = makeWorld();

    const result = add(deps, { payerId: SAM, participantIds: [SAM, KIM] });

    expect(result).toEqual({
      ok: false,
      status: 400,
      field: 'participantIds',
      message: PERSON_NOT_ON_TRIP_MESSAGE,
    });
    expect(store.expenses).toEqual([]);
    expect(store.calls.some((call) => call.method === 'insertExpense')).toBe(false);
  });
});
