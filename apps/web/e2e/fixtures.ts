import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { type Puzzle, PuzzleSchema } from '@fibble/shared';
import { test as base, expect, type Locator, type Page, type Route } from '@playwright/test';
import { EXAMPLE_CONTENT } from './servers';

export { expect };

/** The sample day the tests play. The browser's clock is set to noon on it, in New York. */
export const puzzle: Puzzle = PuzzleSchema.parse(
  JSON.parse(readFileSync(join(EXAMPLE_CONTENT, '2026-11-25.json'), 'utf8')),
);
const NOON = new Date(`${puzzle.date}T17:00:00Z`);

export const test = base.extend<{ watchPage: undefined }>({
  /** Every test also fails if the page throws, or breaks its own Content Security Policy. */
  watchPage: [
    async ({ page, browserName }, run) => {
      const problems: string[] = [];
      page.on('pageerror', (e) => problems.push(e.message));
      page.on('console', (m) => {
        if (m.type() === 'error' && /content.security.policy/i.test(m.text())) {
          problems.push(m.text());
        }
      });
      if (browserName === 'webkit') await allowPlainHttp(page);
      await run(undefined);
      expect(problems).toEqual([]);
    },
    { auto: true },
  ],
});

/**
 * Safari applies `upgrade-insecure-requests` even to localhost, where there's no https, so no
 * script would load. Drop that one rule from the pages it gets; the rest of the policy stays.
 */
export async function allowPlainHttp(page: Page) {
  await page.route('**/*', async (route) => {
    if (route.request().resourceType() !== 'document') return route.fallback();
    const response = await route.fetch();
    const headers = response.headers();
    const csp = headers['content-security-policy']?.replace(/;\s*upgrade-insecure-requests/, '');
    return route.fulfill({
      response,
      headers: { ...headers, 'content-security-policy': csp ?? '' },
    });
  });
}

/** Open today's game. By default as someone who has played before, so it starts at round 1. */
export async function openGame(page: Page, { firstVisit = false } = {}) {
  await page.clock.install({ time: NOON });
  if (!firstVisit) {
    await page.addInitScript(() => localStorage.setItem('fibble:seen-howto', 'true'));
  }
  await page.goto('/');
}

/** The answer to a round (1-5). */
export function lieIn(round: number): number {
  const lie = puzzle.rounds[round - 1]?.lieIndex;
  if (lie === undefined) throw new Error(`The sample day has no round ${round}`);
  return lie;
}

export const roundHeading = (page: Page, round: number) =>
  page.getByRole('heading', { name: `Round ${round}: ${puzzle.rounds[round - 1]?.category}` });

/** A card by its position (0-2). On a phone only the top card of the stack is there. */
export const card = (page: Page, index: number) =>
  page.getByRole('article', { name: `Card ${index + 1}` });

/** Check the reveal names the right fib, then go on to the next round or the results. */
export async function leaveReveal(page: Page, round: number, found: boolean) {
  await expect(page.getByRole('status').first()).toHaveText(found ? '✓ You found it' : '✗ Fibbed!');
  await expect(card(page, lieIn(round))).toHaveAccessibleName(/the fib/);
  await page.getByRole('button', { name: round === 5 ? 'See results' : 'Next round' }).click();
}

/** Pick the first card in every round left to play. */
export async function playFrom(page: Page, round: number) {
  for (let n = round; n <= 5; n++) {
    await expect(roundHeading(page, n)).toBeVisible();
    await answer(page);
    await page.getByRole('button', { name: n === 5 ? 'See results' : 'Next round' }).click();
  }
  await expect(page.getByRole('button', { name: 'Share' })).toBeVisible();
}

/** Answer the round on screen with its first card. */
export async function answer(page: Page) {
  await page.getByRole('button', { name: 'List view' }).click();
  await page.getByRole('radio').first().check();
  await page.getByRole('button', { name: 'Lock in' }).click();
  await expect(page.getByRole('button', { name: /See results|Next round/ })).toBeVisible();
}

/** Leave the page open, and come back to it at another time, as when switching apps. */
export async function comeBackAt(page: Page, time: string) {
  const show = (state: 'visible' | 'hidden') =>
    page.evaluate((now) => {
      Object.defineProperty(document, 'visibilityState', { get: () => now, configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    }, state);
  await show('hidden');
  await page.clock.setSystemTime(time);
  await show('visible');
}

/**
 * Keep answers to a round waiting, as a phone's network can when it wakes: all of them, or only
 * the first `times`. Returns how to let them go.
 */
export async function hold(page: Page, round: number, times?: number): Promise<() => void> {
  let release = () => {};
  const held = new Promise<void>((done) => (release = done));
  const wait = async (route: Route) => {
    await held;
    await route.fallback();
  };
  await page.route(`**/round/${round}/answer`, wait, times === undefined ? {} : { times });
  return release;
}

export const expectScore = (page: Page, score: number) =>
  expect(page.getByLabel(`Score: ${score} out of 5`)).toBeVisible();

/** The names of the anonymous counts the page sends, in order. */
export function recordEvents(page: Page): string[] {
  const events: string[] = [];
  page.on('request', (r) => {
    if (r.url().endsWith('/api/event')) events.push(r.postDataJSON().event);
  });
  return events;
}

/**
 * Drag a card with a finger and let go after a pause, so only the distance counts and not the
 * speed. Chromium gets real touch events, which also proves the page doesn't scroll away with
 * the card; Playwright can't send those to WebKit, so there it's a mouse drag.
 */
export async function drag(target: Locator, by: { x?: number; y?: number }) {
  const page = target.page();
  const box = await target.boundingBox();
  if (!box) throw new Error('The card to drag is not on screen');
  const start = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const end = { x: start.x + (by.x ?? 0) * box.width, y: start.y + (by.y ?? 0) * box.height };
  const steps = [1, 2, 3, 4, 5, 6].map((i) => ({
    x: start.x + ((end.x - start.x) * i) / 6,
    y: start.y + ((end.y - start.y) * i) / 6,
  }));
  const settle = () => page.waitForTimeout(150);

  if (page.context().browser()?.browserType().name() === 'chromium') {
    const cdp = await page.context().newCDPSession(page);
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', at?: { x: number; y: number }) =>
      cdp.send('Input.dispatchTouchEvent', { type, touchPoints: at ? [at] : [] });
    await touch('touchStart', start);
    for (const point of steps) await touch('touchMove', point);
    await settle();
    await touch('touchMove', end);
    await touch('touchEnd');
    await cdp.detach();
  } else {
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    for (const point of steps) await page.mouse.move(point.x, point.y);
    await settle();
    await page.mouse.move(end.x, end.y);
    await page.mouse.up();
  }
}
