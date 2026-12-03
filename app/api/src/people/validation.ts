// Person name rules (F3.R2, F3.R3). Plain functions, no I/O.

export const PERSON_NAME_MAX_LENGTH = 100;

// Copy from docs/specs/features/F3-people.md, "States & errors".
export const PERSON_NAME_MESSAGES = {
  nameEmpty: 'Enter a name.',
  nameTooLong: 'Name must be 100 characters or fewer.',
} as const;

export type PersonNameResult =
  | { ok: true; name: string }
  | { ok: false; field: 'name'; message: string };

/**
 * Checks a person name (F3.R2, F3.AC2, F3.AC3).
 * Trims spaces at both ends, then requires 1 to 100 characters.
 * Each Unicode code point counts as one character (same counting as F1.R3 and F2.R2).
 */
export function validatePersonName(raw: string): PersonNameResult {
  const name = raw.trim();
  if (name === '') {
    return { ok: false, field: 'name', message: PERSON_NAME_MESSAGES.nameEmpty };
  }
  if ([...name].length > PERSON_NAME_MAX_LENGTH) {
    return { ok: false, field: 'name', message: PERSON_NAME_MESSAGES.nameTooLong };
  }
  return { ok: true, name };
}

/**
 * The key used for the "same name on this trip" rule (F3.R3, F3.AC4).
 * NFC-normalizes the name, then lowercases it. Two names with the same key are the same person name.
 * Expects a name already trimmed by validatePersonName.
 */
export function personNameKey(name: string): string {
  return name.normalize('NFC').toLowerCase();
}
