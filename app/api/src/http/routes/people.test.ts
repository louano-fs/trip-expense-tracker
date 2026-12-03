import { describe, expect, it, vi } from 'vitest';
import type { NewSession, SessionRecord } from '../../db/repositories/sessions.ts';
import { DuplicatePersonError, isPersonInUse } from '../../db/repositories/people.ts';
import type { Db, RunResult, SqlValue } from '../../db/open.ts';
import { createSession, type Clock, type SessionStore } from '../../auth/sessions.ts';
import type { NewStoredPerson, PersonStore, StoredPerson } from '../../people/store.ts';
import type { StoredTrip, TripStore } from '../../trips/store.ts';
import type { RouteResponse } from './auth.ts';
import {
  addPersonHandler,
  listPeopleHandler,
  peopleRouteService,
  removePersonHandler,
  type PeopleRouteService,
  type PersonRequest,
  type PeopleRouteDeps,
} from './people.ts';

// Fixed clock: no test reads the real time (project rules).
const NOW = new Date('2026-11-24T10:00:00.000Z');
const clockAt = (date: Date): Clock => ({ now: () => date });
const clock = clockAt(NOW);
const random = (size: number): Uint8Array => new Uint8Array(size).fill(7);

const OWNER = 1;
const OTHER_USER = 2;
const UNKNOWN_ID = '999';

interface FakeResponse extends RouteResponse {
  statusCode: number;
  body: unknown;
  ended: boolean;
}

function fakeResponse(): FakeResponse {
  const res: FakeResponse = {
    statusCode: 200,
    body: undefined,
    ended: false,
    status(code: number) {
      res.statusCode = code;
    },
    json(body: unknown) {
      res.body = body;
    },
    setHeader() {},
    end() {
      res.ended = true;
    },
  };
  return res;
}

function memorySessionStore(): SessionStore {
  const rows = new Map<string, SessionRecord>();
  return {
    insert(session: NewSession) {
      rows.set(session.idHash, { ...session });
    },
    findByHash(idHash) {
      return rows.get(idHash);
    },
    delete(idHash) {
      return rows.delete(idHash);
    },
  };
}

/** An in-memory trip store. Only findTrip is used by the people rules; the rest is minimal. */
function memoryTripStore(): TripStore & { trips: Map<number, StoredTrip> } {
  const trips = new Map<number, StoredTrip>();
  const store: TripStore & { trips: Map<number, StoredTrip> } = {
    trips,
    insertTrip(trip) {
      const id = trips.size + 1;
      trips.set(id, { id, owner_id: trip.ownerId, name: trip.name, createdAt: trip.createdAt });
      return id;
    },
    listTripsByOwner(ownerId) {
      return [...trips.values()].filter((trip) => trip.owner_id === ownerId);
    },
    findTrip(id, ownerId) {
      const trip = trips.get(id);
      return trip !== undefined && trip.owner_id === ownerId ? trip : undefined;
    },
    deleteTrip(id, ownerId) {
      const trip = trips.get(id);
      if (trip === undefined || trip.owner_id !== ownerId) return false;
      return trips.delete(id);
    },
    transaction<T>(work: () => T): T {
      return work();
    },
  };
  return store;
}

/**
 * An in-memory people store. It enforces the per-trip name key the way the unique index does
 * (F3.R3), and records transactions and deletes so tests can see what changed.
 */
interface MemoryPeopleStore extends PersonStore {
  people: Map<number, StoredPerson>;
  nameKeys: Map<number, string>;
  inUse: Set<number>;
  transactionCount: number;
  deleteCount: number;
}

