import type { Page } from '@playwright/test';
import {
  answer,
  comeBackAt,
  expect,
  hold,
  openGame,
  playFrom,
  recordEvents,
  roundHeading,
  test,
} from './fixtures';

/**
 * Past puzzles (ADR 0022). openGame starts at noon on 2026-11-25, Fibble #2 of the samples, so #1
 * is in the archive, #2 is today's and #3 isn't out for this player yet.
 */
const pastPuzzle = (page: Page, n: number) =>
  page.getByRole('link', { name: new RegExp(`^Fibble #${n}\\b`) });
const stats = (page: Page) => page.evaluate(() => localStorage.getItem('fibble:stats'));

test('a past puzzle can be played after today’s, and does not count', async ({ page }) => {
  const events = recordEvents(page);
  await openGame(page);
  await playFrom(page, 1);
  const before = await stats(page);
  expect(before).toContain('"played":1');
  events.length = 0;

  await page.getByRole('link', { name: 'Play past puzzles' }).click();
  await expect(page.getByRole('heading', { name: 'Past puzzles' })).toBeVisible();
  await expect(pastPuzzle(page, 1)).toContainText('Not played');
  await expect(pastPuzzle(page, 1)).toContainText('Tue, Nov 24');
  await expect(page.getByRole('listitem')).toHaveCount(1);

  await pastPuzzle(page, 1).click();
  await expect(page.getByText('Tue, Nov 24')).toBeVisible();
  await playFrom(page, 1);
  await expect(page.getByText('Past puzzles don’t count towards your streak')).toBeVisible();
  await expect(page.getByText('Score history', { exact: true })).toBeHidden();
  await expect(page.getByText('Next Fibble in')).toBeHidden();
  expect(await stats(page)).toBe(before);
  expect(events).toEqual(['archive_started', 'archive_finished']);

  await page.getByRole('link', { name: 'More past puzzles' }).click();
  await expect(pastPuzzle(page, 1)).toContainText(/\d\/5/);
  await pastPuzzle(page, 1).click();
  await expect(page.getByRole('button', { name: 'Share' })).toBeVisible();
  await page.getByRole('link', { name: 'Today’s Fibble' }).click();
  await expect(page.getByText('Score history', { exact: true })).toBeVisible();
  expect(await stats(page)).toBe(before);
  expect(events).toEqual(['archive_started', 'archive_finished']);
});

test('a new visitor on a day with no puzzle can play a past one', async ({ page }) => {
  await page.route('**/api/puzzle/2026-11-25', (r) => r.fulfill({ status: 404, json: {} }));
  await openGame(page, { firstVisit: true });
  await expect(page.getByText('No Fibble today.')).toBeVisible();
  await page.getByRole('link', { name: 'Play a past one' }).click();
  await pastPuzzle(page, 1).click();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await page.getByRole('button', { name: 'Skip', exact: true }).click();
  await playFrom(page, 1);
  expect(await stats(page)).toBeNull();
});

test('a half-played past puzzle is kept, and says so in the list', async ({ page }) => {
  await openGame(page);
  await page.goto('/archive/2026-11-24');
  await answer(page);
  await page.getByRole('button', { name: 'Next round' }).click();
  await page.getByRole('link', { name: 'Past puzzles' }).click();
  await expect(pastPuzzle(page, 1)).toContainText('In progress');
  await pastPuzzle(page, 1).click();
  await expect(roundHeading(page, 2)).toBeVisible();
});

test('a past puzzle left open overnight never looks for the new day', async ({ page }) => {
  await openGame(page);
  await page.goto('/archive/2026-11-24');
  await expect(roundHeading(page, 1)).toBeVisible();
  const asked: string[] = [];
  page.on('request', (r) => asked.push(new URL(r.url()).pathname));
  await page.clock.setSystemTime('2026-11-26T13:00:00Z');
  await page.evaluate(() => void document.dispatchEvent(new Event('visibilitychange')));
  await page.clock.runFor(3000);
  // Checked by the server too, so anything asked before it has been seen by now.
  await answer(page);
  expect(asked).toContain('/api/puzzle/2026-11-24/round/1/answer');
  expect(asked).not.toContain('/api/puzzle/2026-11-26');
  await expect(page.getByText('A new Fibble is ready.')).toBeHidden();
});

