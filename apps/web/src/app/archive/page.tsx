import type { Metadata } from 'next';
import Link from 'next/link';
import { connection } from 'next/server';
import { ArchiveList } from '@/components/ArchiveList';
import { SiteFooter } from '@/components/SiteFooter';
import { getArchiveDays } from '@/lib/archive';
import { getContentSource } from '@/lib/content';

export const metadata: Metadata = {
  title: 'Past puzzles · Fibble',
  description: 'Missed a day? Play recent Fibbles.',
};

/** The free archive (PRD F17, ADR 0022): recent puzzles, and how this player did on each. */
export default async function ArchivePage() {
  // Render per request: which days are open depends on the current time.
  await connection();
  const days = await getArchiveDays(getContentSource(), new Date());

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col gap-8 px-5 py-8">
      <header className="flex items-center justify-between">
        <Link href="/" className="font-display text-3xl font-semibold tracking-tight text-metal">
          Fibble
        </Link>
        <Link
          href="/"
          className="rounded-xl border border-border px-4 py-2 text-sm text-silver-300 hover:border-silver-500"
        >
          Today’s Fibble
        </Link>
      </header>

      <div className="flex flex-col gap-2">
        <h1 className="font-display text-2xl font-semibold text-silver-100">Past puzzles</h1>
        <p className="text-sm text-silver-300">
          Missed a day? Play it here. These don’t count towards your streak or score history.
        </p>
      </div>

      <ArchiveList days={days} />

      <SiteFooter />
    </main>
  );
}
