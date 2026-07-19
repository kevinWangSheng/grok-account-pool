/**
 * CLI-connect information (REDESIGN_V2 §3.3 / G3, Job 5).
 *
 * The authoritative model-gateway origin and the one env-var line the operator
 * sets are exposed by the management endpoint W2 adds (GET /cli-connection,
 * operationId getCliConnection). That endpoint is read defensively here: if it is
 * missing or reports the gateway unavailable, the UI degrades to the current
 * origin's port convention so first-run setup guidance is never blank. No
 * credentials or content are ever involved.
 */

const base = '/api/management/v1';

export interface CliConnect {
  /** Base URL the grok CLI points at (the pool's local model gateway). */
  baseUrl: string;
  /** The exact one-line env export, when the service provides it; else null. */
  envLine: string | null;
  /** Where the value came from — surfaced so the operator knows it is best-effort. */
  source: 'endpoint' | 'origin-fallback';
}

const str = (value: unknown): string | null => (typeof value === 'string' && value.trim() ? value.trim() : null);
const obj = (value: unknown): Record<string, unknown> => (value && typeof value === 'object' ? value as Record<string, unknown> : {});

function originFallback(): CliConnect {
  // The management UI and the model gateway are distinct ports; without the
  // endpoint we cannot know the model port, so show the current origin as the
  // best-effort base URL rather than inventing a port.
  return { baseUrl: location.origin, envLine: null, source: 'origin-fallback' };
}

export async function fetchCliConnect(signal?: AbortSignal): Promise<CliConnect> {
  try {
    const response = await fetch(`${base}/cli-connection`, { headers: { accept: 'application/json' }, signal });
    if (!response.ok) return originFallback();
    const body = obj(await response.json());
    const gateway = obj(body.modelGateway);
    const env = obj(body.recommendedEnv);
    const baseUrl = str(gateway.chatCompletionsBaseUrl) ?? str(gateway.origin)
      // tolerate older/alternate field names so a shape drift still degrades gracefully
      ?? str(body.modelGatewayOrigin) ?? str(body.baseUrl);
    const envLine = str(env.line) ?? str(body.envLine);
    if (!baseUrl && !envLine) return originFallback();
    return { baseUrl: baseUrl ?? location.origin, envLine, source: 'endpoint' };
  } catch {
    return originFallback();
  }
}
