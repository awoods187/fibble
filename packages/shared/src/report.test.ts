import { describe, expect, it } from 'vitest';
import { REPORT_REASON_LABELS, reasonsFor } from './report';
import { ReportReasonSchema, ReportRequestSchema } from './schema';

describe('problem reports', () => {
  it('offers only the reasons that fit the card', () => {
    expect(reasonsFor(true)).toEqual(['lie-true', 'offensive']);
    expect(reasonsFor(false)).toEqual(['truth-wrong', 'offensive']);
  });

  it('has a label for every reason', () => {
    expect(Object.keys(REPORT_REASON_LABELS).sort()).toEqual(
      [...ReportReasonSchema.options].sort(),
    );
  });

  it('accepts a report and refuses extra fields, so nothing about the player slips in', () => {
    const ok = { date: '2026-11-24', round: 5, card: 2, reason: 'offensive' };
    expect(ReportRequestSchema.safeParse(ok).success).toBe(true);
    expect(ReportRequestSchema.safeParse({ ...ok, email: 'a@b.c' }).success).toBe(false);
  });
});
