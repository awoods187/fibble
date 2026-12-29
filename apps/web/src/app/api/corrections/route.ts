import { handleCorrections } from '@/lib/archive';
import { getContentSource } from '@/lib/content';

/** The days that can still be played on which a mistake was found. Never says what it was. */
export async function GET() {
  return handleCorrections(getContentSource(), new Date());
}
