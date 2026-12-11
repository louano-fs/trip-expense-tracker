import { describe, expect, it, vi } from 'vitest';
import type { NewSession, SessionRecord } from '../../db/repositories/sessions.ts';
import { createSession, type Clock, type SessionStore } from '../../auth/sessions.ts';
import {
  BalanceTotalError,
  type BalanceEntry,
  type GetBalancesResult,
} from '../../balances/service.ts';
import { createErrorHandler, GENERIC_ERROR_MESSAGE, type ErrorLogger } from '../errors.ts';
import type { RouteResponse } from './auth.ts';
import {
  balancesRouter,
  getBalancesHandler,
  type BalanceRequest,
  type BalanceRouteDeps,
  type BalanceRouteService,
} from './balances.ts';

// Fixed clock: no test reads the real time (project rules).
const NOW = new Date('2026-12-03T10:00:00.000Z');
const clock: Clock = { now: () => NOW };
const random = (size: number): Uint8Array => new Uint8Array(size).fill(7);

const OWNER = 1;
const OTHER_USER = 2;
const TRIP = 5;
const MISSING_TRIP = '999';
const NOT_FOUND_BODY = { error: 'Not found' };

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

/** An in-memory session store, so no database is needed (project rules). */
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

/** Starts a live session for a user and returns the Cookie header value. */
function cookieFor(sessions: SessionStore, userId: number): string {
  const token = createSession({ userId, store: sessions, clock, random });
  return `__Host-sid=${token}`;
}

/** A balance entry as the real service returns it, for the given person. */
function entry(id: number, name: string, balanceCents: number): BalanceEntry {
  return {
    row: { personId: id, balanceCents },
    person: { id, tripId: TRIP, name, createdAt: NOW.toISOString() },
  };
}

/**
 * A fake balances service. Trips map to their owner, so another user's trip and a missing trip both
 * give not-found, as the real rules do. The result for an owned trip can be set per test.
 */
interface FakeBalanceService extends BalanceRouteService {
  result: GetBalancesResult;
  /** When set, the next call throws this error instead of returning. */
  throwNext?: Error;
}

function fakeBalanceService(owners: Map<number, number>): FakeBalanceService {
  const service: FakeBalanceService = {
    result: {
      ok: true,
      balances: [entry(1, 'Sam', 5000), entry(2, 'Alex', -1000), entry(3, 'Jo', -4000)],
      totalCents: 0,
      expenseCount: 2,
    },
    getBalances: vi.fn((input: { ownerId: number; tripId: number }): GetBalancesResult => {
      if (service.throwNext !== undefined) {
        const err = service.throwNext;
        service.throwNext = undefined;
        throw err;
      }
      if (owners.get(input.tripId) !== input.ownerId) {
        return { ok: false, reason: 'not-found' };
      }
      return service.result;
    }),
  };
  return service;
}

function request(options: { cookie?: string; id?: string } = {}): BalanceRequest {
  return {
    headers: { cookie: options.cookie },
    params: { id: options.id },
  };
}

function depsWith(service: BalanceRouteService, sessions: SessionStore): BalanceRouteDeps {
  return { sessions, clock, service };
}

