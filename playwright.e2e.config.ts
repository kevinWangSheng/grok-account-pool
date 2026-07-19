import { defineConfig, devices } from '@playwright/test';

// L2 journey e2e. Unlike the L1 fixture config, webServer launches the REAL
// scripts/production-server.mjs against a stub IdP + fake upstream (both injected
// only through existing GROK_POOL_* env overrides), with a temp data directory and
// dedicated ports. Journeys are organized by operator flow (test/journeys), each
// asserting UI-visible state AND server truth. workers:1 + file order: J1 sees the
// empty pool first; later journeys assert deltas so they are order-independent.

const IDP = 'http://127.0.0.1:4260';
const UPSTREAM_PORT = '4261';
const MGMT = 'http://127.0.0.1:4262';
const MODEL_PORT = '4263';
const REDIRECT = 'http://127.0.0.1:4264/callback';

export default defineConfig({
  testDir: './test/journeys',
  outputDir: './test-results/e2e',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  // J3 waits out the OAuth transaction TTL (floor 60s), so allow generous time.
  timeout: 100_000,
  expect: { timeout: 10_000 },
  reporter: [['line'], ['html', { outputFolder: 'playwright-e2e-report', open: 'never' }]],
  use: {
    baseURL: MGMT, locale: 'en-US', timezoneId: 'UTC', colorScheme: 'dark',
    contextOptions: { reducedMotion: 'reduce' }, trace: 'retain-on-failure', screenshot: 'only-on-failure',
  },
  webServer: [
    { command: 'node scripts/e2e-idp.mjs', url: `${IDP}/_health`, reuseExistingServer: false, timeout: 30_000, env: { E2E_IDP_PORT: '4260' } },
    { command: 'node scripts/e2e-upstream.mjs', url: `http://127.0.0.1:${UPSTREAM_PORT}/_health`, reuseExistingServer: false, timeout: 30_000, env: { E2E_UPSTREAM_PORT: UPSTREAM_PORT } },
    {
      command: 'rm -rf .local/e2e && npm run web:build && node scripts/production-server.mjs',
      url: `${MGMT}/api/management/v1/health`,
      reuseExistingServer: false,
      timeout: 120_000,
      env: {
        GROK_POOL_DATA_DIR: '.local/e2e/data',
        GROK_POOL_MANAGEMENT_PORT: '4262',
        GROK_POOL_MODEL_PORT: MODEL_PORT,
        GROK_POOL_OAUTH_REDIRECT_URI: REDIRECT,
        GROK_POOL_OIDC_ISSUER: IDP,
        GROK_POOL_AUTHORIZATION_ENDPOINT: `${IDP}/oauth2/authorize`,
        GROK_POOL_TOKEN_ENDPOINT: `${IDP}/oauth2/token`,
        GROK_POOL_USERINFO_ENDPOINT: `${IDP}/oauth2/userinfo`,
        GROK_POOL_UPSTREAM: `http://127.0.0.1:${UPSTREAM_PORT}/v1`,
        GROK_POOL_OAUTH_TRANSACTION_TTL_MS: '60000',
        GROK_POOL_OAUTH_EXPIRY_SWEEP_MS: '3000',
      },
    },
  ],
  projects: [
    { name: 'chromium-e2e', use: { ...devices['Desktop Chrome'] } },
    { name: 'webkit-e2e', use: { ...devices['Desktop Safari'] } },
  ],
});
