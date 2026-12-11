import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { getBalances, type BalancesResponse } from '../api/balances';
import { listPeople, type Person } from '../api/people';
import { ApiError } from '../api/client';
import { BalancesSection } from './BalancesSection';

// The balance and people APIs are mocked, so no real network is used.
vi.mock('../api/balances', () => ({
  getBalances: vi.fn(),
}));

vi.mock('../api/people', () => ({
  listPeople: vi.fn(),
  addPerson: vi.fn(),
  removePerson: vi.fn(),
}));

const getBalancesMock = vi.mocked(getBalances);
const listPeopleMock = vi.mocked(listPeople);

const TRIP_ID = 7;

const SAM: Person = { id: 1, name: 'Sam' };
const ALEX: Person = { id: 2, name: 'Alex' };
const JO: Person = { id: 3, name: 'Jo' };

// product.md Example 1: Sam paid 90.00, Alex paid 30.00, all shared by Sam, Alex and Jo.
const EXAMPLE_1: BalancesResponse = {
  balances: [
    { person: { id: SAM.id, name: SAM.name }, balanceCents: 5000 },
    { person: { id: ALEX.id, name: ALEX.name }, balanceCents: -1000 },
    { person: { id: JO.id, name: JO.name }, balanceCents: -4000 },
  ],
  totalCents: 0,
  expenseCount: 2,
};

function renderSection() {
  render(<BalancesSection tripId={TRIP_ID} />);
}

// The text of each row in the list, in the order rendered.
function rowTexts(): string[] {
  const list = screen.getByRole('list');
  return within(list)
    .getAllByRole('listitem')
    .map((item) => item.textContent ?? '');
}

