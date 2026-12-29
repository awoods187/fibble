import { execFileSync } from 'node:child_process';
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { realPuzzleFiles } from './puzzles';
import { gitRoot, scanSource } from './sources';

const REPO = resolve(import.meta.dirname, '../../..');
const j = (...parts: string[]) => parts.join('');

/** By this repo's own rules: a developer's global ignore file mustn't hide a missing one. */
const GIT = ['-C', REPO, '-c', 'core.excludesFile=/dev/null'];

function ignored(path: string): boolean {
  try {
    execFileSync('git', [...GIT, 'check-ignore', '-q', '--no-index', path]);
    return true;
  } catch {
    return false;
  }
}

// These read the whole repo, so turbo.json turns off caching for this package's tests. With it,
// Turborepo would replay an old pass after a file changed anywhere else.
describe('this repo', () => {
  it('contains no secrets in any committable file', async () => {
    const { files, findings } = await scanSource({ kind: 'repo', root: REPO });
    expect(files).toBeGreaterThan(50);
    expect(findings).toEqual([]);
  });

  it.each([
    '.env',
    '.env.local',
    '.env.production',
    '.env.development.local',
    'apps/web/.env.local',
    'packages/pipeline/.env',
  ])('git-ignores %s', (path) => {
    expect(ignored(path)).toBe(true);
  });

  it.each(
    ['bank/2099-01-01.json', 'spares/history-1.json', 'review-log/2099-01-01-abc.json'].flatMap(
      (path) => [path, `packages/pipeline/${path}`],
    ),
  )('git-ignores %s, where the pipeline writes real puzzles', (path) => {
    expect(ignored(path)).toBe(true);
  });

  it.each([
    'packages/pipeline/prompts/production-v5/reword.md',
    'packages/pipeline/prompts/production/production-v5/reword.md',
    'packages/pipeline/prompts/new-idea.md',
    'prompts/production/production-v5/reword.md',
  ])('git-ignores %s, a private prompt', (path) => {
    expect(ignored(path)).toBe(true);
  });

  it('keeps the example prompts committable', () => {
    expect(ignored('packages/pipeline/prompts/example-v1/reword.md')).toBe(false);
    expect(ignored('packages/pipeline/prompts/example-v2/reword.md')).toBe(false);
  });

  it('git-ignores content/ at the root, but not the source folders with that name', () => {
    expect(ignored('content/2099-01-01.json')).toBe(true);
    expect(ignored('apps/web/src/lib/content/index.ts')).toBe(false);
    expect(ignored('packages/pipeline/src/content/sensitive.ts')).toBe(false);
  });

  it('has no real puzzle in any committable JSON file', async () => {
    // File names only: CI logs are public.
    expect(await realPuzzleFiles(REPO)).toEqual([]);
  });

  it('tracks no file that it ignores', () => {
    expect(ignored('.DS_Store') && ignored('apps/web/.DS_Store')).toBe(true);
    const args = ['ls-files', '--cached', '--ignored', '--exclude-standard'];
    expect(execFileSync('git', [...GIT, ...args], { encoding: 'utf8' })).toBe('');
  });

  it('never replays an old pass of these tests', async () => {
    const turbo = JSON.parse(await readFile(join(REPO, 'turbo.json'), 'utf8'));
    expect(turbo.tasks['@fibble/security#test']).toMatchObject({ cache: false });
  });

  it('keeps .env.example committable', () => {
    expect(ignored('.env.example')).toBe(false);
  });

  it('has only empty values in .env.example', async () => {
    const lines = (await readFile(join(REPO, '.env.example'), 'utf8')).split('\n');
    const assignments = lines.filter((l) => /^\s*[A-Z][A-Z0-9_]*\s*=/.test(l));
    expect(assignments.length).toBeGreaterThan(0);
    for (const line of assignments) expect(line).toMatch(/^\s*[A-Z][A-Z0-9_]*\s*=\s*$/);
  });

  it('never sets ANTHROPIC_API_KEY, which would override the keyless login', async () => {
    const text = await readFile(join(REPO, '.env.example'), 'utf8');
    expect(text).not.toMatch(/^\s*ANTHROPIC_API_KEY\s*=/m);
  });
});

