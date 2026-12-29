import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ContentSource } from '@/lib/content';
import { type EventName, type EventProperties, handleEvent } from '@/lib/event-service';
import { chooseEventSink, DEFAULT_POSTHOG_HOST, postHogSink } from '@/lib/events';
import { MAX_BODY_BYTES } from '@/lib/puzzle-service';
import { brokenSource, productionLikeSource, realSource } from './helpers';

const NOW = new Date('2026-11-24T12:00:00Z');
const DATE = '2026-11-24';
const ERROR_PAGE = { event: 'error_page_shown', cause: 'server' };
const ANSWERED = { event: 'round_answered', date: DATE, round: 2, correct: true, seconds: 14 };

function setup(source: ContentSource = realSource()) {
  const captured: [EventName, EventProperties][] = [];
  const deferred: (() => Promise<void>)[] = [];
  const sink = {
    capture: async (name: EventName, p: EventProperties) => void captured.push([name, p]),
  };
  const post = async (
    body: unknown,
    { contentType = 'application/json', to = sink as typeof sink | undefined } = {},
  ) => {
    const request = new Request('http://test/api/event', {
      method: 'POST',
      headers: {
        'content-type': contentType,
        'user-agent': 'SecretBrowser/1.0',
        'x-forwarded-for': '203.0.113.9',
      },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    });
    const res = await handleEvent(source, to, request, NOW, (work) => void deferred.push(work));
    const sentBeforeReply = captured.length;
    for (const work of deferred.splice(0)) await work();
    return { res, sentBeforeReply };
  };
  return { captured, post };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('POST /api/event', () => {
  it('counts an archive game under its own name', async () => {
    const { captured, post } = setup();
    const event = { event: 'archive_finished', date: DATE, score: 4 };
    expect((await post(event)).res.status).toBe(202);
    expect(captured).toEqual([['archive_finished', { date: DATE, score: 4, puzzle: 1 }]]);
  });

  it('passes on the event with its puzzle number and category, after replying', async () => {
    const { captured, post } = setup();
    const { res, sentBeforeReply } = await post(ANSWERED);
    expect([res.status, await res.json()]).toEqual([202, { ok: true }]);
    expect(sentBeforeReply).toBe(0);
    const { puzzleNumber } = (await productionLikeSource().getPuzzle(DATE))!;
    expect(captured).toEqual([
      [
        'round_answered',
        {
          date: DATE,
          round: 2,
          correct: true,
          seconds: 14,
          puzzle: puzzleNumber,
          category: 'Science & Nature',
        },
      ],
    ]);
  });

  it('passes on nothing about the request, such as the IP address or browser', async () => {
    const { captured, post } = setup();
    await post(ANSWERED);
    expect(JSON.stringify(captured)).not.toMatch(/203\.0\.113\.9|SecretBrowser/);
  });

  it.each([
    { ...ANSWERED, playerId: 'abc' },
    { ...ANSWERED, round: 6 },
    { ...ANSWERED, event: 'page_viewed' },
    { ...ANSWERED, date: 'today' },
    'not json',
  ])('refuses %j with 400 and counts nothing', async (body) => {
    const { captured, post } = setup();
    expect((await post(body)).res.status).toBe(400);
    expect(captured).toEqual([]);
  });

  it('refuses form and text posts, which other sites could send, and large bodies', async () => {
    const { captured, post } = setup();
    expect((await post(ANSWERED, { contentType: 'text/plain' })).res.status).toBe(415);
    const big = { ...ANSWERED, pad: 'x'.repeat(MAX_BODY_BYTES) };
    expect((await post(big)).res.status).toBe(413);
    expect(captured).toEqual([]);
  });

  it.each(['2026-11-26', '2030-01-01'])(
    'gives unreleased and missing days the same 404 (%s)',
    async (date) => {
      const { captured, post } = setup();
      const { res } = await post({ ...ANSWERED, date });
      expect([res.status, await res.json()]).toEqual([404, { error: 'No puzzle for this date' }]);
      expect(captured).toEqual([]);
    },
  );

  it('never counts sample days', async () => {
    const { captured, post } = setup(productionLikeSource());
    expect((await post(ANSWERED)).res.status).toBe(202);
    expect(captured).toEqual([]);
  });

  it('accepts and drops events when analytics is off', async () => {
    const { post } = setup();
    expect((await post(ANSWERED, { to: undefined })).res.status).toBe(202);
    expect((await post(ERROR_PAGE, { to: undefined })).res.status).toBe(202);
  });

  it('counts the error page even when the database is what broke', async () => {
    const { captured, post } = setup(brokenSource());
    const { res, sentBeforeReply } = await post(ERROR_PAGE);
    expect([res.status, sentBeforeReply]).toEqual([202, 0]);
    expect(captured).toEqual([['error_page_shown', { cause: 'server' }]]);
  });

  // The server sends these two itself: a browser that could would set off Andy's alerts.
  it.each([
    { ...ERROR_PAGE, message: 'free text' },
    { ...ERROR_PAGE, cause: 'free text' },
    { event: 'problem_reported', date: DATE, round: 1, card: 1, reason: 'offensive' },
    { event: 'server_error', route: '/', kind: 'Error' },
  ])('refuses %j with 400', async (body) => {
    const { captured, post } = setup();
    expect((await post(body)).res.status).toBe(400);
    expect(captured).toEqual([]);
  });

  it('still answers when PostHog fails, logging only the kind of error', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { post } = setup();
    const down = {
      capture: async () => {
        throw new TypeError('secret-key refused');
      },
    };
    expect((await post(ANSWERED, { to: down })).res.status).toBe(202);
    expect(log).toHaveBeenCalledWith('Event not counted: TypeError');
  });
});

