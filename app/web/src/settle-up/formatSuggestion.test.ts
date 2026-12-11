import { describe, expect, it } from 'vitest';
import type { SuggestedPayment } from '../api/settleUp';
import { formatSuggestion } from './formatSuggestion';

// The row text is the F6.R4 display for a suggestion; it has no AC of its own, so the test names cite F6.R4.
const JO = { id: 1, name: 'Jo' };
const SAM = { id: 2, name: 'Sam' };
const ALEX = { id: 3, name: 'Alex' };

describe('F6.R4 formatSuggestion', () => {
  it('F6.R4 reads "{payer} pays {receiver} {amount}" with two decimals', () => {
    const row: SuggestedPayment = { payer: JO, receiver: SAM, amountCents: 4000 };
    expect(formatSuggestion(row)).toBe('Jo pays Sam 40.00');
  });

  it('F6.R4 pads cents so a whole amount still shows two decimals', () => {
    const row: SuggestedPayment = { payer: ALEX, receiver: SAM, amountCents: 1000 };
    expect(formatSuggestion(row)).toBe('Alex pays Sam 10.00');
  });

  it('F6.R4 shows a fractional amount with the cents after the point', () => {
    const row: SuggestedPayment = { payer: JO, receiver: ALEX, amountCents: 1205 };
    expect(formatSuggestion(row)).toBe('Jo pays Alex 12.05');
  });

  it('F6.R4 shows a single cent as 0.01', () => {
    const row: SuggestedPayment = { payer: JO, receiver: SAM, amountCents: 1 };
    expect(formatSuggestion(row)).toBe('Jo pays Sam 0.01');
  });
});
