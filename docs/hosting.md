# Hosting

How Fibble runs in production, and how to set it up from scratch. Design: [ADR 0012](adr/0012-hosting-vercel-neon.md).

```mermaid
flowchart LR
  B["fibble-content<br/>bank/YYYY-MM-DD.json"] -->|"nightly publish job<br/>fibble_publisher"| N[("Neon Postgres<br/>puzzles")]
  N -->|"fibble_reader<br/>(SELECT puzzles, INSERT reports)"| V["Vercel<br/>Next.js app"]
  V -->|"date gate + allow-list"| P["Players"]
```

- **Neon** stores the published days: **today through today + 3** (UTC).
- **Vercel** runs the app. Its role can only `SELECT` puzzles and `INSERT` problem reports, and
  the date gate decides what is visible.
- **The private repo's nightly job** publishes with a role that can insert and update, but
  never delete.
- **No connection string lives in either repo.** They live in 1Password, Vercel and GitHub
  Actions secrets.

## 1. Neon

1. Create a project named `fibble` in **AWS US East 1 (N. Virginia)**, close to Vercel's
   default region. The free plan is enough.
2. In 1Password, create two **Database** items, `fibble-neon-reader` and
   `fibble-neon-publisher`. Give each a generated password: 32 characters, **no symbols**,
   so it's safe inside a URL.
3. In Neon's **SQL Editor** (branch `production`, database `neondb`), create the roles:
   ```sql
   CREATE ROLE fibble_reader    WITH LOGIN PASSWORD '<from 1Password>';
   CREATE ROLE fibble_publisher WITH LOGIN PASSWORD '<from 1Password>';
   ```
   Create roles in SQL, not with Neon's "New role" button: console-made roles get broad
   admin rights.
4. Run [`packages/db/migrations/0001_puzzles.sql`](../packages/db/migrations/0001_puzzles.sql)
   and then [`0002_reports.sql`](../packages/db/migrations/0002_reports.sql) in the SQL Editor.
   They create the tables and grant the two roles their privileges.
5. In each 1Password item, add a hidden field `connection string`:
   `postgresql://<role>:<password>@<host>/neondb?sslmode=require`. The host is shown in
   Neon's **Connect** dialog. Don't save the owner's connection string anywhere.
6. Check both roles:
   ```bash
   DATABASE_URL_PUBLISHER="op://Private/fibble-neon-publisher/connection string" op run -- pnpm db:check --role publisher
   DATABASE_URL="op://Private/fibble-neon-reader/connection string" op run -- pnpm db:check --role reader
   ```
   On `puzzles`, the reader may only SELECT; the publisher may SELECT, INSERT and UPDATE, never
   DELETE. On `reports`, the reader may only INSERT and the publisher has no access.

## 2. Secrets for the publish job (private repo)

```bash
op read "op://Private/fibble-neon-publisher/connection string" \
  | gh secret set DATABASE_URL_PUBLISHER --repo awoods187/fibble-content
```

## 3. Vercel

1. Sign up with GitHub (Hobby). **Add New → Project → Import** `awoods187/fibble`. Give
   Vercel's GitHub app access to **this repo only**, never `fibble-content`.
