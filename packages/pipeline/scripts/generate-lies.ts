/**
 * Stage 3 (and optionally stage 4): write lies for truth pairs, then verify them.
 *
 *   pnpm generate-lies --truths out/truths.jsonl --out out/lies.jsonl --verify --budget 3
 *
 * Options:
 *   --truths     accepted truths JSONL from `pnpm reword` (required); paired within categories
 *   --out        generation records JSONL (required). With --verify, also writes
 *                <out>.verified.jsonl and the gate 2 report <out>.gate2.json
 *   --pairs      use at most this many truth pairs
 *   --min-fun    only truths ranked at least this tier by `pnpm rank-truths`: great | fine | any
 *                (default fine: drop the boring ones; unranked truth files are used as they are)
 *   --count      lies per pair (default 5, the PRD's number)
 *   --min-plausibility  believability a lie needs to pass --verify, 1-5 (default 3). 2 lets
 *                wilder lies through to the spotter and the reviewer (ADR 0017)
 *   --verify     run stage 4 on every lie that passes the code checks
 *   --budget     one cap for generation and verification together, in USD (default 1)
 *   --prompts    prompt folder (default: prompts/example-v1)
 *   --env-file   where SEARCH_API_KEY lives, for --verify (default: .env.local)
 *   --cache      search cache folder (default: .cache)
 *   --resume     continue an interrupted run: keep what --out already holds, do only the rest
 *   --dry-run    print the first prompt and a cost ceiling; make no calls
 *
 * Each result is saved as it arrives. Without --resume, a run stops before spending anything
 * if an output file already holds results.
 *
 * PAID: Opus writes the lies; --verify adds Sonnet, Haiku and Tavily. Claude uses the
 * `ant auth login` credentials. Output is unreleased puzzle material: run it from
 * fibble-content, whose out/ is git-ignored.
 */
import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { z } from 'zod';
import { describePlan, planEras } from '../src/generate/eras';
import { describeRegions, planRegions } from '../src/generate/places';
import {
  avoidList,
  DEFAULT_LIE_COUNT,
  GENERATE_MAX_TOKENS,
  gate2Report,
  generateForPairs,
  pairTruths,
  remainingPairs,
} from '../src/generate/run';
import { GenerationRecordSchema } from '../src/generate/schemas';
import { WikiClient } from '../src/harvest/wiki-client';
import { atLeast } from '../src/rank/run';
import { AnthropicLlmClient, Budget } from '../src/llm';
import { MODELS, PRICES } from '../src/models';
import { EXAMPLE_PROMPTS_DIR, loadPrompt, render } from '../src/prompts';
import { RewordedTruthSchema } from '../src/reword/schemas';
import { overwriteProblem, readRows, resumeProblem, startRows, stopOn } from '../src/run-file';
import { needsRecheck, settledVerdicts, verifyLies } from '../src/verify/run';
import { MIN_PLAUSIBILITY, VerifiedLieSchema } from '../src/verify/schemas';
import { TavilyClient } from '../src/verify/tavily';

const base = process.env.INIT_CWD ?? process.cwd();

const { values } = parseArgs({
  options: {
    truths: { type: 'string' },
    out: { type: 'string' },
    pairs: { type: 'string' },
    'min-fun': { type: 'string', default: 'fine' },
    count: { type: 'string', default: String(DEFAULT_LIE_COUNT) },
    verify: { type: 'boolean', default: false },
    'min-plausibility': { type: 'string', default: String(MIN_PLAUSIBILITY) },
    budget: { type: 'string', default: '1' },
    prompts: { type: 'string' },
    'env-file': { type: 'string', default: '.env.local' },
    cache: { type: 'string', default: '.cache' },
    resume: { type: 'boolean', default: false },
    'dry-run': { type: 'boolean', default: false },
  },
});
const Args = z.object({
  truths: z.string().min(1),
  out: z.string().min(1),
  pairs: z.coerce.number().int().positive().optional(),
  'min-fun': z.enum(['great', 'fine', 'any']),
  count: z.coerce.number().int().min(1).max(10),
  verify: z.boolean(),
  'min-plausibility': z.coerce.number().int().min(1).max(5),
  budget: z.coerce.number().positive().max(50),
  prompts: z.string().optional(),
  'env-file': z.string(),
  cache: z.string(),
  resume: z.boolean(),
  'dry-run': z.boolean(),
});
const parsed = Args.safeParse(values);
if (!parsed.success) {
  console.error(
    'Usage: pnpm generate-lies --truths out/truths.jsonl --out out/lies.jsonl [--verify] [--budget 1]',
  );
  console.error(z.prettifyError(parsed.error));
  process.exit(1);
}
const args = parsed.data;
const outFile = resolve(base, args.out);
const stem = outFile.replace(/\.jsonl$/, '');
const verifiedFile = `${stem}.verified.jsonl`;
const promptsDir = args.prompts ? resolve(base, args.prompts) : EXAMPLE_PROMPTS_DIR;

