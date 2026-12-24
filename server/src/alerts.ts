import { cachedGet } from './source.js';
import { getWorkspace, type AlertRule, type RuleType } from './workspace.js';
import { lookupCodes } from './catalog.js';

interface ScoreBrief {
  score: number;
  tier: string;
  percentil: number;
  total_guias?: number;
  total_unidades?: number;
  contrapartes?: number;
  meses?: number;
}

interface TrendBrief {
  latest_month: string | null;
  latest_guias: number | null;
  prev_guias: number | null;
  latest_unidades: number | null;
  prev_unidades: number | null;
  units_change_pct: number | null;
  guias_change_pct: number | null;
}

export interface EntityMetrics {
  cod_sicm: string;
  razon_social: string;
  tipo: string | null;
  estado: string | null;
  scores: { ORIGEN: ScoreBrief | null; DESTINO: ScoreBrief | null };
  activityMonths: number | null;
  signal: string | null;
  trend: { ORIGEN: TrendBrief | null; DESTINO: TrendBrief | null };
}

export interface TriggeredAlert {
  id: string;
  ruleId: string;
  ruleName: string;
  type: RuleType;
  severity: 'alta' | 'media' | 'baja';
  cod_sicm: string;
  razon_social: string;
  role: 'ORIGEN' | 'DESTINO';
  message: string;
  value: number | string | null;
  threshold: number | string | null;
  triggeredAt: string;
}

const TTL = 10 * 60_000;

interface RawScoreItem {
  cod_sicm: string;
  razon_social?: string;
  estado?: string;
  score: number;
  tier: string;
  percentil?: number;
  total_guias?: number;
  total_unidades?: number;
  contrapartes?: number;
  meses?: number;
}

async function fetchScores(role: 'ORIGEN' | 'DESTINO', codes: string[]): Promise<Map<string, RawScoreItem>> {
  const map = new Map<string, RawScoreItem>();
  if (!codes.length) return map;
  const limited = codes.slice(0, 500);
  try {
    const data = await cachedGet<{ items?: RawScoreItem[] }>(
      'analytics/advanced/scores',
      { rol: role, meses: 12, limite: limited.length, cod_sicms: limited },
      TTL,
    );
    for (const item of data?.items ?? []) map.set(String(item.cod_sicm), item);
  } catch (error) {
    console.warn(`[alerts] no se pudieron obtener scores ${role}:`, (error as Error).message);
  }
  return map;
}

interface RawTrendRow {
  month: string;
  rol: 'ORIGEN' | 'DESTINO';
  guias: number;
  unidades: number;
  contrapartes?: number;
}

function buildTrend(rows: RawTrendRow[], role: 'ORIGEN' | 'DESTINO'): TrendBrief | null {
  const filtered = rows.filter((r) => r.rol === role && r.month).sort((a, b) => a.month.localeCompare(b.month));
  if (!filtered.length) return null;
  const latest = filtered[filtered.length - 1];
  const prev = filtered.length > 1 ? filtered[filtered.length - 2] : null;
  const change = (curr: number | null, before: number | null) =>
    curr !== null && before !== null && before > 0 ? ((curr - before) / before) * 100 : null;
  return {
    latest_month: latest.month ? latest.month.slice(0, 7) : null,
    latest_guias: latest.guias ?? null,
    prev_guias: prev ? prev.guias ?? null : null,
    latest_unidades: latest.unidades ?? null,
    prev_unidades: prev ? prev.unidades ?? null : null,
    units_change_pct: change(latest.unidades ?? null, prev ? prev.unidades ?? null : null),
    guias_change_pct: change(latest.guias ?? null, prev ? prev.guias ?? null : null),
  };
}

interface RawEntityAnalytics {
  entity?: { razon_social?: string; estado?: string };
  trend?: RawTrendRow[];
  signals?: { meses_con_actividad?: number; senal_volumen?: string } & Record<string, unknown>;
}

async function fetchEntityAnalytics(cod: string): Promise<RawEntityAnalytics | null> {
  try {
    return await cachedGet<RawEntityAnalytics>(
      `analytics/entities/${encodeURIComponent(cod)}`,
      { meses: 12 },
      TTL,
    );
  } catch (error) {
    console.warn(`[alerts] sin analítica para ${cod}:`, (error as Error).message);
    return null;
  }
}

