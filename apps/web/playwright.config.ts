import { defineConfig, devices } from '@playwright/test';

/**
 * End-to-end tests drive the real web app against the real API and a seeded
 * MongoDB replica set. Start the stack first (see docs/TESTING.md):
 *   npm run db:start   ·   npm run seed -- --force   ·   npm run dev:api   ·   npm run dev:web
 * or let `E2E_START_STACK=1` start an isolated in-memory stack (used in CI).
 *
 * Browsers: uses the locally installed Google Chrome (`channel: 'chrome'`) so no
 * browser download is needed; set PW_CHANNEL=chromium to use Playwright's build.
 */
const baseURL =
  process.env.E2E_BASE_URL ??
  (process.env.E2E_START_STACK
    ? `http://localhost:${process.env.E2E_PORT ?? 4190}`
    : 'http://localhost:5180');
const channel =
  process.env.PW_CHANNEL === 'chromium' ? undefined : (process.env.PW_CHANNEL ?? 'chrome');

export default defineConfig({
  testDir: './e2e',
  outputDir: './e2e/.results',
  fullyParallel: false, // the specs share one seeded database and mutate it in order
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: process.env.CI
    ? [['list'], ['html', { open: 'never', outputFolder: 'e2e/.report' }]]
    : [['list']],
  use: {
    baseURL,
    channel,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    timezoneId: 'Asia/Kolkata',
    locale: 'en-IN',
  },
  projects: [
    {
      name: 'flows',
      testMatch: /(flows|debug-[\w-]+)\.spec\.ts/,
      use: { ...devices['Desktop Chrome'], channel, viewport: { width: 1440, height: 900 } },
    },
    {
      name: 'screenshots',
      testMatch: /screenshots\.spec\.ts/,
      use: { channel, contextOptions: { reducedMotion: 'reduce' } },
    },
  ],
  webServer: process.env.E2E_START_STACK
    ? {
        command: 'node ../../scripts/e2e-stack.mjs',
        url: `${baseURL}/api/health`,
        timeout: 180_000,
        reuseExistingServer: false,
        stdout: 'pipe',
      }
    : undefined,
});
