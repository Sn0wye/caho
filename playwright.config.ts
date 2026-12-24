import { defineConfig } from '@playwright/test';

// Set by hand to test a deployed build. Unset, the suite runs against
// localhost: the production build in CI, the dev server elsewhere.
const deployedUrl = process.env.E2E_BASE_URL;
const localUrl = 'http://localhost:3210';

export default defineConfig({
  testDir: 'e2e',
  // Not *.test.ts or *.spec.ts: `bun test` would pick those up.
  testMatch: '**/*.e2e.ts',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  // A retry would hide a flaky test.
  retries: 0,
  reporter: process.env.CI ? [['list'], ['github']] : 'list',
  expect: { timeout: 10_000 },
  use: {
    baseURL: deployedUrl ?? localUrl,
    // The installed Chrome, so nothing has to be downloaded.
    channel: 'chrome',
    // Fail on the stuck step, not on the whole test's 30 s.
    actionTimeout: 10_000,
    trace: 'retain-on-failure'
  },
  webServer: deployedUrl
    ? undefined
    : {
        // CI runs `next build` first, in a step of its own.
        command: `bun run ${process.env.CI ? 'start' : 'dev'} -p 3210`,
        url: `${localUrl}/login`,
        reuseExistingServer: !process.env.CI
      }
});
