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

Chance is 33%. The second row matters as much as the first: every lie named a place, but 33% of
truths don't, so a card without one was nearly always true.

## Decision

1. **Plan the places in code,** as for dates. `planRegions` draws a region for every candidate lie
   from the batch's truths in that category: one of seven parts of the world, no place at all, or a
   little-known place. The prompt gets the plan through `{{places}}`.
2. **Take the date and the place from the same truth.** Drawn separately, they could make pairs no
   real fact has, such as a medieval lie set in Australia.
3. **Read places with a word list** (`place-names.ts`). It's free, repeatable and needs no model
   call. A named place beats a nationality, so "a British botanist in Kenya" is set in Africa. Names
   that are often a person or a thing ("Turkey", "Jordan", "Florence") count only when the wording
   makes them a place, and phrases like "French fries" never do.
4. **Plan little-known places too.** A few truths name a small town the list doesn't know. If lies
   never did, a card with an unfamiliar town would nearly always be true. `little-known` is spotted
   from wording ("in Quillmouth", "Mount Brindle"), planned like any region, and measured.
5. **Check it.** `region-mismatch` rejects a lie that ignores its plan.
6. **Measure it.** `pnpm assemble` prints how often always picking one region finds the lie, plus
   Latin America, Africa and Asia together, because a skew spread over all three looks harmless one
   at a time. `pnpm review page` prints the same for every round in the review: assembling one
   category at a time leaves too few rounds to show anything.

Prompts without `{{places}}` behave as before.

## Consequences

- Lies will be set where truths are, mostly Europe and North America. Variety now has to come from
  the facts we harvest, not from the lies.
- More lies are lost to checks, so a round may have fewer to choose from.
- The list and the wording rules make mistakes. A truth that names an unknown town in other words
  ("Quillmouth's market") still counts as having no place: 3 of 245 real truths, down from about 9
  before `little-known`. Georgia is always read as the US state.
- The reviewer can still bring a skew back by choosing alternates. The numbers on the review page
  are for the lies the spotter chose.
