import { describe, expect, it } from 'vitest';
import { looksBinary, scanBuffer, scanText, SECRET_ENV_NAMES } from './scan';

// Fake credentials are assembled at runtime so this file never contains one
// verbatim; otherwise the repo scan (and GitHub push protection) would flag it.
const j = (...parts: string[]) => parts.join('');
const FAKE = {
  anthropic: j('sk-', 'ant-', 'api03-', 'A'.repeat(40)),
  tavily: j('tvly', '-dev-', 'B'.repeat(28)),
  posthog: j('ph', 'x_', 'F'.repeat(40)),
  posthogProject: j('ph', 'c_', 'G7'.repeat(22)),
  neon: j('na', 'pi_', 'h8'.repeat(32)),
  onePassword: j('op', 's_', 'ey', 'J', 'a1-_'.repeat(60)),
  github: j('gh', 'p_', 'C'.repeat(36)),
  githubFine: j('github', '_pat_', 'D'.repeat(50)),
  aws: j('AK', 'IA', 'E'.repeat(16)),
  pem: j('-----BEGIN ', 'RSA PRIVATE', ' KEY-----'),
  dbUrl: j('postgres', 'ql://fibble:', 'S3cr3tPassw0rd', '@ep-x.neon.tech/db'),
};

const rules = (text: string, opts?: Parameters<typeof scanText>[2], file = 'f.txt') =>
  scanText(text, file, opts).map((f) => f.rule);

