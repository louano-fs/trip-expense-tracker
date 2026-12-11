import { describe, expect, it, vi } from 'vitest';
import type { NewSession, SessionRecord } from '../../db/repositories/sessions.ts';
import { createSession, type Clock, type SessionStore } from '../../auth/sessions.ts';
import type { DeletePaymentResult, GetSettleUpResult, MarkPaidResult } from '../../settle-up/service.ts';
import type { PaymentView, SuggestionView } from '../../settle-up/views.ts';
import type { RouteResponse } from './auth.ts';
import {
  deletePaymentHandler,
  getSettleUpHandler,
  markPaidHandler,
  settleUpRouter,
  type SettleUpRequest,
  type SettleUpRouteDeps,
  type SettleUpRouteService,
} from './settle-up.ts';

// Fixed clock: no test reads the real time (project rules).
const NOW = new Date('2026-12-03T10:00:00.000Z');
const clock: Clock = { now: () => NOW };
const random = (size: number): Uint8Array => new Uint8Array(size).fill(7);

const OWNER = 1;
const OTHER_USER = 2;
const TRIP = 5;
const PAYMENT = 9;
const MISSING_TRIP = '999';
const MISSING_PAYMENT = '888';
const NOT_FOUND_BODY = { error: 'Not found' };
const SUGGESTION_CHANGED_BODY = { error: 'The suggestions changed. Check the list and try again.' };

const suggestion: SuggestionView = {
  payer: { id: 1, name: 'Sam' },
  receiver: { id: 2, name: 'Alex' },
  amountCents: 1500,
};

const payment: PaymentView = {
  id: PAYMENT,
  payer: { id: 1, name: 'Sam' },
  receiver: { id: 2, name: 'Alex' },
  amountCents: 1500,
  createdAt: NOW.toISOString(),
};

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

/**
 * A fake settle-up service. Trips map to their owner, so another user's trip and a missing trip both give
 * not-found, as the real rules do. The results for an owned trip can be set per test.
 */
interface FakeSettleUpService extends SettleUpRouteService {
  getResult: GetSettleUpResult;
  markResult: MarkPaidResult;
  deleteResult: DeletePaymentResult;
  /** When set, the next call throws this error instead of returning. */
  throwNext?: Error;
}

function takeThrow(service: FakeSettleUpService): void {
  if (service.throwNext !== undefined) {
    const err = service.throwNext;
    service.throwNext = undefined;
    throw err;
  }
}

function fakeSettleUpService(owners: Map<number, number>): FakeSettleUpService {
  const service: FakeSettleUpService = {
    getResult: { ok: true, suggestions: [suggestion], payments: [payment] },
    markResult: { ok: true, payment },
    deleteResult: { ok: true },
    getSettleUp: vi.fn((input: { ownerId: number; tripId: number }): GetSettleUpResult => {
      takeThrow(service);
      if (owners.get(input.tripId) !== input.ownerId) {
        return { ok: false, reason: 'not-found' };
      }
      return service.getResult;
    }),
    markPaid: vi.fn((input: { ownerId: number; tripId: number; body: unknown }): MarkPaidResult => {
      takeThrow(service);
      if (owners.get(input.tripId) !== input.ownerId) {
        return { ok: false, reason: 'not-found' };
      }
      return service.markResult;
    }),
    deletePayment: vi.fn((input: { ownerId: number; tripId: number; paymentId: number }): DeletePaymentResult => {
      takeThrow(service);
      if (owners.get(input.tripId) !== input.ownerId) {
        return { ok: false, reason: 'not-found' };
      }
      return service.deleteResult;
    }),
  };
  return service;
}

function request(
  options: { cookie?: string; id?: string; paymentId?: string; body?: unknown } = {},
): SettleUpRequest {
  return {
    headers: { cookie: options.cookie },
    params: { id: options.id, paymentId: options.paymentId },
    body: options.body,
  };
}