describe('scanSource on a scratch repo', () => {
  let dir: string;
  const run = (...args: string[]) => execFileSync('git', ['-C', dir, ...args]);
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'fibble-scan-'));
    run('init', '-q');
    await writeFile(join(dir, '.gitignore'), '.env.local\n');
  });
  afterEach(() => rm(dir, { recursive: true, force: true }));

  it('scans untracked files but not git-ignored ones', async () => {
    const key = j('tvly', '-', 'X'.repeat(30));
    await writeFile(join(dir, '.env.local'), `SEARCH_API_KEY=${key}\n`);
    await writeFile(join(dir, 'notes.md'), `key: ${key}\n`);
    const { findings } = await scanSource({ kind: 'repo', root: dir });
    expect(findings.map((f) => f.file)).toEqual(['notes.md']);
  });

  it('in staged mode, scans the staged content rather than the working copy', async () => {
    const key = j('sk-', 'ant-', 'Z'.repeat(30));
    await writeFile(join(dir, 'a.ts'), `export const k = '${key}';\n`);
    run('add', 'a.ts');
    await writeFile(join(dir, 'a.ts'), 'export const k = process.env.X;\n');
    const staged = await scanSource({ kind: 'staged', root: dir });
    expect(staged.findings.map((f) => f.rule)).toEqual(['anthropic-key']);
    const repo = await scanSource({ kind: 'repo', root: dir });
    expect(repo.findings).toEqual([]);
  });

  it('scans a directory with secret names flagged, labelled by path', async () => {
    await writeFile(join(dir, 'chunk.js'), 'const a=process.env.DATABASE_URL;');
    const { findings } = await scanSource(
      { kind: 'dir', dir, label: 'bundle' },
      { flagSecretNames: true },
    );
    expect(findings).toEqual([
      expect.objectContaining({ file: join('bundle', 'chunk.js'), rule: 'secret-env-name' }),
    ]);
  });

  it('finds the git root from a subfolder', () => {
    expect(gitRoot(join(REPO, 'tools/security'))).toBe(REPO);
  });
});

describe('the pre-commit hook', () => {
  let dir: string;
  const git = (...args: string[]) => execFileSync('git', ['-C', dir, ...args], { stdio: 'pipe' });
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'fibble-hook-'));
    git('init', '-q');
    git('config', 'core.hooksPath', join(REPO, '.githooks'));
    git('config', 'user.name', 'Test');
    git('config', 'user.email', 'test@example.com');
    await writeFile(join(dir, 'a.txt'), 'a');
    git('add', 'a.txt');
  });
  afterEach(() => rm(dir, { recursive: true, force: true }));

  /** Commits with a stand-in for pnpm that logs each call, and fails for `failing`. */
  async function commit(failing: string) {
    const bin = join(dir, 'bin');
    await mkdir(bin);
    const script = `#!/bin/sh\necho "$*" >> "${dir}/calls"\ncase "$*" in *"${failing}"*) exit 1;; esac\n`;
    await writeFile(join(bin, 'pnpm'), script);
    await chmod(join(bin, 'pnpm'), 0o755);
    let committed = true;
    try {
      const PATH = `${bin}${delimiter}${process.env.PATH}`;
      const env = { ...process.env, PATH };
      execFileSync('git', ['-C', dir, 'commit', '-qm', 'x'], { env, stdio: 'pipe' });
    } catch {
      committed = false;
    }
    return { committed, calls: (await readFile(join(dir, 'calls'), 'utf8')).trim().split('\n') };
  }

  // Both always run, so one commit attempt shows every problem.
  const calls = ['--silent check:secrets --staged', '--silent check:puzzles --staged'];

  it('allows a commit when both checks pass', async () => {
    expect(await commit('nothing')).toEqual({ committed: true, calls });
  });

  it.each(['check:secrets', 'check:puzzles'])('blocks a commit when %s fails', async (check) => {
    expect(await commit(check)).toEqual({ committed: false, calls });
  });

  it('is executable in git, or git would skip it', () => {
    const entry = execFileSync('git', [...GIT, 'ls-files', '-s', '.githooks/pre-commit'], {
      encoding: 'utf8',
    });
    expect(entry).toMatch(/^100755 /);
  });
});
