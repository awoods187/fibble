import {
  card,
  expect,
  expectScore,
  leaveReveal,
  lieIn,
  openGame,
  puzzle,
  roundHeading,
  test,
} from './fixtures';

/** What works the same on every screen, plus the desktop keys. Swiping is in swipe.spec.ts. */

test('a first visit goes through the splash and how-to to round 1', async ({ page }) => {
  await openGame(page, { firstVisit: true });
  await page.getByRole('button', { name: 'Play' }).click();
  await page.getByRole('button', { name: 'Next' }).click();
  await page.getByRole('button', { name: 'Next' }).click();
  await page.getByRole('button', { name: 'Start' }).click();
  await expect(roundHeading(page, 1)).toBeVisible();
});

test('a full day in list view, one round wrong, and it is still there after a reload', async ({
  page,
}) => {
  await openGame(page);
  for (let round = 1; round <= 5; round++) {
    const found = round !== 3;
    await page.getByRole('button', { name: 'List view' }).click();
    await page
      .getByRole('radio')
      .nth(found ? lieIn(round) : (lieIn(round) + 1) % 3)
      .check();
    await page.getByRole('button', { name: 'Lock in' }).click();
    await leaveReveal(page, round, found);
  }
  await expectScore(page, 4);
  await expect(page.getByText(/^✗ Fibbed$/)).toHaveCount(1);
  await expect(page.getByRole('link', { name: /^Wikipedia: / })).toHaveCount(10);

  await page.reload();
  await expectScore(page, 4);
});

test('a day by keyboard, then sharing it', async ({ page, isMobile }) => {
  test.skip(isMobile, 'The keys belong to the desktop layout');
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await openGame(page);
  for (let round = 1; round <= 5; round++) {
    await expect(roundHeading(page, round)).toBeVisible();
    const lie = lieIn(round);
    const truth = (lie + 1) % 3;
    await page.keyboard.press(String(truth + 1));
    await page.keyboard.press('t');
    await expect(card(page, truth)).toHaveAccessibleName(/marked truth/);
    await page.keyboard.press(String(lie + 1));
    await page.keyboard.press('l');
    await leaveReveal(page, round, true);
  }
  await expectScore(page, 5);

  await page.getByRole('button', { name: 'Share' }).click();
  await expect(page.getByText('Copied to clipboard')).toBeVisible();
  const shared = await page.evaluate(() => navigator.clipboard.readText());
  expect(shared).toContain(`#${puzzle.puzzleNumber}`);
  for (const { statements } of puzzle.rounds) {
    for (const { text } of statements) expect(shared).not.toContain(text);
  }
});

test('leaving mid-game comes back to the same round', async ({ page }) => {
  await openGame(page);
  await page.getByRole('button', { name: 'List view' }).click();
  await page.getByRole('radio').nth(lieIn(1)).check();
  await page.getByRole('button', { name: 'Lock in' }).click();
  await leaveReveal(page, 1, true);
  await expect(roundHeading(page, 2)).toBeVisible();
  await page.reload();
  await expect(roundHeading(page, 2)).toBeVisible();
});

test('a lost connection while checking an answer can be retried', async ({ page }) => {
  await openGame(page);
  await page.route('**/answer', (route) => route.abort(), { times: 1 });
  await page.getByRole('button', { name: 'List view' }).click();
  await page.getByRole('radio').nth(lieIn(1)).check();
  await page.getByRole('button', { name: 'Lock in' }).click();
  await expect(page.getByText('Couldn’t check your answer.')).toBeVisible();
  await page.getByRole('button', { name: 'Try again' }).click();
  await leaveReveal(page, 1, true);
});

test('a revealed card can be reported', async ({ page }) => {
  await openGame(page);
  await page.getByRole('button', { name: 'List view' }).click();
  await page.getByRole('radio').nth(lieIn(1)).check();
  await page.getByRole('button', { name: 'Lock in' }).click();
  const fib = card(page, lieIn(1));
  await fib.getByRole('button', { name: 'Report a problem' }).click();
  await fib.getByRole('group', { name: 'What’s wrong?' }).getByRole('button').first().click();
  await expect(fib.getByText('Thanks. We’ll check this card.')).toBeVisible();
});