describe('PostHog sink', () => {
  const reply = (status: number) => vi.fn<typeof fetch>(async () => new Response('{}', { status }));
  const sentBody = (send: ReturnType<typeof reply>, call = 0) =>
    JSON.parse(String(send.mock.calls[call]?.[1]?.body));

  it('sends an anonymous event: no profile, no location', async () => {
    const send = reply(200);
    await postHogSink('test-project', undefined, send).capture('day_finished', { score: 4 });
    expect(String(send.mock.calls[0]?.[0])).toBe(`${DEFAULT_POSTHOG_HOST}/i/v0/e/`);
    expect(sentBody(send)).toEqual({
      api_key: 'test-project',
      event: 'day_finished',
      distinct_id: expect.stringMatching(/^[0-9a-f-]{36}$/),
      properties: { score: 4, $process_person_profile: false, $geoip_disable: true },
    });
  });

  it('uses a new random ID for every event, so two events cannot be linked', async () => {
    const send = reply(200);
    const sink = postHogSink('test-project', 'https://eu.i.posthog.com', send);
    await sink.capture('day_started', {});
    await sink.capture('day_finished', {});
    expect(sentBody(send, 0).distinct_id).not.toBe(sentBody(send, 1).distinct_id);
    expect(String(send.mock.calls[0]?.[0])).toBe('https://eu.i.posthog.com/i/v0/e/');
  });

  it('fails with the status in the error name, which is all that gets logged', async () => {
    const sink = postHogSink('test-project', undefined, reply(401));
    await expect(sink.capture('day_started', {})).rejects.toMatchObject({
      name: 'PostHogError401',
    });
  });

  it('is off without a key, and refuses an unresolved 1Password reference', () => {
    expect(chooseEventSink({})).toBeUndefined();
    expect(chooseEventSink({ POSTHOG_KEY: 'x' })).toBeDefined();
    expect(() => chooseEventSink({ POSTHOG_KEY: 'op://Private/x/y' })).toThrow(/1Password/);
  });
});
