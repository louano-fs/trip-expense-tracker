import { describe, expect, it } from 'vitest';
import type { Clock } from '../auth/sessions.ts';
import { DuplicatePersonError } from '../db/repositories/people.ts';
import type { NewStoredTrip, StoredTrip, TripStore } from '../trips/store.ts';
import { addPerson, IN_USE, listPeople, removePerson, type PeopleDeps } from './service.ts';
import type { NewStoredPerson, PersonStore, StoredPerson } from './store.ts';
import { personNameKey } from './validation.ts';

// Fake people store: in memory, IDs 1, 2, 3 ... in insert order. It records each delete and whether
// it ran inside a transaction, so tests can check the transaction rule. Duplicates are refused the
// way the real unique index refuses them: by throwing DuplicatePersonError (F3.AC4).
class FakePersonStore implements PersonStore {
  rows: StoredPerson[];
  insertCalls = 0;
  transactionCalls = 0;
  deleteCalls: { id: number; tripId: number; inTransaction: boolean }[] = [];
  /** Scripted answer for isPersonInUse: the IDs listed here count as in use (F3.R7). */
  inUseIds = new Set<number>();
  /** Each isPersonInUse call, so tests can check the owner ID is passed (F4.AC12). */
  inUseCalls: { personId: number; ownerId: number }[] = [];
  private inTransaction = false;
  private nextId: number;

  constructor(rows: StoredPerson[] = []) {
    this.rows = rows.map((row) => ({ ...row }));
    this.nextId = rows.reduce((max, row) => Math.max(max, row.id), 0) + 1;
  }

  insertPerson(person: NewStoredPerson): number | undefined {
    this.insertCalls += 1;
    const clash = this.rows.some(
      (row) => row.tripId === person.tripId && personNameKey(row.name) === person.nameKey,
    );
    if (clash) {
      throw new DuplicatePersonError();
    }
    const id = this.nextId;
    this.nextId += 1;
    this.rows.push({ id, tripId: person.tripId, name: person.name, createdAt: person.createdAt });
    return id;
  }

  // The fake keeps no owner per row; the owner is checked by the trip store in the service tests.
  listPeopleByTrip(tripId: number, _ownerId: number): StoredPerson[] {
    return this.rows.filter((row) => row.tripId === tripId).map((row) => ({ ...row }));
  }

  findPersonOnTrip(personId: number, tripId: number, _ownerId: number): StoredPerson | undefined {
    const row = this.rows.find((r) => r.id === personId && r.tripId === tripId);
    return row === undefined ? undefined : { ...row };
  }

  deletePerson(personId: number, tripId: number, _ownerId: number): boolean {
    this.deleteCalls.push({ id: personId, tripId, inTransaction: this.inTransaction });
    const before = this.rows.length;
    this.rows = this.rows.filter((row) => !(row.id === personId && row.tripId === tripId));
    return this.rows.length < before;
  }

  isPersonInUse(personId: number, ownerId: number): boolean {
    this.inUseCalls.push({ personId, ownerId });
    return this.inUseIds.has(personId);
  }

  transaction<T>(work: () => T): T {
    this.transactionCalls += 1;
    this.inTransaction = true;
    try {
      return work();
    } finally {
      this.inTransaction = false;
    }
  }
}

// Fake trip store: in memory, with trips seeded by the test. Only the reads the people service uses
// do real work; the rest are not called by the service.
class FakeTripStore implements TripStore {
  rows: StoredTrip[];

  constructor(rows: StoredTrip[]) {
    this.rows = rows.map((row) => ({ ...row }));
  }

  insertTrip(trip: NewStoredTrip): number {
    const id = this.rows.length + 1;
    this.rows.push({ id, owner_id: trip.ownerId, name: trip.name, createdAt: trip.createdAt });
    return id;
  }

  listTripsByOwner(ownerId: number): StoredTrip[] {
    return this.rows.filter((row) => row.owner_id === ownerId).map((row) => ({ ...row }));
  }

  findTrip(id: number, ownerId: number): StoredTrip | undefined {
    const row = this.rows.find((r) => r.id === id && r.owner_id === ownerId);
    return row === undefined ? undefined : { ...row };
  }

