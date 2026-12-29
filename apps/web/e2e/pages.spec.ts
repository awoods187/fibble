import { cp, mkdir, rm, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { expect, openGame, roundHeading, test } from './fixtures';
import { BREAKABLE_URL, CONTENT_SWITCH, EXAMPLE_CONTENT } from './servers';

test('an unknown address gets our 404 page, with a way back to the game', async ({ page }) => {
  const response = await page.goto('/no-such-page');
  expect(response?.status()).toBe(404);
  await expect(page).toHaveTitle('Page not found · Fibble');
  await expect(page.getByRole('heading', { name: 'Page not found.' })).toBeVisible();
  await page.getByRole('link', { name: 'Play today’s Fibble' }).click();
  await expect(page).toHaveURL('/');
});

test('a shared link has a preview card', async ({ page, request }) => {
  await page.goto('/');
  const tag = (name: string) =>
    page.locator(`meta[property="${name}"], meta[name="${name}"]`).getAttribute('content');
  expect(await tag('og:title')).toContain('Fibble');
  expect(await tag('og:description')).toBeTruthy();
  expect(await tag('twitter:card')).toBe('summary_large_image');
  const image = new URL((await tag('og:image')) ?? '');
  const response = await request.get(image.pathname + image.search);
  expect(response.headers()['content-type']).toBe('image/png');
});

test.describe('when the site breaks', () => {
  // One switch for the one breakable server, so only one browser can use it.
  test.skip(({ isMobile }) => isMobile, 'Runs once, on desktop');
  test.use({ baseURL: BREAKABLE_URL });

  /** A file where the content folder should be: every read fails, as in a database outage. */
  const breakContent = async () => {
    await rm(CONTENT_SWITCH, { recursive: true, force: true });
    await mkdir(dirname(CONTENT_SWITCH), { recursive: true });
    await writeFile(CONTENT_SWITCH, '');
  };
  const repairContent = async () => {
    await rm(CONTENT_SWITCH, { recursive: true, force: true });
    await cp(EXAMPLE_CONTENT, CONTENT_SWITCH, { recursive: true });
  };

  test('players see our error page, and Try again works once it is fixed', async ({
    page,
    request,
  }) => {
    await breakContent();
    const counted = page.waitForRequest('**/api/event');
    await openGame(page);
    await expect(page.getByRole('heading', { name: 'Something went wrong.' })).toBeVisible();
    await expect(page.locator('body')).not.toContainText(/ENOTDIR|digest|Error:/);
    // What the alerts watch (ADR 0020): the count, which works without the content, and the health page.
    expect((await counted).postDataJSON()).toEqual({ event: 'error_page_shown', cause: 'server' });
    expect((await (await counted).response())?.status()).toBe(202);
    expect((await request.get('/api/health')).status()).toBe(503);

    await repairContent();
    expect((await request.get('/api/health')).status()).toBe(200);
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(roundHeading(page, 1)).toBeVisible();
  });
});

test.describe('offline', () => {
  test.skip(
    ({ browserName }) => browserName !== 'chromium',
    'Playwright drives service workers in Chromium only',
  );
  test.use({ serviceWorkers: 'allow' });

  test('shows the offline page, and Try again returns to the game', async ({ page, context }) => {
    await openGame(page);
    await page.evaluate(() => navigator.serviceWorker.ready);
    await context.setOffline(true);
    await page.reload();
    await expect(page.getByRole('heading', { name: 'You’re offline.' })).toBeVisible();

    await context.setOffline(false);
    await page.getByRole('link', { name: 'Try again' }).click();
    await expect(roundHeading(page, 1)).toBeVisible();
  });
});
