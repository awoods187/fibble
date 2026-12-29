import { connection } from 'next/server';
import { GamePage } from '@/components/GamePage';
import { getContentSource } from '@/lib/content';
import { getTodaysPublicPuzzle } from '@/lib/todays-puzzle';

export default async function HomePage() {
  // Render per request: which puzzle is "today" depends on the current time. The client then
  // switches to the player's local date. Only public data (no answers) reaches the client.
  await connection();
  const puzzle = await getTodaysPublicPuzzle(getContentSource(), new Date(), {
    fallbackToFirstSample: process.env.NODE_ENV === 'development',
  });

  return <GamePage puzzle={puzzle} />;
}
