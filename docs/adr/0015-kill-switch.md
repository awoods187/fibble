# ADR 0015: The kill switch

- **Status:** Accepted. [ADR 0021](0021-corrections.md) changes what players who already answered see.
- **Date:** 2026-12-28

## Context

When a report is confirmed, the live round has to be replaced within minutes (PRD F15). The
nightly publisher never changes a live day (ADR 0012), so this needs its own command. Players may
have the old round open, or already have answered it.

## Decision

- **`pnpm kill-switch`** replaces one round of a live day with a spare from the same category. A
  day that isn't live yet is fixed in the bank and published normally.
- **A dry run by default.** `--apply` also needs `--spare <id>`, so what goes live has been read.
- **Spares are approved rounds** (`ApprovedRound`, with who approved them), one file each in
  `spares/`. `pnpm spares` sets them aside, and `build-days` never uses them. A spare is refused if it repeats an article or
  statement from the bank, the live day or a removed round, or is on a banned topic.
- **The review log is written first,** with both rounds and the reason, so no failure can lose what was
  removed. Then the database, only if the day is unchanged since it was read. Then the bank file is
  updated to match, and only then is the used spare removed, so a repeat run can finish the job.
- **It uses the existing `fibble_publisher` role,** which can already update days.
- **Answers carry a fingerprint of the cards** (a hash of their public text). If it doesn't match,
  the server answers 409 instead of grading old cards against a new round.
- **What players see:**
  - Not answered yet: the new round, with a one-line note that it was replaced.
  - Already answered: the result and streak stand. The old cards are left out of "Today you
    learned".

- **A removed round never comes back.** `build-days`, `pnpm spares` and the kill switch read the
  removed rounds from the review log, and leave out anything repeating their articles or statements.
- **Unrelated problems don't block a swap.** A broken file elsewhere, or a banned topic in one of
  the day's other rounds, is reported and the swap goes on. The spare itself must be clean. A missing
  bank or review-log folder stops it, because that means a wrong path.
- **A lost connection never counts as "nothing changed".** Unless Postgres itself refused the write, the
  command looks again for a few seconds, then says it doesn't know. Running the same command again
  finishes a swap that landed, or retries one that didn't.

## Consequences

- Nobody loses a point, but someone marked wrong by a faulty round isn't given one either. The
  PRD leaves the correction policy open; this is the simplest version, not the final answer.
- There's no undo command. The removed round is in the review log.
- The command prints answers, so it's never run in CI.
