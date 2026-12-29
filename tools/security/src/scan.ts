/**
 * A small, dependency-free secret scanner (docs/security.md).
 *
 * Two modes:
 *  - repo:   every tracked file, looking for credential *values*.
 *  - bundle: the built browser bundle, also flagging secret variable *names*,
 *            since a server env var name in client code means it was wired up wrong.
 *
 * A line containing `secret-scan: allow` is skipped, for docs that must show a
 * pattern. Use it sparingly, and never next to a real value.
 */

export interface Rule {
  id: string;
  description: string;
  pattern: RegExp;
  /** Scan only files with these names. Every file, if missing. */
  files?: RegExp;
  /** Given the pattern's `value` group: true if it isn't a secret after all. */
  harmless?: (value: string) => boolean;
}

export interface Finding {
  file: string;
  line: number;
  rule: string;
  /** The match with most of it masked, safe to print in CI logs. */
  preview: string;
}

/** Env var names that hold secrets. Their values are never committed and never reach the browser. */
export const SECRET_ENV_NAMES = [
  'ANTHROPIC_API_KEY',
  'ANTHROPIC_AUTH_TOKEN',
  'SEARCH_API_KEY',
  'TAVILY_API_KEY',
  'DATABASE_URL',
  'DATABASE_URL_PUBLISHER',
  // Write-only, so a leak only allows junk events; still kept on the server.
  'POSTHOG_KEY',
] as const;

/** Placeholder passwords that docs and examples use in connection strings. */
const PLACEHOLDER_PASSWORD =
  /^(?:password|pass|secret|changeme|\*+|x+|<[^>]*>|\$\{[^}]*\}+|\$[A-Z_]+)$/i;

/** A database URL with no password, or a placeholder one. Anything it can't read isn't harmless. */
function isHarmlessDatabaseUrl(value: string): boolean {
  const url = /^postgres(?:ql)?:\/\/(?:[^:@/]*(?::(.*))?@)?[^:@/]*(?::\d+)?(?:[/?]|$)/.exec(value);
  if (!url || /[?&]password=/i.test(value)) return false;
  return url[1] === undefined || PLACEHOLDER_PASSWORD.test(url[1]);
}

/**
 * Values that a config file or code may give a secret's name. The providers issue these keys at
 * random, so short words can't be one.
 */
const NOT_A_KEY = [
  /^(?:\$|op:\/\/)/, // kept elsewhere: $VAR, ${{ secrets.X }}, $(command), 1Password
  /^[A-Za-z]{1,15}(?:[-_][A-Za-z]{1,15})*$/, // words: required, your-key-here, DATABASE_URL
  /(?:\.{3}|…)$/, // cut short: tvly-abc...
  PLACEHOLDER_PASSWORD,
];

const isHarmlessValue = (value: string) =>
  NOT_A_KEY.some((p) => p.test(value)) || isHarmlessDatabaseUrl(value);

const NAMES = `(?:${SECRET_ENV_NAMES.join('|')})`;

