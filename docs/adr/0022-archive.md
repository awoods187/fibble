# ADR 0022: A 7-day archive that doesn't count

- **Status:** Accepted
- **Date:** 2026-12-29

## Context

The PRD plans a free archive of the last 7 days (F17) and, later, a paid one with every puzzle (F22).
Until now a puzzle closed about a day after its own. New puzzles are paused, and the last one is for
2027-01-02, so from the next day visitors would find nothing to play.

Andy decided that archive games show a score but leave streaks and the score history alone, and that
the first five puzzles stay open for now.

## Decision

- **A puzzle can be played for 7 days after its own,** counted from when its day ended everywhere
  (UTC-12). The dates in `packages/shared/src/dates.ts` decide this for everything: the API, the archive
  page, the kill switch and the nightly check of live days.
- **`/archive` lists the days that are open,** and `/archive/:date` plays one, on the same game screen.
  The browser leaves out its own today and later, since only it knows the player's date. Opening today's
  puzzle by its archive address goes to the daily game.
- **Archive games are marked in the saved game** (`archive: true`). They don't touch streaks, the score
  history or the first-finish date, and neither does a correction to one. If a game is unfinished, where
  it was last opened decides whether it will count. A daily game finished two or more days late, on a
  page left open, doesn't count either.
- **They have their own events,** `archive_started` and `archive_finished`. The daily events and every
  query on them keep meaning what they did. Rounds, shares and sources aren't counted in the archive.
- **The first five puzzles don't close, for now** (`KEPT_OPEN`). Otherwise the archive would be empty
  from 2027-01-10. **Remove it when new puzzles start again:** the full archive is meant to be paid.

## Consequences

- Answers to past puzzles can be fetched for longer. They were never secret once a day was out.
- A player who left yesterday's game half finished can now finish it, but only an open page still counts
  it for the streak (ADR 0019).
- The kill switch works on any open day, so a mistake can be corrected for a week. The daily page now
  looks for corrections to every open day, not only the last one ([ADR 0021](0021-corrections.md)).
- A puzzle can close while someone is playing it. The page then says so, and links to the others.
- The nightly job compares more days with the bank, so an edited bank file fails it for longer.
- Someone whose first game is from the archive has seen the how-to, so `day_started` won't call them new.
  `archive_started` does.
- `/archive` makes one small database query on each visit.
