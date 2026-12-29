import { RoundSchema } from '@fibble/shared';
import { describe, expect, it } from 'vitest';
import type { z } from 'zod';
import type { GenerationRecord, LieCandidate } from '../generate/schemas';
import {
  Budget,
  type CallUsage,
  type LlmClient,
  type StructuredRequest,
  type StructuredResult,
} from '../llm';
import { parsePrompt } from '../prompts';
import type { RewordedTruth, StageContext } from '../types';
import type { VerifiedLie } from '../verify/schemas';
import { heuristicFlags } from './heuristics';
import {
  assembleRounds,
  balancedPositions,
  difficultyFor,
  minAnswers,
  placeLie,
  rankLies,
  runSpotter,
  settledPairs,
  type SettledPairs,
} from './run';
import {
  type CandidateRound,
  CandidateRoundSchema,
  type LieScore,
  type Unassembled,
  UnassembledSchema,
} from './schemas';

const CTX: StageContext = {
  promptVersion: 'none',
  dryRun: false,
  now: new Date('2026-11-25T12:00:00Z'),
};
const PROMPT = parsePrompt(
  'style-spotter',
  'test-v1',
  '# System\nSpot.\n# User\n{{category}}\n{{statements}}',
);
const usage: CallUsage = {
  model: 'claude-haiku-5-5',
  inputTokens: 1,
  outputTokens: 1,
  cacheCreationTokens: 0,
  cacheReadTokens: 0,
  usd: 0.0003,
};

// Made-up content; no real Wikipedia text.
const truth = (id: string, text: string): RewordedTruth => ({
  candidateId: id,
  category: 'History',
  text,
  expansion: `More about ${id}.`,
  source: { title: id, url: `https://en.wikipedia.org/wiki/${id}`, revisionId: 1 },
  supportingSentence: 'x',
  entities: [],
  scores: { surprise: 4, verifiability: 4 },
  entailment: { supported: true, unsupportedDetails: [] },
  usage: [],
  trace: { stage: 'reword', promptVersion: 'x', createdAt: '2026-11-25T00:00:00.000Z' },
});
const T1 = truth(
  't1',
  'The Glass Lighthouse of Vell relied on tallow candles for its light right up until the year 1931.',
);
const T2 = truth(
  't2',
  'In 1802 the harbour town of Quillmouth paid its fishermen in salted herring instead of coins.',
);
const lie = (id: string, text: string): LieCandidate => ({
  id,
  category: 'History',
  text,
  lieNote: `Why ${id} sounded true; it is invented.`,
  borrowedTexture: 'x',
  basedOnTruthIds: ['t1', 't2'],
  trace: { stage: 'generateLies', promptVersion: 'x', createdAt: '2026-11-25T00:00:00.000Z' },
});
const SUBTLE = lie(
  'subtle',
  'In 1874 a Danish ferry company issued brass tokens to passengers who agreed to help row.',
);
const OBVIOUS = lie(
  'obvious',
  'In 1874 a Danish ferry was rowed entirely by trained seals wearing tiny brass helmets!',
);
const verdict = (id: string, passed: boolean, plausibility = 4): VerifiedLie => ({
  lie: { id, category: 'History', text: id },
  queries: [],
  evidence: [],
  label: passed ? 'no-evidence' : 'supported',
  plausibility,
  judgeRationale: '',
  citedEvidence: [],
  passed,
  searchErrors: [],
  usage: [],
  webSearches: 0,
  trace: { stage: 'verify', promptVersion: 'x', createdAt: '2026-11-25T00:00:00.000Z' },
});
const record = (accepted: LieCandidate[]): GenerationRecord => ({
  category: 'History',
  truthIds: ['t1', 't2'],
  requested: 5,
  returned: accepted.length,
  accepted,
  rejected: [],
  usage: [],
  trace: { stage: 'generateLies', promptVersion: 'x', createdAt: '2026-11-25T00:00:00.000Z' },
});

/** A spotter that picks the card containing `findsIfContains`, else always a truth card. */
function fakeSpotter(findsIfContains: string, opts: { fail?: boolean } = {}) {
  const requests: StructuredRequest<z.ZodType>[] = [];
  const llm: LlmClient = {
    structured: async (req) => {
      requests.push(req);
      if (opts.fail) return { ok: false, reason: 'unparseable', usage } as StructuredResult<never>;
      const lines = req.user.split('\n').slice(1);
      const n = lines.findIndex((l) => l.includes(findsIfContains));
      const fallback = lines.findIndex((l) => l.includes('Quillmouth'));
      return {
        ok: true,
        output: { pick: (n >= 0 ? n : fallback) + 1, reason: 'r' },
        usage,
      } as never;
    },
  };
  return { llm, requests };
}

