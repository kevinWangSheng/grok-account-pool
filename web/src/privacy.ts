const STORAGE_KEY = 'grok-pool.privacy';

// Privacy mode blurs identifying labels (account names, ids). Pages opt labels in
// with the `privacy-blur` class; the root attribute gates the effect globally.
export function privacyEnabled(): boolean {
  try { return localStorage.getItem(STORAGE_KEY) === 'on'; } catch { return false; }
}

export function applyPrivacy(enabled: boolean): void {
  if (enabled) document.documentElement.dataset.privacy = 'blur';
  else delete document.documentElement.dataset.privacy;
  try { localStorage.setItem(STORAGE_KEY, enabled ? 'on' : 'off'); } catch { /* storage unavailable */ }
}

export function togglePrivacy(): boolean {
  const next = !privacyEnabled();
  applyPrivacy(next);
  return next;
}
