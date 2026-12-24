export function cn(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}

const intFmt = new Intl.NumberFormat('es-VE', { maximumFractionDigits: 0 });
const dec1Fmt = new Intl.NumberFormat('es-VE', { maximumFractionDigits: 1, minimumFractionDigits: 1 });
const dec2Fmt = new Intl.NumberFormat('es-VE', { maximumFractionDigits: 2, minimumFractionDigits: 2 });

export function fmtInt(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return intFmt.format(value);
}

export function fmtDec(value: number | null | undefined, digits = 1): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return (digits === 2 ? dec2Fmt : dec1Fmt).format(value);
}

export function fmtCompact(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  const abs = Math.abs(value);
  if (abs < 1000) return intFmt.format(value);
  if (abs < 1_000_000) return `${dec1Fmt.format(value / 1000)} mil`;
  if (abs < 1_000_000_000) return `${dec1Fmt.format(value / 1_000_000)} M`;
  return `${dec1Fmt.format(value / 1_000_000_000)} mil M`;
}

export function fmtShare(fraction: number | null | undefined, digits = 1): string {
  if (fraction === null || fraction === undefined || !Number.isFinite(fraction)) return '—';
  return `${fmtDec(fraction * 100, digits)}%`;
}

export function fmtPctSigned(pct: number | null | undefined, digits = 1): string {
  if (pct === null || pct === undefined || !Number.isFinite(pct)) return '—';
  const sign = pct > 0 ? '+' : '';
  return `${sign}${fmtDec(pct, digits)}%`;
}

export function fmtPct(pct: number | null | undefined, digits = 1): string {
  if (pct === null || pct === undefined || !Number.isFinite(pct)) return '—';
  return `${fmtDec(pct, digits)}%`;
}

const MONTHS_SHORT = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

export function monthLabel(value: string | null | undefined): string {
  if (!value) return '—';
  const match = /^(\d{4})-(\d{2})/.exec(value);
  if (!match) return value;
  const month = Number(match[2]);
  return `${MONTHS_SHORT[month - 1] ?? match[2]} ${match[1]}`;
}

export function fmtDate(value: string | null | undefined, withTime = false): string {
  if (!value) return '—';
  const raw = String(value).trim();
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})/.exec(raw);
  if (!dateOnly) return raw;
  const [, y, m, d] = dateOnly;
  const base = `${d}/${m}/${y}`;
  if (!withTime) return base;
  const timeMatch = /[T ](\d{2}:\d{2})/.exec(raw);
  return timeMatch ? `${base} ${timeMatch[1]}` : base;
}

export function todayISO(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDaysISO(dateISO: string, days: number): string {
  const [y, m, d] = dateISO.split('-').map(Number);
  const date = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function timeAgo(iso: string | null | undefined): string {
  if (!iso) return '—';
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return '—';
  const diff = Math.max(0, Date.now() - ts);
  const sec = Math.floor(diff / 1000);
  if (sec < 60) return `hace ${sec}s`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `hace ${min} min`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `hace ${hr} h`;
  const days = Math.floor(hr / 24);
  return `hace ${days} d`;
}

export function csvEscape(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  if (/[",\n;]/.test(raw)) return `"${raw.replace(/"/g, '""')}"`;
  return raw;
}

export function downloadCSV(filename: string, headers: string[], rows: Array<Array<unknown>>, traceId?: string): void {
  const finalHeaders = traceId ? [...headers, '_export_trace'] : headers;
  const finalRows = traceId ? rows.map((row) => [...row, traceId]) : rows;
  const lines = [finalHeaders.map(csvEscape).join(';'), ...finalRows.map((row) => row.map(csvEscape).join(';'))];
  const blob = new Blob(['\ufeff' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return 'Error inesperado';
}

export function factorLabel(factor: string): string {
  switch (factor) {
    case 'total_envios':
      return 'Envíos';
    case 'total_unidades':
      return 'Unidades';
    case 'contrapartes':
      return 'Contrapartes';
    default:
      return factor;
  }
}

export function statusLabel(status: string | null | undefined): string {
  switch (status) {
    case 'COMPLETED':
      return 'Completado';
    case 'RUNNING':
      return 'En ejecución';
    case 'FAILED':
      return 'Fallido';
    case 'PLANNED':
      return 'Planificado';
    default:
      return status || '—';
  }
}

export function signalLabel(signal: string | null | undefined): string {
  switch (signal) {
    case 'sin_alerta_de_volumen':
      return 'Sin alerta de volumen';
    case 'alerta_volumen':
      return 'Alerta de volumen';
    default:
      return signal ? signal.replace(/_/g, ' ') : '—';
  }
}

export function fmtUsd(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '$0';
  return `$${new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(value)}`;
}

export function fmtUsdExact(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '$0';
  return `$${new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(value)}`;
}

export function localDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseDateKey(key: string): Date {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

export function addDaysToKey(key: string, days: number): string {
  const date = parseDateKey(key);
  date.setDate(date.getDate() + days);
  return localDateKey(date);
}

export function fmtTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return '—';
  return new Intl.DateTimeFormat('es-VE', { hour: '2-digit', minute: '2-digit', hour12: false }).format(date);
}

export function fmtShortDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return '—';
  return new Intl.DateTimeFormat('es-VE', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false }).format(date);
}

export function fmtLongDate(date: Date): string {
  return new Intl.DateTimeFormat('es-VE', { weekday: 'long', day: 'numeric', month: 'long' }).format(date);
}

export function toDateTimeLocal(iso: string | null | undefined, fallbackDate?: Date): string {
  const date = iso ? new Date(iso) : fallbackDate ?? new Date();
  if (!Number.isFinite(date.getTime())) return '';
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${y}-${m}-${d}T${hh}:${mm}`;
}