async function buildMetrics(codes: string[]): Promise<EntityMetrics[]> {
  const uniqueCodes = [...new Set(codes)];
  if (!uniqueCodes.length) return [];

  const [scoresOrigen, scoresDestino, analyticsList, catalog] = await Promise.all([
    fetchScores('ORIGEN', uniqueCodes),
    fetchScores('DESTINO', uniqueCodes),
    Promise.all(uniqueCodes.map((code) => fetchEntityAnalytics(code))),
    lookupCodes(uniqueCodes).catch(() => []),
  ]);
  const catalogMap = new Map(catalog.map((e) => [e.cod_sicm, e]));

  return uniqueCodes.map((code, index) => {
    const entity = catalogMap.get(code);
    const analytics = analyticsList[index];
    const o = scoresOrigen.get(code);
    const d = scoresDestino.get(code);
    const brief = (item: RawScoreItem | undefined): ScoreBrief | null =>
      item
        ? {
            score: Number(item.score) || 0,
            tier: item.tier || 'D',
            percentil: Number(item.percentil) || 0,
            total_guias: item.total_guias,
            total_unidades: item.total_unidades,
            contrapartes: item.contrapartes,
            meses: item.meses,
          }
        : null;
    const trendRows = (analytics?.trend as RawTrendRow[] | undefined) ?? [];
    const latestName =
      entity?.razon_social ||
      analytics?.entity?.razon_social ||
      o?.razon_social ||
      d?.razon_social ||
      code;
    return {
      cod_sicm: code,
      razon_social: latestName,
      tipo: entity?.tipo ?? null,
      estado: entity?.estado ?? analytics?.entity?.estado ?? null,
      scores: { ORIGEN: brief(o), DESTINO: brief(d) },
      activityMonths:
        typeof analytics?.signals?.meses_con_actividad === 'number'
          ? (analytics.signals.meses_con_actividad as number)
          : null,
      signal:
        typeof analytics?.signals?.senal_volumen === 'string'
          ? (analytics.signals.senal_volumen as string)
          : null,
      trend: { ORIGEN: buildTrend(trendRows, 'ORIGEN'), DESTINO: buildTrend(trendRows, 'DESTINO') },
    };
  });
}

function fmt(value: number, digits = 0): string {
  return value.toLocaleString('es-VE', { maximumFractionDigits: digits, minimumFractionDigits: digits });
}

function evaluateRule(rule: AlertRule, entity: EntityMetrics): Omit<TriggeredAlert, 'id' | 'ruleId' | 'ruleName' | 'type' | 'severity' | 'triggeredAt'> | null {
  const score = entity.scores[rule.role];
  const trend = entity.trend[rule.role];
  const threshold = rule.threshold ?? 0;

  switch (rule.type) {
    case 'score_below': {
      if (!score) return null;
      if (score.score < threshold) {
        return {
          cod_sicm: entity.cod_sicm,
          razon_social: entity.razon_social,
          role: rule.role,
          message: `Score ${rule.role} ${score.score} (tier ${score.tier}) por debajo del umbral ${threshold}.`,
          value: score.score,
          threshold,
        };
      }
      return null;
    }
    case 'score_above': {
      if (!score) return null;
      if (score.score >= threshold) {
        return {
          cod_sicm: entity.cod_sicm,
          razon_social: entity.razon_social,
          role: rule.role,
          message: `Score ${rule.role} ${score.score} (tier ${score.tier}) alcanzó el umbral ${threshold}.`,
          value: score.score,
          threshold,
        };
      }
      return null;
    }
    case 'units_drop_pct': {
      if (!trend || trend.units_change_pct === null) return null;
      if (trend.units_change_pct <= -threshold) {
        return {
          cod_sicm: entity.cod_sicm,
          razon_social: entity.razon_social,
          role: rule.role,
          message: `Unidades ${rule.role} cayeron ${fmt(Math.abs(trend.units_change_pct), 1)}% en ${trend.latest_month ?? 'el último mes'} (umbral −${threshold}%).`,
          value: Number(trend.units_change_pct.toFixed(2)),
          threshold,
        };
      }
      return null;
    }
    case 'no_activity': {
      if (entity.activityMonths === null) return null;
      if (entity.activityMonths < threshold) {
        return {
          cod_sicm: entity.cod_sicm,
          razon_social: entity.razon_social,
          role: rule.role,
          message: `Solo ${entity.activityMonths} mes(es) con actividad en los últimos 12 (umbral: menos de ${threshold}).`,
          value: entity.activityMonths,
          threshold,
        };
      }
      return null;
    }
    case 'tier_in': {
      if (!score) return null;
      if (rule.tiers.includes(score.tier)) {
        return {
          cod_sicm: entity.cod_sicm,
          razon_social: entity.razon_social,
          role: rule.role,
          message: `Tier ${rule.role} ${score.tier} (score ${score.score}) dentro de ${rule.tiers.join(', ')}.`,
          value: score.tier,
          threshold: rule.tiers.join(', '),
        };
      }
      return null;
    }
    default:
      return null;
  }
}

export async function evaluateAlerts() {
  const workspace = getWorkspace();
  const codes = workspace.watchlist.map((w) => w.cod_sicm);
  const metrics = await buildMetrics(codes);
  const now = new Date().toISOString();
  const alerts: TriggeredAlert[] = [];
  const severityRank = { alta: 0, media: 1, baja: 2 };

  for (const entity of metrics) {
    for (const rule of workspace.rules) {
      if (!rule.enabled) continue;
      if (rule.cod_sicm && rule.cod_sicm !== entity.cod_sicm) continue;
      const hit = evaluateRule(rule, entity);
      if (!hit) continue;
      alerts.push({
        id: `${rule.id}:${entity.cod_sicm}`,
        ruleId: rule.id,
        ruleName: rule.name,
        type: rule.type,
        severity: rule.severity,
        triggeredAt: now,
        ...hit,
      });
    }
  }

  alerts.sort((a, b) => severityRank[a.severity] - severityRank[b.severity] || a.razon_social.localeCompare(b.razon_social, 'es'));

  return {
    evaluatedAt: now,
    watchlist: metrics,
    alerts,
    rulesActive: workspace.rules.filter((r) => r.enabled).length,
    rulesTotal: workspace.rules.length,
  };
}
