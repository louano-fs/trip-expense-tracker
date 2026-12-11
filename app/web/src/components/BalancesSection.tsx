import { useEffect, useRef, useState } from 'react';
import { getBalances, type BalancesResponse } from '../api/balances';
import { listPeople, type Person } from '../api/people';
import { ApiError } from '../api/client';
import { copy } from '../copy';
import { formatBalance, type BalanceDisplay } from '../balances/formatBalance';
import { formatCents } from '../expenses/expenseInput';

type LoadState =
  | { kind: 'loading' }
  | { kind: 'loaded'; balances: BalancesResponse; people: Person[] }
  | { kind: 'failed' };

// The words for a row: "is owed 50.00", "owes 10.00" or "Settled up" (zero shows its 0.00 in a separate span).
function rowLabel(display: BalanceDisplay): string {
  if (display.kind === 'owed') return copy.balanceOwed(display.amount);
  if (display.kind === 'owes') return copy.balanceOwes(display.amount);
  return copy.balanceSettled;
}

export interface BalancesSectionProps {
  /** The trip whose balances are shown. */
  tripId: number;
  /** Called when a request gets 401: the session ended, so the parent goes to Log in (F1.R9). */
  onSessionEnded?: () => void;
  /** Called when a request gets 404 for the trip: the trip is gone, so the parent shows the not-found state. */
  onTripGone?: () => void;
  /** Changes when an expense is added or deleted. A change reloads the balances (F5.R8). */
  refreshKey?: number;
  /** Changes when a person is added or removed. A change reloads the balances (F5.R8). */
  peopleVersion?: number;
}

// Balances section of the trip page (F5.R2, F5.R4, F5.R5, F5.R8, F5.R10). One row per person, in the order
// the server returns them (the order people were added). The total line always reads 0.00 (F5.R4).
// With no people there are no rows and no total, only the message and a link to People (F5.AC9).
// With people but no expenses, a note under the heading says so (F5.AC8).
export function BalancesSection({
  tripId,
  onSessionEnded,
  onTripGone,
  refreshKey = 0,
  peopleVersion = 0,
}: BalancesSectionProps) {
  const [state, setState] = useState<LoadState>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const retryRef = useRef<HTMLButtonElement>(null);
  // The trip, retry, refresh and people values of the last effect run, to tell a refresh from a first load or retry.
  const lastRun = useRef({ tripId, attempt, refreshKey, peopleVersion });

  useEffect(() => {
    let active = true;
    const prev = lastRun.current;
    const isRefresh =
      prev.tripId === tripId &&
      prev.attempt === attempt &&
      (prev.refreshKey !== refreshKey || prev.peopleVersion !== peopleVersion);
    lastRun.current = { tripId, attempt, refreshKey, peopleVersion };
    // F5 States & errors: a refresh keeps the current rows on screen until the new balances arrive.
    // Only a first load, a trip change or "Try again" shows the loading text.
    setState((current) => (isRefresh && current.kind === 'loaded' ? current : { kind: 'loading' }));
    Promise.all([getBalances(tripId), listPeople(tripId)])
      .then(([balances, people]) => {
        if (!active) return;
        // A 404 for the trip: the parent shows the not-found state, and this section shows the failed state.
        if (balances === 'not-found') {
          onTripGone?.();
          setState({ kind: 'failed' });
          return;
        }
        // Both results must have the expected shape. Anything else is shown as a failure, never as balances.
        if (!Array.isArray(balances.balances) || !Array.isArray(people)) {
          setState({ kind: 'failed' });
          return;
        }
        setState({ kind: 'loaded', balances, people });
      })
      .catch((error: unknown) => {
        if (!active) return;
        // A 401 ends the session and a 404 means the trip is gone. Both are handled by the parent.
        if (error instanceof ApiError && error.status === 401) {
          onSessionEnded?.();
          return;
        }
        if (error instanceof ApiError && error.status === 404) {
          onTripGone?.();
        }
        setState({ kind: 'failed' });
      });
    return () => {
      active = false;
    };
  }, [tripId, attempt, refreshKey, peopleVersion]);

  // After a failed load, focus stays on "Try again" so keyboard users can retry.
  useEffect(() => {
    if (state.kind === 'failed') retryRef.current?.focus();
  }, [state.kind]);

  return (
    <section>
      <h2>{copy.balancesHeading}</h2>
      {state.kind === 'loading' && <p>{copy.balancesLoading}</p>}
      {state.kind === 'failed' && (
        <>
          <p role="alert">{copy.balancesLoadFailed}</p>
          <button ref={retryRef} type="button" onClick={() => setAttempt((n) => n + 1)}>
            {copy.tryAgain}
          </button>
        </>
      )}
      {state.kind === 'loaded' && state.people.length === 0 && (
        // F5.AC9: no people, so no rows and no total. The link goes to the People section.
        <>
          <p>{copy.balancesNoPeople}</p>
          <p>
            <a href="#people">{copy.goToPeople}</a>
          </p>
        </>
      )}
      {state.kind === 'loaded' && state.people.length > 0 && (
        <>
          {/* F5.AC8: rows exist but no expense is recorded yet. */}
          {state.balances.expenseCount === 0 && <p>{copy.balancesNoExpenses}</p>}
          <ul>
            {state.balances.balances.map(({ person, balanceCents }) => {
              const display = formatBalance(balanceCents);
              return (
                <li key={person.id}>
                  <span>{person.name}</span> <span>{rowLabel(display)}</span>
                  {display.kind === 'settled' && (
                    <>
                      {' '}
                      <span>{display.amount}</span>
                    </>
                  )}
                </li>
              );
            })}
          </ul>
          {/* F5.R4: the balances add up to exactly zero, so the total always reads 0.00. */}
          <p>
            <span>{copy.balanceTotal}</span> <span>{formatCents(0)}</span>
          </p>
        </>
      )}
    </section>
  );
}