test('today’s puzzle always counts, even opened by its archive address', async ({ page }) => {
  await openGame(page);
  for (const date of ['2026-11-25', '2026-11-26']) {
    await page.goto(`/archive/${date}`);
    await expect(page).toHaveURL('/');
    await expect(page.getByText('#2', { exact: true })).toBeVisible();
  }
  await playFrom(page, 1);
  expect(await stats(page)).toContain('"played":1');
});

test('an address with no puzzle gets the 404 page', async ({ page }) => {
  for (const date of ['2026-11-01', '2030-01-01', 'yesterday']) {
    expect((await page.goto(`/archive/${date}`))?.status()).toBe(404);
  }
});

test('before there is a past puzzle, the list says when there will be', async ({ page }) => {
  await openGame(page);
  await page.clock.setSystemTime('2026-11-24T17:00:00Z');
  await page.goto('/archive');
  await expect(page.getByText('None yet.')).toBeVisible();
});

test('the daily page never shows an archive game as one that counted', async ({ page }) => {
  await openGame(page);
  await page.goto('/archive/2026-11-24');
  await playFrom(page, 1);
  // A flight west: the puzzle that was yesterday's is now today's.
  await page.clock.setSystemTime('2026-11-24T17:00:00Z');
  await page.goto('/');
  await expect(page.getByText('#1', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Share' })).toBeVisible();
  await expect(page.getByText('Past puzzles don’t count towards your streak')).toBeVisible();
  await expect(page.getByText('Score history', { exact: true })).toBeHidden();
});

test('a list left open catches up when the player comes back', async ({ page }) => {
  await openGame(page);
  await page.goto('/archive');
  await expect(page.getByRole('listitem')).toHaveCount(1);
  await comeBackAt(page, '2026-11-26T13:00:00Z');
  await expect(page.getByRole('listitem')).toHaveCount(2);
  await expect(pastPuzzle(page, 2)).toBeVisible();
});

/** Lock in the first card without waiting for the answer. */
async function lockIn(page: Page) {
  await page.getByRole('button', { name: 'List view' }).click();
  await page.getByRole('radio').first().check();
  await page.getByRole('button', { name: 'Lock in' }).click();
  await expect(page.getByText('Checking…')).toBeVisible();
}

test('an answer still being checked is not lost by going to the list', async ({ page }) => {
  await openGame(page);
  await page.goto('/archive/2026-11-24');
  for (let round = 1; round <= 4; round++) {
    await answer(page);
    await page.getByRole('button', { name: 'Next round' }).click();
  }
  const release = await hold(page, 5);
  await lockIn(page);
  await page.getByRole('link', { name: 'Past puzzles' }).click();
  await expect(pastPuzzle(page, 1)).toContainText('In progress');
  release();
  await expect(pastPuzzle(page, 1)).toContainText(/\d\/5/);
});

test('a slow answer never undoes what was played since', async ({ page }) => {
  await openGame(page);
  await page.goto('/archive/2026-11-24');
  const release = await hold(page, 1, 1);
  await lockIn(page);
  await page.getByRole('link', { name: 'Past puzzles' }).click();
  // Opening it again asks again, and this time the answer comes.
  await pastPuzzle(page, 1).click();
  await page.getByRole('button', { name: 'Next round' }).click();
  await playFrom(page, 2);
  const late = page.waitForResponse('**/round/1/answer');
  release();
  await (await late).finished();
  await page.getByRole('link', { name: 'More past puzzles' }).click();
  await expect(pastPuzzle(page, 1)).toContainText(/\d\/5/);
  await page.reload();
  await expect(pastPuzzle(page, 1)).toContainText(/\d\/5/);
});

test('a puzzle that closes while it is open says so', async ({ page }) => {
  await openGame(page);
  await page.goto('/archive/2026-11-24');
  await expect(roundHeading(page, 1)).toBeVisible();
  await page.route('**/round/1/answer', (r) => r.fulfill({ status: 404, json: {} }));
  await page.getByRole('button', { name: 'List view' }).click();
  await page.getByRole('radio').first().check();
  await page.getByRole('button', { name: 'Lock in' }).click();
  await expect(page.getByText('This puzzle has closed')).toBeVisible();
  await expect(page.getByText('Check your connection')).toBeHidden();
  await page.getByRole('link', { name: 'Play another past puzzle' }).click();
  await expect(page.getByRole('heading', { name: 'Past puzzles' })).toBeVisible();
});
