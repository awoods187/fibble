import type { NewReport } from '@fibble/db';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { submitReport } from '@/lib/client/api';
import type { EventName, EventProperties } from '@/lib/event-service';
import { MAX_BODY_BYTES } from '@/lib/puzzle-service';
import { handleReport } from '@/lib/report-service';
import { chooseReportSink } from '@/lib/reports';
import { productionLikeSource, realSource } from './helpers';

const NOW = new Date('2026-11-24T12:00:00Z');
const REPORT = { date: '2026-11-24', round: 2, card: 1, reason: 'offensive' };

function setup(source = productionLikeSource() as ReturnType<typeof realSource>) {
  const stored: NewReport[] = [];
  const sink = { add: async (r: NewReport) => void stored.push(r) };
  const counted: [EventName, EventProperties][] = [];
  const events = {
    capture: async (name: EventName, p: EventProperties) => void counted.push([name, p]),
  };
  const deferred: (() => Promise<void>)[] = [];
  const post = (body: unknown, contentType = 'application/json', to = sink, count = events) =>
    handleReport(
      source,
      to,
      count,
      new Request('http://test/api/report', {
        method: 'POST',
        headers: { 'content-type': contentType },
        body: typeof body === 'string' ? body : JSON.stringify(body),
      }),
      NOW,
      (work) => void deferred.push(work),
    );
  /** What runs once the reply has been sent. */
  const afterReply = async () => {
    for (const work of deferred.splice(0)) await work();
  };
  return { stored, counted, post, afterReply };
}

describe('POST /api/report', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("stores the report with the card's text, and nothing else", async () => {
    const { stored, post } = setup();
    const res = await post(REPORT);
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ ok: true });
    const puzzle = (await productionLikeSource().getPuzzle('2026-11-24'))!;
    expect(stored).toEqual([{ ...REPORT, statement: puzzle.rounds[1]!.statements[1]!.text }]);
  });

  it("counts a stored report for the alert, after replying and without the card's text", async () => {
    const { stored, counted, post, afterReply } = setup(realSource());
    expect((await post(REPORT)).status).toBe(201);
    expect([stored.length, counted.length]).toEqual([1, 0]);
    await afterReply();
    const puzzle = (await productionLikeSource().getPuzzle('2026-11-24'))!.puzzleNumber;
    expect(counted).toEqual([
      ['problem_reported', { date: '2026-11-24', round: 2, card: 2, reason: 'offensive', puzzle }],
    ]);
  });

  it('counts nothing for sample days, replaced cards or reports that were not stored', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const sample = setup();
    await sample.post(REPORT);
    await sample.afterReply();
    expect(sample.counted).toEqual([]);

    const real = setup(realSource());
    await real.post({ ...REPORT, fingerprint: '00000000' });
    await real.post(REPORT, 'application/json', {
      add: async () => {
        throw new Error('down');
      },
    });
    await real.afterReply();
    expect(real.counted).toEqual([]);
  });

  it('stores the report as usual when PostHog is down', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { stored, post, afterReply } = setup(realSource());
    const res = await post(REPORT, 'application/json', undefined, {
      capture: async () => {
        throw new TypeError('secret-key refused');
      },
    });
    await afterReply();
    expect([res.status, stored.length]).toEqual([201, 1]);
    expect(log.mock.calls).toEqual([['Event not counted: TypeError']]);
  });

  it("answers the same for every card and reason, so it can't hint at the lie", async () => {
    const { post } = setup();
    for (const card of [0, 1, 2]) {
      for (const reason of ['truth-wrong', 'lie-true', 'offensive']) {
        const res = await post({ ...REPORT, card, reason });
        expect([res.status, await res.json()]).toEqual([201, { ok: true }]);
      }
    }
  });

  it('ignores a report about cards that were already replaced', async () => {
    const { stored, post } = setup();
    expect((await post({ ...REPORT, fingerprint: '00000000' })).status).toBe(201);
    expect(stored).toEqual([]);
  });

  it.each([
    { ...REPORT, round: 0 },
    { ...REPORT, round: 6 },
    { ...REPORT, card: 3 },
    { ...REPORT, reason: 'boring' },
    { ...REPORT, date: 'today' },
    { ...REPORT, comment: 'free text' },
    'not json',
  ])('refuses %j with 400 and stores nothing', async (body) => {
    const { stored, post } = setup();
    expect((await post(body)).status).toBe(400);
    expect(stored).toEqual([]);
  });

  it.each(['2026-11-26', '2030-01-01'])(
    'gives unreleased and missing days the same 404 (%s)',
    async (date) => {
      const { stored, post } = setup();
      const res = await post({ ...REPORT, date });
      expect([res.status, await res.json()]).toEqual([404, { error: 'No puzzle for this date' }]);
      expect(stored).toEqual([]);
    },
  );

  it('refuses form and text posts, which other sites could send, and large bodies', async () => {
    const { stored, post } = setup();
    expect((await post(REPORT, 'text/plain')).status).toBe(415);
    expect((await post({ ...REPORT, pad: 'x'.repeat(MAX_BODY_BYTES) })).status).toBe(413);
    expect(stored).toEqual([]);
  });

  it('returns 503 when the database fails, without logging the error text', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { post } = setup();
    const res = await post(REPORT, 'application/json', {
      add: async () => {
        throw new Error('secret-host refused');
      },
    });
    expect(res.status).toBe(503);
    expect(JSON.stringify([await res.json(), log.mock.calls])).not.toContain('secret-host');
  });

  it('only logs reports when there is no database', async () => {
    const log = vi.spyOn(console, 'info').mockImplementation(() => {});
    const report = { ...REPORT, statement: 'x' } as NewReport;
    await chooseReportSink({}).add(report);
    expect(log).toHaveBeenCalledOnce();
  });

  it('client: posts the report and throws if it was not stored', async () => {
    const f = vi.fn(async () => new Response('{}', { status: 503 }));
    vi.stubGlobal('fetch', f);
    await expect(submitReport(REPORT as Parameters<typeof submitReport>[0])).rejects.toThrow(/503/);
    expect(f).toHaveBeenCalledWith(
      '/api/report',
      expect.objectContaining({ method: 'POST', body: JSON.stringify(REPORT) }),
    );
  });
});
