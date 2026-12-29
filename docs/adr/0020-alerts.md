# ADR 0020: Alerts for problem reports, errors and outages

- **Status:** Accepted
- **Date:** 2026-12-28

## Context

Nobody was told when a player reported a card (ADR 0014) or when the site broke. The PRD lists
Sentry for errors. The game is a private launch run by one person on free plans.

## Decision

- **PostHog sends the emails.** It's already set up (ADR 0016), and its free plan includes five
  alerts, checked hourly. No new account, dependency, secret or database access. Sentry would show
  each error's details, but it's another service to trust with them; Vercel's logs have them.
- **A stored report is also counted** (`problem_reported`): puzzle, date, round, card and reason.
  Never the card's text, and nothing about the player. The report itself stays in Neon.
- **Server errors are counted** (`server_error`) from Next's `onRequestError` hook, and from two
  places that handle an error themselves: storing a report, and finding the previous puzzle. Only
  the route's name and the error's class are sent, because an error's text can hold a connection
  string. Each server counts the same error at most once a minute, so an outage can't use up
  PostHog's free month.
- **Vercel is asked to stay awake until a server error is counted** (`waitUntil`), and the reply
  doesn't wait. Next's `after` does this too, but not inside `onRequestError`, so
  `src/lib/server-errors.ts` calls it the way Next documents for hosts. Vercel's own package for it
  brings 16 others along.
- **The error page is counted** (`error_page_shown`), with whether the server or the browser
  failed. It carries no date, so it works when the database doesn't, and it respects the browser's
  opt-out signals like every other count.
- **The uptime service checks a page too** (`/about`). Every page goes through `proxy.ts`, and
  `/api/health` doesn't, so it would stay green if that broke. `/about` never uses the database.
- **`/api/health` is for an uptime service outside Vercel,** since a site that's down can't report
  itself. It answers 200 or 503, and says nothing about puzzles: a day without one isn't an outage,
  and the nightly job already emails about an empty bank.
- **The health page asks the database once an hour.** Neon's free plan sleeps after 5 idle minutes
  and covers about 400 hours a month. A check every few minutes would keep it awake all month, use
  that up in about 17 days, and take the game down. Failures aren't remembered, so once it finds
  one, every check asks again until the database is back.

## Consequences

- If the site is down, the uptime service notices within minutes. A database outage can take up to
  an hour, and so can a report or an error.
- Alerts need PostHog to be up and `POSTHOG_KEY` to be set. If counting fails, only the log says so.
- Anyone can send `error_page_shown`, or report cards, and so cause emails: at most one per alert
  per hour.
- **Anyone can also silence both PostHog alerts,** by sending enough fake events to use up its free
  month (about 12 days from one address; ADR 0016). PostHog emails when 80% is used. Reports are
  still stored in Neon, and the uptime checks don't depend on PostHog.
- A browser that opts out isn't counted when it crashes. Server errors are still counted.
- Errors in `proxy.ts` may not reach the hook. Only the check on `/about` would notice.
