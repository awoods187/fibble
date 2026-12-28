import type { ReportRequest } from '@fibble/shared';
import type { Sql } from './store';

/** A player's report plus the reported card's text, which the server looks up. */
export interface NewReport extends ReportRequest {
  statement: string;
}

/**
 * Problem reports in Postgres (ADR 0014). The app's role can only INSERT here, so this never
 * reads back: no RETURNING, which would need SELECT.
 */
export class ReportStore {
  constructor(private readonly sql: Sql) {}

  async add(r: NewReport): Promise<void> {
    await this.sql`
      INSERT INTO reports (date, round, card, reason, statement)
      VALUES (${r.date}::date, ${r.round}, ${r.card}, ${r.reason}, ${r.statement})`;
  }
}
