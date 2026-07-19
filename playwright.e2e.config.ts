import { defineConfig, devices } from '@playwright/test';

// L2 journey e2e. Unlike the L1 fixture config, webServer launches the REAL
// scripts/production-server.mjs against a stub IdP + fake upstream (both injected
// only through existing GROK_POOL_* env overrides).
//
// Each browser project gets its OWN production server on its own ports and its own
// temp data dir (mirroring how playwright.config.ts runs one fixture server per
// project), so both projects start from a genuinely empty pool — J1 relies on that.
// The stub IdP + fake upstream are shared: workers:1 serializes tests across projects
// and every journey resets/configures the stub before it authorizes, so there is no
// cross-project contamination. The stub /authorize reads redirect_uri from the request,
// so one IdP serves both servers' distinct loopback forwarders.

const IDP = 'http://127.0.0.1:4260';
const UPSTREAM_PORT = '4261';
const CHROME_MGMT = 'http://127.0.0.1:4262';
const WEBKIT_MGMT = 'http://127.0.0.1:4272';

const productionEnv = (dataDir: string, managementPort: string, modelPort: string, redirectPort: string) => ({
  GROK_POOL_DATA_DIR: dataDir,
  GROK_POOL_MANAGEMENT_PORT: managementPort,
  GROK_POOL_MODEL_PORT: modelPort,
  GROK_POOL_OAUTH_REDIRECT_URI: `http://127.0.0.1:${redirectPort}/callback`,
  GROK_POOL_OIDC_ISSUER: IDP,
  GROK_POOL_AUTHORIZATION_ENDPOINT: `${IDP}/oauth2/authorize`,
  GROK_POOL_TOKEN_ENDPOINT: `${IDP}/oauth2/token`,
  GROK_POOL_USERINFO_ENDPOINT: `${IDP}/oauth2/userinfo`,
  GROK_POOL_UPSTREAM: `http://127.0.0.1:${UPSTREAM_PORT}/v1`,
  GROK_POOL_OAUTH_TRANSACTION_TTL_MS: '60000',
  GROK_POOL_OAUTH_EXPIRY_SWEEP_MS: '3000',
  // J6 asserts the intermediate "Cooling down" state before recovery; under full-suite
  // load the default 4s window can lapse before the assertions reach it.
  GROK_POOL_SCHEDULER_BASE_COOLDOWN_MS: '15000',
});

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
    locale: 'en-US', timezoneId: 'UTC', colorScheme: 'dark',
    contextOptions: { reducedMotion: 'reduce' }, trace: 'retain-on-failure', screenshot: 'only-on-failure',
  },
  webServer: [
    { command: 'node scripts/e2e-idp.mjs', url: `${IDP}/_health`, reuseExistingServer: false, timeout: 30_000, env: { E2E_IDP_PORT: '4260' } },
    { command: 'node scripts/e2e-upstream.mjs', url: `http://127.0.0.1:${UPSTREAM_PORT}/_health`, reuseExistingServer: false, timeout: 30_000, env: { E2E_UPSTREAM_PORT: UPSTREAM_PORT } },
    // The chromium server builds the shared web assets; the webkit server reuses them.
    {
      command: 'rm -rf .local/e2e/chromium && npm run web:build && node scripts/production-server.mjs',
      url: `${CHROME_MGMT}/api/management/v1/health`, reuseExistingServer: false, timeout: 120_000,
      env: productionEnv('.local/e2e/chromium', '4262', '4263', '4264'),
    },
    {
      command: 'rm -rf .local/e2e/webkit && node scripts/production-server.mjs',
      url: `${WEBKIT_MGMT}/api/management/v1/health`, reuseExistingServer: false, timeout: 120_000,
      env: productionEnv('.local/e2e/webkit', '4272', '4273', '4274'),
    },
  ],
  projects: [
    { name: 'chromium-e2e', use: { ...devices['Desktop Chrome'], baseURL: CHROME_MGMT } },
    { name: 'webkit-e2e', use: { ...devices['Desktop Safari'], baseURL: WEBKIT_MGMT } },
  ],
});
