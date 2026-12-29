import type { EarlierCorrections } from '@/lib/client/corrections';

/** What was wrong with days the player already finished (ADR 0021). */
export function EarlierMistakes({ days }: { days: EarlierCorrections[] }) {
  if (!days.length) return null;
  return (
    <div role="status" className="mx-auto mb-4 max-w-md text-center text-sm text-silver-300">
      {days.flatMap((day) =>
        day.results.map((r) => (
          <p key={`${day.date}-${r.round}`}>
            Correction to #{day.puzzleNumber}, round {r.round}: {r.correction} Everyone gets the
            point.
          </p>
        )),
      )}
    </div>
  );
}
