import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { getTrip, type Trip } from '../api/trips';
import { addPerson, listPeople, type Person } from '../api/people';
import { addExpense, listExpenses, type Expense } from '../api/expenses';
import { getBalances, type BalancesResponse } from '../api/balances';
import { deletePayment, getSettleUp, markPaid, type SettleUpResponse, type SuggestedPayment } from '../api/settleUp';
import { ApiError } from '../api/client';
import { TripPage } from './TripPage';

// The trip, people, expense, balance and settle-up APIs are mocked, so no real network is used. The gate's fetch is stubbed too.
vi.mock('../api/trips', () => ({
  getTrip: vi.fn(),
}));

vi.mock('../api/people', () => ({
  listPeople: vi.fn(),
  addPerson: vi.fn(),
  removePerson: vi.fn(),
}));

vi.mock('../api/expenses', () => ({
  listExpenses: vi.fn(),
  addExpense: vi.fn(),
  deleteExpense: vi.fn(),
}));

vi.mock('../api/balances', () => ({
  getBalances: vi.fn(),
}));

vi.mock('../api/settleUp', () => ({
  getSettleUp: vi.fn(),
  markPaid: vi.fn(),
  deletePayment: vi.fn(),
}));

const getTripMock = vi.mocked(getTrip);
const listPeopleMock = vi.mocked(listPeople);
const addPersonMock = vi.mocked(addPerson);
const listExpensesMock = vi.mocked(listExpenses);
const addExpenseMock = vi.mocked(addExpense);
const getBalancesMock = vi.mocked(getBalances);
const getSettleUpMock = vi.mocked(getSettleUp);
const markPaidMock = vi.mocked(markPaid);
const deletePaymentMock = vi.mocked(deletePayment);

// Noon UTC keeps the expected day the same in every common viewer zone.
const TRIP: Trip = { id: 5, name: 'Lisbon', createdAt: '2026-11-15T12:00:00Z' };

// The Balances section loads an empty result by default, so found-trip tests render it without a network call.
const NO_BALANCES: BalancesResponse = { balances: [], totalCents: 0, expenseCount: 0 };

// The Settle up section loads no suggestions and no payments by default, so found-trip tests render it without a network call.
const NO_SETTLE_UP: SettleUpResponse = { suggested: [], payments: [] };

beforeEach(() => {
  getSettleUpMock.mockReset();
  getSettleUpMock.mockResolvedValue(NO_SETTLE_UP);
  markPaidMock.mockReset();
  deletePaymentMock.mockReset();
});