const truths = (await readFile(resolve(base, args.truths), 'utf8'))
  .split('\n')
  .filter((l) => l.trim())
  .map((l) => RewordedTruthSchema.parse(JSON.parse(l)));
const minFun = args['min-fun'];
const ranked = truths.some((t) => t.fun);
// Unranked files (not run through rank-truths) are used as they are, with a notice.
const chosen = minFun === 'any' || !ranked ? truths : atLeast(truths, minFun);
if (minFun !== 'any' && !ranked) {
  console.log(
    `Truths aren't ranked (run pnpm rank-truths first to drop boring ones); using all ${truths.length}`,
  );
} else if (minFun !== 'any') {
  console.log(
    `Using ${chosen.length} of ${truths.length} truths ranked ${minFun}${minFun === 'fine' ? ' or great' : ''}`,
  );
}
const pairs = pairTruths(chosen).slice(0, args.pairs);
const prompt = await loadPrompt(promptsDir, 'generate-lies');

if (args['dry-run']) {
  const perPair = (GENERATE_MAX_TOKENS * PRICES[MODELS.generateLies].output) / 1e6;
  console.log(`Prompts: ${prompt.version} (${promptsDir})`);
  console.log(`Truths: ${truths.length}; pairs: ${pairs.length}; lies per pair: ${args.count}`);
  console.log(
    `Worst-case generation cost if nothing were capped: $${(pairs.length * perPair).toFixed(2)}; budget cap: $${args.budget}${args.verify ? ' (shared with verification)' : ''}`,
  );
  const first = pairs[0];
  if (first) {
    const pool = pairs
      .flat()
      .filter((t) => t.category === first[0].category)
      .map((t) => t.text);
    const seed = `${first[0].candidateId}|${first[1].candidateId}`;
    console.log(
      '\n--- user (first pair) ---\n' +
        render(prompt.user, {
          category: first[0].category,
          truth_1: first[0].text,
          truth_2: first[1].text,
          count: String(args.count),
          avoid: avoidList([]),
          time_frames: describePlan(planEras(pool, args.count, seed)),
          places: describeRegions(planRegions(pool, args.count, seed)),
        }),
    );
  }
  process.exit(0);
}

stopOn(overwriteProblem(args.verify ? [outFile, verifiedFile] : [outFile], args.resume));
const savedRecords = args.resume ? readRows(outFile, GenerationRecordSchema) : [];
const savedVerdicts = args.resume && args.verify ? readRows(verifiedFile, VerifiedLieSchema) : [];
stopOn(
  resumeProblem(
    outFile,
    savedRecords.map((r) => ({ inputIds: r.truthIds, promptVersion: r.trace.promptVersion })),
    new Set(truths.map((t) => t.candidateId)),
    prompt.version,
  ),
);
// Only the prompts: a verdict whose lie is gone from --out is dropped below, not a mix-up.
stopOn(
  resumeProblem(
    verifiedFile,
    savedVerdicts.map((v) => ({ inputIds: [], promptVersion: v.trace.promptVersion })),
    new Set(),
    prompt.version,
  ),
);

let tavily: TavilyClient | undefined;
if (args.verify) {
  const envFile = resolve(base, args['env-file']);
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  if (!process.env.SEARCH_API_KEY) {
    console.error(`SEARCH_API_KEY is not set (looked in ${envFile} and the environment).`);
    process.exit(1);
  }
  tavily = new TavilyClient({
    apiKey: process.env.SEARCH_API_KEY,
    cacheDir: join(resolve(base, args.cache), 'tavily'),
  });
}