function memoryPeopleStore(): MemoryPeopleStore {
  const people = new Map<number, StoredPerson>();
  const nameKeys = new Map<number, string>();
  let nextId = 1;
  const store: MemoryPeopleStore = {
    people,
    nameKeys,
    inUse: new Set<number>(),
    transactionCount: 0,
    deleteCount: 0,
    insertPerson(person: NewStoredPerson) {
      for (const [id, key] of nameKeys) {
        const existing = people.get(id);
        if (existing?.tripId === person.tripId && key === person.nameKey) {
          throw new DuplicatePersonError();
        }
      }
      const id = nextId;
      nextId += 1;
      people.set(id, { id, tripId: person.tripId, name: person.name, createdAt: person.createdAt });
      nameKeys.set(id, person.nameKey);
      return id;
    },
    listPeopleByTrip(tripId) {
      return [...people.values()].filter((person) => person.tripId === tripId);
    },
    findPersonOnTrip(personId, tripId) {
      const person = people.get(personId);
      return person !== undefined && person.tripId === tripId ? person : undefined;
    },
    deletePerson(personId) {
      store.deleteCount += 1;
      nameKeys.delete(personId);
      return people.delete(personId);
    },
    isPersonInUse(personId) {
      return store.inUse.has(personId);
    },
    transaction<T>(work: () => T): T {
      store.transactionCount += 1;
      return work();
    },
  };
  return store;
}

/**
 * A fake Db for the real expense usage check. Each `get` is recorded with its parameters and answers
 * with one row when `found` is true. Any write or other read is recorded too, so a test can see that
 * the check ran no writes.
 */
interface FakeExpenseDb extends Db {
  calls: { method: 'exec' | 'run' | 'get' | 'all'; sql: string; params: readonly SqlValue[] }[];
}

function fakeExpenseDb(found: boolean): FakeExpenseDb {
  const calls: FakeExpenseDb['calls'] = [];
  return {
    calls,
    exec(sql: string) {
      calls.push({ method: 'exec', sql, params: [] });
    },
    run(sql: string, params: readonly SqlValue[] = []): RunResult {
      calls.push({ method: 'run', sql, params });
      return { changes: 0, lastInsertRowid: 0 };
    },
    get<T>(sql: string, params: readonly SqlValue[] = []): T | undefined {
      calls.push({ method: 'get', sql, params });
      return found ? ({ 1: 1 } as T) : undefined;
    },
    all<T>(sql: string, params: readonly SqlValue[] = []): T[] {
      calls.push({ method: 'all', sql, params });
      return [];
    },
  };
}

/** A service fake whose methods are spies, for tests that check what the handler sends. */
function fakeService(): PeopleRouteService {
  return {
    listPeople: vi.fn((): ReturnType<PeopleRouteService['listPeople']> => ({ ok: false, reason: 'not-found' })),
    addPerson: vi.fn((): ReturnType<PeopleRouteService['addPerson']> => ({ ok: false, reason: 'not-found' })),
    removePerson: vi.fn((): ReturnType<PeopleRouteService['removePerson']> => ({ ok: false, reason: 'not-found' })),
  };
}

/** Starts a live session for a user and returns the Cookie header value. */
function cookieFor(sessions: SessionStore, userId: number): string {
  const token = createSession({ userId, store: sessions, clock, random });
  return `__Host-sid=${token}`;
}

function request(
  options: { cookie?: string; body?: unknown; id?: string; personId?: string } = {},
): PersonRequest {
  return {
    headers: { cookie: options.cookie },
    body: options.body,
    params: { id: options.id, personId: options.personId },
  };
}

interface TestDeps extends PeopleRouteDeps {
  sessions: SessionStore;
  trips: ReturnType<typeof memoryTripStore>;
  people: MemoryPeopleStore;
}

/** Deps with the real people rules over in-memory stores, so ownership and duplicates work as in the app. */
function depsFor(): TestDeps {
  const trips = memoryTripStore();
  const people = memoryPeopleStore();
  const sessions = memorySessionStore();
  return {
    sessions,
    clock,
    service: peopleRouteService({ store: people, tripStore: trips, clock }),
    trips,
    people,
  };
}

/** Puts one trip owned by the given user into the trip store and returns its ID. */
function addTrip(deps: TestDeps, ownerId: number): number {
  return deps.trips.insertTrip({ ownerId, name: 'Lisbon', createdAt: NOW.toISOString() });
}

