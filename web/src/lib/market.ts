import type { OverviewSeriesRow } from './types';
import { monthLabel } from './format';

export interface MonthSummary {
  month: string;
  label: string;
  envios: number;
  unidades: number;
  entidades_origen: number;
  entidades_destino: number;
}

export function summarizeOverview(series: OverviewSeriesRow[] | undefined | null): MonthSummary[] {
  const byMonth = new Map<string, MonthSummary>();
  for (const row of series ?? []) {
    const month = String(row.month ?? '').slice(0, 10);
    if (!month) continue;
    const entry =
      byMonth.get(month) ??
      ({ month, label: monthLabel(month), envios: 0, unidades: 0, entidades_origen: 0, entidades_destino: 0 } as MonthSummary);
    entry.envios = row.envios ?? entry.envios;
    entry.unidades = row.unidades ?? entry.unidades;
    if (row.rol === 'ORIGEN') entry.entidades_origen = row.entidades_activas ?? 0;
    if (row.rol === 'DESTINO') entry.entidades_destino = row.entidades_activas ?? 0;
    byMonth.set(month, entry);
  }
  return [...byMonth.values()].sort((a, b) => a.month.localeCompare(b.month));
}

export function shareOf(value: number, total: number): number {
  if (!total || total <= 0) return 0;
  return value / total;
}
