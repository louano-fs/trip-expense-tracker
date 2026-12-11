// HTTP routes for settle-up (F6.R5, F6.R6, F6.R9, F6.R10, F6.R11). Handlers are plain functions over an injected
// service and session store. Each one runs the login gate first (F1.R10, F6.AC11), before any settle-up data is read.
// Only three routes exist: the suggestions and payments list, mark as paid, and delete a payment (F6.R3, F6.R9).
import { Router } from 'express';
import { apiGuard } from '../../auth/guards.ts';
import type { Clock, SessionStore } from '../../auth/sessions.ts';
import {
  deletePayment,
  getSettleUp,
  markPaid,
  type DeletePaymentResult,
  type GetSettleUpResult,
  type MarkPaidResult,
  type SettleUpDeps,
} from '../../settle-up/service.ts';
import { readSessionToken } from '../cookies.ts';
import type { RouteResponse } from './auth.ts';

/** The request fields the settle-up routes read. Express's Request satisfies this. */
export interface SettleUpRequest {
  body: unknown;
  params: { id?: string | undefined; paymentId?: string | undefined };
  headers: { cookie?: string | undefined };
}

/** The settle-up rules the routes call, with the owner already known from the session. Wired in index.ts. */
export interface SettleUpRouteService {
  getSettleUp(input: { ownerId: number; tripId: number }): GetSettleUpResult;
  markPaid(input: { ownerId: number; tripId: number; body: unknown }): MarkPaidResult;
  deletePayment(input: { ownerId: number; tripId: number; paymentId: number }): DeletePaymentResult;
}

export interface SettleUpRouteDeps {
  sessions: SessionStore;
  clock: Clock;
  service: SettleUpRouteService;
}

/** Passes an error to the Express error handler (project rules: errors are never swallowed). */
type NextFunction = (err?: unknown) => void;

/**
 * The body for a missing trip, another user's trip, a missing payment, and an ID that is not a positive whole
 * number. All give this same body, so a response never shows which one it was (F6.R11, F6.AC10).
 */
const NOT_FOUND_MESSAGE = 'Not found';

/** The 409 copy from the feature spec (F6.R6). */
const SUGGESTION_CHANGED_MESSAGE = 'The suggestions changed. Check the list and try again.';

/** The 400 copy from the feature spec when a payer or receiver is not on the trip (F6.R11). */
const PERSON_NOT_ON_TRIP_MESSAGE = 'One of these people is no longer on this trip. Check the list and try again.';

/**
 * The login gate (F1.R10). Returns the logged-in user's ID, or sends the 401 and returns undefined.
 * The 401 has `reason: 'expired'` only when a session cookie was sent but no live session matched
 * (F1.R7, F1.AC23). With no cookie there is no reason key.
 */
function requireUser(req: SettleUpRequest, res: RouteResponse, deps: SettleUpRouteDeps): number | undefined {
  const token = readSessionToken(req.headers.cookie);
  const guard = apiGuard({ token, sessions: deps.sessions, clock: deps.clock });
  if (guard.ok) {
    return guard.user.id;
  }
  res.status(guard.status);
  res.json(token === undefined ? { error: 'Unauthorized' } : { error: 'Unauthorized', reason: 'expired' });
  return undefined;
}

function sendNotFound(res: RouteResponse): void {
  res.status(404);
  res.json({ error: NOT_FOUND_MESSAGE });
}

/**
 * Reads an ID from the path. Only a positive whole number is an ID; anything else cannot be a trip or
 * payment on any account, so the route answers not-found without a store read.
 */
function readPositiveId(raw: string | undefined): number | undefined {
  if (raw === undefined || !/^[1-9]\d*$/.test(raw)) {
    return undefined;
  }
  const id = Number(raw);
  return Number.isSafeInteger(id) ? id : undefined;
}

/** Sends the answer for a refused mark-as-paid: 400 for input or people, 404 for a trip the user does not own, 409 for a changed suggestion. */
function sendMarkPaidFailure(
  result: Exclude<MarkPaidResult, { ok: true }>,
  res: RouteResponse,
): void {
  switch (result.reason) {
    case 'invalid':
      res.status(400);
      res.json({ field: result.field, message: result.message });
      return;
    case 'person-not-on-trip':
      res.status(400);
      res.json({ error: PERSON_NOT_ON_TRIP_MESSAGE });
      return;
    case 'suggestion-changed':
      res.status(409);
      res.json({ error: SUGGESTION_CHANGED_MESSAGE });
      return;
    case 'not-found':
      sendNotFound(res);
      return;
  }
}

