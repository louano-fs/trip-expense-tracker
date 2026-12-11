import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { getSettleUp, markPaid, type SettleUpResponse, type SuggestedPayment } from '../api/settleUp';
import { listPeople, type Person } from '../api/people';
import { ApiError } from '../api/client';
import { SettleUpSection } from './SettleUpSection';

// The settle-up and people APIs are mocked, so no real network is used.
vi.mock('../api/settleUp', () => ({
  getSettleUp: vi.fn(),
  markPaid: vi.fn(),
  deletePayment: vi.fn(),
}));

vi.mock('../api/people', () => ({
  listPeople: vi.fn(),
  addPerson: vi.fn(),
  removePerson: vi.fn(),
}));

const getSettleUpMock = vi.mocked(getSettleUp);
const markPaidMock = vi.mocked(markPaid);
const listPeopleMock = vi.mocked(listPeople);

const TRIP_ID = 7;

const SAM: Person = { id: 1, name: 'Sam' };
const ALEX: Person = { id: 2, name: 'Alex' };
const JO: Person = { id: 3, name: 'Jo' };

const JO_PAYS_SAM: SuggestedPayment = { payer: JO, receiver: SAM, amountCents: 4000 };
const ALEX_PAYS_SAM: SuggestedPayment = { payer: ALEX, receiver: SAM, amountCents: 1000 };

function settleUp(suggested: SuggestedPayment[]): SettleUpResponse {
  return { suggested, payments: [] };
}

// A promise the test resolves by hand, to hold a request open.
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

// The text of each suggested row, in the order rendered.
function rowTexts(): string[] {
  const list = screen.getByRole('list');
  return within(list)
    .getAllByRole('listitem')
    .map((item) => item.textContent ?? '');
}

