// HTTP routes for expenses (F4.R1, F4.R8, F4.R10, F4.R13, F4.R14). Handlers are plain functions over an
// injected service and session store. Each one runs the login gate first (F1.R10, F4.AC15), before any
// expense data is read. There is no edit route (F4.R16).
import { Router } from 'express';
import { apiGuard } from '../../auth/guards.ts';
import type { Clock, SessionStore } from '../../auth/sessions.ts';
import {
  addExpense,
  deleteExpense,
  listExpenses,
  type AddExpenseResult,
  type DeleteExpenseResult,
  type ExpenseDeps,
  type ListExpensesResult,
} from '../../expenses/service.ts';
import { readSessionToken } from '../cookies.ts';
import type { RouteResponse } from './auth.ts';

/** The request fields the expense routes read. Express's Request satisfies this. */
export interface ExpenseRequest {
  body: unknown;
  params: { id?: string | undefined; expenseId?: string | undefined };
  headers: { cookie?: string | undefined };
}

/** The expense rules the routes call, with the owner already known from the session. Wired in index.ts. */
export interface ExpenseRouteService {
  listExpenses(input: { ownerId: number; tripId: number }): ListExpensesResult;
  addExpense(input: {
    ownerId: number;
    tripId: number;
    description: string;
    amount: string;
    payerId: number | undefined;
    participantIds: readonly number[];
  }): AddExpenseResult;
  deleteExpense(input: { ownerId: number; tripId: number; expenseId: number }): DeleteExpenseResult;
}

export interface ExpenseRouteDeps {
  sessions: SessionStore;
  clock: Clock;
  service: ExpenseRouteService;
}

/**
 * The body for every expense 404: a missing trip, another user's trip, and a missing expense all give
 * this same body, so a response never shows which one it was (F4.R13, F4.AC13).
 */
const NOT_FOUND_MESSAGE = 'Not found';

/**
 * The login gate (F1.R10). Returns the logged-in user's ID, or sends the 401 and returns undefined.
 * The 401 has `reason: 'expired'` only when a session cookie was sent but no live session matched
 * (F1.R7, F1.AC23). With no cookie there is no reason key.
 */
