import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { deleteExpense } from '../api/expenses';
import { ApiError } from '../api/client';
import { DeleteExpenseDialog } from './DeleteExpenseDialog';

// The expense API is mocked, so no real network is used.
vi.mock('../api/expenses', () => ({
  deleteExpense: vi.fn(),
}));

const deleteExpenseMock = vi.mocked(deleteExpense);

const TRIP_ID = 7;
const EXPENSE_ID = 10;
const DESCRIPTION = 'Dinner';

describe('F4 delete expense dialog', () => {
  let onCancel: ReturnType<typeof vi.fn>;
  let onDeleted: ReturnType<typeof vi.fn>;
  let onNotFound: ReturnType<typeof vi.fn>;
  let onSessionEnded: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    deleteExpenseMock.mockReset();
    onCancel = vi.fn();
    onDeleted = vi.fn();
    onNotFound = vi.fn();
    onSessionEnded = vi.fn();
  });

  afterEach(() => {
    cleanup();
  });

  function renderDialog() {
    render(
      <DeleteExpenseDialog
        tripId={TRIP_ID}
        expenseId={EXPENSE_ID}
        expenseDescription={DESCRIPTION}
        onCancel={onCancel}
        onDeleted={onDeleted}
        onNotFound={onNotFound}
        onSessionEnded={onSessionEnded}
      />,
    );
    return screen.getByRole('dialog', { name: 'Delete “Dinner”?' });
  }

  it('F4.AC11 the dialog is modal, is labelled by a title that names the expense, and shows the balance warning with Cancel and Delete expense', () => {
    const dialog = renderDialog();

    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(within(dialog).getByRole('heading', { name: 'Delete “Dinner”?' })).toBeTruthy();
    expect(
      within(dialog).getByText('This removes the expense and changes everyone’s balance. This can’t be undone.'),
    ).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: 'Delete expense' })).toBeTruthy();
  });

  it('F4.AC11 focus moves to Cancel when the dialog opens', () => {
    const dialog = renderDialog();

    expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: 'Cancel' }));
  });

  it('F4.AC11 Cancel closes the dialog with onCancel and makes no deleteExpense call', async () => {
    const user = userEvent.setup();
    const dialog = renderDialog();

    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));

    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(deleteExpenseMock).not.toHaveBeenCalled();
  });

  it('F4.AC11 Escape acts as Cancel and makes no deleteExpense call', async () => {
    const user = userEvent.setup();
    renderDialog();

    await user.keyboard('{Escape}');

    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(deleteExpenseMock).not.toHaveBeenCalled();
  });

  it('F4.AC11 Delete expense calls deleteExpense once with the trip and expense IDs, and both buttons are disabled while it runs', async () => {
    const user = userEvent.setup();
    deleteExpenseMock.mockReturnValue(new Promise(() => undefined));
    const dialog = renderDialog();

    await user.click(within(dialog).getByRole('button', { name: 'Delete expense' }));

    expect(deleteExpenseMock).toHaveBeenCalledTimes(1);
    expect(deleteExpenseMock).toHaveBeenCalledWith(TRIP_ID, EXPENSE_ID);
    expect((within(dialog).getByRole('button', { name: 'Cancel' }) as HTMLButtonElement).disabled).toBe(true);
    expect((within(dialog).getByRole('button', { name: 'Delete expense' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('F4.AC11 a successful delete calls onDeleted and does not call onCancel', async () => {
    const user = userEvent.setup();
    deleteExpenseMock.mockResolvedValue('deleted');
    const dialog = renderDialog();

    await user.click(within(dialog).getByRole('button', { name: 'Delete expense' }));

    await waitFor(() => expect(onDeleted).toHaveBeenCalledTimes(1));
    expect(onCancel).not.toHaveBeenCalled();
    expect(onNotFound).not.toHaveBeenCalled();
  });

  it('F4.AC11 a server or network error keeps the dialog open with the message and re-enables both buttons', async () => {
    const user = userEvent.setup();
    deleteExpenseMock.mockRejectedValue(new TypeError('Failed to fetch'));
    const dialog = renderDialog();

    await user.click(within(dialog).getByRole('button', { name: 'Delete expense' }));

    expect(await within(dialog).findByText("Couldn't delete the expense. Please try again.")).toBeTruthy();
    expect(screen.getByRole('dialog')).toBe(dialog);
    expect(onDeleted).not.toHaveBeenCalled();
    expect(onCancel).not.toHaveBeenCalled();
    expect((within(dialog).getByRole('button', { name: 'Cancel' }) as HTMLButtonElement).disabled).toBe(false);
    expect((within(dialog).getByRole('button', { name: 'Delete expense' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('F4.AC11 a 401 during delete calls onSessionEnded and not onDeleted', async () => {
    const user = userEvent.setup();
    deleteExpenseMock.mockRejectedValue(new ApiError(401, 'Log in again.', null, null));
    const dialog = renderDialog();

    await user.click(within(dialog).getByRole('button', { name: 'Delete expense' }));

    await waitFor(() => expect(onSessionEnded).toHaveBeenCalledTimes(1));
    expect(onDeleted).not.toHaveBeenCalled();
  });

  it('F4.AC13 a not-found delete calls onNotFound, not onDeleted, and shows no error in the dialog', async () => {
    const user = userEvent.setup();
    deleteExpenseMock.mockResolvedValue('not-found');
    const dialog = renderDialog();

    await user.click(within(dialog).getByRole('button', { name: 'Delete expense' }));

    await waitFor(() => expect(onNotFound).toHaveBeenCalledTimes(1));
    expect(onDeleted).not.toHaveBeenCalled();
    expect(within(dialog).queryByRole('alert')).toBeNull();
  });
});
