import { describe, expect, it, vi } from 'vitest';
import type { NewSession, SessionRecord } from '../../db/repositories/sessions.ts';
import { createSession, type Clock, type SessionStore } from '../../auth/sessions.ts';
import {
  PERSON_NOT_ON_TRIP_MESSAGE,
  PAYER_REQUIRED_MESSAGE,
  PARTICIPANTS_REQUIRED_MESSAGE,
  type AddExpenseResult,
  type DeleteExpenseResult,
  type ListExpensesResult,
} from '../../expenses/service.ts';
import type { ExpenseView } from '../../expenses/views.ts';
import type { RouteResponse } from './auth.ts';
import {
  addExpenseHandler,
  deleteExpenseHandler,
  listExpensesHandler,
  type ExpenseRequest,
  type ExpenseRouteService,
  type ExpenseRouteDeps,
} from './expenses.ts';

// Fixed clock: no test reads the real time (project rules).
const NOW = new Date('2026-12-03T10:00:00.000Z');
const clock: Clock = { now: () => NOW };
const random = (size: number): Uint8Array => new Uint8Array(size).fill(7);

const OWNER = 1;
const OTHER_USER = 2;
const TRIP = 5;
const UNKNOWN_ID = '999';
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

interface FakeExpenseService extends ExpenseRouteService {
  /** Expenses the fake has accepted, with the trip each one is on. */
  rows: Array<{ tripId: number; expense: ExpenseView }>;
}

/**
 * A fake expenses service. Trips map to their owner, so another user's trip and a missing trip both
 * give not-found, as the real rules do. Successful adds are kept so tests can see what was saved.
 * Tests that need a 400 queue it with mockReturnValueOnce.
 */
function fakeExpenseService(owners: Map<number, number>): FakeExpenseService {
  const rows: FakeExpenseService['rows'] = [];
  let nextId = 1;
  const owns = (tripId: number, ownerId: number): boolean => owners.get(tripId) === ownerId;
  const service: FakeExpenseService = {
    rows,
    listExpenses: vi.fn((input: Parameters<ExpenseRouteService['listExpenses']>[0]): ListExpensesResult => {
      if (!owns(input.tripId, input.ownerId)) {
        return { ok: false, reason: 'not-found' };
      }
      return {
        ok: true,
        expenses: rows.filter((row) => row.tripId === input.tripId).map((row) => row.expense),
      };
    }),
    addExpense: vi.fn((input: Parameters<ExpenseRouteService['addExpense']>[0]): AddExpenseResult => {
      if (!owns(input.tripId, input.ownerId)) {
        return { ok: false, reason: 'not-found' };
      }
      const expense: ExpenseView = {
        id: nextId,
        description: input.description,
        amountCents: 1200,
        payer: { id: input.payerId ?? 0, name: 'Sam' },
        participants: input.participantIds.map((id) => ({ id, name: 'Sam', shareCents: 1200 })),
        createdAt: NOW.toISOString(),
      };
      nextId += 1;
      rows.push({ tripId: input.tripId, expense });
      return { ok: true, expense };
    }),
    deleteExpense: vi.fn((input: Parameters<ExpenseRouteService['deleteExpense']>[0]): DeleteExpenseResult => {
      if (!owns(input.tripId, input.ownerId)) {
        return { ok: false, reason: 'not-found' };
      }
      const index = rows.findIndex(
        (row) => row.tripId === input.tripId && row.expense.id === input.expenseId,
      );
      if (index === -1) {
        return { ok: false, reason: 'not-found' };
      }
      rows.splice(index, 1);
      return { ok: true };
    }),
  };
  return service;
}

function request(
  options: {
    cookie?: string;
    body?: unknown;
    id?: string;
    expenseId?: string;
  } = {},
): ExpenseRequest {
  return {
    headers: { cookie: options.cookie },
    body: options.body,
    params: { id: options.id, expenseId: options.expenseId },
  };
}

function depsWith(service: FakeExpenseService, sessions: SessionStore): ExpenseRouteDeps {
  return { sessions, clock, service };
}

