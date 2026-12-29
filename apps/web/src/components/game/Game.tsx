'use client';

import {
  applyCorrections,
  applyResult,
  CATEGORIES,
  chooseLie,
  formatPuzzleDate,
  type GameState,
  isFaulty,
  isFinished,
  type LieIndex,
  localDateString,
  markTruth,
  type MarkResult,
  newGame,
  nextRound,
  openedFrom,
  type PublicPuzzle,
  reconcile,
  recordCompletion,
  roundFingerprint,
  ROUNDS_PER_PUZZLE,
  score,
  skipCard,
  startRound,
  type Stats,
  unmarkTruth,
} from '@fibble/shared';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { messageActionClass } from '@/components/MessagePage';
import { RoundProgress } from '@/components/RoundProgress';
import { trackAnswered, trackFinished, trackStarted } from '@/lib/client/analytics';
import { fetchPuzzle, RoundReplacedError, submitAnswer } from '@/lib/client/api';
import {
  type EarlierCorrections,
  findCorrections,
  findEarlierCorrections,
  saveCorrections,
} from '@/lib/client/corrections';
import { buzz } from '@/lib/client/haptics';
import { watchForNewDay } from '@/lib/client/new-day';
import {
  isFirstVisit,
  loadGame,
  loadStats,
  markHowToSeen,
  saveFirstFinish,
  saveGame,
  saveStats,
} from '@/lib/client/storage';
import { HowTo, Splash } from './Intro';
import { Results } from './Results';
import { Reveal } from './Reveal';
import { RoundPlay } from './RoundPlay';
import { PlayToday, TodayReady } from './TodayReady';

/** Start the clock on the round now showing, if it hasn't started yet. */
const begin = (state: GameState, puzzle: PublicPuzzle): GameState => {
  const round = puzzle.rounds[state.current];
  return round ? startRound(state, state.current, Date.now(), roundFingerprint(round)) : state;
};

/** `missing`: there's no puzzle today. `failed`: we couldn't find out. */
type Screen = 'loading' | 'missing' | 'failed' | 'splash' | 'howto' | 'play';

interface Props {
  /**
   * The server's pick for today (UTC, or a sample in development), replaced by the local date's
   * puzzle. In the archive, the puzzle to play.
   */
  initialPuzzle: PublicPuzzle | null;
  /** A past puzzle, which doesn't count (ADR 0022). The page stays on it past midnight. */
  archive?: boolean;
}

/**
 * The day's game (PRD section 3, "Full user flow"), or one from the archive. The rules live in @fibble/shared; this
 * component only wires them to the screen, the API and localStorage.
 */
