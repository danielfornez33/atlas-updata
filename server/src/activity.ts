import { cachedGet } from './source.js';
import { localizePayload } from './localize.js';

/* ------------------------------------------------------------------ */
/* Estado de actividad de entidades según recepción de envíos          */
/* ------------------------------------------------------------------ */

export const ACTIVITY_THRESHOLD_DAYS = 45;
const ACTIVITY_LOOKBACK_MONTHS = 3;
const BATCH_SIZE = 100;

export interface EntityActivityInfo {
  /** true si recibió actividad en los últimos 45 días (según último período observado). */
  activa_recepcion: boolean | null;
  /** Último mes con recepción observada (AAAA-MM) o null si no hay registro reciente. */
  ultima_recepcion: string | null;
  /** Días transcurridos desde el cierre del último mes con recepción. */
  dias_sin_recepcion: number | null;
  actividad_regla_dias: number;
}

function caracasToday(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Caracas',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function monthEnd(ultima: string): string {
  const [yearRaw, monthRaw] = ultima.slice(0, 10).split('-');
  const year = Number(yearRaw);
  const month = Number(monthRaw);
  if (!Number.isFinite(year) || !Number.isFinite(month)) return ultima.slice(0, 10);
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${yearRaw}-${monthRaw}-${String(lastDay).padStart(2, '0')}`;
}

function diffDays(fromDay: string, toDay: string): number {
  const a = Date.parse(`${fromDay}T00:00:00Z`);
  const b = Date.parse(`${toDay}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
  return Math.round((b - a) / 86_400_000);
}

export function evaluateReceptionActivity(ultima: string | null | undefined, today = caracasToday()): {
  activa: boolean;
  ultima: string | null;
  dias: number | null;
} {
  const raw = String(ultima ?? '').trim();
  if (!/^\d{4}-\d{2}-\d{2}/.test(raw)) {
    return { activa: false, ultima: null, dias: null };
  }
  const closedMonth = monthEnd(raw);
  const days = Math.max(0, diffDays(closedMonth, today));
  return {
    activa: days <= ACTIVITY_THRESHOLD_DAYS,
    ultima: raw.slice(0, 7),
    dias: days,
  };
}

/**
 * Adjunta el estado activo/inactivo por recepción a una lista de entidades.
 * Consulta la analítica de actividad como DESTINO por lotes de hasta 100
 * códigos y la cachea 10 minutos. Si la fuente falla, deja los campos en
 * null sin bloquear el Directorio.
 */
export async function attachEntityActivity<T extends { cod_sicm?: string; cod_entidad?: string }>(
  items: T[],
): Promise<Array<T & EntityActivityInfo>> {
  const today = caracasToday();
  if (!items.length) return [];
  const codes = [...new Set(items.map((item) => String(item.cod_sicm ?? item.cod_entidad ?? '')).filter(Boolean))];
  const activityByCode = new Map<string, { ultima: string | null; fallo: boolean }>();

  const chunks: string[][] = [];
  for (let i = 0; i < codes.length; i += BATCH_SIZE) chunks.push(codes.slice(i, i + BATCH_SIZE));

  const results = await Promise.allSettled(
    chunks.map(async (batch) => {
      const raw = await cachedGet<{ items?: Array<Record<string, unknown>> }>(
        'analytics/advanced/scores',
        { rol: 'DESTINO', meses: ACTIVITY_LOOKBACK_MONTHS, limite: BATCH_SIZE, cod_sicms: batch },
        600_000,
      );
      const localized = localizePayload(raw);
      return { batch, items: Array.isArray(localized?.items) ? localized.items : [] };
    }),
  );

  results.forEach((result, index) => {
    const batch = chunks[index] ?? [];
    if (result.status === 'fulfilled') {
      const found = new Map<string, string | null>();
      for (const item of result.value.items) {
        const cod = String(item.cod_entidad ?? item.cod_sicm ?? '');
        if (cod) found.set(cod, typeof item.ultima === 'string' ? item.ultima : null);
      }
      for (const cod of batch) activityByCode.set(cod, { ultima: found.get(cod) ?? null, fallo: false });
    } else {
      for (const cod of batch) activityByCode.set(cod, { ultima: null, fallo: true });
    }
  });

  return items.map((item) => {
    const cod = String(item.cod_sicm ?? item.cod_entidad ?? '');
    const entry = activityByCode.get(cod);
    if (!entry || entry.fallo) {
      return { ...item, activa_recepcion: null, ultima_recepcion: null, dias_sin_recepcion: null, actividad_regla_dias: ACTIVITY_THRESHOLD_DAYS };
    }
    const evaluated = evaluateReceptionActivity(entry.ultima, today);
    return {
      ...item,
      activa_recepcion: evaluated.activa,
      ultima_recepcion: evaluated.ultima,
      dias_sin_recepcion: evaluated.dias,
      actividad_regla_dias: ACTIVITY_THRESHOLD_DAYS,
    };
  });
}