function depsWith(service: SettleUpRouteService, sessions: SessionStore): SettleUpRouteDeps {
  return { sessions, clock, service };
}

const VALID_BODY = { payerId: 1, receiverId: 2, amountCents: 1500 };

describe('GET /api/trips/:id/settle-up (F6.R1, F6.R8)', () => {
  it('F6.AC11 with no cookie returns 401 with no settle-up data and does not call the service', () => {
    const service = fakeSettleUpService(new Map([[TRIP, OWNER]]));
    const res = fakeResponse();
    const next = vi.fn();

    getSettleUpHandler(depsWith(service, memorySessionStore()))(
      request({ id: String(TRIP) }),
      res,
      next,
    );

    expect(res.statusCode).toBe(401);
    expect(res.body).toEqual({ error: 'Unauthorized' });
    expect(res.body).not.toHaveProperty('suggested');
    expect(res.body).not.toHaveProperty('payments');
    expect(service.getSettleUp).not.toHaveBeenCalled();
    expect(next).not.toHaveBeenCalled();
  });

  it('F6.AC11 with an unknown session cookie returns 401 with reason expired and no settle-up data', () => {
    const service = fakeSettleUpService(new Map([[TRIP, OWNER]]));
    const res = fakeResponse();

    getSettleUpHandler(depsWith(service, memorySessionStore()))(
      request({ cookie: '__Host-sid=not-a-real-token', id: String(TRIP) }),
      res,
      vi.fn(),
    );

    expect(res.statusCode).toBe(401);
    expect(res.body).toEqual({ error: 'Unauthorized', reason: 'expired' });
    expect(service.getSettleUp).not.toHaveBeenCalled();
  });

  it("F6.AC10 gives another user's trip a 404 with the same body as a missing trip", () => {
    const sessions = memorySessionStore();
    const service = fakeSettleUpService(new Map([[TRIP, OWNER]]));
    const handler = getSettleUpHandler(depsWith(service, sessions));

    const otherUserRes = fakeResponse();
    handler(request({ cookie: cookieFor(sessions, OTHER_USER), id: String(TRIP) }), otherUserRes, vi.fn());

    const missingRes = fakeResponse();
    handler(request({ cookie: cookieFor(sessions, OTHER_USER), id: MISSING_TRIP }), missingRes, vi.fn());

    expect(otherUserRes.statusCode).toBe(404);
    expect(missingRes.statusCode).toBe(404);
    expect(otherUserRes.body).toEqual(NOT_FOUND_BODY);
    expect(missingRes.body).toEqual(otherUserRes.body);
    expect(otherUserRes.body).not.toHaveProperty('suggested');
  });

  it('F6.AC13 success body has only suggested and payments, with no owner_id and whole-cent amounts', () => {
    const sessions = memorySessionStore();
    const service = fakeSettleUpService(new Map([[TRIP, OWNER]]));
    const res = fakeResponse();

    getSettleUpHandler(depsWith(service, sessions))(
      request({ cookie: cookieFor(sessions, OWNER), id: String(TRIP) }),
      res,
      vi.fn(),
    );

    expect(res.statusCode).toBe(200);
    expect(JSON.stringify(res.body)).not.toContain('owner_id');
    expect(res.body).toEqual({ suggested: [suggestion], payments: [payment] });
    const body = res.body as { suggested: SuggestionView[]; payments: PaymentView[] };
    expect(Number.isInteger(body.suggested[0]?.amountCents)).toBe(true);
    expect(Number.isInteger(body.payments[0]?.amountCents)).toBe(true);
  });
});

