import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { deletePayment, type DeletePaymentResult } from '../api/settleUp';
import { ApiError } from '../api/client';
import { copy } from '../copy';

export interface DeletePaymentDialogProps {
  tripId: number;
  paymentId: number;
  /** The payment's row text, for example "Jo paid Sam 40.00", so the dialog names the payment (F6.R9). */
  paymentText: string;
  /** Called on Cancel or Escape. The parent closes the dialog. No delete request is made. */
  onCancel: () => void;
  /** Called after the payment is deleted. The parent closes the dialog, refreshes and shows the notice. */
  onDeleted: () => void;
  /** Called when the payment is already gone from the trip (F6 States & errors). The parent closes the dialog, refreshes and shows the notice. */
  onNotFound: () => void;
  /** Called when the request gets 401: the session ended, so the parent goes to Log in (F1.R9). */
  onSessionEnded?: () => void;
}

// Confirmation dialog for deleting a recorded payment (F6.R9, F6.AC7). It is modal: focus starts on
// Cancel, Tab moves only between the two buttons, and Escape acts as Cancel. While the delete request
// runs both buttons are disabled, so a second request cannot start.
export function DeletePaymentDialog({
  tripId,
  paymentId,
  paymentText,
  onCancel,
  onDeleted,
  onNotFound,
  onSessionEnded,
}: DeletePaymentDialogProps) {
  const titleId = useId();
  const cancelRef = useRef<HTMLButtonElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  // The guard ref stops a second request while one is running (double click).
  const inFlight = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Focus moves to Cancel when the dialog opens (accessibility).
  useEffect(() => {
    cancelRef.current?.focus();
  }, []);

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') {
      event.preventDefault();
      // Escape is ignored while the request runs, because the buttons are disabled then.
      if (!inFlight.current) onCancel();
      return;
    }
    if (event.key === 'Tab') {
      // Tab and Shift+Tab move between the two buttons in the dialog.
      event.preventDefault();
      const next = document.activeElement === cancelRef.current ? confirmRef.current : cancelRef.current;
      next?.focus();
    }
  }

  async function handleDelete() {
    if (inFlight.current) return;
    inFlight.current = true;
    setError(null);
    setBusy(true);

    let result: DeletePaymentResult;
    try {
      result = await deletePayment(tripId, paymentId);
    } catch (caught: unknown) {
      inFlight.current = false;
      setBusy(false);
      // The session ended: the parent goes to Log in (F1.R9).
      if (caught instanceof ApiError && caught.status === 401) {
        onSessionEnded?.();
        return;
      }
      // Server or network error. The payment stays listed and the dialog stays open (F6 States & errors).
      setError(copy.deletePaymentFailed);
      return;
    }

    inFlight.current = false;
    setBusy(false);
    if (result === 'deleted') {
      onDeleted();
      return;
    }
    // Already gone (F6 States & errors): the parent closes the dialog, refreshes and shows the notice.
    onNotFound();
  }

  return (
    <div role="dialog" aria-modal="true" aria-labelledby={titleId} onKeyDown={handleKeyDown}>
      <h2 id={titleId}>{copy.deletePaymentTitle}</h2>
      <p>{paymentText}</p>
      <p>{copy.deletePaymentText}</p>
      {error !== null && <p role="alert">{error}</p>}
      <button ref={cancelRef} type="button" onClick={onCancel} disabled={busy}>
        {copy.cancel}
      </button>
      <button ref={confirmRef} type="button" onClick={() => void handleDelete()} disabled={busy}>
        {copy.deletePaymentConfirm}
      </button>
    </div>
  );
}
