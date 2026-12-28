# ADR 0016: Analytics with PostHog, without identifying players

- **Status:** Accepted
- **Date:** 2026-12-28

## Context

The PRD needs completion, scores, shares and retention (F13, section 9) from cookieless analytics,
with no personal data. Andy chose PostHog over Plausible.

PostHog's own cookieless mode can't measure our main metric, D7 retention. It recognises a visitor
by a hash whose salt changes daily, so the same player
["appears as different people each day"](https://posthog.com/tutorials/cookieless-tracking). It
also means loading PostHog's script and opening our Content-Security-Policy to it.

## Decision

- **The browser works out retention itself.** It already keeps streaks in localStorage, so it also
  keeps the date of the first finished day, and events say only how many days ago that was.
- **Each event is sent at most once a day per browser.** Counting events therefore counts players,
  with no ID.
- **Five events:** `day_started`, `round_answered`, `day_finished`, `result_shared` and
  `source_opened`. A strict schema (`GameEventSchema`) allows only their listed fields.
- **Events go to our own `POST /api/event`,** which uses the same date gate as every other route
  and then calls PostHog's capture API. Browsers never contact PostHog, and the player's IP
  address and user agent aren't passed on. No new dependency, and the CSP is unchanged.
- **Every event gets a new random `distinct_id`,** with person profiles and GeoIP off. PostHog
  can't link two events to one player, and neither can we.
- **Nothing is sent if the browser sends Global Privacy Control or Do Not Track.**
- **Only production counts.** Without `POSTHOG_KEY`, events are checked and dropped. Sample days are
  never counted.
- **Shared text links to the site it was shared from,** marked `utm_source=share`. It used to say
  `fibble.app`, which doesn't serve the game.

## Consequences

- PostHog's unique-user, funnel, retention and session-replay features don't work on this data. Use
  total counts, or the SQL in [hosting.md](../hosting.md#analytics).
- A player on two devices, or who clears storage, counts as two. If storage is blocked, every
  visit looks like a new player.
- Players whose browsers opt out are missing from totals. Rates still hold, since they're missing
  from both sides.
- Players who finished a day before this shipped have no first-finish date, so they're left out of
  retention.
- Anyone can post fake events, as with problem reports. The Vercel rate limit is the defence.
- A full game is at most 9 events, so PostHog's free 1,000,000 a month covers about 3,700 players
  a day.
- The PRD says to confirm consent rules per region. That's still open: some regulators may treat
  reading the first-finish date for analytics as needing consent.
