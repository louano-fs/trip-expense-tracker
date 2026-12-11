// Builds the Express app. No port is opened here; index.ts calls listen.
import express, { type Express } from 'express';
import { createErrorHandler, type ErrorLogger } from './errors.ts';
import { loginRoute, logoutRoute, registerRoute, type AuthRouteDeps } from './routes/auth.ts';
import {
  createTripHandler,
  deleteTripHandler,
  getTripHandler,
  listTripsHandler,
  type TripRouteDeps,
} from './routes/trips.ts';
import { peopleRouter, type PeopleRouteDeps } from './routes/people.ts';
import { expensesRouter, type ExpenseRouteDeps } from './routes/expenses.ts';
import { balancesRouter, type BalanceRouteDeps } from './routes/balances.ts';
import { settleUpRouter, type SettleUpRouteDeps } from './routes/settle-up.ts';

export interface AppDeps {
  auth: AuthRouteDeps;
  /** The session store, clock and trip service for the trip routes. Each route runs the login gate (F1.R10). */
  trips: TripRouteDeps;
  /** The session store, clock and people service for the people routes (F3.R8). */
  people: PeopleRouteDeps;
  /** The session store, clock and expense service for the expense routes (F4.R13). */
  expenses: ExpenseRouteDeps;
  /** The session store, clock and balance service for the balance route (F5.R6). */
  balances: BalanceRouteDeps;
  /** The session store, clock and settle-up service for the settle-up routes (F6.R11). */
  settleUp: SettleUpRouteDeps;
  logger: ErrorLogger;
}

export function createApp(deps: AppDeps): Express {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json());

  app.post('/api/register', registerRoute(deps.auth));
  app.post('/api/login', loginRoute(deps.auth));
  app.post('/api/logout', logoutRoute(deps.auth));
  // Trip routes: each runs the login gate before any trip data is read (F1.R10, F2.AC9).
  app.get('/api/trips', listTripsHandler(deps.trips));
  app.post('/api/trips', createTripHandler(deps.trips));
  app.get('/api/trips/:id', getTripHandler(deps.trips));
  app.delete('/api/trips/:id', deleteTripHandler(deps.trips));
  // People routes: each runs the login gate before any people data is read (F3.AC10).
  app.use(peopleRouter(deps.people));
  // Expense routes: each runs the login gate before any expense data is read (F4.AC15).
  app.use(expensesRouter(deps.expenses));
  // Balance route: runs the login gate before any balance data is read (F5.AC10).
  app.use(balancesRouter(deps.balances));
  // Settle-up routes: each runs the login gate before any settle-up data is read (F6.AC11).
  app.use(settleUpRouter(deps.settleUp));

  // Must come last so it catches errors from every route above (project rules: no swallowed errors).
  app.use(createErrorHandler(deps.logger));
  return app;
}
