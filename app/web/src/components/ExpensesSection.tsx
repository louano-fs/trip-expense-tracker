import { useEffect, useRef, useState, type FormEvent } from 'react';
import { addExpense, listExpenses, type Expense, type ExpenseField } from '../api/expenses';
import { listPeople, type Person } from '../api/people';
import { ApiError } from '../api/client';
import { copy } from '../copy';
import { checkAmount, checkDescription, checkSharers, formatCents } from '../expenses/expenseInput';
import { DeleteExpenseDialog } from './DeleteExpenseDialog';

// Notices after a delete (F4 States & errors). Added in F4.T7 (new copy, for review).
// copy.ts is outside this task's file list, so the strings are kept here.
const deletedNotice = (description: string) => `“${description}” deleted.`;
const goneNotice = (description: string) => `“${description}” is no longer on this trip.`;

type ListState =
  | { kind: 'loading' }
  | { kind: 'loaded'; expenses: Expense[]; people: Person[] }
  | { kind: 'failed' };

// Errors shown under each field of the add form (F4 States & errors).
type FormField = 'description' | 'amount' | 'payer' | 'sharers';
type FormErrors = Partial<Record<FormField, string>>;

// The API names the field of a 400 response; the form shows it under the matching field.
function formFieldFor(field: ExpenseField): FormField {
  switch (field) {
    case 'description':
      return 'description';
    case 'amount':
      return 'amount';
    case 'payerId':
      return 'payer';
    case 'participantIds':
      return 'sharers';
  }
}

// After the people list changes: the sharers keep their choice, a new person is checked, and a person
// who left is dropped (F4.R5). Pure, so the rule can be read on its own.
function sharersAfterPeople(previousIds: number[], nextIds: number[], sharerIds: number[]): number[] {
  const added = nextIds.filter((id) => !previousIds.includes(id));
  return [...sharerIds.filter((id) => nextIds.includes(id)), ...added];
}

// A payer who is no longer on the trip is cleared, so no one is chosen (F4.R5).
function payerAfterPeople(nextIds: number[], payerId: string): string {
  return payerId !== '' && nextIds.includes(Number(payerId)) ? payerId : '';
}

export interface ExpensesSectionProps {
  /** The trip whose expenses are shown and added to. */
  tripId: number;
  /** Changes when the People section adds or removes a person. A change reloads only the people list (F4.R5, F4.R8). */
  peopleVersion?: number;
  /** Called when a request gets 401: the session ended, so the parent goes to Log in (F1.R9). */
  onSessionEnded?: () => void;
  /** Called when a request gets 404 for the trip: the trip is gone, so the parent shows the not-found state. */
  onTripGone?: () => void;
  /** Called after an expense is added or deleted successfully, so the parent can refresh the balances (F5.R8). */
  onChanged?: () => void;
}

