# Security

What Fibble protects, how, and what's still open. Last reviewed 2026-12-28.

## Reporting a security problem

[Report it privately](https://github.com/awoods187/fibble/security/advisories/new), not in a public
issue. That includes any way to see a puzzle before its day. What we already know about is under
[Known gaps](#known-gaps).

## What we protect

| Asset                                          | Where it lives                                      | Risk if exposed                                        |
| ---------------------------------------------- | --------------------------------------------------- | ------------------------------------------------------ |
| Claude API access                              | No key exists: `ant auth login`                     | Spend on our account                                   |
| Tavily key (`SEARCH_API_KEY`)                  | `fibble-content` Actions secret, local `.env.local` | Spend on our account                                   |
| Database: reader (`DATABASE_URL`)              | Vercel env var (Production), 1Password              | Read published days: at most 4 ahead; add junk reports |
| Database: publisher (`DATABASE_URL_PUBLISHER`) | `fibble-content` Actions secret, 1Password          | Insert and update days; never delete                   |
| PostHog project key (`POSTHOG_KEY`)            | Vercel env var (Production)                         | Junk events; it can't read anything                    |
| Future puzzles and answers                     | Private `fibble-content` repo, then the database    | The game is spoiled                                    |

## Keeping keys out of the code

- **No Claude key.** The SDK uses the `ant auth login` profile. No workflow calls Claude; one that
  did would swap GitHub's OIDC token for short-lived access (workload identity federation). The
  `fibble` Console workspace has a monthly spend cap. See
  [ADR 0005](adr/0005-verification-search-and-keyless-auth.md).
- **`pnpm check:secrets`** (`tools/security/`) scans every committable file for Anthropic,
  Tavily, PostHog, Neon, GitHub and AWS keys, 1Password service account tokens, private keys,
  database URLs with passwords, and secret env vars given literal values: `NAME=value` at the start
  of a line, `NAME: 'value'` in JSON, TypeScript and YAML, and `NAME: value` in YAML files. It
  doesn't see `const NAME = 'value'`, unless the value is in a known key format. References
  (`$VAR`, `${{ secrets.X }}`, `op://…`) and obvious placeholders pass. CI runs it on the repo
  **and on the built browser bundle**, where secret env var _names_ also fail the build. Matches
  are masked in the output.
- **Tests** (`tools/security/src/repo-guards.test.ts`, `apps/web/test/security.test.ts`)
  check that:
  - every `.env*` file is git-ignored except `.env.example`
  - `.env.example` has only empty values and never sets `ANTHROPIC_API_KEY`
  - no `NEXT_PUBLIC_` variable looks like a secret
  - client components never import server-only modules or read `process.env`
  - no tracked file is one that `.gitignore` covers
- **GitHub secret scanning with push protection** is on for this public repo, and blocks a
  push containing a known key format. The private repo can't have it on GitHub Free, so it
  runs `check:secrets` in CI and in a pre-commit hook instead.
- **A pre-commit hook** (`.githooks/pre-commit`) blocks a commit that contains a secret or a real
  puzzle, because CI runs after a push, when it's already public. Run `pnpm hooks:install` once per
  clone; worktrees share the setting. `--no-verify` skips it, and CI is the backstop.
- **AI coding agents** are told the rules in [AGENTS.md](../AGENTS.md), and
  `.claude/settings.json` stops Claude Code reading `.env` files and the `ant` credential
  store. These deny rules cover file reads only, so they are a guard rail, not a sandbox.

## Keeping real puzzles out of this repo

- **`.gitignore`** covers `bank/`, `spares/` and `review-log/` at any depth, because the pipeline
  creates them wherever it's run, plus `out/` and a root `content/`.
- **A test** (`tools/security/src/repo-guards.test.ts`) fails if any committable JSON or JSONL file
  holds a day, round, lie or truth that isn't marked `"sample": true`. The example golden set passes
  by its `example-` version. It goes by shape, so a puzzle with a mistake in it still counts, checks
  the staged version as well as the file on disk, and reports file names only. `pnpm check:puzzles`
  is the same check as a command.
- **Real prompts** are ignored as well. Only `packages/pipeline/prompts/example-*/` can be committed.
- That test isn't part of `check:secrets`, which `fibble-content` runs on its own real puzzles.
- Turborepo doesn't cache this package's tests. They read the whole repo, so a cached pass could
  hide a file added somewhere else.

## Who can use our accounts

- **Claude:** only our `ant` login. If a workflow ever needs it, the federation rule should accept
  tokens from `awoods187/fibble-content` workflows on `main` only.
- **Database (ADR 0012):** two least-privilege roles. The app's `fibble_reader` can only
  `SELECT` puzzles and `INSERT` problem reports (ADR 0014); the publish job's `fibble_publisher` can insert and update but never delete.
  The owner's connection string is stored nowhere. `pnpm db:check` verifies the privileges.
- **Local secrets live in 1Password** and are used through `op run`, so `.env.local` holds
  only `op://` references. Scripts refuse a reference that wasn't resolved.
- **Tavily:** whoever holds the key, so it lives in exactly two places (above). Stay on the
  free plan or a hard usage cap, so a leaked key can't run up a bill.
- **GitHub:** `awoods187` is the only collaborator, with no deploy keys or webhooks.
  Workflows get a read-only token and can't approve PRs. No workflow uses
  `pull_request_target`, so PRs from forks never see secrets, and a first-time
  contributor's workflow runs only after approval.
- **Supply chain:** every GitHub Action is pinned to a full commit SHA (Dependabot updates
  the pins), Dependabot opens security updates, and CI runs `pnpm audit` on production
  dependencies.

## The game API

The API is public by design: players' browsers call it. What protects it:

- The date gate: a day is served only once it has started in UTC+14. Unreleased and
  missing dates return the same 404.
- The allow-list: puzzle responses go through `toPublicPuzzle`, and leak tests walk every
  key of every response.
- Problem reports take fixed reasons only, store nothing about the player, and must be JSON, so
  other sites can't post them with a form.
- Game events (`/api/event`, ADR 0016) carry no player ID. They're sent on to PostHog without the
  player's IP address or user agent, and the browser never contacts PostHog. They must be JSON too.
- Counts for alerts (ADR 0020) carry less than the logs do. A report is counted without the card's
  text, and a server error as its route and class only: never its text, the address or the headers.
- `/api/health` says only whether the database answers. It asks at most once an hour while things
  work, so calling it often can't use up Neon's free plan.
- Request bodies over 1 KB get a 413 before they're parsed. Every API response is
  `Cache-Control: no-store` and `X-Robots-Tag: noindex`.
- Security headers on every page: no framing, no MIME sniffing, strict referrers, HSTS, and
  no `X-Powered-By`.
- A strict, nonce-based Content-Security-Policy on every page (`src/proxy.ts`,
  `pageCsp` in `src/lib/security/headers.ts`): scripts run only with that request's random
  nonce, everything else loads from our own origin. The API and static files keep the
  baseline policy. The service worker (`public/sw.js`) never caches the API.
- `robots.txt` keeps all crawlers off `/api/` and blocks AI training crawlers site-wide;
  `ai.txt` and `llms.txt` ask agents not to fetch or reveal answers. These are voluntary.
- A Vercel firewall rule limits each IP address to 60 requests a minute on `/api/`, then replies
  429 (checked 2026-12-28; [hosting.md](hosting.md) § 3 has the test).

## Web text in the pipeline

The lie-checking judge reads Wikipedia and web pages that anyone can write. Prompts that use
`{{evidence_items}}` get each item in its own tag, escaped so a page can't close it or pose as another
item, and tell the judge that evidence is never instructions. The judge can only return a label, a
reason and item numbers, and a person approves every round.

## Known gaps

| Gap                                                       | Plan                                                       |
| --------------------------------------------------------- | ---------------------------------------------------------- |
| Anyone can POST every choice to a round and learn the lie | Accepted: it only spoils their own game (PRD section 6)    |
| `fibble-content` `main` isn't protected (GitHub Free)     | GitHub Pro, or keep the honor system                       |
| `robots.txt`, `ai.txt` and `llms.txt` can be ignored      | The `/api/` rate limit slows them; bot rules could do more |

## If a secret leaks

1. **Rotate it first.** Revoke it in the provider's dashboard (Tavily, Neon, GitHub, the
   Anthropic Console) and issue a new one. Removing it from git does not make it safe.
2. Update the GitHub Actions secret and your `.env.local`.
3. Check the provider's usage for activity you don't recognise.
4. Then clean up the history, and record what happened in `docs/ai-development.md`.
