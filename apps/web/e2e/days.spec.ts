import type { Page } from '@playwright/test';
import { expect, openGame, roundHeading, test } from './fixtures';

/**
 * Pages left open into another day, and days with no puzzle (ADR 0019). openGame starts at noon on
 * 2026-11-25, Fibble #2 of the samples; #3 is the day after.
 */
const NEXT_MORNING = '2026-11-26T13:00:00Z';
const TWO_DAYS_ON = '2026-11-27T13:00:00Z';

const number = (page: Page, n: number) => page.getByText(`#${n}`, { exact: true });
const offer = (page: Page) => page.getByText('A new Fibble is ready.');
const stat = (page: Page, name: string) =>
  page
    .locator('dl > div')
    .filter({ has: page.getByText(name, { exact: true }) })
    .locator('dd');

/** Let tests hide the page, as switching apps does. */
test.beforeEach(({ page }) =>
  page.addInitScript(() => {
    let state = 'visible';
    Object.defineProperty(document, 'visibilityState', { get: () => state });
    window.addEventListener('test:visibility', (e) => {
      state = (e as CustomEvent<string>).detail;
      document.dispatchEvent(new Event('visibilitychange'));
    });
  }),
);
const setVisibility = (page: Page, state: 'visible' | 'hidden') =>
  page.evaluate(
    (detail) => void window.dispatchEvent(new CustomEvent('test:visibility', { detail })),
    state,
  );

/** Leave the page open, and come back to it at another time. */
async function comeBackAt(page: Page, time: string) {
  await setVisibility(page, 'hidden');
  await page.clock.setSystemTime(time);
  await setVisibility(page, 'visible');
}

/** Pick the first card in every round left to play. */
async function playFrom(page: Page, round: number) {
  for (let n = round; n <= 5; n++) {
    await expect(roundHeading(page, n)).toBeVisible();
    await answer(page);
    await page.getByRole('button', { name: n === 5 ? 'See results' : 'Next round' }).click();
  }
  await expect(page.getByText('Today you learned')).toBeVisible();
}
async function answer(page: Page) {
  await page.getByRole('button', { name: 'List view' }).click();
  await page.getByRole('radio').first().check();
  await page.getByRole('button', { name: 'Lock in' }).click();
  await expect(page.getByRole('button', { name: /See results|Next round/ })).toBeVisible();
}

const noPuzzleOn = (page: Page, date: string) =>
  page.route(`**/api/puzzle/${date}`, (route) => route.fulfill({ status: 404, json: {} }));

test('coming back to a finished game the next day starts the new one', async ({ page }) => {
  await openGame(page);
  await playFrom(page, 1);
  await comeBackAt(page, NEXT_MORNING);
  await expect(number(page, 3)).toBeVisible();
  await expect(roundHeading(page, 1)).toBeVisible();
});

test('midnight on the results screen offers the new day instead of leaving', async ({ page }) => {
  await openGame(page);
  await playFrom(page, 1);
  await page.clock.setSystemTime('2026-11-26T05:00:01Z');
  await expect(page.getByText('Today’s Fibble is ready.')).toBeVisible();
  await expect(number(page, 2)).toBeVisible();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(number(page, 3)).toBeVisible();
});

test("yesterday's half-finished game can still be finished for the streak", async ({ page }) => {
  await openGame(page);
  await answer(page);
  await page.getByRole('button', { name: 'Next round' }).click();
  await comeBackAt(page, NEXT_MORNING);
  await expect(offer(page)).toBeVisible();
  await expect(number(page, 2)).toBeVisible();

  await playFrom(page, 2);
  await expect(stat(page, 'Streak')).toHaveText('1');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(number(page, 3)).toBeVisible();
  await playFrom(page, 1);
  await expect(stat(page, 'Streak')).toHaveText('2');
});

test('a game with nothing marked yet is kept too, until it is too old', async ({ page }) => {
  await openGame(page);
  await expect(roundHeading(page, 1)).toBeVisible();
  await comeBackAt(page, NEXT_MORNING);
  await expect(offer(page)).toBeVisible();
  await expect(number(page, 2)).toBeVisible();

  await comeBackAt(page, TWO_DAYS_ON);
  await expect(page.getByText('No Fibble today.')).toBeVisible();
});

test('results nobody has seen yet are not skipped', async ({ page }) => {
  await openGame(page);
  for (let n = 1; n <= 5; n++) {
    await answer(page);
    if (n < 5) await page.getByRole('button', { name: 'Next round' }).click();
  }
  await comeBackAt(page, NEXT_MORNING);
  await expect(offer(page)).toBeVisible();
  await page.getByRole('button', { name: 'See results' }).click();
  await expect(page.getByRole('button', { name: 'Share' })).toBeVisible();
});

test('a day with no puzzle leaves yesterday playable, and the next visit says so', async ({
  page,
}) => {
  await noPuzzleOn(page, '2026-11-26');
  await openGame(page);
  await expect(roundHeading(page, 1)).toBeVisible();
  const asked = page.waitForResponse('**/api/puzzle/2026-11-26');
  await comeBackAt(page, NEXT_MORNING);
  await asked;
  await expect(roundHeading(page, 1)).toBeVisible();
  await expect(offer(page)).toBeHidden();
  await playFrom(page, 1);

  await page.reload();
  await expect(page.getByText('No Fibble today.')).toBeVisible();
  await expect(page.getByText('Days without a puzzle don’t break your streak.')).toBeVisible();

  // Published late: the open page finds it when the player looks again.
  await page.unroute('**/api/puzzle/2026-11-26');
  await comeBackAt(page, '2026-11-26T15:00:00Z');
  await expect(number(page, 3)).toBeVisible();
});

test('a streak carries on across days with no puzzle', async ({ page }) => {
  await page.addInitScript(() =>
    localStorage.setItem(
      'fibble:stats',
      JSON.stringify({
        version: 1,
        played: 3,
        currentStreak: 3,
        maxStreak: 3,
        perfectDays: 0,
        histogram: [0, 0, 0, 3, 0, 0],
        lastCompletedDate: '2026-11-21',
      }),
    ),
  );
  await page.route('**/api/puzzle/2026-11-25', async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      json: { ...(await response.json()), previousDate: '2026-11-21' },
    });
  });
  await openGame(page);
  await playFrom(page, 1);
  await expect(stat(page, 'Streak')).toHaveText('4');
});

test('an app from before an update still moves on', async ({ page }) => {
  await openGame(page);
  await playFrom(page, 1);
  // The new day's puzzle has a field this version doesn't know. Reloading would bring the update.
  await page.route(
    '**/api/puzzle/2026-11-26',
    async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, json: { ...(await response.json()), aNewField: 1 } });
    },
    { times: 1 },
  );
  await comeBackAt(page, NEXT_MORNING);
  await expect(number(page, 3)).toBeVisible();
});

test("a puzzle that can't be loaded is not called missing", async ({ page }) => {
  await page.route('**/api/puzzle/*', (route) => route.abort(), { times: 1 });
  await openGame(page);
  await expect(page.getByText('Couldn’t load today’s Fibble.')).toBeVisible();
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(roundHeading(page, 1)).toBeVisible();
});
