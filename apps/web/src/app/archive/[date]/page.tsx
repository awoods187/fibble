import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { connection } from 'next/server';
import { GamePage } from '@/components/GamePage';
import { getArchivePuzzle } from '@/lib/archive';
import { getContentSource } from '@/lib/content';

export const metadata: Metadata = { title: 'Past puzzle · Fibble' };

/** One past puzzle. Dates that are closed, not out yet or have no puzzle all get the same 404. */
export default async function ArchivePuzzlePage({ params }: { params: Promise<{ date: string }> }) {
  await connection();
  const { date } = await params;
  const puzzle = await getArchivePuzzle(getContentSource(), date, new Date());
  if (!puzzle) notFound();
  return <GamePage puzzle={puzzle} archive />;
}
