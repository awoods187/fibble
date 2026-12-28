import type { ReportReason } from './schema';

/** What each report reason says on its button. */
export const REPORT_REASON_LABELS: Record<ReportReason, string> = {
  'truth-wrong': 'This isn’t true',
  'lie-true': 'This is actually true',
  offensive: 'It’s offensive',
};

/** The reasons that make sense for a revealed card. */
export function reasonsFor(isLie: boolean): ReportReason[] {
  return [isLie ? 'lie-true' : 'truth-wrong', 'offensive'];
}
