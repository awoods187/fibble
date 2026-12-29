import { defineConfig, devices } from '@playwright/test';
import { BREAKABLE_URL, CONTENT_SWITCH, EXAMPLE_CONTENT, GAME_URL } from './e2e/servers';

/**
 * Browser tests (`pnpm test:e2e`): the built game, played in real browsers. Run `pnpm build`
 * first, because `next start` serves whatever was built last.
 */

const server = (url: string, contentDir: string) => ({
  command: `pnpm exec next start -p ${new URL(url).port}`,
  url: `${url}/about`,
  // Never test a server someone left running: it could be an old build, or use real data.
  reuseExistingServer: false,
  env: {
    FIBBLE_CONTENT_DIR: contentDir,
    // Set but empty, so a developer's .env.local can't point the tests at production.
    DATABASE_URL: '',
    POSTHOG_KEY: '',
    NEXT_TELEMETRY_DISABLED: '1',
  },
});

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: GAME_URL,
    locale: 'en-US',
    timezoneId: 'America/New_York',
    // Offline is tested on its own; everywhere else a service worker would only hide requests.
    serviceWorkers: 'block',
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'android', use: devices['Pixel 7'] },
    { name: 'iphone', use: devices['iPhone 15'] },
    { name: 'desktop', use: devices['Desktop Chrome'], testIgnore: '**/swipe.spec.ts' },
  ],
  webServer: [server(GAME_URL, EXAMPLE_CONTENT), server(BREAKABLE_URL, CONTENT_SWITCH)],
});
