import type { PublicPuzzle } from '@fibble/shared';
import { Game } from './game/Game';
import { SiteFooter } from './SiteFooter';

/** The game under its name: today's, or a past one from the archive. */
export function GamePage({ puzzle, archive }: { puzzle: PublicPuzzle | null; archive?: boolean }) {
  return (
    <main className="mx-auto flex min-h-dvh max-w-6xl flex-col items-center gap-8 px-4 py-8">
      <header className="flex w-full items-center justify-center">
        <h1 className="font-display text-3xl font-semibold tracking-tight text-metal">Fibble</h1>
      </header>

      <Game key={puzzle?.date} initialPuzzle={puzzle} archive={archive} />

      <SiteFooter />
    </main>
  );
}
