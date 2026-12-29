# ADR 0021: Corrections give everyone the point and say what was wrong

- **Status:** Accepted. [ADR 0022](0022-archive.md) keeps days open for longer, so corrections reach further back.
- **Date:** 2026-12-29

## Context

The PRD left open what happens when a published round turns out to be wrong. Until now the kill switch
(ADR 0015) replaced the round and told only people who hadn't answered yet. Someone marked wrong by a
faulty round stayed wrong, and nobody learned that a "fact" they had read was false. It also needed a
spare in the same category, so with none set aside a wrong round couldn't be fixed at all.

Andy decided: everyone gets the point, and the reveal shows a short correction. No silent swaps.

## Decision

- **Every use of the kill switch needs a `--note`,** the words players will read. It goes through the
  banned-topic filter like any other text.
- **There are two ways to fix a round.** With a spare, it's swapped as before. With `--keep`, it stays
  up, and every answer to it gets the point. That needs no spare.
- **A correction is stored on the round, with the fingerprint of the faulty cards.** So the browser can
  tell whether its player answered those cards or their replacement. A second swap keeps the first
  one's note.
- **What players see:**

  | Player                          | Swapped                        | Kept                                         |
  | ------------------------------- | ------------------------------ | -------------------------------------------- |
  | Hasn't answered                 | The new round, graded as usual | A line saying it's faulty; any answer scores |
  | Answered, and comes back        | The point, and the note        | The point, and the note                      |
  | Finished, and opens another day | The note above that day's game | The note above that day's game               |

- **The note stays on the server while its cards can still be answered,** because it can give the lie
  away. The puzzle only says that the round is faulty. The note comes with the answer.
- **The saved game shows first, and corrections follow.** A slow request never keeps a player waiting.
  They're applied to what is saved at that moment, so two open tabs count a correction once.
- **`GET /api/corrections` names the open days with a mistake.** The daily page asks on each visit, then
  looks only at those its player finished. It works on days with no puzzle too.
- **The score history is corrected too.** The day moves to its new score. Streaks count days played,
  so they don't change.

## Consequences

- Someone who doesn't come back before the day closes never sees the note, and their score stays as it
  was.
- A result that was already shared keeps its old squares.
- A returning player makes one more small request, to look for corrections.
- After a correction, `round_answered` says `correct` for every answer to a kept round, so leave that
  round out of fool rates.
- A page opened before this shipped can't read a corrected puzzle, and asks its player to try again
  until it's reloaded. That can only happen in the first days after the release.
- The app has to be deployed before `fibble-content` can use the new command: an older app refuses a
  day with a correction on it.
