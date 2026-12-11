// HTTP route for balances (F5.R6, F5.R11). Handlers are plain functions over an injected service and session
// store. The handler runs the login gate first (F1.R10, F5.AC10), before any balance data is read. There is
// no write route: balances are calculated on each read and never stored (F5.R7).
import { Router } from 'express';
import { apiGuard } from '../../auth/guards.ts';
import type { Clock, SessionStore } from '../../auth/sessions.ts';
import {
  getBalances,
  type BalanceDeps,
  type GetBalancesResult,
} from '../../balances/service.ts';
import { balanceView, type BalanceView } from '../../balances/views.ts';
import { readSessionToken } from '../cookies.ts';
import type { RouteResponse } from './auth.ts';

/** The request fields the balance route reads. Express's Request satisfies this. */
export interface BalanceRequest {
  params: { id?: string | undefined };
  headers: { cookie?: string | undefined };
}

/** The balance rules the route calls, with the owner already known from the session. Wired in index.ts. */
export interface BalanceRouteService {
  getBalances(input: { ownerId: number; tripId: number }): GetBalancesResult;
}

export interface BalanceRouteDeps {
  sessions: SessionStore;
  clock: Clock;
  service: BalanceRouteService;
}

/** Passes an error to the Express error handler (project rules: errors are never swallowed). */
type NextFunction = (err?: unknown) => void;

/**
 * The body for a missing trip and for another user's trip, and for an ID that is not a trip ID. All give
 * this same body, so a response never shows which one it was (F5.R6, F5.AC10).
 */
const NOT_FOUND_MESSAGE = 'Not found';

/**
 * The login gate (F1.R10). Returns the logged-in user's ID, or sends the 401 and returns undefined.
 * The 401 has `reason: 'expired'` only when a session cookie was sent but no live session matched
 * (F1.R7, F1.AC23). With no cookie there is no reason key.
 */
function requireUser(req: BalanceRequest, res: RouteResponse, deps: BalanceRouteDeps): number | undefined {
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
 * Reads an ID from the path. Only a positive whole number is an ID; anything else cannot be a trip on any
 * account, so the route answers not-found without a store read.
 */
function readPositiveId(raw: string | undefined): number | undefined {
  if (raw === undefined || !/^[1-9]\d*$/.test(raw)) {
    return undefined;
  }
  const id = Number(raw);
  return Number.isSafeInteger(id) ? id : undefined;
}

/**
 * GET /api/trips/:id/balances: 200 with the balances, the total and the expense count; 401 when logged out;
 * 404 for a trip the user does not own or that does not exist (F5.R6, F5.R11, F5.AC8, F5.AC10, F5.AC11).
 * A balance total that is not zero is passed to next, so the error handler answers 500 with no balances.
 */
export function getBalancesHandler(deps: BalanceRouteDeps): (req: BalanceRequest, res: RouteResponse, next: NextFunction) => void {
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
      const result = deps.service.getBalances({ ownerId: userId, tripId });
      if (!result.ok) {
        sendNotFound(res);
        return;
      }
      const balances: BalanceView[] = result.balances.map((entry) => balanceView(entry.row, entry.person));
      res.status(200);
      res.json({ balances, totalCents: result.totalCents, expenseCount: result.expenseCount });
    } catch (err: unknown) {
      next(err);
    }
  };
}

/**
 * Builds the balance service the route calls, from the balance rules' deps: the trip, people and expense
 * stores and the logger. index.ts uses this with the real stores.
 */
export function balanceRouteService(deps: BalanceDeps): BalanceRouteService {
  return {
    getBalances: (input) => getBalances(input, deps),
  };
}

/**
 * The balance router (F5.R6). Its one route runs the login gate before any balance data is read.
 * Mounted in app.ts next to the expenses router. No write route exists (F5.R7).
 */
export function balancesRouter(deps: BalanceRouteDeps): Router {
  const router = Router();
  router.get('/api/trips/:id/balances', getBalancesHandler(deps));
  return router;
}
