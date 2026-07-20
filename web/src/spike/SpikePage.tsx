import { lazy, Suspense, useEffect, useState } from 'react';
import { Activity, Moon, Sun } from 'lucide-react';
import { Badge, Button } from './ui';

// Lazy like codex-lb so recharts lands in its own chunk.
const SpikeAreaChart = lazy(() => import('./charts').then(m => ({ default: m.SpikeAreaChart })));
const SpikeDonutChart = lazy(() => import('./charts').then(m => ({ default: m.SpikeDonutChart })));

declare global {
  interface Window { __cspViolations: Array<{ directive: string; blockedURI: string; sample: string }> }
}

export function SpikePage() {
  const [violations, setViolations] = useState(0);
  const [theme, setTheme] = useState(() => document.documentElement.dataset.theme ?? 'light');

  useEffect(() => {
    window.__cspViolations = window.__cspViolations ?? [];
    const onViolation = (e: SecurityPolicyViolationEvent) => {
      window.__cspViolations.push({ directive: e.violatedDirective, blockedURI: e.blockedURI, sample: e.sample });
      setViolations(window.__cspViolations.length);
    };
    document.addEventListener('securitypolicyviolation', onViolation);
    return () => document.removeEventListener('securitypolicyviolation', onViolation);
  }, []);

  const toggleTheme = () => {
    const next = theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    setTheme(next);
  };

  return (
    <div className="mx-auto max-w-[1500px] p-6 font-sans">
      <header className="mb-6 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <Activity className="size-5 text-primary" />
          <h1 className="text-lg font-semibold tracking-tight">V3 Spike — Tailwind v4 + shadcn + recharts under strict CSP</h1>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant="active" data-metric="spike-badge-active"><span className="size-1.5 rounded-full bg-emerald-500" />active</Badge>
          <Badge variant="limited"><span className="size-1.5 rounded-full bg-orange-500" />limited</Badge>
          <Button variant="outline" size="icon" data-action="spike-toggle-theme" onClick={toggleTheme} aria-label="Toggle theme">
            {theme === 'dark' ? <Sun /> : <Moon />}
          </Button>
        </div>
      </header>

      <p className="mb-4 text-sm text-muted-foreground" data-metric="csp-violations" data-count={violations}>
        CSP violations observed on this page: <span className="font-mono tabular-nums">{violations}</span>
      </p>

      <div className="grid gap-4 md:grid-cols-2">
        <section className="rounded-xl border bg-card p-4 shadow-xs">
          <h2 className="mb-2 text-xs font-medium uppercase tracking-wider text-muted-foreground">Tokens by day (area)</h2>
          <Suspense fallback={<div className="h-64 animate-pulse rounded-md bg-muted" />}><SpikeAreaChart /></Suspense>
        </section>
        <section className="rounded-xl border bg-card p-4 shadow-xs">
          <h2 className="mb-2 text-xs font-medium uppercase tracking-wider text-muted-foreground">Requests by model (donut)</h2>
          <Suspense fallback={<div className="h-64 animate-pulse rounded-md bg-muted" />}><SpikeDonutChart /></Suspense>
        </section>
      </div>
    </div>
  );
}
