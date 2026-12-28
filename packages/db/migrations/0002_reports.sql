-- 0002: problem reports from players (PRD F11, ADR 0014).
-- Run once as the project owner in Neon's SQL Editor; safe to run again.
-- Holds no personal data: no IP address, user agent, player ID or free text.

CREATE TABLE IF NOT EXISTS reports (
  id         bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  date       date        NOT NULL,
  round      smallint    NOT NULL CHECK (round BETWEEN 1 AND 5),
  card       smallint    NOT NULL CHECK (card BETWEEN 0 AND 2),
  reason     text        NOT NULL CHECK (reason IN ('truth-wrong', 'lie-true', 'offensive')),
  -- The card as it was when reported, so a report still makes sense after a round is replaced.
  statement  text        NOT NULL CHECK (char_length(statement) <= 500),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS reports_date_idx ON reports (date, round, card);

-- The app can add a report, but can't read, change or delete one. The publish job has no access.
REVOKE ALL    ON reports FROM fibble_reader, fibble_publisher;
GRANT  INSERT ON reports TO fibble_reader;