describe('POST /api/trips/:id/payments (F6.R4, F6.R5, F6.R6)', () => {
  it('F6.AC11 with no cookie returns 401 with no payment data and does not call the service', () => {
    const service = fakeSettleUpService(new Map([[TRIP, OWNER]]));
    const res = fakeResponse();
    const next = vi.fn();

    markPaidHandler(depsWith(service, memorySessionStore()))(
      request({ id: String(TRIP), body: VALID_BODY }),
      res,
      next,
    );

    expect(res.statusCode).toBe(401);
    expect(res.body).toEqual({ error: 'Unauthorized' });
    expect(res.body).not.toHaveProperty('payment');
    expect(service.markPaid).not.toHaveBeenCalled();
    expect(next).not.toHaveBeenCalled();
  });

  it("F6.AC10 gives another user's trip a 404 with the same body as a missing trip, and records nothing", () => {
    const sessions = memorySessionStore();
    const service = fakeSettleUpService(new Map([[TRIP, OWNER]]));
    const handler = markPaidHandler(depsWith(service, sessions));

    const otherUserRes = fakeResponse();
    handler(
      request({ cookie: cookieFor(sessions, OTHER_USER), id: String(TRIP), body: VALID_BODY }),
      otherUserRes,
      vi.fn(),
    );

    const missingRes = fakeResponse();
    handler(
      request({ cookie: cookieFor(sessions, OTHER_USER), id: MISSING_TRIP, body: VALID_BODY }),
      missingRes,
      vi.fn(),
    );

    expect(otherUserRes.statusCode).toBe(404);
    expect(missingRes.statusCode).toBe(404);
    expect(otherUserRes.body).toEqual(NOT_FOUND_BODY);
    expect(missingRes.body).toEqual(otherUserRes.body);
  });

  it('F6.AC13 success gives 201 with the payment and no owner_id', () => {
    const sessions = memorySessionStore();
    const service = fakeSettleUpService(new Map([[TRIP, OWNER]]));
    const res = fakeResponse();

    markPaidHandler(depsWith(service, sessions))(
      request({ cookie: cookieFor(sessions, OWNER), id: String(TRIP), body: VALID_BODY }),
      res,
      vi.fn(),
    );

    expect(res.statusCode).toBe(201);
    expect(res.body).toEqual({ payment });
    expect(JSON.stringify(res.body)).not.toContain('owner_id');
  });

  it('F6.AC5 a suggestion-changed result gives 409 with the spec message', () => {
    const sessions = memorySessionStore();
    const service = fakeSettleUpService(new Map([[TRIP, OWNER]]));
    service.markResult = { ok: false, reason: 'suggestion-changed' };
    const res = fakeResponse();

    markPaidHandler(depsWith(service, sessions))(
      request({ cookie: cookieFor(sessions, OWNER), id: String(TRIP), body: VALID_BODY }),
      res,
      vi.fn(),
    );

    expect(res.statusCode).toBe(409);
    expect(res.body).toEqual(SUGGESTION_CHANGED_BODY);
    expect(res.body).not.toHaveProperty('payment');
  });

  it('F6.AC9 a person-not-on-trip result gives 400 and no payment data', () => {
    const sessions = memorySessionStore();
    const service = fakeSettleUpService(new Map([[TRIP, OWNER]]));
    service.markResult = { ok: false, reason: 'person-not-on-trip' };
    const res = fakeResponse();

    markPaidHandler(depsWith(service, sessions))(
      request({ cookie: cookieFor(sessions, OWNER), id: String(TRIP), body: VALID_BODY }),
      res,
      vi.fn(),
    );

    expect(res.statusCode).toBe(400);
    expect(res.body).toEqual({
      error: 'One of these people is no longer on this trip. Check the list and try again.',
    });
    expect(res.body).not.toHaveProperty('payment');
  });

  it('F6.AC6 an invalid result gives 400 with the field and message, and the body is passed on unchanged', () => {
    const sessions = memorySessionStore();
    const service = fakeSettleUpService(new Map([[TRIP, OWNER]]));
    service.markResult = {
      ok: false,
      reason: 'invalid',
      field: 'amountCents',
      message: 'Amount must be more than zero.',
    };
    const res = fakeResponse();
    const body = { payerId: 1, receiverId: 2, amountCents: 0 };

    markPaidHandler(depsWith(service, sessions))(
      request({ cookie: cookieFor(sessions, OWNER), id: String(TRIP), body }),
      res,
      vi.fn(),
    );

    expect(res.statusCode).toBe(400);
    expect(res.body).toEqual({ field: 'amountCents', message: 'Amount must be more than zero.' });
    expect(service.markPaid).toHaveBeenCalledWith({ ownerId: OWNER, tripId: TRIP, body });
  });

  it('F6.AC10 passes a thrown error to next and sends no payment data', () => {
    const sessions = memorySessionStore();
    const service = fakeSettleUpService(new Map([[TRIP, OWNER]]));
    const thrown = new Error('database is down');
    service.throwNext = thrown;
    const res = fakeResponse();
    const next = vi.fn();

    markPaidHandler(depsWith(service, sessions))(
      request({ cookie: cookieFor(sessions, OWNER), id: String(TRIP), body: VALID_BODY }),
      res,
      next,
    );

    expect(next).toHaveBeenCalledWith(thrown);
    expect(res.body).toBeUndefined();
  });
});

