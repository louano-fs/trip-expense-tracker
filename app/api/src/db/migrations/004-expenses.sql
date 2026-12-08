-- F4 expenses schema. Times are UTC ISO 8601 text. Amounts are whole cents in INTEGER columns.
-- Expenses belong to one trip and are deleted with it (F4.R11). Payer and participants use the
-- default no-cascade rule, so deleting a person still needs the in-use check first (F4.R12).

CREATE TABLE expenses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  trip_id INTEGER NOT NULL REFERENCES trips (id) ON DELETE CASCADE,
  description TEXT NOT NULL,
  -- Whole cents, always above zero (F4.R3).
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  payer_id INTEGER NOT NULL REFERENCES people (id),
  -- UTC ISO 8601, supplied by the caller's clock. Listing order is created_at, then id (F4.R9).
  created_at TEXT NOT NULL
);

-- Lists and lookups filter by trip (F4.R9, F4.R13).
CREATE INDEX expenses_trip_id_idx ON expenses (trip_id);

-- One row per person sharing an expense. Deleting the expense deletes its shares (F4.R10).
CREATE TABLE expense_participants (
  expense_id INTEGER NOT NULL REFERENCES expenses (id) ON DELETE CASCADE,
  person_id INTEGER NOT NULL REFERENCES people (id),
  -- Whole cents, zero or more.
  share_cents INTEGER NOT NULL CHECK (share_cents >= 0),
  PRIMARY KEY (expense_id, person_id)
);

-- The in-use check looks up a person's shares (F4.R12).
CREATE INDEX expense_participants_person_id_idx ON expense_participants (person_id);
