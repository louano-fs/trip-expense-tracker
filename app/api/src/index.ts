import { randomBytes } from 'node:crypto';
import { loadConfig } from './config.ts';
import { createLogger } from './logger.ts';
import { openDatabase } from './db/open.ts';
import { applyMigrations, loadMigrations, MIGRATIONS_DIR } from './db/migrate.ts';
import { findUserByEmail, insertUser, type NewUser } from './db/repositories/users.ts';
import { deleteSession, findSessionByHash, insertSession } from './db/repositories/sessions.ts';
import { getThrottle, saveThrottle } from './db/repositories/throttle.ts';
import {
  deleteTripById,
  findTripForOwner,
  insertTrip,
  listTripsByOwner,
} from './db/repositories/trips.ts';
import {
  deletePersonById,
  findPersonOnTrip,
  insertPerson,
  isPersonInUse,
  listPeopleByTrip,
} from './db/repositories/people.ts';
import {
  deleteExpenseById,
  findExpenseOnTrip,
  insertExpense,
  insertShare,
  listExpensesByTrip,
} from './db/repositories/expenses.ts';
import type { TripStore } from './trips/store.ts';
import type { PersonStore } from './people/store.ts';
import type { ExpenseStore } from './expenses/store.ts';
import {
  deletePaymentById,
  findPaymentOnTrip,
  insertPayment,
  listPaymentsByTrip,
} from './db/repositories/payments.ts';
import type { PaymentStore } from './settle-up/store.ts';
import { buildBlocklist, STARTER_BLOCKLIST } from './auth/blocklist.ts';
import { hashPassword, verifyPassword } from './auth/password.ts';
import { register } from './auth/register.ts';
import { login } from './auth/login.ts';
import { createLoginThrottle } from './auth/throttle.ts';
import { endSession, type Clock, type RandomSource, type SessionStore } from './auth/sessions.ts';
import { createApp } from './http/app.ts';
import { tripRouteService } from './http/routes/trips.ts';
import { peopleRouteService } from './http/routes/people.ts';
import { expenseRouteService } from './http/routes/expenses.ts';
import { balanceRouteService } from './http/routes/balances.ts';
import { settleUpRouteService } from './http/routes/settle-up.ts';

const logger = createLogger();

