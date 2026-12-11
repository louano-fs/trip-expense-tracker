// Turns a suggested payment into the row text (F6.R4): "{payer} pays {receiver} {amount}", with the
// amount in two decimals, for example "Jo pays Sam 40.00". The amount is whole cents, formatted by the F4
// formatter. The wording is in copy.ts.

import type { SuggestedPayment } from '../api/settleUp';
import { formatCents } from '../expenses/expenseInput';
import { copy } from '../copy';

export function formatSuggestion(row: SuggestedPayment): string {
  return copy.suggestionRow(row.payer.name, row.receiver.name, formatCents(row.amountCents));
}
