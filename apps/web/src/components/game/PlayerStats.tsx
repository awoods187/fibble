import type { Stats } from '@fibble/shared';

interface Props {
  stats: Stats;
  /** The streak to show, which is 0 once a day was missed. */
  streak: number;
  /** The score just made, picked out in the histogram. */
  total: number;
}

/** Streaks and the score histogram (PRD F8). */
export function PlayerStats({ stats, streak, total }: Props) {
  const maxBar = Math.max(1, ...stats.histogram);
  return (
    <>
      <dl className="grid w-full grid-cols-4 gap-2 text-center">
        {[
          ['Played', stats.played],
          ['Streak', streak],
          ['Best streak', stats.maxStreak],
          ['Perfect days', stats.perfectDays],
        ].map(([label, value]) => (
          <div key={label} className="rounded-xl border border-border bg-surface p-3">
            <dd className="font-display text-2xl font-semibold text-silver-100">{value}</dd>
            <dt className="text-xs text-silver-500">{label}</dt>
          </div>
        ))}
      </dl>

      <figure className="w-full" aria-label="Score history">
        <figcaption className="mb-2 text-sm text-silver-300">Score history</figcaption>
        <ol className="flex flex-col gap-1">
          {stats.histogram.map((n, s) => (
            <li key={s} className="flex items-center gap-2 text-xs">
              <span className="w-8 text-right font-mono text-silver-500">{s}/5</span>
              <span
                className={`h-5 rounded-sm px-1.5 text-right leading-5 ${s === total ? 'bg-silver-300 text-bg' : 'bg-surface-raised text-silver-300'}`}
                style={{ width: `${Math.max(8, (n / maxBar) * 100)}%` }}
              >
                {n}
              </span>
            </li>
          ))}
        </ol>
      </figure>
    </>
  );
}
