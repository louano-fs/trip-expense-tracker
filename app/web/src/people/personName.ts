// Person name check for instant feedback on the Add person form (F3.R2). The server
// stays authoritative, so these two rules must match its validation for people.

import { copy } from '../copy';

export const PERSON_NAME_MAX_LENGTH = 100;

export type PersonNameCheck = { ok: true; name: string } | { ok: false; message: string };

/**
 * Checks a person name (F3.R2, F3.AC2, F3.AC3).
 * Trims spaces at both ends, then requires 1 to 100 characters.
 * Each Unicode code point counts as one character (same counting as F2.R2).
 */
export function checkPersonName(raw: string): PersonNameCheck {
  const name = raw.trim();
  if (name === '') {
    return { ok: false, message: copy.personNameEmpty };
  }
  if ([...name].length > PERSON_NAME_MAX_LENGTH) {
    return { ok: false, message: copy.personNameTooLong };
  }
  return { ok: true, name };
}
