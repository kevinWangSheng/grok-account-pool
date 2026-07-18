import { MaintenanceRestoreOrchestrator } from './maintenance-orchestrator.mjs';
import { startPhase2Application } from './application.mjs';

export async function startManagedPhase2Application(options = {}) {
  if (!options.config || !options.keyProvider) throw new TypeError('managed application requires config and keyProvider');
  let activeApplication = null;
  let orchestrator;
  const startApplication = async () => {
    const application = await startPhase2Application({
      ...options,
      managementRestoreExecutor: orchestrator.restoreExecutor,
      managementRestoreOrchestrator: orchestrator,
    });
    activeApplication = application;
    return application;
  };
  orchestrator = new MaintenanceRestoreOrchestrator({
    dataDir: options.config.dataDir, keyProvider: options.keyProvider,
    getApplication: () => activeApplication,
    setApplication: application => { activeApplication = application; },
    startApplication,
    now: options.now,
  });
  await startApplication();
  await orchestrator.resume();
  return Object.freeze({
    contractVersion: 'grok-pool-managed-application/v1',
    get application() { return activeApplication; },
    get orchestrator() { return orchestrator; },
    address: () => activeApplication?.address() ?? null,
    managementAddress: () => activeApplication?.managementAddress() ?? null,
    managementOrigin: () => activeApplication?.managementOrigin() ?? null,
    shutdown: options => activeApplication?.shutdown(options),
  });
}
