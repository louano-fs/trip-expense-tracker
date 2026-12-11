import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { getTrip, type Trip } from '../api/trips';
import { ApiError } from '../api/client';
import { BalancesSection } from '../components/BalancesSection';
import { DeleteTripDialog } from '../components/DeleteTripDialog';
import { ExpensesSection } from '../components/ExpensesSection';
import { PeopleSection } from '../components/PeopleSection';
import { RequireSession } from '../components/RequireSession';
import { SettleUpSection } from '../components/SettleUpSection';
import { copy } from '../copy';
import { formatCreatedDate } from '../format/date';

// Copy for the trip page (F2.R7, F2.R12). Added in F2.T8 (new copy, for review). Wording from F2-trips.md.
const tripCopy = {
  loading: 'Loading trip…',
  deleteTrip: 'Delete trip',
  backToTrips: 'Back to trips',
  notFoundHeading: 'Trip not found',
  notFoundText: 'It may have been deleted, or the link is wrong.',
} as const;

export interface TripPageProps {
  /** Told whether the browser holds a live session (passed through to RequireSession). */
  onSessionChange?: (live: boolean) => void;
}

// Login check for the trip page (F1.R10). Calls the guarded list route, which answers 200 for a
// live session, so a missing trip (404 from /api/trips/:id) is handled by getTrip, not the gate.
// A 401 keeps the expired notice from RequireSession (F1.AC23). Defined at module level for a stable identity.
function fetchTrip(): Promise<Response> {
  return fetch('/api/trips', { credentials: 'same-origin' });
}

// Trip page for /trips/:id (F2.R7, F2.R12). It sits behind RequireSession, so the trip
// request only starts once the gate has answered with a live session (F2.AC9).
export function TripPage({ onSessionChange }: TripPageProps) {
  const { id = '' } = useParams();
  const load = useCallback(() => fetchTrip(), []);
  return (
    <RequireSession load={load} onSessionChange={onSessionChange}>
      <TripScreen id={id} onSessionChange={onSessionChange} />
    </RequireSession>
  );
}

type TripState =
  | { kind: 'loading' }
  | { kind: 'found'; trip: Trip }
  | { kind: 'not-found' }
  | { kind: 'failed' }
  | { kind: 'ended' };

interface TripScreenProps {
  id: string;
  onSessionChange?: (live: boolean) => void;
}

function TripScreen({ id, onSessionChange }: TripScreenProps) {
  const navigate = useNavigate();
  const [state, setState] = useState<TripState>({ kind: 'loading' });
  const [confirming, setConfirming] = useState(false);
  // Goes up when the People section adds or removes a person, so the Expenses section reloads its people (F4.R5).
  const [peopleVersion, setPeopleVersion] = useState(0);
  // Goes up when the Expenses section adds or deletes an expense, or when Settle up records or deletes a payment,
  // so the Balances section reloads (F5.R8, F6.R4).
  const [expenseVersion, setExpenseVersion] = useState(0);
  const deleteButtonRef = useRef<HTMLButtonElement>(null);
  // Set when the dialog closes without deleting, so focus returns to "Delete trip" (accessibility).
  const returnFocusRef = useRef(false);
  // Keeps the latest callback without re-running the request when its identity changes.
  const onChangeRef = useRef(onSessionChange);
  useEffect(() => {
    onChangeRef.current = onSessionChange;
  });

  useEffect(() => {
    if (!confirming && returnFocusRef.current) {
      returnFocusRef.current = false;
      deleteButtonRef.current?.focus();
    }
  }, [confirming]);

  useEffect(() => {
    let active = true;
    setState({ kind: 'loading' });
    // The API takes a numeric trip ID. A non-numeric ID becomes NaN, which the API answers with 404.
    getTrip(Number(id))
      .then((result) => {
        if (!active) return;
        if (result === 'not-found') {
          setState({ kind: 'not-found' });
          return;
        }
        // A trip must be an object. Anything else is an unexpected response and is shown as a failure.
        if (typeof result !== 'object' || result === null) {
          setState({ kind: 'failed' });
          return;
        }
        setState({ kind: 'found', trip: result });
      })
      .catch((error: unknown) => {
        if (!active) return;
        // A 401 here means the session ended after the gate (F1.R9). Go to Log in (F2.AC9).
        if (error instanceof ApiError && error.status === 401) {
          onChangeRef.current?.(false);
          setState({ kind: 'ended' });
          return;
        }
        setState({ kind: 'failed' });
      });
    return () => {
      active = false;
    };
  }, [id]);

  // The People section reports a 401 (session ended) and a 404 (trip gone) through these. F3 States & errors.
  function endSession() {
    onChangeRef.current?.(false);
    setState({ kind: 'ended' });
  }

  function tripGone() {
    setState({ kind: 'not-found' });
  }

  function peopleChanged() {
    setPeopleVersion((version) => version + 1);
  }

  function expensesChanged() {
    setExpenseVersion((version) => version + 1);
  }

  if (state.kind === 'ended') {
    return <Navigate to="/login" replace />;
  }

  if (state.kind === 'loading') {
    return <p>{tripCopy.loading}</p>;
  }

  if (state.kind === 'failed') {
    return <p role="alert">{copy.genericError}</p>;
  }

  // Not found: nothing else is shown, and no trip data (F2.AC12).
  if (state.kind === 'not-found') {
    return (
      <section>
        <h2>{tripCopy.notFoundHeading}</h2>
        <p>{tripCopy.notFoundText}</p>
        <Link to="/trips">{tripCopy.backToTrips}</Link>
      </section>
    );
  }

  const { trip } = state;

  function closeDialog() {
    returnFocusRef.current = true;
    setConfirming(false);
  }

  return (
    <section>
      <h1>{trip.name}</h1>
      <p>{copy.tripCreated(formatCreatedDate(trip.createdAt))}</p>
      <div id="people">
        <PeopleSection
          tripId={trip.id}
          onSessionEnded={endSession}
          onTripGone={tripGone}
          onPeopleChanged={peopleChanged}
        />
      </div>
      <ExpensesSection
        tripId={trip.id}
        peopleVersion={peopleVersion}
        onSessionEnded={endSession}
        onTripGone={tripGone}
        onChanged={expensesChanged}
      />
      <BalancesSection
        tripId={trip.id}
        refreshKey={expenseVersion}
        peopleVersion={peopleVersion}
        onSessionEnded={endSession}
        onTripGone={tripGone}
      />
      {/* F6.R12: the Settle up section sits below Balances. A mark or delete bumps expenseVersion, so Balances reloads. */}
      <SettleUpSection
        tripId={trip.id}
        refreshKey={expenseVersion}
        peopleVersion={peopleVersion}
        onSessionEnded={endSession}
        onTripGone={tripGone}
        onChanged={expensesChanged}
      />
      <button ref={deleteButtonRef} type="button" onClick={() => setConfirming(true)}>
        {tripCopy.deleteTrip}
      </button>
      <Link to="/trips">{tripCopy.backToTrips}</Link>
      {/* F2.R10: a deleted trip goes to the Trips list with its name for the notice. F2.R12: a missing trip shows not-found. */}
      {confirming && (
        <DeleteTripDialog
          tripId={trip.id}
          tripName={trip.name}
          onCancel={closeDialog}
          onDeleted={() => navigate('/trips', { state: { deletedTripName: trip.name } })}
          onNotFound={() => {
            returnFocusRef.current = false;
            setConfirming(false);
            setState({ kind: 'not-found' });
          }}
        />
      )}
    </section>
  );
}
