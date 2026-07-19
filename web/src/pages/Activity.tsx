import { Seg } from '../components';
import { RequestsPage } from './Requests';
import { SessionsPage } from './Sessions';
import { UsagePage } from './Usage';
import { AuditPage } from './Audit';
import type { LiveSnapshot, Navigate } from '../App';

export type ActivityScope = 'requests' | 'sessions' | 'usage' | 'log';

interface ActivityProps {
  navigate: Navigate;
  live: LiveSnapshot;
  snapshotTick: number;
  scope: ActivityScope;
  requestId?: string;
  sessionId?: string;
  migrationId?: string;
  sessionsSubview?: 'sessions' | 'migrations';
}

const SCOPE_ROUTE: Record<ActivityScope, string> = {
  requests: '/activity/requests',
  sessions: '/activity/sessions',
  usage: '/activity/usage',
  log: '/activity/log',
};

/**
 * Activity (REDESIGN_V2 §3.2): one investigation surface with a scope switch
 * (Requests · Sessions · Usage · Log). Migrations stay a sub-scope of Sessions.
 * Each scope keeps its own table+detail — relocated, not redesigned.
 */
export function ActivityPage({ navigate, live, snapshotTick, scope, requestId, sessionId, migrationId, sessionsSubview }: ActivityProps) {
  const common = { navigate, live, snapshotTick };
  return (
    <div data-surface="activity">
      <nav className="activity-scope" data-activity-scope={scope} aria-label="Activity scope">
        <Seg name="Activity scope" value={scope}
          options={[
            { value: 'requests', label: 'Requests' },
            { value: 'sessions', label: 'Sessions' },
            { value: 'usage', label: 'Usage' },
            { value: 'log', label: 'Log' },
          ]}
          onChange={value => navigate(SCOPE_ROUTE[value as ActivityScope])} />
      </nav>
      {scope === 'requests' ? <RequestsPage {...common} requestId={requestId} /> :
        scope === 'sessions' ? <SessionsPage {...common} sessionId={sessionId} migrationId={migrationId} subview={sessionsSubview ?? 'sessions'} /> :
        scope === 'usage' ? <UsagePage {...common} /> :
        <AuditPage {...common} />}
    </div>
  );
}
