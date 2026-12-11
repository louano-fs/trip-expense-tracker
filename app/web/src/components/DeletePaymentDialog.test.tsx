import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { deletePayment } from '../api/settleUp';
import { ApiError } from '../api/client';
import { DeletePaymentDialog } from './DeletePaymentDialog';

// The settle-up API is mocked, so no real network is used.
vi.mock('../api/settleUp', () => ({
  getSettleUp: vi.fn(),
  markPaid: vi.fn(),
  deletePayment: vi.fn(),
}));

const deletePaymentMock = vi.mocked(deletePayment);

const TRIP_ID = 7;
const PAYMENT_ID = 9;
const PAYMENT_TEXT = 'Jo paid Sam 40.00';

describe('F6 delete payment dialog', () => {
  let onCancel: ReturnType<typeof vi.fn>;
  let onDeleted: ReturnType<typeof vi.fn>;
  let onNotFound: ReturnType<typeof vi.fn>;
  let onSessionEnded: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    deletePaymentMock.mockReset();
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
      <DeletePaymentDialog
        tripId={TRIP_ID}
        paymentId={PAYMENT_ID}
        paymentText={PAYMENT_TEXT}
        onCancel={onCancel}
        onDeleted={onDeleted}
        onNotFound={onNotFound}
        onSessionEnded={onSessionEnded}
      />,
    );
    return screen.getByRole('dialog', { name: 'Delete this payment?' });
  }

  it('F6.AC7 the dialog is modal, is labelled by its title, names the payment, and shows the warning with Cancel and Delete payment', () => {
    const dialog = renderDialog();

    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(within(dialog).getByRole('heading', { name: 'Delete this payment?' })).toBeTruthy();
    expect(within(dialog).getByText(PAYMENT_TEXT)).toBeTruthy();
    expect(
      within(dialog).getByText('This removes the payment and changes everyone’s balance. This can’t be undone.'),
    ).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: 'Delete payment' })).toBeTruthy();
  });

  it('F6.AC7 focus moves to Cancel when the dialog opens', () => {
    const dialog = renderDialog();

    expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: 'Cancel' }));
  });

  it('F6.AC7 Cancel calls onCancel and makes no deletePayment call', async () => {
    const user = userEvent.setup();
    const dialog = renderDialog();

    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));

    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(deletePaymentMock).not.toHaveBeenCalled();
  });

  it('F6.AC7 Escape acts as Cancel and makes no deletePayment call', async () => {
    const user = userEvent.setup();
    renderDialog();

    await user.keyboard('{Escape}');

    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(deletePaymentMock).not.toHaveBeenCalled();
  });

  it('F6.AC7 Delete payment calls deletePayment once with the trip and payment IDs, and both buttons are disabled while it runs', async () => {
    const user = userEvent.setup();
    deletePaymentMock.mockReturnValue(new Promise(() => undefined));
    const dialog = renderDialog();

    await user.click(within(dialog).getByRole('button', { name: 'Delete payment' }));

    expect(deletePaymentMock).toHaveBeenCalledTimes(1);
    expect(deletePaymentMock).toHaveBeenCalledWith(TRIP_ID, PAYMENT_ID);
    expect((within(dialog).getByRole('button', { name: 'Cancel' }) as HTMLButtonElement).disabled).toBe(true);
    expect((within(dialog).getByRole('button', { name: 'Delete payment' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('F6.AC7 a successful delete calls onDeleted and does not call onCancel', async () => {
    const user = userEvent.setup();
    deletePaymentMock.mockResolvedValue('deleted');
    const dialog = renderDialog();

    await user.click(within(dialog).getByRole('button', { name: 'Delete payment' }));

    await waitFor(() => expect(onDeleted).toHaveBeenCalledTimes(1));
    expect(onCancel).not.toHaveBeenCalled();
    expect(onNotFound).not.toHaveBeenCalled();
  });

  it('F6.AC7 a server or network error keeps the dialog open with the message and re-enables both buttons', async () => {
    const user = userEvent.setup();
    deletePaymentMock.mockRejectedValue(new TypeError('Failed to fetch'));
    const dialog = renderDialog();

    await user.click(within(dialog).getByRole('button', { name: 'Delete payment' }));

    expect(await within(dialog).findByText("Couldn't delete the payment. Please try again.")).toBeTruthy();
    expect(screen.getByRole('dialog')).toBe(dialog);
    expect(onDeleted).not.toHaveBeenCalled();
    expect(onCancel).not.toHaveBeenCalled();
    expect((within(dialog).getByRole('button', { name: 'Cancel' }) as HTMLButtonElement).disabled).toBe(false);
    expect((within(dialog).getByRole('button', { name: 'Delete payment' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('F6.AC7 a 401 during delete calls onSessionEnded and not onDeleted', async () => {
    const user = userEvent.setup();
    deletePaymentMock.mockRejectedValue(new ApiError(401, 'Log in again.', null, null));
    const dialog = renderDialog();

    await user.click(within(dialog).getByRole('button', { name: 'Delete payment' }));

    await waitFor(() => expect(onSessionEnded).toHaveBeenCalledTimes(1));
    expect(onDeleted).not.toHaveBeenCalled();
  });

  it('F6.AC7 a payment already gone (404) calls onNotFound, not onDeleted, and shows no error in the dialog', async () => {
    const user = userEvent.setup();
    deletePaymentMock.mockResolvedValue('not-found');
    const dialog = renderDialog();

    await user.click(within(dialog).getByRole('button', { name: 'Delete payment' }));

    await waitFor(() => expect(onNotFound).toHaveBeenCalledTimes(1));
    expect(onDeleted).not.toHaveBeenCalled();
    expect(within(dialog).queryByRole('alert')).toBeNull();
  });
});
