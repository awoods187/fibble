# ADR 0018: Draw each lie's place from the truths

- **Status:** Accepted
- **Date:** 2026-12-28

## Context

[ADR 0017](0017-lie-time-frames.md) stopped dates giving lies away. The prompt written with it also
told the model to look beyond Europe, and that made a new tell. In the 11 rounds it produced:

| Always pick the card that...            | Finds the lie | Batch 1 |
| --------------------------------------- | ------------- | ------- |
| is set in Latin America, Africa or Asia | 70%           | 34%     |
| names no place at all                   | 15%           | 24%     |

Chance is 33%. The second row matters as much as the first: every lie named a place, but 35% of
truths don't, so a card without one was nearly always true.

## Decision

1. **Plan the places in code,** as for dates. `planRegions` draws a region for every candidate lie
   from the batch's truths in that category: seven parts of the world, or no place at all. The
   prompt gets the plan through `{{places}}`.
2. **Take the date and the place from the same truth.** Drawn separately, they could make pairs no
   real fact has, such as a medieval lie set in Australia.
3. **Read places with a word list.** `regionOf` looks for countries, nationalities, US states and
   well-known cities. It's free, repeatable and needs no model call. Words that usually mean
   something else ("Turkey", "Java", "Guinea pigs") are left out or need a longer form.
4. **Check it.** `region-mismatch` rejects a lie that ignores its plan. That includes a lie set
   somewhere the list doesn't know, so the prompt asks for a country or a well-known city.
5. **Measure it.** `pnpm assemble` prints how often always picking one region finds the lie, plus
   Latin America, Africa and Asia together, because a skew spread over all three looks harmless one
   at a time. `pnpm review page` prints the same for every round in the review: assembling one
   category at a time leaves too few rounds to show anything.

Prompts without `{{places}}` behave as before.

## Consequences

- Lies will be set where truths are, mostly Europe and North America. Variety now has to come from
  the facts we harvest, not from the lies.
- More lies are lost to checks, so a round may have fewer to choose from.
- The list misses small places. A truth naming only a small town counts as having no place, and so
  would a lie, so the comparison stays fair.
- The reviewer can still bring a skew back by choosing alternates. The numbers on the review page
  are for the lies the spotter chose.