describe('GET /api/trips/:id/people (list)', () => {
  it('F3.AC10 with no cookie returns 401 with no people data and does not read people', () => {
    const service = fakeService();
    const res = fakeResponse();

    listPeopleHandler({ sessions: memorySessionStore(), clock, service })(request({ id: '1' }), res);

    expect(res.statusCode).toBe(401);
    expect(res.body).toEqual({ error: 'Unauthorized' });
    expect(res.body).not.toHaveProperty('people');
    expect(service.listPeople).not.toHaveBeenCalled();
  });

  it('F3.AC10 with an unknown session cookie returns 401 with reason expired and no people data', () => {
    const deps = depsFor();
    const res = fakeResponse();

    listPeopleHandler(deps)(request({ cookie: '__Host-sid=not-a-real-session', id: '1' }), res);

    expect(res.statusCode).toBe(401);
    expect(res.body).toEqual({ error: 'Unauthorized', reason: 'expired' });
    expect(res.body).not.toHaveProperty('people');
  });

  it('F3.AC12 returns 200 with the people in the order added, each only as id and name', () => {
    const deps = depsFor();
    const cookie = cookieFor(deps.sessions, OWNER);
    const tripId = addTrip(deps, OWNER);
    deps.service.addPerson({ ownerId: OWNER, tripId, rawName: 'Sam' });
    deps.service.addPerson({ ownerId: OWNER, tripId, rawName: 'Alex' });
    const res = fakeResponse();

    listPeopleHandler(deps)(request({ cookie, id: String(tripId) }), res);

    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({
      people: [
        { id: 1, name: 'Sam' },
        { id: 2, name: 'Alex' },
      ],
    });
  });

  it('F3.AC12 list response contains no owner_id or trip_id', () => {
    const deps = depsFor();
    const cookie = cookieFor(deps.sessions, OWNER);
    const tripId = addTrip(deps, OWNER);
    deps.service.addPerson({ ownerId: OWNER, tripId, rawName: 'Sam' });
    const res = fakeResponse();

    listPeopleHandler(deps)(request({ cookie, id: String(tripId) }), res);

    expect(JSON.stringify(res.body)).not.toContain('owner_id');
    expect(JSON.stringify(res.body)).not.toContain('tripId');
  });

  it('F3.AC9 another user\'s trip returns 404 with the same body as an unknown trip and lists nothing', () => {
    const deps = depsFor();
    const otherTrip = addTrip(deps, OTHER_USER);
    deps.service.addPerson({ ownerId: OTHER_USER, tripId: otherTrip, rawName: 'Private' });
    const cookie = cookieFor(deps.sessions, OWNER);
    const otherUsersTrip = fakeResponse();
    const unknown = fakeResponse();

    listPeopleHandler(deps)(request({ cookie, id: String(otherTrip) }), otherUsersTrip);
    listPeopleHandler(deps)(request({ cookie, id: UNKNOWN_ID }), unknown);

    expect(otherUsersTrip.statusCode).toBe(404);
    expect(unknown.statusCode).toBe(404);
    expect(otherUsersTrip.body).toEqual(unknown.body);
    expect(JSON.stringify(otherUsersTrip.body)).not.toContain('Private');
  });
});

