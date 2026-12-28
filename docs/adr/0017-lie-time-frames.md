# ADR 0017: Draw each lie's time frame from the truths

- **Status:** Accepted
- **Date:** 2026-12-28

## Context

The first full batch showed a tell that neither the style spotter nor the reviewer caught: lies
clustered in one period, and truths didn't. A player who always picked the card from that period
would have found the lie about 70% of the time, against 33% by chance. The spotter judges one
round at a time, so it can't see a pattern that only shows across rounds.

## Decision

1. **Plan the dates in code.** For each round, `planEras` draws a time frame for every candidate
   lie at random from how the batch's truths in that category are dated (undated, before 1800,
   1800-1989, 1990 on). The prompt gets the plan through `{{time_frames}}`.
2. **Draw from the whole batch, not from the round's own two truths.** Copying a truth in the same
   round would leak the other way: the odd card out would always be true. When lies and truths
   come from one distribution, a date carries no information.
3. **Check it.** `era-mismatch` rejects a lie that ignores its plan. `vague-decade` rejects a round
   decade ("the 1850s") when neither truth has one.
4. **Measure it.** `pnpm assemble` prints how often always picking one era would find the lie.
   Watch for numbers well above 33%.
5. **`--min-plausibility`** on `generate-lies` sets the believability floor for a run. The default
   stays 3 (ADR 0009). With `--min-fun great`, the truths are wilder, so a floor of 2 can suit:
   the spotter still drops lies that stand out, and a person still approves every round.

Prompts without `{{time_frames}}` behave as before.

## Consequences

- Some lies are lost to the new checks, so a round may have fewer to choose from.
- The final lie is chosen by the spotter and the reviewer, which could bring a skew back. That's
  why the measure runs on assembled rounds rather than on the plan.
- `eraOf` reads four-digit measurements without a comma ("1200 metres") as years. It's rare, and
  costs one candidate.
- Other cross-round tells are possible (sentence shape, kinds of subject). The prompt covers
  those; only dates, and since [ADR 0018](0018-lie-places.md) places, are enforced in code.
