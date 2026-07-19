import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './test/browser',
  outputDir: './test-results/phase3',
  fullyParallel: false,
  // The fixture server keeps deterministic mutable state (removals/controls
  // persist within a run), so each project gets its own server port and specs
  // serialize — the same guarantee the old stateless fixture had implicitly.
  workers: 1,
  retries: 0,
  reporter: [['line'], ['html', { outputFolder: 'playwright-report', open: 'never' }]],
  use: {
    locale: 'en-US',
    timezoneId: 'UTC',
    colorScheme: 'dark',
    contextOptions: { reducedMotion: 'reduce' },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer: [
    {
      command: 'npm run web:build && PHASE3_FIXTURE_PORT=4183 npm run web:fixture',
      url: 'http://127.0.0.1:4183/api/management/v1/health',
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      command: 'PHASE3_FIXTURE_PORT=4184 npm run web:fixture',
      url: 'http://127.0.0.1:4184/api/management/v1/health',
      reuseExistingServer: false,
      timeout: 60_000,
    },
  ],
  projects: [
    { name: 'chromium-desktop', use: { ...devices['Desktop Chrome'], baseURL: 'http://127.0.0.1:4183' } },
    { name: 'webkit-independent', use: { ...devices['Desktop Safari'], baseURL: 'http://127.0.0.1:4184' } },
  ],
});