describe('POST /api/trips/:id/people (add)', () => {
  it('F3.AC10 with no cookie returns 401 with no people data and adds nothing', () => {
    const service = fakeService();
    const res = fakeResponse();

    addPersonHandler({ sessions: memorySessionStore(), clock, service })(
      request({ id: '1', body: { name: 'Sam' } }),
      res,
    );

    expect(res.statusCode).toBe(401);
    expect(res.body).toEqual({ error: 'Unauthorized' });
    expect(res.body).not.toHaveProperty('person');
    expect(service.addPerson).not.toHaveBeenCalled();
  });

  it('F3.AC2 a name of only spaces returns 400 with the field name and message and adds no person', () => {
    const deps = depsFor();
    const cookie = cookieFor(deps.sessions, OWNER);
    const tripId = addTrip(deps, OWNER);
    const res = fakeResponse();

    addPersonHandler(deps)(request({ cookie, id: String(tripId), body: { name: '   ' } }), res);

    expect(res.statusCode).toBe(400);
    expect(res.body).toEqual({ field: 'name', message: 'Enter a name.' });
    expect(deps.people.people.size).toBe(0);
  });

  it('F3.AC2 a valid name is trimmed, returns 201 with the person, and saves it for the trip', () => {
    const deps = depsFor();
    const cookie = cookieFor(deps.sessions, OWNER);
    const tripId = addTrip(deps, OWNER);
    const res = fakeResponse();

    addPersonHandler(deps)(request({ cookie, id: String(tripId), body: { name: '  Sam  ' } }), res);

    expect(res.statusCode).toBe(201);
    expect(res.body).toEqual({ person: { id: 1, name: 'Sam' } });
    expect(deps.people.people.get(1)?.name).toBe('Sam');
  });

  it('F3.AC3 a name of 101 characters returns 400 with the field name and message and adds no person', () => {
    const deps = depsFor();
    const cookie = cookieFor(deps.sessions, OWNER);
    const tripId = addTrip(deps, OWNER);
    const res = fakeResponse();

    addPersonHandler(deps)(request({ cookie, id: String(tripId), body: { name: 'a'.repeat(101) } }), res);

    expect(res.statusCode).toBe(400);
    expect(res.body).toEqual({ field: 'name', message: 'Name must be 100 characters or fewer.' });
    expect(deps.people.people.size).toBe(0);
  });

  it('F3.AC3 a name of exactly 100 characters returns 201', () => {
    const deps = depsFor();
    const cookie = cookieFor(deps.sessions, OWNER);
    const tripId = addTrip(deps, OWNER);
    const res = fakeResponse();

    addPersonHandler(deps)(request({ cookie, id: String(tripId), body: { name: 'a'.repeat(100) } }), res);

    expect(res.statusCode).toBe(201);
  });

  it('F3.AC2 a bad name from the service is sent as 400 with the field name and message', () => {
    const service = fakeService();
    vi.mocked(service.addPerson).mockReturnValueOnce({
      ok: false,
      status: 400,
      field: 'name',
      message: 'Enter a name.',
    });
    const sessions = memorySessionStore();
    const cookie = cookieFor(sessions, OWNER);
    const res = fakeResponse();

    addPersonHandler({ sessions, clock, service })(request({ cookie, id: '1', body: { name: ' ' } }), res);

    expect(res.statusCode).toBe(400);
    expect(res.body).toEqual({ field: 'name', message: 'Enter a name.' });
    expect(service.addPerson).toHaveBeenCalledWith({ ownerId: OWNER, tripId: 1, rawName: ' ' });
  });

  it('F3.AC4 a name already on the trip, in a different case, returns 409 with the field name and adds no person', () => {
    const deps = depsFor();
    const cookie = cookieFor(deps.sessions, OWNER);
    const tripId = addTrip(deps, OWNER);
    deps.service.addPerson({ ownerId: OWNER, tripId, rawName: 'Sam' });
    const res = fakeResponse();

    addPersonHandler(deps)(request({ cookie, id: String(tripId), body: { name: 'sam' } }), res);

    expect(res.statusCode).toBe(409);
    expect(res.body).toEqual({
      field: 'name',
      message: 'Someone with this name is already on this trip.',
    });
    expect(deps.people.people.size).toBe(1);
  });

  it('F3.AC4 the same name on a different trip returns 201', () => {
    const deps = depsFor();
    const cookie = cookieFor(deps.sessions, OWNER);
    const firstTrip = addTrip(deps, OWNER);
    const secondTrip = addTrip(deps, OWNER);
    deps.service.addPerson({ ownerId: OWNER, tripId: firstTrip, rawName: 'Sam' });
    const res = fakeResponse();

    addPersonHandler(deps)(request({ cookie, id: String(secondTrip), body: { name: 'Sam' } }), res);

    expect(res.statusCode).toBe(201);
  });

  it('F3.AC9 adding to another user\'s trip returns 404 with the same body as an unknown trip and adds nothing', () => {
    const deps = depsFor();
    const otherTrip = addTrip(deps, OTHER_USER);
    const cookie = cookieFor(deps.sessions, OWNER);
    const otherUsersTrip = fakeResponse();
    const unknown = fakeResponse();

    addPersonHandler(deps)(request({ cookie, id: String(otherTrip), body: { name: 'Sam' } }), otherUsersTrip);
    addPersonHandler(deps)(request({ cookie, id: UNKNOWN_ID, body: { name: 'Sam' } }), unknown);

    expect(otherUsersTrip.statusCode).toBe(404);
    expect(unknown.statusCode).toBe(404);
    expect(otherUsersTrip.body).toEqual(unknown.body);
    expect(deps.people.people.size).toBe(0);
  });

  it('F3.AC12 add response contains no owner_id', () => {
    const deps = depsFor();
    const cookie = cookieFor(deps.sessions, OWNER);
    const tripId = addTrip(deps, OWNER);
    const res = fakeResponse();

    addPersonHandler(deps)(request({ cookie, id: String(tripId), body: { name: 'Sam' } }), res);

    expect(JSON.stringify(res.body)).not.toContain('owner_id');
  });

  it('F3.AC2 passes the logged-in user, the trip and the raw name to the service', () => {
    const service = fakeService();
    const sessions = memorySessionStore();
    const cookie = cookieFor(sessions, OWNER);
    const res = fakeResponse();

    addPersonHandler({ sessions, clock, service })(request({ cookie, id: '3', body: { name: 'Sam' } }), res);

    expect(service.addPerson).toHaveBeenCalledWith({ ownerId: OWNER, tripId: 3, rawName: 'Sam' });
  });
});

