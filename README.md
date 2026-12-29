# Fibble

**Two truths. One fib. Five rounds.** A daily "Two Truths and a Lie" trivia game where the
truths come from Wikipedia and the lie is written by an LLM, then checked by a second model
and a human before it ships.

> **Status: live in private launch.** Fibble #1 is the puzzle for 2026-12-29. Play today's at
> [fibble-amber.vercel.app](https://fibble-amber.vercel.app).

<!-- Demo GIF goes here: a 5-second swipe through one round and the reveal. -->

_Demo GIF coming soon._

## How it works

Puzzles are generated offline in weekly batches, human-reviewed, and stored in a **private**
content repo. A nightly job publishes only the next few days to Postgres, and the API never
returns a date that hasn't started yet anywhere on Earth.

```mermaid
flowchart LR
  subgraph private["Private repo: fibble-content (offline, weekly)"]
    direction LR
    P["Pipeline<br/>harvest → reword → generate lies →<br/>verify → assemble"]
    R["Human review"]
    B[("Bank<br/>one JSON file per day")]
    P --> R --> B
  end

  subgraph live["Live app (Vercel)"]
    direction LR
    DB[("Postgres<br/>today … today+3")]
    API["Date-gated API<br/>/api/puzzle/:date"]
    PWA["PWA client<br/>Next.js"]
    DB --> API -->|"puzzle without answers"| PWA
    PWA -->|"choice"| API
  end

  B -->|"nightly publish job"| DB
  B -.->|"kill switch: fix a live round"| DB
```

Answers never reach the client before the player picks a card: the puzzle endpoint
returns only statement text, and the answer endpoint reveals one round at a time.

**When a round is wrong:** every revealed card has a "Report a problem" button. If a report is
confirmed, `pnpm kill-switch` swaps the live round for an approved spare, or corrects it where it is
([ADR 0015](docs/adr/0015-kill-switch.md)). Everyone who answered it gets the point, and a note saying
what was wrong ([ADR 0021](docs/adr/0021-corrections.md)).

## How the lies are made

The content pipeline (in [`packages/pipeline`](packages/pipeline)) has seven stages, each
writing a versioned record so any shipped statement can be traced to its source revision,
prompt version and reviewer.

1. **Harvest** candidate truths from Wikipedia's "Did you know…" archive and the Unusual
   articles list, with article context and revision IDs.
2. **Reword** each claim into house style (80 to 160 characters, our own words), then have
   a separate model check that the source supports every detail.
3. **Generate lies** with Claude Opus: fully invented claims that match the truths' length
   and specificity, never one-detail edits of real facts, and never about living people.
4. **Verify the lie is false** with a different model (Claude Sonnet) reading retrieved
   Wikipedia and web evidence. Only lies the evidence contradicts or doesn't mention pass.
5. **Assemble** rounds and run a style spotter (Claude Haiku) that guesses the lie 10 times;
   lies it finds more than 70% of the time get regenerated.
6. **Human review**: a person approves or rejects every round, or picks a different lie for it.
7. **Deduplicate** while building days: no article is used twice, and no statement may share most
   of its words with one already in the bank.

See the [example lie-generation prompt](packages/pipeline/prompts/example-v1/generate-lies.md)
and the [eval format](packages/pipeline/evals/README.md). Production prompts live in the
private repo. More detail in [docs/architecture.md](docs/architecture.md).

## Built with LLMs

This repo is being built with Claude Code. The log of what was delegated, what was
hand-written and what we learned is in [docs/ai-development.md](docs/ai-development.md).
Architecture decisions are recorded in [docs/adr](docs/adr).

## Local quickstart

Requires Node 26 (see `.nvmrc`) and pnpm 12.

```bash
nvm use                 # Node 26.13.1
npm i -g pnpm@12.23.0   # the version pinned in package.json
pnpm install
pnpm dev                # http://localhost:3000 shows a sample round
```

| Command                 | What it does                                                             |
| ----------------------- | ------------------------------------------------------------------------ |
| `pnpm dev`              | Run the web app in development mode                                      |
| `pnpm build`            | Production build of every package                                        |
| `pnpm lint`             | ESLint across the monorepo                                               |
| `pnpm typecheck`        | TypeScript strict-mode checks                                            |
| `pnpm test`             | Vitest unit and API tests                                                |
| `pnpm test:e2e`         | Browser tests: build the game, then play it on phone and desktop         |
| `pnpm validate:content` | Check `content-example/` against the puzzle schema                       |
| `pnpm harvest`          | Pipeline stage 1: harvest DYK hooks (see below)                          |
| `pnpm reword`           | Pipeline stage 2: reword and fact-check (**paid**)                       |
| `pnpm rank-truths`      | Sort truths great / fine / boring (**paid**)                             |
| `pnpm generate-lies`    | Stage 3: write lies; `--verify` runs stage 4 (**paid**)                  |
| `pnpm verify`           | Stage 4: check lies are false; golden-set eval (**paid**)                |
| `pnpm assemble`         | Stage 5: build rounds with the style-spotter test (**paid**)             |
| `pnpm review`           | Stage 7: offline review page, then apply the decisions                   |
| `pnpm build-days`       | Turn approved rounds into bank days                                      |
| `pnpm spares`           | Set approved rounds aside for the kill switch                            |
| `pnpm kill-switch`      | Swap or correct a live round; dry run by default                         |
| `pnpm rating`           | Offline human rating page, and a human-vs-model report                   |
| `pnpm publish-days`     | Publish today through today + 3 to Postgres ([hosting](docs/hosting.md)) |
| `pnpm db:check`         | Check a database role's connection and privileges                        |
| `pnpm check:secrets`    | Scan for leaked keys ([security](docs/security.md))                      |
| `pnpm check:puzzles`    | Check that no real puzzle could be committed                             |
| `pnpm hooks:install`    | Once per clone: run both of those before every commit                    |
| `pnpm format`           | Format with Prettier                                                     |

Before the first `pnpm test:e2e`, and after a Playwright update, download its browsers:
`pnpm --filter @fibble/web exec playwright install chromium webkit`.

The app reads the three sample days in [`content-example/`](content-example), so no
database or API keys are needed to run it. Copy `.env.example` to `.env.local` only when
working on the pipeline.

`pnpm harvest --months 2024-05 --limit 100 --out out/candidates.jsonl` reads Wikipedia's
"Did you know…" archive for those months and writes candidate truths with their source
revision, evidence text and a living-person flag. It calls only free Wikipedia and Wikidata
APIs, politely, and caches every response in `.cache/wikipedia/`.

## Repo layout

```
apps/web/              Next.js game (an installable PWA) and API routes
packages/shared/       Puzzle types, Zod schemas and pure game logic
packages/db/           Neon Postgres store, migrations and role checks
packages/pipeline/     Content pipeline stages, prompts and evals
tools/icons/           Renders the app icons
tools/security/        Secret scanner and repo guard tests
content-example/       3 sample days
docs/                  Architecture, ADRs, AI-development log
```

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). To report a security problem,
[tell us privately](https://github.com/awoods187/fibble/security/advisories/new).

## License and attribution

The code is licensed under the [GNU AGPL-3.0](LICENSE).

Facts in the sample content are adapted from [Wikipedia](https://en.wikipedia.org/) and are
available under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Each truth
is rewritten in our own words and links to its source article and the exact revision it was
checked against; the article history lists its authors. The invented lies are not from
Wikipedia. Fibble is not affiliated with or endorsed by Wikipedia or the Wikimedia Foundation.