/** A valid add body. Tests change one field at a time. */
function validBody(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    description: 'Dinner',
    amount: '12.50',
    payerId: 1,
    participantIds: [1, 2],
    ...overrides,
  };
}

/** The expense view as the fake service makes it. Used to check the add and list responses. */
function sampleExpense(id: number): ExpenseView {
  return {
    id,
    description: 'Dinner',
    amountCents: 1250,
    payer: { id: 1, name: 'Sam' },
    participants: [{ id: 1, name: 'Sam', shareCents: 1250 }],
    createdAt: NOW.toISOString(),
  };
}

describe('GET /api/trips/:id/expenses (list)', () => {
  it('F4.AC15 with no cookie returns 401 with no expense data and does not call the service', () => {
    const service = fakeExpenseService(new Map([[TRIP, OWNER]]));
    const res = fakeResponse();

    listExpensesHandler({ sessions: memorySessionStore(), clock, service })(
      request({ id: String(TRIP) }),
      res,
    );

    expect(res.statusCode).toBe(401);
    expect(res.body).toEqual({ error: 'Unauthorized' });
    expect(res.body).not.toHaveProperty('expenses');
    expect(service.listExpenses).not.toHaveBeenCalled();
  });

  it('F4.AC15 with an unknown session cookie returns 401 with reason expired and no expense data', () => {
    const sessions = memorySessionStore();
    const service = fakeExpenseService(new Map([[TRIP, OWNER]]));
    const res = fakeResponse();

    listExpensesHandler(depsWith(service, sessions))(
      request({ cookie: '__Host-sid=not-a-real-session', id: String(TRIP) }),
      res,
    );

    expect(res.statusCode).toBe(401);
    expect(res.body).toEqual({ error: 'Unauthorized', reason: 'expired' });
    expect(res.body).not.toHaveProperty('expenses');
  });

  it('F4.AC10 returns 200 with the expenses the service lists', () => {
    const sessions = memorySessionStore();
    const cookie = cookieFor(sessions, OWNER);
    const service = fakeExpenseService(new Map([[TRIP, OWNER]]));
    service.rows.push({ tripId: TRIP, expense: sampleExpense(1) });
    const res = fakeResponse();

    listExpensesHandler(depsWith(service, sessions))(request({ cookie, id: String(TRIP) }), res);

    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ expenses: [sampleExpense(1)] });
  });

  it('F4.AC13 another user\'s trip returns 404 with the same body as a missing trip and lists nothing', () => {
    const sessions = memorySessionStore();
    const cookie = cookieFor(sessions, OTHER_USER);
    const service = fakeExpenseService(new Map([[TRIP, OWNER]]));
    service.rows.push({ tripId: TRIP, expense: sampleExpense(1) });
    const ownersTrip = fakeResponse();
    const missing = fakeResponse();

    listExpensesHandler(depsWith(service, sessions))(request({ cookie, id: String(TRIP) }), ownersTrip);
    listExpensesHandler(depsWith(service, sessions))(request({ cookie, id: UNKNOWN_ID }), missing);

    expect(ownersTrip.statusCode).toBe(404);
    expect(missing.statusCode).toBe(404);
    expect(ownersTrip.body).toEqual(NOT_FOUND_BODY);
    expect(ownersTrip.body).toEqual(missing.body);
    expect(JSON.stringify(ownersTrip.body)).not.toContain('Dinner');
  });

  it('F4.AC17 list response contains no owner_id', () => {
    const sessions = memorySessionStore();
    const cookie = cookieFor(sessions, OWNER);
    const service = fakeExpenseService(new Map([[TRIP, OWNER]]));
    service.rows.push({ tripId: TRIP, expense: sampleExpense(1) });
    const res = fakeResponse();

    listExpensesHandler(depsWith(service, sessions))(request({ cookie, id: String(TRIP) }), res);

    expect(JSON.stringify(res.body)).not.toContain('owner_id');
  });
});