describe('GET /api/trips/:id/balances (F5.R6)', () => {
  it('F5.AC10 with no cookie returns 401 with no balance data and does not call the service', () => {
    const service = fakeBalanceService(new Map([[TRIP, OWNER]]));
    const res = fakeResponse();
    const next = vi.fn();

    getBalancesHandler(depsWith(service, memorySessionStore()))(
      request({ id: String(TRIP) }),
      res,
      next,
    );

    expect(res.statusCode).toBe(401);
    expect(res.body).toEqual({ error: 'Unauthorized' });
    expect(res.body).not.toHaveProperty('balances');
    expect(service.getBalances).not.toHaveBeenCalled();
    expect(next).not.toHaveBeenCalled();
  });

  it('F5.AC10 with an unknown session cookie returns 401 with reason expired and no balance data', () => {
    const sessions = memorySessionStore();
    const service = fakeBalanceService(new Map([[TRIP, OWNER]]));
    const res = fakeResponse();

    getBalancesHandler(depsWith(service, sessions))(
      request({ cookie: '__Host-sid=not-a-real-token', id: String(TRIP) }),
      res,
      vi.fn(),
    );

    expect(res.statusCode).toBe(401);
    expect(res.body).toEqual({ error: 'Unauthorized', reason: 'expired' });
    expect(res.body).not.toHaveProperty('balances');
    expect(service.getBalances).not.toHaveBeenCalled();
  });

  it("F5.AC10 gives another user's trip a 404 with the same body as a missing trip", () => {
    const sessions = memorySessionStore();
    const service = fakeBalanceService(new Map([[TRIP, OWNER]]));
    const handler = getBalancesHandler(depsWith(service, sessions));

    const otherUserRes = fakeResponse();
    handler(request({ cookie: cookieFor(sessions, OTHER_USER), id: String(TRIP) }), otherUserRes, vi.fn());

    const missingRes = fakeResponse();
    handler(request({ cookie: cookieFor(sessions, OTHER_USER), id: MISSING_TRIP }), missingRes, vi.fn());

    expect(otherUserRes.statusCode).toBe(404);
    expect(missingRes.statusCode).toBe(404);
    expect(otherUserRes.body).toEqual(NOT_FOUND_BODY);
    expect(missingRes.body).toEqual(otherUserRes.body);
    expect(otherUserRes.body).not.toHaveProperty('balances');
  });

  it('F5.AC10 gives a 404 with no balance data for a trip ID that is not a positive whole number', () => {
    const sessions = memorySessionStore();
    const service = fakeBalanceService(new Map([[TRIP, OWNER]]));
    const res = fakeResponse();

    getBalancesHandler(depsWith(service, sessions))(
      request({ cookie: cookieFor(sessions, OWNER), id: 'abc' }),
      res,
      vi.fn(),
    );

    expect(res.statusCode).toBe(404);
    expect(res.body).toEqual(NOT_FOUND_BODY);
    expect(service.getBalances).not.toHaveBeenCalled();
  });

  it('F5.AC11 success body has no owner_id and only person ID, name and whole-cent balances', () => {
    const sessions = memorySessionStore();
    const service = fakeBalanceService(new Map([[TRIP, OWNER]]));
    const res = fakeResponse();

    getBalancesHandler(depsWith(service, sessions))(
      request({ cookie: cookieFor(sessions, OWNER), id: String(TRIP) }),
      res,
      vi.fn(),
    );

    expect(res.statusCode).toBe(200);
    expect(JSON.stringify(res.body)).not.toContain('owner_id');
    expect(res.body).toEqual({
      balances: [
        { person: { id: 1, name: 'Sam' }, balanceCents: 5000 },
        { person: { id: 2, name: 'Alex' }, balanceCents: -1000 },
        { person: { id: 3, name: 'Jo' }, balanceCents: -4000 },
      ],
      totalCents: 0,
      expenseCount: 2,
    });
    const body = res.body as { balances: Array<{ balanceCents: number }>; totalCents: number };
    for (const row of body.balances) {
      expect(Number.isInteger(row.balanceCents)).toBe(true);
    }
    expect(Number.isInteger(body.totalCents)).toBe(true);
  });

  it('F5.AC8 success body expenseCount equals the count from the service', () => {
    const sessions = memorySessionStore();
    const service = fakeBalanceService(new Map([[TRIP, OWNER]]));
    service.result = { ok: true, balances: [entry(1, 'Sam', 0)], totalCents: 0, expenseCount: 0 };
    const res = fakeResponse();

    getBalancesHandler(depsWith(service, sessions))(
      request({ cookie: cookieFor(sessions, OWNER), id: String(TRIP) }),
      res,
      vi.fn(),
    );

    expect(res.statusCode).toBe(200);
    expect(res.body).toMatchObject({ expenseCount: 0, totalCents: 0 });
  });

  it('F5.AC8 success body expenseCount matches the count from a service result with expenses', () => {
    const sessions = memorySessionStore();
    const service = fakeBalanceService(new Map([[TRIP, OWNER]]));
    service.result = { ok: true, balances: [entry(1, 'Sam', 0)], totalCents: 0, expenseCount: 7 };
    const res = fakeResponse();

    getBalancesHandler(depsWith(service, sessions))(
      request({ cookie: cookieFor(sessions, OWNER), id: String(TRIP) }),
      res,
      vi.fn(),
    );

    expect(res.body).toMatchObject({ expenseCount: 7 });
  });

  it('F5.R6 passes a BalanceTotalError to next so the error handler gives 500 with no balance data', () => {
    const sessions = memorySessionStore();
    const service = fakeBalanceService(new Map([[TRIP, OWNER]]));
    const thrown = new BalanceTotalError(5);
    service.throwNext = thrown;
    const res = fakeResponse();
    const next = vi.fn();

    getBalancesHandler(depsWith(service, sessions))(
      request({ cookie: cookieFor(sessions, OWNER), id: String(TRIP) }),
      res,
      next,
    );

    expect(next).toHaveBeenCalledWith(thrown);
    expect(res.body).toBeUndefined();

    // Run the real error handler on what next received: it must answer 500 with no balance data.
    const logged: Array<{ msg: string }> = [];
    const logger: ErrorLogger = {
      error(_obj, msg) {
        logged.push({ msg });
      },
    };
    const errorRes = fakeResponse();
    createErrorHandler(logger)(
      next.mock.calls[0]?.[0],
      { method: 'GET', path: `/api/trips/${TRIP}/balances` },
      { ...errorRes, headersSent: false },
      vi.fn(),
    );
    expect(errorRes.statusCode).toBe(500);
    expect(errorRes.body).toEqual({ error: GENERIC_ERROR_MESSAGE });
    expect(errorRes.body).not.toHaveProperty('balances');
  });

  it('F5.R6 registers only a GET route for the balance path (no write route)', () => {
    const sessions = memorySessionStore();
    const service = fakeBalanceService(new Map([[TRIP, OWNER]]));
    const router = balancesRouter(depsWith(service, sessions));
    // Express's Router keeps its routes in `stack`; the typed API does not expose the methods.
    const stack = (router as unknown as {
      stack: Array<{ route?: { path: string; methods: Record<string, boolean> } }>;
    }).stack;
    const routes = stack
      .filter((layer) => layer.route !== undefined)
      .map((layer) => ({
        path: layer.route?.path,
        methods: Object.keys(layer.route?.methods ?? {}).sort(),
      }));
    expect(routes).toEqual([{ path: '/api/trips/:id/balances', methods: ['get'] }]);
  });
});
