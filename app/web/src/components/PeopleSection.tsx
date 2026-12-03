import { useEffect, useRef, useState, type FormEvent } from 'react';
import { addPerson, listPeople, type Person } from '../api/people';
import { ApiError } from '../api/client';
import { copy } from '../copy';
import { checkPersonName } from '../people/personName';
import { RemovePersonDialog } from './RemovePersonDialog';

type ListState =
  | { kind: 'loading' }
  | { kind: 'loaded'; people: Person[] }
  | { kind: 'failed' };

// Notices after a remove (F3.R5, F3 States & errors). Added in F3.T7 (new copy, for review).
// copy.ts is outside this task's file list, so the strings are kept here.
const removedNotice = (name: string) => `${name} removed from the trip.`;
const goneNotice = (name: string) => `${name} is no longer on this trip.`;

export interface PeopleSectionProps {
  /** The trip whose people are shown and added to. */
  tripId: number;
  /** Called when a people request gets 401: the session ended, so the parent goes to Log in (F1.R9, F2.AC9). */
  onSessionEnded?: () => void;
  /** Called when a people request gets 404 for the trip: the trip is gone, so the parent shows the F2 not-found state (F3 States). */
  onTripGone?: () => void;
  /** Called after a person is added or removed, and when the list reloads after its first load (F4.R5, F4.R8). */
  onPeopleChanged?: () => void;
}

