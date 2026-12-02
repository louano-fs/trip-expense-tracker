import { useEffect, useRef, useState, type FormEvent } from 'react';
import { addPerson, listPeople, type Person } from '../api/people';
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
}

// People section of the trip page (F3.R1 to F3.R4). The list shows people in the order the
// server returns them (F3.R4), and the add form checks the name for instant feedback
// (F3.R2). The server checks it again and its 409 for a duplicate shows under the field
// (F3.R3). A guard ref stops a second request while one is running (double click).
export function PeopleSection({ tripId }: PeopleSectionProps) {
  const [state, setState] = useState<ListState>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const retryRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const inFlight = useRef(false);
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
    setState({ kind: 'loading' });
    listPeople(tripId)
      .then((people) => {
        if (!active) return;
        // The list must be an array. Anything else is an unexpected response and is shown as a failure.
        if (!Array.isArray(people)) {
          setState({ kind: 'failed' });
          return;
        }
        setState({ kind: 'loaded', people });
      })
      .catch(() => {
        if (!active) return;
        setState({ kind: 'failed' });
      });
    return () => {
      active = false;
    };
  }, [tripId, attempt]);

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
        return;
      }
      // F3.AC4: the server's message shows under the field, and the typed name is kept.
      setNameError(result.message);
      inputRef.current?.focus();
    } catch {
      // Network or server error. The typed name is kept.
      setFormError(copy.genericError);
      inputRef.current?.focus();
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
            />
          )}
        </>
      )}
    </section>
  );
}
