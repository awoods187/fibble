import { resolve } from 'node:path';

/** The two production servers the browser tests run against (see playwright.config.ts). */

const WEB = resolve(import.meta.dirname, '..');

export const EXAMPLE_CONTENT = resolve(WEB, '../../content-example');

/** Serves the sample days. */
export const GAME_URL = 'http://localhost:3100';

/** Reads its content from CONTENT_SWITCH, which pages.spec.ts breaks and repairs. */
export const BREAKABLE_URL = 'http://localhost:3101';
export const CONTENT_SWITCH = resolve(WEB, 'node_modules/.cache/fibble-e2e/content');