describe('runSpotter', () => {
  const statements: [string, string, string] = [T1.text, OBVIOUS.text, T2.text];

  it('counts how often the spotter finds the lie, shuffling the order every sample', async () => {
    const { llm, requests } = fakeSpotter('seals');
    const r = await runSpotter('History', statements, 1, {
      llm,
      prompt: PROMPT,
      budget: new Budget(1),
      samples: 6,
      seed: 's',
    });
    expect(r).toMatchObject({ detectionRate: 1, samples: 6 });
    expect(new Set(requests.map((q) => q.user)).size).toBeGreaterThan(1);
    expect(requests[0]).toMatchObject({ model: 'claude-haiku-5-5', effort: 'low' });
  });

  it('reports 0 when the spotter never finds it', async () => {
    const { llm } = fakeSpotter('Quillmouth');
    const r = await runSpotter('History', statements, 1, {
      llm,
      prompt: PROMPT,
      budget: new Budget(1),
      samples: 4,
      seed: 's',
    });
    expect(r.detectionRate).toBe(0);
  });

  it('treats a lie it could never score as fully detectable', async () => {
    const { llm } = fakeSpotter('x', { fail: true });
    const r = await runSpotter('History', statements, 1, {
      llm,
      prompt: PROMPT,
      budget: new Budget(1),
      samples: 3,
      seed: 's',
    });
    expect(r).toMatchObject({ detectionRate: 1, samples: 0 });
  });
});

describe('helpers', () => {
  it('flags heuristic tells', () => {
    const truths: [string, string] = [T1.text, T2.text];
    expect(heuristicFlags(SUBTLE.text, truths)).toEqual([]);
    expect(heuristicFlags(OBVIOUS.text, truths)).toEqual(['exclamation']);
    expect(heuristicFlags('A short one.', truths)).toEqual(['length-outlier', 'number-mismatch']);
    expect(heuristicFlags(`${SUBTLE.text.slice(0, 60)} called "the Tok".`, truths)).toContain(
      'quote-only-in-lie',
    );
  });

  it('maps fool rate to difficulty', () => {
    expect([0.1, 0.3, 0.4, 0.6, 0.9].map(difficultyFor)).toEqual([1, 2, 3, 4, 5]);
  });

  it('balances lie positions across rounds', () => {
    const p = balancedPositions(9, 's');
    expect([0, 1, 2].map((i) => p.filter((x) => x === i).length)).toEqual([3, 3, 3]);
    expect(balancedPositions(9, 's')).toEqual(p);
  });

  it('evens out positions with those earlier rounds used', () => {
    // Position 0 is ahead, so the next three go to 1 and 2.
    expect(balancedPositions(3, 's', [0, 0, 1]).sort()).toEqual([1, 2, 2]);
    expect(balancedPositions(0, 's', [0])).toEqual([]);
  });

  it('needs answers to at least half the samples', () => {
    expect([1, 4, 5, 10].map(minAnswers)).toEqual([1, 2, 3, 5]);
  });

  it('ranks lies by plausibility, then detection, then flags', () => {
    const s = (lieId: string, rate: number, flags: number, plausibility: number): LieScore => ({
      lieId,
      text: lieId,
      spotterDetectionRate: rate,
      spotterSamples: 10,
      heuristicFlags: Array(flags).fill('hedging'),
      plausibility,
    });
    expect(
      rankLies([s('a', 0.5, 0, 3), s('b', 0.2, 1, 3), s('c', 0.2, 0, 3), s('d', 0.6, 0, 4)]).map(
        (x) => x.lieId,
      ),
    ).toEqual(['d', 'c', 'b', 'a']);
  });

  it('places the lie at the given index; truths keep their reveal and source', () => {
    const cards = placeLie([T1, T2], SUBTLE, 0);
    expect(cards.map((c) => c.text)).toEqual([SUBTLE.text, T1.text, T2.text]);
    expect(cards[0]).toEqual({ text: SUBTLE.text });
    expect(cards[1]).toMatchObject({ expansion: 'More about t1.', source: { title: 't1' } });
  });
});

