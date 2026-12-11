-- F6 payments schema. Times are UTC ISO 8601 text. Amounts are whole cents in INTEGER columns.
-- Payments belong to one trip and are deleted with it (F6.R13). Payer and receiver use the default
-- no-cascade rule, so deleting a person still needs the in-use check first (F6.R10).

CREATE TABLE payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  trip_id INTEGER NOT NULL REFERENCES trips (id) ON DELETE CASCADE,
  payer_id INTEGER NOT NULL REFERENCES people (id),
  receiver_id INTEGER NOT NULL REFERENCES people (id),
  -- Whole cents, always above zero (F6.R5).
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  -- UTC ISO 8601, supplied by the caller's clock. Listing order is created_at, then id (F6.R8).
  created_at TEXT NOT NULL,
  -- A payment is between two different people (F6.R5).
  CHECK (payer_id <> receiver_id)
);

-- Lists and lookups filter by trip (F6.R8, F6.R11).
CREATE INDEX payments_trip_id_idx ON payments (trip_id);
