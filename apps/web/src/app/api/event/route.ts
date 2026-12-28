import { after } from 'next/server';
import { getContentSource } from '@/lib/content';
import { handleEvent } from '@/lib/event-service';
import { getEventSink } from '@/lib/events';

/** Counts one anonymous game event ({ event, date, … }; ADR 0016). */
export async function POST(request: Request) {
  return handleEvent(getContentSource(), getEventSink(), request, new Date(), after);
}