try {
  const config = loadConfig(process.env);

  // Open and migrate the database before the server accepts any request.
  const db = openDatabase(config.databasePath);
  applyMigrations(db, loadMigrations(MIGRATIONS_DIR), () => new Date());

  const clock: Clock = { now: () => new Date() };
  const random: RandomSource = (size) => randomBytes(size);
  // The starter list lives in code (see auth/blocklist.README.md), so there is no blocklist file to read.
  const blocklist = buildBlocklist(STARTER_BLOCKLIST);

  // Runs the work in one transaction. The work is synchronous, so no await runs inside it.
  const transaction = <T>(work: () => T): T => {
    db.exec('BEGIN');
    try {
      const result = work();
      db.exec('COMMIT');
      return result;
    } catch (err: unknown) {
      db.exec('ROLLBACK');
      throw err;
    }
  };

  // Store adapters: each maps the repository functions onto a service store interface.
  const sessions: SessionStore = {
    insert: (session) => insertSession(db, session),
    findByHash: (idHash) => findSessionByHash(db, idHash),
    delete: (idHash) => deleteSession(db, idHash),
  };
  const throttle = createLoginThrottle({
    store: {
      get: (email) => getThrottle(db, email),
      save: (state) => saveThrottle(db, state),
    },
    clock,
  });
  const registerDeps = {
    users: { insert: (user: NewUser) => insertUser(db, user) },
    sessions,
    hashPassword,
    blocklist,
    clock,
    random,
    transaction,
  };
  const loginDeps = {
    users: { findByEmail: (email: string) => findUserByEmail(db, email) },
    sessions,
    throttle,
    verifyPassword,
    clock,
    random,
    transaction,
  };

  // Trip store adapter: maps the trip repository onto the service store. Lookups filter by owner in the
  // query (F1.R11, F2.R11), and the service checks the owner again. The delete runs in one transaction (F2.R9).
  const tripStore: TripStore = {
    insertTrip: (trip) => insertTrip(db, trip),
    listTripsByOwner: (ownerId) =>
      listTripsByOwner(db, ownerId).map((trip) => ({
        id: trip.id,
        owner_id: ownerId,
        name: trip.name,
        createdAt: trip.createdAt,
      })),
    findTrip: (id, ownerId) => {
      const trip = findTripForOwner(db, id, ownerId);
      if (trip === undefined) {
        return undefined;
      }
      return { id: trip.id, owner_id: ownerId, name: trip.name, createdAt: trip.createdAt };
    },
    deleteTrip: (id, ownerId) => deleteTripById(db, id, ownerId),
    transaction,
  };

  // People store adapter: maps the people repository onto the service store (F3.R1, F3.R6, F3.R8).
  // The trip is checked by the service through the trip store above, so every people query goes through
  // an owned trip. The remove check and delete run in one transaction (F3.R6).
  const personStore: PersonStore = {
    insertPerson: (person) => insertPerson(db, person),
    listPeopleByTrip: (tripId, ownerId) =>
      listPeopleByTrip(db, tripId, ownerId).map((person) => ({ ...person })),
    findPersonOnTrip: (personId, tripId, ownerId) => {
      const person = findPersonOnTrip(db, personId, tripId, ownerId);
      return person === undefined ? undefined : { ...person };
    },
    deletePerson: (personId, tripId, ownerId) => deletePersonById(db, personId, tripId, ownerId),
    isPersonInUse: (personId, ownerId) => isPersonInUse(db, personId, ownerId),
    transaction,
  };

  // Expense store adapter: maps the expense repository onto the expense store (F4.R1, F4.R10, F4.R13).
  // Every query joins to trips and filters by owner, and the add and delete writes run in one transaction
  // (F4.R10). The service checks the trip and the people on it before it calls these.
  const expenseStore: ExpenseStore = {
    insertExpense: (expense) => insertExpense(db, expense),
    insertShare: (share) => insertShare(db, share),
    listExpensesByTrip: (tripId, ownerId) =>
      listExpensesByTrip(db, tripId, ownerId).map((expense) => ({
        ...expense,
        shares: expense.shares.map((share) => ({ ...share })),
      })),
    findExpenseOnTrip: (expenseId, tripId, ownerId) => {
      const expense = findExpenseOnTrip(db, expenseId, tripId, ownerId);
      return expense === undefined ? undefined : { ...expense };
    },
    deleteExpenseById: (expenseId, tripId, ownerId) => deleteExpenseById(db, expenseId, tripId, ownerId),
    transaction,
  };

  // Payment store adapter: maps the payment repository onto the settle-up store (F6.R5, F6.R8, F6.R9, F6.R11).
  // Every query joins to trips and filters by owner. The mark check and insert run in one transaction in the
  // settle-up service (F6.R6).
  const paymentStore: PaymentStore = {
    insertPayment: (payment) => insertPayment(db, payment),
    listPaymentsByTrip: (tripId, ownerId) =>
      listPaymentsByTrip(db, tripId, ownerId).map((payment) => ({ ...payment })),
    findPaymentOnTrip: (paymentId, tripId, ownerId) => {
      const payment = findPaymentOnTrip(db, paymentId, tripId, ownerId);
      return payment === undefined ? undefined : { ...payment };
    },
    deletePaymentById: (paymentId, tripId, ownerId) => deletePaymentById(db, paymentId, tripId, ownerId),
  };

  const app = createApp({
    logger,
    auth: {
      register: (input) => register(input, registerDeps),
      login: (input) => login(input, loginDeps),
      endSession: (token) => endSession({ token, store: sessions }),
      cookieSecure: config.cookieSecure,
    },
    trips: {
      sessions,
      clock,
      service: tripRouteService({ store: tripStore, clock }),
    },
    people: {
      sessions,
      clock,
      service: peopleRouteService({ store: personStore, tripStore, clock }),
    },
    expenses: {
      sessions,
      clock,
      service: expenseRouteService({ store: expenseStore, personStore, tripStore, clock }),
    },
    balances: {
      sessions,
      clock,
      service: balanceRouteService({
        tripStore,
        peopleStore: personStore,
        expenseStore,
        paymentStore,
        logger,
      }),
    },
    settleUp: {
      sessions,
      clock,
      service: settleUpRouteService({
        tripStore,
        peopleStore: personStore,
        expenseStore,
        paymentStore,
        clock,
        transaction,
        logger,
      }),
    },
  });

  app.listen(config.port, () => {
    logger.info({ port: config.port }, 'API listening');
  });
} catch (err) {
  logger.error({ err }, 'API failed to start');
  process.exitCode = 1;
}