const llm = new AnthropicLlmClient();
const budget = new Budget(args.budget);
const ctx = { promptVersion: prompt.version, dryRun: false, now: new Date() };

const keptRecords = savedRecords.filter((r) => !r.error);
if (args.resume) console.log(`Resuming: ${keptRecords.length} pair(s) already done`);
const { records: newRecords, notStarted } = await generateForPairs(
  remainingPairs(pairs, keptRecords),
  ctx,
  {
    llm,
    prompt,
    budget,
    count: args.count,
    planTruths: pairs.flat(),
    alreadyUsed: keptRecords.flatMap((r) => r.accepted.map((l) => l.text)),
    onRecord: startRows(outFile, keptRecords),
  },
);
const records = [...keptRecords, ...newRecords];
const lies = records.flatMap((r) => r.accepted);
console.log(
  `✓ ${records.length} pair(s) → ${lies.length} lie(s) passed the code checks → ${outFile}`,
);
if (notStarted) console.log(`  pairs not started (budget reached): ${notStarted}`);
const reasons: Record<string, number> = {};
for (const r of records)
  for (const x of r.rejected)
    for (const reason of x.reasons) reasons[reason] = (reasons[reason] ?? 0) + 1;
console.log(`  rejected by checks: ${JSON.stringify(reasons)}`);

if (tavily) {
  const verifyPrompts = {
    queries: await loadPrompt(promptsDir, 'verify-queries'),
    judge: await loadPrompt(promptsDir, 'verify-judge'),
    plausibility: await loadPrompt(promptsDir, 'plausibility'),
  };
  const wiki = new WikiClient({ cacheDir: join(resolve(base, args.cache), 'wikipedia') });
  const keptVerified = settledVerdicts(lies, savedVerdicts, args['min-plausibility']);
  const alreadyVerified = new Set(keptVerified.map((v) => v.lie.id));
  const { verified: newVerified, stats } = await verifyLies(
    lies
      .filter((l) => !alreadyVerified.has(l.id))
      .map(({ id, category, text }) => ({ id, category, text })),
    ctx,
    {
      llm,
      prompts: verifyPrompts,
      wiki,
      tavily,
      budget,
      minPlausibility: args['min-plausibility'],
      onVerified: startRows(verifiedFile, keptVerified),
    },
  );
  const verified = [...keptVerified, ...newVerified];
  if (stats.notStarted) console.log(`  lies not verified (budget reached): ${stats.notStarted}`);
  const weak = verified.filter(needsRecheck).length;
  if (weak) {
    console.log(`  incomplete, because a call or a search failed: ${weak}; --resume rechecks them`);
  }

  const report = gate2Report(pairs, records, verified);
  await writeFile(`${stem}.gate2.json`, JSON.stringify(report, null, 2) + '\n');
  console.log(`\nGate 2 → ${stem}.gate2.json`);
  console.log(
    `  rounds with at least one passing lie: ${report.roundsWithPassingLie} / ${report.rounds}`,
  );
  console.log(
    `  lies: ${report.liesGenerated} generated → ${report.liesPassedChecks} passed checks → ${report.liesPassedVerification} passed verification`,
  );
  console.log(
    `  "lies" the judge found TRUE (would have been false lies): ${report.liesSupported}`,
  );
  console.log(`  plausibility of checked lies: ${JSON.stringify(report.plausibility)}`);
  console.log(`  Tavily: ${tavily.stats.searches} search(es), ${tavily.stats.cacheHits} cached`);
  console.log(
    `  cost per round (truths + generation + verification): ~$${report.costPerRoundUsd.toFixed(3)}`,
  );
}
for (const [model, m] of budget.byModel) {
  console.log(
    `  ${model}: ${m.calls} call(s), ${m.inputTokens} in / ${m.outputTokens} out tokens, ~$${m.usd.toFixed(4)}`,
  );
}
console.log(`  estimated Claude spend this run: $${budget.spentUsd.toFixed(4)}`);