describe('assembleRounds', () => {
  it('picks the lie the spotter misses and writes a valid round', async () => {
    const { llm } = fakeSpotter('seals');
    const { rounds, unassembled } = await assembleRounds(
      [T1, T2],
      [record([OBVIOUS, SUBTLE])],
      [verdict('obvious', true), verdict('subtle', true)],
      CTX,
      { llm, prompt: PROMPT, budget: new Budget(1), samples: 4, seed: 's' },
    );
    expect(unassembled).toEqual([]);
    const r = CandidateRoundSchema.parse(rounds[0]);
    expect(RoundSchema.safeParse(r.round).success).toBe(true);
    expect(r).toMatchObject({
      lieId: 'subtle',
      spotterDetectionRate: 0,
      predictedFoolRate: 1,
      truthIds: ['t1', 't2'],
    });
    expect(r.round.statements[r.round.lieIndex]).toEqual({ text: SUBTLE.text });
    expect(r.round).toMatchObject({ difficulty: 5, lieNote: SUBTLE.lieNote, category: 'History' });
    expect(r.alternates.map((a) => [a.lieId, a.spotterDetectionRate])).toEqual([['obvious', 1]]);
  });

  it('uses only lies that passed verification', async () => {
    const { llm, requests } = fakeSpotter('none');
    const { rounds } = await assembleRounds(
      [T1, T2],
      [record([OBVIOUS, SUBTLE])],
      [verdict('obvious', true), verdict('subtle', false)],
      CTX,
      {
        llm,
        prompt: PROMPT,
        budget: new Budget(1),
        samples: 2,
      },
    );
    expect(rounds[0]?.lieId).toBe('obvious');
    expect(requests).toHaveLength(2);
  });

  it('leaves a round unassembled when every lie is too easy to spot, keeping them for review', async () => {
    const { llm } = fakeSpotter('Danish');
    const { rounds, unassembled } = await assembleRounds(
      [T1, T2],
      [record([OBVIOUS, SUBTLE])],
      [verdict('obvious', true), verdict('subtle', true)],
      CTX,
      {
        llm,
        prompt: PROMPT,
        budget: new Budget(1),
        samples: 3,
      },
    );
    expect(rounds).toEqual([]);
    expect(unassembled[0]).toMatchObject({
      reason: expect.stringMatching(/spotted more than 70%/),
    });
    expect(unassembled[0]?.alternates).toHaveLength(2);
  });

  it('reports a round with no verified lie', async () => {
    const { llm } = fakeSpotter('x');
    const { unassembled } = await assembleRounds(
      [T1, T2],
      [record([SUBTLE])],
      [verdict('subtle', false)],
      CTX,
      { llm, prompt: PROMPT, budget: new Budget(1) },
    );
    expect(unassembled[0]?.reason).toBe('No lie passed verification');
  });
});

describe('too few spotter answers', () => {
  const assemble = (budgetUsd: number, llm: LlmClient, lies = [SUBTLE]) =>
    assembleRounds(
      [T1, T2],
      [record(lies)],
      lies.map((l) => verdict(l.id, true)),
      CTX,
      { llm, prompt: PROMPT, budget: new Budget(budgetUsd), samples: 10, seed: 's' },
    );

  it("doesn't pass a lie on a few samples when the budget runs out", async () => {
    // Each call costs $0.0003, so this pays for 4 of 10 samples. None of them finds the lie.
    const { rounds, unassembled } = await assemble(0.0012, fakeSpotter('Quillmouth').llm);
    expect(rounds).toEqual([]);
    expect(unassembled[0]).toMatchObject({
      reason: 'Budget reached before every lie was scored',
      alternates: [{ spotterSamples: 4 }],
    });
    expect(UnassembledSchema.safeParse(unassembled[0]).success).toBe(true);
  });

  it('accepts a lie once half the samples are answered', async () => {
    const { rounds } = await assemble(0.0015, fakeSpotter('Quillmouth').llm);
    expect(rounds[0]?.lieId).toBe('subtle');
  });

  it('says when the spotter gave too few answers with budget to spare', async () => {
    const { unassembled } = await assemble(1, fakeSpotter('x', { fail: true }).llm);
    expect(unassembled[0]?.reason).toMatch(/Too few spotter answers/);
  });

  it("doesn't settle for the best lie so far when the budget runs out", async () => {
    // Enough for the first lie's 10 samples, which it passes. The second is never scored.
    const { rounds, unassembled } = await assemble(0.0029, fakeSpotter('Quillmouth').llm, [
      OBVIOUS,
      SUBTLE,
    ]);
    expect(rounds).toEqual([]);
    expect(unassembled[0]?.reason).toBe('Budget reached before every lie was scored');
  });

  it("doesn't call a pair too easy while some lies are unscored", async () => {
    // Enough for the first lie's 10 samples only, and the spotter always finds it.
    const { unassembled } = await assemble(0.0029, fakeSpotter('seals').llm, [OBVIOUS, SUBTLE]);
    expect(unassembled[0]?.reason).toBe('Budget reached before every lie was scored');
  });
});

