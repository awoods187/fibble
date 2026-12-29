# CLAUDE.md

Guidance for Claude Code (and humans) working in this repo.

## Project

Fibble is a daily "Two Truths and a Lie" trivia web game: 5 rounds, 3 statements each, find
the fib. Truths are reworded from Wikipedia; lies are written by an LLM, verified by a second
model, and approved by a human. The product requirements live in `docs/PRD.md`, which is
**git-ignored and local only**. Ask Andy for a copy if it's missing; never commit it.

Status: live in private launch (Fibble #1 is 2026-12-29). See `docs/STATUS.local.md` (rule 14). The pipeline (stages 1 to 7) and the database are built; the game
plays a full day by swipe, tap, keys and list view, with motion and haptics, and installs as a PWA. Players can report a problem on any revealed card. Anonymous counts go to
PostHog through `/api/event` (ADR 0016), and so do problem reports and errors, for email alerts (ADR 0020). Global stats are not built.

## Commands

Run from the repo root (Node 26, pnpm 12):

```bash
pnpm install
pnpm dev                 # web app on http://localhost:3000 (sample content)
pnpm lint
pnpm typecheck
pnpm test
pnpm test:e2e            # builds, then plays the game in Chromium and WebKit (apps/web/e2e)
pnpm validate:content    # checks content-example/ against the schema
pnpm harvest --months 2024-05 --out out/candidates.jsonl   # stage 1, free Wikipedia APIs
pnpm reword --in out/candidates.jsonl --out out/truths.jsonl --budget 1   # stage 2, PAID (Claude)
pnpm verify --golden <golden.json> --out out/eval.jsonl --budget 3      # stage 4 eval, PAID (Claude + Tavily)
pnpm generate-lies --truths out/truths.jsonl --out out/lies.jsonl --verify --budget 3   # stages 3+4, PAID
pnpm assemble --truths … --lies … --verified … --out out/rounds.jsonl   # stage 5, PAID (Haiku spotter)
pnpm review page|apply --rounds … --lies …   # stage 7: human review (free, offline page)
pnpm build-days --approved out/approved.jsonl --bank bank --log review-log --dry-run   # approved rounds → bank days
pnpm rating page --truths … --lies … --out out/rate.html   # local human-rating page (free, offline)
pnpm rating report --key out/rate.key.json --ratings <download> --verified …   # human vs model
pnpm build
pnpm format              # Prettier write; CI runs format:check
pnpm check:secrets       # secret scan of committable files (CI also scans the built bundle)
pnpm check:puzzles       # fails if a real puzzle could be committed here
pnpm hooks:install       # once per clone: run both checks before every commit
pnpm db:check --role reader|publisher   # connection + privilege check (via op run)
pnpm kill-switch --date <live day> --round 2 --reason "…"   # replace a live round; dry run unless --apply
pnpm spares --approved <file> --dry-run   # set approved rounds aside for the kill switch
pnpm publish-days --bank <dir> --dry-run   # publish today..today+3 to Postgres (docs/hosting.md)
```

Scope to one package with `pnpm --filter @fibble/web test` (or `@fibble/shared`, `@fibble/pipeline`).

## Folder map

| Path                 | What lives there                                                                                                                                                    |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/web/`          | Next.js App Router game. `src/app/api/` route handlers, `src/lib/content/` ContentSource, `src/lib/puzzle-service.ts` date gate and answer logic                    |
| `packages/shared/`   | Zod schemas (`schema.ts`), categories, date gating, `toPublicPuzzle`, `buildAnswerResult`, `buildShareText`                                                         |
| `packages/db/`       | `PuzzleStore` over Neon Postgres, the migration SQL, `db:check` (ADR 0012, docs/hosting.md)                                                                         |
| `packages/pipeline/` | Typed stages (`src/stages/`), harvest (`src/harvest/`), record schemas (`src/schemas.ts`), `models.ts`, `prompts/example-v1/`, `evals/`                             |
| `tools/review/`      | Placeholder for the local review UI                                                                                                                                 |
| `tools/security/`    | `check:secrets` scanner and repo guard tests (see `docs/security.md`)                                                                                               |
| `tools/icons/`       | `render-icons.mjs`: renders `apps/web/public/icons/icon.svg` to the PNG app icons with local Chrome. `preview.html`: the link preview card, with its render command |
| `content-example/`   | Three sample days, `"sample": true`                                                                                                                                 |
| `docs/`              | `architecture.md`, `adr/`, `ai-development.md` (and the local-only `PRD.md` and `STATUS.local.md`)                                                                  |

## Rules

1. **Never commit secrets.** API keys, database URLs and tokens go in `.env.local` (git-ignored)
   or CI/Vercel secrets. `.env.example` holds variable names only. Claude needs no key: use
   `ant auth login` locally; CI uses workload identity federation (ADR 0005).
2. **Never commit real puzzles.** Real and future puzzle data belongs in the private
   `fibble-content` repo. Only `content-example/` (marked `"sample": true`) is public. As a safety
   net, `bank/`, `spares/` and `review-log/` are git-ignored everywhere, and `content/` at the root;
   `pnpm check:puzzles` fails on puzzle content in any other JSON or JSONL file. Real prompts are
   private too: only `packages/pipeline/prompts/example-*/` can be committed.
3. **The Zod schema is the source of truth.** Types are `z.infer`'d from
   `packages/shared/src/schema.ts`. Don't hand-write parallel interfaces; change the schema
   and let the compiler find every caller.
4. **Every new function gets tests** (Vitest). Pure logic belongs in `packages/shared` with unit tests.
   What a player does on screen gets a browser test in `apps/web/e2e/` (Playwright). They play the
   sample days only, and `playwright.config.ts` blanks the database and PostHog settings: keep it so.
5. **Answers never reach the client before a choice.** Puzzle responses go through
   `toPublicPuzzle` (an allow-list). Never pass a full `Puzzle` to a client component or a
   response. Route handlers go through `getPlayablePuzzle` so the date gate can't be skipped.
   Leak tests in `apps/web/test/` must keep passing.
6. **Respect the date gate.** A date is served only once it has started in UTC+14. Unreleased
   and missing dates return the same 404.
7. **Content rules (PRD section 5):** no living people in lies; never attribute wrongdoing to a
   named real person or company; truths must cite a Wikipedia article and pinned revision ID;
   statements are 80 to 160 characters. **Never** extremism (Nazis, fascism, hate groups),
   racism or slavery, genocide or atrocities, or politics of any era. Military history is fine
   when it isn't about killing, atrocities or a political cause. `src/content/sensitive.ts`
   enforces the banned topics in code, at every stage and before human review (ADR 0010);
   when a review finds a miss, add the term there.
8. **Models:** use the IDs in `packages/pipeline/src/models.ts`; don't hard-code model IDs elsewhere.
9. **Dependencies:** pin new versions in the `catalog:` in `pnpm-workspace.yaml`, and check the
   current version with `npm view <pkg> version` instead of guessing. Ask before adding one.
10. **Git:** work on a branch, never push to `main`, use Conventional Commits
    (`feat:`, `fix:`, `chore:`, `docs:`, `test:`, `ci:`), and add a session entry to
    `docs/ai-development.md` for significant LLM-assisted work. `main` is protected: a PR can
    merge only after the "Lint, typecheck, test, validate, build" check passes, admins included.
    Dependabot opens grouped update PRs on Mondays (`.github/dependabot.yml`); treat them
    like any other PR.
11. **Be polite to Wikipedia.** Every Wikipedia and Wikidata call goes through `WikiClient`
    (`packages/pipeline/src/harvest/wiki-client.ts`): descriptive User-Agent, one request at a
    time, `maxlag`, backoff and an on-disk cache. Tests use a fake `fetch`, never the network.
12. **Security.** Read [docs/security.md](docs/security.md) before touching auth, env vars,
    API routes or workflows. Never open `.env` files other than `.env.example`, never print
    env values, and run `pnpm check:secrets` and `pnpm check:puzzles` before committing. The
    pre-commit hook does both, once `pnpm hooks:install` has run. New workflow actions are
    pinned to a full commit SHA. AGENTS.md repeats these rules for other coding agents.
13. **Spending money.** Every Claude call goes through `LlmClient` (`src/llm.ts`) with a
    `Budget`; tests use a fake client and never call the API. Paid commands take `--budget`
    and support `--dry-run`. They save each result as it arrives (`src/run-file.ts`), and won't
    replace earlier results: `--resume` keeps them and does the rest. Ask before a real run, and
    run it from `fibble-content`: its output is unreleased puzzle material, so only numbers go in
    public PRs and logs.
14. **Keep `docs/STATUS.local.md` current.** It's the one place that says where the project is:
    phase, stages built, latest measurements, open problems, roadmap, and what's waiting on
    Andy. It's **git-ignored and local only**: edit it directly whenever any of those change, and
    never commit it. There is one copy, in the main checkout (the first line of
    `git worktree list`), so from another worktree edit that one. Still numbers only, never real
    content.
