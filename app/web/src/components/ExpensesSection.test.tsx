import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { addExpense, deleteExpense, listExpenses, type Expense } from '../api/expenses';
import { listPeople, type Person } from '../api/people';
import { ExpensesSection } from './ExpensesSection';

// The expense and people APIs are mocked, so no real network is used.
vi.mock('../api/expenses', () => ({
  listExpenses: vi.fn(),
  addExpense: vi.fn(),
  deleteExpense: vi.fn(),
}));

vi.mock('../api/people', () => ({
  listPeople: vi.fn(),
  addPerson: vi.fn(),
  removePerson: vi.fn(),
}));

const listExpensesMock = vi.mocked(listExpenses);
const addExpenseMock = vi.mocked(addExpense);
const listPeopleMock = vi.mocked(listPeople);

const TRIP_ID = 7;

const SAM: Person = { id: 1, name: 'Sam' };
const ALEX: Person = { id: 2, name: 'Alex' };
const JO: Person = { id: 3, name: 'Jo' };
const THREE_PEOPLE: Person[] = [SAM, ALEX, JO];

function expenseFixture(overrides: Partial<Expense> & { id: number; description: string }): Expense {
  return {
    amountCents: 1000,
    payer: SAM,
    participants: [{ ...SAM, shareCents: 1000 }],
    createdAt: '2026-12-01T10:00:00Z',
    ...overrides,
  };
}

function renderSection() {
  render(<ExpensesSection tripId={TRIP_ID} />);
}

// The descriptions shown in the list, in the order they are rendered.
function descriptionsInList(): string[] {
  const list = screen.getByRole('list');
  return within(list)
    .getAllByRole('listitem')
    .map((item) => item.querySelector('span')?.textContent ?? '');
}

function descriptionField() {
  return screen.getByLabelText('Description') as HTMLInputElement;
}

function amountField() {
  return screen.getByLabelText('Amount') as HTMLInputElement;
}

function payerField() {
  return screen.getByLabelText('Paid by') as HTMLSelectElement;
}

// The error text linked to a field through aria-describedby.
function errorFor(field: HTMLElement): string | null {
  const id = field.getAttribute('aria-describedby');
  if (id === null) return null;
  return document.getElementById(id)?.textContent ?? null;
}

async function openForm(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('button', { name: 'Add expense' }));
}