// People section of the trip page (F3.R1 to F3.R4). The list shows people in the order the
// server returns them (F3.R4), and the add form checks the name for instant feedback
// (F3.R2). The server checks it again and its 409 for a duplicate shows under the field
// (F3.R3). A guard ref stops a second request while one is running (double click).
export function PeopleSection({ tripId, onSessionEnded, onTripGone, onPeopleChanged }: PeopleSectionProps) {
  const [state, setState] = useState<ListState>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const retryRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const inFlight = useRef(false);
  // Set after the first successful load. A later load is a reload, so the parent is told (F4.R8).
  const loadedOnce = useRef(false);
  // The latest callback, read when a load finishes, so the load does not re-run when it changes.
  const onPeopleChangedRef = useRef(onPeopleChanged);
  useEffect(() => {
    onPeopleChangedRef.current = onPeopleChanged;
  });
  const [name, setName] = useState('');
  const [nameError, setNameError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // The person whose remove dialog is open, or null when no dialog is open.
  const [removing, setRemoving] = useState<Person | null>(null);
  // The status notice after a remove ("removed" or "no longer on this trip").
  const [notice, setNotice] = useState<string | null>(null);
  // The Remove button of each row, so focus can return to it when the dialog closes (F3 accessibility).
  const removeButtons = useRef<Map<number, HTMLButtonElement>>(new Map());

  useEffect(() => {
    let active = true;
    // A load that starts after a successful one is a reload (F4.R8), so the parent is told when it finishes.
    const isReload = loadedOnce.current;
    setState({ kind: 'loading' });
    listPeople(tripId)
      .then((people) => {
        if (!active) return;
        // The list must be an array. Anything else is an unexpected response and is shown as a failure.
        if (!Array.isArray(people)) {
          setState({ kind: 'failed' });
          return;
        }
        loadedOnce.current = true;
        setState({ kind: 'loaded', people });
        if (isReload) onPeopleChangedRef.current?.();
      })
      .catch((error: unknown) => {
        if (!active) return;
        if (handleRequestError(error)) return;
        setState({ kind: 'failed' });
      });
    return () => {
      active = false;
    };
  }, [tripId, attempt]);

  // A 401 ends the session and a 404 means the trip is gone. Both are handled by the parent, so the
  // section shows nothing of its own for them. Returns true when the error was one of those two.
  function handleRequestError(error: unknown): boolean {
    if (!(error instanceof ApiError)) return false;
    if (error.status === 401) {
      onSessionEnded?.();
      return true;
    }
    if (error.status === 404) {
      onTripGone?.();
      return true;
    }
    return false;
  }

  // After a failed load, focus stays on "Try again" so keyboard users can retry.
  useEffect(() => {
    if (state.kind === 'failed') retryRef.current?.focus();
  }, [state.kind]);

  // An empty list shows the empty state with the name field focused (F3.AC6).
  const isEmpty = state.kind === 'loaded' && state.people.length === 0;
  useEffect(() => {
    if (isEmpty) inputRef.current?.focus();
  }, [isEmpty]);

  function openRemove(person: Person) {
    setNotice(null);
    setRemoving(person);
  }

  // Closing without removing returns focus to that person's Remove button (F3 accessibility).
  function closeRemove() {
    const person = removing;
    setRemoving(null);
    if (person !== null) removeButtons.current.get(person.id)?.focus();
  }

  // F3.AC7: the dialog closes, the person leaves the list, and the notice names them.
  function handleRemoved(person: Person) {
    setRemoving(null);
    setState((current) =>
      current.kind === 'loaded'
        ? { kind: 'loaded', people: current.people.filter((p) => p.id !== person.id) }
        : current,
    );
    setNotice(removedNotice(person.name));
    onPeopleChanged?.();
  }

  // F3 States & errors: the person is already gone, so the dialog closes, the list refreshes and the notice says so.
  function handleNotFound(person: Person) {
    setRemoving(null);
    setNotice(goneNotice(person.name));
    setAttempt((n) => n + 1);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current) return;

    setFormError(null);
    const checked = checkPersonName(name);
    if (!checked.ok) {
      setNameError(checked.message);
      inputRef.current?.focus();
      return;
    }
    setNameError(null);

    inFlight.current = true;
    setBusy(true);
    try {
      const result = await addPerson(tripId, checked.name);
      if (result.ok) {
        // F3.AC1: the new person goes at the end of the list, and the field clears.
        setName('');
        setState((current) =>
          current.kind === 'loaded'
            ? { kind: 'loaded', people: [...current.people, result.person] }
            : current,
        );
        inputRef.current?.focus();
        onPeopleChanged?.();
        return;
      }
      // F3.AC4: the server's message shows under the field, and the typed name is kept.
      setNameError(result.message);
      inputRef.current?.focus();
    } catch (error: unknown) {
      // 401 and 404 go to the parent (F2.AC9, F2.AC12). Other errors are a network or server error, and the typed name is kept.
      if (!handleRequestError(error)) {
        setFormError(copy.genericError);
        inputRef.current?.focus();
      }
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return (
    <section>
      <h2>{copy.peopleHeading}</h2>
      {notice !== null && <p role="status">{notice}</p>}
      {state.kind === 'loading' && <p>{copy.peopleLoading}</p>}
      {state.kind === 'failed' && (
        <>
          <p role="alert">{copy.peopleLoadFailed}</p>
          <button ref={retryRef} type="button" onClick={() => setAttempt((n) => n + 1)}>
            {copy.tryAgain}
          </button>
        </>
      )}
      {state.kind === 'loaded' && (
        <>
          <form onSubmit={handleSubmit} noValidate>
            {formError !== null && <p role="alert">{formError}</p>}
            <div>
              <label htmlFor="person-name">{copy.personNameLabel}</label>
              <input
                id="person-name"
                ref={inputRef}
                type="text"
                value={name}
                onChange={(event) => setName(event.target.value)}
                aria-invalid={nameError !== null}
                aria-describedby={nameError !== null ? 'person-name-error' : undefined}
              />
              {nameError !== null && <p id="person-name-error">{nameError}</p>}
            </div>
            <button type="submit" disabled={busy}>
              {busy ? copy.addPersonBusy : copy.addPerson}
            </button>
          </form>
          {state.people.length === 0 ? (
            <p>{copy.peopleEmpty}</p>
          ) : (
            <ul>
              {state.people.map((person) => (
                <li key={person.id}>
                  <span>{person.name}</span>{' '}
                  <button
                    type="button"
                    aria-label={copy.removePersonLabel(person.name)}
                    onClick={() => openRemove(person)}
                    ref={(element) => {
                      if (element) removeButtons.current.set(person.id, element);
                      else removeButtons.current.delete(person.id);
                    }}
                  >
                    {copy.remove}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {removing !== null && (
            <RemovePersonDialog
              tripId={tripId}
              personId={removing.id}
              personName={removing.name}
              onCancel={closeRemove}
              onRemoved={() => handleRemoved(removing)}
              onNotFound={() => handleNotFound(removing)}
              onSessionEnded={() => onSessionEnded?.()}
            />
          )}
        </>
      )}
    </section>
  );
}
