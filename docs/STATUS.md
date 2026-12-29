# Project status

The single place to see where Fibble is. **Update it in every PR that changes the picture.**
Numbers only: real truths, lies and rounds stay in the private `fibble-content` repo.

_Last updated: 2026-12-28._

## Where we are

**Phase:** private launch. **Fibble #1 is 2026-12-29,** live at https://fibble-amber.vercel.app.

**Most urgent:** the bank ends on 2027-01-02 and new content is paused. From 2027-01-03 the site says
there's no Fibble today, and streaks are kept ([ADR 0019](adr/0019-days-without-a-puzzle.md)).

| Area               | State                                                                                                                                                                                                                                                                                                                                                                                                           |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Repos              | `fibble` (public, `main` protected, CI required) · `fibble-content` (private, honor-system merges on GitHub Free)                                                                                                                                                                                                                                                                                               |
| Security           | Keyless Claude auth; secret scanning (GitHub on public, `check:secrets` + pre-commit hook on private); SHA-pinned actions; security headers; banned-topic filter ([security.md](security.md))                                                                                                                                                                                                                   |
| Web app            | Full day by swipe, tap, keys or list view; flip reveal; results; share; streaks; haptics. Installable PWA with an offline page, About page with attribution, nonce-based CSP. Problem reports; anonymous PostHog counts, on in production (ADR 0016). A page left open moves to the new day; shared links show a preview card. Own 404 and error pages. Browser tests play full days on phone and desktop in CI |
| Content in `bank/` | 5 days, 2026-12-29 to 2027-01-02 (batch 1, and 3 rounds of batch 2). `spares/` is empty, so the kill switch has nothing to swap in yet                                                                                                                                                                                                                                                                          |
| Hosting            | Live on Vercel, reading published days from Neon as `fibble_reader` (ADR 0012)                                                                                                                                                                                                                                                                                                                                  |
| Publishing         | Nightly job in `fibble-content` publishes today through today + 3, and fails when fewer than 3 days are left in the bank. Its first real run is due the night of 2026-12-28                                                                                                                                                                                                                                     |

## Pipeline

| Stage                  | Built    | Command                                                             | ADR                                                      |
| ---------------------- | -------- | ------------------------------------------------------------------- | -------------------------------------------------------- |
| 1. Harvest             | ✅       | `pnpm harvest` (free): DYK, or Unusual articles by topic            | [0013](adr/0013-content-to-bank.md)                      |
| 2. Reword + entailment | ✅       | `pnpm reword`                                                       | [0006](adr/0006-reword-stage-design.md)                  |
| 2b. Fun ranking        | ✅       | `pnpm rank-truths`                                                  | [0009](adr/0009-fun-selection-and-plausibility-floor.md) |
| 3. Generate lies       | ✅       | `pnpm generate-lies`                                                | [0008](adr/0008-generate-lies-and-gate-2.md)             |
| 4. Verify lies         | ✅       | `pnpm verify` (also the golden-set eval)                            | [0007](adr/0007-verify-stage-design.md)                  |
| 5. Assemble rounds     | ✅       | `pnpm assemble`                                                     | [0011](adr/0011-assemble-stage-design.md)                |
| 6. Dedupe              | ✅ basic | inside `build-days`: no reused article, no near-duplicate statement | [0013](adr/0013-content-to-bank.md)                      |
| 7. Human review        | ✅       | `pnpm review page`, then `pnpm review apply`                        | [0013](adr/0013-content-to-bank.md)                      |
| Day assembly           | ✅       | `pnpm build-days`                                                   | [0013](adr/0013-content-to-bank.md)                      |
| Publish                | ✅       | `pnpm publish-days`                                                 | [0012](adr/0012-hosting-vercel-neon.md)                  |
| Kill switch            | ✅       | `pnpm kill-switch`, with `pnpm spares` to set spares aside          | [0015](adr/0015-kill-switch.md)                          |
| Content filter         | ✅       | runs inside stages 2, 3 and the rating page                         | [0010](adr/0010-hard-content-filter.md)                  |

## Measurements so far

From batch 1 (2026-12-28) unless noted.

| Measure                                            | Latest                                                                     | Target      |
| -------------------------------------------------- | -------------------------------------------------------------------------- | ----------- |
| False-lie rate (golden set of 22 truths, November) | **0%**                                                                     | 0%          |
| Truth yield (candidates → accepted)                | **41%** (226 / 550; was 9%)                                                | —           |
| Candidates stopped by the content filter           | 184 / 550                                                                  | —           |
| Rounds with a usable lie (gate 2)                  | 38 / 40                                                                    | all         |
| Lies passing the believability floor (3+)          | 64% (125 / 195)                                                            | —           |
| Rounds assembled → approved                        | 30 → **25** (5 rejected)                                                   | —           |
| Days built from 80 selected truths                 | 4                                                                          | —           |
| Cost per round (truths + lies + verify)            | about $0.15                                                                | under $0.50 |
| Claude spend on batch 1                            | $7 to $10: $6.65 is logged, one verification pass and a crashed run aren't | $15 cap     |

## Open problems

1. **Content runs out after 2027-01-02.** The PRD wants 28 days ahead.
2. **No spares.** A confirmed report can't be fixed by a swap until some are set aside.
3. **Science limits each batch.** Only 4 Science rounds were approved, which capped batch 1 at 4
   days. Geography also had 4.
4. **Batch 1 wasn't fun enough.** 44 of the 80 selected truths were ranked only "fine". Batch 2 uses
   "great" truths and new prompts.
5. **Places give lies away.** In batch 2's first 11 rounds, always picking the card set in Latin
   America, Africa or Asia found the lie 70% of the time (chance is 33%). No lie left its place out,
   but 33% of truths do. The pipeline now draws each lie's place from the truths
   ([ADR 0018](adr/0018-lie-places.md)); no paid run has tested it yet.
6. **The content filter may be too strict** (184 of 550 candidates).
7. **Predicted difficulty is a placeholder.** Real fool rates must replace it.
8. **Nothing announces a new problem report.** They have to be checked in Neon
   ([hosting.md](hosting.md)).
9. **No decision on corrections:** a player marked wrong by a faulty round doesn't get the point.

## Next

1. **Batch 2, when content resumes:** more Science and Geography, plus enough extra rounds for spares.
2. **Confirm the first nightly publish** added 2027-01-01.
3. **Test on production:** send one problem report, and do a kill switch dry run.
4. **Global stats** (PRD F20) once there are players.

## Waiting on Andy

- Analytics: a test event reached PostHog on 2026-12-28. Play one real game and check that all 7
  events arrive, then try the SQL on real data (hosting.md § Analytics).
- Browser tests: once "Browser tests" has passed on a few PRs, make it a required check on `main`
  (GitHub → Settings → Branches).
- Domain: `fibble.app` doesn't serve the game. Shared results link to whichever site they came
  from, so pick a domain before sharing widely.
- Rate limit: check that Vercel's firewall rule on `/api/` is on (hosting.md § 3).
- Review batch 2 when it's ready.
- Trademark search for "Fibble" (PRD risk, still open).
