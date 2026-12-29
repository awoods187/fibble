import { type AnswerResult, type PublicPuzzle, roundFingerprint } from '@fibble/shared';
import type { Page } from '@playwright/test';
import { expect, expectScore, leaveReveal, lieIn, openGame, puzzle, test } from './fixtures';

/** Mistakes found in a round after it went live (ADR 0021). Round 3 is the faulty one here. */

const NOTE = 'Card 2 turned out to be true.';
const [, , FAULTY] = puzzle.rounds;
if (!FAULTY) throw new Error('The sample day has no round 3');
const fingerprint = roundFingerprint(FAULTY);

/** Serve the day with round 3 corrected: still up, or replaced by other cards. */
async function correctRound3(page: Page, kind: 'kept' | 'replaced') {
  await page.route(`**/api/puzzle/${puzzle.date}`, async (route) => {
    const response = await route.fetch();
    const day = (await response.json()) as PublicPuzzle;
    const rounds = day.rounds.map((round) => {
      if (round.round !== 3) return round;
      if (kind === 'kept') return { ...round, corrections: [{ fingerprint }] };
      const statements = [...round.statements].reverse();
      return { ...round, statements, corrections: [{ fingerprint, note: NOTE }] };
    });
    await route.fulfill({ response, json: { ...day, rounds } });
  });
  if (kind === 'replaced') return;
  await page.route('**/round/3/answer', async (route) => {
    const response = await route.fetch();
    const answer = (await response.json()) as AnswerResult;
    await route.fulfill({ response, json: { ...answer, correct: true, correction: NOTE } });
  });
}

async function pick(page: Page, card: number) {
  await page.getByRole('button', { name: 'List view' }).click();
  await page.getByRole('radio').nth(card).check();
  await page.getByRole('button', { name: 'Lock in' }).click();
}

/** Play the whole day, with only round 3 wrong. */
async function playDay(page: Page) {
  for (let round = 1; round <= 5; round++) {
    const found = round !== 3;
    await pick(page, found ? lieIn(round) : (lieIn(round) + 1) % 3);
    await leaveReveal(page, round, found);
  }
  await expectScore(page, 4);
}

const history = (page: Page, score: number) =>
  page.getByRole('figure', { name: 'Score history' }).getByRole('listitem').nth(score);

for (const kind of ['kept', 'replaced'] as const) {
  test(`a finished player gets the point and the note when the round is ${kind}`, async ({
    page,
  }) => {
    await openGame(page);
    await playDay(page);
    await correctRound3(page, kind);
    await page.reload();

    await expectScore(page, 5);
    await expect(page.getByText(`Round 3: ${NOTE}`)).toBeVisible();
    await expect(page.getByText('✓ Corrected')).toHaveCount(1);
    await expect(page.getByText('✗ Fibbed')).toHaveCount(0);
    await expect(history(page, 4)).toHaveText('4/50');
    await expect(history(page, 5)).toHaveText('5/51');
    // What the faulty round taught may be wrong.
    await expect(page.getByRole('link', { name: /^Wikipedia: / })).toHaveCount(8);

    // Only once.
    await page.reload();
    await expectScore(page, 5);
    await expect(history(page, 5)).toHaveText('5/51');
  });
}

test('someone new to a faulty round is told, and gets the point whatever they pick', async ({
  page,
}) => {
  await correctRound3(page, 'kept');
  await openGame(page);
  const notice = page.getByText('We found a mistake in this round');
  for (let round = 1; round <= 2; round++) {
    await pick(page, lieIn(round));
    await leaveReveal(page, round, true);
  }
  await expect(notice).toBeVisible();
  await expect(page.getByText(NOTE)).toBeHidden();
  await pick(page, (lieIn(3) + 1) % 3);
  await expect(page.getByRole('status').first()).toHaveText('✓ Everyone gets this point');
  await expect(page.getByText(NOTE)).toBeVisible();
  await expect(notice).toBeHidden();
});

test('the next day says what was wrong with yesterday, and fixes the score', async ({ page }) => {
  await openGame(page);
  await playDay(page);
  await correctRound3(page, 'kept');
  await page.clock.setSystemTime('2026-11-26T13:00:00Z');
  await page.reload();

  const notice = page.getByText(`Correction to #${puzzle.puzzleNumber}, round 3: ${NOTE}`);
  await expect(notice).toBeVisible();
  const stats = await page.evaluate(() => JSON.parse(localStorage.getItem('fibble:stats') ?? '{}'));
  expect(stats).toMatchObject({
    played: 1,
    currentStreak: 1,
    perfectDays: 1,
    histogram: [0, 0, 0, 0, 0, 1],
  });

  await page.reload();
  await expect(page.getByRole('heading', { name: /^Round 1/ })).toBeVisible();
  await expect(notice).toBeHidden();
});
