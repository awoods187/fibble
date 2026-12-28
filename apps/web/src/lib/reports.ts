import { connect, readSecret, ReportStore } from '@fibble/db';
import type { ReportSink } from './report-service';

let sink: ReportSink | undefined;

/** Reports go to Postgres when `DATABASE_URL` is set; previews and local development log them. */
export function chooseReportSink(
  env: Record<string, string | undefined> = process.env,
): ReportSink {
  if (env.DATABASE_URL) return new ReportStore(connect(readSecret('DATABASE_URL', env)));
  return {
    add: async ({ date, round, card, reason }) =>
      console.info(`Problem report (not stored): ${date} round ${round} card ${card}: ${reason}`),
  };
}

export function getReportSink(): ReportSink {
  sink ??= chooseReportSink();
  return sink;
}