/**
 * GET /api/trips/:id/settle-up: 200 with the suggested payments and the recorded payments; 401 when logged out;
 * 404 for a trip the user does not own or that does not exist (F6.R1, F6.R8, F6.R11, F6.AC10, F6.AC11).
 */
export function getSettleUpHandler(deps: SettleUpRouteDeps): (req: SettleUpRequest, res: RouteResponse, next: NextFunction) => void {
  return (req, res, next) => {
    const userId = requireUser(req, res, deps);
    if (userId === undefined) {
      return;
    }
    const tripId = readPositiveId(req.params.id);
    if (tripId === undefined) {
      sendNotFound(res);
      return;
    }
    try {
      const result = deps.service.getSettleUp({ ownerId: userId, tripId });
      if (!result.ok) {
        sendNotFound(res);
        return;
      }
      res.status(200);
      res.json({ suggested: result.suggestions, payments: result.payments });
    } catch (err: unknown) {
      next(err);
    }
  };
}

/**
 * POST /api/trips/:id/payments: 201 with the saved payment; 400 for invalid input or a person not on the trip;
 * 401 when logged out; 404 for a trip the user does not own; 409 when the suggestion no longer matches
 * (F6.R4, F6.R5, F6.R6, F6.R11, F6.AC5, F6.AC6, F6.AC9, F6.AC10, F6.AC11).
 */
export function markPaidHandler(deps: SettleUpRouteDeps): (req: SettleUpRequest, res: RouteResponse, next: NextFunction) => void {
  return (req, res, next) => {
    const userId = requireUser(req, res, deps);
    if (userId === undefined) {
      return;
    }
    const tripId = readPositiveId(req.params.id);
    if (tripId === undefined) {
      sendNotFound(res);
      return;
    }
    try {
      const result = deps.service.markPaid({ ownerId: userId, tripId, body: req.body });
      if (!result.ok) {
        sendMarkPaidFailure(result, res);
        return;
      }
      res.status(201);
      res.json({ payment: result.payment });
    } catch (err: unknown) {
      next(err);
    }
  };
}

/**
 * DELETE /api/trips/:id/payments/:paymentId: 204 when deleted; 401 when logged out; 404 when the trip or payment
 * is missing or belongs to another user (F6.R9, F6.R11, F6.AC10, F6.AC11).
 */
export function deletePaymentHandler(deps: SettleUpRouteDeps): (req: SettleUpRequest, res: RouteResponse, next: NextFunction) => void {
  return (req, res, next) => {
    const userId = requireUser(req, res, deps);
    if (userId === undefined) {
      return;
    }
    const tripId = readPositiveId(req.params.id);
    const paymentId = readPositiveId(req.params.paymentId);
    if (tripId === undefined || paymentId === undefined) {
      sendNotFound(res);
      return;
    }
    try {
      const result = deps.service.deletePayment({ ownerId: userId, tripId, paymentId });
      if (!result.ok) {
        sendNotFound(res);
        return;
      }
      res.status(204);
      res.end();
    } catch (err: unknown) {
      next(err);
    }
  };
}

/**
 * Builds the settle-up service the routes call, from the settle-up rules' deps: the trip, people, expense and
 * payment stores, the clock and the transaction helper. index.ts uses this with the real stores.
 */
export function settleUpRouteService(deps: SettleUpDeps): SettleUpRouteService {
  return {
    getSettleUp: (input) => getSettleUp(input, deps),
    markPaid: (input) => markPaid(input, deps),
    deletePayment: (input) => deletePayment(input, deps),
  };
}

/**
 * The settle-up router (F6.R11). Exactly three routes, each behind the login gate. Mounted in app.ts next to
 * the balances router. No other settle-up route exists.
 */
export function settleUpRouter(deps: SettleUpRouteDeps): Router {
  const router = Router();
  router.get('/api/trips/:id/settle-up', getSettleUpHandler(deps));
  router.post('/api/trips/:id/payments', markPaidHandler(deps));
  router.delete('/api/trips/:id/payments/:paymentId', deletePaymentHandler(deps));
  return router;
}
