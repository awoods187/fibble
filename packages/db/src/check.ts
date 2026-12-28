import type { Row, Sql } from './store';

/**
 * Connection and privilege check for a role (`pnpm db:check`). It reports what the
 * connected role can do to each table, so a misconfigured secret shows up as
 * "reader can INSERT" rather than as a surprise in production.
 */

export interface Privileges {
  select: boolean;
  insert: boolean;
  update: boolean;
  delete: boolean;
}

export interface RoleReport {
  role: string;
  database: string;
  tableExists: boolean;
  privileges: Privileges;
  days: number;
  /** Privileges on the reports table (ADR 0014), or null if the table doesn't exist. */
  reports: Privileges | null;
}

export type ExpectedRole = 'fibble_reader' | 'fibble_publisher';

const EXPECTED: Record<ExpectedRole, Privileges> = {
  fibble_reader: { select: true, insert: false, update: false, delete: false },
  fibble_publisher: { select: true, insert: true, update: true, delete: false },
};

const EXPECTED_REPORTS: Record<ExpectedRole, Privileges> = {
  fibble_reader: { select: false, insert: true, update: false, delete: false },
  fibble_publisher: { select: false, insert: false, update: false, delete: false },
};

const asPrivileges = (row: Row | undefined): Privileges => ({
  select: row?.select === true,
  insert: row?.insert === true,
  update: row?.update === true,
  delete: row?.delete === true,
});

export async function checkRole(sql: Sql): Promise<RoleReport> {
  const [who] = await sql`SELECT current_user AS role, current_database() AS database,
    to_regclass('public.puzzles') IS NOT NULL AS table_exists,
    to_regclass('public.reports') IS NOT NULL AS reports_exists`;
  const role = String(who?.role);
  const tableExists = who?.table_exists === true;
  if (!tableExists) {
    return {
      role,
      database: String(who?.database),
      tableExists,
      privileges: asPrivileges(undefined),
      days: 0,
      reports: null,
    };
  }
  const [p] = await sql`SELECT
    has_table_privilege('public.puzzles', 'SELECT') AS select,
    has_table_privilege('public.puzzles', 'INSERT') AS insert,
    has_table_privilege('public.puzzles', 'UPDATE') AS update,
    has_table_privilege('public.puzzles', 'DELETE') AS delete`;
  const [count] = await sql`SELECT count(*)::int AS days FROM puzzles`;
  let reports: Privileges | null = null;
  if (who?.reports_exists === true) {
    const [r] = await sql`SELECT
      has_table_privilege('public.reports', 'SELECT') AS select,
      has_table_privilege('public.reports', 'INSERT') AS insert,
      has_table_privilege('public.reports', 'UPDATE') AS update,
      has_table_privilege('public.reports', 'DELETE') AS delete`;
    reports = asPrivileges(r);
  }
  return {
    role,
    database: String(who?.database),
    tableExists,
    privileges: asPrivileges(p),
    days: Number(count?.days ?? 0),
    reports,
  };
}

/** Problems with a report, for the role it should be. Empty means all good. */
export function problems(report: RoleReport, expected: ExpectedRole): string[] {
  const out: string[] = [];
  if (report.role !== expected) out.push(`connected as ${report.role}, expected ${expected}`);
  if (!report.tableExists)
    out.push('the puzzles table does not exist (run migrations/0001_puzzles.sql)');
  out.push(...mismatches(report.privileges, EXPECTED[expected]));
  if (report.reports) {
    out.push(
      ...mismatches(report.reports, EXPECTED_REPORTS[expected]).map((m) => `on reports, ${m}`),
    );
  } else if (expected === 'fibble_reader') {
    out.push('the reports table does not exist (run migrations/0002_reports.sql)');
  }
  return out;
}

function mismatches(has: Privileges, want: Privileges): string[] {
  return (['select', 'insert', 'update', 'delete'] as const)
    .filter((k) => has[k] !== want[k])
    .map(
      (k) =>
        `${k.toUpperCase()} is ${has[k] ? 'allowed' : 'not allowed'}; it should ${want[k] ? 'be' : 'not be'}`,
    );
}
