export type OperationStatus = 'pending' | 'running' | 'succeeded' | 'failed' | 'recoverable' | 'cancelled' | string;

export interface OperationalVersion {
  current?: string;
  candidate?: string;
  api?: string;
  ui?: string;
  schema?: string;
  config?: string;
}

export interface OperationalRun {
  operationId: string;
  kind: string;
  status: OperationStatus;
  phase?: string;
  progress?: number;
  message?: string;
  recovery?: { available: boolean; action?: string; reason?: string };
  versions?: OperationalVersion;
  auditId?: string;
  updatedAt?: string;
}

const base = '/api/management/v1';

const object = (value: unknown): Record<string, unknown> => value && typeof value === 'object' ? value as Record<string, unknown> : {};
const text = (value: unknown): string | undefined => typeof value === 'string' ? value : undefined;
const number = (value: unknown): number | undefined => typeof value === 'number' && Number.isFinite(value) ? value : undefined;

export function normalizeOperationalRun(value: unknown): OperationalRun {
  const row = object(value);
  const recovery = object(row.recovery);
  const versions = object(row.versions);
  return {
    operationId: text(row.operationId) ?? text(row.id) ?? 'operation-unknown',
    kind: text(row.kind) ?? text(row.type) ?? 'operation',
    status: text(row.status) ?? 'pending',
    phase: text(row.phase),
    progress: number(row.progress),
    message: text(row.message) ?? text(row.detail),
    recovery: row.recovery ? { available: recovery.available === true, action: text(recovery.action), reason: text(recovery.reason) } : undefined,
    versions: row.versions ? {
      current: text(versions.current), candidate: text(versions.candidate), api: text(versions.api),
      ui: text(versions.ui), schema: text(versions.schema), config: text(versions.config),
    } : undefined,
    auditId: text(row.auditId),
    updatedAt: text(row.updatedAt),
  };
}

async function request(path: string, init?: RequestInit): Promise<unknown> {
  const response = await fetch(`${base}${path}`, {
    ...init,
    headers: { accept: 'application/json', ...(init?.body ? { 'content-type': 'application/json' } : {}), ...init?.headers },
  });
  if (!response.ok) {
    const problem = object(await response.json().catch(() => ({})));
    throw new Error(text(problem.detail) ?? text(problem.title) ?? `Operation request failed (${response.status})`);
  }
  return response.json();
}

export async function listOperationalRuns(): Promise<OperationalRun[]> {
  const payload = object(await request('/operations?limit=20'));
  const items = Array.isArray(payload.items) ? payload.items : Array.isArray(payload.operations) ? payload.operations : [];
  return items.map(normalizeOperationalRun);
}

export async function getOperationalRun(operationId: string): Promise<OperationalRun> {
  return normalizeOperationalRun(await request(`/operations/${encodeURIComponent(operationId)}`));
}

export async function startOperationalAction(kind: 'upgrade' | 'rollback', candidate?: string): Promise<OperationalRun> {
  return normalizeOperationalRun(await request(`/operations/${kind}`, {
    method: 'POST', body: JSON.stringify(candidate ? { candidate } : {}),
  }));
}

