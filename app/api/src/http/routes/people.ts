// HTTP routes for people (F3.R1, F3.R2, F3.R6, F3.R8, F3.R11). Handlers are plain functions over an
// injected service and session store. Each one runs the login gate first (F1.R10, F3.AC10), before any
// people data is read.
import { Router } from 'express';
import { apiGuard } from '../../auth/guards.ts';
import type { Clock, SessionStore } from '../../auth/sessions.ts';
import {
  addPerson,
  listPeople,
  removePerson,
  type AddPersonResult,
  type ListPeopleResult,
  type RemovePersonResult,
} from '../../people/service.ts';
import type { PersonStore } from '../../people/store.ts';
import { personView } from '../../people/views.ts';
import type { TripStore } from '../../trips/store.ts';
import { readSessionToken } from '../cookies.ts';
import type { RouteResponse } from './auth.ts';

/** The request fields the people routes read. Express's Request satisfies this. */
export interface PersonRequest {
  body: unknown;
  params: { id?: string | undefined; personId?: string | undefined };
  headers: { cookie?: string | undefined };
}

/** The people rules the routes call, with the owner already known from the session. Wired in index.ts. */
export interface PeopleRouteService {
  listPeople(input: { ownerId: number; tripId: number }): ListPeopleResult;
  addPerson(input: { ownerId: number; tripId: number; rawName: string }): AddPersonResult;
  removePerson(input: { ownerId: number; tripId: number; personId: number }): RemovePersonResult;
}

export interface PeopleRouteDeps {
  sessions: SessionStore;
  clock: Clock;
  service: PeopleRouteService;
}

/**
 * The body for every people 404: a missing trip, another user's trip, and a person who is not on the
 * trip all give this same body, so a response never shows which one it was (F3.R8, F3.AC9).
 */
const NOT_FOUND_MESSAGE = 'Not found';

/** The 409 body when a person is in an expense or payment (F3.R6, F3.AC8). */
const IN_USE_MESSAGE = "This person is in an expense or payment, so they can't be removed.";

/**
 * The login gate (F1.R10). Returns the logged-in user's ID, or sends the 401 and returns undefined.
 * The 401 has `reason: 'expired'` only when a session cookie was sent but no live session matched
 * (F1.R7, F1.AC23). With no cookie there is no reason key.
 */
function requireUser(req: PersonRequest, res: RouteResponse, deps: PeopleRouteDeps): number | undefined {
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

/** Reads the person name from a JSON body. A missing or non-text name is empty, so the rules give their own message. */
function readPersonName(body: unknown): string {
  if (typeof body !== 'object' || body === null) {
    return '';
  }
  const value: unknown = (body as Record<string, unknown>).name;
  return typeof value === 'string' ? value : '';
}

/**
 * Reads an ID from the path. Only a positive whole number is an ID; anything else cannot be a trip or
 * person on any trip, so the route answers not-found without a store read.
 */
function readPositiveId(raw: string | undefined): number | undefined {
  if (raw === undefined || !/^[1-9]\d*$/.test(raw)) {
    return undefined;
  }
  const id = Number(raw);
  return Number.isSafeInteger(id) ? id : undefined;
}

/** GET /api/trips/:id/people: 200 with the trip's people in the order added; 404 for a trip the user does not own (F3.R4, F3.R8, F3.R11). */
export function listPeopleHandler(deps: PeopleRouteDeps): (req: PersonRequest, res: RouteResponse) => void {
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
    const result = deps.service.listPeople({ ownerId: userId, tripId });
    if (!result.ok) {
      sendNotFound(res);
      return;
    }
    res.status(200);
    res.json({ people: result.people.map((person) => personView(person)) });
  };
}

/** POST /api/trips/:id/people: 201 with the new person; 400 or 409 with the field and message; 404 for a trip the user does not own (F3.R1, F3.R2, F3.R3, F3.R8). */
export function addPersonHandler(deps: PeopleRouteDeps): (req: PersonRequest, res: RouteResponse) => void {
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
    const result = deps.service.addPerson({ ownerId: userId, tripId, rawName: readPersonName(req.body) });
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
    res.json({ person: personView(result.person) });
  };
}

/** DELETE /api/trips/:id/people/:personId: 204 when removed; 409 when in use; 404 otherwise (F3.R6, F3.R8, F3.AC8, F3.AC9). */
export function removePersonHandler(deps: PeopleRouteDeps): (req: PersonRequest, res: RouteResponse) => void {
  return (req, res) => {
    const userId = requireUser(req, res, deps);
    if (userId === undefined) {
      return;
    }
    const tripId = readPositiveId(req.params.id);
    const personId = readPositiveId(req.params.personId);
    if (tripId === undefined || personId === undefined) {
      sendNotFound(res);
      return;
    }
    const result = deps.service.removePerson({ ownerId: userId, tripId, personId });
    if (result.ok) {
      res.status(204);
      res.end();
      return;
    }
    if ('status' in result) {
      res.status(409);
      res.json({ error: IN_USE_MESSAGE });
      return;
    }
    sendNotFound(res);
  };
}

/**
 * Builds the people service the routes call, over a people store, the trip store and the injected clock.
 * index.ts uses this with the real stores; tests use it with in-memory stores.
 */
export function peopleRouteService(deps: { store: PersonStore; tripStore: TripStore; clock: Clock }): PeopleRouteService {
  const rules = { store: deps.store, tripStore: deps.tripStore };
  return {
    listPeople: (input) => listPeople(input, rules),
    addPerson: (input) => addPerson(input, { ...rules, clock: deps.clock }),
    removePerson: (input) => removePerson(input, rules),
  };
}

/**
 * The people router (F3.R8). Each route runs the login gate before any people data is read.
 * Mounted in app.ts next to the trips router.
 */
export function peopleRouter(deps: PeopleRouteDeps): Router {
  const router = Router();
  router.get('/api/trips/:id/people', listPeopleHandler(deps));
  router.post('/api/trips/:id/people', addPersonHandler(deps));
  router.delete('/api/trips/:id/people/:personId', removePersonHandler(deps));
  return router;
}