describe('POST /api/trips/:id/expenses (add)', () => {
  it('F4.AC15 with no cookie returns 401 with no expense data and adds nothing', () => {
    const service = fakeExpenseService(new Map([[TRIP, OWNER]]));
    const res = fakeResponse();

    addExpenseHandler({ sessions: memorySessionStore(), clock, service })(
      request({ id: String(TRIP), body: validBody() }),
      res,
    );

    expect(res.statusCode).toBe(401);
    expect(res.body).toEqual({ error: 'Unauthorized' });
    expect(res.body).not.toHaveProperty('expense');
    expect(service.addExpense).not.toHaveBeenCalled();
    expect(service.rows).toHaveLength(0);
  });

  it('F4.AC1 returns 201 with the saved expense and keeps it on the trip', () => {
    const sessions = memorySessionStore();
    const cookie = cookieFor(sessions, OWNER);
    const service = fakeExpenseService(new Map([[TRIP, OWNER]]));
    const res = fakeResponse();

    addExpenseHandler(depsWith(service, sessions))(
      request({ cookie, id: String(TRIP), body: validBody() }),
      res,
    );

    expect(res.statusCode).toBe(201);
    expect(res.body).toHaveProperty('expense');
    expect(service.rows).toHaveLength(1);
    expect(service.rows[0]?.tripId).toBe(TRIP);
  });

  it('F4.AC14 a description that is not text is sent to the service as empty, so the 400 names the description field and no expense is created', () => {
    const sessions = memorySessionStore();
    const cookie = cookieFor(sessions, OWNER);
    const service = fakeExpenseService(new Map([[TRIP, OWNER]]));
    vi.mocked(service.addExpense).mockReturnValueOnce({
      ok: false,
      status: 400,
      field: 'description',
      message: 'Enter a description.',
    });
    const res = fakeResponse();

    addExpenseHandler(depsWith(service, sessions))(
      request({ cookie, id: String(TRIP), body: validBody({ description: 42 }) }),
      res,
    );

    expect(service.addExpense).toHaveBeenCalledWith(expect.objectContaining({ description: '' }));
    expect(res.statusCode).toBe(400);
    expect(res.body).toEqual({ field: 'description', message: 'Enter a description.' });
    expect(service.rows).toHaveLength(0);
  });

  it('F4.AC14 an amount that is not text is sent to the service as empty, so the 400 names the amount field', () => {
    const sessions = memorySessionStore();
    const cookie = cookieFor(sessions, OWNER);
    const service = fakeExpenseService(new Map([[TRIP, OWNER]]));
    vi.mocked(service.addExpense).mockReturnValueOnce({
      ok: false,
      status: 400,
      field: 'amount',
      message: 'Enter an amount.',
    });
    const res = fakeResponse();

    addExpenseHandler(depsWith(service, sessions))(
      request({ cookie, id: String(TRIP), body: validBody({ amount: 12.5 }) }),
      res,
    );

    expect(service.addExpense).toHaveBeenCalledWith(expect.objectContaining({ amount: '' }));
    expect(res.statusCode).toBe(400);
    expect(res.body).toEqual({ field: 'amount', message: 'Enter an amount.' });
    expect(service.rows).toHaveLength(0);
  });

  it('F4.AC14 a payer ID that is not a whole number is sent to the service as no payer, so the 400 names the payer field', () => {
    const sessions = memorySessionStore();
    const cookie = cookieFor(sessions, OWNER);
    const service = fakeExpenseService(new Map([[TRIP, OWNER]]));
    vi.mocked(service.addExpense).mockReturnValueOnce({
      ok: false,
      status: 400,
      field: 'payerId',
      message: PAYER_REQUIRED_MESSAGE,
    });
    const res = fakeResponse();

    addExpenseHandler(depsWith(service, sessions))(
      request({ cookie, id: String(TRIP), body: validBody({ payerId: '1' }) }),
      res,
    );

    expect(service.addExpense).toHaveBeenCalledWith(expect.objectContaining({ payerId: undefined }));
    expect(res.statusCode).toBe(400);
    expect(res.body).toEqual({ field: 'payerId', message: PAYER_REQUIRED_MESSAGE });
    expect(service.rows).toHaveLength(0);
  });

  it('F4.AC14 participant IDs that are not all whole numbers are sent to the service as none, so the 400 names the participants field', () => {
    const sessions = memorySessionStore();
    const cookie = cookieFor(sessions, OWNER);
    const service = fakeExpenseService(new Map([[TRIP, OWNER]]));
    vi.mocked(service.addExpense).mockReturnValueOnce({
      ok: false,
      status: 400,
      field: 'participantIds',
      message: PARTICIPANTS_REQUIRED_MESSAGE,
    });
    const res = fakeResponse();

    addExpenseHandler(depsWith(service, sessions))(
      request({ cookie, id: String(TRIP), body: validBody({ participantIds: [1, 'two'] }) }),
      res,
    );

    expect(service.addExpense).toHaveBeenCalledWith(expect.objectContaining({ participantIds: [] }));
    expect(res.statusCode).toBe(400);
    expect(res.body).toEqual({ field: 'participantIds', message: PARTICIPANTS_REQUIRED_MESSAGE });
    expect(service.rows).toHaveLength(0);
  });

  it('F4.AC14 a payer or participant not on the trip gets 400 with the field name and no expense is created', () => {
    const sessions = memorySessionStore();
    const cookie = cookieFor(sessions, OWNER);
    const service = fakeExpenseService(new Map([[TRIP, OWNER]]));
    vi.mocked(service.addExpense).mockReturnValueOnce({
      ok: false,
      status: 400,
      field: 'payerId',
      message: PERSON_NOT_ON_TRIP_MESSAGE,
    });
    const res = fakeResponse();

    addExpenseHandler(depsWith(service, sessions))(
      request({ cookie, id: String(TRIP), body: validBody({ payerId: 999 }) }),
      res,
    );

    expect(res.statusCode).toBe(400);
    expect(res.body).toEqual({ field: 'payerId', message: PERSON_NOT_ON_TRIP_MESSAGE });
    expect(service.rows).toHaveLength(0);
  });

  it('F4.AC13 adding to another user\'s trip returns 404 with the same body as a missing trip and adds nothing', () => {
    const sessions = memorySessionStore();
    const cookie = cookieFor(sessions, OTHER_USER);
    const service = fakeExpenseService(new Map([[TRIP, OWNER]]));
    const ownersTrip = fakeResponse();
    const missing = fakeResponse();

    addExpenseHandler(depsWith(service, sessions))(
      request({ cookie, id: String(TRIP), body: validBody() }),
      ownersTrip,
    );
    addExpenseHandler(depsWith(service, sessions))(
      request({ cookie, id: UNKNOWN_ID, body: validBody() }),
      missing,
    );

    expect(ownersTrip.statusCode).toBe(404);
    expect(missing.statusCode).toBe(404);
    expect(ownersTrip.body).toEqual(NOT_FOUND_BODY);
    expect(ownersTrip.body).toEqual(missing.body);
    expect(service.rows).toHaveLength(0);
  });

  it('F4.AC17 add response contains no owner_id', () => {
    const sessions = memorySessionStore();
    const cookie = cookieFor(sessions, OWNER);
    const service = fakeExpenseService(new Map([[TRIP, OWNER]]));
    const res = fakeResponse();

    addExpenseHandler(depsWith(service, sessions))(
      request({ cookie, id: String(TRIP), body: validBody() }),
      res,
    );

    expect(JSON.stringify(res.body)).not.toContain('owner_id');
  });

  it('F4.AC17 a 400 or 404 body contains no owner_id', () => {
    const sessions = memorySessionStore();
    const cookie = cookieFor(sessions, OTHER_USER);
    const service = fakeExpenseService(new Map([[TRIP, OWNER]]));
    const res = fakeResponse();

    addExpenseHandler(depsWith(service, sessions))(
      request({ cookie, id: String(TRIP), body: validBody() }),
      res,
    );

    expect(res.statusCode).toBe(404);
    expect(JSON.stringify(res.body)).not.toContain('owner_id');
  });
});

