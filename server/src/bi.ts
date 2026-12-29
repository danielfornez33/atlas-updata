import { cachedGet } from './source.js';
import { catalogInfo, getCatalogMarketSummary } from './catalog.js';

/* ------------------------------------------------------------------ */
/* Inteligencia de negocios: agregación nacional para administración   */
/* ------------------------------------------------------------------ */

const TTL_MULTIPLIER = (() => {
  const raw = Number(process.env.CACHE_TTL_MULTIPLIER ?? '2');
  return Number.isFinite(raw) && raw > 0 ? Math.min(60, Math.max(0.1, raw)) : 2;
})();

const BI_TTL = {
  status: Math.round(60_000 * TTL_MULTIPLIER),
  resumen: Math.round(120_000 * TTL_MULTIPLIER),
  overview: Math.round(300_000 * TTL_MULTIPLIER),
  details: Math.round(300_000 * TTL_MULTIPLIER),
  analytics: Math.round(600_000 * TTL_MULTIPLIER),
};

export type BiRangeMode = 'meses' | 'historico' | 'custom';

export interface BusinessIntelligenceRange {
  mode: BiRangeMode;
  meses: number;
  range: { desde: string; hasta: string } | null;
}

type RawRow = Record<string, unknown>;

function num(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function pickNum(row: RawRow | undefined | null, ...keys: string[]): number {
  if (!row) return 0;
  for (const key of keys) {
    const value = row[key];
    if (value !== undefined && value !== null && value !== '') {
      const parsed = Number(value);
      if (Number.isFinite(parsed)) return parsed;
    }
  }
  return 0;
}

function pickText(row: RawRow | undefined | null, ...keys: string[]): string {
  if (!row) return '';
  for (const key of keys) {
    const value = row[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return '';
}

function asRows(value: unknown): RawRow[] {
  return Array.isArray(value) ? (value as RawRow[]) : [];
}

function pctChange(current: number, base: number): number | null {
  if (!Number.isFinite(current) || !Number.isFinite(base) || base <= 0) return null;
  return Math.round(((current - base) / base) * 1000) / 10;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function fmtInt(value: number): string {
  return new Intl.NumberFormat('es-VE', { maximumFractionDigits: 0 }).format(Number.isFinite(value) ? value : 0);
}

function fmtPct(value: number | null): string {
  if (value === null) return 'sin base comparable';
  return `${value > 0 ? '+' : ''}${value.toFixed(1)}%`;
}

function fmtCompact(value: number): string {
  return new Intl.NumberFormat('es-VE', { notation: 'compact', maximumFractionDigits: 1 }).format(Number.isFinite(value) ? value : 0);
}

function addMonths(monthKey: string, delta: number): string {
  const [year, month] = monthKey.split('-').map(Number);
  if (!Number.isFinite(year) || !Number.isFinite(month)) return '';
  const date = new Date(Date.UTC(year, month - 1 + delta, 1));
  return date.toISOString().slice(0, 7);
}

function shares(rows: RawRow[], metric = 'unidades'): Array<RawRow & { sharePct: number }> {
  const values = rows.map((row) => pickNum(row, metric, metric === 'unidades' ? 'total_unidades' : 'envios', 'guias'));
  const total = values.reduce((sum, value) => sum + value, 0);
  return rows.map((row, index) => ({
    ...row,
    sharePct: total > 0 ? Math.round((values[index] / total) * 1000) / 10 : 0,
  }));
}

function summarizeScores(raw: RawRow | null, role: 'ORIGEN' | 'DESTINO') {
  const items = asRows(raw?.items).slice().sort((a, b) => {
    const scoreDiff = pickNum(b, 'score') - pickNum(a, 'score');
    if (scoreDiff !== 0) return scoreDiff;
    return pickNum(b, 'total_unidades', 'total_guias') - pickNum(a, 'total_unidades', 'total_guias');
  });
  const tierMap = new Map<string, number>();
  let scoreSum = 0;
  let validScores = 0;
  const normalized = items.map((item) => {
    const tier = pickText(item, 'tier') || 'Sin tier';
    tierMap.set(tier, (tierMap.get(tier) ?? 0) + 1);
    const score = pickNum(item, 'score');
    if (score > 0) {
      scoreSum += score;
      validScores += 1;
    }
    return {
      cod_entidad: pickText(item, 'cod_sicm', 'cod_entidad'),
      razon_social: pickText(item, 'razon_social'),
      estado: pickText(item, 'estado'),
      rol: role,
      tier,
      tier_label: pickText(item, 'tier_label'),
      score,
      percentil: pickNum(item, 'percentil'),
      total_envios: pickNum(item, 'total_guias', 'total_envios'),
      total_unidades: pickNum(item, 'total_unidades', 'unidades'),
      contrapartes: pickNum(item, 'contrapartes'),
      meses: pickNum(item, 'meses'),
      primera: pickText(item, 'primera'),
      ultima: pickText(item, 'ultima'),
    };
  });
  return {
    role,
    analyzed: items.length,
    total: pickNum(raw, 'total') || items.length,
    avgScore: validScores > 0 ? Math.round((scoreSum / validScores) * 10) / 10 : null,
    tierCounts: [...tierMap.entries()]
      .map(([tier, count]) => ({ tier, count }))
      .sort((a, b) => b.count - a.count || a.tier.localeCompare(b.tier)),
    top: normalized.slice(0, 20),
  };
}

export async function getBusinessIntelligence(input: BusinessIntelligenceRange) {
  const { range, meses, mode } = input;
  const overviewQuery = range ? { desde: range.desde, hasta: range.hasta } : { meses };

  const analyticsStatus = await cachedGet<RawRow>('analytics/status', {}, BI_TTL.status).catch(() => null);

  const [
    resumen,
    overviewRaw,
    detailsOrigen,
    detailsDestino,
    scoresOrigenRaw,
    scoresDestinoRaw,
    resilienciaRaw,
    nodosRaw,
    monopolioRaw,
    catalogSummary,
  ] = await Promise.all([
    cachedGet<RawRow>('export/resumen', {}, BI_TTL.resumen).catch(() => null),
    cachedGet<RawRow>('analytics/overview', overviewQuery, BI_TTL.overview).catch(() => null),
    cachedGet<RawRow>('analytics/overview-details', { ...overviewQuery, rol: 'ORIGEN' }, BI_TTL.details).catch(() => null),
    cachedGet<RawRow>('analytics/overview-details', { ...overviewQuery, rol: 'DESTINO' }, BI_TTL.details).catch(() => null),
    cachedGet<RawRow>('analytics/advanced/scores', { rol: 'ORIGEN', meses: 12, limite: 500 }, BI_TTL.analytics).catch(() => null),
    cachedGet<RawRow>('analytics/advanced/scores', { rol: 'DESTINO', meses: 12, limite: 500 }, BI_TTL.analytics).catch(() => null),
    cachedGet<RawRow>('analytics/advanced/resiliencia', { meses: 12, limite: 100 }, BI_TTL.analytics).catch(() => null),
    cachedGet<RawRow>('analytics/advanced/nodos-criticos', { limite: 100 }, BI_TTL.analytics).catch(() => null),
    cachedGet<RawRow>('analytics/advanced/monopolio', { limite: 100 }, BI_TTL.analytics).catch(() => null),
    getCatalogMarketSummary().catch(() => null),
  ]);

  const seriesRaw = asRows(overviewRaw?.series);
  const monthMap = new Map<
    string,
    { month: string; envios: number; unidades: number; entidades_origen: number; entidades_destino: number }
  >();
  for (const row of seriesRaw) {
    const month = String(row.month ?? '').slice(0, 10);
    if (!month) continue;
    const entry =
      monthMap.get(month) ?? { month, envios: 0, unidades: 0, entidades_origen: 0, entidades_destino: 0 };
    const envios = pickNum(row, 'guias', 'envios');
    const unidades = pickNum(row, 'unidades');
    if (envios) entry.envios = envios;
    if (unidades) entry.unidades = unidades;
    if (row.rol === 'ORIGEN') entry.entidades_origen = pickNum(row, 'entidades_activas');
    if (row.rol === 'DESTINO') entry.entidades_destino = pickNum(row, 'entidades_activas');
    monthMap.set(month, entry);
  }
  const months = [...monthMap.values()].sort((a, b) => a.month.localeCompare(b.month));
  const latest = months[months.length - 1] ?? null;
  const prev = months[months.length - 2] ?? null;
  const yoyKey = latest ? addMonths(latest.month.slice(0, 7), -12) : '';
  const yoy = yoyKey ? months.find((entry) => entry.month.slice(0, 7) === yoyKey) ?? null : null;
  const last3 = months.slice(-3);
  const prev3 = months.slice(-6, -3);
  const avg = (rows: typeof months, key: 'envios' | 'unidades') =>
    rows.length ? rows.reduce((sum, row) => sum + row[key], 0) / rows.length : 0;
  const last3Avg = avg(last3, 'envios');
  const prev3Avg = avg(prev3, 'envios');
  const totalEnvios = months.reduce((sum, row) => sum + row.envios, 0);
  const totalUnidades = months.reduce((sum, row) => sum + row.unidades, 0);
  const peak = months.length ? months.reduce((best, row) => (row.envios > best.envios ? row : best)) : null;
  const trough = months.length ? months.reduce((low, row) => (row.envios < low.envios ? row : low)) : null;

  const detailsO = detailsOrigen ?? {};
  const detailsD = detailsDestino ?? {};
  const topDrogueriasRaw = asRows(detailsO.top_droguerias);
  const topFarmaciasRaw = asRows(detailsD.top_farmacias);
  const topProductosRaw = asRows(detailsO.top_productos ?? detailsD.top_productos);
  const geografiaRaw = asRows(detailsD.geografia ?? detailsO.geografia);
  const categoriasRaw = asRows(detailsO.categorias ?? detailsD.categorias);
  const topDroguerias = shares(topDrogueriasRaw).slice(0, 20);
  const topFarmacias = shares(topFarmaciasRaw).slice(0, 20);
  const geografia = shares(geografiaRaw).slice(0, 24);
  const categorias = shares(categoriasRaw).slice(0, 20);
  const sumTop = (rows: RawRow[]) =>
    rows.reduce((sum, row) => sum + pickNum(row, 'unidades', 'total_unidades'), 0);
  const topDrogSharePct = totalUnidades > 0 ? Math.round((sumTop(topDrogueriasRaw) / totalUnidades) * 1000) / 10 : null;
  const topFarmSharePct = totalUnidades > 0 ? Math.round((sumTop(topFarmaciasRaw) / totalUnidades) * 1000) / 10 : null;
  const geoUnitsTotal = sumTop(geografiaRaw);
  const geoHhi = geoUnitsTotal > 0
    ? round2(geografiaRaw.reduce((sum, row) => sum + (pickNum(row, 'unidades') / geoUnitsTotal) ** 2, 0))
    : null;

  const scoresOrigen = summarizeScores(scoresOrigenRaw, 'ORIGEN');
  const scoresDestino = summarizeScores(scoresDestinoRaw, 'DESTINO');

  const resilienciaItems = asRows(resilienciaRaw?.items);
  const criticalResiliencia = resilienciaItems.filter(
    (item) => pickNum(item, 'n_proveedores') <= 1 || pickNum(item, 'hhi') >= 0.85,
  );
  const resiliencia = {
    total: pickNum(resilienciaRaw, 'total') || resilienciaItems.length,
    analyzed: resilienciaItems.length,
    avgHhi: resilienciaItems.length
      ? round2(resilienciaItems.reduce((sum, item) => sum + pickNum(item, 'hhi'), 0) / resilienciaItems.length)
      : null,
    criticalCount: criticalResiliencia.length,
    avgProviders: resilienciaItems.length
      ? round2(resilienciaItems.reduce((sum, item) => sum + pickNum(item, 'n_proveedores'), 0) / resilienciaItems.length)
      : null,
    topRisk: resilienciaItems
      .slice()
      .sort((a, b) => pickNum(b, 'hhi') - pickNum(a, 'hhi') || pickNum(a, 'n_proveedores') - pickNum(b, 'n_proveedores'))
      .slice(0, 15)
      .map((item) => ({
        cod_entidad: pickText(item, 'cod_sicm', 'cod_entidad'),
        razon_social: pickText(item, 'razon_social'),
        estado: pickText(item, 'estado'),
        n_proveedores: pickNum(item, 'n_proveedores'),
        hhi: pickNum(item, 'hhi'),
        top_share: pickNum(item, 'top_share'),
        unidades: pickNum(item, 'unidades'),
      })),
    methodology: pickText(resilienciaRaw, 'methodology'),
  };

  const nodosItems = asRows(nodosRaw?.items);
  const nodosCriticos = {
    total: pickNum(nodosRaw, 'total') || nodosItems.length,
    analyzed: nodosItems.length,
    top: nodosItems
      .slice()
      .sort((a, b) => pickNum(b, 'farmacias_exclusivas') - pickNum(a, 'farmacias_exclusivas'))
      .slice(0, 15)
      .map((item) => ({
        cod_entidad: pickText(item, 'cod_sicm', 'cod_entidad'),
        razon_social: pickText(item, 'razon_social'),
        estado: pickText(item, 'estado'),
        farmacias_exclusivas: pickNum(item, 'farmacias_exclusivas'),
      })),
    methodology: pickText(nodosRaw, 'methodology'),
  };

  const monopolioItems = asRows(monopolioRaw?.items);
  const monopolio = {
    total: pickNum(monopolioRaw, 'total') || monopolioItems.length,
    states: monopolioItems
      .slice()
      .map((item) => {
        const farmacias = pickNum(item, 'farmacias');
        const single = pickNum(item, 'con_un_solo_proveedor');
        return {
          estado: pickText(item, 'estado'),
          farmacias,
          con_un_solo_proveedor: single,
          proveedores_promedio: round2(pickNum(item, 'proveedores_promedio')),
          singleProviderPct: farmacias > 0 ? Math.round((single / farmacias) * 1000) / 10 : 0,
        };
      })
      .sort((a, b) => b.singleProviderPct - a.singleProviderPct || b.con_un_solo_proveedor - a.con_un_solo_proveedor)
      .slice(0, 24),
    methodology: pickText(monopolioRaw, 'methodology'),
  };

  const catalog = catalogSummary
    ? {
        ...catalogSummary,
        rawEntities: catalogInfo().rawCount ?? catalogSummary.totalEntities,
        hiddenEntities: catalogInfo().hiddenCount ?? 0,
      }
    : null;

  const latestChange = latest && prev ? pctChange(latest.envios, prev.envios) : null;
  const yoyChange = latest && yoy ? pctChange(latest.envios, yoy.envios) : null;
  const momentumChange = prev3Avg > 0 ? pctChange(last3Avg, prev3Avg) : null;
  const latestUnitsChange = latest && prev ? pctChange(latest.unidades, prev.unidades) : null;

  const topDrug = topDroguerias[0] ?? null;
  const topFarm = topFarmacias[0] ?? null;
  const topProduct = topProductosRaw[0] ?? null;
  const topState = geografia[0] ?? null;
  const topCategory = categorias[0] ?? null;
  const topCritical = resiliencia.topRisk[0] ?? null;
  const topNode = nodosCriticos.top[0] ?? null;
  const topMonopolio = monopolio.states[0] ?? null;

  type InsightTone = 'positive' | 'negative' | 'warning' | 'neutral';
  interface BiInsight {
    id: string;
    category: string;
    title: string;
    detail: string;
    tone: InsightTone;
    value?: string;
  }
  const insights: BiInsight[] = [];
  if (latest && prev) {
    insights.push({
      id: 'monthly-trend',
      category: 'Tendencia',
      title: `Último mes: ${latestChange !== null && latestChange >= 0 ? 'crecimiento' : 'caída'} de ${fmtPct(latestChange)}`,
      detail: `En ${latest.month.slice(0, 7)} se observaron ${fmtInt(latest.envios)} envíos y ${fmtInt(latest.unidades)} unidades. Variación de unidades vs. mes anterior: ${fmtPct(latestUnitsChange)}.`,
      tone: latestChange === null ? 'neutral' : latestChange >= 0 ? 'positive' : 'negative',
      value: fmtInt(latest.envios),
    });
  }
  if (latest && yoy) {
    insights.push({
      id: 'year-over-year',
      category: 'Interanual',
      title: `Comparativa interanual: ${fmtPct(yoyChange)}`,
      detail: `${latest.month.slice(0, 7)} frente a ${yoy.month.slice(0, 7)} (${fmtInt(yoy.envios)} envíos).`,
      tone: yoyChange === null ? 'neutral' : yoyChange >= 0 ? 'positive' : 'negative',
      value: fmtPct(yoyChange),
    });
  }
  if (last3.length && prev3.length) {
    insights.push({
      id: 'quarter-momentum',
      category: 'Momentum',
      title: `Últimos 3 meses vs. 3 previos: ${fmtPct(momentumChange)}`,
      detail: `Promedio mensual reciente ${fmtCompact(last3Avg)} envíos frente a ${fmtCompact(prev3Avg)} envíos del trimestre anterior.`,
      tone: momentumChange === null ? 'neutral' : momentumChange >= 0 ? 'positive' : 'negative',
      value: fmtPct(momentumChange),
    });
  }
  if (peak && trough) {
    insights.push({
      id: 'peak-trough',
      category: 'Histórico',
      title: `Pico del período: ${peak.month.slice(0, 7)}`,
      detail: `Máximo ${fmtInt(peak.envios)} envíos (${fmtInt(peak.unidades)} unidades). Promedio mensual: ${fmtCompact(avg(months, 'envios'))} envíos. Valle: ${trough.month.slice(0, 7)} con ${fmtInt(trough.envios)}.`,
      tone: 'neutral',
      value: fmtInt(peak.envios),
    });
  }
  if (topDrug) {
    insights.push({
      id: 'top-provider',
      category: 'Líderes',
      title: 'Mayor proveedor del período',
      detail: `${pickText(topDrug, 'razon_social')} lidera como origen con ${fmtInt(pickNum(topDrug, 'unidades'))} unidades (${pickNum(topDrug, 'sharePct')}% del top analizado) y ${fmtInt(pickNum(topDrug, 'envios', 'guias'))} envíos.`,
      tone: 'neutral',
      value: pickText(topDrug, 'razon_social'),
    });
  }
  if (topFarm) {
    insights.push({
      id: 'top-buyer',
      category: 'Líderes',
      title: 'Mayor comprador del período',
      detail: `${pickText(topFarm, 'razon_social')} lidera como destino con ${fmtInt(pickNum(topFarm, 'unidades'))} unidades y ${fmtInt(pickNum(topFarm, 'envios', 'guias'))} envíos.`,
      tone: 'neutral',
      value: pickText(topFarm, 'razon_social'),
    });
  }
  if (topProduct) {
    insights.push({
      id: 'top-product',
      category: 'Productos',
      title: 'Producto con más unidades',
      detail: `${pickText(topProduct, 'producto', 'nombre')} acumula ${fmtInt(pickNum(topProduct, 'unidades'))} unidades y ${fmtInt(pickNum(topProduct, 'renglones'))} renglones en el período.`,
      tone: 'neutral',
      value: pickText(topProduct, 'producto', 'nombre'),
    });
  }
  if (topState) {
    insights.push({
      id: 'top-state',
      category: 'Territorio',
      title: `Principal estado: ${pickText(topState, 'estado')}`,
      detail: `Concentra ${pickNum(topState, 'sharePct')}% de las unidades geolocalizadas del período (${fmtInt(pickNum(topState, 'unidades'))} unidades). HHI geográfico: ${geoHhi ?? '—'}.`,
      tone: (geoHhi ?? 0) >= 0.35 ? 'warning' : 'neutral',
      value: `${pickNum(topState, 'sharePct')}%`,
    });
  }
  if (topCategory) {
    insights.push({
      id: 'top-category',
      category: 'Categorías',
      title: `Categoría líder: ${pickText(topCategory, 'categoria')}`,
      detail: `${fmtInt(pickNum(topCategory, 'unidades'))} unidades (${pickNum(topCategory, 'sharePct')}% del top de categorías) y ${fmtInt(pickNum(topCategory, 'envios', 'guias'))} envíos.`,
      tone: 'neutral',
      value: pickText(topCategory, 'categoria'),
    });
  }
  if (topDrogSharePct !== null) {
    insights.push({
      id: 'concentration',
      category: 'Concentración',
      title: `Top 20 proveedores: ${topDrogSharePct}% de las unidades`,
      detail: `El top 20 de droguerías/distribuidores concentra ${topDrogSharePct}% de las unidades del período. El top 20 de farmacias/destinos concentra ${topFarmSharePct ?? '—'}%.`,
      tone: topDrogSharePct >= 60 ? 'warning' : 'neutral',
      value: `${topDrogSharePct}%`,
    });
  }
  if (topCritical) {
    insights.push({
      id: 'supply-risk',
      category: 'Riesgo',
      title: `${fmtInt(resiliencia.criticalCount)} nodo(s) con dependencia crítica`,
      detail: `Entre los ${fmtInt(resiliencia.analyzed)} nodos analizados, ${fmtInt(resiliencia.criticalCount)} tienen un solo proveedor o HHI ≥ 0.85. Caso destacado: ${topCritical.razon_social} (${topCritical.estado}), HHI ${topCritical.hhi}.`,
      tone: resiliencia.criticalCount > 0 ? 'warning' : 'positive',
      value: fmtInt(resiliencia.criticalCount),
    });
  }
  if (topMonopolio) {
    insights.push({
      id: 'state-dependency',
      category: 'Competencia',
      title: `Mayor dependencia en ${topMonopolio.estado}`,
      detail: `${topMonopolio.singleProviderPct}% de sus farmacias (${fmtInt(topMonopolio.con_un_solo_proveedor)} de ${fmtInt(topMonopolio.farmacias)}) compran a un solo proveedor. Promedio de proveedores: ${topMonopolio.proveedores_promedio}.`,
      tone: topMonopolio.singleProviderPct >= 50 ? 'warning' : 'neutral',
      value: `${topMonopolio.singleProviderPct}%`,
    });
  }
  if (topNode) {
    insights.push({
      id: 'critical-node',
      category: 'Riesgo',
      title: 'Nodo crítico con más farmacias exclusivas',
      detail: `${topNode.razon_social} (${topNode.estado}) es proveedor único o principal de ${fmtInt(topNode.farmacias_exclusivas)} farmacia(s) exclusiva(s).`,
      tone: 'warning',
      value: fmtInt(topNode.farmacias_exclusivas),
    });
  }
  if (catalog) {
    insights.push({
      id: 'catalog-coverage',
      category: 'Catálogo',
      title: `${fmtInt(catalog.totalEntities)} entidades visibles en el mercado`,
      detail: `Incluye ${fmtInt(catalog.pharmacyEntities)} farmacias, droguerías o boticas en ${fmtInt(catalog.states)} estados y ${fmtInt(catalog.cities)} ciudades. ${fmtInt(catalog.hiddenEntities)} entidad(es) quedan ocultas por el filtro maestro.`,
      tone: 'neutral',
      value: fmtInt(catalog.totalEntities),
    });
  }

  const taxStatusRows = asRows(resumen?.distribucion_estatus);
  const taxTypeRows = asRows(resumen?.distribucion_tipos);

  return {
    mode,
    meses: months.length || meses,
    range: range ?? overviewRaw?.range ?? null,
    generatedAt: new Date().toISOString(),
    analyticsStatus,
    resumen,
    sourceSummary: resumen
      ? {
          envios: pickNum(resumen, 'guias', 'envios'),
          detalle: pickNum(resumen, 'detalle'),
          entidades: pickNum(resumen, 'entidades'),
          fecha_min: pickText(resumen, 'fecha_min'),
          fecha_max: pickText(resumen, 'fecha_max'),
          distribucion_estatus: taxStatusRows,
          distribucion_tipos: taxTypeRows,
        }
      : null,
    overview: { series: seriesRaw, range: overviewRaw?.range ?? null, metadata: overviewRaw?.metadata ?? null },
    details: { ORIGEN: detailsOrigen, DESTINO: detailsDestino },
    digest: {
      seriesStats: {
        monthCount: months.length,
        latest,
        prev,
        yoy,
        latestChangePct: latestChange,
        latestUnitsChangePct: latestUnitsChange,
        yoyChangePct: yoyChange,
        last3AvgEnvios: round2(last3Avg),
        prev3AvgEnvios: round2(prev3Avg),
        momentumPct: momentumChange,
        totalEnvios: Math.round(totalEnvios),
        totalUnidades: Math.round(totalUnidades),
        avgEnviosPerMonth: Math.round(avg(months, 'envios')),
        avgUnidadesPerMonth: Math.round(avg(months, 'unidades')),
        peak,
        trough,
      },
      leaders: {
        topDroguerias,
        topFarmacias,
        topProductos: topProductosRaw.slice(0, 20),
        geografia,
        categorias,
        topDrogueriasSharePct: topDrogSharePct,
        topFarmaciasSharePct: topFarmSharePct,
        geographyHhi: geoHhi,
      },
      scores: { ORIGEN: scoresOrigen, DESTINO: scoresDestino },
      risk: {
        resiliencia,
        nodosCriticos,
        monopolio,
      },
      catalog,
      insights,
    },
  };
}
