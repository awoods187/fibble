# Contributing

Thanks for looking at Fibble. It's a small personal project, so please open an issue before you
start on anything big, or anything that adds a dependency.

## Something's wrong

- **A security problem, or a way to see a puzzle before its day:**
  [report it privately](https://github.com/awoods187/fibble/security/advisories/new). Please don't
  open a public issue.
- **A wrong or unfair puzzle:** use **Report a problem** on the card, after you've picked.
- **Anything else:** [open an issue](https://github.com/awoods187/fibble/issues). Please leave out the
  answers to today's puzzle.

## Set up

Follow the [quickstart](README.md#local-quickstart), then run `pnpm hooks:install` once. It checks
for secrets and real puzzles before every commit.

The game runs on three sample days, so you don't need an account, a database or any keys. The
commands marked **paid** in the README call Claude and cost money. Their `--dry-run` doesn't, and tests
never call it.

## Open a pull request

1. Work on a branch, with one theme per pull request.
2. Add a test for every new function. What a player does on screen gets a browser test.
3. Run what CI runs:

   ```bash
   pnpm check:secrets && pnpm format:check && pnpm lint && pnpm typecheck
   pnpm test && pnpm validate:content && pnpm build
   pnpm test:e2e   # if you changed the game
   ```

4. Use [Conventional Commits](https://www.conventionalcommits.org) (`feat:`, `fix:`, `docs:`…), and
   fill in the pull request template.

If it's your first pull request here, CI starts once a maintainer approves it.

## Rules that can't bend

- **Never commit a secret or a real puzzle.** Only `content-example/` is public.
- **Answers never reach the browser before a pick,** and a day is never served early.
- **No living people in lies,** and no wrongdoing pinned on a real person or company.

[CLAUDE.md](CLAUDE.md) has all the rules, for people and coding agents alike.
[docs/architecture.md](docs/architecture.md) explains how the parts fit together.

## License

Fibble is licensed under the [GNU AGPL-3.0](LICENSE), and so is anything you contribute.
