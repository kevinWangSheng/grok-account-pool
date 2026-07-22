import { expect, test, type Request } from '@playwright/test';

const expectProtected = (request: Request) => {
  expect(request.headers()['x-management-request-token']).toBeTruthy();
  expect(request.headers()['if-match']).toBeTruthy();
  expect(request.headers()['idempotency-key']).toMatch(/^m11-/);
  expect(request.headers()['x-management-actor']).toBe('web-operator');
};

test('upgrade uses server-local paths only for protected preflight then requires scoped confirmation', async ({ page }) => {
  const artifactPath = '/srv/private/releases/grok-pool-1.5.0.tar.gz';
  const identityPath = '/srv/private/releases/grok-pool-1.5.0.identity.json';
  let preflightBody: unknown;
  let confirmBody: unknown;
  await page.route('**/api/management/v1/operations?**', route => route.fulfill({ json: { items: [] } }));
  await page.route('**/api/management/v1/operations/upgrade/preflight', async route => {
    expectProtected(route.request());
    preflightBody = route.request().postDataJSON();
    await route.fulfill({ status: 202, json: {
      operationId: 'op-upgrade-17', kind: 'upgrade', status: 'awaiting-confirmation', phase: 'preflighted', progress: 0,
      auditId: 'audit-17', confirmation: 'opaque-upgrade-confirmation', confirmationExpiresAt: '2026-07-22T12:05:00Z',
      candidate: { label: 'grok-pool 1.5.0', version: '1.5.0', digest: 'sha256:abcdef0123456789abcdef0123456789', identityFingerprint: 'ed25519:0123456789abcdef0123456789abcdef' },
      impact: { action: 'upgrade', requiresQuiescence: true },
    } });
  });
  await page.route('**/api/management/v1/operations/op-upgrade-17', route => route.fulfill({ json: { operationId: 'op-upgrade-17', kind: 'upgrade', status: 'awaiting-confirmation', phase: 'preflighted', progress: 0 } }));
  await page.route('**/api/management/v1/operations/op-upgrade-17/confirm', async route => {
    expectProtected(route.request()); confirmBody = route.request().postDataJSON();
    await route.fulfill({ status: 202, json: { operationId: 'op-upgrade-17', kind: 'upgrade', status: 'queued', phase: 'pending-response', progress: 1, auditId: 'audit-17' } });
  });

  await page.goto('/system/diagnostics');
  const surface = page.locator('[data-surface="operations"]');
  await surface.locator('[data-action="startUpgrade"]').click();
  await surface.locator('[data-field="artifactPath"]').fill(artifactPath);
  await surface.locator('[data-field="trustedIdentityPath"]').fill(identityPath);
  await surface.locator('[data-action="preflightUpgrade"]').click();

  await expect(surface.locator('[data-confirmation-gate=""]')).toBeVisible();
  await expect(surface.locator('[data-candidate-label]')).toHaveText('grok-pool 1.5.0');
  await expect(surface.locator('[data-candidate-digest]')).toContainText('sha256:abcdef');
  await expect(surface.locator('[data-identity-fingerprint]')).toContainText('ed25519:012345');
  await expect(surface).not.toContainText(artifactPath);
  await expect(surface).not.toContainText(identityPath);
  expect(preflightBody).toEqual({ artifactPath, trustedIdentityPath: identityPath });

  await expect(surface.locator('[data-action="confirmOperation"]')).toBeDisabled();
  await surface.locator('[data-field="scopedConfirmation"]').fill('grok-pool 1.5.0');
  await surface.locator('[data-action="confirmOperation"]').click();
  await expect(surface.locator('[data-operation-id="op-upgrade-17"]')).toContainText('pending-response');
  expect(confirmBody).toEqual({ confirmation: 'opaque-upgrade-confirmation', action: 'upgrade' });
});