// Builds a JSON response for the stubbed gate fetch.
function jsonResponse(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

// Renders the trip route at /trips/5, with stub Trips and Log in routes.
function renderTripPage(onSessionChange?: (live: boolean) => void) {
  render(
    <MemoryRouter initialEntries={['/trips/5']}>
      <Routes>
        <Route path="/trips/:id" element={<TripPage onSessionChange={onSessionChange} />} />
        <Route path="/trips" element={<h2>Trips list</h2>} />
        <Route path="/login" element={<h2>Log in</h2>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('F2 trip page shell and not-found state', () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    // The gate (RequireSession) answers 200 by default, so the page can load the trip.
    fetchMock.mockImplementation(async () => jsonResponse(200, { trip: TRIP }));
    vi.stubGlobal('fetch', fetchMock);
    getTripMock.mockReset();
    // The People section loads an empty list by default, so found-trip tests render it without a network call.
    listPeopleMock.mockReset();
    listPeopleMock.mockResolvedValue([]);
    // The Expenses section loads an empty list by default, for the same reason.
    listExpensesMock.mockReset();
    listExpensesMock.mockResolvedValue([]);
    // The Balances section loads an empty result by default, for the same reason.
    getBalancesMock.mockReset();
    getBalancesMock.mockResolvedValue(NO_BALANCES);
  });

  afterEach(() => {
    cleanup();
    fetchMock.mockReset();
    vi.unstubAllGlobals();
  });

  it('F2.R7 shows Loading trip… while the trip request runs', async () => {
    getTripMock.mockReturnValue(new Promise(() => undefined));

    renderTripPage();

    expect(await screen.findByText('Loading trip…')).toBeTruthy();
  });

  it('F2.R7 a found trip shows its name as the h1', async () => {
    getTripMock.mockResolvedValue(TRIP);

    renderTripPage();

    const heading = await screen.findByRole('heading', { level: 1, name: 'Lisbon' });
    expect(heading).toBeTruthy();
    expect(getTripMock).toHaveBeenCalledWith(5);
  });

  it('F2.R7 a found trip shows its created date', async () => {
    getTripMock.mockResolvedValue(TRIP);

    renderTripPage();

    expect(await screen.findByText('Created 15 Nov 2026')).toBeTruthy();
  });

  it('F2.R7 a found trip shows the Balances section, Delete trip and Back to trips', async () => {
    getTripMock.mockResolvedValue(TRIP);

    renderTripPage();

    expect(await screen.findByRole('heading', { name: 'Balances' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Delete trip' })).toBeTruthy();
    const back = screen.getByRole('link', { name: 'Back to trips' });
    expect(back.getAttribute('href')).toBe('/trips');
  });

  it('F2.AC12 a not-found trip shows the not-found heading, text and Back to trips link', async () => {
    getTripMock.mockResolvedValue('not-found');

    renderTripPage();

    expect(await screen.findByRole('heading', { name: 'Trip not found' })).toBeTruthy();
    expect(screen.getByText('It may have been deleted, or the link is wrong.')).toBeTruthy();
    const back = screen.getByRole('link', { name: 'Back to trips' });
    expect(back.getAttribute('href')).toBe('/trips');
  });

  it('F2.AC12 a not-found trip shows no trip data and no page content', async () => {
    getTripMock.mockResolvedValue('not-found');

    renderTripPage();

    await screen.findByRole('heading', { name: 'Trip not found' });
    expect(screen.queryByRole('heading', { level: 1 })).toBeNull();
    expect(screen.queryByText('Lisbon')).toBeNull();
    expect(screen.queryByText(/Created/)).toBeNull();
    expect(screen.queryByText('Expenses and balances will appear here.')).toBeNull();
    expect(screen.queryByRole('heading', { name: 'People' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Delete trip' })).toBeNull();
  });

  it('F2.R7 a failed trip load shows the alert and no trip data', async () => {
    getTripMock.mockRejectedValue(new ApiError(500, 'Something went wrong. Please try again.', null, null));

    renderTripPage();

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe('Something went wrong. Please try again.');
    expect(screen.queryByRole('button', { name: 'Delete trip' })).toBeNull();
  });

  it('F2.R7 a response with no trip object shows the alert and no trip data', async () => {
    // The API typing says Trip or 'not-found'. This fake returns null to test the runtime guard.
    getTripMock.mockResolvedValue(null as unknown as Trip);

    renderTripPage();

    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.queryByRole('heading', { level: 1 })).toBeNull();
  });

  it('F2.AC9 a 401 from the gate redirects to Log in and does not request the trip', async () => {
    fetchMock.mockImplementation(async () => jsonResponse(401, { error: 'Unauthorized' }));

    renderTripPage();

    expect(await screen.findByRole('heading', { name: 'Log in' })).toBeTruthy();
    expect(getTripMock).not.toHaveBeenCalled();
  });

  it('F2.AC9 a 401 from the trip request redirects to Log in and tells the app the session ended', async () => {
    const onSessionChange = vi.fn();
    getTripMock.mockRejectedValue(new ApiError(401, 'Unauthorized', null, null));

    renderTripPage(onSessionChange);

    expect(await screen.findByRole('heading', { name: 'Log in' })).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(onSessionChange).toHaveBeenCalledWith(false);
  });
});

describe('F2 trip page reacts to the people section', () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    fetchMock.mockImplementation(async () => jsonResponse(200, { trip: TRIP }));
    vi.stubGlobal('fetch', fetchMock);
    getTripMock.mockReset();
    getTripMock.mockResolvedValue(TRIP);
    listPeopleMock.mockReset();
    listExpensesMock.mockReset();
    listExpensesMock.mockResolvedValue([]);
    getBalancesMock.mockReset();
    getBalancesMock.mockResolvedValue(NO_BALANCES);
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('F2.AC9 a 401 from the people list redirects to Log in and tells the app the session ended', async () => {
    const onSessionChange = vi.fn();
    listPeopleMock.mockRejectedValue(new ApiError(401, 'Unauthorized', null, null));

    renderTripPage(onSessionChange);

    expect(await screen.findByRole('heading', { name: 'Log in' })).toBeTruthy();
    expect(onSessionChange).toHaveBeenCalledWith(false);
  });

  it('F2.AC12 a 404 from the people list shows the trip not-found state, not the trip', async () => {
    listPeopleMock.mockRejectedValue(new ApiError(404, 'Not found', null, null));

    renderTripPage();

    expect(await screen.findByRole('heading', { name: 'Trip not found' })).toBeTruthy();
    expect(screen.queryByRole('heading', { level: 1 })).toBeNull();
  });
});

describe('F3 trip page people section', () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    fetchMock.mockImplementation(async () => jsonResponse(200, { trip: TRIP }));
    vi.stubGlobal('fetch', fetchMock);
    getTripMock.mockReset();
    listPeopleMock.mockReset();
    listPeopleMock.mockResolvedValue([]);
    listExpensesMock.mockReset();
    listExpensesMock.mockResolvedValue([]);
    getBalancesMock.mockReset();
    getBalancesMock.mockResolvedValue(NO_BALANCES);
  });

  afterEach(() => {
    cleanup();
    fetchMock.mockReset();
    vi.unstubAllGlobals();
  });

  it('F3.AC13 a found trip shows the People section and the Balances section', async () => {
    getTripMock.mockResolvedValue(TRIP);

    renderTripPage();

    expect(await screen.findByRole('heading', { name: 'People' })).toBeTruthy();
    await waitFor(() => expect(listPeopleMock).toHaveBeenCalledWith(5));
    expect(screen.getByRole('heading', { name: 'Balances' })).toBeTruthy();
  });

  it('F3.AC13 a found trip does not show the old placeholder sentence', async () => {
    getTripMock.mockResolvedValue(TRIP);

    renderTripPage();

    await screen.findByRole('heading', { name: 'People' });
    expect(screen.queryByText(/People, expenses and balances will appear here/)).toBeNull();
  });
});

describe('F4 trip page expenses section', () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    fetchMock.mockImplementation(async () => jsonResponse(200, { trip: TRIP }));
    vi.stubGlobal('fetch', fetchMock);
    getTripMock.mockReset();
    getTripMock.mockResolvedValue(TRIP);
    listPeopleMock.mockReset();
    listPeopleMock.mockResolvedValue([]);
    addPersonMock.mockReset();
    listExpensesMock.mockReset();
    listExpensesMock.mockResolvedValue([]);
    getBalancesMock.mockReset();
    getBalancesMock.mockResolvedValue(NO_BALANCES);
  });

  afterEach(() => {
    cleanup();
    fetchMock.mockReset();
    vi.unstubAllGlobals();
  });

  it('F4.AC18 F5.AC12 a found trip shows the Expenses section and the Balances section, not the old sentence', async () => {
    renderTripPage();

    expect(await screen.findByRole('heading', { name: 'Expenses' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Balances' })).toBeTruthy();
    expect(screen.queryByText('Balances will appear here.')).toBeNull();
    expect(screen.queryByText('Expenses and balances will appear here.')).toBeNull();
  });

  it('F4.AC9 a trip with no people shows the no-people message, and after a person is added through People the expense form shows without a refresh', async () => {
    const user = userEvent.setup();
    // The fake people list changes when a person is added, as the server's would. Both sections read it.
    let people: Person[] = [];
    listPeopleMock.mockImplementation(async () => people);
    addPersonMock.mockImplementation(async (_tripId: number, name: string) => {
      const person: Person = { id: 9, name };
      people = [...people, person];
      return { ok: true as const, person };
    });
    renderTripPage();

    expect(await screen.findByText('Add people to this trip before recording an expense.')).toBeTruthy();
    expect(screen.queryByLabelText('Description')).toBeNull();

    await user.type(await screen.findByLabelText('Name'), 'Sam{Enter}');

    expect(await screen.findByLabelText('Description')).toBeTruthy();
    expect(screen.queryByText('Add people to this trip before recording an expense.')).toBeNull();
    expect(screen.getByRole('checkbox', { name: 'Sam' })).toBeTruthy();
    expect(getTripMock).toHaveBeenCalledTimes(1);
  });
});

describe('F5 trip page balances section', () => {
  const fetchMock = vi.fn<typeof fetch>();
  const SAM = { id: 1, name: 'Sam' };
  const ALEX = { id: 2, name: 'Alex' };

  // Sam paid 20.00 for a lunch shared by Sam and Alex, so Sam is owed 10.00 and Alex owes 10.00.
  const LUNCH: Expense = {
    id: 30,
    description: 'Lunch',
    amountCents: 2000,
    payer: SAM,
    participants: [
      { ...SAM, shareCents: 1000 },
      { ...ALEX, shareCents: 1000 },
    ],
    createdAt: '2026-12-01T12:00:00Z',
  };

  beforeEach(() => {
    fetchMock.mockImplementation(async () => jsonResponse(200, { trip: TRIP }));
    vi.stubGlobal('fetch', fetchMock);
    getTripMock.mockReset();
    getTripMock.mockResolvedValue(TRIP);
    listPeopleMock.mockReset();
    listPeopleMock.mockResolvedValue([SAM, ALEX]);
    listExpensesMock.mockReset();
    listExpensesMock.mockResolvedValue([]);
    addExpenseMock.mockReset();
    getBalancesMock.mockReset();
  });

  afterEach(() => {
    cleanup();
    fetchMock.mockReset();
    vi.unstubAllGlobals();
  });

  // The Balances section, found by its heading, so the rows of the Expenses list are not read by mistake.
  function balancesSection(): HTMLElement {
    const heading = screen.getByRole('heading', { name: 'Balances' });
    const section = heading.closest('section');
    if (section === null) throw new Error('Balances heading is not inside a section');
    return section;
  }

  it('F5.AC7 F5.R8 after an expense is added on the page, the balances are read again and the new values show', async () => {
    const user = userEvent.setup();
    getBalancesMock
      .mockResolvedValueOnce(NO_BALANCES)
      .mockResolvedValueOnce({
        balances: [
          { person: SAM, balanceCents: 1000 },
          { person: ALEX, balanceCents: -1000 },
        ],
        totalCents: 0,
        expenseCount: 1,
      });
    addExpenseMock.mockResolvedValue({ ok: true, expense: LUNCH });
    renderTripPage();

    await user.click(await screen.findByRole('button', { name: 'Add expense' }));
    await user.type(screen.getByLabelText('Description'), 'Lunch');
    await user.type(screen.getByLabelText('Amount'), '20.00');
    await user.selectOptions(screen.getByLabelText('Paid by'), String(SAM.id));
    await user.click(screen.getByRole('button', { name: 'Add expense' }));

    await waitFor(() => expect(getBalancesMock).toHaveBeenCalledTimes(2));
    expect(getBalancesMock).toHaveBeenLastCalledWith(5);
    expect(await within(balancesSection()).findByText('is owed 10.00')).toBeTruthy();
    expect(within(balancesSection()).getByText('owes 10.00')).toBeTruthy();
    expect(within(balancesSection()).getByText('Total').parentElement?.textContent).toBe('Total 0.00');
  });

  it('F5.R8 after a person is added on the page, the balances are read again', async () => {
    const user = userEvent.setup();
    // The fake people list changes when a person is added, as the server's would. Both sections read it.
    let people: Person[] = [SAM, ALEX];
    listPeopleMock.mockImplementation(async () => people);
    addPersonMock.mockImplementation(async (_tripId: number, name: string) => {
      const person: Person = { id: 3, name };
      people = [...people, person];
      return { ok: true as const, person };
    });
    getBalancesMock.mockResolvedValue(NO_BALANCES);
    renderTripPage();

    await waitFor(() => expect(getBalancesMock).toHaveBeenCalledTimes(1));
    await user.type(await screen.findByLabelText('Name'), 'Jo{Enter}');

    await waitFor(() => expect(getBalancesMock).toHaveBeenCalledTimes(2));
    expect(getBalancesMock).toHaveBeenLastCalledWith(5);
  });
});

describe('F6 trip page settle up section', () => {
  const fetchMock = vi.fn<typeof fetch>();
  const SAM = { id: 1, name: 'Sam' };
  const ALEX = { id: 2, name: 'Alex' };
  const JO = { id: 3, name: 'Jo' };
  // Jo pays Sam 40.00 (product.md Example 3). This is the one suggestion in these tests.
  const JO_PAYS_SAM: SuggestedPayment = { payer: JO, receiver: SAM, amountCents: 4000 };

  beforeEach(() => {
    fetchMock.mockImplementation(async () => jsonResponse(200, { trip: TRIP }));
    vi.stubGlobal('fetch', fetchMock);
    getTripMock.mockReset();
    getTripMock.mockResolvedValue(TRIP);
    listPeopleMock.mockReset();
    listPeopleMock.mockResolvedValue([SAM, ALEX, JO]);
    addPersonMock.mockReset();
    listExpensesMock.mockReset();
    listExpensesMock.mockResolvedValue([]);
    addExpenseMock.mockReset();
    getBalancesMock.mockReset();
    getBalancesMock.mockResolvedValue(NO_BALANCES);
  });

  afterEach(() => {
    cleanup();
    fetchMock.mockReset();
    vi.unstubAllGlobals();
  });

  it('F6.AC15 a found trip shows the Settle up section below the Balances section', async () => {
    getSettleUpMock.mockResolvedValue({ suggested: [JO_PAYS_SAM], payments: [] });

    renderTripPage();

    const settle = await screen.findByRole('heading', { level: 2, name: 'Settle up' });
    const balances = screen.getByRole('heading', { name: 'Balances' });
    expect(balances.compareDocumentPosition(settle) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(await screen.findByText('Jo pays Sam 40.00')).toBeTruthy();
  });

  it('F6.AC15 a found trip shows no placeholder text on the page', async () => {
    getSettleUpMock.mockResolvedValue({ suggested: [JO_PAYS_SAM], payments: [] });

    renderTripPage();

    await screen.findByRole('heading', { name: 'Settle up' });
    expect(screen.queryByText(/will appear here/)).toBeNull();
  });

  it('F6.AC2 marking a suggestion on the page reads the balances again', async () => {
    const user = userEvent.setup();
    getSettleUpMock
      .mockResolvedValueOnce({ suggested: [JO_PAYS_SAM], payments: [] })
      .mockResolvedValue(NO_SETTLE_UP);
    markPaidMock.mockResolvedValue({
      kind: 'saved',
      payment: { id: 7, payer: JO, receiver: SAM, amountCents: 4000, createdAt: '2026-12-11T12:00:00Z' },
    });
    renderTripPage();

    await waitFor(() => expect(getBalancesMock).toHaveBeenCalledTimes(1));
    await user.click(await screen.findByRole('button', { name: 'Mark as paid: Jo pays Sam 40.00' }));

    await waitFor(() => expect(getBalancesMock).toHaveBeenCalledTimes(2));
    expect(getBalancesMock).toHaveBeenLastCalledWith(5);
    expect(markPaidMock).toHaveBeenCalledWith(5, { payerId: JO.id, receiverId: SAM.id, amountCents: 4000 });
  });

  it('F6.AC15 a change to the people counter or the expense counter reloads the Settle up section', async () => {
    const user = userEvent.setup();
    // The fake people list changes when a person is added, as the server's would.
    let people = [SAM, ALEX];
    listPeopleMock.mockImplementation(async () => people);
    addPersonMock.mockImplementation(async (_tripId: number, name: string) => {
      const person = { id: 9, name };
      people = [...people, person];
      return { ok: true as const, person };
    });
    addExpenseMock.mockResolvedValue({
      ok: true,
      expense: {
        id: 40,
        description: 'Lunch',
        amountCents: 2000,
        payer: SAM,
        participants: [
          { ...SAM, shareCents: 1000 },
          { ...ALEX, shareCents: 1000 },
        ],
        createdAt: '2026-12-01T12:00:00Z',
      },
    });
    renderTripPage();

    await waitFor(() => expect(getSettleUpMock).toHaveBeenCalledTimes(1));

    // The people counter changes when a person is added through the People section.
    await user.type(await screen.findByLabelText('Name'), 'Jo{Enter}');
    await waitFor(() => expect(getSettleUpMock).toHaveBeenCalledTimes(2));
    expect(getSettleUpMock).toHaveBeenLastCalledWith(5);

    // The expense counter changes when an expense is added through the Expenses section.
    await user.click(await screen.findByRole('button', { name: 'Add expense' }));
    await user.type(screen.getByLabelText('Description'), 'Lunch');
    await user.type(screen.getByLabelText('Amount'), '20.00');
    await user.selectOptions(screen.getByLabelText('Paid by'), String(SAM.id));
    await user.click(screen.getByRole('button', { name: 'Add expense' }));
    await waitFor(() => expect(getSettleUpMock).toHaveBeenCalledTimes(3));
    expect(getSettleUpMock).toHaveBeenLastCalledWith(5);
  });
});
