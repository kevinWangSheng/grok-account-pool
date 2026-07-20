const STORAGE_KEY = 'grok-pool.theme';

export type Theme = 'light' | 'dark';
export type ThemePreference = Theme | 'auto';

const media = () => matchMedia('(prefers-color-scheme: dark)');

export function currentPreference(): ThemePreference {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    return stored === 'light' || stored === 'dark' ? stored : 'auto';
  } catch { return 'auto'; }
}

export function resolvedTheme(preference: ThemePreference = currentPreference()): Theme {
  if (preference === 'auto') return media().matches ? 'dark' : 'light';
  return preference;
}

export function applyPreference(preference: ThemePreference): void {
  document.documentElement.dataset.theme = resolvedTheme(preference);
  try {
    if (preference === 'auto') localStorage.setItem(STORAGE_KEY, 'auto');
    else localStorage.setItem(STORAGE_KEY, preference);
  } catch { /* storage unavailable */ }
}

/** light → dark → auto → light. Returns the new preference. */
export function cyclePreference(): ThemePreference {
  const order: ThemePreference[] = ['light', 'dark', 'auto'];
  const next = order[(order.indexOf(currentPreference()) + 1) % order.length];
  applyPreference(next);
  return next;
}

/** While the preference is auto, follow OS theme changes live. */
export function watchSystemTheme(): () => void {
  const query = media();
  const onChange = () => { if (currentPreference() === 'auto') document.documentElement.dataset.theme = query.matches ? 'dark' : 'light'; };
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
}
