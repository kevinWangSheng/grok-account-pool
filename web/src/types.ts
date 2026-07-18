import type {
  Account as ContractAccount,
  Compatibility,
  EndpointRegistry,
  ManagementEvent,
  Problem,
  ProtectionToken,
  TransportHealth,
} from './generated/management-client';

export type { Compatibility, EndpointRegistry, ManagementEvent, Problem, ProtectionToken, TransportHealth };

export type Quality = 'authoritative' | 'derived' | 'estimated' | 'unknown';
export type Freshness = 'fresh' | 'stale' | 'missing' | 'delayed' | 'contradictory';

export interface SourceQuality {
  source: string;
  quality: Quality;
  freshness: Freshness;
  observedAt: string | null;
  value?: number | null;
}

export interface HealthView {
  status: 'healthy' | 'degraded' | 'blocked' | 'unavailable' | 'incompatible';
  ready: boolean;
  dependencies: Array<{ name: string; status: string }>;
}

export interface DashboardView {
  snapshotId: string;
  accounts: { total: number; active: number; attention: number };
  requests: { lastHour: number | null; errorRate: number | null };
  sessions: { active: number | null };
  capacity: SourceQuality;
}

export interface AccountView extends ContractAccount {
  quota: SourceQuality;
}

export interface AccountPageView {
  items: AccountView[];
  nextCursor: string | null;
  snapshotId: string;
}

export type SharedStateKind =
  | 'loading'
  | 'ready'
  | 'empty'
  | 'partial'
  | 'stale'
  | 'unknown'
  | 'error'
  | 'conflict'
  | 'disconnected'
  | 'retrying'
  | 'forbidden'
  | 'terminal';

export interface FoundationMetadata {
  compatibility: Compatibility;
  protection: Omit<ProtectionToken, 'token'> & { tokenPresent: true };
  openapi: { openapi: '3.1.1'; version: '1.0.0'; namespace: '/api/management/v1' };
  registry: EndpointRegistry;
  transport: TransportHealth;
}

export interface FoundationSnapshot {
  metadata: FoundationMetadata;
  health: HealthView;
  dashboard: DashboardView;
  accounts: AccountPageView;
  state: Exclude<SharedStateKind, 'loading' | 'error' | 'conflict' | 'disconnected' | 'retrying' | 'forbidden' | 'terminal'>;
  unavailable: string[];
  receivedAt: number;
}

export interface RouteDefinition {
  path: string;
  label: string;
  owner: 'M11-T01' | 'M11-T02' | 'M11-T03' | 'M11-T04';
  description: string;
}

export type LiveConnectionState = 'connecting' | 'live' | 'disconnected' | 'retrying' | 'gap' | 'overflow';

export interface DomainItem {
  id: string;
  label: string;
  state: string;
  revision?: string;
  detail: string;
  meta: Array<{ label: string; value: string; quality?: Quality; freshness?: Freshness }>;
}

export interface DomainMetric {
  label: string;
  value: string;
  detail: string;
  quality?: Quality;
  freshness?: Freshness;
}

export interface DomainView {
  operationId: string;
  simulated: boolean;
  snapshotId: string;
  state: Exclude<SharedStateKind, 'loading' | 'error' | 'conflict' | 'disconnected' | 'retrying' | 'forbidden' | 'terminal'>;
  title: string;
  summary: string;
  items: DomainItem[];
  metrics: DomainMetric[];
  nextCursor: string | null;
  observedAt: string | null;
  source: string;
}