describe('DELETE /api/trips/:id/expenses/:expenseId (delete)', () => {
  it('F4.AC15 with no cookie returns 401 with no expense data and deletes nothing', () => {
    const service = fakeExpenseService(new Map([[TRIP, OWNER]]));
    service.rows.push({ tripId: TRIP, expense: sampleExpense(1) });
    const res = fakeResponse();

    deleteExpenseHandler({ sessions: memorySessionStore(), clock, service })(
      request({ id: String(TRIP), expenseId: '1' }),
      res,
    );

    expect(res.statusCode).toBe(401);
    expect(res.body).toEqual({ error: 'Unauthorized' });
    expect(res.body).not.toHaveProperty('expense');
    expect(service.deleteExpense).not.toHaveBeenCalled();
    expect(service.rows).toHaveLength(1);
  });

  it('F4.AC11 returns 204 with no body and removes the expense', () => {
    const sessions = memorySessionStore();
    const cookie = cookieFor(sessions, OWNER);
    const service = fakeExpenseService(new Map([[TRIP, OWNER]]));
    service.rows.push({ tripId: TRIP, expense: sampleExpense(1) });
    const res = fakeResponse();

    deleteExpenseHandler(depsWith(service, sessions))(
      request({ cookie, id: String(TRIP), expenseId: '1' }),
      res,
    );

    expect(res.statusCode).toBe(204);
    expect(res.body).toBeUndefined();
    expect(res.ended).toBe(true);
    expect(service.rows).toHaveLength(0);
  });

  it('F4.AC13 deleting an expense on another user\'s trip returns 404 with the same body as a missing expense, and the expense stays', () => {
    const sessions = memorySessionStore();
    const cookie = cookieFor(sessions, OTHER_USER);
    const service = fakeExpenseService(new Map([[TRIP, OWNER]]));
    service.rows.push({ tripId: TRIP, expense: sampleExpense(1) });
    const ownersTrip = fakeResponse();
    const missing = fakeResponse();

    deleteExpenseHandler(depsWith(service, sessions))(
      request({ cookie, id: String(TRIP), expenseId: '1' }),
      ownersTrip,
    );
    deleteExpenseHandler(depsWith(service, sessions))(
      request({ cookie, id: String(TRIP), expenseId: UNKNOWN_ID }),
      missing,
    );

    expect(ownersTrip.statusCode).toBe(404);
    expect(missing.statusCode).toBe(404);
    expect(ownersTrip.body).toEqual(NOT_FOUND_BODY);
    expect(ownersTrip.body).toEqual(missing.body);
    expect(service.rows).toHaveLength(1);
  });

  it('F4.AC13 an expense ID that is not a positive whole number returns 404 without calling the service', () => {
    const sessions = memorySessionStore();
    const cookie = cookieFor(sessions, OWNER);
    const service = fakeExpenseService(new Map([[TRIP, OWNER]]));
    const res = fakeResponse();

    deleteExpenseHandler(depsWith(service, sessions))(
      request({ cookie, id: String(TRIP), expenseId: 'abc' }),
      res,
    );

    expect(res.statusCode).toBe(404);
    expect(res.body).toEqual(NOT_FOUND_BODY);
    expect(service.deleteExpense).not.toHaveBeenCalled();
  });

  it('F4.AC17 a 404 body contains no owner_id', () => {
    const sessions = memorySessionStore();
    const cookie = cookieFor(sessions, OTHER_USER);
    const service = fakeExpenseService(new Map([[TRIP, OWNER]]));
    const res = fakeResponse();

    deleteExpenseHandler(depsWith(service, sessions))(
      request({ cookie, id: String(TRIP), expenseId: '1' }),
      res,
    );

    expect(JSON.stringify(res.body)).not.toContain('owner_id');
  });
});