describe('saving and resuming', () => {
  // Three pairs from the same truths; only their ids differ.
  const pair = (n: number, l: LieCandidate) => ({
    truths: [
      { ...T1, candidateId: `a${n}` },
      { ...T2, candidateId: `b${n}` },
    ],
    record: { ...record([l]), truthIds: [`a${n}`, `b${n}`] as [string, string] },
  });
  const pairs = [1, 2, 3].map((n) => pair(n, { ...SUBTLE, id: `subtle${n}` }));
  const easy = pair(4, { ...OBVIOUS, id: 'easy' });
  const all = [easy, ...pairs];
  const verdicts = all.flatMap((p) => p.record.accepted.map((l) => verdict(l.id, true)));
  const assemble = (budgetUsd: number, done?: SettledPairs) => {
    const spotter = fakeSpotter('seals');
    const saved = { rounds: [] as CandidateRound[], unassembled: [] as Unassembled[] };
    return assembleRounds(
      all.flatMap((p) => p.truths),
      all.map((p) => p.record),
      verdicts,
      CTX,
      {
        llm: spotter.llm,
        prompt: PROMPT,
        budget: new Budget(budgetUsd),
        samples: 2,
        seed: 's',
        done,
        onRound: (r) => saved.rounds.push(r),
        onUnassembled: (u) => saved.unassembled.push(u),
      },
    ).then((result) => ({ ...result, saved, requests: spotter.requests }));
  };

  it('hands over each result as it arrives, then does only what is left', async () => {
    const first = await assemble(0.0012); // 4 calls: the easy pair and one round
    expect(first.saved).toEqual({ rounds: first.rounds, unassembled: first.unassembled });
    expect(first.rounds.map((r) => r.lieId)).toEqual(['subtle1']);

    const done = settledPairs(
      all.map((p) => p.record),
      verdicts,
      first.saved,
      2,
    );
    expect(done.unassembled.map((u) => u.truthIds)).toEqual([['a4', 'b4']]);
    const rest = await assemble(1, done);
    expect(rest.requests).toHaveLength(4);
    expect(rest.rounds.map((r) => r.lieId)).toEqual(['subtle2', 'subtle3']);
    expect(rest.unassembled).toEqual([]);
    // The three rounds together still use each position once.
    const positions = [...first.rounds, ...rest.rounds].map((r) => r.round.lieIndex);
    expect(positions.sort()).toEqual([0, 1, 2]);
  });
});

describe('settledPairs', () => {
  const score = (lieId: string, spotterDetectionRate = 1, spotterSamples = 10): LieScore => ({
    lieId,
    text: lieId,
    spotterDetectionRate,
    spotterSamples,
    heuristicFlags: [],
  });
  const reason = 'Every lie was spotted more than 70% of the time';
  const ruledOut = (alternates: LieScore[]): SettledPairs => ({
    rounds: [],
    unassembled: [{ truthIds: ['t1', 't2'], reason, alternates }],
  });
  const settled = (saved: SettledPairs, verdicts: VerifiedLie[]) =>
    settledPairs([record([OBVIOUS, SUBTLE])], verdicts, saved);
  const both = [verdict('obvious', true), verdict('subtle', true)];

  it('keeps a pair ruled out only when every passing lie was scored and too easy', () => {
    const count = (alternates: LieScore[], verdicts = both) =>
      settled(ruledOut(alternates), verdicts).unassembled.length;
    expect(count([score('obvious'), score('subtle')])).toBe(1);
    // A lie never scored: the budget ran out, or it passed verification later.
    expect(count([score('obvious')])).toBe(0);
    expect(count([score('obvious')], [verdict('obvious', true), verdict('subtle', false)])).toBe(1);
    // Scored on too few answers, or not too easy after all.
    expect(count([score('obvious'), score('subtle', 1, 3)])).toBe(0);
    expect(count([score('obvious'), score('subtle', 0.2)])).toBe(0);
    // Nothing passes: free to look at again.
    expect(count([], [verdict('obvious', false), verdict('subtle', false)])).toBe(0);
  });

  it('drops a round whose lie has since failed verification, and alternates that have', async () => {
    const { rounds } = await assembleRounds([T1, T2], [record([OBVIOUS, SUBTLE])], both, CTX, {
      llm: fakeSpotter('seals').llm,
      prompt: PROMPT,
      budget: new Budget(1),
      samples: 2,
    });
    const saved = { rounds, unassembled: [] };
    expect(settled(saved, both)).toEqual(saved);
    // No verdict in the file isn't a failed one, so the paid round stays.
    expect(settled(saved, [])).toEqual(saved);
    expect(settled(saved, [verdict('subtle', false)]).rounds).toEqual([]);
    const [kept] = settled(saved, [verdict('obvious', false), verdict('subtle', true)]).rounds;
    expect(kept).toEqual({ ...rounds[0], alternates: [] });
  });
});