  deleteTrip(id: number, ownerId: number): boolean {
    const before = this.rows.length;
    this.rows = this.rows.filter((row) => !(row.id === id && row.owner_id === ownerId));
    return this.rows.length < before;
  }

  transaction<T>(work: () => T): T {
    return work();
  }
}

function fixedClock(iso: string): Clock {
  return { now: () => new Date(iso) };
}

const USER_A = 1;
const USER_B = 2;
const TRIP_A = 1; // owned by user A
const TRIP_A_SECOND = 2; // owned by user A, second trip
const TRIP_B = 3; // owned by user B
const T_NOON = '2026-11-24T12:00:00.000Z';

function seededTrips(): FakeTripStore {
  return new FakeTripStore([
    { id: TRIP_A, owner_id: USER_A, name: 'Lisbon', createdAt: T_NOON },
    { id: TRIP_A_SECOND, owner_id: USER_A, name: 'Porto', createdAt: T_NOON },
    { id: TRIP_B, owner_id: USER_B, name: 'Rome', createdAt: T_NOON },
  ]);
}

function depsFor(store: PersonStore, tripStore: TripStore, iso = T_NOON): PeopleDeps & {
  clock: Clock;
} {
  return { store, tripStore, clock: fixedClock(iso) };
}

describe('F3.AC1 adding a person', () => {
  it('F3.AC1 saves the person on the trip with the trimmed name and the UTC created time', () => {
    const store = new FakePersonStore();
    const result = addPerson(
      { ownerId: USER_A, tripId: TRIP_A, rawName: '  Sam  ' },
      depsFor(store, seededTrips(), '2026-12-01T10:00:00.000Z'),
    );

    expect(store.rows).toEqual([
      { id: 1, tripId: TRIP_A, name: 'Sam', createdAt: '2026-12-01T10:00:00.000Z' },
    ]);
    expect(result).toEqual({
      ok: true,
      person: { id: 1, tripId: TRIP_A, name: 'Sam', createdAt: '2026-12-01T10:00:00.000Z' },
    });
  });

  it('F3.AC1 a person added after others appears at the end of the list', () => {
    const store = new FakePersonStore();
    const tripStore = seededTrips();
    addPerson(
      { ownerId: USER_A, tripId: TRIP_A, rawName: 'Ana' },
      depsFor(store, tripStore, '2026-12-01T10:00:00.000Z'),
    );
    addPerson(
      { ownerId: USER_A, tripId: TRIP_A, rawName: 'Sam' },
      depsFor(store, tripStore, '2026-12-01T11:00:00.000Z'),
    );

    const listed = listPeople({ ownerId: USER_A, tripId: TRIP_A }, { store, tripStore });
    expect(listed).toEqual({
      ok: true,
      people: [
        { id: 1, tripId: TRIP_A, name: 'Ana', createdAt: '2026-12-01T10:00:00.000Z' },
        { id: 2, tripId: TRIP_A, name: 'Sam', createdAt: '2026-12-01T11:00:00.000Z' },
      ],
    });
  });
});

describe('F3.AC2 refusing a bad name (service part)', () => {
  it('F3.AC2 refuses an empty name with 400 and the name field, and saves nothing', () => {
    const store = new FakePersonStore();
    const result = addPerson(
      { ownerId: USER_A, tripId: TRIP_A, rawName: '   ' },
      depsFor(store, seededTrips()),
    );

    expect(result).toEqual({ ok: false, status: 400, field: 'name', message: 'Enter a name.' });
    expect(store.insertCalls).toBe(0);
    expect(store.rows).toEqual([]);
  });
});

