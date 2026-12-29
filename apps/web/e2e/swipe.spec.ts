import type { Locator } from '@playwright/test';
import {
  card,
  drag,
  expect,
  expectScore,
  leaveReveal,
  lieIn,
  openGame,
  recordEvents,
  roundHeading,
  test,
} from './fixtures';

/** The phone layout: a stack of cards. Runs on the two phone projects only. */

/** Drag right, then check the card's place: one that flew off still counts as "visible". */
async function dragAndSpringBack(target: Locator, x: number) {
  const before = await target.boundingBox();
  await drag(target, { x });
  await expect.poll(() => target.boundingBox()).toEqual(before);
}

test('a full day by swiping, every fib found', async ({ page }) => {
  const events = recordEvents(page);
  await openGame(page);
  for (let round = 1; round <= 5; round++) {
    await expect(roundHeading(page, round)).toBeVisible();
    for (let i = 0; i < lieIn(round); i++) await drag(card(page, i), { x: 0.5 });
    await drag(card(page, lieIn(round)), { x: -0.5 });
    await leaveReveal(page, round, true);
  }
  await expectScore(page, 5);
  expect(events).toEqual(['day_started', ...Array(5).fill('round_answered'), 'day_finished']);
});

test('swiping up puts the card at the back', async ({ page }) => {
  await openGame(page);
  for (const i of [0, 1, 2]) await drag(card(page, i), { y: -0.5 });
  await expect(card(page, 0)).toBeVisible();
});

test('a short drag springs back and marks nothing', async ({ page }) => {
  await openGame(page);
  await dragAndSpringBack(card(page, 0), 0.2);
  await expect(page.getByLabel('Truth tray')).toBeHidden();
});

test('the last card refuses Truth, and a truth can be taken back', async ({ page }) => {
  await openGame(page);
  await drag(card(page, 0), { x: 0.5 });
  await drag(card(page, 1), { x: 0.5 });
  await dragAndSpringBack(card(page, 2), 0.5);
  await expect(page.getByText('One of these is a fib.')).toBeVisible();

  await page.getByRole('button', { name: 'Card 1 marked truth' }).click();
  await expect(page.getByText('One of these is a fib.')).toBeHidden();
});

test('the buttons under the card play a round too', async ({ page }) => {
  await openGame(page);
  await page.getByRole('button', { name: 'Skip' }).click();
  await expect(card(page, 1)).toBeVisible();
  await page.getByRole('button', { name: 'Truth →' }).click();
  await expect(card(page, 2)).toBeVisible();
  await page.getByRole('button', { name: '← Lie' }).click();
  await leaveReveal(page, 1, false);
  await expect(roundHeading(page, 2)).toBeVisible();
});