describe('F5 Balances section', () => {
  beforeEach(() => {
    getBalancesMock.mockReset();
    listPeopleMock.mockReset();
    listPeopleMock.mockResolvedValue([SAM, ALEX, JO]);
  });

  afterEach(() => {
    cleanup();
  });

  it('F5.AC1 shows the Example 1 rows in the order given, with the total at 0.00', async () => {
    getBalancesMock.mockResolvedValue(EXAMPLE_1);
    renderSection();

    await screen.findByRole('list');
    expect(rowTexts()).toEqual(['Sam is owed 50.00', 'Alex owes 10.00', 'Jo owes 40.00']);
    expect(screen.getByText('is owed 50.00')).toBeTruthy();
    expect(screen.getByText('owes 10.00')).toBeTruthy();
    expect(screen.getByText('owes 40.00')).toBeTruthy();
    expect(screen.getByText('Total').parentElement?.textContent).toBe('Total 0.00');
  });

  it('F5.AC2 a zero row reads "Settled up" with 0.00', async () => {
    getBalancesMock.mockResolvedValue({
      balances: [
        { person: { id: SAM.id, name: SAM.name }, balanceCents: 0 },
        { person: { id: ALEX.id, name: ALEX.name }, balanceCents: 0 },
        { person: { id: JO.id, name: JO.name }, balanceCents: 0 },
      ],
      totalCents: 0,
      expenseCount: 1,
    });
    renderSection();

    await screen.findByRole('list');
    expect(rowTexts()).toEqual(['Sam Settled up 0.00', 'Alex Settled up 0.00', 'Jo Settled up 0.00']);
    expect(screen.getAllByText('Settled up')).toHaveLength(3);
  });

  it('F5.AC8 shows the no-expenses note when rows exist and there are no expenses', async () => {
    getBalancesMock.mockResolvedValue({
      balances: [
        { person: { id: SAM.id, name: SAM.name }, balanceCents: 0 },
        { person: { id: ALEX.id, name: ALEX.name }, balanceCents: 0 },
        { person: { id: JO.id, name: JO.name }, balanceCents: 0 },
      ],
      totalCents: 0,
      expenseCount: 0,
    });
    renderSection();

    expect(await screen.findByText('No expenses yet. Add an expense to see who owes what.')).toBeTruthy();
    expect(rowTexts()).toEqual(['Sam Settled up 0.00', 'Alex Settled up 0.00', 'Jo Settled up 0.00']);
    expect(screen.getByText('Total').parentElement?.textContent).toBe('Total 0.00');
  });

  it('F5.AC8 does not show the no-expenses note when expenses exist', async () => {
    getBalancesMock.mockResolvedValue(EXAMPLE_1);
    renderSection();

    await screen.findByRole('list');
    expect(screen.queryByText('No expenses yet. Add an expense to see who owes what.')).toBeNull();
  });

  it('F5.AC9 with no people shows the message and a link to People, with no rows and no total', async () => {
    listPeopleMock.mockResolvedValue([]);
    getBalancesMock.mockResolvedValue({ balances: [], totalCents: 0, expenseCount: 0 });
    renderSection();

    expect(await screen.findByText('Add people to this trip before you can see balances.')).toBeTruthy();
    const link = screen.getByRole('link', { name: 'Go to People' });
    expect(link.getAttribute('href')).toBe('#people');
    expect(screen.queryByRole('list')).toBeNull();
    expect(screen.queryByText('Total')).toBeNull();
  });

  it('States & errors (no AC ID): a failed load shows "Couldn\'t load balances." and Try again', async () => {
    getBalancesMock.mockRejectedValue(new ApiError(500, 'Server error', null, null));
    renderSection();

    expect(await screen.findByText("Couldn't load balances.")).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
    expect(screen.queryByRole('list')).toBeNull();
  });

  it('States & errors (no AC ID): Try again loads the balances again', async () => {
    const user = userEvent.setup();
    getBalancesMock.mockRejectedValueOnce(new ApiError(500, 'Server error', null, null));
    getBalancesMock.mockResolvedValueOnce(EXAMPLE_1);
    renderSection();

    await user.click(await screen.findByRole('button', { name: 'Try again' }));
    await screen.findByRole('list');
    expect(rowTexts()).toEqual(['Sam is owed 50.00', 'Alex owes 10.00', 'Jo owes 40.00']);
    expect(getBalancesMock).toHaveBeenCalledTimes(2);
  });

  it('States & errors (no AC ID): shows the loading text while the balances are pending', () => {
    getBalancesMock.mockReturnValue(new Promise(() => {}));
    renderSection();

    expect(screen.getByText('Loading balances…')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Balances' })).toBeTruthy();
  });
});

// The trip page passes refreshKey up when an expense changes, so the balances reload (F5.R8).
describe('F5 Balances section refresh', () => {
  const AFTER_EXPENSE: BalancesResponse = {
    balances: [
      { person: { id: SAM.id, name: SAM.name }, balanceCents: 1000 },
      { person: { id: ALEX.id, name: ALEX.name }, balanceCents: -1000 },
    ],
    totalCents: 0,
    expenseCount: 1,
  };

  beforeEach(() => {
    getBalancesMock.mockReset();
    listPeopleMock.mockReset();
    listPeopleMock.mockResolvedValue([SAM, ALEX, JO]);
  });

  afterEach(() => {
    cleanup();
  });

  it('F5.R8 F5.AC7 changing refreshKey calls getBalances again and shows the new values', async () => {
    getBalancesMock.mockResolvedValueOnce(EXAMPLE_1).mockResolvedValueOnce(AFTER_EXPENSE);
    const { rerender } = render(<BalancesSection tripId={TRIP_ID} refreshKey={0} />);

    await screen.findByText('is owed 50.00');
    rerender(<BalancesSection tripId={TRIP_ID} refreshKey={1} />);

    expect(await screen.findByText('is owed 10.00')).toBeTruthy();
    expect(screen.queryByText('is owed 50.00')).toBeNull();
    expect(getBalancesMock).toHaveBeenCalledTimes(2);
    expect(getBalancesMock).toHaveBeenLastCalledWith(TRIP_ID);
  });

  it('F5.R8 F5.AC7 during a refresh the current rows stay on screen and the loading text is not shown', async () => {
    getBalancesMock.mockResolvedValueOnce(EXAMPLE_1).mockReturnValueOnce(new Promise(() => {}));
    const { rerender } = render(<BalancesSection tripId={TRIP_ID} refreshKey={0} />);

    await screen.findByText('is owed 50.00');
    rerender(<BalancesSection tripId={TRIP_ID} refreshKey={1} />);

    expect(getBalancesMock).toHaveBeenCalledTimes(2);
    expect(rowTexts()).toEqual(['Sam is owed 50.00', 'Alex owes 10.00', 'Jo owes 40.00']);
    expect(screen.queryByText('Loading balances…')).toBeNull();
  });

  it('F5.R8 F5.AC7 rendering again with the same refreshKey does not call getBalances again', async () => {
    getBalancesMock.mockResolvedValue(EXAMPLE_1);
    const { rerender } = render(<BalancesSection tripId={TRIP_ID} refreshKey={3} />);

    await screen.findByText('is owed 50.00');
    rerender(<BalancesSection tripId={TRIP_ID} refreshKey={3} />);

    expect(getBalancesMock).toHaveBeenCalledTimes(1);
  });
});
