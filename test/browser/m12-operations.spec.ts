import { expect, test } from '@playwright/test';

test('packaged operations reconcile progress and expose recovery rollback', async ({ page }) => {
  let poll = 0;
  await page.route('**/api/management/v1/operations?**', route => route.fulfill({ json: { items: [{ operationId: 'op-upgrade-17', kind: 'upgrade', status: 'running', phase: 'install', progress: 40, auditId: 'audit-17', versions: { current: '1.4.0', candidate: '1.5.0', api: '1.5.0', ui: '1.5.0', schema: '12', config: '8' } }] } }));
  await page.route('**/api/management/v1/operations/op-upgrade-17', route => route.fulfill({
    json: poll++ ? {
      operationId: 'op-upgrade-17', kind: 'upgrade', status: 'recoverable', phase: 'restart', progress: 72,
      message: 'Service restart did not become ready.', recovery: { available: true, action: 'Roll back', reason: 'Readiness timeout' },
      versions: { current: '1.4.0', candidate: '1.5.0', api: '1.5.0', ui: '1.5.0' },
    } : { operationId: 'op-upgrade-17', kind: 'upgrade', status: 'running', phase: 'install', progress: 55 },
  }));
  await page.route('**/api/management/v1/operations/rollback', route => route.fulfill({ json: { operationId: 'op-rollback-18', kind: 'rollback', status: 'running', phase: 'restore-payload', progress: 10 } }));
  await page.goto('/system/diagnostics');
  const surface = page.locator('[data-surface="operations"]');
  await expect(surface).toHaveAttribute('data-surface-state', 'ready');
  await expect(surface.locator('[data-operation-id="op-upgrade-17"]')).toContainText('audit audit-17');
  await expect(surface.locator('[data-recovery]')).toContainText('Readiness timeout', { timeout: 3_000 });
  await surface.locator('[data-action="startRollback"]').click();
  await expect(surface.locator('[data-operation-id="op-rollback-18"]')).toContainText('restore-payload');
});

test('version mismatch is explicit and locks upgrade mutation', async ({ page }) => {
  await page.route('**/api/management/v1/operations?**', route => route.fulfill({ json: { items: [{ operationId: 'op-mismatch', kind: 'upgrade', status: 'recoverable', progress: 0, recovery: { available: true }, versions: { api: '2.0.0', ui: '1.9.0' } }] } }));
  await page.route('**/api/management/v1/operations/op-mismatch', route => route.fulfill({ json: { operationId: 'op-mismatch', kind: 'upgrade', status: 'recoverable', progress: 0, recovery: { available: true }, versions: { api: '2.0.0', ui: '1.9.0' } } }));
  await page.goto('/system/diagnostics');
  const surface = page.locator('[data-surface="operations"]');
  await expect(surface.locator('[data-version-mismatch]')).toContainText('mutations are locked');
  await expect(surface.locator('[data-action="startUpgrade"]')).toBeDisabled();
  await expect(surface.locator('[data-action="startRollback"]')).toBeDisabled();
});