describe('F4 Expenses section', () => {
  beforeEach(() => {
    listExpensesMock.mockReset();
    addExpenseMock.mockReset();
    listPeopleMock.mockReset();
    listPeopleMock.mockResolvedValue(THREE_PEOPLE);
    listExpensesMock.mockResolvedValue([]);
  });

  afterEach(() => {
    cleanup();
  });

  it('F4.AC1 a valid submit calls addExpense with the expected inputs, shows the notice and puts the new expense at the top', async () => {
    const user = userEvent.setup();
    addExpenseMock.mockResolvedValue({
      ok: true,
      expense: expenseFixture({
        id: 10,
        description: 'Dinner',
        amountCents: 9000,
        payer: SAM,
        participants: [
          { ...SAM, shareCents: 3000 },
          { ...ALEX, shareCents: 3000 },
          { ...JO, shareCents: 3000 },
        ],
      }),
    });
    renderSection();

    await openForm(user);
    await user.type(descriptionField(), 'Dinner');
    await user.type(amountField(), '90.00');
    await user.selectOptions(payerField(), '1');
    await user.click(screen.getByRole('button', { name: 'Add expense' }));

    expect(addExpenseMock).toHaveBeenCalledWith(TRIP_ID, {
      description: 'Dinner',
      amount: '90.00',
      payerId: 1,
      participantIds: [1, 2, 3],
    });
    expect(await screen.findByText('Dinner')).toBeTruthy();
    expect(descriptionsInList()).toEqual(['Dinner']);
    expect(screen.getByRole('status').textContent).toBe('“Dinner” added.');
    expect(screen.queryByLabelText('Description')).toBeNull();
  });

  it('F4.AC1 a new expense is placed above the expenses already in the list', async () => {
    const user = userEvent.setup();
    listExpensesMock.mockResolvedValue([expenseFixture({ id: 1, description: 'Taxi' })]);
    addExpenseMock.mockResolvedValue({
      ok: true,
      expense: expenseFixture({ id: 2, description: 'Dinner' }),
    });
    renderSection();

    await screen.findByText('Taxi');
    await openForm(user);
    await user.type(descriptionField(), 'Dinner');
    await user.type(amountField(), '10');
    await user.selectOptions(payerField(), '1');
    await user.click(screen.getByRole('button', { name: 'Add expense' }));

    await waitFor(() => expect(descriptionsInList()).toEqual(['Dinner', 'Taxi']));
  });

  it('F4.AC2 a description of only spaces shows "Enter a description." under the field and makes no call', async () => {
    const user = userEvent.setup();
    renderSection();

    await openForm(user);
    await user.type(descriptionField(), '     ');
    await user.type(amountField(), '10');
    await user.selectOptions(payerField(), '1');
    await user.click(screen.getByRole('button', { name: 'Add expense' }));

    expect(errorFor(descriptionField())).toBe('Enter a description.');
    expect(descriptionField().getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(descriptionField());
    expect(addExpenseMock).not.toHaveBeenCalled();
  });

  it('F4.AC3 a description of 101 characters shows the length message under the field and makes no call', async () => {
    const user = userEvent.setup();
    renderSection();

    await openForm(user);
    await user.click(descriptionField());
    await user.paste('a'.repeat(101));
    await user.type(amountField(), '10');
    await user.selectOptions(payerField(), '1');
    await user.click(screen.getByRole('button', { name: 'Add expense' }));

    expect(errorFor(descriptionField())).toBe('Description must be 100 characters or fewer.');
    expect(addExpenseMock).not.toHaveBeenCalled();
  });

  it('F4.AC4 an amount of 0 shows "Amount must be more than zero." under the amount field and makes no call', async () => {
    const user = userEvent.setup();
    renderSection();

    await openForm(user);
    await user.type(descriptionField(), 'Dinner');
    await user.type(amountField(), '0');
    await user.selectOptions(payerField(), '1');
    await user.click(screen.getByRole('button', { name: 'Add expense' }));

    expect(errorFor(amountField())).toBe('Amount must be more than zero.');
    expect(addExpenseMock).not.toHaveBeenCalled();
  });

  it('F4.AC4 an amount with three decimals shows the format message under the amount field and makes no call', async () => {
    const user = userEvent.setup();
    renderSection();

    await openForm(user);
    await user.type(descriptionField(), 'Dinner');
    await user.type(amountField(), '12.345');
    await user.selectOptions(payerField(), '1');
    await user.click(screen.getByRole('button', { name: 'Add expense' }));

    expect(errorFor(amountField())).toBe('Enter an amount like 12 or 12.50, without commas.');
    expect(addExpenseMock).not.toHaveBeenCalled();
  });

  it('F4.AC4 an amount with commas shows the format message under the amount field and makes no call', async () => {
    const user = userEvent.setup();
    renderSection();

    await openForm(user);
    await user.type(descriptionField(), 'Dinner');
    await user.type(amountField(), '1,250.00');
    await user.selectOptions(payerField(), '1');
    await user.click(screen.getByRole('button', { name: 'Add expense' }));

    expect(errorFor(amountField())).toBe('Enter an amount like 12 or 12.50, without commas.');
    expect(addExpenseMock).not.toHaveBeenCalled();
  });

  it('F4.AC4 an amount that is too large shows "Amount is too large." under the amount field and makes no call', async () => {
    const user = userEvent.setup();
    renderSection();

    await openForm(user);
    await user.type(descriptionField(), 'Dinner');
    await user.type(amountField(), '9999999999999999');
    await user.selectOptions(payerField(), '1');
    await user.click(screen.getByRole('button', { name: 'Add expense' }));

    expect(errorFor(amountField())).toBe('Amount is too large.');
    expect(addExpenseMock).not.toHaveBeenCalled();
  });

  it('F4.AC7 every person is checked as a sharer when the form opens', async () => {
    const user = userEvent.setup();
    renderSection();

    await openForm(user);
    const group = screen.getByRole('group', { name: 'Shared by' });
    for (const person of THREE_PEOPLE) {
      expect((within(group).getByRole('checkbox', { name: person.name }) as HTMLInputElement).checked).toBe(true);
    }
  });

  it('F4.AC7 unchecking everyone shows "Choose at least one person to share this." and makes no call', async () => {
    const user = userEvent.setup();
    renderSection();

    await openForm(user);
    await user.type(descriptionField(), 'Dinner');
    await user.type(amountField(), '10');
    await user.selectOptions(payerField(), '1');
    const group = screen.getByRole('group', { name: 'Shared by' });
    for (const person of THREE_PEOPLE) {
      await user.click(within(group).getByRole('checkbox', { name: person.name }));
    }
    await user.click(screen.getByRole('button', { name: 'Add expense' }));

    const sharers = screen.getByRole('group', { name: 'Shared by' });
    expect(errorFor(sharers)).toBe('Choose at least one person to share this.');
    expect(addExpenseMock).not.toHaveBeenCalled();
  });

  it('F4.AC9 with no people the section shows the message and a link to People, and no form', async () => {
    listPeopleMock.mockResolvedValue([]);
    renderSection();

    expect(await screen.findByText('Add people to this trip before recording an expense.')).toBeTruthy();
    const link = screen.getByRole('link', { name: 'Go to People' });
    expect(link.getAttribute('href')).toBe('#people');
    expect(screen.queryByLabelText('Description')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Add expense' })).toBeNull();
  });

  it('F4.AC10 three expenses are listed newest first, each with its description, amount, payer and number of sharers', async () => {
    listExpensesMock.mockResolvedValue([
      expenseFixture({
        id: 3,
        description: 'Museum',
        amountCents: 4500,
        payer: ALEX,
        participants: [
          { ...ALEX, shareCents: 1500 },
          { ...SAM, shareCents: 1500 },
          { ...JO, shareCents: 1500 },
        ],
        createdAt: '2026-12-03T09:00:00Z',
      }),
      expenseFixture({
        id: 2,
        description: 'Lunch',
        amountCents: 1250,
        payer: JO,
        participants: [
          { ...JO, shareCents: 625 },
          { ...SAM, shareCents: 625 },
        ],
        createdAt: '2026-12-02T12:00:00Z',
      }),
      expenseFixture({
        id: 1,
        description: 'Taxi',
        amountCents: 800,
        payer: SAM,
        participants: [{ ...SAM, shareCents: 800 }],
        createdAt: '2026-12-01T08:00:00Z',
      }),
    ]);
    renderSection();

    expect(await screen.findByText('Museum')).toBeTruthy();
    expect(descriptionsInList()).toEqual(['Museum', 'Lunch', 'Taxi']);
    const rows = within(screen.getByRole('list')).getAllByRole('listitem');
    expect(rows[0]?.textContent).toContain('45.00');
    expect(rows[0]?.textContent).toContain('Paid by Alex');
    expect(rows[0]?.textContent).toContain('Shared by 3 people');
    expect(rows[1]?.textContent).toContain('12.50');
    expect(rows[1]?.textContent).toContain('Paid by Jo');
    expect(rows[1]?.textContent).toContain('Shared by 2 people');
    expect(rows[2]?.textContent).toContain('Shared by 1 person');
    expect(screen.getByRole('button', { name: 'Delete Museum' })).toBeTruthy();
  });

  it('F4.AC10 an empty list shows the empty state', async () => {
    renderSection();

    expect(await screen.findByText('No expenses yet. Add the first shared cost on this trip.')).toBeTruthy();
    expect(screen.queryByRole('list')).toBeNull();
  });

  it.each(['payerId', 'participantIds'] as const)(
    'F4.AC14 a %s refused as no longer on the trip shows a form-level alert, keeps the typed values and shows no field error',
    async (field) => {
      const user = userEvent.setup();
      const message = 'One of these people is no longer on this trip. Check the list and try again.';
      addExpenseMock.mockResolvedValue({ ok: false, field, message });
      renderSection();

      await openForm(user);
      await user.type(descriptionField(), 'Dinner');
      await user.type(amountField(), '10');
      await user.selectOptions(payerField(), '1');
      await user.click(screen.getByRole('button', { name: 'Add expense' }));

      expect((await screen.findByRole('alert')).textContent).toBe(message);
      expect(screen.getAllByText(message)).toHaveLength(1);
      expect(descriptionField().value).toBe('Dinner');
      expect(amountField().value).toBe('10');
      expect(payerField().value).toBe('1');
      expect(errorFor(payerField())).toBeNull();
      expect(payerField().getAttribute('aria-invalid')).toBe('false');
      expect(document.querySelector('fieldset')?.getAttribute('aria-describedby') ?? null).toBeNull();
      expect(screen.getByLabelText('Description')).toBeTruthy();
    },
  );

  it('F4.AC1 a double click on Add expense sends one request', async () => {
    const user = userEvent.setup();
    addExpenseMock.mockReturnValue(new Promise(() => undefined));
    renderSection();

    await openForm(user);
    await user.type(descriptionField(), 'Dinner');
    await user.type(amountField(), '10');
    await user.selectOptions(payerField(), '1');
    await user.dblClick(screen.getByRole('button', { name: 'Add expense' }));

    expect(addExpenseMock).toHaveBeenCalledTimes(1);
  });

  it('F4.AC1 a network error shows the generic message and keeps the typed values', async () => {
    const user = userEvent.setup();
    addExpenseMock.mockRejectedValue(new TypeError('Failed to fetch'));
    renderSection();

    await openForm(user);
    await user.type(descriptionField(), 'Dinner');
    await user.type(amountField(), '10.50');
    await user.selectOptions(payerField(), '2');
    await user.click(screen.getByRole('button', { name: 'Add expense' }));

    expect(await screen.findByText('Something went wrong. Please try again.')).toBeTruthy();
    expect(descriptionField().value).toBe('Dinner');
    expect(amountField().value).toBe('10.50');
    expect(payerField().value).toBe('2');
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('F4.AC1 a failed load shows "Couldn\'t load expenses." with a Try again button', async () => {
    listExpensesMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    renderSection();

    expect(await screen.findByText("Couldn't load expenses.")).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
  });

  it('F4.AC1 the Expenses heading is shown and loading shows its message', async () => {
    listExpensesMock.mockReturnValue(new Promise(() => undefined));
    renderSection();

    expect(screen.getByRole('heading', { name: 'Expenses' })).toBeTruthy();
    expect(screen.getByText('Loading expenses…')).toBeTruthy();
  });
});

describe('F4 Expenses section delete', () => {
  const deleteExpenseMock = vi.mocked(deleteExpense);
  const DINNER = expenseFixture({ id: 10, description: 'Dinner' });
  const TAXI = expenseFixture({ id: 11, description: 'Taxi' });

  beforeEach(() => {
    listExpensesMock.mockReset();
    addExpenseMock.mockReset();
    deleteExpenseMock.mockReset();
    listPeopleMock.mockReset();
    listPeopleMock.mockResolvedValue(THREE_PEOPLE);
    listExpensesMock.mockResolvedValue([DINNER, TAXI]);
  });

  afterEach(() => {
    cleanup();
  });

  // Opens the dialog for the expense with the given description, using its row's Delete button.
  async function openDeleteFor(user: ReturnType<typeof userEvent.setup>, description: string) {
    await user.click(await screen.findByRole('button', { name: `Delete ${description}` }));
    return screen.findByRole('dialog');
  }

  it('F4.AC11 after Delete expense the dialog closes, the notice “Dinner” deleted. shows and the row is gone', async () => {
    const user = userEvent.setup();
    deleteExpenseMock.mockResolvedValue('deleted');
    render(<ExpensesSection tripId={TRIP_ID} />);

    const dialog = await openDeleteFor(user, 'Dinner');
    await user.click(within(dialog).getByRole('button', { name: 'Delete expense' }));

    expect((await screen.findByRole('status')).textContent).toBe('“Dinner” deleted.');
    expect(deleteExpenseMock).toHaveBeenCalledTimes(1);
    expect(deleteExpenseMock).toHaveBeenCalledWith(TRIP_ID, DINNER.id);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(descriptionsInList()).toEqual(['Taxi']);
  });

  it('F4.AC11 Cancel closes the dialog, makes no delete call, keeps the expense listed and returns focus to its Delete button', async () => {
    const user = userEvent.setup();
    render(<ExpensesSection tripId={TRIP_ID} />);

    const dialog = await openDeleteFor(user, 'Dinner');
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(deleteExpenseMock).not.toHaveBeenCalled();
    expect(descriptionsInList()).toEqual(['Dinner', 'Taxi']);
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Delete Dinner' }));
  });

  it('F4.AC11 Escape closes the dialog, makes no delete call and keeps the expense listed', async () => {
    const user = userEvent.setup();
    render(<ExpensesSection tripId={TRIP_ID} />);

    await openDeleteFor(user, 'Dinner');
    await user.keyboard('{Escape}');

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(deleteExpenseMock).not.toHaveBeenCalled();
    expect(descriptionsInList()).toEqual(['Dinner', 'Taxi']);
  });

  it('F4.AC11 a server error keeps the dialog open with the message and the expense stays listed', async () => {
    const user = userEvent.setup();
    deleteExpenseMock.mockRejectedValue(new TypeError('Failed to fetch'));
    render(<ExpensesSection tripId={TRIP_ID} />);

    const dialog = await openDeleteFor(user, 'Dinner');
    await user.click(within(dialog).getByRole('button', { name: 'Delete expense' }));

    expect(await within(dialog).findByText("Couldn't delete the expense. Please try again.")).toBeTruthy();
    expect(screen.queryByRole('status')).toBeNull();
    expect(descriptionsInList()).toEqual(['Dinner', 'Taxi']);
  });

  it('F4.AC13 a not-found delete shows the “Dinner” is no longer on this trip. notice, refreshes the list and drops the row', async () => {
    const user = userEvent.setup();
    deleteExpenseMock.mockResolvedValue('not-found');
    listExpensesMock
      .mockResolvedValueOnce([DINNER, TAXI])
      .mockResolvedValueOnce([TAXI]);
    render(<ExpensesSection tripId={TRIP_ID} />);

    const dialog = await openDeleteFor(user, 'Dinner');
    await user.click(within(dialog).getByRole('button', { name: 'Delete expense' }));

    expect((await screen.findByRole('status')).textContent).toBe('“Dinner” is no longer on this trip.');
    expect(screen.queryByRole('dialog')).toBeNull();
    await waitFor(() => expect(descriptionsInList()).toEqual(['Taxi']));
    expect(listExpensesMock).toHaveBeenCalledTimes(2);
  });
});

// onChanged tells the trip page that the expenses changed, so the Balances section can refresh (F5.R8).
describe('F5 Expenses section onChanged', () => {
  const deleteExpenseMock = vi.mocked(deleteExpense);
  const DINNER = expenseFixture({ id: 10, description: 'Dinner' });
  const TAXI = expenseFixture({ id: 11, description: 'Taxi' });

  beforeEach(() => {
    listExpensesMock.mockReset();
    addExpenseMock.mockReset();
    deleteExpenseMock.mockReset();
    listPeopleMock.mockReset();
    listPeopleMock.mockResolvedValue(THREE_PEOPLE);
    listExpensesMock.mockResolvedValue([DINNER, TAXI]);
  });

  afterEach(() => {
    cleanup();
  });

  async function fillAndSubmitAdd(user: ReturnType<typeof userEvent.setup>) {
    await openForm(user);
    await user.type(descriptionField(), 'Dinner');
    await user.type(amountField(), '10');
    await user.selectOptions(payerField(), '1');
    await user.click(screen.getByRole('button', { name: 'Add expense' }));
  }

  it('F5.R8 F5.AC7 calls onChanged once after a successful add', async () => {
    const user = userEvent.setup();
    const onChanged = vi.fn();
    addExpenseMock.mockResolvedValue({ ok: true, expense: expenseFixture({ id: 12, description: 'Dinner' }) });
    render(<ExpensesSection tripId={TRIP_ID} onChanged={onChanged} />);

    await screen.findByText('Taxi');
    await fillAndSubmitAdd(user);

    await waitFor(() => expect(addExpenseMock).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1));
  });

  it('F5.R8 F5.AC7 does not call onChanged when the add is refused', async () => {
    const user = userEvent.setup();
    const onChanged = vi.fn();
    addExpenseMock.mockResolvedValue({ ok: false, field: 'description', message: 'Enter a description.' });
    render(<ExpensesSection tripId={TRIP_ID} onChanged={onChanged} />);

    await screen.findByText('Taxi');
    await fillAndSubmitAdd(user);

    await waitFor(() => expect(addExpenseMock).toHaveBeenCalledTimes(1));
    expect(await screen.findByText('Enter a description.')).toBeTruthy();
    expect(onChanged).not.toHaveBeenCalled();
  });

  it('F5.R8 F5.AC7 calls onChanged once after a successful delete', async () => {
    const user = userEvent.setup();
    const onChanged = vi.fn();
    deleteExpenseMock.mockResolvedValue('deleted');
    render(<ExpensesSection tripId={TRIP_ID} onChanged={onChanged} />);

    await user.click(await screen.findByRole('button', { name: 'Delete Dinner' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Delete expense' }));

    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1));
    expect(deleteExpenseMock).toHaveBeenCalledTimes(1);
  });

  it('F5.R8 F5.AC7 does not call onChanged when the delete fails', async () => {
    const user = userEvent.setup();
    const onChanged = vi.fn();
    deleteExpenseMock.mockRejectedValue(new TypeError('Failed to fetch'));
    render(<ExpensesSection tripId={TRIP_ID} onChanged={onChanged} />);

    await user.click(await screen.findByRole('button', { name: 'Delete Dinner' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Delete expense' }));

    expect(await within(dialog).findByText("Couldn't delete the expense. Please try again.")).toBeTruthy();
    expect(onChanged).not.toHaveBeenCalled();
  });
});

// The People section changes the people through peopleVersion. Only the people list reloads (F4.R5, F4.R8).
describe('F4 Expenses section follows the people list', () => {
  beforeEach(() => {
    listExpensesMock.mockReset();
    addExpenseMock.mockReset();
    listPeopleMock.mockReset();
    listExpensesMock.mockResolvedValue([]);
  });

  afterEach(() => {
    cleanup();
  });

  function sharersGroup() {
    return screen.getByRole('group', { name: 'Shared by' });
  }

  it('F4.AC9 with no people, a peopleVersion change with one person shows the form with that person checked and as a payer', async () => {
    listPeopleMock.mockResolvedValueOnce([]).mockResolvedValueOnce([SAM]);
    const { rerender } = render(<ExpensesSection tripId={TRIP_ID} peopleVersion={0} />);

    expect(await screen.findByText('Add people to this trip before recording an expense.')).toBeTruthy();
    expect(screen.queryByLabelText('Description')).toBeNull();

    rerender(<ExpensesSection tripId={TRIP_ID} peopleVersion={1} />);

    expect(await screen.findByLabelText('Description')).toBeTruthy();
    expect((within(sharersGroup()).getByRole('checkbox', { name: 'Sam' }) as HTMLInputElement).checked).toBe(true);
    expect(within(payerField()).getByRole('option', { name: 'Sam' })).toBeTruthy();
    expect(screen.queryByText('Add people to this trip before recording an expense.')).toBeNull();
    expect(listExpensesMock).toHaveBeenCalledTimes(1);
  });

  it('F4.R5 a removed person is gone from Paid by and the sharer checkboxes, and a removed payer is cleared', async () => {
    const user = userEvent.setup();
    listPeopleMock.mockResolvedValueOnce(THREE_PEOPLE).mockResolvedValueOnce([ALEX, JO]);
    const { rerender } = render(<ExpensesSection tripId={TRIP_ID} peopleVersion={0} />);

    await openForm(user);
    await user.selectOptions(payerField(), '1');
    expect(payerField().value).toBe('1');

    rerender(<ExpensesSection tripId={TRIP_ID} peopleVersion={1} />);

    await waitFor(() => expect(within(sharersGroup()).queryByRole('checkbox', { name: 'Sam' })).toBeNull());
    expect(within(payerField()).queryByRole('option', { name: 'Sam' })).toBeNull();
    expect(within(sharersGroup()).getByRole('checkbox', { name: 'Alex' })).toBeTruthy();
    expect(payerField().value).toBe('');
  });

  it('F4.R5 a removed person who is not the payer leaves the chosen payer in place', async () => {
    const user = userEvent.setup();
    listPeopleMock.mockResolvedValueOnce(THREE_PEOPLE).mockResolvedValueOnce([SAM, ALEX]);
    const { rerender } = render(<ExpensesSection tripId={TRIP_ID} peopleVersion={0} />);

    await openForm(user);
    await user.selectOptions(payerField(), '1');

    rerender(<ExpensesSection tripId={TRIP_ID} peopleVersion={1} />);

    await waitFor(() => expect(within(sharersGroup()).queryByRole('checkbox', { name: 'Jo' })).toBeNull());
    expect(payerField().value).toBe('1');
  });

  it('F4.R5 typed description and amount remain after a peopleVersion change, a new person is checked, and listExpenses is called once', async () => {
    const user = userEvent.setup();
    const LEE: Person = { id: 4, name: 'Lee' };
    listPeopleMock.mockResolvedValueOnce(THREE_PEOPLE).mockResolvedValueOnce([...THREE_PEOPLE, LEE]);
    const { rerender } = render(<ExpensesSection tripId={TRIP_ID} peopleVersion={0} />);

    await openForm(user);
    await user.type(descriptionField(), 'Dinner');
    await user.type(amountField(), '12.50');

    rerender(<ExpensesSection tripId={TRIP_ID} peopleVersion={1} />);

    await waitFor(() =>
      expect((within(sharersGroup()).getByRole('checkbox', { name: 'Lee' }) as HTMLInputElement).checked).toBe(true),
    );
    expect(descriptionField().value).toBe('Dinner');
    expect(amountField().value).toBe('12.50');
    expect(listExpensesMock).toHaveBeenCalledTimes(1);
    expect(listPeopleMock).toHaveBeenCalledTimes(2);
  });
});