export const VALUE_RULES: Rule[] = [
  {
    id: 'anthropic-key',
    description: 'Anthropic API key or OAuth token',
    pattern: /sk-ant-[A-Za-z0-9_-]{20,}/g,
  },
  { id: 'tavily-key', description: 'Tavily API key', pattern: /tvly-[A-Za-z0-9_-]{20,}/g },
  {
    id: 'posthog-personal-key',
    description: 'PostHog personal API key (can read the project; the app never needs one)',
    pattern: /\bphx_[A-Za-z0-9]{20,}/g,
  },
  {
    // Meant to be public in most apps, but here only the server uses it. The docs give the prefix;
    // PostHog's code generates 44 letters and digits (posthog/models/utils.py).
    id: 'posthog-project-key',
    description: 'PostHog project API key',
    pattern: /\bphc_[A-Za-z0-9]{20,}/g,
  },
  {
    // "A `napi_` prefix followed by 64 characters" (neon.com/docs/manage/api-keys).
    id: 'neon-api-key',
    description: 'Neon API key',
    pattern: /\bnapi_[A-Za-z0-9]{40,}/g,
  },
  {
    // `ops_`, then base64url-encoded JSON, which always starts `eyJ`
    // (1password.dev/service-accounts/security).
    id: '1password-token',
    description: '1Password service account token',
    pattern: /\bops_eyJ[A-Za-z0-9_+/-]{40,}/g,
  },
  {
    id: 'github-token',
    description: 'GitHub token',
    pattern: /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{40,})\b/g,
  },
  { id: 'aws-access-key', description: 'AWS access key ID', pattern: /\bAKIA[0-9A-Z]{16}\b/g },
  {
    id: 'private-key',
    description: 'PEM private key',
    pattern: /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----/g,
  },
  {
    id: 'database-url',
    description: 'Database URL with a password',
    pattern: /\bpostgres(?:ql)?:\/\/[^\s:@/'"`]+:(?<value>[^\s@/'"`]+)@[^\s'"`]+/g,
    harmless: (password) => PLACEHOLDER_PASSWORD.test(password),
  },
  {
    id: 'secret-env-assignment',
    description: 'A secret env var assigned a literal value, as in a .env file or a shell',
    pattern: new RegExp(
      // [ \\t] not \\s: with the m flag, \\s would run on into the next line.
      // (?!op://) lets 1Password references through: they name a secret, they aren't one.
      `^[ \\t]*(?:export[ \\t]+)?${NAMES}[ \\t]*=[ \\t]*['"]?(?!op://)(?<value>[^\\s'"#$][^\\s'"#]{7,})`,
      'gm',
    ),
    harmless: isHarmlessDatabaseUrl,
  },
  {
    id: 'secret-env-property',
    description: 'A secret env var given a quoted value, as in JSON, TypeScript or YAML',
    // Not after a dot: in `ok ? env.POSTHOG_KEY : 'none'` it's being read, not set.
    pattern: new RegExp(
      `(?<![\\w.-])(["']?)${NAMES}\\1[ \\t]*:[ \\t]*(["'\`])(?<value>[^\\s'"\`]{8,})\\2`,
      'g',
    ),
    harmless: isHarmlessValue,
  },
  {
    id: 'secret-env-yaml',
    description: 'A secret env var given an unquoted value in YAML',
    // Elsewhere an unquoted value is code or prose: `DATABASE_URL: z.string()`.
    files: /\.ya?ml$/i,
    // One word only, up to the end of the line, a comment, or the next entry in { braces }.
    pattern: new RegExp(
      `(?:^[ \\t]*(?:-[ \\t]+)?|[{,][ \\t]*)(["']?)${NAMES}\\1[ \\t]*:[ \\t]+` +
        `(?<value>[^\\s'"#&*!|>{}[\\],](?:\\$\\{[^}\\n]*\\}+|[^\\s,}]){7,})(?=[ \\t]*(?:$|[,}#]))`,
      'gm',
    ),
    harmless: isHarmlessValue,
  },
];

const ALLOW_MARKER = 'secret-scan: allow';

function mask(match: string): string {
  return match.length <= 10 ? '****' : `${match.slice(0, 8)}…(${match.length} chars)`;
}

function lineOf(text: string, index: number): number {
  let line = 1;
  for (let i = 0; i < index; i++) if (text.charCodeAt(i) === 10) line++;
  return line;
}

function allowed(text: string, index: number): boolean {
  const start = text.lastIndexOf('\n', index - 1) + 1;
  const end = text.indexOf('\n', index);
  return text.slice(start, end === -1 ? undefined : end).includes(ALLOW_MARKER);
}

export interface ScanOptions {
  /** Also flag secret env var names (bundle mode). */
  flagSecretNames?: boolean;
}

export function scanText(text: string, file: string, options: ScanOptions = {}): Finding[] {
  const findings: Finding[] = [];
  const rules = [...VALUE_RULES];
  if (options.flagSecretNames) {
    rules.push({
      id: 'secret-env-name',
      description: 'Secret env var name in client code',
      pattern: new RegExp(`\\b(?:${SECRET_ENV_NAMES.join('|')})\\b`, 'g'),
    });
  }
  for (const rule of rules) {
    if (rule.files && !rule.files.test(file)) continue;
    for (const m of text.matchAll(rule.pattern)) {
      const index = m.index;
      if (rule.harmless?.(m.groups?.value ?? '')) continue;
      if (allowed(text, index)) continue;
      findings.push({ file, line: lineOf(text, index), rule: rule.id, preview: mask(m[0].trim()) });
    }
  }
  return findings.sort((a, b) => a.line - b.line || a.rule.localeCompare(b.rule));
}

/** Binary files (a NUL byte in the first 8 KB) are skipped. */
export function looksBinary(buf: Uint8Array): boolean {
  return buf.subarray(0, 8192).includes(0);
}

export const MAX_FILE_BYTES = 5 * 1024 * 1024;

/** Scan file contents; skips binaries and very large files. */
export function scanBuffer(buf: Uint8Array, file: string, options: ScanOptions = {}): Finding[] {
  if (buf.byteLength > MAX_FILE_BYTES || looksBinary(buf)) return [];
  return scanText(new TextDecoder().decode(buf), file, options);
}

export function formatFinding(f: Finding): string {
  return `${f.file}:${f.line}  ${f.rule}  ${f.preview}`;
}