2. **Root Directory:** `apps/web`. Leave the build and install commands as they are.
3. **Environment variables:**
   - `ENABLE_EXPERIMENTAL_COREPACK` = `1` (all environments), so Vercel uses the pinned pnpm
   - `DATABASE_URL` = the reader's connection string (**Production only**)

   - `POSTHOG_KEY` = the PostHog project API key (**Production only**; see [Analytics](#analytics))

   Preview deployments get no database, so they serve the sample days, and count nothing.

4. **Deploy.** Vercel's default is Node 26, which matches `.nvmrc`.
5. **Firewall → Configure → New Rule:** if Request Path starts with `/api/`, then Rate Limit, Fixed
   Window, 60 seconds, 60 requests, by IP, Too Many Requests (429). Save it, then **Review Changes →
   Publish**: saving alone doesn't turn it on. The Hobby plan includes one such rule.

   To check it, ask for a day that doesn't exist 210 times. Expect about 60 `404`s and the rest
   `429`; your own connection is blocked for up to a minute.

   ```bash
   curl -s -o /dev/null -w '%{http_code}\n' \
     "https://fibble-amber.vercel.app/api/puzzle/2000-01-01?n=[1-210]" | sort | uniq -c
   ```

## 4. Publishing

- **The nightly job,** `fibble-content/.github/workflows/publish.yml`, runs
  `pnpm publish-days --bank bank` at 00:15 UTC.
- **By hand,** from `fibble-content` (its runner adds `op run`):
  ```bash
  pnpm publish-days --bank bank --dry-run   # the plan
  pnpm publish-days --bank bank             # publish
  ```
- **What it enforces:**
  - Every day must pass the schema and the banned-topic filter, and must not be a sample.
  - One invalid day stops the whole run before any write.
  - A day that's already live is never changed; use the kill switch (below).
- **When it fails,** GitHub sends an email. Apart from errors and invalid days, it fails after
  publishing the other days if:
  - today has no puzzle
  - a day players can still answer differs from the bank, usually because a kill switch swap's
    changes haven't been merged. A day stays playable in the archive for 7 days
    ([ADR 0022](adr/0022-archive.md)).

## Problem reports

Players' reports land in the `reports` table (ADR 0014). Only the owner can read them, in
Neon's SQL Editor:

```sql
SELECT date, round, card + 1 AS card, reason, count(*) AS reports, max(created_at) AS latest, statement
FROM reports GROUP BY date, round, card, reason, statement
ORDER BY latest DESC LIMIT 50;
```

[Alerts](#alerts) emails you when there's a new one.

## Alerts

Two PostHog alerts and two uptime monitors, all on free plans ([ADR 0020](adr/0020-alerts.md)). Set
up [Analytics](#analytics) first.

### 1. New problem reports

1. In PostHog, create a new **SQL** insight with this query, and save it as `Problem reports`:

   ```sql
   SELECT count() AS reports,
     argMax(concat('Puzzle ', toString(properties.puzzle), ', round ', toString(properties.round),
       ', card ', toString(properties.card), ': ', toString(properties.reason)), timestamp) AS latest
   FROM events
   WHERE event = 'problem_reported'
     AND timestamp >= toStartOfHour(now()) - INTERVAL 1 HOUR AND timestamp < toStartOfHour(now())
   ```

2. On the insight, choose **Monitor → Alerts → New alert**:
   - Value column `reports`, label column `latest`, **the first row**
   - **Threshold**, **has value**, **more than** `0`
   - **Hourly**, at minute `10`, so late events have arrived
   - Notify yourself: PostHog emails everyone an alert notifies

The query covers the last full clock hour, so each report is in one email. PostHog emails after every
check that finds something, and a longer period would repeat itself.

### 2. Errors

The same steps, with an insight named `Site errors` and value column `errors`:

```sql
SELECT count() AS errors,
  argMax(concat(event, ' ', coalesce(toString(properties.route), ''), ' ',
    coalesce(toString(properties.kind), toString(properties.cause), '')), timestamp) AS latest
FROM events
WHERE event IN ('server_error', 'error_page_shown')
  AND timestamp >= toStartOfHour(now()) - INTERVAL 1 HOUR AND timestamp < toStartOfHour(now())
```

The email says which page failed and the kind of error. For the details, open the project's **Logs**
in Vercel. If one-off errors get noisy, raise `0`.

### 3. The site is down

Add two monitors in a free uptime service, such as [Better Stack](https://betterstack.com/uptime) or
[UptimeRobot](https://uptimerobot.com), with email alerts. Check every 3 to 5 minutes, and alert when
the status isn't 200:

- `https://<your-app>.vercel.app/api/health`: the site and its database. A 503 means the database
  isn't answering. It's asked once an hour, so checking more often doesn't help.
- `https://<your-app>.vercel.app/about`: pages. They go through code that `/api/health` skips. Don't
  use `/` for this: it wakes the database every time, which would use up Neon's free plan.

### If PostHog's free month runs out

PostHog emails when 80% is used. Past the limit it drops events, so both of its alerts go quiet until
the next month, even though reports are still stored. Until then, run the query in
[Problem reports](#problem-reports) every day or two, and look at **Logs** in Vercel for errors.
Removing `POSTHOG_KEY` to stop a flood of fake events turns these alerts off too.

### Check that they work

Report a card on the live site. `problem_reported` should show in PostHog's **Activity** view within a
few minutes, and the email should come soon after the next full hour. The errors query can only be
checked by eye until something breaks: run it, and expect `0`.

## Analytics

Anonymous counts go to PostHog through our own `/api/event`
([ADR 0016](adr/0016-analytics-posthog.md)). To set it up:

1. Create a PostHog project named `fibble` in the **US** region. Skip its install steps: there is
   no script to add. (For an EU project, also set `POSTHOG_HOST` to `https://eu.i.posthog.com`.)
2. In the project settings, turn on discarding client IP data. PostHog only ever sees our server's
   address, so this is a backstop.
3. Copy the **project API key** (starts with `phc_`) into Vercel as `POSTHOG_KEY`, Production only,
   and redeploy. Never use a personal API key (`phx_`), which can read the project.
4. Play today's puzzle on the live site and check that events appear in PostHog's **Activity** view.
   A full game sends 7, and the last can take 3 minutes to show. Use a browser with Do Not Track off:
   with it on, or in Brave or DuckDuckGo, the game sends nothing. `navigator.doNotTrack` in the
   browser's console says `'1'` when it's on.

If nothing appears after a few minutes, find out which half is broken. PostHog answers "Ok" even to
a wrong key, so neither the site nor its logs will show an error.

- **Is the key in the running site?** This sends nothing: 404 means yes, and 202 means `POSTHOG_KEY`
  is missing or was added after the last deploy.
  ```bash
  curl -s -o /dev/null -w '%{http_code}\n' https://<your-app>.vercel.app/api/event \
    -H 'content-type: application/json' -d '{"event":"source_opened","date":"2030-01-01"}'
  ```
- **Is it the right key?** Copy the project API key in PostHog, then run this. 200 means the key
  works, so paste that same value into Vercel and redeploy; 401 means PostHog doesn't know it.
  ```bash
  curl -s -o /dev/null -w '%{http_code}\n' 'https://us.i.posthog.com/flags?v=2' \
    -H 'content-type: application/json' -d "{\"api_key\":\"$(pbpaste)\",\"distinct_id\":\"setup\"}"
  ```

| Event            | Sent when                           | Properties besides `puzzle` and `date`     |
| ---------------- | ----------------------------------- | ------------------------------------------ |
| `day_started`    | Round 1 first shows                 | `newPlayer`, `fromShare`, `daysSinceFirst` |
| `round_answered` | A round's answer comes back         | `round`, `category`, `correct`, `seconds`  |
| `day_finished`   | Round 5 is answered                 | `score`, `seconds`, `firstFinish`          |
| `result_shared`  | Share is tapped                     | none                                       |
| `source_opened`  | A Wikipedia article is first opened | none                                       |

Archive games only send these, so they're never part of the numbers above
([ADR 0022](adr/0022-archive.md)):

| Event              | Sent when                                 | Properties besides `puzzle` and `date` |
| ------------------ | ----------------------------------------- | -------------------------------------- |
| `archive_started`  | An unfinished past puzzle is first opened | `newPlayer`                            |
| `archive_finished` | Its round 5 is answered                   | `score`                                |

Three more are for [alerts](#alerts), and aren't limited to one a day:

| Event              | Sent when                                        | Properties                                  |
| ------------------ | ------------------------------------------------ | ------------------------------------------- |
| `problem_reported` | A report has been stored                         | `puzzle`, `date`, `round`, `card`, `reason` |
| `server_error`     | A page or API route fails, at most once a minute | `route`, `kind` (the error's class)         |
| `error_page_shown` | A player sees our error page                     | `cause`: `server` or `browser`              |

`daysSinceFirst` is only ever 1, 7 or 30, and is left out on other days. Each event is sent once per
browser per day, so **use total counts, never unique users**: every event has
its own random ID. In PostHog's SQL editor, the PRD's daily metrics are:

```sql
SELECT toInt(properties.puzzle) AS puzzle,
  countIf(event = 'day_started') AS started,
  countIf(event = 'day_finished') AS finished,
  round(100 * finished / started) AS completion_pct,
  round(avgIf(toFloat(properties.score), event = 'day_finished'), 2) AS avg_score,
  round(100 * countIf(event = 'result_shared') / finished) AS share_pct,
  round(100 * countIf(event = 'source_opened') / finished) AS source_pct
FROM events
WHERE event IN ('day_started', 'day_finished', 'result_shared', 'source_opened')
GROUP BY puzzle ORDER BY puzzle DESC
```

Retention, by the day players first finished:

```sql
SELECT toInt(properties.puzzle) - if(event = 'day_started', toInt(properties.daysSinceFirst), 0)
    AS first_puzzle,
  countIf(event = 'day_finished') AS new_finishers,
  countIf(event = 'day_started' AND toInt(properties.daysSinceFirst) = 1) AS back_day_1,
  countIf(event = 'day_started' AND toInt(properties.daysSinceFirst) = 7) AS back_day_7,
  countIf(event = 'day_started' AND toInt(properties.daysSinceFirst) = 30) AS back_day_30
FROM events
WHERE (event = 'day_finished' AND toString(properties.firstFinish) = 'true')
  OR (event = 'day_started' AND properties.daysSinceFirst IS NOT NULL)
GROUP BY first_puzzle ORDER BY first_puzzle DESC
```

For fool rates, count `round_answered` broken down by `puzzle`, `round` and `correct`. For
share-driven arrivals, count `day_started` where `newPlayer` is true, broken down by `fromShare`.

## Kill switch: fixing a live round

When a report is confirmed on any puzzle that can still be played, including the last 7 days in the
archive, swap that round for an approved spare in the same category
([ADR 0015](adr/0015-kill-switch.md)), or correct it and leave it up
([ADR 0021](adr/0021-corrections.md)). Everyone who answered it gets the point either way. Run it from
`fibble-content`:

```bash
fix=(--date 2027-01-15 --round 2 --reason "lie is true" --note "Card 3 was true after all.")
pnpm kill-switch "${fix[@]}"                        # dry run of a swap
pnpm kill-switch "${fix[@]}" --spare <id> --apply   # swap it
pnpm kill-switch "${fix[@]}" --keep                 # dry run of a correction, which needs no spare
pnpm kill-switch "${fix[@]}" --keep --apply         # correct it
```

- **`--note` is what players read,** so write full sentences and end with a full stop. The game adds
  that everyone gets the point. `--reason` is only for the review log.
- **Swap an offensive round.** `--keep` leaves its cards up.
- The dry run shows the live round and the proposed spare, and prints the `--spare` id. After
  `--apply` the change is live at once. Then commit `bank/`, `spares/` and `review-log/`.

Keep at least two spares per category. `pnpm spares` counts the usable ones, and
`pnpm spares --approved out/approved.jsonl` sets approved rounds aside. Run it before
`build-days`, which leaves spares out of the days it builds. Each spare per category costs up to
one day of puzzles, so use `--per-category 1` for a small batch.

## Smoke test (sample days)

Publish the sample days once by hand, then check the live site:

```bash
DATABASE_URL_PUBLISHER="op://Private/fibble-neon-publisher/connection string" \
  op run -- pnpm publish-days --bank content-example --allow-sample
curl -s https://<your-app>.vercel.app/api/puzzle/$(date -u +%F) | head -c 300
```

`--allow-sample` exists only for this test. CI never passes it.
