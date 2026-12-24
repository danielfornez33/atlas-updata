import type { CreditState, CreditStatus, FieldOutcome, PaymentCurrency } from './types';

export function creditMeta(status: CreditState): { label: string; tone: string } {
  switch (status) {
    case 'vencido':
      return { label: 'Vencido', tone: 'border-rose-400/45 bg-rose-400/10 text-rose-200' };
    case 'excedido':
      return { label: 'Excedido', tone: 'border-rose-400/45 bg-rose-400/10 text-rose-200' };
    case 'por_vencer':
      return { label: 'Por vencer', tone: 'border-amber-400/45 bg-amber-400/10 text-amber-200' };
    case 'al_dia':
      return { label: 'Al día', tone: 'border-emerald-400/40 bg-emerald-400/10 text-emerald-200' };
    default:
      return { label: 'Sin crédito', tone: 'border-line-strong bg-abyss-800 text-mist-400' };
  }
}

export function creditToneForState(status: CreditState): string {
  return creditMeta(status).tone;
}

export function creditBalancePreview(credit: CreditStatus | null | undefined, payUsd: number): CreditStatus | null {
  if (!credit) return null;
  const balance = Math.max(0, Math.round((credit.balanceUsd - Math.max(0, payUsd)) * 100) / 100);
  const available = Math.max(0, Math.round((credit.limitUsd - balance) * 100) / 100);
  return { ...credit, balanceUsd: balance, availableUsd: available };
}

export function outcomeMeta(outcome: FieldOutcome | null | undefined): { label: string; tone: string; dot: string } {
  if (outcome === 'efectiva') {
    return {
      label: 'Visita efectiva',
      tone: 'border-emerald-400/40 bg-emerald-400/10 text-emerald-200',
      dot: 'bg-emerald-400',
    };
  }
  if (outcome === 'sin_gestion') {
    return {
      label: 'Sin gestión',
      tone: 'border-amber-400/40 bg-amber-400/10 text-amber-200',
      dot: 'bg-amber-400',
    };
  }
  return { label: 'Sin resultado', tone: 'border-line-strong bg-abyss-800 text-mist-400', dot: 'bg-mist-500' };
}

export function currencyLabel(currency: PaymentCurrency): string {
  if (currency === 'MIXTO') return 'Mixto USD + Bs';
  return currency === 'USD' ? 'USD' : 'Bs';
}

export function fmtFieldDuration(totalSeconds: number | null | undefined): string {
  if (totalSeconds === null || totalSeconds === undefined || !Number.isFinite(totalSeconds)) return '—';
  const seconds = Math.max(0, Math.round(totalSeconds));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  if (minutes < 60) return `${minutes}m ${String(rest).padStart(2, '0')}s`;
  const hours = Math.floor(minutes / 60);
  return `${hours}h ${String(minutes % 60).padStart(2, '0')}m`;
}

const usdFormatter = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 });
const vesFormatter = new Intl.NumberFormat('es-VE', { style: 'currency', currency: 'VES', maximumFractionDigits: 2 });

export function fmtFieldUsd(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return usdFormatter.format(value);
}

export function fmtFieldBs(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return vesFormatter.format(value);
}

export function fmtFieldDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return '—';
  return new Intl.DateTimeFormat('es-VE', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'America/Caracas' }).format(date);
}

export function fmtFieldDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return '—';
  return new Intl.DateTimeFormat('es-VE', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'America/Caracas',
  }).format(date);
}

export function fmtFieldTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return '—';
  return new Intl.DateTimeFormat('es-VE', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Caracas' }).format(date);
}

export function fmtDayLabel(day: string): string {
  const date = new Date(`${day}T12:00:00`);
  if (!Number.isFinite(date.getTime())) return day;
  return new Intl.DateTimeFormat('es-VE', { weekday: 'short', day: '2-digit', month: 'short' }).format(date);
}

export function caracasToday(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Caracas',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

export function shiftDay(day: string, delta: number): string {
  const ts = Date.parse(`${day}T12:00:00Z`);
  if (!Number.isFinite(ts)) return day;
  return new Date(ts + delta * 86_400_000).toISOString().slice(0, 10);
}

export function mapsUrl(opts: { lat?: number | null; lng?: number | null; query?: string; origin?: { lat: number; lng: number } | null }): string {
  if (opts.lat !== undefined && opts.lat !== null && opts.lng !== undefined && opts.lng !== null) {
    const destination = `${opts.lat},${opts.lng}`;
    const params = new URLSearchParams({ api: '1', destination, travelmode: 'driving' });
    if (opts.origin) params.set('origin', `${opts.origin.lat},${opts.origin.lng}`);
    return `https://www.google.com/maps/dir/?${params.toString()}`;
  }
  const query = opts.query?.trim() || 'Venezuela';
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

export function wazeUrl(opts: { lat?: number | null; lng?: number | null; query?: string }): string {
  if (opts.lat !== undefined && opts.lat !== null && opts.lng !== undefined && opts.lng !== null) {
    return `https://waze.com/ul?ll=${opts.lat}%2C${opts.lng}&navigate=yes`;
  }
  const query = opts.query?.trim() || 'Venezuela';
  return `https://waze.com/ul?q=${encodeURIComponent(query)}&navigate=yes`;
}

export function waPhoneUrl(phone: string): string {
  let digits = phone.replace(/\D/g, '');
  if (digits.startsWith('0')) digits = `58${digits.slice(1)}`;
  else if (!digits.startsWith('58')) digits = `58${digits}`;
  return `https://wa.me/${digits}`;
}

export function daysSinceIso(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return null;
  return Math.max(0, Math.floor((Date.now() - ts) / 86_400_000));
}

export function zoneOfClient(client: { estado: string; ciudad: string; zone?: string }): string {
  return client.zone || [client.estado, client.ciudad].filter(Boolean).join(' / ') || 'Sin zona';
}