function requireUser(req: ExpenseRequest, res: RouteResponse, deps: ExpenseRouteDeps): number | undefined {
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
 * expense on any trip, so the route answers not-found without a store read.
 */
function readPositiveId(raw: string | undefined): number | undefined {
  if (raw === undefined || !/^[1-9]\d*$/.test(raw)) {
    return undefined;
  }
  const id = Number(raw);
  return Number.isSafeInteger(id) ? id : undefined;
}

/** Reads the description from a JSON body. A missing or non-text value is empty, so the rules give their own message. */
function readDescription(body: Record<string, unknown>): string {
  return typeof body.description === 'string' ? body.description : '';
}

/** Reads the typed amount from a JSON body. A missing or non-text value is empty, so the rules give their own message. */
function readAmount(body: Record<string, unknown>): string {
  return typeof body.amount === 'string' ? body.amount : '';
}

/** Reads the payer ID. Anything that is not a whole number is no payer, so the rules give their own message. */
function readPayerId(body: Record<string, unknown>): number | undefined {
  const value = body.payerId;
  return typeof value === 'number' && Number.isSafeInteger(value) ? value : undefined;
}

/**
 * Reads the participant IDs. The list must be an array of whole numbers. If it is not, it is sent as
 * empty, so the rules give their own message (F4.R5).
 */
function readParticipantIds(body: Record<string, unknown>): number[] {
  const value = body.participantIds;
  if (!Array.isArray(value)) {
    return [];
  }
  const ids: unknown[] = value;
  if (!ids.every((id) => typeof id === 'number' && Number.isSafeInteger(id))) {
    return [];
  }
  return ids as number[];
}

/** Reads the four expense fields from a JSON body. A body that is not an object reads as all empty. */
function readExpenseBody(body: unknown): {
  description: string;
  amount: string;
  payerId: number | undefined;
  participantIds: number[];
} {
  if (typeof body !== 'object' || body === null) {
    return { description: '', amount: '', payerId: undefined, participantIds: [] };
  }
  const fields = body as Record<string, unknown>;
  return {
    description: readDescription(fields),
    amount: readAmount(fields),
    payerId: readPayerId(fields),
    participantIds: readParticipantIds(fields),
  };
}

/** GET /api/trips/:id/expenses: 200 with the trip's expenses, newest first; 404 for a trip the user does not own (F4.R9, F4.R13). */
export function listExpensesHandler(deps: ExpenseRouteDeps): (req: ExpenseRequest, res: RouteResponse) => void {
  return (req, res) => {
    const userId = requireUser(req, res, deps);
    if (userId === undefined) {
      return;
    }
    const tripId = readPositiveId(req.params.id);
    if (tripId === undefined) {
      sendNotFound(res);
      return;
    }
    const result = deps.service.listExpenses({ ownerId: userId, tripId });
    if (!result.ok) {
      sendNotFound(res);
      return;
    }
    res.status(200);
    res.json({ expenses: result.expenses });
  };
}

/** POST /api/trips/:id/expenses: 201 with the saved expense; 400 with the field and message; 404 for a trip the user does not own (F4.R1, F4.R8, F4.R13, F4.R14). */
export function addExpenseHandler(deps: ExpenseRouteDeps): (req: ExpenseRequest, res: RouteResponse) => void {
  return (req, res) => {
    const userId = requireUser(req, res, deps);
    if (userId === undefined) {
      return;
    }
    const tripId = readPositiveId(req.params.id);
    if (tripId === undefined) {
      sendNotFound(res);
      return;
    }
    const fields = readExpenseBody(req.body);
    const result = deps.service.addExpense({
      ownerId: userId,
      tripId,
      description: fields.description,
      amount: fields.amount,
      payerId: fields.payerId,
      participantIds: fields.participantIds,
    });
    if (!result.ok) {
      if ('field' in result) {
        res.status(result.status);
        res.json({ field: result.field, message: result.message });
        return;
      }
      sendNotFound(res);
      return;
    }
    res.status(201);
    res.json({ expense: result.expense });
  };
}

/** DELETE /api/trips/:id/expenses/:expenseId: 204 when deleted; 404 otherwise (F4.R10, F4.R13). */
export function deleteExpenseHandler(deps: ExpenseRouteDeps): (req: ExpenseRequest, res: RouteResponse) => void {
  return (req, res) => {
    const userId = requireUser(req, res, deps);
    if (userId === undefined) {
      return;
    }
    const tripId = readPositiveId(req.params.id);
    const expenseId = readPositiveId(req.params.expenseId);
    if (tripId === undefined || expenseId === undefined) {
      sendNotFound(res);
      return;
    }
    const result = deps.service.deleteExpense({ ownerId: userId, tripId, expenseId });
    if (!result.ok) {
      sendNotFound(res);
      return;
    }
    res.status(204);
    res.end();
  };
}

/**
 * Builds the expense service the routes call, from the expense rules' deps: the expense store, the people
 * store and the trip store, plus the injected clock. index.ts uses this with the real stores.
 */
export function expenseRouteService(deps: ExpenseDeps): ExpenseRouteService {
  return {
    listExpenses: (input) => listExpenses(input, deps),
    addExpense: (input) => addExpense(input, deps),
    deleteExpense: (input) => deleteExpense(input, deps),
  };
}

/**
 * The expense router (F4.R13). Each route runs the login gate before any expense data is read.
 * Mounted in app.ts next to the people router. No PUT or PATCH route exists (F4.R16).
 */
export function expensesRouter(deps: ExpenseRouteDeps): Router {
  const router = Router();
  router.get('/api/trips/:id/expenses', listExpensesHandler(deps));
  router.post('/api/trips/:id/expenses', addExpenseHandler(deps));
  router.delete('/api/trips/:id/expenses/:expenseId', deleteExpenseHandler(deps));
  return router;
}
