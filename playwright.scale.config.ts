import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './test/scale-browser', outputDir: './test-results/phase3-scale', fullyParallel: false, workers: 1, retries: 0,
  reporter: [['line'], ['json', { outputFile: 'test-results/phase3-scale-report.json' }], ['html', { outputFolder: 'playwright-scale-report', open: 'never' }]],
  timeout: 120_000,
  use: { baseURL: 'http://127.0.0.1:4175', locale: 'en-US', timezoneId: 'UTC', colorScheme: 'dark', trace: 'retain-on-failure', screenshot: 'only-on-failure' },
  webServer: {
    command: 'npm run web:build && PHASE3_PRODUCT_SCALE=large PHASE3_PRODUCT_PORT=4175 npm run web:product',
    url: 'http://127.0.0.1:4175/api/management/v1/health', reuseExistingServer: false, timeout: 120_000,
  },
  projects: [{ name: 'chromium-scale', use: { ...devices['Desktop Chrome'] } }],
});
