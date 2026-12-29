# ADR 0014: Problem reports

- **Status:** Accepted
- **Date:** 2026-12-28

## Context

Players need a way to flag a wrong truth, a lie that turns out to be true, or something
offensive (PRD F11). Until now the About page sent them to public GitHub issues, where a
report could spoil the day. ADR 0012 left the database role for player-written data open.

## Decision

- **Every revealed card has "Report a problem".** It offers two reasons: "This isn't true" (or
  "This is actually true" on the fib) and "It's offensive".
- **No free text, and nothing about the player** is stored: no IP address, user agent or ID.
- **`POST /api/report`** goes through the same date gate as every other route. It stores the
  card's text as well as its position, so a report still makes sense after the kill switch
  replaces a round. It never says whether a reason fits the card.
- **The app's existing role, `fibble_reader`, may INSERT into `reports` and nothing else.** It
  can't read reports back, and still can't change a puzzle. A separate role would need another
  secret and connection for little gain, since both would live in the same Vercel project.
  `pnpm db:check` verifies this.
- **Andy reads reports in Neon's SQL Editor** (docs/hosting.md). No admin page yet.
- **Without a database** (local, previews), reports are only logged.

## Consequences

- A leaked app credential could now add junk reports, but not change the game or read reports.
- Anyone can send many reports, and duplicates can't be spotted without identifying players.
  So counts are a hint, not proof: check the card before acting. The Vercel rate limit on
  `/api/` is the main defence.
- Nothing notified Andy of a new report at first. [ADR 0020](0020-alerts.md) added an hourly email.