describe('F3.AC4 duplicate names on a trip', () => {
  it('F3.AC9 returns not-found when the store writes no row because the owner does not have the trip', () => {
    const store = new FakePersonStore();
    store.insertPerson = () => undefined;
    const tripStore = seededTrips();

    const result = addPerson(
      { ownerId: USER_A, tripId: TRIP_A, rawName: 'Sam' },
      depsFor(store, tripStore),
    );

    expect(result).toEqual({ ok: false, reason: 'not-found' });
  });

  it('F3.AC9 passes the owner ID to the store on add, list, find and remove', () => {
    const tripStore = seededTrips();
    const seen: number[] = [];
    const spy = new FakePersonStore();
    spy.insertPerson = (person) => {
      seen.push(person.ownerId);
      return 99;
    };
    spy.listPeopleByTrip = (_tripId, ownerId) => {
      seen.push(ownerId);
      return [];
    };
    spy.findPersonOnTrip = (_personId, _tripId, ownerId) => {
      seen.push(ownerId);
      return undefined;
    };
    addPerson({ ownerId: USER_A, tripId: TRIP_A, rawName: 'Lee' }, depsFor(spy, tripStore));
    listPeople({ ownerId: USER_A, tripId: TRIP_A }, depsFor(spy, tripStore));
    removePerson({ ownerId: USER_A, tripId: TRIP_A, personId: 1 }, depsFor(spy, tripStore));

    expect(seen).toEqual([USER_A, USER_A, USER_A]);
  });

  it('F3.AC4 refuses sam when Sam is already on the trip, with 409 and the name field, and adds no person', () => {
    const store = new FakePersonStore();
    const tripStore = seededTrips();
    addPerson({ ownerId: USER_A, tripId: TRIP_A, rawName: 'Sam' }, depsFor(store, tripStore));

    const result = addPerson(
      { ownerId: USER_A, tripId: TRIP_A, rawName: 'sam' },
      depsFor(store, tripStore),
    );

    expect(result).toEqual({
      ok: false,
      status: 409,
      field: 'name',
      message: 'Someone with this name is already on this trip.',
    });
    expect(store.rows.map((row) => row.name)).toEqual(['Sam']);
  });

  it('F3.AC4 accepts the same name on a second trip', () => {
    const store = new FakePersonStore();
    const tripStore = seededTrips();
    addPerson({ ownerId: USER_A, tripId: TRIP_A, rawName: 'Sam' }, depsFor(store, tripStore));

    const result = addPerson(
      { ownerId: USER_A, tripId: TRIP_A_SECOND, rawName: 'Sam' },
      depsFor(store, tripStore),
    );

    expect(result.ok).toBe(true);
    expect(store.rows.map((row) => [row.tripId, row.name])).toEqual([
      [TRIP_A, 'Sam'],
      [TRIP_A_SECOND, 'Sam'],
    ]);
  });
});

describe('F3.AC5 list order', () => {
  it('F3.AC5 lists three people in the order they were added, even when the store returns them out of order', () => {
    const store = new FakePersonStore([
      { id: 3, tripId: TRIP_A, name: 'Cy', createdAt: '2026-12-01T12:00:00.000Z' },
      { id: 1, tripId: TRIP_A, name: 'Ana', createdAt: '2026-12-01T10:00:00.000Z' },
      { id: 2, tripId: TRIP_A, name: 'Bo', createdAt: '2026-12-01T11:00:00.000Z' },
    ]);
    const result = listPeople({ ownerId: USER_A, tripId: TRIP_A }, depsFor(store, seededTrips()));

    expect(result.ok && result.people.map((p) => p.name)).toEqual(['Ana', 'Bo', 'Cy']);
  });

  it('F3.AC5 lists two people with the same time ordered by ID', () => {
    const store = new FakePersonStore([
      { id: 7, tripId: TRIP_A, name: 'Dee', createdAt: '2026-12-01T10:00:00.000Z' },
      { id: 4, tripId: TRIP_A, name: 'Cal', createdAt: '2026-12-01T10:00:00.000Z' },
    ]);
    const result = listPeople({ ownerId: USER_A, tripId: TRIP_A }, depsFor(store, seededTrips()));

    expect(result.ok && result.people.map((p) => p.id)).toEqual([4, 7]);
  });
});