export function Game({ initialPuzzle, archive = false }: Props) {
  const [screen, setScreen] = useState<Screen>('loading');
  const [puzzle, setPuzzle] = useState<PublicPuzzle | null>(null);
  const [game, setGame] = useState<GameState | null>(null);
  const [stats, setStats] = useState<Stats | null>(null);
  const [today, setToday] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** The round (0-4) that was replaced while the player was on it, to say so. */
  const [replaced, setReplaced] = useState<number | null>(null);
  /** Mistakes found in the last puzzle since the player finished it. */
  const [earlier, setEarlier] = useState<EarlierCorrections | null>(null);
  /** Today's puzzle is out, but this page is still open on an older one. */
  const [todayReady, setTodayReady] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  /** The game on screen, for code that runs outside a render. */
  const gameRef = useRef<GameState>(undefined);

  const update = useCallback((next: GameState) => {
    gameRef.current = next;
    setGame(next);
    saveGame(next);
  }, []);

  const n = game?.current ?? 0;
  const play = game?.rounds[n];
  const round = puzzle?.rounds[n];

  const send = useCallback(
    async (state: GameState, roundIdx: number, previousPuzzle: string | undefined) => {
      const choice = state.rounds[roundIdx]?.choice;
      if (choice === undefined) return;
      setSubmitting(true);
      setError(null);
      try {
        const seen = state.rounds[roundIdx]?.fingerprint;
        const result = await submitAnswer(state.date, roundIdx + 1, choice, seen);
        // The game on screen, not `state`: a correction may have come in while this was checked.
        const next = applyResult(gameRef.current ?? state, roundIdx, result);
        update(next);
        trackAnswered(next, roundIdx);
        if (!result.correct) buzz('wrong');
        if (isFinished(next)) {
          if (score(next) === ROUNDS_PER_PUZZLE) buzz('perfect');
          if (!next.archive) {
            const before = loadStats();
            if (before.played === 0) saveFirstFinish(next.date);
            const s = recordCompletion(before, next.date, score(next), previousPuzzle);
            saveStats(s);
            setStats(s);
          }
          trackFinished(next);
        }
      } catch (e) {
        if (e instanceof RoundReplacedError) {
          const fresh = await fetchPuzzle(state.date).catch(() => null);
          const r = fresh?.ok
            ? reconcile(gameRef.current ?? state, fresh.puzzle.rounds)
            : undefined;
          if (fresh?.ok && r?.restarted) {
            setPuzzle(fresh.puzzle);
            update(begin(r.state, fresh.puzzle));
            setReplaced(roundIdx);
            return;
          }
        }
        setError("Couldn't check your answer. Check your connection and try again.");
      } finally {
        setSubmitting(false);
      }
    },
    [update],
  );

  // Find today's puzzle by the player's local date: a new one starts at local midnight. The
  // archive's page already has its puzzle.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const local = localDateString(new Date());
      // Today's puzzle counts, so it's never played as an archive one. Nor is tomorrow's, which is
      // already out further east.
      if (archive && initialPuzzle && initialPuzzle.date >= local) {
        return window.location.replace('/');
      }
      let p = archive || initialPuzzle?.date === local ? initialPuzzle : null;
      let failed = false;
      if (!p) {
        const res = await fetchPuzzle(local).catch(() => null);
        if (res?.ok) p = res.puzzle;
        // Only when there's no puzzle for the local date: another day's would cost a streak.
        else if (res?.status === 404) p = initialPuzzle;
        else failed = true;
      }
      if (cancelled) return;
      setToday(local);
      if (!p) return setScreen(failed ? 'failed' : 'missing');
      const saved = loadGame(p.date);
      // Not "no saved game": React can run this twice in development, and the first run saves.
      const first = isFirstVisit();
      // Return visits skip the splash; a first visit sees it and the how-to once.
      const resumed = reconcile(saved ?? newGame(p.date, p.puzzleNumber), p.rounds);
      const state = openedFrom(
        first ? newGame(p.date, p.puzzleNumber) : begin(resumed.state, p),
        archive ? 'archive' : 'today',
      );
      if (!first && resumed.restarted) setReplaced(state.current);
      setPuzzle(p);
      setStats(loadStats());
      update(state);
      setScreen(first ? 'splash' : 'play');
      if (!first && !(archive && isFinished(state))) trackStarted(state, false);
      // A resumed round may be locked with no answer back yet: ask again.
      const r = state.rounds[state.current];
      if (r?.choice !== undefined && !r.result) void send(state, state.current, p.previousDate);

      // The game is on screen, so mistakes found since the last visit can take their time.
      void findCorrections(state, p.rounds).then((results) => {
        if (cancelled || !results.length) return;
        saveCorrections(p.date, results);
        // Only what's on screen: saving this copy could undo what another tab has played since.
        gameRef.current = applyCorrections(gameRef.current ?? state, results);
        setGame(gameRef.current);
        setStats(loadStats());
      });
      if (!p.previousDate) return;
      const last = await findEarlierCorrections(p.previousDate);
      if (cancelled || !last) return;
      saveCorrections(last.date, last.results);
      setStats(loadStats());
      setEarlier(last);
    })();
    return () => {
      cancelled = true;
    };
  }, [initialPuzzle, archive, update, send]);

  // A page left open past midnight moves on to the new day.
  useEffect(() => {
    if (!today || archive) return;
    return watchForNewDay({
      loadedFor: today,
      getGame: () => gameRef.current,
      setReady: setTodayReady,
      reload: () => window.location.reload(),
    });
  }, [today, archive]);

  const apply = useCallback(
    (r: MarkResult) => {
      if (r.ok) update(r.state);
    },
    [update],
  );

  const onTruth = useCallback(
    (c: LieIndex) => game && apply(markTruth(game, n, c)),
    [game, n, apply],
  );
  const onUntruth = useCallback(
    (c: LieIndex) => game && apply(unmarkTruth(game, n, c)),
    [game, n, apply],
  );
  const onSkip = useCallback(
    (c: LieIndex) => game && apply(skipCard(game, n, c)),
    [game, n, apply],
  );
  const onLie = useCallback(
    (c: LieIndex) => {
      if (!game || submitting) return;
      const r = chooseLie(game, n, c, Date.now());
      if (!r.ok) return;
      update(r.state);
      void send(r.state, n, puzzle?.previousDate);
    },
    [game, n, puzzle, submitting, update, send],
  );

  const onNext = useCallback(() => {
    if (!game || !puzzle) return;
    update(begin(nextRound(game), puzzle));
    window.scrollTo({ top: 0 });
    requestAnimationFrame(() => headingRef.current?.focus());
  }, [game, puzzle, update]);

  if (screen === 'loading') {
    return (
      <p className="my-auto text-silver-500" role="status">
        {archive ? 'Loading…' : 'Loading today’s Fibble…'}
      </p>
    );
  }
  if (todayReady && !puzzle) {
    return (
      <div className="my-auto">
        <TodayReady />
      </div>
    );
  }
  if (screen === 'failed') {
    return (
      <div role="alert" className="my-auto flex flex-col items-center gap-4 text-center">
        <p className="text-silver-300">
          Couldn’t load today’s Fibble. Check your connection and try again.
        </p>
        <PlayToday
          label="Try again"
          className="rounded-xl border border-border px-4 py-2 text-silver-100"
        />
      </div>
    );
  }
  if (screen === 'missing' || !puzzle || !game || !stats) {
    return (
      <div className="my-auto flex flex-col gap-2 text-center">
        <p className="text-lg text-silver-100">No Fibble today.</p>
        <p className="text-silver-300">
          Days without a puzzle don’t break your streak. Check back soon.
        </p>
        <Link href="/archive" className={`mt-4 self-center ${messageActionClass}`}>
          Play a past one
        </Link>
      </div>
    );
  }
  if (screen === 'splash') return <Splash onPlay={() => setScreen('howto')} />;
  if (screen === 'howto') {
    return (
      <HowTo
        onDone={() => {
          markHowToSeen();
          update(begin(game, puzzle));
          setScreen('play');
          trackStarted(game, true);
        }}
      />
    );
  }

  const done = n >= ROUNDS_PER_PUZZLE;
  const roundsDone = game.rounds.filter((r) => r.result).length;

  return (
    <div className="flex w-full flex-col items-center gap-6">
      <div className="flex w-full items-center justify-between">
        <span className="font-mono text-sm tracking-stamp text-silver-300">
          #{puzzle.puzzleNumber}
        </span>
        <RoundProgress
          current={roundsDone}
          total={ROUNDS_PER_PUZZLE}
          label={done ? 'Finished' : `Round ${n + 1} of ${ROUNDS_PER_PUZZLE}`}
        />
        <span className="w-8" aria-hidden="true" />
      </div>
      {puzzle.sample && (
        <p className="font-mono text-xs tracking-stamp text-silver-500">SAMPLE PUZZLE</p>
      )}
      {archive && (
        <p className="text-sm text-silver-300">
          <Link href="/archive" className="underline underline-offset-4 hover:text-silver-100">
            Past puzzles
          </Link>{' '}
          · {formatPuzzleDate(puzzle.date)}
        </p>
      )}
      {earlier && (
        <div role="status" className="max-w-md text-center text-sm text-silver-300">
          {earlier.results.map((r) => (
            <p key={r.round}>
              Correction to #{earlier.puzzleNumber}, round {r.round}: {r.correction} Everyone gets
              the point.
            </p>
          ))}
        </div>
      )}
      {todayReady && !done && (
        <p role="status" className="text-center text-sm text-silver-300">
          A new Fibble is ready. Finish this one, or{' '}
          <PlayToday
            label="play today’s"
            className="text-silver-100 underline underline-offset-4 hover:text-white"
          />
          .
        </p>
      )}

      {done ? (
        <Results
          puzzle={puzzle}
          game={game}
          stats={stats}
          today={today}
          todayReady={todayReady}
          archive={archive}
        />
      ) : (
        round &&
        play && (
          <section
            aria-labelledby="round-title"
            className="flex w-full flex-col items-center gap-6"
          >
            <div className="text-center">
              <h2
                id="round-title"
                ref={headingRef}
                tabIndex={-1}
                className="text-sm font-medium uppercase tracking-category text-silver-300 outline-none [font-variant-caps:all-small-caps]"
              >
                <span aria-hidden="true">{CATEGORIES[n]?.emoji} </span>
                Round {n + 1}: {round.category}
              </h2>
              {!play.result && (
                <p className="mt-1 text-sm text-silver-500">
                  Two truths. One fib. Which is the lie?
                </p>
              )}
            </div>
            {replaced === n && !play.result && (
              <p role="status" className="max-w-md text-center text-sm text-silver-300">
                We found a problem with this round and replaced it. Here’s a new one.
              </p>
            )}
            {isFaulty(round) && !play.result && (
              <p role="status" className="max-w-md text-center text-sm text-silver-300">
                We found a mistake in this round, so everyone gets the point. You’ll see what it was
                after you answer.
              </p>
            )}
            {play.result ? (
              <Reveal
                key={n}
                game={game}
                round={round}
                result={play.result}
                isLast={n === ROUNDS_PER_PUZZLE - 1}
                onNext={onNext}
              />
            ) : (
              <RoundPlay
                key={`${n}-${play.fingerprint ?? ''}`}
                round={round}
                play={play}
                submitting={submitting}
                onTruth={onTruth}
                onUntruth={onUntruth}
                onSkip={onSkip}
                onLie={onLie}
              />
            )}
            {submitting && (
              <p role="status" className="text-sm text-silver-500">
                Checking…
              </p>
            )}
            {error && (
              <div role="alert" className="flex flex-col items-center gap-2 text-sm text-fib">
                <p>{error}</p>
                <button
                  type="button"
                  onClick={() => void send(game, n, puzzle.previousDate)}
                  className="rounded-xl border border-border px-4 py-2 text-silver-100"
                >
                  Try again
                </button>
              </div>
            )}
          </section>
        )
      )}
    </div>
  );
}
