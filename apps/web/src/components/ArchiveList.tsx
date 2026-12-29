'use client';

import {
  formatPuzzleDate,
  type GameState,
  localDateString,
  progress,
  ROUNDS_PER_PUZZLE,
  score,
} from '@fibble/shared';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import type { ArchiveDay } from '@/lib/archive';
import { GAME_SAVED, loadGame } from '@/lib/client/storage';

type Row = ArchiveDay & { game: GameState | undefined };

function status(game: GameState | undefined): string {
  const how = progress(game);
  if (game && how === 'finished') return `${score(game)}/${ROUNDS_PER_PUZZLE}`;
  return how === 'started' ? 'In progress' : 'Not played';
}

/** The days before the player's own today, with their score on each from this browser. */
export function ArchiveList({ days }: { days: ArchiveDay[] }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const router = useRouter();
  // Only the browser knows the player's date and saved games.
  useEffect(() => {
    const read = () => {
      const today = localDateString(new Date());
      const past = days.filter((d) => d.date < today);
      setRows(past.map((d) => ({ ...d, game: loadGame(d.date) })));
    };
    // An installed app can sit in memory for days, so ask again which ones are open.
    const onReturn = () => {
      if (document.visibilityState !== 'visible') return;
      read();
      router.refresh();
    };
    const onPageShow = (e: PageTransitionEvent) => {
      if (e.persisted) onReturn();
    };
    read();
    document.addEventListener('visibilitychange', onReturn);
    window.addEventListener('pageshow', onPageShow);
    // Saved by another tab, or by the game just left.
    window.addEventListener('storage', read);
    window.addEventListener(GAME_SAVED, read);
    return () => {
      document.removeEventListener('visibilitychange', onReturn);
      window.removeEventListener('pageshow', onPageShow);
      window.removeEventListener('storage', read);
      window.removeEventListener(GAME_SAVED, read);
    };
  }, [days, router]);

  if (!rows) {
    return (
      <p role="status" className="text-silver-500">
        Loading…
      </p>
    );
  }
  if (!rows.length) {
    return <p className="text-silver-300">None yet. Each Fibble shows up here the day after.</p>;
  }
  return (
    <ul className="flex flex-col gap-3">
      {rows.map(({ date, puzzleNumber, game }) => (
        <li key={date}>
          <Link
            href={`/archive/${date}`}
            prefetch={false}
            className="flex items-center justify-between gap-4 rounded-xl border border-border bg-surface px-4 py-3 hover:border-silver-500"
          >
            <span className="flex flex-col">
              <span className="font-semibold text-silver-100">Fibble #{puzzleNumber}</span>
              <span className="text-sm text-silver-500">{formatPuzzleDate(date)}</span>
            </span>
            <span className="font-mono text-sm text-silver-300">{status(game)}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
