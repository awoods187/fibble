import { utcDateString } from '@fibble/shared';
import { unstable_cache } from 'next/cache';
import { getContentSource } from '@/lib/content';
import { handleHealth, hourOf } from '@/lib/health-service';

/** Any query will do. This one also works on days without a puzzle. */
const askDatabase = () => getContentSource().previousDate(utcDateString(new Date()));

/**
 * Asks the database once an hour, however often the site is checked. Neon's free plan sleeps when
 * idle and covers about 400 hours a month: waking it every few minutes would use that up and take
 * the game down. A failure isn't cached, so it's asked again each time until it recovers.
 */
const askHourly = unstable_cache(
  async (_hour: string) => {
    await askDatabase();
    return true;
  },
  ['health-database'],
  { revalidate: 2 * 60 * 60 },
);

/** Whether the site and its database are up: 200 or 503. */
export async function GET() {
  // Sample days come from files, which are always free to read.
  return handleHealth(() =>
    process.env.DATABASE_URL ? askHourly(hourOf(new Date())) : askDatabase(),
  );
}
