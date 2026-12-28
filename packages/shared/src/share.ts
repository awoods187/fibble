import { CATEGORIES, ROUNDS_PER_PUZZLE } from './categories';

/** Marks a visit that came from a shared result (PRD section 9, "Share-driven arrivals"). */
const SHARE_QUERY = 'utm_source=share';
const CORRECT = '🟩';
const WRONG = '🟥';

export interface ShareInput {
  puzzleNumber: number;
  /** Whether the player found the lie, per round, in category order. */
  rounds: readonly boolean[];
  /** Current play streak. Omitted from the text when 0 or missing. */
  streak?: number;
  /** Where the text sends people: `shareLink` of the site it was shared from. */
  link: string;
}

/** The link in shared text, without "https://" to keep it short. */
export const shareLink = (host: string) => `${host}/?${SHARE_QUERY}`;

/** Whether a page's query string says it was opened from a shared result. */
export const isFromShare = (search: string) =>
  new URLSearchParams(search).get('utm_source') === 'share';

/**
 * Spoiler-free share text (PRD section 3). It shows which categories the
 * player got, never which card was the lie or what it said:
 *
 *   Fibble #42  4/5  🔥12
 *   🏛️🟩 🔬🟩 🌍🟥 🏆🟩 🎬🟩
 *   fibble.app/?utm_source=share
 */
export function buildShareText({ puzzleNumber, rounds, streak, link }: ShareInput): string {
  if (rounds.length !== ROUNDS_PER_PUZZLE) {
    throw new RangeError(`Expected ${ROUNDS_PER_PUZZLE} round results, got ${rounds.length}`);
  }
  const score = rounds.filter(Boolean).length;
  const header = [`Fibble #${puzzleNumber}`, `${score}/${ROUNDS_PER_PUZZLE}`];
  if (streak !== undefined && streak > 0) header.push(`🔥${streak}`);
  const grid = CATEGORIES.map((c, i) => `${c.emoji}${rounds[i] ? CORRECT : WRONG}`).join(' ');
  return [header.join('  '), grid, link].join('\n');
}