describe('DELETE /api/trips/:id/payments/:paymentId (F6.R9)', () => {
  it('F6.AC11 with no cookie returns 401 with no data and does not call the service', () => {
    const service = fakeSettleUpService(new Map([[TRIP, OWNER]]));
    const res = fakeResponse();

    deletePaymentHandler(depsWith(service, memorySessionStore()))(
      request({ id: String(TRIP), paymentId: String(PAYMENT) }),
      res,
      vi.fn(),
    );

    expect(res.statusCode).toBe(401);
    expect(res.body).toEqual({ error: 'Unauthorized' });
    expect(service.deletePayment).not.toHaveBeenCalled();
  });

  it("F6.AC10 gives another user's trip a 404 with the same body as a missing payment", () => {
    const sessions = memorySessionStore();
    const service = fakeSettleUpService(new Map([[TRIP, OWNER]]));
    const handler = deletePaymentHandler(depsWith(service, sessions));

    const otherUserRes = fakeResponse();
    handler(
      request({ cookie: cookieFor(sessions, OTHER_USER), id: String(TRIP), paymentId: String(PAYMENT) }),
      otherUserRes,
      vi.fn(),
    );

    const missingPaymentRes = fakeResponse();
    service.deleteResult = { ok: false, reason: 'not-found' };
    handler(
      request({ cookie: cookieFor(sessions, OWNER), id: String(TRIP), paymentId: MISSING_PAYMENT }),
      missingPaymentRes,
      vi.fn(),
    );

    expect(otherUserRes.statusCode).toBe(404);
    expect(missingPaymentRes.statusCode).toBe(404);
    expect(otherUserRes.body).toEqual(NOT_FOUND_BODY);
    expect(missingPaymentRes.body).toEqual(otherUserRes.body);
  });

  it('F6.AC13 success gives 204 with no body', () => {
    const sessions = memorySessionStore();
    const service = fakeSettleUpService(new Map([[TRIP, OWNER]]));
    const res = fakeResponse();

    deletePaymentHandler(depsWith(service, sessions))(
      request({ cookie: cookieFor(sessions, OWNER), id: String(TRIP), paymentId: String(PAYMENT) }),
      res,
      vi.fn(),
    );

    expect(res.statusCode).toBe(204);
    expect(res.ended).toBe(true);
    expect(res.body).toBeUndefined();
  });
});

describe('settle-up router (F6.R11)', () => {
  it('F6.AC11 registers only the three settle-up routes, each behind the login gate', () => {
    const sessions = memorySessionStore();
    const service = fakeSettleUpService(new Map([[TRIP, OWNER]]));
    const router = settleUpRouter(depsWith(service, sessions));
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
    expect(routes).toEqual([
      { path: '/api/trips/:id/settle-up', methods: ['get'] },
      { path: '/api/trips/:id/payments', methods: ['post'] },
      { path: '/api/trips/:id/payments/:paymentId', methods: ['delete'] },
    ]);
  });
});
