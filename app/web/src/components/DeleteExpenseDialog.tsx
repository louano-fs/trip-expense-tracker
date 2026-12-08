import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { deleteExpense, type DeleteExpenseResult } from '../api/expenses';
import { ApiError } from '../api/client';

// Copy for the delete expense dialog (F4.R10). Added in F4.T7 (new copy, for review).
// copy.ts is outside this task's file list, so the strings are kept here.
// Wording from docs/specs/features/F4-expenses.md "States & errors".
const deleteCopy = {
  title: (description: string) => `Delete “${description}”?`,
  text: 'This removes the expense and changes everyone’s balance. This can’t be undone.',
  failed: "Couldn't delete the expense. Please try again.",
  cancel: 'Cancel',
  confirm: 'Delete expense',
} as const;

export interface DeleteExpenseDialogProps {
  tripId: number;
  expenseId: number;
  /** The expense's description, named in the title (F4.AC11). */
  expenseDescription: string;
  /** Called on Cancel or Escape. The parent closes the dialog. No delete request is made. */
  onCancel: () => void;
  /** Called after the expense is deleted. The parent closes the dialog, removes the row and shows the notice. */
  onDeleted: () => void;
  /** Called when the expense is already gone from the trip (F4 States & errors). The parent closes the dialog, refreshes the list and shows the notice. */
  onNotFound: () => void;
  /** Called when the request gets 401: the session ended, so the parent goes to Log in (F2.AC9). */
  onSessionEnded?: () => void;
}

// Confirmation dialog for deleting an expense (F4.R10, F4.AC11). It is modal: focus starts on
// Cancel, Tab moves only between the two buttons, and Escape acts as Cancel. While the delete
// request runs both buttons are disabled, so a second request cannot start.
export function DeleteExpenseDialog({
  tripId,
  expenseId,
  expenseDescription,
  onCancel,
  onDeleted,
  onNotFound,
  onSessionEnded,
}: DeleteExpenseDialogProps) {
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

    let result: DeleteExpenseResult;
    try {
      result = await deleteExpense(tripId, expenseId);
    } catch (caught: unknown) {
      // The session ended: the parent goes to Log in (F2.AC9).
      if (caught instanceof ApiError && caught.status === 401) {
        onSessionEnded?.();
        return;
      }
      // Server or network error. The expense stays listed and the dialog stays open (F4 States & errors).
      inFlight.current = false;
      setBusy(false);
      setError(deleteCopy.failed);
      confirmRef.current?.focus();
      return;
    }

    inFlight.current = false;
    setBusy(false);
    if (result === 'deleted') {
      onDeleted();
      return;
    }
    // Already gone (F4 States & errors): the parent refreshes the list and shows the notice.
    onNotFound();
  }

  return (
    <div role="dialog" aria-modal="true" aria-labelledby={titleId} onKeyDown={handleKeyDown}>
      <h2 id={titleId}>{deleteCopy.title(expenseDescription)}</h2>
      <p>{deleteCopy.text}</p>
      {error !== null && <p role="alert">{error}</p>}
      <button ref={cancelRef} type="button" onClick={onCancel} disabled={busy}>
        {deleteCopy.cancel}
      </button>
      <button ref={confirmRef} type="button" onClick={() => void handleDelete()} disabled={busy}>
        {deleteCopy.confirm}
      </button>
    </div>
  );
}