describe('DELETE /api/trips/:id/people/:personId (remove)', () => {
  it('F3.AC10 with no cookie returns 401 with no people data and removes nothing', () => {
    const deps = depsFor();
    const tripId = addTrip(deps, OWNER);
    deps.service.addPerson({ ownerId: OWNER, tripId, rawName: 'Sam' });
    const res = fakeResponse();

    removePersonHandler(deps)(request({ id: String(tripId), personId: '1' }), res);

    expect(res.statusCode).toBe(401);
    expect(res.body).toEqual({ error: 'Unauthorized' });
    expect(deps.people.people.has(1)).toBe(true);
  });

  it('F3.AC10 with no cookie does not call the service', () => {
    const service = fakeService();
    const res = fakeResponse();

    removePersonHandler({ sessions: memorySessionStore(), clock, service })(
      request({ id: '1', personId: '1' }),
      res,
    );

    expect(res.statusCode).toBe(401);
    expect(service.removePerson).not.toHaveBeenCalled();
  });

  it('F3.R6 the owner\'s remove of a person not in use returns 204 with no body and deletes them in one transaction', () => {
    const deps = depsFor();
    const cookie = cookieFor(deps.sessions, OWNER);
    const tripId = addTrip(deps, OWNER);
    deps.service.addPerson({ ownerId: OWNER, tripId, rawName: 'Sam' });
    const res = fakeResponse();

    removePersonHandler(deps)(request({ cookie, id: String(tripId), personId: '1' }), res);

    expect(res.statusCode).toBe(204);
    expect(res.body).toBeUndefined();
    expect(res.ended).toBe(true);
    expect(deps.people.people.has(1)).toBe(false);
    expect(deps.people.transactionCount).toBe(1);
  });

  it('F3.AC8 a person in use returns 409 with the message and is not deleted', () => {
    const deps = depsFor();
    const cookie = cookieFor(deps.sessions, OWNER);
    const tripId = addTrip(deps, OWNER);
    deps.service.addPerson({ ownerId: OWNER, tripId, rawName: 'Sam' });
    deps.people.inUse.add(1);
    const res = fakeResponse();

    removePersonHandler(deps)(request({ cookie, id: String(tripId), personId: '1' }), res);

    expect(res.statusCode).toBe(409);
    expect(res.body).toEqual({
      error: "This person is in an expense or payment, so they can't be removed.",
    });
    expect(deps.people.people.has(1)).toBe(true);
    expect(deps.people.deleteCount).toBe(0);
  });

  it('F3.AC9 another user\'s trip returns 404 with the same body as an unknown trip and nothing is removed', () => {
    const deps = depsFor();
    const otherTrip = addTrip(deps, OTHER_USER);
    deps.service.addPerson({ ownerId: OTHER_USER, tripId: otherTrip, rawName: 'Private' });
    const cookie = cookieFor(deps.sessions, OWNER);
    const otherUsersTrip = fakeResponse();
    const unknown = fakeResponse();

    removePersonHandler(deps)(request({ cookie, id: String(otherTrip), personId: '1' }), otherUsersTrip);
    removePersonHandler(deps)(request({ cookie, id: UNKNOWN_ID, personId: '1' }), unknown);

    expect(otherUsersTrip.statusCode).toBe(404);
    expect(unknown.statusCode).toBe(404);
    expect(otherUsersTrip.body).toEqual(unknown.body);
    expect(deps.people.people.get(1)?.name).toBe('Private');
  });

  it('F3.AC9 a missing person on the user\'s trip returns 404 with the same body as a person on another trip', () => {
    const deps = depsFor();
    const cookie = cookieFor(deps.sessions, OWNER);
    const ownTrip = addTrip(deps, OWNER);
    const otherTrip = addTrip(deps, OTHER_USER);
    deps.service.addPerson({ ownerId: OTHER_USER, tripId: otherTrip, rawName: 'Private' });
    const missing = fakeResponse();
    const onAnotherTrip = fakeResponse();

    removePersonHandler(deps)(request({ cookie, id: String(ownTrip), personId: UNKNOWN_ID }), missing);
    removePersonHandler(deps)(request({ cookie, id: String(ownTrip), personId: '1' }), onAnotherTrip);

    expect(missing.statusCode).toBe(404);
    expect(onAnotherTrip.statusCode).toBe(404);
    expect(onAnotherTrip.body).toEqual(missing.body);
    expect(deps.people.people.get(1)?.name).toBe('Private');
  });

  it('F3.AC9 a person ID that is not a positive whole number returns 404 without calling the service', () => {
    const service = fakeService();
    const sessions = memorySessionStore();
    const cookie = cookieFor(sessions, OWNER);
    const res = fakeResponse();

    removePersonHandler({ sessions, clock, service })(request({ cookie, id: '1', personId: 'abc' }), res);

    expect(res.statusCode).toBe(404);
    expect(res.body).toEqual({ error: 'Not found' });
    expect(service.removePerson).not.toHaveBeenCalled();
  });

  it('F3.AC12 a 404 or 409 body contains no owner_id', () => {
    const deps = depsFor();
    const cookie = cookieFor(deps.sessions, OWNER);
    const tripId = addTrip(deps, OWNER);
    deps.service.addPerson({ ownerId: OWNER, tripId, rawName: 'Sam' });
    deps.people.inUse.add(1);
    const inUse = fakeResponse();
    const missing = fakeResponse();

    removePersonHandler(deps)(request({ cookie, id: String(tripId), personId: '1' }), inUse);
    removePersonHandler(deps)(request({ cookie, id: UNKNOWN_ID, personId: '1' }), missing);

    expect(JSON.stringify(inUse.body)).not.toContain('owner_id');
    expect(JSON.stringify(missing.body)).not.toContain('owner_id');
  });

  it('F4.AC12 removing a person in an expense on the owner\'s trip returns 409 from the real expense check and deletes nothing', () => {
    const deps = depsFor();
    const cookie = cookieFor(deps.sessions, OWNER);
    const tripId = addTrip(deps, OWNER);
    deps.service.addPerson({ ownerId: OWNER, tripId, rawName: 'Sam' });
    const db = fakeExpenseDb(true);
    deps.people.isPersonInUse = (personId, ownerId) => isPersonInUse(db, personId, ownerId);
    const res = fakeResponse();

    removePersonHandler(deps)(request({ cookie, id: String(tripId), personId: '1' }), res);

    expect(res.statusCode).toBe(409);
    expect(res.body).toEqual({
      error: "This person is in an expense or payment, so they can't be removed.",
    });
    expect(db.calls.map((call) => call.method)).toEqual(['get']);
    expect(db.calls[0]?.params).toEqual([1, OWNER, 1, OWNER]);
    expect(deps.people.people.has(1)).toBe(true);
    expect(deps.people.deleteCount).toBe(0);
  });

  it('F4.AC12 removing a person with no expense on the owner\'s trip is not blocked by the real expense check', () => {
    const deps = depsFor();
    const cookie = cookieFor(deps.sessions, OWNER);
    const tripId = addTrip(deps, OWNER);
    deps.service.addPerson({ ownerId: OWNER, tripId, rawName: 'Sam' });
    const db = fakeExpenseDb(false);
    deps.people.isPersonInUse = (personId, ownerId) => isPersonInUse(db, personId, ownerId);
    const res = fakeResponse();

    removePersonHandler(deps)(request({ cookie, id: String(tripId), personId: '1' }), res);

    expect(res.statusCode).toBe(204);
    expect(deps.people.people.has(1)).toBe(false);
  });
});