describe('F6 Settle up section', () => {
  beforeEach(() => {
    getSettleUpMock.mockReset();
    markPaidMock.mockReset();
    listPeopleMock.mockReset();
    listPeopleMock.mockResolvedValue([SAM, ALEX, JO]);
  });

  afterEach(() => {
    cleanup();
  });

  it('F6.AC3 shows "Everyone is settled up." and no rows when there are no suggestions', async () => {
    getSettleUpMock.mockResolvedValue(settleUp([]));
    render(<SettleUpSection tripId={TRIP_ID} />);

    expect(await screen.findByText('Everyone is settled up.')).toBeTruthy();
    expect(screen.queryByRole('list')).toBeNull();
    expect(screen.queryByRole('button', { name: /Mark as paid/ })).toBeNull();
  });

  it('F6.R4 shows each suggestion with its names and amount, and a Mark as paid button labelled for it', async () => {
    getSettleUpMock.mockResolvedValue(settleUp([JO_PAYS_SAM, ALEX_PAYS_SAM]));
    render(<SettleUpSection tripId={TRIP_ID} />);

    await screen.findByRole('list');
    expect(rowTexts()).toEqual([
      'Jo pays Sam 40.00 Mark as paid',
      'Alex pays Sam 10.00 Mark as paid',
    ]);
    expect(screen.getByText('Jo pays Sam 40.00')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Mark as paid: Jo pays Sam 40.00' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Mark as paid: Alex pays Sam 10.00' })).toBeTruthy();
  });

  it('F6.R12 shows the Settle up heading', async () => {
    getSettleUpMock.mockResolvedValue(settleUp([]));
    render(<SettleUpSection tripId={TRIP_ID} />);

    expect(screen.getByRole('heading', { name: 'Settle up' })).toBeTruthy();
    await screen.findByText('Everyone is settled up.');
  });

  it('F6.R12 shows the no-people message and a link to People, with no rows', async () => {
    listPeopleMock.mockResolvedValue([]);
    getSettleUpMock.mockResolvedValue(settleUp([]));
    render(<SettleUpSection tripId={TRIP_ID} />);

    expect(await screen.findByText('Add people to this trip before you can settle up.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Go to People' }).getAttribute('href')).toBe('#people');
    expect(screen.queryByRole('list')).toBeNull();
    expect(screen.queryByText('Everyone is settled up.')).toBeNull();
  });

  it('F6.R12 shows the loading text, then the failed state with Try again, and Try again reloads', async () => {
    getSettleUpMock.mockRejectedValueOnce(new ApiError(500, 'boom', null, null));
    getSettleUpMock.mockResolvedValueOnce(settleUp([JO_PAYS_SAM]));
    const user = userEvent.setup();
    render(<SettleUpSection tripId={TRIP_ID} />);

    expect(screen.getByText('Loading settle-up…')).toBeTruthy();
    expect(await screen.findByText("Couldn't load settle-up.")).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Jo pays Sam 40.00')).toBeTruthy();
    expect(getSettleUpMock).toHaveBeenCalledTimes(2);
  });

  it('F6.AC5 shows the suggestion-changed message and refetches the list', async () => {
    getSettleUpMock.mockResolvedValueOnce(settleUp([JO_PAYS_SAM]));
    getSettleUpMock.mockResolvedValueOnce(settleUp([ALEX_PAYS_SAM]));
    markPaidMock.mockResolvedValue({ kind: 'suggestion-changed' });
    const user = userEvent.setup();
    render(<SettleUpSection tripId={TRIP_ID} />);

    await user.click(await screen.findByRole('button', { name: 'Mark as paid: Jo pays Sam 40.00' }));

    expect(await screen.findByText('The suggestions changed. Check the list and try again.')).toBeTruthy();
    expect(markPaidMock).toHaveBeenCalledWith(TRIP_ID, { payerId: JO.id, receiverId: SAM.id, amountCents: 4000 });
    expect(await screen.findByText('Alex pays Sam 10.00')).toBeTruthy();
    expect(getSettleUpMock).toHaveBeenCalledTimes(2);
  });

  it('F6.AC5 a double-click on Mark as paid sends one request while the button is busy', async () => {
    getSettleUpMock.mockResolvedValue(settleUp([JO_PAYS_SAM]));
    const pending = deferred<{ kind: 'suggestion-changed' }>();
    markPaidMock.mockReturnValue(pending.promise);
    const user = userEvent.setup();
    render(<SettleUpSection tripId={TRIP_ID} />);

    const button = await screen.findByRole('button', { name: 'Mark as paid: Jo pays Sam 40.00' });
    await user.dblClick(button);

    expect(markPaidMock).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Mark as paid: Jo pays Sam 40.00' }).hasAttribute('disabled')).toBe(true);
    pending.resolve({ kind: 'suggestion-changed' });
    await screen.findByText('The suggestions changed. Check the list and try again.');
  });

  it('F6.R4 a saved mark shows the notice, reloads the suggestions and calls onChanged', async () => {
    getSettleUpMock.mockResolvedValueOnce(settleUp([JO_PAYS_SAM]));
    getSettleUpMock.mockResolvedValueOnce(settleUp([]));
    markPaidMock.mockResolvedValue({
      kind: 'saved',
      payment: {
        id: 9,
        payer: JO,
        receiver: SAM,
        amountCents: 4000,
        createdAt: '2026-12-11T10:00:00Z',
      },
    });
    const onChanged = vi.fn();
    const user = userEvent.setup();
    render(<SettleUpSection tripId={TRIP_ID} onChanged={onChanged} />);

    await user.click(await screen.findByRole('button', { name: 'Mark as paid: Jo pays Sam 40.00' }));

    expect(await screen.findByText('Everyone is settled up.')).toBeTruthy();
    expect(screen.getByText('Jo paid Sam 40.00.')).toBeTruthy();
    expect(onChanged).toHaveBeenCalledTimes(1);
    expect(getSettleUpMock).toHaveBeenCalledTimes(2);
  });

  it('F6.R12 a server error on mark shows the generic message and the suggestion stays', async () => {
    getSettleUpMock.mockResolvedValue(settleUp([JO_PAYS_SAM]));
    markPaidMock.mockRejectedValue(new ApiError(500, 'boom', null, null));
    const user = userEvent.setup();
    render(<SettleUpSection tripId={TRIP_ID} />);

    await user.click(await screen.findByRole('button', { name: 'Mark as paid: Jo pays Sam 40.00' }));

    expect(await screen.findByText('Something went wrong. Please try again.')).toBeTruthy();
    expect(screen.getByText('Jo pays Sam 40.00')).toBeTruthy();
  });

  it('F6.R4 refreshKey: a change refetches both lists and the old rows stay until the new data arrives', async () => {
    getSettleUpMock.mockResolvedValueOnce(settleUp([JO_PAYS_SAM]));
    const pending = deferred<SettleUpResponse>();
    getSettleUpMock.mockReturnValueOnce(pending.promise);
    listPeopleMock.mockResolvedValueOnce([SAM, ALEX, JO]);
    const { rerender } = render(<SettleUpSection tripId={TRIP_ID} refreshKey={0} />);

    await screen.findByText('Jo pays Sam 40.00');
    rerender(<SettleUpSection tripId={TRIP_ID} refreshKey={1} />);

    expect(screen.getByText('Jo pays Sam 40.00')).toBeTruthy();
    expect(screen.queryByText('Loading settle-up…')).toBeNull();
    expect(getSettleUpMock).toHaveBeenCalledTimes(2);
    expect(listPeopleMock).toHaveBeenCalledTimes(2);

    pending.resolve(settleUp([ALEX_PAYS_SAM]));
    expect(await screen.findByText('Alex pays Sam 10.00')).toBeTruthy();
    expect(screen.queryByText('Jo pays Sam 40.00')).toBeNull();
  });

  it('F6.R4 peopleVersion: a change refetches both lists and the old rows stay until the new data arrives', async () => {
    getSettleUpMock.mockResolvedValueOnce(settleUp([JO_PAYS_SAM]));
    const pending = deferred<SettleUpResponse>();
    getSettleUpMock.mockReturnValueOnce(pending.promise);
    const { rerender } = render(<SettleUpSection tripId={TRIP_ID} peopleVersion={0} />);

    await screen.findByText('Jo pays Sam 40.00');
    rerender(<SettleUpSection tripId={TRIP_ID} peopleVersion={1} />);

    expect(screen.getByText('Jo pays Sam 40.00')).toBeTruthy();
    expect(getSettleUpMock).toHaveBeenCalledTimes(2);
    expect(listPeopleMock).toHaveBeenCalledTimes(2);

    pending.resolve(settleUp([]));
    expect(await screen.findByText('Everyone is settled up.')).toBeTruthy();
  });
});
