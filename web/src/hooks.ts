import { useCallback, useEffect, useRef, useState } from 'react';
import { BoundedSnapshotCache, fixtureName, stateForError } from './api';
import type { FetchOutcome, Problem, SurfaceState } from './types';

export interface ResourceFailure {
  state: 'error' | 'disconnected' | 'retrying' | 'permission-denied' | 'conflict' | 'terminal';
  message: string;
  problem: Problem | null;
}

export interface Resource<T> {
  data: T | null;
  status: 'loading' | 'ready' | 'error';
  failure: ResourceFailure | null;
  simulated: boolean;
  receivedAt: number | null;
  reload: () => void;
  /** Increments on every successful (re)load — used to reset dependent UI. */
  version: number;
}

const routeCache = new BoundedSnapshotCache<{ data: unknown; simulated: boolean; receivedAt: number }>(12, 30_000);

export function routeCacheSize(): number { return routeCache.size; }

export function invalidateRouteCache(): void { routeCache.clear(); }

/** Cached-then-revalidate resource loader shared by every data surface. */
export function useResource<T>(key: string, loader: (signal: AbortSignal) => Promise<FetchOutcome<T>>, deps: unknown[] = []): Resource<T> {
  // Fixture-mode caches are scoped so simulated states never leak across modes.
  const scopedKey = `${fixtureName() ?? 'production'}|${key}`;
  const cached = scopedKey ? routeCache.get(scopedKey) as { data: T; simulated: boolean; receivedAt: number } | null : null;
  const [data, setData] = useState<T | null>(cached?.data ?? null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>(cached ? 'ready' : 'loading');
  const [failure, setFailure] = useState<ResourceFailure | null>(null);
  const [simulated, setSimulated] = useState(cached?.simulated ?? false);
  const [receivedAt, setReceivedAt] = useState<number | null>(cached?.receivedAt ?? null);
  const [version, setVersion] = useState(0);
  const generation = useRef(0);
  const loaderRef = useRef(loader);
  loaderRef.current = loader;

  const run = useCallback((background: boolean) => {
    const ticket = ++generation.current;
    const controller = new AbortController();
    if (!background) setStatus(current => (current === 'ready' ? current : 'loading'));
    loaderRef.current(controller.signal).then(outcome => {
      if (generation.current !== ticket) return;
      if (scopedKey) routeCache.set(scopedKey, { data: outcome.data, simulated: outcome.simulated, receivedAt: Date.now() });
      setData(() => outcome.data);
      setSimulated(outcome.simulated);
      setReceivedAt(Date.now());
      setFailure(null);
      setStatus('ready');
      setVersion(value => value + 1);
    }).catch(cause => {
      if (generation.current !== ticket || controller.signal.aborted) return;
      const mapped = stateForError(cause);
      setFailure({ state: mapped.state, message: mapped.message, problem: mapped.problem });
      setStatus('error');
    });
    return controller;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, ...deps]);

  useEffect(() => {
    const controller = run(false);
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [run]);

  const reload = useCallback(() => { run(true); }, [run]);

  return { data, status, failure, simulated, receivedAt, reload, version };
}

/** Ticking clock for countdowns/ages. */
export function useNow(intervalMs = 1000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(timer);
  }, [intervalMs]);
  return now;
}

export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const media = window.matchMedia(query);
    const update = () => setMatches(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, [query]);
  return matches;
}

/** Resolve the shared surface state for a resource (content-and-states.md). */
export function resolveSurfaceState<T>(resource: Resource<T>, { isEmpty, stale }: { isEmpty?: (data: T) => boolean; stale?: (data: T, receivedAt: number | null) => boolean } = {}): SurfaceState {
  if (resource.status === 'loading' && !resource.data) return 'loading';
  if (resource.status === 'error' && !resource.data) return resource.failure?.state ?? 'error';
  if (resource.data !== null) {
    if (isEmpty?.(resource.data)) return 'empty';
    if (stale?.(resource.data, resource.receivedAt)) return 'stale';
    return 'ready';
  }
  return 'loading';
}
