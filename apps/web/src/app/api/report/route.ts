import { getContentSource } from '@/lib/content';
import { handleReport } from '@/lib/report-service';
import { getReportSink } from '@/lib/reports';

/** Stores a problem report about one revealed card ({ date, round, card, reason }). */
export async function POST(request: Request) {
  return handleReport(getContentSource(), getReportSink(), request, new Date());
}
