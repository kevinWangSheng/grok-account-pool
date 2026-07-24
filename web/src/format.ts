/** Number/date formatting for the Instrument direction. */

const grouped = new Intl.NumberFormat('en-US', { useGrouping: true });

/** Space-grouped integer, matching the approved baselines ("1 204"). */
export function fmtCount(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return grouped.format(Math.round(value)).replace(/,/g, ' ');
}

/** Compact token quantities ("986k", "1.84M"). */
export function fmtTokens(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  const abs = Math.abs(value);
  if (abs >= 1_000_000) return `${trim(value / 1_000_000)}M`;
  if (abs >= 100_000) return `${Math.round(value / 1_000)}k`;
  if (abs >= 10_000) return `${trim(value / 1_000)}k`;
  return fmtCount(value);
}

function trim(value: number): string {
  const rounded = value >= 100 ? Math.round(value) : Math.round(value * 100) / 100;
  return String(rounded);
}

export function fmtBytes(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  if (value >= 1024 * 1024 * 1024) return `${(value / (1024 * 1024 * 1024)).toFixed(1)} GB`;
  if (value >= 1024 * 1024) return `${(value / (1024 * 1024)).toFixed(1)} MB`;
  if (value >= 1024) return `${(value / 1024).toFixed(1)} KB`;
  return `${value} B`;
}

const dateTime = new Intl.DateTimeFormat('en-US', { month: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
const timeOnly = new Intl.DateTimeFormat('en-US', { hour: '2-digit', minute: '2-digit', hour12: false });
const clock = new Intl.DateTimeFormat('en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });

/** Request duration in integer milliseconds ("820 ms", "1.4 s", "2m 05s"). */
export function fmtDuration(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value) || value < 0) return '—';
  if (value < 1000) return `${Math.round(value)} ms`;
  if (value < 60_000) return `${(value / 1000).toFixed(1)} s`;
  const minutes = Math.floor(value / 60_000);
  const seconds = Math.round((value % 60_000) / 1000);
  return `${minutes}m ${String(seconds).padStart(2, '0')}s`;
}

export function parseTime(value: string | null | undefined): Date | null {
  if (!value) return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? new Date(parsed) : null;
}

export function fmtDateTime(value: string | null | undefined): string {
  const date = parseTime(value);
  return date ? dateTime.format(date) : '—';
}

export function fmtTime(value: string | null | undefined): string {
  const date = parseTime(value);
  return date ? timeOnly.format(date) : '—';
}

export function fmtClock(value: string | number | Date | null | undefined): string {
  const date = value instanceof Date ? value : typeof value === 'number' ? new Date(value) : parseTime(value);
  return date ? clock.format(date) : '—';
}

/** "6 minutes old" / "just now" age phrasing for stale banners. */
export function fmtAge(from: string | number | Date | null | undefined, now = Date.now()): string {
  const date = from instanceof Date ? from : typeof from === 'number' ? new Date(from) : parseTime(from);
  if (!date) return 'an unknown time';
  const seconds = Math.max(0, Math.round((now - date.getTime()) / 1000));
  if (seconds < 45) return 'just now';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? '' : 's'} old`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'} old`;
  const days = Math.round(hours / 24);
  return `${days} day${days === 1 ? '' : 's'} old`;
}

/** mm:ss countdown for expiring tokens/authorizations. */
export function fmtCountdown(until: string | null | undefined, now = Date.now()): string | null {
  const date = parseTime(until);
  if (!date) return null;
  const seconds = Math.max(0, Math.round((date.getTime() - now) / 1000));
  return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
}

/** Truncate a long pseudonym/uuid for mono table cells, keeping full value in title. */
export function fmtId(value: string | null | undefined, head = 8): string {
  if (!value) return '—';
  return value.length > head + 1 ? `${value.slice(0, head)}…` : value;
}

export function fmtPercent(value: number | null | undefined, digits = 1): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return `${value.toFixed(digits)}%`;
}

/** Weights render like the baselines: 1.0 / 0.5 (never bare 1). */
export function fmtWeight(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return Number.isInteger(value) ? value.toFixed(1) : String(value);
}
