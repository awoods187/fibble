'use client';

import {
  articleHistoryUrl,
  buildShareText,
  CATEGORIES,
  displayedStreak,
  formatDuration,
  type GameState,
  isFaulty,
  type PublicPuzzle,
  ROUNDS_PER_PUZZLE,
  roundOutcomes,
  roundTimes,
  score,
  shareLink,
  type Stats,
  wasReplaced,
} from '@fibble/shared';
import Link from 'next/link';
import { useState } from 'react';
import { trackShared, trackSourceOpened } from '@/lib/client/analytics';
import { Countdown } from './Countdown';
import { HapticsToggle } from './HapticsToggle';
import { PastPuzzles, pastPuzzlesClass } from './PastPuzzles';
import { PlayerStats } from './PlayerStats';
import { TodayReady } from './TodayReady';

interface Props {
  puzzle: PublicPuzzle;
  game: GameState;
  stats: Stats;
  today: string;
  /** A newer puzzle came out while this page was open. */
  todayReady: boolean;
  /** Opened from the archive, where nothing is about today or the streak. */
  archive: boolean;
}

/**
 * Results (PRD section 3 and F6–F9): score, the per-round grid, time, streaks and the
 * histogram, the day's ten true facts ("Today you learned"), Share, and the countdown. In the
 * archive, no streaks, histogram or countdown.
 */
export function Results({ puzzle, game, stats, today, todayReady, archive }: Props) {
  const total = score(game);
  const outcomes = roundOutcomes(game);
  const times = roundTimes(game);
  const streak = displayedStreak(stats, today);
  const [shared, setShared] = useState<string | null>(null);
  const shareText = buildShareText({
    puzzleNumber: puzzle.puzzleNumber,
    rounds: outcomes.map(Boolean),
    streak: archive ? undefined : streak,
    link: shareLink(window.location.host),
  });
  const corrections = game.rounds.flatMap((r, i) =>
    r.result?.correction === undefined ? [] : [{ round: i + 1, note: r.result.correction }],
  );
  const totalTime = times.reduce<number>((a, t) => a + (t ?? 0), 0);

  async function share() {
    trackShared(game);
    try {
      if (navigator.share) {
        await navigator.share({ text: shareText });
        setShared('Shared');
      } else {
        await navigator.clipboard.writeText(shareText);
        setShared('Copied to clipboard');
      }
    } catch {
      // The player closed the share sheet, or the clipboard is blocked: show the text instead.
      setShared('Copy the text below');
    }
  }

  return (
    <section
      aria-labelledby="results-title"
      className="flex w-full max-w-2xl flex-col items-center gap-8"
    >
      <div className="text-center">
        <h2 id="results-title" className="font-mono text-sm tracking-stamp text-silver-300">
          FIBBLE #{puzzle.puzzleNumber}
        </h2>
        <p
          className="mt-2 font-display text-6xl font-semibold text-metal"
          aria-label={`Score: ${total} out of ${ROUNDS_PER_PUZZLE}`}
        >
          {total}/{ROUNDS_PER_PUZZLE}
        </p>
        <p className="mt-1 text-sm text-silver-500">Total time {formatDuration(totalTime)}</p>
      </div>

      <ol className="grid w-full grid-cols-1 gap-2 sm:grid-cols-5" aria-label="Rounds">
        {CATEGORIES.map((c, i) => {
          const found = outcomes[i];
          const corrected = corrections.some((x) => x.round === i + 1);
          return (
            <li
              key={c.name}
              className="flex items-center justify-between gap-2 rounded-xl border border-border bg-surface px-3 py-2 text-sm sm:flex-col sm:text-center"
            >
              <span>
                <span aria-hidden="true">{c.emoji} </span>
                <span className="sm:hidden">{c.name}</span>
              </span>
              <span className={found ? 'text-correct' : 'text-fib'}>
                {corrected ? '✓ Corrected' : found ? '✓ Found' : '✗ Fibbed'}
              </span>
              <span className="font-mono text-xs text-silver-500">
                {times[i] === undefined ? '' : formatDuration(times[i])}
              </span>
            </li>
          );
        })}
      </ol>

      {corrections.length > 0 && (
        <section
          aria-labelledby="corrections-title"
          className="w-full rounded-xl border border-border bg-surface p-4 text-sm"
        >
          <h3 id="corrections-title" className="text-silver-300">
            We got something wrong, so everyone gets the point
          </h3>
          {corrections.map((c) => (
            <p key={c.round} className="mt-2 text-silver-100">
              Round {c.round}: {c.note}
            </p>
          ))}
        </section>
      )}

      <div className="flex w-full flex-col items-center gap-3">
        <button
          type="button"
          onClick={share}
          className="rounded-xl bg-metal px-10 py-3 font-semibold text-bg"
        >
          Share
        </button>
        {shared && (
          <p role="status" className="text-xs text-silver-500">
            {shared}
          </p>
        )}
        {shared === 'Copy the text below' && (
          <pre className="w-full overflow-x-auto rounded-xl border border-border bg-surface p-3 text-sm whitespace-pre-wrap">
            {shareText}
          </pre>
        )}
        {archive ? (
          <>
            {game.archive && (
              <p className="text-center text-sm text-silver-300">
                Past puzzles don’t count towards your streak or score history.
              </p>
            )}
            <PastPuzzles label="More past puzzles" />
            <Link href="/" className={pastPuzzlesClass}>
              Today’s Fibble
            </Link>
          </>
        ) : (
          <>
            {todayReady ? <TodayReady /> : <Countdown />}
            <PastPuzzles label="Play past puzzles" />
          </>
        )}
        <HapticsToggle />
      </div>

      {!archive && <PlayerStats stats={stats} streak={streak} total={total} />}

      <section aria-labelledby="tyl-title" className="w-full">
        <h3 id="tyl-title" className="mb-3 text-sm text-silver-300">
          {archive ? 'What you learned' : 'Today you learned'}
        </h3>
        <ul className="flex flex-col gap-3">
          {puzzle.rounds.flatMap((r, ri) => {
            const play = game.rounds[ri];
            // A replaced round's cards are gone, and a faulty round's may be wrong.
            if (!play || wasReplaced(play, r) || isFaulty(r)) return [];
            return (play.result?.truths ?? []).map((t) => (
              <li
                key={`${ri}-${t.index}`}
                className="rounded-xl border border-border bg-surface p-4 text-sm"
              >
                <p className="text-silver-100">{r.statements[t.index]?.text}</p>
                <p className="mt-1 text-silver-500">{t.expansion}</p>
                <a
                  href={t.source.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => trackSourceOpened(game)}
                  className="mt-2 inline-block text-xs text-silver-300 underline underline-offset-4"
                >
                  Wikipedia: {t.source.title} ↗
                </a>
                <a
                  href={articleHistoryUrl(t.source)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-2 ml-3 inline-block text-xs text-silver-500 underline underline-offset-4"
                >
                  Authors
                </a>
              </li>
            ));
          })}
        </ul>
      </section>
    </section>
  );
}