describe('scanText', () => {
  it.each([
    ['anthropic-key', FAKE.anthropic],
    ['tavily-key', FAKE.tavily],
    ['posthog-personal-key', FAKE.posthog],
    ['posthog-project-key', FAKE.posthogProject],
    ['neon-api-key', FAKE.neon],
    ['1password-token', FAKE.onePassword],
    ['github-token', FAKE.github],
    ['github-token', FAKE.githubFine],
    ['aws-access-key', FAKE.aws],
    ['private-key', FAKE.pem],
    ['database-url', FAKE.dbUrl],
  ])('flags a %s', (rule, secret) => {
    expect(rules(`const x = "${secret}";`)).toContain(rule);
  });

  it('reports the line and masks the value', () => {
    const [finding] = scanText(`one\ntwo ${FAKE.anthropic}\n`, 'a.ts');
    expect(finding).toMatchObject({ file: 'a.ts', line: 2, rule: 'anthropic-key' });
    expect(finding?.preview).not.toContain(FAKE.anthropic);
    expect(finding?.preview).toMatch(/^sk-ant-a…\(\d+ chars\)$/);
  });

  it.each(SECRET_ENV_NAMES)('flags %s assigned a literal value, as in a .env file', (name) => {
    expect(rules(`${name}=abcdefgh12345678`)).toContain('secret-env-assignment');
    expect(rules(`export ${name}="abcdefgh12345678"`)).toContain('secret-env-assignment');
  });

  it('allows empty, placeholder and variable values', () => {
    const text = [
      'SEARCH_API_KEY=',
      'DATABASE_URL=   # set in Vercel',
      'SEARCH_API_KEY=$(grep x .env.local)',
      'SEARCH_API_KEY=${{ secrets.SEARCH_API_KEY }}',
      'DATABASE_URL: ${{ secrets.DATABASE_URL }}',
      'postgres://user:password@localhost/db',
      'postgresql://u:<password>@host/db',
      'postgres://u:${PGPASSWORD}@host/db',
      'sk-ant-short',
      'SEARCH_API_KEY="op://Private/fibble-tavily/credential"',
      'DATABASE_URL_PUBLISHER="op://Private/fibble-neon-publisher/connection string" op run -- x',
    ].join('\n');
    expect(rules(text)).toEqual([]);
  });

  describe.each(SECRET_ENV_NAMES)('%s given a value', (name) => {
    const value = 'abcdefgh12345678';

    it.each([
      ['JSON', `{"${name}": "${value}"}`],
      ['JSON on one line', `{"a":1,"${name}":"${value}","b":2}`],
      ['TypeScript', `const env = { ${name}: '${value}' };`],
      ['a template string', `  ${name}: \`${value}\`,`],
      ['a comment', `// ${name}: '${value}'`],
    ])('is flagged when quoted, as in %s', (_, text) => {
      expect(rules(text)).toEqual(['secret-env-property']);
    });

    it.each([
      ['a block', `env:\n  ${name}: ${value}\n`],
      ['a list', `- ${name}: ${value}`],
      ['a line with a comment', `${name}: ${value} # the key`],
      ['a line ending in CRLF', `${name}: ${value}\r\nb: 1`],
      ['braces', `env: { ${name}: ${value}, B: c }`],
      ['tight braces', `env: {B: c, ${name}: ${value}}`],
      ['a quoted name', `"${name}": ${value}`],
    ])('is flagged without quotes in YAML, in %s', (_, text) => {
      expect(rules(text, {}, 'ci.yml')).toEqual(['secret-env-yaml']);
      expect(rules(text, {}, 'compose.YAML')).toEqual(['secret-env-yaml']);
      expect(rules(text, {}, 'notes.md')).toEqual([]);
    });

    it('is flagged once when quoted in YAML', () => {
      expect(rules(`  ${name}: "${value}"`, {}, 'ci.yml')).toEqual(['secret-env-property']);
    });
  });

  it('flags a real database password under its name, however it is written', () => {
    const line = `DATABASE_URL: '${FAKE.dbUrl}'`;
    expect(rules(line)).toEqual(['database-url', 'secret-env-property']);
    // The database-url rule can't read a password with a slash in it, so the name must catch it.
    const slash = j('postgres', '://u:', 'S3cr/tPass', '@h.example/db');
    expect(rules(`DATABASE_URL: '${slash}'`)).toEqual(['secret-env-property']);
    expect(rules(`DATABASE_URL=${slash}`)).toEqual(['secret-env-assignment']);
    const query = j('postgres', '://h.example/db?user=u&pass', 'word=S3cr3tPassw0rd');
    expect(rules(`DATABASE_URL: ${query}`, {}, 'ci.yml')).toEqual(['secret-env-yaml']);
  });

  it.each([
    ['a quote', "u:2024'S3cret@h1/db"],
    ['a hash', 'u:12#4/5S3cret@h1/db'],
    ['a slash, with two hosts', 'u:2024/S3cret@h1:5432,h2:5432/db'],
    ['an at sign', 'u:p@S3cretPass@h1/db'],
    ['its own setting', 'h/db?sslpassword=S3cretS3cret'],
  ])('flags a database password with %s', (_, rest) => {
    const url = j('postgres', '://', rest);
    expect(rules(`DATABASE_URL="${url}"`)).toContain('secret-env-assignment');
    expect(rules(`{ "DATABASE_URL": "${url}" }`)).toContain('secret-env-property');
    expect(rules(`DATABASE_URL: ${url}`, {}, 'ci.yml')).toContain('secret-env-yaml');
  });

  it('flags a key written as the fallback for a missing variable', () => {
    const [name, value] = ['SEARCH_API_KEY', 'abcdefgh12345678'];
    for (const v of [`\${${name}:-${value}}`, `\${{ secrets.X || '${value}' }}`]) {
      expect(rules(`${name}: ${v}`, {}, 'ci.yml')).toEqual(['secret-env-yaml']);
      expect(rules(`${name}: "${v}"`, {}, 'ci.yml')).toEqual(['secret-env-property']);
    }
  });

  it('gets through long odd lines quickly', () => {
    const start = performance.now();
    for (const piece of ['${a}', '${{a}}', '$aa', '${', '}', 'a,'])
      for (const lead of ['SEARCH_API_KEY: x', 'DATABASE_URL: postgres://', '{ POSTHOG_KEY: "'])
        rules(`${lead}${piece.repeat(2000)} !`, {}, 'ci.yml');
    expect(performance.now() - start).toBeLessThan(2000);
  });

  it('never shows any of the value of a named secret', () => {
    const [name, value] = ['POSTHOG_KEY', 'abcdefgh12345678'];
    for (const text of [`      ${name}: ${value}`, `{"${name}":"${value}"}`]) {
      const [finding] = scanText(text, 'ci.yml');
      expect(finding?.preview).toMatch(/POSTHO/);
      expect(finding?.preview).not.toMatch(/abc/);
    }
  });

  it.each([
    ['a GitHub secret', '${{ secrets.X }}'],
    ['a tight GitHub secret', '${{secrets.SEARCH_API_KEY}}'],
    ['a variable', '$MY_SEARCH_KEY_NAME'],
    ['a variable in braces', '${MY_SEARCH_KEY_NAME}'],
    ['a command', '$(cat/some/long/file)'],
    ['a 1Password reference', 'op://Private/fibble-tavily/credential'],
    ['nothing', ''],
    ['a placeholder', '<your-key-here>'],
    ['words', 'your-key-here'],
    ['another name', 'TAVILY_API_KEY'],
    ['a key cut short', 'tvly-abc123...'],
    ['a placeholder password', 'postgresql://u:password@h.example/db'],
    ['a password from a variable', 'postgresql://u:${PGPASSWORD}@h.example/db'],
    ['a password from a GitHub secret', 'postgresql://u:${{secrets.PW}}@h.example/db'],
    ['a database with no password', 'postgresql://localhost:5432/fibble_test'],
    ['a port from a variable', 'postgres://localhost:${port}/db'],
    ['a port from GitHub', 'postgres://localhost:${{ job.services.pg.ports[5432] }}/test'],
    ['a template URL', 'postgres://USER:PASSWORD@HOST:PORT/DB'],
    ['a variable with a harmless default', '${SEARCH_API_KEY:-your-key-here}'],
  ])('allows %s, quoted or in YAML', (_, value) => {
    for (const name of ['SEARCH_API_KEY', 'DATABASE_URL']) {
      expect(rules(`{ ${name}: '${value}' }`)).toEqual([]);
      expect(rules(`{"${name}": "${value}"}`)).toEqual([]);
      expect(rules(`  ${name}: ${value}`, {}, 'ci.yml')).toEqual([]);
      expect(rules(`  ${name}: "${value}"`, {}, 'ci.yml')).toEqual([]);
    }
  });

  it('allows code that names a secret without holding one', () => {
    const code = [
      'const a = { POSTHOG_KEY: process.env.POSTHOG_KEY };',
      'const b = z.object({ DATABASE_URL: z.string(), SEARCH_API_KEY: z.string().min(20) });',
      'interface Env { DATABASE_URL: string; POSTHOG_KEY?: string; SEARCH_API_KEY: string | undefined }',
      'type Env = Record<"DATABASE_URL" | "POSTHOG_KEY", string>;',
      "const c = ready ? env.POSTHOG_KEY : 'fallback-no-1';",
      "const d = { DATABASE_URL: '', POSTHOG_KEY: '' };",
      "const e = { MY_SEARCH_API_KEY_HINT: 'abcdefgh12345678' };",
      "const f = { SEARCH_API_KEY: 'the Tavily key, from 1Password 8' };",
    ].join('\n');
    expect(rules(code, {}, 'env.ts')).toEqual([]);
  });

  it('allows comments and prose that mention a name', () => {
    const prose = [
      '# SEARCH_API_KEY: tavily2026 is not set here',
      '# DATABASE_URL: see-docs/hosting.md#3-vercel',
      'description: Needs SEARCH_API_KEY: get one from tavily.com/signup2',
      'SEARCH_API_KEY: the Tavily key, version 20261228',
      'SEARCH_API_KEY:',
      '  required: true',
      '- `POSTHOG_KEY`: the project key, which starts with `phc_`',
    ].join('\n');
    expect(rules(prose, {}, 'ci.yml')).toEqual([]);
    expect(rules(prose, {}, 'README.md')).toEqual([]);
    expect(rules('napi_create_reference_with_a_very_long_function_name_here')).toEqual([]);
  });

  it('skips a line marked secret-scan: allow', () => {
    expect(rules(`${FAKE.tavily} // secret-scan: allow`)).toEqual([]);
    expect(rules(`// secret-scan: allow\n${FAKE.tavily}`)).toEqual(['tavily-key']);
  });

  it('flags secret env var names only in bundle mode', () => {
    const code = 'fetch(u,{headers:{k:process.env.SEARCH_API_KEY}})';
    expect(rules(code)).toEqual([]);
    expect(rules(code, { flagSecretNames: true })).toEqual(['secret-env-name']);
    expect(rules('const DATABASE_URL_HINT = 1', { flagSecretNames: true })).toEqual([]);
  });
});

describe('scanBuffer', () => {
  it('skips binary content', () => {
    const buf = new Uint8Array([0x89, 0x50, 0x00, ...new TextEncoder().encode(FAKE.anthropic)]);
    expect(looksBinary(buf)).toBe(true);
    expect(scanBuffer(buf, 'x.png')).toEqual([]);
  });

  it('scans text content', () => {
    expect(scanBuffer(new TextEncoder().encode(FAKE.aws), 'x')).toHaveLength(1);
  });
});
