import type { Instrumentation } from 'next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Args = Parameters<Instrumentation.onRequestError>;

const REQUEST: Args[1] = {
  path: '/api/puzzle/2026-11-24?from=secret-query',
  method: 'GET',
  headers: { 'user-agent': 'SecretBrowser/1.0', 'x-forwarded-for': '203.0.113.9' },
};
const CONTEXT: Args[2] = {
  routerKind: 'App Router',
  routePath: '/api/puzzle/[date]',
  routeType: 'route',
  renderSource: 'react-server-components',
  revalidateReason: undefined,
};

describe('server errors', () => {
  const send = vi.fn<typeof fetch>(async () => new Response('{}'));
  const sent = () => send.mock.calls.map((c) => JSON.parse(String(c[1]?.body)));

  /** Loads the modules afresh, like a new server. */
  const load = async (key = 'test-project') => {
    vi.resetModules();
    vi.stubEnv('POSTHOG_KEY', key);
    return {
      ...(await import('@/instrumentation')),
      ...(await import('@/lib/server-errors')),
    };
  };

  beforeEach(() => {
    send.mockClear();
    vi.stubGlobal('fetch', send);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("counts the route and the error's class, and nothing about the request", async () => {
    const { onRequestError } = await load();
    await onRequestError(new TypeError('secret-host refused'), REQUEST, CONTEXT);
    expect(sent()).toMatchObject([
      { event: 'server_error', properties: { route: '/api/puzzle/[date]', kind: 'TypeError' } },
    ]);
    expect(JSON.stringify(sent())).not.toMatch(/secret-|SecretBrowser|203\.0\.113\.9|2026-11-24/);
  });

  it('copes with something thrown that is not an error', async () => {
    const { onRequestError } = await load();
    await onRequestError('secret-host refused', REQUEST, CONTEXT);
    expect(sent()[0].properties.kind).toBe('unknown');
  });

  it('counts the same error once a minute, and different ones separately', async () => {
    const { countServerError, QUIET_MS } = await load();
    const capture = vi.fn(async () => {});
    const at = (now: number, route = '/', error: Error = new Error('x')) =>
      countServerError({ capture }, route, error, now);
    await at(0);
    await at(QUIET_MS - 1);
    expect(capture).toHaveBeenCalledTimes(1);
    await at(1, '/about');
    await at(1, '/', new TypeError('x'));
    expect(capture).toHaveBeenCalledTimes(3);
    await at(QUIET_MS);
    expect(capture).toHaveBeenCalledTimes(4);
  });

  it('is off without a key, and a bad key only turns it off', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const off = await load('');
    await off.noteServerError('/', new Error('x'));
    expect(log).not.toHaveBeenCalled();
    const bad = await load('op://Private/x/y');
    await bad.noteServerError('/', new Error('x'));
    expect(log.mock.calls).toEqual([['Counting is off: MissingSecretError']]);
    expect(send).not.toHaveBeenCalled();
  });

  it('never throws when PostHog is down', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    send.mockRejectedValueOnce(new TypeError('secret-key refused'));
    const { noteServerError } = await load();
    await noteServerError('/', new Error('x'));
    expect(log.mock.calls).toEqual([['Event not counted: TypeError']]);
  });
});
