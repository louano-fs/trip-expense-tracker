-- F3 people schema. Times are UTC ISO 8601 text. Money does not appear in this table.
-- Every person belongs to one trip and is deleted with it (F3.R9, F2.R9).

CREATE TABLE people (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  trip_id INTEGER NOT NULL REFERENCES trips (id) ON DELETE CASCADE,
  -- Trimmed by the service (F3.R1). Length is counted in characters (code points), 1 to 100.
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 100),
  -- Trimmed and lowercased name, computed by the service. Unique per trip (F3.R3).
  name_key TEXT NOT NULL,
  created_at TEXT NOT NULL
);

-- Enforces one name per trip, ignoring letter case (F3.R3). A duplicate insert is mapped to DuplicatePersonError.
CREATE UNIQUE INDEX people_trip_name_key ON people (trip_id, name_key);

-- Lists and lookups filter by trip (F3.R4, F3.R9).
CREATE INDEX people_trip_id_idx ON people (trip_id);
