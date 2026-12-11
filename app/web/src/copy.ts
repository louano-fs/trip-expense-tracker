// Screen copy for F1, from the "States & errors" and "Accessibility" sections of
// docs/specs/features/F1-registration-and-login.md. Keep wording identical to the spec.

export const copy = {
  emailEmpty: 'Enter your email address.',
  emailInvalid: 'Enter a valid email address, like name@example.com.',
  passwordEmpty: 'Enter your password.',
  passwordTooShort: 'Password must be at least 15 characters. A short phrase is easy to remember.',
  passwordTooLong: 'Password must be 128 characters or fewer.',
  passwordTooCommon: 'This password is too common or easy to guess. Choose a different one.',
  emailTaken: 'An account with this email already exists. Log in instead.',
  loginFailed: 'Email or password is incorrect.',
  sessionExpired: 'Your session has expired. Please log in again.',
  genericError: 'Something went wrong. Please try again.',
  throttledPrefix: 'Too many failed attempts. Try again in ',
  passwordLengthHint: 'At least 15 characters',
  showPassword: 'Show password',
  hidePassword: 'Hide password',
  // Added in F1.T11 for the Log in, Register and Trips screens (new copy, for review).
  emailLabel: 'Email',
  passwordLabel: 'Password',
  logInHeading: 'Log in',
  logInSubmit: 'Log in',
  logInBusy: 'Logging in...',
  logInPrompt: 'New here?',
  linkToRegister: 'Create an account',
  registerHeading: 'Create an account',
  registerSubmit: 'Create account',
  registerBusy: 'Creating account...',
  registerPrompt: 'Already have an account?',
  linkToLogIn: 'Log in',
  // emailTaken is split around the "Log in" link on the Register screen.
  emailTakenBefore: 'An account with this email already exists. ',
  emailTakenAfter: ' instead.',
  // Added in F2.T6 for the Trips list screen (new copy, for review). Wording from F2-trips.md "States & errors".
  tripsHeading: 'Trips',
  tripsLoading: 'Loading trips…',
  tripsEmpty: 'No trips yet. Create your first trip to start tracking shared costs.',
  tripsLoadFailed: "Couldn't load your trips.",
  tryAgain: 'Try again',
  newTripButton: 'New trip',
  // Row text under the trip name, e.g. "Created 15 Nov 2026".
  tripCreated: (date: string) => `Created ${date}`,
  // Added in F3.T6 for the People section on the trip page (new copy, for review).
  // Wording from docs/specs/features/F3-people.md "States & errors" and F3.R2 and F3.R3.
  peopleHeading: 'People',
  peopleLoading: 'Loading people…',
  peopleLoadFailed: "Couldn't load people.",
  peopleEmpty: 'No people yet. Add the people on this trip to start splitting costs.',
  personNameLabel: 'Name',
  addPerson: 'Add person',
  addPersonBusy: 'Adding person...',
  personNameEmpty: 'Enter a name.',
  personNameTooLong: 'Name must be 100 characters or fewer.',
  personNameTaken: 'Someone with this name is already on this trip.',
  remove: 'Remove',
  // Accessible name of the Remove button on a row, for example "Remove Sam".
  removePersonLabel: (name: string) => `Remove ${name}`,
  // Added in F4.T6 for the Expenses section and the add form (new copy, for review).
  // Wording from docs/specs/features/F4-expenses.md "States & errors" and "User flow & screens".
  expensesHeading: 'Expenses',
  expensesLoading: 'Loading expenses…',
  expensesLoadFailed: "Couldn't load expenses.",
  expensesEmpty: 'No expenses yet. Add the first shared cost on this trip.',
  expensesNoPeople: 'Add people to this trip before recording an expense.',
  goToPeople: 'Go to People',
  addExpense: 'Add expense',
  addExpenseBusy: 'Adding expense...',
  cancel: 'Cancel',
  expenseDescriptionLabel: 'Description',
  expenseAmountLabel: 'Amount',
  expensePayerLabel: 'Paid by',
  expensePayerPlaceholder: 'Choose a person',
  expenseSharersLegend: 'Shared by',
  expenseDescriptionEmpty: 'Enter a description.',
  expenseDescriptionTooLong: 'Description must be 100 characters or fewer.',
  expenseAmountEmpty: 'Enter an amount.',
  expenseAmountFormat: 'Enter an amount like 12 or 12.50, without commas.',
  expenseAmountNotPositive: 'Amount must be more than zero.',
  expenseAmountTooLarge: 'Amount is too large.',
  expensePayerEmpty: 'Choose who paid.',
  expenseSharersEmpty: 'Choose at least one person to share this.',
  // Form-level alert when the server refuses a payer or sharer removed in another tab (F4.AC14).
  expensePersonNoLongerOnTrip: 'One of these people is no longer on this trip. Check the list and try again.',
  // Notice after a valid add, naming the expense, for example "“Dinner” added.".
  expenseAdded: (description: string) => `“${description}” added.`,
  // Row text, for example "Paid by Sam" and "Shared by 3 people" or "Shared by 1 person".
  expensePaidBy: (name: string) => `Paid by ${name}`,
  expenseSharedBy: (count: number) => (count === 1 ? 'Shared by 1 person' : `Shared by ${count} people`),
  deleteExpense: 'Delete',
  // Accessible name of the Delete button on a row, for example "Delete dinner".
  deleteExpenseLabel: (description: string) => `Delete ${description}`,
  // Added in F5.T5 for the Balances section (new copy, for review).
  // Wording from docs/specs/features/F5-balances.md "States & errors". goToPeople is reused from F4.
  balancesHeading: 'Balances',
  balancesLoading: 'Loading balances…',
  balancesLoadFailed: "Couldn't load balances.",
  balancesNoExpenses: 'No expenses yet. Add an expense to see who owes what.',
  balancesNoPeople: 'Add people to this trip before you can see balances.',
  // Row text, for example "is owed 50.00" and "owes 10.00".
  balanceOwed: (amount: string) => `is owed ${amount}`,
  balanceOwes: (amount: string) => `owes ${amount}`,
  balanceSettled: 'Settled up',
  balanceTotal: 'Total',
  // Added in F6.T6 for the Settle up section (new copy, for review).
  // Wording from docs/specs/features/F6-settle-up.md "States & errors" and F6.R12. goToPeople is reused from F4.
  settleUpHeading: 'Settle up',
  settleUpLoading: 'Loading settle-up…',
  settleUpLoadFailed: "Couldn't load settle-up.",
  settleUpEveryoneSettled: 'Everyone is settled up.',
  settleUpNoPeople: 'Add people to this trip before you can settle up.',
  markPaid: 'Mark as paid',
  // Accessible name of the Mark as paid button on a row, for example "Mark as paid: Jo pays Sam 40.00".
  markPaidLabel: (row: string) => `Mark as paid: ${row}`,
  markPaidSuggestionChanged: 'The suggestions changed. Check the list and try again.',
  markPaidPersonGone: 'One of these people is no longer on this trip. Check the list and try again.',
  // Notice after a mark is saved, for example "Jo paid Sam 40.00.".
  markPaidNotice: (payer: string, receiver: string, amount: string) => `${payer} paid ${receiver} ${amount}.`,
  // Suggested row text, for example "Jo pays Sam 40.00".
  suggestionRow: (payer: string, receiver: string, amount: string) => `${payer} pays ${receiver} ${amount}`,
  // Added in F6.T7 for the Recorded payments list and the delete dialog (new copy, for review).
  // Wording from docs/specs/features/F6-settle-up.md "States & errors", F6.R8 and F6.R9.
  recordedPaymentsHeading: 'Recorded payments',
  // Shown when balances are not zero and nothing is recorded yet (F6 States & errors).
  noPaymentsYet: 'No payments recorded yet.',
  // Row text, for example "Jo paid Sam 40.00".
  recordedPaymentRow: (payer: string, receiver: string, amount: string) => `${payer} paid ${receiver} ${amount}`,
  deletePayment: 'Delete',
  // Accessible name of the Delete button on a payment row, for example "Delete: Jo paid Sam 40.00".
  deletePaymentLabel: (row: string) => `Delete: ${row}`,
  deletePaymentTitle: 'Delete this payment?',
  deletePaymentText: 'This removes the payment and changes everyone’s balance. This can’t be undone.',
  deletePaymentConfirm: 'Delete payment',
  deletePaymentFailed: "Couldn't delete the payment. Please try again.",
  // Notice after a payment is deleted, for example "Jo paid Sam 40.00 removed.".
  paymentDeletedNotice: (row: string) => `${row} removed.`,
  // Notice when the payment was already deleted elsewhere (F6 States & errors).
  paymentGoneNotice: 'That payment is no longer on this trip.',
} as const;

// Builds the throttle message. The wait is rounded up, as the spec requires:
// "30 seconds", "2 minutes", "1 hour".
export function throttledMessage(retryAfterSeconds: number): string {
  const seconds = Math.max(1, Math.ceil(retryAfterSeconds));
  let wait: string;
  if (seconds >= 3600) {
    wait = '1 hour';
  } else if (seconds > 60) {
    const minutes = Math.ceil(seconds / 60);
    wait = minutes === 1 ? '1 minute' : `${minutes} minutes`;
  } else {
    wait = seconds === 1 ? '1 second' : `${seconds} seconds`;
  }
  return `${copy.throttledPrefix}${wait}.`;
}
