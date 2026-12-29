# Architecture

Fibble is one TypeScript monorepo for the game and the content pipeline, hosted on Vercel
with Postgres. The interesting part is offline: a generate-then-verify pipeline that makes
believable lies and proves they are false before a human approves them.

## System overview

```mermaid
flowchart LR
  subgraph private["Private repo: fibble-content (offline, weekly)"]
    direction LR
    P["Pipeline<br/>harvest → reword → generate lies →<br/>verify → assemble"]
    R["Human review<br/>(pnpm review)"]
    B[("Bank<br/>bank/YYYY-MM-DD.json")]
    P --> R -->|"build days,<br/>skip repeats"| B
  end

  subgraph live["Live app (Vercel)"]
    direction LR
    DB[("Postgres<br/>today … today+3")]
    API["Date-gated API<br/>/api/puzzle/:date"]
    PWA["PWA client<br/>Next.js"]
    DB --> API -->|"puzzle without answers"| PWA
    PWA -->|"choice"| API
  end
  API -->|"anonymous counts"| PH["PostHog"]

  B -->|"nightly publish job"| DB
```

The top row runs weekly and offline. Only the bottom row is live, and it only ever holds the
next few days.

## Packages

| Package             | Role                                                                                                                | Depends on                           |
| ------------------- | ------------------------------------------------------------------------------------------------------------------- | ------------------------------------ |
| `packages/shared`   | Zod schemas (source of truth), inferred types, pure functions: date gating, public view, answer grading, share text | `zod`                                |
| `packages/db`       | Neon Postgres stores, migrations, role checks                                                                       | `shared`, `@neondatabase/serverless` |
| `packages/pipeline` | The stages and their commands, model config, example prompts, evals, `validate:content`                             | `shared`, `db`, `@anthropic-ai/sdk`  |
| `apps/web`          | Next.js App Router game, route handlers, `ContentSource`                                                            | `shared`, `db`                       |
| `tools/security`    | Secret and puzzle scanners, repo guard tests                                                                        | —                                    |
| `tools/icons`       | Renders the app icons                                                                                               | —                                    |

`shared` exports TypeScript source directly; Next.js compiles it via `transpilePackages`, and
Vitest and `tsx` run it as-is. There is no separate build step for libraries.

## Data model

Defined in [`packages/shared/src/schema.ts`](../packages/shared/src/schema.ts):

- **Statement**: `text` (80 to 160 characters), plus `expansion` (one sentence) and `source`
  (`title`, `url`, `revisionId`) on truths only. The lie has neither.
- **Round**: `category`, `difficulty` (1 to 5), exactly 3 `statements`, `lieIndex` (0 to 2),
  and `lieNote` (the "why it sounded true" line).
- **Puzzle**: `date` (YYYY-MM-DD), `puzzleNumber`, exactly 5 `rounds` in the fixed category
  order, and an optional `sample` flag used only by `content-example/`.
- **PublicPuzzle**: what the client gets. Statement text only. It is built by copying an
  allow-list of fields and then parsed with a strict schema, so a new answer field can't
  leak by default.
- **AnswerResult**: returned after a choice: `correct`, `lieIndex`, `lieNote`, and each
  truth's `expansion` and `source`.

## Date gating

A date is **released** once it has started in UTC+14, the earliest time zone on Earth, so
nobody can fetch tomorrow early from anywhere. It **closes** 7 days after it ended
everywhere (UTC-12), and is then refused. Until then it can be played from `/archive`
([ADR 0022](adr/0022-archive.md)). Unreleased, closed and missing dates return the same 404, so the
API never reveals whether a future puzzle exists. For now the first five puzzles don't close.

All route handlers go through `getPlayablePuzzle` in
[`apps/web/src/lib/puzzle-service.ts`](../apps/web/src/lib/puzzle-service.ts), so no endpoint
can skip the gate.

## API

| Endpoint                                 | Returns                                                                                                                 | Status  |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | ------- |
| `GET /api/puzzle/:date`                  | `PublicPuzzle` with the previous puzzle's date, or 404 for unreleased, closed or missing dates; 400 for malformed dates | Built   |
| `POST /api/puzzle/:date/round/:n/answer` | `AnswerResult` for `{ "choice": 0 \| 1 \| 2 }`; 409 if the round was replaced (ADR 0015)                                | Built   |
| `GET /api/puzzle/:date/stats`            | Per-round fool rates, after finishing                                                                                   | Planned |
| `GET /api/corrections`                   | The dates of open days with a corrected round, and nothing about what was wrong (ADR 0021)                              | Built   |
| `POST /api/event`                        | Counts an anonymous game event in PostHog; no player ID, IP or user agent (ADR 0016)                                    | Built   |
| `GET /api/health`                        | `{ "ok": true }`, or 503 when the database doesn't answer; for an uptime service (ADR 0020)                             | Built   |
| `POST /api/report`                       | Stores a problem report (fixed reasons, nothing about the player; ADR 0014)                                             | Built   |

A determined player can call the answer endpoint to peek. That only spoils their own game,
which is acceptable for a casual daily (PRD section 6).

## Content sources

The app depends on a `ContentSource` interface, not on storage:

- `FileContentSource` reads one JSON file per day from a folder. It powers local dev and
  tests using `content-example/`, whose sample days never close.
- `PostgresContentSource` reads published days from Neon in production.

`DATABASE_URL` decides: set means Postgres, empty means files.

## Content flow

1. The pipeline runs in the private `fibble-content` repo. It pins a commit of this repo and runs
   the `pnpm` commands from it, with private production prompts.
2. `pnpm build-days` turns approved rounds into `bank/YYYY-MM-DD.json` there, skipping repeats. CI
   checks each day against the shared schema (`pnpm validate:content path/to/bank`).
3. A nightly GitHub Action publishes **today through today + 3** to the production database. The
   buffer covers a failed run, and the API's date gate keeps future days hidden. A day that's
   already live is never changed, except by the kill switch ([ADR 0015](adr/0015-kill-switch.md)).
4. Secrets live in 1Password, GitHub Actions secrets and Vercel environment variables, never in
   either repo ([security.md](security.md)). Claude needs no stored key: the paid stages run on a
   developer's machine, signed in with `ant auth login`
   ([ADR 0005](adr/0005-verification-search-and-keyless-auth.md)).

## Pipeline and models

See [ADR 0004](adr/0004-model-per-stage.md) and
[`packages/pipeline/src/models.ts`](../packages/pipeline/src/models.ts).

| Stage                                           | Model               |
| ----------------------------------------------- | ------------------- |
| Fun ranking, lie generation, entailment check   | `claude-opus-5-5`   |
| Lie verification judge, plausibility rating     | `claude-sonnet-5-5` |
| Rewording drafts, search queries, style spotter | `claude-haiku-5-5`  |

Each stage has a folder in `packages/pipeline/src/` and a command in `packages/pipeline/scripts/`.
Paid commands save each result as it arrives, so a crash or a budget stop keeps the finished ones.
