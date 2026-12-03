import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { removePerson, type RemovePersonResult } from '../api/people';
import { ApiError } from '../api/client';

// Copy for the remove person dialog (F3.R5, F3.R6). Added in F3.T7 (new copy, for review).
// copy.ts is outside this task's file list, so the strings are kept here.
// Wording from docs/specs/features/F3-people.md "States & errors".
const removeCopy = {
  title: (name: string) => `Remove ${name}?`,
  text: (name: string) => `${name} will be taken off this trip.`,
  inUse: (name: string) => `${name} is in an expense or payment, so they can't be removed.`,
  failed: (name: string) => `Couldn't remove ${name}. Please try again.`,
  cancel: 'Cancel',
  confirm: 'Remove',
} as const;

export interface RemovePersonDialogProps {
  tripId: number;
  personId: number;
  personName: string;
  /** Called on Cancel or Escape. The parent closes the dialog. No remove request is made. */
  onCancel: () => void;
  /** Called after the person is removed. The parent closes the dialog and updates the list (F3.AC7). */
  onRemoved: () => void;
  /** Called when the person is already gone from the trip (F3 States). The parent closes the dialog, refreshes the list and shows the notice. */
  onNotFound: () => void;
  /** Called when the request gets 401: the session ended, so the parent goes to Log in (F2.AC9). */
  onSessionEnded?: () => void;
}

// Confirmation dialog for removing a person from a trip (F3.R5, F3.R6, F3.AC7, F3.AC8, F3.AC9).
// It is modal: focus starts on Cancel, Tab moves only between the buttons, and Escape acts as
// Cancel. While the remove request runs both buttons are disabled, so a second request cannot
// start. If the person is in an expense or payment, the text says so and only Cancel is shown.
export function RemovePersonDialog({
  tripId,
  personId,
  personName,
  onCancel,
  onRemoved,
  onNotFound,
  onSessionEnded,
}: RemovePersonDialogProps) {
  const titleId = useId();
  const cancelRef = useRef<HTMLButtonElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const inFlight = useRef(false);
  const [busy, setBusy] = useState(false);
  const [inUse, setInUse] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Focus moves to Cancel when the dialog opens (accessibility).
  useEffect(() => {
    cancelRef.current?.focus();
  }, []);

  // When the Remove button goes away (person in use), focus moves to Cancel so it is not lost.
  useEffect(() => {
    if (inUse) cancelRef.current?.focus();
  }, [inUse]);

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') {
      event.preventDefault();
      // Escape is ignored while the request runs, because the buttons are disabled then.
      if (!inFlight.current) onCancel();
      return;
    }
    if (event.key === 'Tab') {
      // Tab and Shift+Tab move between the buttons in the dialog. With only Cancel, focus stays on it.
      event.preventDefault();
      if (inUse) {
        cancelRef.current?.focus();
        return;
      }
      const next = document.activeElement === cancelRef.current ? confirmRef.current : cancelRef.current;
      next?.focus();
    }
  }

  async function handleRemove() {
    // The guard ref stops a second request while one is running (F3.AC7).
    if (inFlight.current) return;
    inFlight.current = true;
    setError(null);
    setBusy(true);

    let result: RemovePersonResult;
    try {
      result = await removePerson(tripId, personId);
    } catch (error: unknown) {
      // The session ended: the parent goes to Log in (F2.AC9).
      if (error instanceof ApiError && error.status === 401) {
        onSessionEnded?.();
        return;
      }
      // Server or network error (F3 States & errors). The person stays listed, and the dialog stays open.
      inFlight.current = false;
      setBusy(false);
      setError(removeCopy.failed(personName));
      confirmRef.current?.focus();
      return;
    }

    if (result === 'removed') {
      onRemoved();
      return;
    }
    if (result === 'not-found') {
      onNotFound();
      return;
    }
    // In use (F3.AC8): the server refused the removal, so nothing changed. Only Cancel is shown.
    inFlight.current = false;
    setBusy(false);
    setInUse(true);
  }

  return (
    <div role="dialog" aria-modal="true" aria-labelledby={titleId} onKeyDown={handleKeyDown}>
      <h2 id={titleId}>{removeCopy.title(personName)}</h2>
      <p>{inUse ? removeCopy.inUse(personName) : removeCopy.text(personName)}</p>
      {error !== null && <p role="alert">{error}</p>}
      <button ref={cancelRef} type="button" onClick={onCancel} disabled={busy}>
        {removeCopy.cancel}
      </button>
      {!inUse && (
        <button ref={confirmRef} type="button" onClick={() => void handleRemove()} disabled={busy}>
          {removeCopy.confirm}
        </button>
      )}
    </div>
  );
}