test('recoverable operation resumes directly or enters a separately scoped rollback gate', async ({ page }) => {
  let current = {
    operationId: 'op-upgrade-23', kind: 'upgrade', status: 'recoverable', phase: 'restart', progress: 72,
    message: 'Service restart did not become ready.', auditId: 'audit-23',
    recovery: { available: true, reason: 'Readiness timeout' }, versions: { api: '1.5.0', ui: '1.5.0' },
  };
  await page.route('**/api/management/v1/operations?**', route => route.fulfill({ json: { items: [current] } }));
  await page.route('**/api/management/v1/operations/op-upgrade-23', route => route.fulfill({ json: current }));
  await page.route('**/api/management/v1/operations/op-upgrade-23/resume', async route => {
    expectProtected(route.request()); expect(route.request().postDataJSON()).toEqual({});
    current = { ...current, status: 'running', phase: 'resume-validation', progress: 74, recovery: { available: false, reason: 'Readiness timeout' } };
    await route.fulfill({ status: 202, json: current });
  });

  await page.goto('/system/diagnostics');
  const surface = page.locator('[data-surface="operations"]');
  await expect(surface.locator('[data-recovery]')).toContainText('Readiness timeout');
  await surface.locator('[data-action="resumeOperation"]').click();
  await expect(surface.locator('[data-operation-id="op-upgrade-23"]')).toContainText('resume-validation');
});

test('rollback is preflighted and confirmed with a fresh ephemeral scope', async ({ page }) => {
  const recoverable = { operationId: 'op-upgrade-31', kind: 'upgrade', status: 'recoverable', phase: 'restart', progress: 72, recovery: { available: true, reason: 'Readiness timeout' }, versions: { api: '1.5.0', ui: '1.5.0' } };
  let confirmBody: unknown;
  await page.route('**/api/management/v1/operations?**', route => route.fulfill({ json: { items: [recoverable] } }));
  await page.route('**/api/management/v1/operations/op-upgrade-31', route => route.fulfill({ json: recoverable }));
  await page.route('**/api/management/v1/operations/op-upgrade-31/rollback', async route => {
    expectProtected(route.request()); expect(route.request().postDataJSON()).toEqual({});
    await route.fulfill({ status: 202, json: {
      operation: { operationId: 'op-upgrade-31', kind: 'upgrade', status: 'awaiting-confirmation', phase: 'rollback-preflighted', progress: 72 },
      confirmation: 'opaque-rollback-confirmation', confirmationExpiresAt: '2026-07-22T12:05:00Z', impact: { action: 'rollback', requiresQuiescence: true },
    } });
  });
  await page.route('**/api/management/v1/operations/op-upgrade-31/confirm', async route => {
    expectProtected(route.request()); confirmBody = route.request().postDataJSON();
    await route.fulfill({ status: 202, json: { operationId: 'op-rollback-32', kind: 'rollback', status: 'queued', phase: 'pending-response', progress: 0 } });
  });

  await page.goto('/system/diagnostics');
  const surface = page.locator('[data-surface="operations"]');
  await surface.locator('[data-action="startRollback"]').click();
  const gate = surface.locator('[data-confirmation-action="rollback"]');
  await expect(gate).toContainText('quiesce the local service');
  await gate.locator('[data-field="scopedConfirmation"]').fill('ROLLBACK op-upgrade-3…');
  await gate.locator('[data-action="confirmOperation"]').click();
  await expect(surface.locator('[data-operation-id="op-rollback-32"]')).toContainText('pending-response');
  expect(confirmBody).toEqual({ confirmation: 'opaque-rollback-confirmation', action: 'rollback' });
});

test('version mismatch is explicit and locks every recovery mutation', async ({ page }) => {
  const mismatch = { operationId: 'op-mismatch', kind: 'upgrade', status: 'recoverable', progress: 0, recovery: { available: true }, versions: { api: '2.0.0', ui: '1.9.0' } };
  await page.route('**/api/management/v1/operations?**', route => route.fulfill({ json: { items: [mismatch] } }));
  await page.route('**/api/management/v1/operations/op-mismatch', route => route.fulfill({ json: mismatch }));
  await page.goto('/system/diagnostics');
  const surface = page.locator('[data-surface="operations"]');
  await expect(surface.locator('[data-version-mismatch]')).toContainText('mutations are locked');
  await expect(surface.locator('[data-action="startUpgrade"]')).toBeDisabled();
  await expect(surface.locator('[data-action="resumeOperation"]')).toBeDisabled();
  await expect(surface.locator('[data-action="startRollback"]')).toBeDisabled();
});
