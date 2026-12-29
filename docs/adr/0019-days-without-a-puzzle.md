# ADR 0019: Days without a puzzle don't break streaks

- **Status:** Accepted
- **Date:** 2026-12-28

## Context

A streak continued only if the last finished day was the day before (PRD section 3: a missed day
resets). Days can go by with no puzzle, when the bank runs out or publishing fails, and then every
player's streak would reset for a day they couldn't play. The browser can't tell such a day from a
missed one: puzzle numbers count calendar days, so they skip too.

## Decision

- **The public puzzle carries `previousDate`,** the last day before it that had a puzzle. The streak
  continues if the player finished that day or a later one.
- **It's worked out from the published days when the puzzle is served,** not stored in the bank, so a
  day added or left out needs no rebuild. It's one small query, using the read access the app has.
- **It's optional.** Without it, the browser assumes the calendar day before, as it did until now. If
  looking it up fails, the puzzle is served without it: a streak matters less than the game.
- **Yesterday's game stays open on a day with no puzzle,** so it can still be finished for the
  streak. The page says there's no Fibble only when it's loaded again.
- **An older day finished after a newer one** counts as played, but leaves the streak alone. This can
  happen because a page left open past midnight lets a player finish yesterday's game.

## Consequences

- `previousDate` shows which past days had no puzzle. It never says anything about future days.
- A day published late still counts as a day with a puzzle. Someone who looked before it was there,
  and didn't come back, loses their streak.
- A streak survives a gap of any length, unless the lookup fails on the first day back.
