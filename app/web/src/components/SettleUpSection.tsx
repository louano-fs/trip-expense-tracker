import { useEffect, useRef, useState } from 'react';
import {
  getSettleUp,
  markPaid,
  type MarkPaidInput,
  type SuggestedPayment,
} from '../api/settleUp';
import { listPeople, type Person } from '../api/people';
import { ApiError } from '../api/client';
import { copy } from '../copy';
import { formatSuggestion } from '../settle-up/formatSuggestion';
import { formatCents } from '../expenses/expenseInput';

type LoadState =
  | { kind: 'loading' }
  | { kind: 'loaded'; suggested: SuggestedPayment[]; people: Person[] }
  | { kind: 'failed' };

// The message under the list after a mark: an error (alert) or the success notice (status).
type MarkMessage = { kind: 'error' | 'notice'; text: string } | null;

// Identifies one suggested row. Two rows with the same payer, receiver and amount are the same suggestion.
function rowKey(row: SuggestedPayment): string {
  return `${row.payer.id}:${row.receiver.id}:${row.amountCents}`;
}

export interface SettleUpSectionProps {
  /** The trip whose suggestions are shown. */
  tripId: number;
  /** Called when a request gets 401: the session ended, so the parent goes to Log in (F1.R9). */
  onSessionEnded?: () => void;
  /** Called when a request gets 404 for the trip: the trip is gone, so the parent shows the not-found state. */
  onTripGone?: () => void;
  /** Called after a mark is saved, so the parent can refresh Balances (F6.R4). */
  onChanged?: () => void;
  /** Changes when an expense is added or deleted. A change reloads the suggestions and payments. */
  refreshKey?: number;
  /** Changes when a person is added or removed. A change reloads the suggestions and payments. */
  peopleVersion?: number;
}

// Settle up section of the trip page (F6.R4, F6.R6, F6.R12). One row per suggested payment, in the order
// the server returns them, each with a "Mark as paid" button for that payment. With no suggestions it shows
// "Everyone is settled up." With no people there are no rows, only the message and a link to People.
export function SettleUpSection({
  tripId,
  onSessionEnded,
  onTripGone,
  onChanged,
  refreshKey = 0,
  peopleVersion = 0,
}: SettleUpSectionProps) {
  const [state, setState] = useState<LoadState>({ kind: 'loading' });
  // Bumped by "Try again" and after a mark, so the lists load again.
  const [reloadCount, setReloadCount] = useState(0);
  const [message, setMessage] = useState<MarkMessage>(null);
  // Rows whose mark is being saved. Their buttons are disabled (busy state, F6 States & errors).
  const [busyKeys, setBusyKeys] = useState<readonly string[]>([]);
  // Keys of marks in flight. A ref, so a second click before the re-render is ignored too.
  const inFlight = useRef(new Set<string>());
  const retryRef = useRef<HTMLButtonElement>(null);
  // The trip, reload, refresh and people values of the last effect run, to tell a refresh from a first load.
  const lastRun = useRef({ tripId, reloadCount, refreshKey, peopleVersion });

  useEffect(() => {
    let active = true;
    const prev = lastRun.current;
    const isRefresh =
      prev.tripId === tripId &&
      (prev.reloadCount !== reloadCount || prev.refreshKey !== refreshKey || prev.peopleVersion !== peopleVersion);
    lastRun.current = { tripId, reloadCount, refreshKey, peopleVersion };
    // A refresh keeps the current rows on screen until the new data arrives. A first load, a trip change or
    // "Try again" shows the loading text.
    setState((current) => (isRefresh && current.kind === 'loaded' ? current : { kind: 'loading' }));
    Promise.all([getSettleUp(tripId), listPeople(tripId)])
      .then(([result, people]) => {
        if (!active) return;
        if (result === 'not-found') {
          onTripGone?.();
          setState({ kind: 'failed' });
          return;
        }
        // Both results must have the expected shape. Anything else is shown as a failure, never as suggestions.
        if (!Array.isArray(result.suggested) || !Array.isArray(people)) {
          setState({ kind: 'failed' });
          return;
        }
        setState({ kind: 'loaded', suggested: result.suggested, people });
      })
      .catch((error: unknown) => {
        if (!active) return;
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
  }, [tripId, reloadCount, refreshKey, peopleVersion]);

  // After a failed load, focus stays on "Try again" so keyboard users can retry.
  useEffect(() => {
    if (state.kind === 'failed') retryRef.current?.focus();
  }, [state.kind]);

  function reload() {
    setReloadCount((n) => n + 1);
  }

  async function handleMark(row: SuggestedPayment) {
    const key = rowKey(row);
    // A second click on the same suggestion while its mark is saving sends no second request (F6 States & errors).
    if (inFlight.current.has(key)) return;
    inFlight.current.add(key);
    setBusyKeys((keys) => [...keys, key]);
    setMessage(null);
    const input: MarkPaidInput = {
      payerId: row.payer.id,
      receiverId: row.receiver.id,
      amountCents: row.amountCents,
    };
    try {
      const result = await markPaid(tripId, input);
      if (result.kind === 'saved') {
        setMessage({
          kind: 'notice',
          text: copy.markPaidNotice(row.payer.name, row.receiver.name, formatCents(row.amountCents)),
        });
        reload();
        onChanged?.();
      } else if (result.kind === 'suggestion-changed') {
        // F6.R6 and F6.AC5: nothing was recorded, so show the message and refetch the list.
        setMessage({ kind: 'error', text: copy.markPaidSuggestionChanged });
        reload();
      } else if (result.kind === 'invalid') {
        setMessage({ kind: 'error', text: copy.markPaidPersonGone });
        reload();
      } else {
        // The trip is gone: the parent shows the not-found state.
        onTripGone?.();
      }
    } catch (error: unknown) {
      if (error instanceof ApiError && error.status === 401) {
        onSessionEnded?.();
        return;
      }
      // Server or network error: the suggestion stays on screen.
      setMessage({ kind: 'error', text: copy.genericError });
    } finally {
      inFlight.current.delete(key);
      setBusyKeys((keys) => keys.filter((k) => k !== key));
    }
  }

  return (
    <section>
      <h2>{copy.settleUpHeading}</h2>
      {state.kind === 'loading' && <p>{copy.settleUpLoading}</p>}
      {state.kind === 'failed' && (
        <>
          <p role="alert">{copy.settleUpLoadFailed}</p>
          <button ref={retryRef} type="button" onClick={reload}>
            {copy.tryAgain}
          </button>
        </>
      )}
      {state.kind === 'loaded' && state.people.length === 0 && (
        // No people, so no suggestions and no mark actions. The link goes to the People section.
        <>
          <p>{copy.settleUpNoPeople}</p>
          <p>
            <a href="#people">{copy.goToPeople}</a>
          </p>
        </>
      )}
      {state.kind === 'loaded' && state.people.length > 0 && (
        <>
          {message && <p role={message.kind === 'error' ? 'alert' : 'status'}>{message.text}</p>}
          {state.suggested.length === 0 ? (
            <p>{copy.settleUpEveryoneSettled}</p>
          ) : (
            <ul>
              {state.suggested.map((row) => {
                const key = rowKey(row);
                const text = formatSuggestion(row);
                const busy = busyKeys.includes(key);
                return (
                  <li key={key}>
                    <span>{text}</span>{' '}
                    <button
                      type="button"
                      aria-label={copy.markPaidLabel(text)}
                      aria-busy={busy}
                      disabled={busy}
                      onClick={() => void handleMark(row)}
                    >
                      {copy.markPaid}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