describe('F3.AC7 removing a person who is not in use', () => {
  it('F3.AC7 removes the person and makes one delete call inside the transaction', () => {
    const store = new FakePersonStore([
      { id: 1, tripId: TRIP_A, name: 'Sam', createdAt: T_NOON },
    ]);
    const result = removePerson(
      { ownerId: USER_A, tripId: TRIP_A, personId: 1 },
      depsFor(store, seededTrips()),
    );

    expect(result).toEqual({ ok: true });
    expect(store.rows).toEqual([]);
    expect(store.deleteCalls).toEqual([{ id: 1, tripId: TRIP_A, inTransaction: true }]);
    expect(store.transactionCalls).toBe(1);
  });

  it('F3.AC9 the delete call carries the trip ID, so the store deletes only on that trip', () => {
    const store = new FakePersonStore([
      { id: 1, tripId: TRIP_A, name: 'Sam', createdAt: T_NOON },
    ]);
    removePerson({ ownerId: USER_A, tripId: TRIP_A, personId: 1 }, depsFor(store, seededTrips()));

    expect(store.deleteCalls.map((call) => call.tripId)).toEqual([TRIP_A]);
  });
});

describe('F3.AC8 removing a person who is in use', () => {
  it('F3.AC8 returns 409 with the in-use code and makes no delete call', () => {
    const store = new FakePersonStore([
      { id: 1, tripId: TRIP_A, name: 'Sam', createdAt: T_NOON },
    ]);
    store.inUseIds.add(1);
    const result = removePerson(
      { ownerId: USER_A, tripId: TRIP_A, personId: 1 },
      depsFor(store, seededTrips()),
    );

    expect(result).toEqual({ ok: false, status: 409, message: IN_USE });
    expect(store.deleteCalls).toEqual([]);
    expect(store.rows.map((row) => row.id)).toEqual([1]);
  });

  it('F4.AC12 removePerson passes the owner ID to the in-use check', () => {
    const store = new FakePersonStore([
      { id: 1, tripId: TRIP_A, name: 'Sam', createdAt: T_NOON },
    ]);
    removePerson({ ownerId: USER_A, tripId: TRIP_A, personId: 1 }, depsFor(store, seededTrips()));

    expect(store.inUseCalls).toEqual([{ personId: 1, ownerId: USER_A }]);
  });
});

describe('F3.AC9 another user on a trip', () => {
  function seededPeople(): FakePersonStore {
    return new FakePersonStore([
      { id: 1, tripId: TRIP_A, name: 'Sam', createdAt: T_NOON },
    ]);
  }

  it('F3.AC9 user B adding a person to A\'s trip gets not-found and the store is unchanged', () => {
    const store = seededPeople();
    const before = JSON.stringify(store.rows);
    const result = addPerson(
      { ownerId: USER_B, tripId: TRIP_A, rawName: 'Ana' },
      depsFor(store, seededTrips()),
    );

    expect(result).toEqual({ ok: false, reason: 'not-found' });
    expect(store.insertCalls).toBe(0);
    expect(JSON.stringify(store.rows)).toBe(before);
  });

  it('F3.AC9 user B listing A\'s trip gets not-found', () => {
    const store = seededPeople();
    const result = listPeople({ ownerId: USER_B, tripId: TRIP_A }, depsFor(store, seededTrips()));

    expect(result).toEqual({ ok: false, reason: 'not-found' });
  });

  it('F3.AC9 user B removing a person on A\'s trip gets not-found, and no delete runs', () => {
    const store = seededPeople();
    const before = JSON.stringify(store.rows);
    const result = removePerson(
      { ownerId: USER_B, tripId: TRIP_A, personId: 1 },
      depsFor(store, seededTrips()),
    );

    expect(result).toEqual({ ok: false, reason: 'not-found' });
    expect(store.deleteCalls).toEqual([]);
    expect(JSON.stringify(store.rows)).toBe(before);
  });

  it('F3.AC9 a missing trip gets not-found the same way', () => {
    const store = seededPeople();
    const result = listPeople({ ownerId: USER_A, tripId: 999 }, depsFor(store, seededTrips()));

    expect(result).toEqual({ ok: false, reason: 'not-found' });
  });

  it('F3.AC9 a person who is on another trip gets not-found when removed from this trip', () => {
    const store = new FakePersonStore([
      { id: 1, tripId: TRIP_A_SECOND, name: 'Sam', createdAt: T_NOON },
    ]);
    const result = removePerson(
      { ownerId: USER_A, tripId: TRIP_A, personId: 1 },
      depsFor(store, seededTrips()),
    );

    expect(result).toEqual({ ok: false, reason: 'not-found' });
    expect(store.deleteCalls).toEqual([]);
  });
});