// Expenses section of the trip page (F4.R1, F4.R8, F4.R9). The list shows expenses in the order the
// server returns them, newest first. The add form checks each field for instant feedback (F4.R2 to
// F4.R5), and the server checks again. A guard ref stops a second request while one is running
// (double click). Deleting goes through a confirmation dialog (F4.R10, F4.AC11, F4.AC13).
export function ExpensesSection({ tripId, peopleVersion = 0, onSessionEnded, onTripGone, onChanged }: ExpensesSectionProps) {
  const [state, setState] = useState<ListState>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  // The people version the section last loaded for. A different value means the People section changed.
  const loadedPeopleVersion = useRef(peopleVersion);
  // The person IDs the form was last built against, to tell new people from ones already known.
  const knownPersonIds = useRef<number[]>([]);
  const retryRef = useRef<HTMLButtonElement>(null);
  const openRef = useRef<HTMLButtonElement>(null);
  const descriptionRef = useRef<HTMLInputElement>(null);
  const amountRef = useRef<HTMLInputElement>(null);
  const payerRef = useRef<HTMLSelectElement>(null);
  const sharersRef = useRef<HTMLFieldSetElement>(null);
  const inFlight = useRef(false);
  // Set when the form closes, so focus returns to the "Add expense" button (accessibility).
  const returnFocusRef = useRef(false);

  const [formOpen, setFormOpen] = useState(false);
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  // The payer's ID as the select holds it; '' means no one is chosen (F4.R4, no default).
  const [payerId, setPayerId] = useState('');
  // The IDs of the people who share the expense. All are checked when the form opens (F4.R5).
  const [sharerIds, setSharerIds] = useState<number[]>([]);
  const [errors, setErrors] = useState<FormErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // The status notice after a valid add (F4 States & errors).
  const [notice, setNotice] = useState<string | null>(null);
  // The expense whose delete dialog is open, or null when no dialog is open.
  const [deleting, setDeleting] = useState<Expense | null>(null);
  // The Delete button of each row, so focus can return to it when the dialog closes (accessibility).
  const deleteButtons = useRef<Map<number, HTMLButtonElement>>(new Map());

  useEffect(() => {
    let active = true;
    setState({ kind: 'loading' });
    Promise.all([listExpenses(tripId), listPeople(tripId)])
      .then(([expenses, people]) => {
        if (!active) return;
        // Both lists must be arrays. Anything else is an unexpected response and is shown as a failure.
        if (!Array.isArray(expenses) || !Array.isArray(people)) {
          setState({ kind: 'failed' });
          return;
        }
        knownPersonIds.current = people.map((person) => person.id);
        setState({ kind: 'loaded', expenses, people });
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

  // F4.R5, F4.R8: when the People section changes, reload only the people list. The expense list,
  // the typed values and whether the form is open are kept.
  useEffect(() => {
    if (loadedPeopleVersion.current === peopleVersion) return;
    loadedPeopleVersion.current = peopleVersion;
    let active = true;
    listPeople(tripId)
      .then((people) => {
        if (!active) return;
        if (!Array.isArray(people)) {
          setState({ kind: 'failed' });
          return;
        }
        applyPeople(people);
      })
      .catch((error: unknown) => {
        if (!active) return;
        if (handleRequestError(error)) return;
        setState({ kind: 'failed' });
      });
    return () => {
      active = false;
    };
  }, [peopleVersion, tripId]);

  // Applies a new people list. New people are checked as sharers (F4.R5, F4.AC7). Removed people leave
  // the sharers, and a removed payer is cleared. Going from no people to some opens the form (F4.R8).
  function applyPeople(people: Person[]) {
    const previousIds = knownPersonIds.current;
    const nextIds = people.map((person) => person.id);
    knownPersonIds.current = nextIds;
    setState((current) => (current.kind === 'loaded' ? { ...current, people } : current));
    setSharerIds((current) => sharersAfterPeople(previousIds, nextIds, current));
    setPayerId((current) => payerAfterPeople(nextIds, current));
    if (previousIds.length === 0 && nextIds.length > 0) setFormOpen(true);
  }

  // A 401 ends the session and a 404 means the trip is gone. Both are handled by the parent.
  // Returns true when the error was one of those two.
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

  useEffect(() => {
    if (!formOpen && returnFocusRef.current) {
      returnFocusRef.current = false;
      openRef.current?.focus();
    }
  }, [formOpen]);

  function openForm() {
    if (state.kind !== 'loaded') return;
    setNotice(null);
    setDescription('');
    setAmount('');
    setPayerId('');
    // Every person is checked when the form opens (F4.AC7).
    setSharerIds(state.people.map((person) => person.id));
    setErrors({});
    setFormError(null);
    setFormOpen(true);
  }

  function closeForm() {
    returnFocusRef.current = true;
    setErrors({});
    setFormError(null);
    setFormOpen(false);
  }

  function openDelete(expense: Expense) {
    setNotice(null);
    setDeleting(expense);
  }

  // Closing without deleting returns focus to that expense's Delete button (accessibility).
  function closeDelete() {
    const expense = deleting;
    setDeleting(null);
    if (expense !== null) deleteButtons.current.get(expense.id)?.focus();
  }

  // F4.AC11: the dialog closes, the expense leaves the list, and the notice names it.
  function handleDeleted(expense: Expense) {
    setDeleting(null);
    setState((current) =>
      current.kind === 'loaded'
        ? { ...current, expenses: current.expenses.filter((item) => item.id !== expense.id) }
        : current,
    );
    setNotice(deletedNotice(expense.description));
    onChanged?.();
  }

  // F4 States & errors: the expense is already gone, so the dialog closes, the list refreshes and the notice says so.
  function handleDeleteNotFound(expense: Expense) {
    setDeleting(null);
    setNotice(goneNotice(expense.description));
    setAttempt((n) => n + 1);
  }

  function toggleSharer(personId: number) {
    setSharerIds((current) =>
      current.includes(personId) ? current.filter((id) => id !== personId) : [...current, personId],
    );
  }

  function focusField(field: FormField) {
    if (field === 'description') descriptionRef.current?.focus();
    else if (field === 'amount') amountRef.current?.focus();
    else if (field === 'payer') payerRef.current?.focus();
    else sharersRef.current?.querySelector('input')?.focus();
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current || state.kind !== 'loaded') return;

    setFormError(null);
    const checkedDescription = checkDescription(description);
    const checkedAmount = checkAmount(amount);
    // Participants are sent in the trip's order, which the leftover-cent rule depends on (F4.R7).
    const participantIds = state.people
      .filter((person) => sharerIds.includes(person.id))
      .map((person) => person.id);
    const checkedSharers = checkSharers(participantIds);
    const payerMissing = payerId === '';

    const nextErrors: FormErrors = {
      ...(checkedDescription.ok ? {} : { description: checkedDescription.message }),
      ...(checkedAmount.ok ? {} : { amount: checkedAmount.message }),
      ...(payerMissing ? { payer: copy.expensePayerEmpty } : {}),
      ...(checkedSharers.ok ? {} : { sharers: checkedSharers.message }),
    };
    setErrors(nextErrors);
    const firstInvalid = (['description', 'amount', 'payer', 'sharers'] as const).find(
      (field) => nextErrors[field] !== undefined,
    );
    if (firstInvalid !== undefined) {
      focusField(firstInvalid);
      return;
    }
    if (!checkedDescription.ok || !checkedSharers.ok) return;

    inFlight.current = true;
    setBusy(true);
    try {
      const result = await addExpense(tripId, {
        description: checkedDescription.value,
        amount: amount.trim(),
        payerId: Number(payerId),
        participantIds: checkedSharers.value,
      });
      if (result.ok) {
        // F4.AC1: the new expense goes at the top, the form closes and the notice names it.
        const added = result.expense;
        setState((current) =>
          current.kind === 'loaded' ? { ...current, expenses: [added, ...current.expenses] } : current,
        );
        setNotice(copy.expenseAdded(added.description));
        returnFocusRef.current = true;
        setFormOpen(false);
        onChanged?.();
        return;
      }
      // A payer or sharer removed in another tab shows as a form-level alert, not under a field (F4.AC14).
      // Other 400 messages show under the field the server names. Typed values are kept either way.
      if (result.message === copy.expensePersonNoLongerOnTrip) {
        setFormError(result.message);
        return;
      }
      const field = formFieldFor(result.field);
      setErrors({ [field]: result.message });
      focusField(field);
    } catch (error: unknown) {
      // 401 and 404 go to the parent. Other errors are a network or server error, and the typed values are kept.
      if (!handleRequestError(error)) {
        setFormError(copy.genericError);
      }
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return (
    <section>
      <h2>{copy.expensesHeading}</h2>
      {notice !== null && <p role="status">{notice}</p>}
      {state.kind === 'loading' && <p>{copy.expensesLoading}</p>}
      {state.kind === 'failed' && (
        <>
          <p role="alert">{copy.expensesLoadFailed}</p>
          <button ref={retryRef} type="button" onClick={() => setAttempt((n) => n + 1)}>
            {copy.tryAgain}
          </button>
        </>
      )}
      {state.kind === 'loaded' && state.people.length === 0 && (
        // F4.R8, F4.AC9: no people, so no form. The link goes to the People section.
        <>
          <p>{copy.expensesNoPeople}</p>
          <p>
            <a href="#people">{copy.goToPeople}</a>
          </p>
        </>
      )}
      {state.kind === 'loaded' && state.people.length > 0 && (
        <>
          {!formOpen && (
            <button ref={openRef} type="button" onClick={openForm}>
              {copy.addExpense}
            </button>
          )}
          {formOpen && (
            <form onSubmit={handleSubmit} noValidate>
              {formError !== null && <p role="alert">{formError}</p>}
              <div>
                <label htmlFor="expense-description">{copy.expenseDescriptionLabel}</label>
                <input
                  id="expense-description"
                  ref={descriptionRef}
                  type="text"
                  value={description}
                  onChange={(event) => setDescription(event.target.value)}
                  aria-invalid={errors.description !== undefined}
                  aria-describedby={errors.description !== undefined ? 'expense-description-error' : undefined}
                />
                {errors.description !== undefined && (
                  <p id="expense-description-error">{errors.description}</p>
                )}
              </div>
              <div>
                <label htmlFor="expense-amount">{copy.expenseAmountLabel}</label>
                <input
                  id="expense-amount"
                  ref={amountRef}
                  type="text"
                  inputMode="decimal"
                  value={amount}
                  onChange={(event) => setAmount(event.target.value)}
                  aria-invalid={errors.amount !== undefined}
                  aria-describedby={errors.amount !== undefined ? 'expense-amount-error' : undefined}
                />
                {errors.amount !== undefined && <p id="expense-amount-error">{errors.amount}</p>}
              </div>
              <div>
                <label htmlFor="expense-payer">{copy.expensePayerLabel}</label>
                <select
                  id="expense-payer"
                  ref={payerRef}
                  value={payerId}
                  onChange={(event) => setPayerId(event.target.value)}
                  aria-invalid={errors.payer !== undefined}
                  aria-describedby={errors.payer !== undefined ? 'expense-payer-error' : undefined}
                >
                  <option value="">{copy.expensePayerPlaceholder}</option>
                  {state.people.map((person) => (
                    <option key={person.id} value={String(person.id)}>
                      {person.name}
                    </option>
                  ))}
                </select>
                {errors.payer !== undefined && <p id="expense-payer-error">{errors.payer}</p>}
              </div>
              <fieldset
                ref={sharersRef}
                aria-describedby={errors.sharers !== undefined ? 'expense-sharers-error' : undefined}
              >
                <legend>{copy.expenseSharersLegend}</legend>
                {state.people.map((person) => (
                  <div key={person.id}>
                    <label>
                      <input
                        type="checkbox"
                        checked={sharerIds.includes(person.id)}
                        onChange={() => toggleSharer(person.id)}
                      />{' '}
                      {person.name}
                    </label>
                  </div>
                ))}
                {errors.sharers !== undefined && <p id="expense-sharers-error">{errors.sharers}</p>}
              </fieldset>
              <button type="submit" disabled={busy}>
                {busy ? copy.addExpenseBusy : copy.addExpense}
              </button>
              <button type="button" onClick={closeForm}>
                {copy.cancel}
              </button>
            </form>
          )}
          {state.expenses.length === 0 ? (
            <p>{copy.expensesEmpty}</p>
          ) : (
            <ul>
              {state.expenses.map((expense) => (
                <li key={expense.id}>
                  <span>{expense.description}</span>{' '}
                  <span>{formatCents(expense.amountCents)}</span>{' '}
                  <span>{copy.expensePaidBy(expense.payer.name)}</span>{' '}
                  <span>{copy.expenseSharedBy(expense.participants.length)}</span>{' '}
                  <button
                    type="button"
                    aria-label={copy.deleteExpenseLabel(expense.description)}
                    onClick={() => openDelete(expense)}
                    ref={(element) => {
                      if (element) deleteButtons.current.set(expense.id, element);
                      else deleteButtons.current.delete(expense.id);
                    }}
                  >
                    {copy.deleteExpense}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {deleting !== null && (
            <DeleteExpenseDialog
              tripId={tripId}
              expenseId={deleting.id}
              expenseDescription={deleting.description}
              onCancel={closeDelete}
              onDeleted={() => handleDeleted(deleting)}
              onNotFound={() => handleDeleteNotFound(deleting)}
              onSessionEnded={() => onSessionEnded?.()}
            />
          )}
        </>
      )}
    </section>
  );
}
