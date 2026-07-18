import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './test/product-browser', outputDir: './test-results/phase3-product', fullyParallel: false, workers: 1, retries: 0,
  reporter: [['line'], ['html', { outputFolder: 'playwright-product-report', open: 'never' }]],
  use: { baseURL: 'http://127.0.0.1:4174', locale: 'en-US', timezoneId: 'UTC', colorScheme: 'dark', contextOptions: { reducedMotion: 'reduce' }, trace: 'retain-on-failure', screenshot: 'only-on-failure' },
  webServer: { command: 'npm run web:build && npm run web:product', url: 'http://127.0.0.1:4174/api/management/v1/health', reuseExistingServer: false, timeout: 60_000 },
  projects: [
    { name: 'chromium-product', use: { ...devices['Desktop Chrome'] } },
    { name: 'webkit-product', use: { ...devices['Desktop Safari'] } },
  ],
});
