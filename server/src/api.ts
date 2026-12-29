import './env.js';
import fs from 'node:fs';
import path from 'node:path';
import { Router, type NextFunction, type Request, type Response } from 'express';
import {
  ApiError,
  cacheStatsSnapshot,
  cached,
  cachedGet,
  isKeyConfigured,
  upstreamStats,
  type Query,
} from './source.js';
import {
  catalogInfo,
  ensureCatalog,
  getCatalogFacets,
  getCatalogMasterFilterStats,
  isCatalogCodeExcluded,
  lookupCodes,
  lookupCodesSync,
  lookupName,
  searchCatalog,
  isExplorerEntityType,
  detectCatalogLocations,
  listCatalogAtLocation,
  getCatalogMarketSummary,
  listCatalogPharmacies,
  detectCatalogTypeRequest,
  getCatalogTypeSummary,
  normalizeText as normalizeCatalogText,
  type CatalogEntity,
} from './catalog.js';
import * as workspace from './workspace.js';
import { evaluateAlerts } from './alerts.js';
import { localizePayload } from './localize.js';
import * as auth from './auth.js';
import * as commerce from './commerce.js';
import * as crm from './crm.js';
import * as field from './field.js';
import * as erp from './erp.js';
import * as visitadores from './visitadores.js';
import * as rates from './rates.js';
import * as tenants from './tenants.js';
import * as apiKeys from './apiKeys.js';
import { runWithTenant } from './tenantContext.js';
import * as notifications from './notifications.js';
import * as webhooks from './webhooks.js';
import * as mailer from './mailer.js';
import * as push from './push.js';
import { persistenceStatus } from './persistence.js';
import { redisStatus } from './redisCache.js';
import { buildOpenApiSpec } from './openapi.js';
import * as ai from './ai.js';
import * as aiHistory from './aiHistory.js';
import * as sales from './sales.js';
import * as masterFilter from './masterFilter.js';
import { getBusinessIntelligence } from './bi.js';
import * as productMonitor from './productMonitor.js';
import { attachEntityActivity } from './activity.js';
import { getConnector, listConnectorDefs } from './connectors/index.js';

// Multiplicador configurable de TTLs de caché (L1 en memoria + L2 Redis).
// Por defecto duplica los tiempos base para reducir consultas repetidas a la fuente.
const TTL_MULTIPLIER = (() => {
  const raw = Number(process.env.CACHE_TTL_MULTIPLIER ?? '2');
  return Number.isFinite(raw) && raw > 0 ? Math.min(60, Math.max(0.1, raw)) : 2;
})();

const TTL = {
  status: Math.round(60_000 * TTL_MULTIPLIER),
  resumen: Math.round(120_000 * TTL_MULTIPLIER),
  overview: Math.round(300_000 * TTL_MULTIPLIER),
  details: Math.round(300_000 * TTL_MULTIPLIER),
  analytics: Math.round(600_000 * TTL_MULTIPLIER),
  guides: Math.round(120_000 * TTL_MULTIPLIER),
};

type Handler = (req: Request, res: Response, next: NextFunction) => Promise<unknown>;
const ah = (fn: Handler) => (req: Request, res: Response, next: NextFunction) => {
  Promise.resolve(fn(req, res, next)).catch(next);
};

function settleValue<T>(result: PromiseSettledResult<T>): T | null {
  return result.status === 'fulfilled' ? result.value : null;
}

function firstString(value: unknown): string | undefined {
  if (typeof value === 'string') return value;
  if (Array.isArray(value) && typeof value[0] === 'string') return value[0];
  return undefined;
}

function intParam(value: unknown, fallback: number, min: number, max: number): number {
  const raw = Number(firstString(value));
  if (!Number.isFinite(raw)) return fallback;
  return Math.min(Math.max(Math.trunc(raw), min), max);
}

function codesFromQuery(value: unknown): string[] {
  if (value === undefined) return [];
  const list = Array.isArray(value) ? value : [value];
  return list
    .flatMap((item) => String(item).split(','))
    .map((item) => item.trim())
    .filter(Boolean);
}

const LOCATION_ACTIVITY_MONTHS = 12;
let locationActivityLastFailureAt = 0;

async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error('timeout')), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function isPharmacyCatalogType(tipo: string | null | undefined): boolean {
  return /farmacia|droguer|botica/.test(normalizeCatalogText(tipo ?? ''));
}

/** Ranking de actividad de farmacias de una ubicación usando la analítica de scores (si está disponible). */
async function fetchLocationPharmacyActivity(items: CatalogEntity[], includeOrigin = false): Promise<{
  items: ai.AiMarketPharmacy[];
  byUnits: ai.AiMarketPharmacy[];
  byType: Array<{ tipo: string; items: ai.AiMarketPharmacy[] }>;
  originItems: ai.AiMarketPharmacy[];
  originByUnits: ai.AiMarketPharmacy[];
  originByType: Array<{ tipo: string; items: ai.AiMarketPharmacy[] }>;
  unavailable: boolean;
  originUnavailable: boolean;
}> {
  const empty = {
    items: [] as ai.AiMarketPharmacy[],
    byUnits: [] as ai.AiMarketPharmacy[],
    byType: [] as Array<{ tipo: string; items: ai.AiMarketPharmacy[] }>,
    originItems: [] as ai.AiMarketPharmacy[],
    originByUnits: [] as ai.AiMarketPharmacy[],
    originByType: [] as Array<{ tipo: string; items: ai.AiMarketPharmacy[] }>,
    unavailable: false,
    originUnavailable: false,
  };
  if (!items.length) return empty;
  const byCode = new Map(items.map((item) => [item.cod_sicm, item] as const).filter(([code]) => Boolean(code)));
  if (!byCode.size || !isKeyConfigured()) return { ...empty, unavailable: true, originUnavailable: true };
  if (Date.now() - locationActivityLastFailureAt < 60_000) return { ...empty, unavailable: true, originUnavailable: true };
  const num = (value: unknown): number => {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
  };
  const buildRole = (rawRows: Array<Record<string, unknown>>) => {
    const matches = rawRows
      .map((row): ai.AiMarketPharmacy | null => {
        const codigo = String(row.cod_entidad ?? row.cod_sicm ?? '');
        const entity = byCode.get(codigo);
        if (!entity) return null;
        return {
          codigo,
          nombre: String(row.razon_social ?? entity.razon_social ?? ''),
          tipo: entity.tipo ?? String(row.tipo ?? ''),
          score: Math.round(num(row.score) * 100) / 100,
          tier: String(row.tier ?? ''),
          envios: num(row.total_envios ?? row.envios ?? row.total_guias ?? row.guias),
          unidades: num(row.total_unidades ?? row.unidades),
          contrapartes: num(row.contrapartes),
          meses: num(row.meses),
          ultima: typeof row.ultima === 'string' ? row.ultima.slice(0, 10) : null,
        };
      })
      .filter((item): item is ai.AiMarketPharmacy => item !== null)
      .sort((a, b) => b.envios - a.envios || b.score - a.score || a.nombre.localeCompare(b.nombre, 'es'));
    const byTypeMap = new Map<string, ai.AiMarketPharmacy[]>();
    for (const item of matches) {
      const list = byTypeMap.get(item.tipo || 'Sin tipo') ?? [];
      if (list.length < 3) list.push(item);
      byTypeMap.set(item.tipo || 'Sin tipo', list);
    }
    const byUnits = [...matches]
      .sort((a, b) => b.unidades - a.unidades || b.envios - a.envios || a.nombre.localeCompare(b.nombre, 'es'))
      .slice(0, 5);
    return {
      items: matches.slice(0, 5),
      byUnits,
      byType: [...byTypeMap.entries()].map(([tipo, list]) => ({ tipo, items: list })),
    };
  };
  const fetchRole = async (rol: 'DESTINO' | 'ORIGEN') => {
    const raw = await withTimeout(
      cachedGet<{ items?: Array<Record<string, unknown>> }>(
        'analytics/advanced/scores',
        { rol, meses: LOCATION_ACTIVITY_MONTHS, limite: 500 },
        TTL.analytics,
      ),
      4_000,
    );
    const localized = localizePayload(raw);
    return Array.isArray((localized as { items?: unknown })?.items)
      ? ((localized as { items: unknown[] }).items as Array<Record<string, unknown>>)
      : [];
  };
  try {
    const [destRows, originRows] = await Promise.all([
      fetchRole('DESTINO'),
      includeOrigin ? fetchRole('ORIGEN').catch(() => [] as Array<Record<string, unknown>>) : Promise.resolve([]),
    ]);
    const destino = buildRole(destRows);
    const origen = includeOrigin ? buildRole(originRows) : { items: [], byUnits: [], byType: [] };
    locationActivityLastFailureAt = 0;
    return {
      ...destino,
      originItems: origen.items,
      originByUnits: origen.byUnits,
      originByType: origen.byType,
      unavailable: destino.items.length === 0,
      originUnavailable: includeOrigin ? origen.items.length === 0 : false,
    };
  } catch {
    locationActivityLastFailureAt = Date.now();
    return { ...empty, unavailable: true, originUnavailable: true };
  }
}

async function fetchMarketEntityActivity(codes: string[]): Promise<{
  destino: Map<string, ai.AiMarketPharmacy>;
  origen: Map<string, ai.AiMarketPharmacy>;
}> {
  const destino = new Map<string, ai.AiMarketPharmacy>();
  const origen = new Map<string, ai.AiMarketPharmacy>();
  if (!codes.length || !isKeyConfigured()) return { destino, origen };
  if (Date.now() - locationActivityLastFailureAt < 60_000) return { destino, origen };
  try {
    const fetchRole = async (rol: 'DESTINO' | 'ORIGEN') => {
      const raw = await withTimeout(
        cachedGet<{ items?: Array<Record<string, unknown>> }>(
          'analytics/advanced/scores',
          { rol, meses: LOCATION_ACTIVITY_MONTHS, limite: Math.max(1, codes.length), cod_sicms: codes },
          TTL.analytics,
        ),
        3_500,
      );
      const localized = localizePayload(raw);
      return Array.isArray((localized as { items?: unknown })?.items)
        ? ((localized as { items: unknown[] }).items as Array<Record<string, unknown>>)
        : [];
    };
    const [destRows, origRows] = await Promise.all([fetchRole('DESTINO'), fetchRole('ORIGEN')]);
    const num = (value: unknown): number => {
      const parsed = Number(value);
      return Number.isFinite(parsed) ? parsed : 0;
    };
    const toRecord = (row: Record<string, unknown>): ai.AiMarketPharmacy | null => {
      const codigo = String(row.cod_entidad ?? row.cod_sicm ?? '');
      if (!codigo) return null;
      return {
        codigo,
        nombre: String(row.razon_social ?? ''),
        tipo: String(row.tipo ?? ''),
        score: Math.round(num(row.score) * 100) / 100,
        tier: String(row.tier ?? ''),
        envios: num(row.total_envios ?? row.envios ?? row.total_guias ?? row.guias),
        unidades: num(row.total_unidades ?? row.unidades),
        contrapartes: num(row.contrapartes),
        meses: num(row.meses),
        ultima: typeof row.ultima === 'string' ? row.ultima.slice(0, 10) : null,
      };
    };
    for (const row of destRows) {
      const record = toRecord(row);
      if (record) destino.set(record.codigo, record);
    }
    for (const row of origRows) {
      const record = toRecord(row);
      if (record) origen.set(record.codigo, record);
    }
    locationActivityLastFailureAt = 0;
  } catch {
    locationActivityLastFailureAt = Date.now();
  }
  return { destino, origen };
}

/**
 * Resuelve el tenant activo para una petición administrativa.
 * - Un usuario normal solo puede operar sobre su propia organización.
 * - Un superadmin puede indicar `tenantId` por query o body (si no, su propia organización).
 */
function selectedTenantId(req: Request, opts: { allowBody?: boolean } = {}): string {
  const user = req.user;
  if (!user) throw new workspace.HttpError(401, 'Sesión requerida.');
  const fromQuery = firstString(req.query.tenantId)?.trim();
  const fromBody =
    opts.allowBody && typeof req.body?.tenantId === 'string' ? (req.body.tenantId as string).trim() : undefined;
  const requested = fromQuery || fromBody;
  if (user.roleId !== 'superadmin') {
    if (requested && requested !== user.tenantId) {
      throw new workspace.HttpError(403, 'No puedes administrar otra organización.');
    }
    return user.tenantId;
  }
  if (!requested) return user.tenantId;
  const tenant = tenants.getTenant(requested);
  if (!tenant) throw new workspace.HttpError(404, 'Organización no encontrada.');
  if (!tenant.active) throw new workspace.HttpError(403, 'La organización está inactiva.');
  return tenant.id;
}

function visibleTenants(req: Request) {
  const all = tenants.listTenants();
  return req.user?.roleId === 'superadmin' ? all : all.filter((tenant) => tenant.id === req.user?.tenantId);
}

/* ------------------------------------------------------------------ */
/* Construcción de inteligencia por entidad                            */
/* ------------------------------------------------------------------ */

async function buildIntel(cod: string, meses: number) {
  const encoded = encodeURIComponent(cod);
  const common = { meses };
  const [analyticsR, scoreOR, scoreDR, benchOR, benchDR, catalogR] = await Promise.allSettled([
    cachedGet('analytics/entities/' + encoded, common, TTL.overview),
    cachedGet<{ items?: unknown[] }>(
      'analytics/advanced/scores',
      { rol: 'ORIGEN', meses, limite: 1, cod_sicms: [cod] },
      TTL.analytics,
    ),
    cachedGet<{ items?: unknown[] }>(
      'analytics/advanced/scores',
      { rol: 'DESTINO', meses, limite: 1, cod_sicms: [cod] },
      TTL.analytics,
    ),
    cachedGet('analytics/advanced/benchmark', { cod_sicm: cod, rol: 'ORIGEN', meses }, TTL.analytics),
    cachedGet('analytics/advanced/benchmark', { cod_sicm: cod, rol: 'DESTINO', meses }, TTL.analytics),
    lookupCodes([cod]).catch(() => [] as CatalogEntity[]),
  ]);

  const scoreO = settleValue(scoreOR) as { items?: unknown[] } | null;
  const scoreD = settleValue(scoreDR) as { items?: unknown[] } | null;
  const catalog = settleValue(catalogR) as CatalogEntity[] | null;

  return {
    cod_sicm: cod,
    meses,
    entity: catalog?.[0] ?? null,
    analytics: settleValue(analyticsR),
    scores: {
      ORIGEN: scoreO?.items?.[0] ?? null,
      DESTINO: scoreD?.items?.[0] ?? null,
    },
    benchmarks: {
      ORIGEN: settleValue(benchOR),
      DESTINO: settleValue(benchDR),
    },
    generatedAt: new Date().toISOString(),
  };
}

/* ------------------------------------------------------------------ */
/* Utilidades de dominio                                               */
/* ------------------------------------------------------------------ */

interface OverviewSeriesRow {
  month: string;
  rol: 'ORIGEN' | 'DESTINO';
  guias: number;
  unidades: number;
  entidades_activas: number;
}

function summarizeOverview(series: OverviewSeriesRow[]) {
  const byMonth = new Map<
    string,
    { month: string; guias: number; unidades: number; entidades_origen: number; entidades_destino: number }
  >();
  for (const row of series ?? []) {
    const month = String(row.month ?? '').slice(0, 10);
    if (!month) continue;
    const entry =
      byMonth.get(month) ?? { month, guias: 0, unidades: 0, entidades_origen: 0, entidades_destino: 0 };
    entry.guias = row.guias ?? entry.guias;
    entry.unidades = row.unidades ?? entry.unidades;
    if (row.rol === 'ORIGEN') entry.entidades_origen = row.entidades_activas ?? 0;
    if (row.rol === 'DESTINO') entry.entidades_destino = row.entidades_activas ?? 0;
    byMonth.set(month, entry);
  }
  const months = [...byMonth.values()].sort((a, b) => a.month.localeCompare(b.month));
  return { months, latest: months[months.length - 1] ?? null, prev: months[months.length - 2] ?? null };
}

function parseIsoDay(value: string, label: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(Date.parse(`${value}T00:00:00Z`))) {
    throw new workspace.HttpError(422, `${label}: fecha inválida (AAAA-MM-DD).`);
  }
  return value;
}

function countCalendarMonths(desde: string, hasta: string): number {
  const [y1, m1] = desde.split('-').map(Number);
  const [y2, m2] = hasta.split('-').map(Number);
  if (![y1, m1, y2, m2].every(Number.isFinite)) return 0;
  return Math.max(0, (y2 - y1) * 12 + (m2 - m1) + 1);
}

const PROXY_WHITELIST: RegExp[] = [
  /^analytics\/status$/,
  /^analytics\/overview$/,
  /^analytics\/overview-details$/,
  /^analytics\/entities\/[A-Za-z0-9_-]+$/,
  /^analytics\/opportunities\/[A-Za-z0-9_-]+$/,
  /^analytics\/relationships\/(sow|churn|cross-sell)$/,
  /^analytics\/pharmacy\/supply$/,
  /^analytics\/pharmacy\/[A-Za-z0-9_-]+\/products$/,
  /^analytics\/supplier\/[A-Za-z0-9_-]+\/(products|pharmacies|guides)$/,
  /^analytics\/advanced\/(scores|benchmark|grafo|resiliencia|nodos-criticos|monopolio)$/,
  /^analytics\/product-declines$/,
];

/** Traduce los parámetros neutros del frontend a los nombres que espera la fuente. */
const QUERY_PARAM_MAP: Record<string, string> = {
  cod_origen: 'cod_sicm_origen',
  cod_destino: 'cod_sicm_destino',
  cod_entidad: 'cod_sicm',
  cod_entidades: 'cod_sicms',
};

function proxyTtl(path: string): number {
  if (path === 'analytics/status') return TTL.status;
  if (path === 'export/resumen') return TTL.resumen;
  if (path === 'scraper/status') return 30_000;
  if (path.startsWith('analytics/overview')) return TTL.overview;
  if (path.startsWith('analytics/entities/')) return TTL.overview;
  if (path.startsWith('analytics/advanced/')) return TTL.analytics;
  if (path.startsWith('analytics/relationships/')) return TTL.analytics;
  if (path.startsWith('analytics/')) return TTL.analytics;
  return TTL.overview;
}

function toUpstreamQuery(raw: Request['query']): Query {
  const out: Query = {};
  for (const [key, value] of Object.entries(raw)) {
    const targetKey = QUERY_PARAM_MAP[key] ?? key;
    if (typeof value === 'string') {
      out[targetKey] = value;
    } else if (Array.isArray(value)) {
      const list = value.filter((v): v is string => typeof v === 'string');
      if (list.length) out[targetKey] = list;
    }
  }
  return out;
}


const ENTITY_PICKER_PERMISSIONS = [
  'directory.view',
  'network.view',
  'opportunities.view',
  'risk.view',
  'compare.view',
  'crm.view',
  'crm.manage',
  'alerts.view',
  'alerts.manage',
  'companies.view',
];

const PREMIUM_FIELDS = commerce.PREMIUM_FIELDS;

/** Enmascara los campos premium: sin permiso se ocultan; con permiso solo se muestran si están desbloqueados con créditos. */
function protectContacts<T>(value: T, user?: auth.PublicUser): T {
  if (!user) return value;
  if (Array.isArray(value)) {
    return value.map((item) => protectContacts(item, user)) as unknown as T;
  }
  if (value !== null && typeof value === 'object') {
    const source = value as Record<string, unknown>;
    const output: Record<string, unknown> = {};
    for (const [key, raw] of Object.entries(source)) output[key] = protectContacts(raw, user);
    if (('cod_entidad' in output || 'cod_sicm' in output) && PREMIUM_FIELDS.some((field) => field in output)) {
      const cod = String(output.cod_entidad ?? output.cod_sicm ?? '');
      const canContacts = user.permissions.includes('contacts.view');
      const locked: string[] = [];
      if (!canContacts) {
        for (const field of PREMIUM_FIELDS) if (field in output) output[field] = null;
      } else {
        const unlocked = new Set(commerce.getUnlockedFields(user.id, cod, user.tenantId));
        for (const field of PREMIUM_FIELDS) {
          if (!(field in output)) continue;
          const raw = output[field];
          if (typeof raw === 'string' && raw.trim() !== '') {
            if (!unlocked.has(field)) {
              locked.push(field);
              output[field] = null;
            }
          } else if (raw === undefined) {
            output[field] = null;
          }
        }
      }
      output.locked_fields = locked;
    }
    return output as T;
  }
  return value;
}

/* ---------------------- Límites de peticiones -------------------- */

interface RateBucket {
  hits: number[];
  warnedAt: number;
}

const rateBuckets = new Map<string, RateBucket>();
let lastRateCleanup = Date.now();

function consumeRate(key: string, limit: number, windowMs: number): { allowed: boolean; retryAfter: number } {
  const now = Date.now();
  if (now - lastRateCleanup > 300_000) {
    lastRateCleanup = now;
    for (const [bucketKey, entry] of rateBuckets) {
      if (!entry.hits.some((t) => now - t < 3_600_000)) rateBuckets.delete(bucketKey);
    }
  }
  let entry = rateBuckets.get(key);
  if (!entry) {
    entry = { hits: [], warnedAt: 0 };
    rateBuckets.set(key, entry);
  }
  entry.hits = entry.hits.filter((t) => now - t < windowMs);
  if (entry.hits.length >= limit) {
    const oldest = entry.hits[0] ?? now;
    return { allowed: false, retryAfter: Math.max(1, Math.ceil((windowMs - (now - oldest)) / 1000)) };
  }
  entry.hits.push(now);
  return { allowed: true, retryAfter: 0 };
}

function rateLimit(bucket: string, limit: number, windowSec: number, label: string) {
  const windowMs = windowSec * 1000;
  return (req: Request, res: Response, next: NextFunction): void => {
    const identity = req.apiKey
      ? `apikey:${req.apiKey.id}`
      : req.user
        ? `user:${req.user.id}`
        : `ip:${req.ip ?? 'unknown'}`;
    const key = `${identity}:${bucket}`;
    const result = consumeRate(key, limit, windowMs);
    if (!result.allowed) {
      if (req.user) {
        const entry = rateBuckets.get(key);
        const now = Date.now();
        if (entry && now - entry.warnedAt > 60_000) {
          entry.warnedAt = now;
          auth.recordAudit(req.user, 'security.rate_limit', `Límite excedido: ${label} (${limit} por ${windowSec}s)`);
        }
      }
      res.setHeader('Retry-After', String(result.retryAfter));
      res.status(429).json({
        error: `Demasiadas solicitudes (${label}). Espera ${result.retryAfter}s antes de reintentar.`,
        code: 'RATE_LIMITED',
      });
      return;
    }
    next();
  };
}

function filteredWorkspace(req: Request) {
  const ws = workspace.getWorkspace();
  const canCrm = auth.hasAnyPermission(req.user, ['crm.view', 'crm.manage']);
  const canAlerts = auth.hasAnyPermission(req.user, ['alerts.view', 'alerts.manage']);
  return {
    lists: canCrm ? ws.lists : [],
    watchlist: canAlerts ? ws.watchlist : [],
    rules: canAlerts ? ws.rules : [],
  };
}

function marketPermissionsForPath(path: string): string[] {
  if (path === 'analytics/status') return ['dashboard.view', 'data.view'];
  if (path === 'analytics/overview' || path === 'analytics/overview-details') return ['dashboard.view'];
  if (path.startsWith('analytics/entities/')) return ['companies.view'];
  if (path.startsWith('analytics/opportunities/')) return ['opportunities.view'];
  if (path === 'analytics/relationships/churn') return ['opportunities.view', 'risk.view'];
  if (path.startsWith('analytics/relationships/')) return ['opportunities.view'];
  if (path === 'analytics/pharmacy/supply' || path.startsWith('analytics/pharmacy/') || path.startsWith('analytics/supplier/')) {
    return ['companies.view'];
  }
  if (path === 'analytics/advanced/scores') return ['screener.view'];
  if (path === 'analytics/advanced/benchmark' || path === 'analytics/advanced/grafo') {
    return ['companies.view', 'network.view', 'compare.view'];
  }
  if (
    path.startsWith('analytics/advanced/') ||
    path === 'analytics/product-declines'
  ) {
    return ['risk.view'];
  }
  return ['dashboard.view'];
}

/* ------------------------------------------------------------------ */
/* Router                                                              */
/* ------------------------------------------------------------------ */


export function createApiRouter(): Router {
  const router = Router();

  // Todas las respuestas del BFF pasan por la capa de vocabulario neutro y
  // se redactan los datos de contacto si el usuario no tiene el permiso.
  router.use((req, res, next) => {
    const originalJson = res.json.bind(res);
    res.json = ((body: unknown) => {
      let payload = localizePayload(body);
      const url = req.originalUrl || req.url || '';
      const protect =
        Boolean(req.user) &&
        !url.startsWith('/api/admin') &&
        !url.startsWith('/api/auth') &&
        !url.startsWith('/api/v1');
      if (protect) payload = protectContacts(payload, req.user);
      return originalJson(payload);
    }) as typeof res.json;
    next();
  });

  // Protección CSRF por origen para mutaciones con sesión web (no aplica a API v1 ni push ERP).
  router.use((req, res, next) => {
    if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) return next();
    if (req.path.startsWith('/v1') || req.path.startsWith('/integrations/') || req.path.startsWith('/auth/')) {
      return next();
    }
    const origin = typeof req.headers.origin === 'string' ? req.headers.origin : '';
    const referer = typeof req.headers.referer === 'string' ? req.headers.referer : '';
    if (!origin && !referer) return next();
    const host = req.get('host') ?? '';
    const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'http').split(',')[0]?.trim() || 'http';
    const allowed = new Set<string>([`${proto}://${host}`, `http://localhost:5173`, `http://127.0.0.1:5173`]);
    const appUrl = (process.env.APP_PUBLIC_URL || process.env.APP_URL || '').trim().replace(/\/+$/, '');
    if (appUrl) allowed.add(appUrl);
    for (const item of (process.env.ALLOWED_ORIGINS || '').split(',').map((value) => value.trim()).filter(Boolean)) {
      allowed.add(item.replace(/\/+$/, ''));
    }
    let source = origin;
    if (!source && referer) {
      try {
        source = new URL(referer).origin;
      } catch {
        source = '';
      }
    }
    if (source && !allowed.has(source)) {
      res.status(403).json({ error: 'Origen no permitido para esta operación (protección CSRF).', code: 'CSRF_BLOCKED' });
      return;
    }
    next();
  });

  router.use(auth.attachUser);

  /* ------------------------ Autenticación pública ----------------- */

  router.get('/health', (_req, res) => {
    res.json({ status: 'ok', time: new Date().toISOString() });
  });

  router.get('/openapi.json', rateLimit('openapi', 30, 60, 'consultas de documentación'), (_req, res) => {
    res.json(buildOpenApiSpec());
  });

  router.get('/docs', rateLimit('api-docs', 30, 60, 'consultas de documentación'), (_req, res) => {
    res.type('html').send(`<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Updata API · Documentación</title>
<style>
:root{color-scheme:light dark;--bg:#f4f4f1;--card:#fff;--text:#242322;--muted:#5c5a57;--line:#e2e0dd;--green:#158007;--chip:#eef8eb}
@media(prefers-color-scheme:dark){:root{--bg:#151617;--card:#202225;--text:#f0f0f0;--muted:#a6a6a6;--line:#30343a;--green:#7dff62;--chip:#20321c}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font:14px/1.55 'Segoe UI',system-ui,sans-serif}
main{max-width:1080px;margin:0 auto;padding:28px 16px 60px}h1{margin:0 0 4px;font-size:26px}h2{margin:28px 0 10px;font-size:17px}p{color:var(--muted)}
.card{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:16px;margin-top:14px}
code{font-family:ui-monospace,Consolas,monospace;font-size:12px}.endpoint{display:grid;grid-template-columns:70px 1fr;gap:10px;padding:10px 0;border-top:1px solid var(--line)}
.endpoint:first-child{border-top:0}.method{font-family:ui-monospace,monospace;font-weight:700;font-size:11px;padding:3px 6px;border-radius:5px;background:var(--chip);color:var(--green);text-align:center;height:fit-content}
.path{font-family:ui-monospace,monospace;font-size:12.5px;color:var(--text)}.summary{color:var(--muted);font-size:12px;margin-top:2px}
.tabs{display:flex;flex-wrap:wrap;gap:6px;margin:16px 0}.tab{padding:5px 10px;border:1px solid var(--line);background:var(--card);color:var(--text);border-radius:999px;cursor:pointer;font-size:12px}.tab.active{border-color:var(--green);color:var(--green)}
input{width:100%;padding:9px 11px;border:1px solid var(--line);border-radius:6px;background:var(--card);color:var(--text);font-size:14px}
a{color:var(--green)}
</style></head><body><main>
<h1>Updata API</h1>
<p>Documentación interactiva básica. La especificación OpenAPI 3.0 está disponible en <a href="/api/openapi.json"><code>/api/openapi.json</code></a>.</p>
<p><strong>API pública v1:</strong> usa <code>Authorization: Bearer upd_live_…</code> o <code>x-api-key</code>. Las claves se crean en Administración → API para apps.</p>
<div class="tabs" id="tabs"></div>
<input id="q" placeholder="Filtrar por ruta o resumen…" aria-label="Filtrar endpoints">
<div id="app" class="card">Cargando especificación…</div>
</main><script>
(async function(){
  const app=document.getElementById('app'), tabs=document.getElementById('tabs'), q=document.getElementById('q');
  try{
    const spec=await (await fetch('/api/openapi.json')).json(); let active='Todas';
    const groups={}; for(const [path,ops] of Object.entries(spec.paths||{})){for(const [method,op] of Object.entries(ops)){const tag=(op.tags&&op.tags[0])||'General'; (groups[tag]=groups[tag]||[]).push({path,method:method.toUpperCase(),op});}}
    const tags=['Todas',...Object.keys(groups)];
    const render=()=>{const term=q.value.trim().toLowerCase(); app.innerHTML=''; tabs.innerHTML='';
      for(const tag of tags){const b=document.createElement('button'); b.className='tab'+(tag===active?' active':''); b.textContent=tag; b.onclick=()=>{active=tag;render();}; tabs.appendChild(b);}
      for(const tag of Object.keys(groups)){if(active!=='Todas'&&active!==tag)continue; const h=document.createElement('h2'); h.textContent=tag; app.appendChild(h);
        for(const e of groups[tag]){const summary=e.op.summary||''; if(term&&!(''+e.method+' '+e.path+' '+summary).toLowerCase().includes(term))continue;
          const row=document.createElement('div'); row.className='endpoint'; const m=document.createElement('span'); m.className='method'; m.textContent=e.method;
          const info=document.createElement('div'); const p=document.createElement('div'); p.className='path'; p.textContent=e.path; const s=document.createElement('div'); s.className='summary'; s.textContent=summary; info.appendChild(p); info.appendChild(s); row.appendChild(m); row.appendChild(info); app.appendChild(row);
        }
      }
    };
    q.addEventListener('input',render); render();
  }catch(e){app.textContent='No se pudo cargar la especificación OpenAPI.';}
})();
</script></body></html>`);
  });

  router.post(
    '/auth/login',
    rateLimit('login', 20, 600, 'intentos de inicio de sesión'),
    ah(async (req, res) => {
      const email = String(req.body?.email ?? '').trim();
      const password = String(req.body?.password ?? '');
      if (!email || !password) throw new workspace.HttpError(422, 'Email y contraseña son obligatorios.');
      const result = auth.beginLogin(email, password);
      if (result.requiresTwoFactor) {
        res.json({
          requiresTwoFactor: true,
          challengeToken: result.challengeToken,
          name: result.name,
          email: result.email,
        });
        return;
      }
      const { token, maxAgeSec } = auth.startSession(result.user.id);
      auth.setSessionCookie(res, token, maxAgeSec);
      res.json({ user: result.user, features: tenants.getTenantFeatures(result.user.tenantId) });
    }),
  );

  router.post(
    '/auth/2fa/verify',
    rateLimit('2fa-verify', 12, 600, 'verificaciones 2FA'),
    (req, res) => {
      const challengeToken = String(req.body?.challengeToken ?? '');
      const code = String(req.body?.code ?? '');
      const recoveryCode = req.body?.recoveryCode !== undefined ? String(req.body.recoveryCode) : undefined;
      const user = auth.verifyTwoFactorLogin(challengeToken, code, recoveryCode);
      const { token, maxAgeSec } = auth.startSession(user.id);
      auth.setSessionCookie(res, token, maxAgeSec);
      res.json({ user, features: tenants.getTenantFeatures(user.tenantId) });
    },
  );

  router.post(
    '/auth/forgot',
    rateLimit('forgot-password', 6, 600, 'solicitudes de recuperación'),
    ah(async (req, res) => {
      const email = String(req.body?.email ?? '').trim();
      if (!email) throw new workspace.HttpError(422, 'Indica tu email.');
      const result = await auth.requestPasswordReset(email);
      res.json(result);
    }),
  );

  router.post(
    '/auth/reset',
    rateLimit('reset-password', 10, 600, 'restablecimientos de contraseña'),
    (req, res) => {
      auth.resetPasswordWithToken(String(req.body?.token ?? ''), String(req.body?.newPassword ?? ''));
      res.json({ ok: true });
    },
  );

  router.post(
    '/auth/invite/accept',
    rateLimit('accept-invite', 10, 600, 'activaciones de invitación'),
    (req, res) => {
      const user = auth.acceptInvitation(String(req.body?.token ?? ''), String(req.body?.newPassword ?? ''));
      const { token, maxAgeSec } = auth.startSession(user.id);
      auth.setSessionCookie(res, token, maxAgeSec);
      res.json({ user, features: tenants.getTenantFeatures(user.tenantId) });
    },
  );

  router.get('/auth/me', (req, res) => {
    res.json({
      user: req.user ?? null,
      features: req.user ? tenants.getTenantFeatures(req.user.tenantId) : null,
    });
  });

  router.post('/auth/logout', (req, res) => {
    auth.logoutAudit(req.user);
    if (req.authTokenHash) {
      auth.endSession(req.authTokenHash);
    } else {
      const token = auth.extractRequestToken(req);
      if (token) {
        const resolved = auth.userFromToken(token);
        if (resolved) auth.endSession(resolved.tokenHash);
      }
    }
    auth.clearSessionCookie(res);
    res.json({ ok: true });
  });

  /* ------------- Integración ERP: ingesta autenticada por clave ------- */
  // Endpoint para que el ERP de la droguería (o un middleware) envíe su
  // snapshot normalizado. No usa sesión de usuario: valida la clave de
  // integración (header `x-integration-key` o Bearer) emitida por un admin.
  router.post(
    '/integrations/erp/snapshot',
    rateLimit('erp-snapshot', 30, 60, 'sincronizaciones ERP'),
    ah(async (req, res) => {
      const headerKey = req.headers['x-integration-key'];
      const authHeader = req.headers.authorization;
      const token =
        (typeof headerKey === 'string' ? headerKey : Array.isArray(headerKey) ? headerKey[0] : undefined) ??
        (typeof authHeader === 'string' && authHeader.toLowerCase().startsWith('bearer ')
          ? authHeader.slice(7)
          : undefined);
      const tenantId = erp.resolveIntegrationKey(token);
      const keyTenant = tenantId ? tenants.getTenant(tenantId) : null;
      if (!tenantId || !keyTenant || !keyTenant.active) {
        auth.recordAudit(null, 'integration.sync_denied', `Intento de sincronización ERP rechazado desde ${req.ip ?? 'IP desconocida'}`);
        throw new workspace.HttpError(
          401,
          'Clave de integración inválida o no configurada. Genera una en Administración → Integraciones ERP.',
        );
      }
      const result = erp.ingestSnapshot(req.body, 'erp-push', tenantId);
      auth.recordAudit(
        null,
        'integration.sync_ok',
        `Snapshot ERP ${result.version} (${keyTenant.name}): ${result.counts.cuentas} cuentas, ${result.counts.pedidos} pedidos, ${result.counts.cuentas_por_cobrar} CxC, ${result.counts.inventario} lotes`,
      );
      res.json({ ok: true, ...result });
    }),
  );

  /* ------------------- API pública v1 (claves API) ------------------ */
  // Autenticación independiente de la sesión web: Authorization: Bearer upd_live_… o x-api-key.
  // Cada clave pertenece a una organización y solo habilita los permisos (scopes) concedidos.

  function apiViewer(req: Request): auth.PublicUser {
    const key = req.apiKey!;
    const now = key.createdAt;
    return {
      id: `api:${key.id}`,
      name: `API · ${key.name}`,
      email: 'api@updata.local',
      tenantId: req.apiTenantId!,
      roleId: 'vendedor',
      roleName: 'API',
      permissions: ['contacts.view'],
      overrides: { allow: [], deny: [] },
      active: true,
      createdAt: now,
      updatedAt: now,
      lastLoginAt: null,
      twoFactorEnabled: false,
    };
  }

  function apiActor(req: Request) {
    const key = req.apiKey!;
    return { id: key.id, name: `API · ${key.name}`, email: 'api@updata.local' };
  }

  const v1 = Router();

  v1.get(
    '/me',
    apiKeys.requireApiKey(),
    rateLimit('v1-me', 60, 60, 'consultas de clave API'),
    (req, res) => {
      const key = req.apiKey!;
      const tenant = tenants.getTenant(req.apiTenantId!)!;
      res.json({
        key: {
          id: key.id,
          name: key.name,
          preview: key.preview,
          scopes: key.scopes,
          active: key.active,
          createdAt: key.createdAt,
          lastUsedAt: key.lastUsedAt,
          expiresAt: key.expiresAt,
        },
        tenant: { id: tenant.id, name: tenant.name, slug: tenant.slug },
        apiVersion: 'v1',
        baseUrl: '/api/v1',
      });
    },
  );

  v1.get(
    '/catalog/facets',
    apiKeys.requireApiKey(['catalog:read']),
    rateLimit('v1-catalog-facets', 60, 60, 'facetas de catálogo API'),
    ah(async (req, res) => {
      const segment = firstString(req.query.segmento);
      const facets = await getCatalogFacets(segment);
      res.json({
        ...facets,
        staleWarning: catalogInfo().staleWarning,
      });
    }),
  );

  v1.get(
    '/catalog/entities',
    apiKeys.requireApiKey(['catalog:read']),
    rateLimit('v1-catalog-search', 60, 60, 'búsquedas de catálogo API'),
    ah(async (req, res) => {
      const key = req.apiKey!;
      const tenantId = req.apiTenantId!;
      const rawSort = firstString(req.query.sort) || 'name';
      const sort = (['name', 'name_desc', 'cod', 'relevance'].includes(rawSort) ? rawSort : 'name') as
        | 'name'
        | 'name_desc'
        | 'cod'
        | 'relevance';
      const result = await searchCatalog({
        q: firstString(req.query.q),
        tipo: firstString(req.query.tipo),
        estado: firstString(req.query.estado),
        segmento: firstString(req.query.segmento) === 'comercial' ? 'comercial' : undefined,
        page: intParam(req.query.page, 1, 1, 100000),
        pageSize: intParam(req.query.pageSize, 25, 1, 100),
        sort,
        rank: firstString(req.query.rank) === 'relevance' || sort === 'relevance',
      });
      commerce.consumeCatalogRows(`api:${key.id}`, undefined, result.items.length, false, tenantId);
      const items = await attachEntityActivity(
        result.items as unknown as Array<CatalogEntity & { cod_entidad?: string }>,
      );
      const viewer = apiViewer(req);
      res.json({
        ...result,
        items: protectContacts(items, viewer),
        contactPolicy: {
          protected: true,
          note: 'Los datos de contacto se muestran solo si la organización ya los desbloqueó; usa POST /api/v1/credits/reveal para revelarlos con créditos.',
          revealEndpoint: 'POST /api/v1/credits/reveal',
        },
      });
    }),
  );

  v1.get(
    '/catalog/entities/:cod/intel',
    apiKeys.requireApiKey(['catalog:read']),
    rateLimit('v1-catalog-intel', 30, 60, 'inteligencia de entidades API'),
    ah(async (req, res) => {
      const cod = String(req.params.cod);
      const meses = intParam(req.query.meses, 12, 1, 36);
      const data = await buildIntel(cod, meses);
      if (!data.entity) throw new workspace.HttpError(404, 'Entidad no encontrada en el catálogo.');
      res.json(protectContacts(data, apiViewer(req)));
    }),
  );

  v1.get(
    '/catalog/entities/:cod',
    apiKeys.requireApiKey(['catalog:read']),
    rateLimit('v1-catalog-lookup', 120, 60, 'consultas de entidades API'),
    ah(async (req, res) => {
      const cod = String(req.params.cod);
      const [entity] = await lookupCodes([cod]);
      if (!entity) throw new workspace.HttpError(404, 'Entidad no encontrada en el catálogo.');
      const [item] = await attachEntityActivity([entity as unknown as CatalogEntity & { cod_entidad?: string }]);
      res.json({ entity: protectContacts(item, apiViewer(req)) });
    }),
  );

  v1.get(
    '/credits',
    apiKeys.requireApiKey(['credits:read']),
    rateLimit('v1-credits', 60, 60, 'consulta de créditos API'),
    (req, res) => {
      const tenant = tenants.getTenant(req.apiTenantId!)!;
      const wallet = commerce.getWalletSummary(`api:${req.apiKey!.id}`, undefined, req.apiTenantId!);
      res.json({ organization: { id: tenant.id, name: tenant.name, slug: tenant.slug }, ...wallet });
    },
  );

  v1.post(
    '/credits/reveal',
    apiKeys.requireApiKey(['contacts:reveal']),
    rateLimit('v1-reveal', 10, 60, 'revelaciones de contacto API'),
    ah(async (req, res) => {
      const key = req.apiKey!;
      const tenantId = req.apiTenantId!;
      const cod = String(req.body?.cod_entidad ?? '').trim();
      if (!cod) throw new workspace.HttpError(422, 'Indica la entidad cuyos datos quieres revelar.');
      const fieldRaw = String(req.body?.field ?? 'pack');
      if (!['pack', 'email', 'telefonos', 'direccion', 'contacto'].includes(fieldRaw)) {
        throw new workspace.HttpError(422, 'Campo de datos premium inválido.');
      }
      const [entity] = await lookupCodes([cod]);
      if (!entity) throw new workspace.HttpError(404, 'Entidad no encontrada en el catálogo.');
      const result = commerce.revealContactFields({
        userId: `api:${key.id}`,
        roleId: undefined,
        userName: `API · ${key.name}`,
        tenantId,
        codEntidad: cod,
        request: fieldRaw as commerce.RevealRequest,
        entityType: entity.tipo,
        contact: {
          email: entity.email,
          telefonos: entity.telefonos,
          direccion: entity.direccion,
          contacto: entity.contacto,
        },
      });
      if (result.charged > 0) {
        auth.recordAudit(
          apiActor(req),
          'api_key.reveal',
          `API «${key.name}» · Entidad #${cod} · ${result.newly_unlocked.length} campo(s) revelado(s) por ${result.charged} crédito(s)`,
        );
      }
      res.json(result);
    }),
  );

  v1.get(
    '/rates/bcv',
    apiKeys.requireApiKey(['rates:read']),
    rateLimit('v1-rates', 60, 60, 'tasas BCV API'),
    ah(async (_req, res) => {
      res.json(await rates.getBcvRates(false));
    }),
  );

  v1.get(
    '/erp/status',
    apiKeys.requireApiKey(['erp:read']),
    rateLimit('v1-erp-status', 60, 60, 'estado ERP API'),
    (req, res) => {
      const tenantId = req.apiTenantId!;
      res.json({ ...erp.getStatus(tenantId), connections: erp.listConnections(tenantId) });
    },
  );

  v1.get(
    '/erp/snapshot',
    apiKeys.requireApiKey(['erp:read']),
    rateLimit('v1-erp-snapshot', 30, 60, 'snapshot ERP API'),
    (req, res) => {
      const tenantId = req.apiTenantId!;
      const snapshot = erp.getSnapshot(tenantId);
      res.json({ counts: erp.snapshotCounts(snapshot, tenantId), snapshot });
    },
  );

  v1.get(
    '/erp/dashboard',
    apiKeys.requireApiKey(['erp:read']),
    rateLimit('v1-erp-dashboard', 30, 60, 'tablero ERP API'),
    (req, res) => {
      const tenantId = req.apiTenantId!;
      const today = erp.caracasToday();
      const toRaw = typeof req.query.to === 'string' && req.query.to.trim() ? req.query.to.trim() : today;
      const fromRaw =
        typeof req.query.from === 'string' && req.query.from.trim() ? req.query.from.trim() : shiftFieldDay(today, -29);
      const validDay = (value: string, label: string): string => {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(Date.parse(`${value}T00:00:00Z`))) {
          throw new workspace.HttpError(422, `${label}: fecha inválida (AAAA-MM-DD).`);
        }
        return value;
      };
      const to = validDay(toRaw, 'Hasta');
      const from = validDay(fromRaw, 'Desde');
      if (from > to) throw new workspace.HttpError(422, 'El rango de fechas es inválido.');
      const rangeDays = Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1;
      if (rangeDays > 180) throw new workspace.HttpError(422, 'El rango máximo del tablero es de 180 días.');
      const snapshot = erp.getSnapshot(tenantId);
      res.json(erp.buildErpDashboard(snapshot, from, to, tenantId));
    },
  );

  v1.post(
    '/erp/snapshot',
    apiKeys.requireApiKey(['erp:write']),
    rateLimit('v1-erp-push', 30, 60, 'sincronizaciones ERP API'),
    ah(async (req, res) => {
      const tenantId = req.apiTenantId!;
      const result = erp.ingestSnapshot(req.body, 'api-push', tenantId);
      auth.recordAudit(
        apiActor(req),
        'api_key.erp_sync',
        `Snapshot ERP ${result.version} vía API «${req.apiKey!.name}»: ${result.counts.cuentas} cuentas, ${result.counts.pedidos} pedidos, ${result.counts.inventario} lotes`,
      );
      res.json({ ok: true, ...result });
    }),
  );

  v1.use((_req, res) => {
    res.status(404).json({ error: 'Ruta de API no encontrada. Consulta GET /api/v1/me y la documentación de Updata.', code: 'NOT_FOUND' });
  });

  router.use('/v1', v1);

  // A partir de aquí todas las rutas requieren sesión activa.
  router.use(auth.requireAuth);
  // Contexto multi-tenant para todos los módulos durante la petición.
  router.use((req, _res, next) => {
    const tenantId = req.apiTenantId || req.user?.tenantId;
    if (tenantId) {
      runWithTenant(tenantId, next);
      return;
    }
    next();
  });
  // Salvaguarda general contra scraping masivo
  router.use(rateLimit('api', 300, 60, 'peticiones por minuto'));

  function notifyTenant(
    tenantId: string,
    permission: string,
    content: { title: string; message: string; kind?: notifications.NotificationKind; link?: string | null },
  ): void {
    const recipients = auth
      .listUsers(tenantId)
      .filter((user) => user.active && user.permissions.includes(permission))
      .map((user) => ({ tenantId: user.tenantId, userId: user.id }));
    notifications.createNotifications(recipients, content);
  }

  /** Aviso interno solo para superadministradores cuando la analítica reporta cobertura parcial. */
  function notifyAdminCoverage(status: unknown): void {
    if (!status || typeof status !== 'object') return;
    const info = status as {
      historical_complete?: boolean;
      coverage?: { meses?: unknown; desde?: string; hasta?: string };
    };
    if (info.historical_complete !== false) return;
    const admins = auth.listUsers().filter((user) => user.active && user.roleId === 'superadmin');
    if (!admins.length) return;
    const title = 'Cobertura analítica parcial';
    const months = Number(info.coverage?.meses) || 0;
    const range =
      typeof info.coverage?.desde === 'string' && typeof info.coverage?.hasta === 'string'
        ? ` · ${info.coverage.desde.slice(0, 7)} → ${info.coverage.hasta.slice(0, 7)}`
        : '';
    const message = `La fuente de datos reporta cobertura parcial de la analítica${months ? ` (${months} meses cargados)` : ''}${range}. Este aviso se envía solo al administrador.`;
    const dayStart = `${new Date().toISOString().slice(0, 10)}T00:00:00.000Z`;
    for (const admin of admins) {
      if (notifications.hasNotificationSince(admin.tenantId, admin.id, title, dayStart)) continue;
      notifications.createNotification({
        tenantId: admin.tenantId,
        userId: admin.id,
        title,
        message,
        kind: 'warning',
        link: '/datos',
      });
    }
  }

  router.post(
    '/auth/password',
    ah(async (req, res) => {
      const currentPassword = String(req.body?.currentPassword ?? '');
      const newPassword = String(req.body?.newPassword ?? '');
      const user = auth.changeOwnPassword(req.user!.id, currentPassword, newPassword);
      auth.endUserSessions(user.id);
      const { token, maxAgeSec } = auth.startSession(user.id);
      auth.setSessionCookie(res, token, maxAgeSec);
      res.json({ user });
    }),
  );

  router.post('/auth/2fa/setup', rateLimit('2fa-setup', 10, 600, 'configuraciones 2FA'), (req, res) => {
    res.json(auth.startTwoFactorSetup(req.user!.id));
  });

  router.post('/auth/2fa/enable', rateLimit('2fa-enable', 10, 600, 'activaciones 2FA'), (req, res) => {
    const result = auth.enableTwoFactor(req.user!.id, String(req.body?.code ?? ''));
    res.json({ user: result.user, recoveryCodes: result.recoveryCodes });
  });

  router.post('/auth/2fa/disable', rateLimit('2fa-disable', 10, 600, 'desactivaciones 2FA'), (req, res) => {
    const user = auth.disableTwoFactor(req.user!.id, String(req.body?.credential ?? ''));
    res.json({ user });
  });

  /* ---------------------------- Sistema --------------------------- */

  router.get('/meta', (_req, res) => {
    res.json({
      name: 'Updata BFF',
      version: '1.0.0',
      uptimeSec: Math.round(process.uptime()),
      now: new Date().toISOString(),
      config: {
        keyConfigured: isKeyConfigured(),
        cacheTtlMultiplier: TTL_MULTIPLIER,
        cacheTtlMinutes: {
          status: Math.round(TTL.status / 60_000),
          resumen: Math.round(TTL.resumen / 60_000),
          overview: Math.round(TTL.overview / 60_000),
          details: Math.round(TTL.details / 60_000),
          analytics: Math.round(TTL.analytics / 60_000),
          guides: Math.round(TTL.guides / 60_000),
        },
      },
      cache: cacheStatsSnapshot(),
      persistence: persistenceStatus(),
      redis: redisStatus(),
      upstream: upstreamStats(),
      catalog: catalogInfo(),
    });
  });

  /* --------------------- Centro de notificaciones ------------------ */

  router.get('/notifications', (req, res) => {
    const tenantId = req.user!.tenantId;
    const items = notifications.listNotifications(tenantId, req.user!.id, intParam(req.query.limit, 30, 1, 100));
    res.json({ items, unread: notifications.unreadNotificationCount(tenantId, req.user!.id) });
  });

  router.post('/notifications/read-all', (req, res) => {
    const changed = notifications.markAllNotificationsRead(req.user!.tenantId, req.user!.id);
    res.json({ ok: true, changed, unread: 0 });
  });

  router.post('/notifications/:id/read', (req, res) => {
    const item = notifications.markNotificationRead(req.user!.tenantId, req.user!.id, String(req.params.id));
    if (!item) throw new workspace.HttpError(404, 'Notificación no encontrada.');
    res.json({ item, unread: notifications.unreadNotificationCount(req.user!.tenantId, req.user!.id) });
  });

  router.delete('/notifications', (req, res) => {
    notifications.clearNotifications(req.user!.tenantId, req.user!.id);
    res.json({ ok: true });
  });

  router.get('/push/public-key', (req, res) => {
    const config = push.getPushPublicConfig();
    res.json({ ...config, subscriptions: push.listPushSubscriptions(req.user!.tenantId, req.user!.id).length });
  });

  router.post('/push/subscribe', (req, res) => {
    const record = push.subscribePush(
      req.user!.tenantId,
      req.user!.id,
      (req.body ?? {}) as Record<string, unknown>,
      String(req.headers['user-agent'] ?? ''),
    );
    res.status(201).json({ ok: true, id: record.id });
  });

  router.post('/push/unsubscribe', (req, res) => {
    const endpoint = String(req.body?.endpoint ?? '').trim();
    if (!endpoint) throw new workspace.HttpError(422, 'Indica el endpoint de la suscripción push.');
    const removed = push.unsubscribePush(req.user!.tenantId, req.user!.id, endpoint);
    res.json({ ok: true, removed });
  });

  /* ----------------------- Tasas oficiales BCV -------------------- */

  router.get(
    '/rates/bcv',
    rateLimit('rates-bcv', 60, 60, 'consultas de tasas BCV'),
    ah(async (req, res) => {
      const force = firstString(req.query.refresh) === '1' && req.user?.roleId === 'superadmin';
      res.json(await rates.getBcvRates(force));
    }),
  );

  /* ------------------------ Resúmenes de mercado ------------------- */

  router.get(
    '/ticker',
    ah(async (_req, res) => {
      const data = await cached('bff:ticker', Math.round(90_000 * TTL_MULTIPLIER), async () => {
        const [resumen, status, overview] = await Promise.all([
          cachedGet<Record<string, unknown>>('export/resumen', {}, TTL.resumen),
          cachedGet<Record<string, unknown>>('analytics/status', {}, TTL.status),
          cachedGet<{ series?: OverviewSeriesRow[] }>('analytics/overview', { meses: 6 }, TTL.overview),
        ]);
        const summary = summarizeOverview(overview?.series ?? []);
        return {
          resumen,
          status,
          latest: summary.latest,
          prev: summary.prev,
          generatedAt: new Date().toISOString(),
        };
      });
      notifyAdminCoverage(data.status);
      res.json(data);
    }),
  );

  router.get(
    '/terminal',
    auth.requirePermission('dashboard.view'),
    ah(async (req, res) => {
      const meses = intParam(req.query.meses, 6, 1, 24);
      const rangoRaw = typeof req.query.rango === 'string' ? req.query.rango.trim().toLowerCase() : '';
      const wantsHistorico = ['historico', 'histórico', 'all', 'todo'].includes(rangoRaw);
      const desdeRaw = typeof req.query.desde === 'string' ? req.query.desde.trim() : '';
      const hastaRaw = typeof req.query.hasta === 'string' ? req.query.hasta.trim() : '';
      const analyticsStatus = await cachedGet<{ coverage?: { desde?: string; hasta?: string } }>(
        'analytics/status',
        {},
        TTL.status,
      ).catch(() => null);

      let range: { desde: string; hasta: string } | null = null;
      let rangeMode: 'meses' | 'historico' | 'custom' = 'meses';
      if (wantsHistorico) {
        const coverageDesde = typeof analyticsStatus?.coverage?.desde === 'string' ? analyticsStatus.coverage.desde.slice(0, 10) : '';
        const coverageHasta = typeof analyticsStatus?.coverage?.hasta === 'string' ? analyticsStatus.coverage.hasta.slice(0, 10) : '';
        if (!coverageDesde || !coverageHasta) {
          throw new workspace.HttpError(
            503,
            'La fuente no reportó el rango de cobertura histórico. Intenta de nuevo o selecciona fechas manualmente.',
          );
        }
        range = { desde: coverageDesde, hasta: coverageHasta };
        rangeMode = 'historico';
      } else if (desdeRaw || hastaRaw) {
        if (!desdeRaw || !hastaRaw) {
          throw new workspace.HttpError(422, 'Indica desde y hasta con formato AAAA-MM-DD para consultar un rango histórico.');
        }
        const desde = parseIsoDay(desdeRaw, 'Desde');
        const hasta = parseIsoDay(hastaRaw, 'Hasta');
        if (desde > hasta) throw new workspace.HttpError(422, 'El rango histórico es inválido: desde no puede ser posterior a hasta.');
        range = { desde, hasta };
        rangeMode = 'custom';
      }

      const upstreamQuery: Query = range ? { desde: range.desde, hasta: range.hasta } : { meses };
      const [resumen, overviewRaw, detailsOrigen, detailsDestino] = await Promise.all([
        cachedGet('export/resumen', {}, TTL.resumen).catch(() => null),
        cachedGet<{ series?: OverviewSeriesRow[]; range?: { desde?: string; hasta?: string }; months?: number }>(
          'analytics/overview',
          upstreamQuery,
          TTL.overview,
        ).catch(() => null),
        cachedGet('analytics/overview-details', { ...upstreamQuery, rol: 'ORIGEN' }, TTL.details).catch(() => null),
        cachedGet('analytics/overview-details', { ...upstreamQuery, rol: 'DESTINO' }, TTL.details).catch(() => null),
      ]);
      const overviewRange = overviewRaw?.range;
      const responseRange = range ?? (overviewRange?.desde && overviewRange?.hasta ? { desde: overviewRange.desde.slice(0, 10), hasta: overviewRange.hasta.slice(0, 10) } : null);
      const uniqueMonths = new Set(
        (overviewRaw?.series ?? [])
          .map((row) => String(row.month ?? '').slice(0, 7))
          .filter(Boolean),
      ).size;
      const responseMeses = responseRange
        ? uniqueMonths || countCalendarMonths(responseRange.desde, responseRange.hasta)
        : meses;
      notifyAdminCoverage(analyticsStatus);
      res.json({
        meses: responseMeses,
        range: responseRange,
        rango: responseRange ? rangeMode : 'meses',
        resumen,
        analyticsStatus,
        overview: overviewRaw,
        details: { ORIGEN: detailsOrigen, DESTINO: detailsDestino },
        generatedAt: new Date().toISOString(),
      });
    }),
  );

  router.get(
    '/bi/overview',
    auth.requirePermission('admin.bi.view'),
    ah(async (req, res) => {
      const meses = intParam(req.query.meses, 24, 1, 60);
      const rangoRaw = typeof req.query.rango === 'string' ? req.query.rango.trim().toLowerCase() : '';
      const wantsHistorico = ['historico', 'histórico', 'all', 'todo'].includes(rangoRaw);
      const desdeRaw = typeof req.query.desde === 'string' ? req.query.desde.trim() : '';
      const hastaRaw = typeof req.query.hasta === 'string' ? req.query.hasta.trim() : '';
      let range: { desde: string; hasta: string } | null = null;
      let mode: 'meses' | 'historico' | 'custom' = 'meses';
      if (wantsHistorico) {
        const status = await cachedGet<{ coverage?: { desde?: string; hasta?: string } }>(
          'analytics/status',
          {},
          TTL.status,
        ).catch(() => null);
        const desde = typeof status?.coverage?.desde === 'string' ? status.coverage.desde.slice(0, 10) : '';
        const hasta = typeof status?.coverage?.hasta === 'string' ? status.coverage.hasta.slice(0, 10) : '';
        if (!desde || !hasta) {
          throw new workspace.HttpError(
            503,
            'La fuente no reportó el rango de cobertura histórico. Intenta de nuevo o selecciona fechas manualmente.',
          );
        }
        range = { desde, hasta };
        mode = 'historico';
      } else if (desdeRaw || hastaRaw) {
        if (!desdeRaw || !hastaRaw) {
          throw new workspace.HttpError(422, 'Indica desde y hasta con formato AAAA-MM-DD para consultar un rango histórico.');
        }
        const desde = parseIsoDay(desdeRaw, 'Desde');
        const hasta = parseIsoDay(hastaRaw, 'Hasta');
        if (desde > hasta) throw new workspace.HttpError(422, 'El rango histórico es inválido: desde no puede ser posterior a hasta.');
        range = { desde, hasta };
        mode = 'custom';
      }
      const data = await getBusinessIntelligence({ range, meses, mode });
      res.json(data);
    }),
  );

  /* ---------------------- Monitor de productos -------------------- */
  // Analítica nativa de productos sobre el snapshot ERP de la organización
  // (precios, inventario, alertas, ventas, cobertura y descuentos) con
  // contexto del mercado SICM. No consulta fuentes externas de terceros.

  const canProductsMonitor = auth.requirePermission('products.view');
  const monitorRange = (req: Request) => ({
    desde: req.query.desde,
    hasta: req.query.hasta,
    dias: req.query.dias,
  });

  router.get(
    '/product-monitor/summary',
    canProductsMonitor,
    rateLimit('product-monitor', 120, 60, 'consultas de monitor de productos'),
    ah(async (req, res) => {
      const tenantId = selectedTenantId(req);
      const data = productMonitor.buildMonitorSummary(tenantId, monitorRange(req));
      let market: {
        topProducts: Array<{ producto: string; unidades: number; renglones: number }>;
        methodology: string | null;
        months: number;
      } | null = null;
      let marketWarning: string | null = null;
      try {
        const details = await cachedGet<{
          top_productos?: Array<{ producto?: string; unidades?: number; renglones?: number }>;
          methodology?: string;
        }>('analytics/overview-details', { meses: 6 }, TTL.details);
        market = {
          topProducts: (details?.top_productos ?? []).slice(0, 8).map((row) => ({
            producto: String(row.producto ?? '—'),
            unidades: Number.isFinite(Number(row.unidades)) ? Number(row.unidades) : 0,
            renglones: Number.isFinite(Number(row.renglones)) ? Number(row.renglones) : 0,
          })),
          methodology: typeof details?.methodology === 'string' ? details.methodology : null,
          months: 6,
        };
      } catch (error) {
        marketWarning = error instanceof Error ? error.message : 'No se pudo consultar el contexto de mercado.';
      }
      res.json({ ...data, market, marketWarning });
    }),
  );

  router.get(
    '/product-monitor/prices',
    canProductsMonitor,
    rateLimit('product-monitor', 120, 60, 'consultas de monitor de productos'),
    (req, res) => {
      const tenantId = selectedTenantId(req);
      res.json(
        productMonitor.buildPriceComparison(tenantId, {
          ...monitorRange(req),
          q: firstString(req.query.q),
          categoria: firstString(req.query.categoria),
          laboratorio: firstString(req.query.laboratorio),
          canal: firstString(req.query.canal),
          sort: firstString(req.query.sort),
          dir: firstString(req.query.dir) === 'asc' ? 'asc' : 'desc',
          page: intParam(req.query.page, 1, 1, 100000),
          limit: intParam(req.query.limit, 10, 5, 100),
        }),
      );
    },
  );

  router.get(
    '/product-monitor/history',
    canProductsMonitor,
    rateLimit('product-monitor', 120, 60, 'consultas de monitor de productos'),
    (req, res) => {
      const tenantId = selectedTenantId(req);
      res.json(
        productMonitor.buildPriceHistory(tenantId, {
          ...monitorRange(req),
          sku: firstString(req.query.sku),
          skus: firstString(req.query.skus),
          canal: firstString(req.query.canal),
        }),
      );
    },
  );

  router.get(
    '/product-monitor/inventory',
    canProductsMonitor,
    rateLimit('product-monitor', 120, 60, 'consultas de monitor de productos'),
    (req, res) => {
      const tenantId = selectedTenantId(req);
      res.json(
        productMonitor.buildInventoryAlerts(tenantId, {
          ...monitorRange(req),
          estado: firstString(req.query.estado),
          categoria: firstString(req.query.categoria),
          laboratorio: firstString(req.query.laboratorio),
          q: firstString(req.query.q),
        }),
      );
    },
  );

  router.get(
    '/product-monitor/price-alerts',
    canProductsMonitor,
    rateLimit('product-monitor', 120, 60, 'consultas de monitor de productos'),
    (req, res) => {
      const tenantId = selectedTenantId(req);
      res.json(
        productMonitor.buildPriceAlerts(tenantId, {
          ...monitorRange(req),
          umbral: req.query.umbral,
          canal: firstString(req.query.canal),
          q: firstString(req.query.q),
        }),
      );
    },
  );

  router.get(
    '/product-monitor/sales',
    canProductsMonitor,
    rateLimit('product-monitor', 120, 60, 'consultas de monitor de productos'),
    (req, res) => {
      const tenantId = selectedTenantId(req);
      res.json(
        productMonitor.buildSalesMonitor(tenantId, {
          meses: req.query.meses,
          canal: firstString(req.query.canal),
          categoria: firstString(req.query.categoria),
          laboratorio: firstString(req.query.laboratorio),
          metrica: firstString(req.query.metrica) === 'unidades' ? 'unidades' : 'usd',
        }),
      );
    },
  );

  router.get(
    '/product-monitor/daily-sales',
    canProductsMonitor,
    rateLimit('product-monitor', 120, 60, 'consultas de monitor de productos'),
    (req, res) => {
      const tenantId = selectedTenantId(req);
      res.json(
        productMonitor.buildDailySales(tenantId, {
          ...monitorRange(req),
          gran: firstString(req.query.gran),
          metrica: firstString(req.query.metrica),
          canal: firstString(req.query.canal),
          state: firstString(req.query.state),
        }),
      );
    },
  );

  router.get(
    '/product-monitor/scorecard',
    canProductsMonitor,
    rateLimit('product-monitor', 120, 60, 'consultas de monitor de productos'),
    (req, res) => {
      const tenantId = selectedTenantId(req);
      res.json(
        productMonitor.buildScorecard(tenantId, {
          ...monitorRange(req),
          canal: firstString(req.query.canal),
        }),
      );
    },
  );

  router.get(
    '/product-monitor/discounts',
    canProductsMonitor,
    rateLimit('product-monitor', 120, 60, 'consultas de monitor de productos'),
    (req, res) => {
      const tenantId = selectedTenantId(req);
      res.json(
        productMonitor.buildDiscounts(tenantId, {
          ...monitorRange(req),
          umbral: req.query.umbral,
          canal: firstString(req.query.canal),
          q: firstString(req.query.q),
        }),
      );
    },
  );

  router.get(
    '/datos',
    auth.requirePermission('data.view'),
    ah(async (_req, res) => {
      const [resumen, analyticsStatus, scraper] = await Promise.all([
        cachedGet('export/resumen', {}, TTL.resumen).catch(() => null),
        cachedGet('analytics/status', {}, TTL.status).catch(() => null),
        cachedGet('scraper/status', {}, 30_000).catch(() => null),
      ]);
      notifyAdminCoverage(analyticsStatus);
      res.json({
        resumen,
        analyticsStatus,
        scraper,
        cache: cacheStatsSnapshot(),
        upstream: upstreamStats(),
        catalog: catalogInfo(),
        generatedAt: new Date().toISOString(),
      });
    }),
  );

  /* -------------------------- Catálogo ---------------------------- */

  router.get(
    '/catalog/facets',
    auth.requireAnyPermission(ENTITY_PICKER_PERMISSIONS),
    rateLimit('catalog-facets', 30, 60, 'consultas de facetas'),
    ah(async (req, res) => {
      const segment = firstString(req.query.segmento);
      const facets = await getCatalogFacets(segment);
      res.json({
        ...facets,
        staleWarning: catalogInfo().staleWarning,
      });
    }),
  );

  router.get(
    '/catalog/entities',
    auth.requireAnyPermission(ENTITY_PICKER_PERMISSIONS),
    rateLimit('catalog-search', 45, 60, 'búsquedas de catálogo'),
    ah(async (req, res) => {
      const rawSort = firstString(req.query.sort) || 'name';
      const sort = (['name', 'name_desc', 'cod', 'relevance'].includes(rawSort) ? rawSort : 'name') as
        | 'name'
        | 'name_desc'
        | 'cod'
        | 'relevance';
      const result = await searchCatalog({
        q: firstString(req.query.q),
        tipo: firstString(req.query.tipo),
        estado: firstString(req.query.estado),
        segmento: firstString(req.query.segmento) === 'comercial' ? 'comercial' : undefined,
        page: intParam(req.query.page, 1, 1, 100000),
        pageSize: intParam(req.query.pageSize, 25, 1, 100),
        sort,
        rank: firstString(req.query.rank) === 'relevance' || sort === 'relevance',
      });
      // Salvaguarda anti-scraping: cuota diaria de filas de catálogo de la plataforma
      commerce.consumeCatalogRows(
        req.user!.id,
        req.user!.roleId,
        result.items.length,
        req.user!.roleId === 'superadmin',
        req.user!.tenantId,
      );
      // Estado activo/inactivo por recepción de envíos (regla de 45 días)
      const items = await attachEntityActivity(result.items as unknown as Array<CatalogEntity & { cod_entidad?: string }>);
      res.json({ ...result, items });
    }),
  );

  router.get(
    '/catalog/lookup',
    rateLimit('catalog-lookup', 90, 60, 'consultas de entidades'),
    ah(async (req, res) => {
      const codes = codesFromQuery(req.query.codes).slice(0, 500);
      const items = await lookupCodes(codes);
      res.json({ items });
    }),
  );

  /* --------------------- Inteligencia por entidad ------------------ */

  router.get(
    '/entities/compare',
    auth.requirePermission('compare.view'),
    ah(async (req, res) => {
      const codes = [...new Set(codesFromQuery(req.query.codes))].slice(0, 6);
      const meses = intParam(req.query.meses, 12, 1, 24);
      if (!codes.length) {
        res.json({ meses, items: [] });
        return;
      }
      const items = await Promise.all(codes.map((cod) => buildIntel(cod, meses)));
      res.json({ meses, items });
    }),
  );

  router.get(
    '/entities/:cod/intel',
    auth.requirePermission('companies.view'),
    ah(async (req, res) => {
      const cod = String(req.params.cod);
      if (isCatalogCodeExcluded(cod)) {
        throw new workspace.HttpError(404, 'Entidad no disponible en el catálogo comercial.');
      }
      const meses = intParam(req.query.meses, 12, 1, 24);
      const intel = await buildIntel(cod, meses);
      res.json(intel);
    }),
  );

  /* --------------------------- Envíos ----------------------------- */

  router.get(
    '/envios',
    auth.requirePermission('shipments.view'),
    rateLimit('shipments', 60, 60, 'consultas de envíos'),
    ah(async (req, res) => {
      const desdeRaw = firstString(req.query.desde);
      const hastaRaw = firstString(req.query.hasta);
      const estatus = firstString(req.query.estatus);
      const limite = intParam(req.query.limite, 50, 1, 200);
      const offset = intParam(req.query.offset, 0, 0, 5_000_000);
      const desde = desdeRaw ? parseIsoDay(desdeRaw, 'Desde') : '';
      const hasta = hastaRaw ? parseIsoDay(hastaRaw, 'Hasta') : '';
      if (desde && hasta && desde > hasta) {
        throw new workspace.HttpError(422, 'El rango de fechas es inválido: desde no puede ser posterior a hasta.');
      }

      const upstreamQuery: Query = { limite, offset };
      if (desde) upstreamQuery.desde = desde;
      if (hasta) upstreamQuery.hasta = hasta;
      if (estatus) upstreamQuery.estatus = estatus;

      const rows = await cachedGet<Array<Record<string, unknown>>>('export/guias', upstreamQuery, TTL.guides);
      await ensureCatalog().catch(() => null);
      const enriched = (rows ?? []).map((row) => {
        const origen = String(row.cod_sicm_origen ?? '');
        const destino = String(row.cod_sicm_destino ?? '');
        const origenEntity = lookupCodesSync([origen])[0];
        const destinoEntity = lookupCodesSync([destino])[0];
        return {
          ...row,
          origen_nombre: origenEntity?.razon_social ?? lookupName(origen) ?? null,
          destino_nombre: destinoEntity?.razon_social ?? lookupName(destino) ?? null,
          origen_tipo: origenEntity?.tipo ?? null,
          destino_tipo: destinoEntity?.tipo ?? null,
        };
      });
      // El Explorador solo muestra flujos entre actores comerciales autorizados.
      const items = enriched.filter(
        (row) => isExplorerEntityType(row.origen_tipo ?? null) && isExplorerEntityType(row.destino_tipo ?? null),
      );
      res.json({
        items,
        count: items.length,
        filtered_out: enriched.length - items.length,
        limite,
        offset,
        hasMore: (rows ?? []).length === limite,
      });
    }),
  );

  router.get(
    '/envios/:nro',
    auth.requirePermission('shipments.view'),
    rateLimit('shipments', 60, 60, 'consultas de envíos'),
    ah(async (req, res) => {
      const raw = String(req.params.nro);
      if (!/^\d+$/.test(raw)) throw new ApiError(422, 'El número de guía debe ser numérico');
      const data = await cachedGet('analytics/guides/' + raw, {}, TTL.analytics);
      res.json(data);
    }),
  );

  /* ------------------- Proxy GET analítico con caché --------------- */

  router.get(
    '/market/*',
    ah(async (req, res) => {
      const path = String((req.params as Record<string, string>)[0] ?? '').replace(/\/+$/, '');
      if (!path || path.includes('..') || !PROXY_WHITELIST.some((pattern) => pattern.test(path))) {
        throw new ApiError(404, 'Ruta analítica no permitida');
      }
      if (!auth.hasAnyPermission(req.user, marketPermissionsForPath(path))) {
        throw new ApiError(403, 'No tienes permiso para consultar esta información.');
      }
      const query = toUpstreamQuery(req.query);
      const data = await cachedGet(path, query, proxyTtl(path));
      res.json(data);
    }),
  );

  /* --------------------------- Workspace -------------------------- */

  const canManageCrm = auth.requirePermission('crm.manage');
  const canManageAlerts = auth.requirePermission('alerts.manage');

  router.get('/workspace', (req, res) => {
    res.json(filteredWorkspace(req));
  });

  router.post('/lists', canManageCrm, (req, res) => {
    const next = workspace.createList(req.body ?? {});
    res.status(201).json({ ...next, ...filteredWorkspace(req) });
  });
  router.patch('/lists/:id', canManageCrm, (req, res) => {
    workspace.updateList(String(req.params.id), req.body ?? {});
    res.json(filteredWorkspace(req));
  });
  router.delete('/lists/:id', canManageCrm, (req, res) => {
    workspace.deleteList(String(req.params.id));
    res.json(filteredWorkspace(req));
  });
  router.post('/lists/:id/items', canManageCrm, (req, res) => {
    workspace.addListItems(String(req.params.id), req.body?.codes);
    res.status(201).json(filteredWorkspace(req));
  });
  router.patch('/lists/:id/items/:cod', canManageCrm, (req, res) => {
    workspace.updateListItem(String(req.params.id), String(req.params.cod), req.body ?? {});
    res.json(filteredWorkspace(req));
  });
  router.delete('/lists/:id/items/:cod', canManageCrm, (req, res) => {
    workspace.removeListItem(String(req.params.id), String(req.params.cod));
    res.json(filteredWorkspace(req));
  });

  router.post('/watchlist', canManageAlerts, (req, res) => {
    workspace.addWatch(req.body?.codes);
    res.status(201).json(filteredWorkspace(req));
  });
  router.delete('/watchlist/:cod', canManageAlerts, (req, res) => {
    workspace.removeWatch(String(req.params.cod));
    res.json(filteredWorkspace(req));
  });

  router.post('/rules', canManageAlerts, (req, res) => {
    workspace.createRule(req.body ?? {});
    res.status(201).json(filteredWorkspace(req));
  });
  router.patch('/rules/:id', canManageAlerts, (req, res) => {
    workspace.updateRule(String(req.params.id), req.body ?? {});
    res.json(filteredWorkspace(req));
  });
  router.delete('/rules/:id', canManageAlerts, (req, res) => {
    workspace.deleteRule(String(req.params.id));
    res.json(filteredWorkspace(req));
  });

  router.get(
    '/alerts/evaluate',
    auth.requireAnyPermission(['alerts.view', 'alerts.manage']),
    ah(async (_req, res) => {
      res.json(await evaluateAlerts());
    }),
  );

  /* -------------------------- Administración ---------------------- */

  const canViewUsers = auth.requireAnyPermission(['admin.users.view', 'admin.users.manage']);
  const canManageUsers = auth.requirePermission('admin.users.manage');
  const canViewRoles = auth.requireAnyPermission(['admin.users.view', 'admin.users.manage', 'admin.roles.manage']);
  const canManageRoles = auth.requirePermission('admin.roles.manage');
  const canViewAudit = auth.requirePermission('admin.audit.view');

  router.get('/admin/users', canViewUsers, (req, res) => {
    const tenantId = selectedTenantId(req);
    res.json({
      users: auth.listUsers(tenantId),
      tenantId,
      tenant: tenants.getTenant(tenantId),
      license: tenants.getTenantLicense(tenantId),
    });
  });

  router.post('/admin/users', canManageUsers, (req, res) => {
    const tenantId = selectedTenantId(req, { allowBody: true });
    const body: Record<string, unknown> = { ...((req.body ?? {}) as Record<string, unknown>), tenantId };
    const user = auth.createUser(body, req.user!);
    res.status(201).json({ user });
  });
  router.post('/admin/users/invite', canManageUsers, ah(async (req, res) => {
    const tenantId = selectedTenantId(req, { allowBody: true });
    const body: Record<string, unknown> = { ...((req.body ?? {}) as Record<string, unknown>), tenantId };
    const result = await auth.inviteUser(body, req.user!);
    void webhooks.dispatchEvent(tenantId, 'user.invited', {
      userId: result.user.id,
      email: result.user.email,
      roleId: result.user.roleId,
    });
    res.status(201).json(result);
  }));

  router.patch('/admin/users/:id', canManageUsers, (req, res) => {
    const targetId = String(req.params.id);
    const target = auth.listUsers().find((user) => user.id === targetId);
    if (target && req.user!.roleId !== 'superadmin' && target.tenantId !== req.user!.tenantId) {
      throw new workspace.HttpError(403, 'No puedes administrar usuarios de otra organización.');
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    if (
      target &&
      body.tenantId !== undefined &&
      String(body.tenantId).trim() &&
      String(body.tenantId).trim() !== target.tenantId
    ) {
      if (req.user!.roleId !== 'superadmin') {
        throw new workspace.HttpError(403, 'No puedes mover usuarios a otra organización.');
      }
      throw new workspace.HttpError(422, 'No se puede cambiar la organización de un usuario existente.');
    }
    const user = auth.updateUser(targetId, body, req.user!);
    res.json({ user });
  });
  router.delete('/admin/users/:id', canManageUsers, (req, res) => {
    const target = auth.listUsers().find((user) => user.id === String(req.params.id));
    if (target && req.user!.roleId !== 'superadmin' && target.tenantId !== req.user!.tenantId) {
      throw new workspace.HttpError(403, 'No puedes administrar usuarios de otra organización.');
    }
    auth.deleteUser(String(req.params.id), req.user!);
    res.json({ ok: true });
  });

  /* --------------------- Organizaciones (tenants) ----------------- */

  router.get('/admin/tenants', canViewUsers, (req, res) => {
    const canSeeAll = req.user!.roleId === 'superadmin';
    const enriched = visibleTenants(req).map((tenant) => {
      const orgUsers = auth.listUsers(tenant.id);
      const byRole: Record<string, number> = {};
      for (const member of orgUsers) {
        byRole[member.roleId] = (byRole[member.roleId] ?? 0) + 1;
      }
      return {
        ...tenant,
        stats: {
          totalUsers: orgUsers.length,
          activeUsers: orgUsers.filter((member) => member.active).length,
          byRole,
        },
      };
    });
    res.json({ tenants: enriched, canCreate: canSeeAll, suggestedLicense: tenants.getSuggestedLicense() });
  });

  router.post('/admin/tenants', (req, res, next) => {
    if (req.user!.roleId !== 'superadmin') {
      next(new workspace.HttpError(403, 'Solo un superadministrador puede crear organizaciones.'));
      return;
    }
    const tenant = tenants.createTenant((req.body ?? {}) as Record<string, unknown>);
    auth.recordAudit(
      req.user!,
      'tenant.create',
      `Organización creada: ${tenant.name} (${tenant.slug}) · licencia ${tenant.maxUsers} usuario(s) · ${tenant.dailyCreditsPerUser} crédito(s) diarios por usuario`,
    );
    res.status(201).json({ tenant, suggestedLicense: tenants.getSuggestedLicense() });
  });

  router.patch('/admin/tenants/:id', (req, res, next) => {
    if (req.user!.roleId !== 'superadmin') {
      next(new workspace.HttpError(403, 'Solo un superadministrador puede modificar organizaciones.'));
      return;
    }
    const tenantId = String(req.params.id);
    const current = tenants.getTenant(tenantId);
    if (!current) {
      next(new workspace.HttpError(404, 'Organización (tenant) no encontrada.'));
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    if (body.active === false && tenantId === req.user!.tenantId) {
      throw new workspace.HttpError(422, 'No puedes desactivar tu propia organización mientras la estás usando.');
    }
    if (body.maxUsers !== undefined && body.maxUsers !== null && String(body.maxUsers).trim() !== '') {
      const nextMax = Number(body.maxUsers);
      const activeUsers = auth.listUsers(tenantId).filter((user) => user.active).length;
      if (Number.isInteger(nextMax) && nextMax >= 1 && activeUsers > nextMax) {
        throw new workspace.HttpError(
          422,
          `No puedes fijar la licencia en ${nextMax} usuario(s): la organización tiene ${activeUsers} usuario(s) activo(s). Desactiva cuentas primero.`,
        );
      }
    }
    const tenant = tenants.updateTenant(tenantId, body);
    auth.recordAudit(
      req.user!,
      'tenant.update',
      `Organización actualizada: ${tenant.name} (${tenant.slug}) · ${tenant.active ? 'activa' : 'inactiva'} · licencia ${tenant.maxUsers} usuario(s) / ${tenant.dailyCreditsPerUser} créditos · carrito ${tenant.cartEnabled ? 'activado' : 'desactivado'}`,
    );
    res.json({ tenant });
  });

  router.patch('/admin/tenants/:id/license', (req, res, next) => {
    if (req.user!.roleId !== 'superadmin') {
      next(new workspace.HttpError(403, 'Solo un superadministrador puede ajustar la licencia de una organización.'));
      return;
    }
    const tenantId = String(req.params.id);
    const current = tenants.getTenant(tenantId);
    if (!current) {
      next(new workspace.HttpError(404, 'Organización (tenant) no encontrada.'));
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const activeUsers = auth.listUsers(tenantId).filter((user) => user.active).length;
    if (body.maxUsers !== undefined && body.maxUsers !== null && String(body.maxUsers).trim() !== '') {
      const nextMax = Number(body.maxUsers);
      if (Number.isInteger(nextMax) && nextMax >= 1 && activeUsers > nextMax) {
        throw new workspace.HttpError(
          422,
          `No puedes fijar la licencia en ${nextMax} usuario(s): la organización tiene ${activeUsers} usuario(s) activo(s). Desactiva cuentas primero.`,
        );
      }
    }
    const tenant = tenants.updateTenantLicense(tenantId, body);
    auth.recordAudit(
      req.user!,
      'tenant.license_update',
      `Licencia de ${tenant.name} actualizada: ${tenant.maxUsers} usuario(s) · ${tenant.dailyCreditsPerUser} crédito(s) diarios por usuario`,
    );
    res.json({ tenant });
  });

  router.patch('/admin/tenants/:id/features', (req, res, next) => {
    if (req.user!.roleId !== 'superadmin') {
      next(new workspace.HttpError(403, 'Solo un superadministrador puede ajustar los módulos de una organización.'));
      return;
    }
    const tenantId = String(req.params.id);
    const current = tenants.getTenant(tenantId);
    if (!current) {
      next(new workspace.HttpError(404, 'Organización (tenant) no encontrada.'));
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const tenant = tenants.updateTenantFeatures(tenantId, { cartEnabled: body.cartEnabled === true });
    auth.recordAudit(
      req.user!,
      'tenant.features_update',
      `Módulos de ${tenant.name} actualizados: carrito ${tenant.cartEnabled ? 'activado' : 'desactivado'}`,
    );
    res.json({ tenant });
  });

  router.get(
    '/admin/catalog-filter',
    canViewUsers,
    ah(async (_req, res) => {
      const config = masterFilter.getMasterFilter();
      const stats = await getCatalogMasterFilterStats();
      res.json({
        config,
        defaults: masterFilter.getSuggestedMasterFilter(),
        stats,
        catalog: catalogInfo(),
        generatedAt: new Date().toISOString(),
      });
    }),
  );

  router.patch('/admin/catalog-filter', (req, res, next) => {
    if (req.user!.roleId !== 'superadmin') {
      next(new workspace.HttpError(403, 'Solo un superadministrador puede modificar el filtro maestro del catálogo.'));
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    for (const field of ['excludedTypes', 'excludeKeywords', 'excludedCodes'] as const) {
      if (body[field] !== undefined && !Array.isArray(body[field])) {
        next(new workspace.HttpError(422, `El campo ${field} debe ser una lista.`));
        return;
      }
    }
    const config = body.reset === true
      ? masterFilter.resetMasterFilter(req.user!.name)
      : masterFilter.updateMasterFilter(body, req.user!.name);
    auth.recordAudit(
      req.user!,
      'catalog_filter.update',
      `Filtro maestro ${config.enabled ? 'activo' : 'inactivo'}: ${config.excludedTypes.length} tipo(s), ${config.excludeKeywords.length} palabra(s), ${config.excludedCodes.length} código(s) excluidos`,
    );
    void getCatalogMasterFilterStats().then((stats) => {
      res.json({
        config,
        defaults: masterFilter.getSuggestedMasterFilter(),
        stats,
        catalog: catalogInfo(),
        generatedAt: new Date().toISOString(),
      });
    }).catch(next);
  });

  router.get('/admin/roles', canViewRoles, (_req, res) => {
    res.json(auth.listRoles());
  });
  router.patch('/admin/roles/:id', canManageRoles, (req, res) => {
    const roles = auth.updateRole(String(req.params.id), req.body?.permissions, req.user!);
    res.json({ roles });
  });
  router.get('/admin/audit', canViewAudit, (_req, res) => {
    res.json({ items: auth.listAudit() });
  });

  /* --------------------- Claves de API pública -------------------- */

  const canViewApiKeys = auth.requireAnyPermission(['admin.integrations.view', 'admin.integrations.manage']);
  const canManageApiKeys = auth.requirePermission('admin.integrations.manage');

  router.get('/admin/api-keys', canViewApiKeys, (req, res) => {
    const tenantId = selectedTenantId(req);
    const tenant = tenants.getTenant(tenantId);
    res.json({
      keys: apiKeys.listApiKeys(tenantId),
      scopes: apiKeys.API_SCOPES,
      tenant,
      tenants: req.user!.roleId === 'superadmin' ? tenants.listTenants() : undefined,
      baseUrl: '/api/v1',
    });
  });

  router.post('/admin/api-keys', canManageApiKeys, (req, res) => {
    const tenantId = selectedTenantId(req, { allowBody: true });
    const body = (req.body ?? {}) as Record<string, unknown>;
    const created = apiKeys.createApiKey(
      tenantId,
      { name: body.name, scopes: body.scopes, expiresAt: body.expiresAt },
      { id: req.user!.id, name: req.user!.name },
    );
    auth.recordAudit(
      req.user!,
      'api_key.create',
      `Clave de API «${created.record.name}» creada (${created.record.preview}) con ${created.record.scopes.length} permiso(s)`,
    );
    void webhooks.dispatchEvent(tenantId, 'api_key.created', {
      id: created.record.id,
      name: created.record.name,
      scopes: created.record.scopes,
    });
    res.status(201).json({ key: created.key, record: created.record });
  });

  router.patch('/admin/api-keys/:id', canManageApiKeys, (req, res) => {
    const tenantId = selectedTenantId(req, { allowBody: true });
    const body = (req.body ?? {}) as Record<string, unknown>;
    const record = apiKeys.updateApiKey(tenantId, String(req.params.id), {
      name: body.name,
      scopes: body.scopes,
      active: body.active,
      expiresAt: body.expiresAt,
    });
    auth.recordAudit(
      req.user!,
      'api_key.update',
      `Clave de API «${record.name}» actualizada (${record.active ? 'activa' : 'revocada'}, ${record.scopes.length} permiso(s))`,
    );
    if (!record.active) {
      void webhooks.dispatchEvent(tenantId, 'api_key.revoked', { id: record.id, name: record.name });
    }
    res.json({ record });
  });

  router.post('/admin/api-keys/:id/rotate', canManageApiKeys, (req, res) => {
    const tenantId = selectedTenantId(req, { allowBody: true });
    const rotated = apiKeys.rotateApiKey(tenantId, String(req.params.id), {
      id: req.user!.id,
      name: req.user!.name,
    });
    auth.recordAudit(
      req.user!,
      'api_key.rotate',
      `Clave de API «${rotated.record.name}» rotada (${rotated.record.preview})`,
    );
    res.json({ key: rotated.key, record: rotated.record });
  });

  router.delete('/admin/api-keys/:id', canManageApiKeys, (req, res) => {
    const tenantId = selectedTenantId(req, { allowBody: true });
    const existing = apiKeys.listApiKeys(tenantId).find((item) => item.id === String(req.params.id));
    apiKeys.deleteApiKey(tenantId, String(req.params.id));
    auth.recordAudit(req.user!, 'api_key.delete', `Clave de API eliminada (${existing?.name ?? String(req.params.id)})`);
    void webhooks.dispatchEvent(tenantId, 'api_key.revoked', {
      id: String(req.params.id),
      name: existing?.name ?? String(req.params.id),
    });
    res.json({ ok: true });
  });

  /* --------------------- Créditos y datos premium ------------------ */

  router.get('/credits/me', (req, res) => {
    res.json(commerce.getWalletSummary(req.user!.id, req.user!.roleId, req.user!.tenantId));
  });

  router.post(
    '/credits/reveal',
    rateLimit('reveal', 8, 60, 'revelaciones de datos'),
    ah(async (req, res) => {
      if (!req.user!.permissions.includes('contacts.view')) {
        throw new workspace.HttpError(403, 'No tienes permiso para revelar datos de contacto.');
      }
      const cod = String(req.body?.cod_entidad ?? '').trim();
      if (!cod) throw new workspace.HttpError(422, 'Indica la entidad cuyos datos quieres revelar.');
      const fieldRaw = String(req.body?.field ?? 'pack');
      if (!['pack', 'email', 'telefonos', 'direccion', 'contacto'].includes(fieldRaw)) {
        throw new workspace.HttpError(422, 'Campo de datos premium inválido.');
      }
      const [entity] = await lookupCodes([cod]);
      if (!entity) throw new workspace.HttpError(404, 'Entidad no encontrada en el catálogo.');
      const result = commerce.revealContactFields({
        userId: req.user!.id,
        roleId: req.user!.roleId,
        userName: req.user!.name,
        tenantId: req.user!.tenantId,
        codEntidad: cod,
        request: fieldRaw as commerce.RevealRequest,
        entityType: entity.tipo,
        contact: {
          email: entity.email,
          telefonos: entity.telefonos,
          direccion: entity.direccion,
          contacto: entity.contacto,
        },
      });
      if (result.charged > 0) {
        auth.recordAudit(
          req.user!,
          'credits.reveal',
          `Entidad #${cod} · ${result.newly_unlocked.length} campo(s) revelado(s) por ${result.charged} crédito(s)`,
        );
      }
      res.json(result);
    }),
  );

  router.post(
    '/security/export',
    rateLimit('export', 20, 3600, 'exportaciones por hora'),
    ah(async (req, res) => {
      const scope = String(req.body?.scope ?? '');
      const scopePermissions: Record<string, string[]> = {
        directory: ['directory.export'],
        screener: ['screener.export'],
        crm: ['crm.export'],
        shipments: ['shipments.export'],
      };
      const required = scopePermissions[scope];
      if (!required) throw new workspace.HttpError(422, 'Ámbito de exportación inválido.');
      if (!auth.hasAnyPermission(req.user, required)) {
        throw new workspace.HttpError(403, 'No tienes permiso para exportar este módulo.');
      }
      const rows = Number(req.body?.rows ?? 0);
      const result = commerce.consumeExportRows({
        userId: req.user!.id,
        roleId: req.user!.roleId,
        userName: req.user!.name,
        tenantId: req.user!.tenantId,
        scope,
        rows,
      });
      auth.recordAudit(req.user!, 'export.guard', `${scope} · ${rows} fila(s) · trace ${result.traceId}`);
      res.json(result);
    }),
  );

  /* --------------------- Asistente IA económico ------------------- */

  const canUseAi = auth.requirePermission('dashboard.view');

  async function buildAiContext(
    req: Request,
    rawQuestion?: unknown,
    rawHistory?: unknown,
  ): Promise<{ context: ai.AiChatContext; canSeeErp: boolean }> {
    const question = typeof rawQuestion === 'string' ? rawQuestion : '';
    const user = req.user!;
    const tenantId = user.tenantId;
    const tenant = tenants.getTenant(tenantId);
    const tenantUsers = auth.listUsers(tenantId);
    const wallet = commerce.getWalletSummary(user.id, user.roleId, tenantId);
    const ratesPayload = await rates.getBcvRates(false).catch(() => null);
    const canSeeErp = auth.hasAnyPermission(user, ['crm.view_all']);
    const historyItems = Array.isArray(rawHistory)
      ? (rawHistory as Array<Record<string, unknown>>)
      : [];
    const lastUserQuestion =
      [...historyItems]
        .reverse()
        .find((item) => item?.role === 'user' && typeof item.content === 'string')
        ?.content?.toString()
        .trim()
        .slice(0, 300) ?? '';
    const isFollowUp =
      /^(y\b|que tal|y cuanto|y en|y cuales|y quien|y como)/.test(question.trim().toLowerCase()) ||
      question.trim().split(/\s+/).filter(Boolean).length <= 4;
    const contextQuestion = isFollowUp && lastUserQuestion ? `${question} ${lastUserQuestion}` : question;
    const currentLocations = question.trim()
      ? await detectCatalogLocations(question, 2).catch(() => [])
      : [];
    const detectedLocations =
      currentLocations.length > 0
        ? currentLocations
        : isFollowUp && contextQuestion !== question
          ? await detectCatalogLocations(contextQuestion, 2).catch(() => [])
          : [];
    const marketSummary = await getCatalogMarketSummary().catch(() => ({
      totalEntities: 0,
      pharmacyEntities: 0,
      states: 0,
      cities: 0,
      topTypes: [] as Array<{ tipo: string; count: number }>,
      topStatesByPharmacies: [] as Array<{ estado: string; farmacias: number; totalEntidades: number }>,
      topCitiesByPharmacies: [] as Array<{ ciudad: string; estado: string; farmacias: number; totalEntidades: number }>,
    }));
    const normalizedQuestionForOrigin = normalizeCatalogText(question);
    const wantsOriginRanking =
      /(como origen|origen|proveedor|proveedores|como proveedor)/.test(normalizedQuestionForOrigin) &&
      !/origen de mi organizacion|drogueria de origen/.test(normalizedQuestionForOrigin);
    const requestedType = question.trim() ? detectCatalogTypeRequest(question) : null;
    const catalogTypeSummary = requestedType
      ? await getCatalogTypeSummary(requestedType).catch(() => undefined)
      : undefined;
    const context: ai.AiChatContext = {
      organization: {
        id: tenantId,
        name: tenant?.name ?? 'Organización',
        slug: tenant?.slug ?? tenantId,
      },
      credits: {
        licenseMaxUsers: wallet.license.maxUsers,
        licenseActiveUsers: tenantUsers.filter((tenantUser) => tenantUser.active).length,
        licenseTotalUsers: tenantUsers.length,
        dailyCreditsPerUser: wallet.license.dailyCreditsPerUser,
        usedToday: wallet.credits.usedToday,
        remainingToday: wallet.credits.remainingToday,
        revealsToday: wallet.credits.revealsToday,
        dailyCatalogRows: wallet.limits.dailyCatalogRows,
        dailyExportRows: wallet.limits.dailyExportRows,
        todayReveals: wallet.today.reveals,
        todayExportRows: wallet.today.exportRows,
        todayCatalogRows: wallet.today.catalogRows,
        costs: { ...wallet.costs },
      },
      rates: {
        usd: ratesPayload?.usd?.value ?? null,
        eur: ratesPayload?.eur?.value ?? null,
        updatedAt: ratesPayload?.updatedAt ?? null,
        stale: Boolean(ratesPayload?.stale),
      },
      erp: {
        scope: 'limited',
        note: 'El rol del usuario no tiene permiso crm.view_all; no se incluyen ventas, cartera, clientes ni inventario.',
      },
      market: {
        source: 'catalogo',
        summary: marketSummary,
        typeSummary: catalogTypeSummary,
        locations: [],
      },
    };
    const marketContext = context.market;
    if (marketContext) {
      if (detectedLocations.length) {
        const locations = await Promise.all(
          detectedLocations.map(async (location) => {
            const catalogItems = await listCatalogAtLocation(location).catch(() => [] as CatalogEntity[]);
            const typeCounts = new Map<string, number>();
            const typeExamples = new Map<string, string[]>();
            for (const item of catalogItems) {
              const tipo = item.tipo?.trim() || 'Sin clasificar';
              typeCounts.set(tipo, (typeCounts.get(tipo) ?? 0) + 1);
              const examples = typeExamples.get(tipo) ?? [];
              if (examples.length < 3 && item.razon_social) examples.push(item.razon_social);
              typeExamples.set(tipo, examples);
            }
            const sortedTypeCounts = [...typeCounts.entries()].sort(
              (a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'es'),
            );
            const notableTypeCounts = sortedTypeCounts.filter(([tipo]) =>
              /farmacia|droguer|botica|consultorio popular|visitadores medicos/.test(normalizeCatalogText(tipo)),
            );
            const mergedTypeCounts = [...new Map([...sortedTypeCounts.slice(0, 8), ...notableTypeCounts].map((entry) => [entry[0], entry[1]])).entries()];
            const pharmacyItems = catalogItems.filter((item) => isPharmacyCatalogType(item.tipo));
            const activity = await fetchLocationPharmacyActivity(pharmacyItems, wantsOriginRanking);
            return {
              label: location.label,
              estado: location.estado,
              ciudad: location.ciudad,
              totalEntities: catalogItems.length,
              pharmacyEntities: pharmacyItems.length,
              countsByType: mergedTypeCounts.map(([tipo, count]) => ({
                tipo,
                count,
                ejemplos: typeExamples.get(tipo) ?? [],
              })),
              activityPeriodMonths: LOCATION_ACTIVITY_MONTHS,
              activityUnavailable: activity.unavailable,
              topPharmaciesByActivity: activity.items,
              topPharmaciesByUnits: activity.byUnits,
              topPharmaciesByType: activity.byType.slice(0, 8),
              topPharmaciesOrigin: activity.originItems,
              topPharmaciesOriginByUnits: activity.originByUnits,
              topPharmaciesOriginByType: activity.originByType.slice(0, 8),
              originActivityUnavailable: activity.originUnavailable,
            };
          }),
        );
        marketContext.locations = locations;
      } else {
        const normalizedQuestion = normalizeCatalogText(question);
        const asksNationalPharmacyRanking =
          /farmacia|droguer|botica/.test(normalizedQuestion) &&
          /movid|mas activ|ranking|top farmacia|mejor farmacia/.test(normalizedQuestion) &&
          !/estado con mas|que estado tiene mas/.test(normalizedQuestion);
        if (asksNationalPharmacyRanking) {
          const pharmacyItems = await listCatalogPharmacies().catch(() => [] as CatalogEntity[]);
          const nationalActivity = await fetchLocationPharmacyActivity(pharmacyItems, wantsOriginRanking);
          marketContext.nationalActivityPeriodMonths = LOCATION_ACTIVITY_MONTHS;
          marketContext.nationalActivityUnavailable = nationalActivity.unavailable;
          marketContext.nationalTopPharmaciesByActivity = nationalActivity.items;
          marketContext.nationalTopPharmaciesByType = nationalActivity.byType.slice(0, 8);
          marketContext.nationalTopPharmaciesOriginByActivity = nationalActivity.originItems;
          marketContext.nationalTopPharmaciesOriginByType = nationalActivity.originByType.slice(0, 8);
          marketContext.nationalOriginActivityUnavailable = nationalActivity.originUnavailable;
        }
      }
    }
    if (canSeeErp) {
      const status = erp.getStatus(tenantId);
      const snapshot = erp.getSnapshot(tenantId);
      const today = erp.caracasToday();
      const from = shiftFieldDay(today, -29);
      const dashboard = erp.buildErpDashboard(snapshot, from, today, tenantId);
      context.erp = {
        scope: 'full',
        source: status.settings.source,
        originName: status.settings.originName,
        originCode: status.settings.originCode,
        lastSyncAt: status.settings.lastSyncAt,
        snapshotVersion: status.settings.snapshotVersion,
        counts: status.counts,
        period: dashboard.range,
        kpis: { ...dashboard.kpis },
        topClients: dashboard.topClients.slice(0, 6).map((client) => ({
          nombre: client.nombre,
          zona: client.zona,
          vendedor: client.vendedorNombre,
          ventasUsd: client.ventasUsd,
          carteraTotalUsd: client.carteraTotalUsd,
          carteraVencidaUsd: client.carteraVencidaUsd,
          diasSinCompra: client.diasSinCompra,
        })),
        topProducts: dashboard.topProducts.slice(0, 8).map((product) => ({
          sku: product.sku,
          producto: product.producto,
          categoria: product.categoria,
          unidades: product.unidades,
          ingresosUsd: product.ingresosUsd,
          farmacias: product.farmacias,
        })),
        topSellers: dashboard.sellerRows.slice(0, 5).map((seller) => ({
          nombre: seller.sellerName,
          ventasUsd: seller.ventasUsd,
          pedidos: seller.pedidos,
          carteraVencidaUsd: seller.carteraVencidaUsd,
          farmaciasActivas: seller.farmaciasActivas,
          ticketPromedioUsd: seller.ticketPromedioUsd,
        })),
        topZones: dashboard.zoneRows.slice(0, 8),
        aging: dashboard.aging,
        topStock: dashboard.inventory.items
          .slice()
          .sort((a, b) => b.disponible - a.disponible || a.producto.localeCompare(b.producto, 'es'))
          .slice(0, 8)
          .map((item) => ({
            sku: item.sku,
            producto: item.producto,
            disponible: item.disponible,
            minimo: item.minimo,
            stockBajo: item.stockBajo,
          })),
        lowStock: dashboard.inventory.items
          .filter((item) => item.stockBajo)
          .slice(0, 6)
          .map((item) => ({
            sku: item.sku,
            producto: item.producto,
            disponible: item.disponible,
            minimo: item.minimo,
          })),
        expiring: dashboard.inventory.items
          .filter((item) => item.diasParaVencer !== null && item.diasParaVencer <= 90)
          .sort((a, b) => (a.diasParaVencer ?? 999) - (b.diasParaVencer ?? 999))
          .slice(0, 6)
          .map((item) => ({
            sku: item.sku,
            producto: item.producto,
            vencimiento: item.proximoVencimiento,
            dias: item.diasParaVencer,
            cantidad: item.cantidadPorVencer,
          })),
        alerts: dashboard.alerts.slice(0, 6).map((alert) => ({
          titulo: alert.titulo,
          detalle: alert.detalle,
          severidad: alert.severidad,
          tipo: alert.tipo,
        })),
      };

      const buildPeriodMetrics = (label: string, fromDay: string, toDay: string): ai.AiPeriodMetrics => {
        const orders = snapshot.pedidos.filter(
          (order) =>
            String(order.estado).toLowerCase() !== 'anulado' &&
            order.fecha >= fromDay &&
            order.fecha <= toDay,
        );
        const ventasUsd = Math.round(orders.reduce((sum, order) => sum + order.total_usd, 0) * 100) / 100;
        const unidades = orders.reduce(
          (sum, order) => sum + order.lineas.reduce((lineSum, line) => lineSum + line.cantidad, 0),
          0,
        );
        const cobranzaUsd =
          Math.round(
            snapshot.cobros
              .filter((payment) => payment.fecha >= fromDay && payment.fecha <= toDay)
              .reduce((sum, payment) => sum + payment.monto_usd, 0) * 100,
          ) / 100;
        return {
          label,
          from: fromDay,
          to: toDay,
          ventasUsd,
          pedidos: orders.length,
          unidades,
          ticketPromedioUsd: orders.length ? Math.round((ventasUsd / orders.length) * 100) / 100 : 0,
          cobranzaUsd,
        };
      };
      const yesterday = shiftFieldDay(today, -1);
      context.erp.recentPeriods = {
        today: buildPeriodMetrics('Hoy', today, today),
        yesterday: buildPeriodMetrics('Ayer', yesterday, yesterday),
        last7Days: buildPeriodMetrics('Últimos 7 días', shiftFieldDay(today, -6), today),
        currentMonth: buildPeriodMetrics('Mes actual', `${today.slice(0, 7)}-01`, today),
        last30Days: buildPeriodMetrics('Últimos 30 días', from, today),
      };
      context.erp.countSummary = {
        cuentas: snapshot.cuentas.length,
        productos: snapshot.productos.length,
        pedidos: snapshot.pedidos.length,
        cuentasPorCobrar: snapshot.cuentas_por_cobrar.length,
        cobros: snapshot.cobros.length,
        inventario: snapshot.inventario.length,
        clientCount: snapshot.cuentas.length,
        activeClientCount: snapshot.cuentas.filter((account) => account.activo).length,
      };
      context.erp.averageOrdersPerActiveClient =
        Number(dashboard.kpis.farmaciasActivas) > 0
          ? Math.round((Number(dashboard.kpis.pedidos) / Number(dashboard.kpis.farmaciasActivas)) * 100) / 100
          : 0;

      // Búsqueda dirigida: si la pregunta menciona un cliente o producto concreto,
      // se incluyen sus cifras exactas aunque no esté en el top del tablero.
      const stopWords = new Set([
        'farmacia', 'farmacias', 'drogueria', 'droguerias', 'cliente', 'clientes', 'producto', 'productos',
        'venta', 'ventas', 'cartera', 'vencida', 'vencido', 'vencidas', 'vencidos', 'vence', 'vencen',
        'vencimiento', 'vencimientos', 'inventario', 'stock', 'bajo', 'baja', 'bajos', 'credito', 'creditos',
        'cuanto', 'cuanta', 'cuantos', 'cuantas', 'como', 'cual', 'cuales', 'tienen', 'tiene', 'sobre',
        'para', 'esta', 'estan', 'puedes', 'puede', 'dime', 'muestra', 'muestrame', 'resumen', 'vendedor',
        'vendedores', 'zona', 'zonas', 'riesgo', 'factura', 'facturas', 'cobro', 'cobros', 'cobranza',
        'total', 'general', 'mes', 'hoy', 'ultimos', 'ultimo', 'datos', 'organizacion', 'dolar', 'dolares',
        'euro', 'euros', 'bcv', 'tasa', 'tasas', 'cuenta', 'cuentas', 'mayor', 'mayores', 'mas', 'menos',
        'cuales', 'quien', 'quienes', 'donde', 'cuando', 'porque', 'por', 'que', 'con', 'sin', 'del', 'las',
        'los', 'una', 'unos', 'unas', 'sus', 'nuestros', 'nuestras', 'nuestro', 'nuestra', 'hay', 'son',
      ]);
      const normalize = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
      const tokens = [
        ...new Set(
          normalize(contextQuestion)
            .split(/[^a-z0-9]+/)
            .filter((token) => (token.length >= 4 || /^\d{3,}$/.test(token)) && !stopWords.has(token)),
        ),
      ];
      const matchesText = (value: string) => {
        const haystack = normalize(value);
        return tokens.some((token) => haystack.includes(token));
      };
      const round2 = (value: number) => Math.round(value * 100) / 100;
      const validOrders = snapshot.pedidos.filter(
        (order) => order.estado.toLowerCase() !== 'anulado' && order.fecha >= from && order.fecha <= today,
      );
      const daysBetweenLocal = (fromDay: string, toDay: string) =>
        Math.max(0, Math.round((Date.parse(`${toDay}T00:00:00Z`) - Date.parse(`${fromDay}T00:00:00Z`)) / 86_400_000));
      const productsBySku = new Map(snapshot.productos.map((product) => [product.sku, product]));
      const accountByCode = new Map(snapshot.cuentas.map((account) => [account.codigo, account]));
      const categoryStats = new Map<string, { categoria: string; unidades: number; ingresosUsd: number }>();
      const laboratoryStats = new Map<string, { laboratorio: string; unidades: number; ingresosUsd: number }>();
      const stateStats = new Map<string, { estado: string; ventasUsd: number; pedidos: number; clients: Set<string> }>();
      const productSalesStats = new Map<string, { sku: string; producto: string; unidades: number; ingresosUsd: number }>();
      for (const product of snapshot.productos) {
        productSalesStats.set(product.sku, { sku: product.sku, producto: product.nombre, unidades: 0, ingresosUsd: 0 });
      }
      for (const order of validOrders) {
        const account = accountByCode.get(order.codigo_cliente);
        const estado = account?.estado?.trim() || 'Sin estado';
        const stateEntry = stateStats.get(estado) ?? { estado, ventasUsd: 0, pedidos: 0, clients: new Set<string>() };
        stateEntry.ventasUsd = round2(stateEntry.ventasUsd + order.total_usd);
        stateEntry.pedidos += 1;
        stateEntry.clients.add(order.codigo_cliente);
        stateStats.set(estado, stateEntry);
        for (const line of order.lineas) {
          const product = productsBySku.get(line.sku);
          const productEntry =
            productSalesStats.get(line.sku) ?? { sku: line.sku, producto: line.producto || line.sku, unidades: 0, ingresosUsd: 0 };
          productEntry.unidades += line.cantidad;
          productEntry.ingresosUsd = round2(productEntry.ingresosUsd + line.total_usd);
          productSalesStats.set(line.sku, productEntry);
          const category = product?.categoria?.trim() || 'General';
          const categoryEntry = categoryStats.get(category) ?? { categoria: category, unidades: 0, ingresosUsd: 0 };
          categoryEntry.unidades += line.cantidad;
          categoryEntry.ingresosUsd = round2(categoryEntry.ingresosUsd + line.total_usd);
          categoryStats.set(category, categoryEntry);
          const laboratory = product?.laboratorio?.trim() || 'Sin laboratorio';
          const labEntry = laboratoryStats.get(laboratory) ?? { laboratorio: laboratory, unidades: 0, ingresosUsd: 0 };
          labEntry.unidades += line.cantidad;
          labEntry.ingresosUsd = round2(labEntry.ingresosUsd + line.total_usd);
          laboratoryStats.set(laboratory, labEntry);
        }
      }
      context.erp.topCategories = [...categoryStats.values()].sort(
        (a, b) => b.ingresosUsd - a.ingresosUsd || b.unidades - a.unidades || a.categoria.localeCompare(b.categoria, 'es'),
      );
      context.erp.topLaboratories = [...laboratoryStats.values()].sort(
        (a, b) => b.ingresosUsd - a.ingresosUsd || b.unidades - a.unidades || a.laboratorio.localeCompare(b.laboratorio, 'es'),
      );
      context.erp.topStates = [...stateStats.values()]
        .map((entry) => ({
          estado: entry.estado,
          ventasUsd: entry.ventasUsd,
          pedidos: entry.pedidos,
          clientesActivos: entry.clients.size,
        }))
        .sort((a, b) => b.ventasUsd - a.ventasUsd || b.pedidos - a.pedidos || a.estado.localeCompare(b.estado, 'es'));
      context.erp.lowestSellingProducts = [...productSalesStats.values()]
        .sort(
          (a, b) =>
            a.unidades - b.unidades ||
            a.ingresosUsd - b.ingresosUsd ||
            a.producto.localeCompare(b.producto, 'es'),
        )
        .slice(0, 8);
      context.erp.lowestRevenueProducts = [...productSalesStats.values()]
        .sort(
          (a, b) =>
            a.ingresosUsd - b.ingresosUsd ||
            a.unidades - b.unidades ||
            a.producto.localeCompare(b.producto, 'es'),
        )
        .slice(0, 8);
      context.erp.zeroSaleProducts = [...productSalesStats.values()].filter((product) => product.unidades === 0).length;
      const clientStats = new Map<
        string,
        { lastOrder: string | null; pedidosPeriodo: number; unidadesPeriodo: number; ventasPeriodoUsd: number }
      >();
      for (const order of snapshot.pedidos) {
        if (String(order.estado).toLowerCase() === 'anulado') continue;
        const entry =
          clientStats.get(order.codigo_cliente) ??
          { lastOrder: null, pedidosPeriodo: 0, unidadesPeriodo: 0, ventasPeriodoUsd: 0 };
        if (!entry.lastOrder || order.fecha > entry.lastOrder) entry.lastOrder = order.fecha;
        if (order.fecha >= from && order.fecha <= today) {
          entry.pedidosPeriodo += 1;
          entry.unidadesPeriodo += order.lineas.reduce((sum, line) => sum + line.cantidad, 0);
          entry.ventasPeriodoUsd = round2(entry.ventasPeriodoUsd + order.total_usd);
        }
        clientStats.set(order.codigo_cliente, entry);
      }
      const receivables = new Map<string, { total: number; overdue: number }>();
      for (const item of snapshot.cuentas_por_cobrar) {
        if (item.saldo_usd <= 0.005) continue;
        const entry = receivables.get(item.codigo_cliente) ?? { total: 0, overdue: 0 };
        entry.total = round2(entry.total + item.saldo_usd);
        if (item.fecha_vencimiento < today) entry.overdue = round2(entry.overdue + item.saldo_usd);
        receivables.set(item.codigo_cliente, entry);
      }
      const baseClientRows = snapshot.cuentas.map((account) => {
        const stats = clientStats.get(account.codigo);
        const debt = receivables.get(account.codigo);
        const lastOrder = stats?.lastOrder ?? null;
        return {
          codigo: account.codigo,
          nombre: account.nombre,
          estado: account.estado,
          ciudad: account.ciudad,
          zona: account.zona,
          vendedor: account.vendedor_nombre,
          activo: account.activo,
          creditoLimiteUsd: account.credito_limite_usd,
          pedidosPeriodo: stats?.pedidosPeriodo ?? 0,
          unidadesPeriodo: stats?.unidadesPeriodo ?? 0,
          ventasPeriodoUsd: stats?.ventasPeriodoUsd ?? 0,
          ticketPromedioUsd: stats?.pedidosPeriodo
            ? round2((stats.ventasPeriodoUsd ?? 0) / stats.pedidosPeriodo)
            : 0,
          ultimoPedido: lastOrder,
          diasSinCompra: lastOrder ? daysBetweenLocal(lastOrder, today) : null,
          carteraTotalUsd: debt?.total ?? 0,
          carteraVencidaUsd: debt?.overdue ?? 0,
        };
      });
      context.erp.overdueClients = baseClientRows
        .filter((row) => row.carteraVencidaUsd > 0.005)
        .sort((a, b) => b.carteraVencidaUsd - a.carteraVencidaUsd || a.nombre.localeCompare(b.nombre, 'es'))
        .slice(0, 8)
        .map((row) => ({
          codigo: row.codigo,
          nombre: row.nombre,
          zona: row.zona,
          ciudad: row.ciudad,
          estado: row.estado,
          vendedor: row.vendedor,
          carteraVencidaUsd: row.carteraVencidaUsd,
          carteraTotalUsd: row.carteraTotalUsd,
          ventasPeriodoUsd: row.ventasPeriodoUsd,
          pedidosPeriodo: row.pedidosPeriodo,
          diasSinCompra: row.diasSinCompra,
          ultimoPedido: row.ultimoPedido,
        }));
      context.erp.inactiveClients = baseClientRows
        .filter((row) => row.activo && row.diasSinCompra !== null && row.diasSinCompra > 30)
        .sort((a, b) => (b.diasSinCompra ?? 0) - (a.diasSinCompra ?? 0) || a.nombre.localeCompare(b.nombre, 'es'))
        .slice(0, 8)
        .map((row) => ({
          codigo: row.codigo,
          nombre: row.nombre,
          zona: row.zona,
          ciudad: row.ciudad,
          estado: row.estado,
          vendedor: row.vendedor,
          carteraVencidaUsd: row.carteraVencidaUsd,
          carteraTotalUsd: row.carteraTotalUsd,
          ventasPeriodoUsd: row.ventasPeriodoUsd,
          pedidosPeriodo: row.pedidosPeriodo,
          diasSinCompra: row.diasSinCompra,
          ultimoPedido: row.ultimoPedido,
        }));
      context.erp.topBalanceClients = baseClientRows
        .filter((row) => row.carteraTotalUsd > 0.005)
        .sort(
          (a, b) =>
            b.carteraTotalUsd - a.carteraTotalUsd ||
            b.carteraVencidaUsd - a.carteraVencidaUsd ||
            a.nombre.localeCompare(b.nombre, 'es'),
        )
        .slice(0, 8)
        .map((row) => ({
          codigo: row.codigo,
          nombre: row.nombre,
          zona: row.zona,
          ciudad: row.ciudad,
          estado: row.estado,
          vendedor: row.vendedor,
          carteraTotalUsd: row.carteraTotalUsd,
          carteraVencidaUsd: row.carteraVencidaUsd,
        }));
      context.erp.topClientsByUnits = baseClientRows
        .filter((row) => row.unidadesPeriodo > 0)
        .sort(
          (a, b) =>
            b.unidadesPeriodo - a.unidadesPeriodo ||
            b.ventasPeriodoUsd - a.ventasPeriodoUsd ||
            a.nombre.localeCompare(b.nombre, 'es'),
        )
        .slice(0, 8)
        .map((row) => ({
          codigo: row.codigo,
          nombre: row.nombre,
          zona: row.zona,
          ciudad: row.ciudad,
          estado: row.estado,
          vendedor: row.vendedor,
          pedidosPeriodo: row.pedidosPeriodo,
          unidadesPeriodo: row.unidadesPeriodo,
          ventasPeriodoUsd: row.ventasPeriodoUsd,
        }));

      context.erp.topClientsByOrders = baseClientRows
        .filter((row) => row.pedidosPeriodo > 0)
        .sort(
          (a, b) =>
            b.pedidosPeriodo - a.pedidosPeriodo ||
            b.unidadesPeriodo - a.unidadesPeriodo ||
            b.ventasPeriodoUsd - a.ventasPeriodoUsd ||
            a.nombre.localeCompare(b.nombre, 'es'),
        )
        .slice(0, 8)
        .map((row) => ({
          codigo: row.codigo,
          nombre: row.nombre,
          zona: row.zona,
          vendedor: row.vendedor,
          pedidosPeriodo: row.pedidosPeriodo,
          unidadesPeriodo: row.unidadesPeriodo,
          ventasPeriodoUsd: row.ventasPeriodoUsd,
        }));
      context.erp.lowestPurchaseClients = baseClientRows
        .filter((row) => row.activo)
        .sort(
          (a, b) =>
            a.pedidosPeriodo - b.pedidosPeriodo ||
            a.unidadesPeriodo - b.unidadesPeriodo ||
            a.ventasPeriodoUsd - b.ventasPeriodoUsd ||
            a.nombre.localeCompare(b.nombre, 'es'),
        )
        .slice(0, 8)
        .map((row) => ({
          codigo: row.codigo,
          nombre: row.nombre,
          zona: row.zona,
          activo: row.activo,
          pedidosPeriodo: row.pedidosPeriodo,
          unidadesPeriodo: row.unidadesPeriodo,
          ventasPeriodoUsd: row.ventasPeriodoUsd,
          ultimoPedido: row.ultimoPedido,
          diasSinCompra: row.diasSinCompra,
        }));
      context.erp.topCreditLimitClients = baseClientRows
        .slice()
        .sort(
          (a, b) =>
            b.creditoLimiteUsd - a.creditoLimiteUsd ||
            b.ventasPeriodoUsd - a.ventasPeriodoUsd ||
            a.nombre.localeCompare(b.nombre, 'es'),
        )
        .slice(0, 8)
        .map((row) => ({
          codigo: row.codigo,
          nombre: row.nombre,
          zona: row.zona,
          activo: row.activo,
          creditoLimiteUsd: row.creditoLimiteUsd,
          carteraTotalUsd: row.carteraTotalUsd,
          carteraVencidaUsd: row.carteraVencidaUsd,
        }));
      context.erp.lowestBalanceClients = baseClientRows
        .filter((row) => row.carteraTotalUsd > 0.005)
        .sort(
          (a, b) =>
            a.carteraTotalUsd - b.carteraTotalUsd ||
            a.carteraVencidaUsd - b.carteraVencidaUsd ||
            a.nombre.localeCompare(b.nombre, 'es'),
        )
        .slice(0, 8)
        .map((row) => ({
          codigo: row.codigo,
          nombre: row.nombre,
          zona: row.zona,
          carteraTotalUsd: row.carteraTotalUsd,
          carteraVencidaUsd: row.carteraVencidaUsd,
          activo: row.activo,
        }));

      if (tokens.length > 0) {
        const matchedClients = snapshot.cuentas
          .filter((account) => matchesText(`${account.codigo} ${account.nombre}`))
          .slice(0, 3)
          .map((account) => {
            const accountOrders = validOrders.filter((order) => order.codigo_cliente === account.codigo);
            const allValidOrders = snapshot.pedidos
              .filter((order) => order.estado.toLowerCase() !== 'anulado' && order.codigo_cliente === account.codigo)
              .sort((a, b) => b.fecha.localeCompare(a.fecha));
            const lastOrder = allValidOrders[0]?.fecha ?? null;
            const openReceivables = snapshot.cuentas_por_cobrar.filter(
              (item) => item.codigo_cliente === account.codigo && item.saldo_usd > 0.005,
            );
            const clientProductMap = new Map<string, { sku: string; producto: string; unidades: number; ingresosUsd: number }>();
            for (const order of accountOrders) {
              for (const line of order.lineas) {
                const entry =
                  clientProductMap.get(line.sku) ?? { sku: line.sku, producto: line.producto, unidades: 0, ingresosUsd: 0 };
                entry.unidades += line.cantidad;
                entry.ingresosUsd = round2(entry.ingresosUsd + line.total_usd);
                clientProductMap.set(line.sku, entry);
              }
            }
            const topProducts = [...clientProductMap.values()]
              .sort((a, b) => b.unidades - a.unidades || b.ingresosUsd - a.ingresosUsd || a.producto.localeCompare(b.producto, 'es'))
              .slice(0, 4);
            return {
              codigo: account.codigo,
              nombre: account.nombre,
              zona: account.zona,
              vendedor: account.vendedor_nombre,
              activo: account.activo,
              creditoLimiteUsd: account.credito_limite_usd,
              ventasPeriodoUsd: round2(accountOrders.reduce((sum, order) => sum + order.total_usd, 0)),
              pedidosPeriodo: accountOrders.length,
              ticketPromedioUsd: accountOrders.length
                ? round2(accountOrders.reduce((sum, order) => sum + order.total_usd, 0) / accountOrders.length)
                : 0,
              ultimoPedido: lastOrder,
              diasSinCompra: lastOrder ? daysBetweenLocal(lastOrder, today) : null,
              carteraTotalUsd: round2(openReceivables.reduce((sum, item) => sum + item.saldo_usd, 0)),
              carteraVencidaUsd: round2(
                openReceivables
                  .filter((item) => item.fecha_vencimiento < today)
                  .reduce((sum, item) => sum + item.saldo_usd, 0),
              ),
              topProducts,
            };
          });
        const matchedProducts = snapshot.productos
          .filter((product) => matchesText(`${product.sku} ${product.nombre}`))
          .slice(0, 3)
          .map((product) => {
            const lots = snapshot.inventario.filter((item) => item.sku === product.sku);
            const disponible = lots.reduce((sum, item) => sum + Math.max(0, item.cantidad - item.reservado), 0);
            const salesLines = validOrders.flatMap((order) =>
              order.lineas.filter((line) => line.sku === product.sku),
            );
            return {
              sku: product.sku,
              nombre: product.nombre,
              categoria: product.categoria,
              precioUsd: product.precio_usd,
              disponible,
              stockMinimo: product.stock_minimo,
              stockBajo: product.stock_minimo > 0 ? disponible <= product.stock_minimo : false,
              ventasUnidadesPeriodo: salesLines.reduce((sum, line) => sum + line.cantidad, 0),
              ventasUsdPeriodo: round2(salesLines.reduce((sum, line) => sum + line.total_usd, 0)),
            };
          });
        context.erp.matchedClients = matchedClients.length ? matchedClients : undefined;
        context.erp.matchedProducts = matchedProducts.length ? matchedProducts : undefined;
      }

      if (detectedLocations.length) {
        context.erp.locationClients = detectedLocations.map((location) => {
          const estadoNorm = normalize(location.estado);
          const ciudadNorm = location.ciudad ? normalize(location.ciudad) : null;
          const accounts = snapshot.cuentas.filter(
            (account) =>
              normalize(account.estado) === estadoNorm &&
              (ciudadNorm === null || normalize(account.ciudad) === ciudadNorm),
          );
          const rows = baseClientRows.filter(
            (row) =>
              normalize(row.estado) === estadoNorm &&
              (ciudadNorm === null || normalize(row.ciudad) === ciudadNorm),
          );
          const topClientes = rows
            .slice()
            .sort(
              (a, b) =>
                b.ventasPeriodoUsd - a.ventasPeriodoUsd ||
                b.pedidosPeriodo - a.pedidosPeriodo ||
                a.nombre.localeCompare(b.nombre, 'es'),
            )
            .slice(0, 5);
          const accountCodes = new Set(accounts.map((account) => account.codigo));
          const productMap = new Map<string, { sku: string; producto: string; unidades: number; ingresosUsd: number }>();
          for (const order of validOrders) {
            if (!accountCodes.has(order.codigo_cliente)) continue;
            for (const line of order.lineas) {
              const entry =
                productMap.get(line.sku) ?? { sku: line.sku, producto: line.producto, unidades: 0, ingresosUsd: 0 };
              entry.unidades += line.cantidad;
              entry.ingresosUsd = round2(entry.ingresosUsd + line.total_usd);
              productMap.set(line.sku, entry);
            }
          }
          const topProductos = [...productMap.values()]
            .sort((a, b) => b.unidades - a.unidades || b.ingresosUsd - a.ingresosUsd)
            .slice(0, 5);
          const sellerMap = new Map<string, { vendedor: string; ventasUsd: number; pedidos: number; clients: Set<string> }>();
          for (const order of validOrders) {
            if (!accountCodes.has(order.codigo_cliente)) continue;
            const account = snapshot.cuentas.find((item) => item.codigo === order.codigo_cliente);
            const vendedor = account?.vendedor_nombre?.trim() || 'Sin vendedor';
            const seller = sellerMap.get(vendedor) ?? { vendedor, ventasUsd: 0, pedidos: 0, clients: new Set<string>() };
            seller.ventasUsd += order.total_usd;
            seller.pedidos += 1;
            seller.clients.add(order.codigo_cliente);
            sellerMap.set(vendedor, seller);
          }
          const topVendedores = [...sellerMap.values()]
            .map((seller) => ({
              vendedor: seller.vendedor,
              ventasUsd: round2(seller.ventasUsd),
              pedidos: seller.pedidos,
              farmaciasActivas: seller.clients.size,
            }))
            .sort((a, b) => b.ventasUsd - a.ventasUsd || b.pedidos - a.pedidos || a.vendedor.localeCompare(b.vendedor, 'es'))
            .slice(0, 5);
          return {
            label: location.label,
            estado: location.estado,
            ciudad: location.ciudad,
            cuentas: accounts.length,
            cuentasActivas: accounts.filter((account) => account.activo).length,
            pedidosPeriodo: rows.reduce((sum, row) => sum + row.pedidosPeriodo, 0),
            unidadesPeriodo: rows.reduce((sum, row) => sum + row.unidadesPeriodo, 0),
            ventasPeriodoUsd: round2(rows.reduce((sum, row) => sum + row.ventasPeriodoUsd, 0)),
            topClientes,
            topProductos,
            topVendedores,
          };
        });
      }
    }
    if (marketContext && !(context.erp.matchedClients?.length ?? 0) && !(context.erp.matchedProducts?.length ?? 0)) {
      const entityStopWords = new Set([
        'farmacia', 'farmacias', 'drogueria', 'droguerias', 'botica', 'boticas', 'cliente', 'clientes',
        'producto', 'productos', 'venta', 'ventas', 'vende', 'venden', 'vendido', 'vendedor', 'vendedores',
        'cartera', 'vencida', 'vencido', 'credito', 'creditos', 'licencia', 'usuarios', 'usuario',
        'activo', 'activos', 'activa', 'activas', 'riesgo', 'movida', 'movido', 'movidas', 'movidos',
        'mejor', 'mejores', 'principal', 'principales', 'top', 'total', 'general', 'resumen', 'datos',
        'sabes', 'cuentame', 'hablame', 'dime', 'muestra', 'muestrame', 'informacion', 'sobre', 'para',
        'esta', 'estan', 'como', 'cual', 'cuales', 'quien', 'quienes', 'donde', 'cuando', 'cuanto', 'cuanta',
        'cuantos', 'cuantas', 'hay', 'tiene', 'tienen', 'tengo', 'tenemos', 'puedes', 'puede', 'ayuda',
        'hola', 'gracias', 'favor', 'por', 'que', 'con', 'sin', 'del', 'las', 'los', 'una', 'unos', 'unas',
        'sus', 'mis', 'mi', 'nuestra', 'nuestro', 'nuestras', 'nuestros', 'comercial', 'comerciales',
        'nacional', 'nacionales', 'venezuela', 'pais', 'mercado', 'directorio', 'analisis', 'analitica',
        'periodo', 'mes', 'meses', 'hoy', 'ayer', 'semana', 'ano', 'debe', 'deben', 'compra', 'compran',
        'vendi', 'telefono', 'direccion', 'contacto', 'email', 'correo', 'whatsapp', 'celular', 'numero',
        'queda', 'ubicada', 'ubicado', 'ubicacion', 'compara', 'comparar', 'comparacion', 'diferencia',
        'versus', 'contra', 'indica', 'indique', 'informacion', 'zona', 'zonas', 'estado', 'estados',
        'categoria', 'categorias', 'laboratorio', 'laboratorios', 'aging', 'antiguedad', 'inventario',
        'ticket', 'promedio', 'factura', 'facturas', 'pedido', 'pedidos', 'ranking', 'riesgo', 'cartera',
        'mas', 'menos', 'mayor', 'mayores', 'menor', 'menores', 'mejor', 'mejores', 'peor', 'peores',
        'primer', 'primeros', 'primera', 'primeras', 'ultimo', 'ultimos', 'ultima', 'ultimas',
        'estas', 'estos', 'esas', 'esos', 'aquel', 'aquella', 'aquellos', 'aquellas', 'entre', 'sobre',
        'solo', 'tambien', 'todo', 'todos', 'toda', 'todas', 'cada', 'otro', 'otros', 'otra', 'otras',
        'estoy', 'esta', 'estan', 'somos', 'tienen', 'tiene', 'tengo', 'tenemos', 'ser', 'son', 'fue',
        'sido', 'siendo', 'hacer', 'hace', 'hacen', 'puede', 'pueden', 'puedo', 'podemos', 'quiero',
      ]);
      const smallStopWords = new Set([
        'de', 'la', 'el', 'en', 'un', 'mi', 'tu', 'su', 'al', 'lo', 'es', 'ha', 'si', 'no', 'se', 'te',
        'me', 'le', 'va', 'ir', 'del', 'las', 'los', 'una', 'con', 'sin', 'por', 'que', 'como',
      ]);
      const locationWords = new Set(
        detectedLocations
          .flatMap((location) => [location.estado, location.ciudad ?? ''])
          .flatMap((value) => normalizeCatalogText(value).replace(/[^a-z0-9]+/g, ' ').trim().split(/\s+/))
          .filter(Boolean),
      );
      const extractEntityTokens = (text: string): string[] => [
        ...new Set(
          normalizeCatalogText(text)
            .replace(/[^a-z0-9]+/g, ' ')
            .trim()
            .split(/\s+/)
            .filter(
              (token) =>
                (token.length >= 3 || (token.length === 2 && !smallStopWords.has(token))) &&
                !entityStopWords.has(token) &&
                !locationWords.has(token),
            ),
        ),
      ];
      const allEntityTokens = extractEntityTokens(question);
      const rawParts = question
        .split(/\s+(?:y|e|vs\.?|versus|contra|comparado con|comparada con)\s+|[,;]/i)
        .map((part) => part.trim())
        .filter((part) => part.length >= 3 && extractEntityTokens(part).length > 0);
      const searchParts = rawParts.length > 1 ? rawParts : [question];
      const maxCandidates = searchParts.length > 1 ? 4 : 2;
      const normalizedEntityQuestion = normalizeCatalogText(question);
      const hasEntityProfilePattern =
        /como va|que sabes|informacion|telefono|direccion|contacto|email|correo|hablame|cuentame|quien es|donde queda|donde esta|ubicacion|compara|comparar| vs | versus | contra /.test(
          normalizedEntityQuestion,
        );
      const hasMetricIntent =
        /venta|vende|venden|vendido|vendida|zona|estado|categoria|laboratorio|aging|antiguedad|stock|inventario|producto|cliente|cartera|factura|pedido|ticket|riesgo|credito|licencia|usuario|cuantos|cuantas|cuanto|movida|movido|ranking|top|mejor|promedio|gasto|ingreso/.test(
          normalizedEntityQuestion,
        );
      const allowEntityLookup =
        hasEntityProfilePattern || (!hasMetricIntent && question.trim().split(/\s+/).filter(Boolean).length <= 6);
      const candidates: CatalogEntity[] = [];
      const seen = new Set<string>();
      if (!allowEntityLookup) {
        searchParts.length = 0;
      }
      for (const part of searchParts) {
        const entityTokens = extractEntityTokens(part);
        if (!entityTokens.length) continue;
        const rawWords = normalizeCatalogText(part).replace(/[^a-z0-9]+/g, ' ').trim().split(/\s+/);
        const typeHint = rawWords.find((word) =>
          ['farmacia', 'farmacias', 'drogueria', 'droguerias', 'botica', 'boticas', 'clinica', 'clinicas', 'hospital', 'laboratorio', 'distribuidor', 'distribuidora', 'centro'].includes(word),
        );
        const primaryQuery = typeHint ? `${typeHint.replace(/s$/, '')} ${entityTokens.join(' ')}` : entityTokens.join(' ');
        const queries = [
          ...new Set([primaryQuery, entityTokens.join(' '), ...entityTokens.slice().sort((a, b) => b.length - a.length)]),
        ];
        let addedForPart = 0;
        const perPartLimit = searchParts.length > 1 ? 1 : 2;
        for (const query of queries) {
          const response = await searchCatalog({ q: query, pageSize: 5, rank: true }).catch(() => null);
          for (const item of response?.items ?? []) {
            if (!item?.cod_sicm || seen.has(item.cod_sicm)) continue;
            seen.add(item.cod_sicm);
            candidates.push(item);
            addedForPart += 1;
            if (addedForPart >= perPartLimit || candidates.length >= maxCandidates) break;
          }
          if (addedForPart >= perPartLimit || candidates.length >= maxCandidates) break;
        }
        if (candidates.length >= maxCandidates) break;
      }
      if (candidates.length) {
        const entityScore = (entity: CatalogEntity): number => {
          const name = normalizeCatalogText(entity.razon_social);
          return allEntityTokens.reduce(
            (score, token) => score + (name.includes(token) ? token.length * token.length : 0),
            0,
          );
        };
        candidates.sort((a, b) => entityScore(b) - entityScore(a));
        const activity = await fetchMarketEntityActivity(candidates.map((item) => item.cod_sicm));
        marketContext.entities = candidates.map((entity) => ({
          codigo: entity.cod_sicm,
          nombre: entity.razon_social,
          tipo: entity.tipo ?? '',
          estado: entity.estado ?? '',
          ciudad: entity.ciudad ?? '',
          actividadDestino: activity.destino.get(entity.cod_sicm) ?? null,
          actividadOrigen: activity.origen.get(entity.cod_sicm) ?? null,
        }));
      }
    }
    try {
      const sellerToday = field.caracasToday();
      const sellerPeriod = sellerToday.slice(0, 7);
      const sellerCrmActor = { id: user.id, name: user.name, canViewAll: false };
      const sellerCrm = crm.getCrmData(sellerCrmActor, []);
      const sellerPending = sellerCrm.activities
        .filter((activity) => activity.status === 'pendiente')
        .sort((a, b) => a.dueAt.localeCompare(b.dueAt));
      const sellerPortfolio = await buildFieldPortfolio(user.id, user.name).catch(() => ({
        clients: [] as Array<{
          cod_entidad: string;
          razon_social: string;
          zone: string;
          lastVisitAt: string | null;
          lastOutcome: string | null;
          credit: { status: string; balanceUsd: number };
          openDeals: number;
          lastReasonLabel?: string;
        }>,
      }));
      const sellerRoutesToday = field.listRoutesForOwner(user.id, sellerToday, sellerToday);
      const sellerRouteRaw = sellerRoutesToday[0] ?? null;
      const sellerRouteStops = sellerRouteRaw
        ? sellerRouteRaw.stops.slice().sort((a, b) => a.order - b.order)
        : [];
      const sellerRisk = sellerPortfolio.clients
        .map((client) => {
          const days = client.lastVisitAt
            ? Math.floor((Date.now() - Date.parse(client.lastVisitAt)) / 86_400_000)
            : null;
          const creditRisk =
            client.credit.status === 'vencido' ||
            client.credit.status === 'excedido' ||
            client.credit.status === 'por_vencer';
          const reasons: string[] = [];
          if (client.credit.status === 'vencido' || client.credit.status === 'excedido') reasons.push('cartera vencida/excedida');
          else if (client.credit.status === 'por_vencer') reasons.push('crédito por vencer');
          if (days === null) reasons.push('sin visitas registradas');
          else if (days >= 21) reasons.push(`${days} días sin visita`);
          if (client.openDeals > 0) reasons.push(`${client.openDeals} oportunidad(es) abierta(s)`);
          const priority =
            (days === null ? 120 : Math.min(180, days)) +
            (client.credit.status === 'vencido' || client.credit.status === 'excedido' ? 50 : creditRisk ? 25 : 0) +
            Math.min(30, client.openDeals * 10);
          return {
            name: client.razon_social,
            zone: client.zone,
            daysSinceVisit: days,
            creditStatus: client.credit.status,
            creditBalanceUsd: client.credit.balanceUsd,
            reason: reasons.join(' · ') || 'Visita de seguimiento',
            priority,
          };
        })
        .filter(
          (client) =>
            client.daysSinceVisit === null ||
            client.daysSinceVisit >= 21 ||
            ['vencido', 'excedido', 'por_vencer'].includes(client.creditStatus),
        )
        .sort((a, b) => b.priority - a.priority || a.name.localeCompare(b.name, 'es'))
        .slice(0, 10)
        .map(({ priority: _priority, ...rest }) => rest);
      const sellerPerf = buildSalesPerformance(sellerPeriod, tenantId, user.id, false).rows[0] ?? null;
      const sellerVisits = field
        .listVisitsForOwner(user.id)
        .filter((visit) => monthKeyInCaracas(visit.checkin.at) === sellerPeriod);
      const sellerPayments = field
        .listPaymentsForOwner(user.id)
        .filter((payment) => monthKeyInCaracas(payment.collectedAt) === sellerPeriod);
      const sellerCartEnabled = tenants.getTenantFeatures(tenantId).cartEnabled;
      context.seller = {
        name: user.name,
        roleName: user.roleName,
        today: sellerToday,
        activities: {
          pending: sellerPending.length,
          overdue: sellerPending.filter((activity) => dayKeyInCaracas(activity.dueAt) < sellerToday).length,
          today: sellerPending.filter((activity) => dayKeyInCaracas(activity.dueAt) === sellerToday).length,
          upcoming: sellerPending.slice(0, 8).map((activity) => ({
            title: activity.title,
            type: activity.type,
            dueAt: activity.dueAt,
            status: activity.status,
            empresaNombre: lookupCodesSync([activity.cod_entidad])[0]?.razon_social,
            notes: activity.notes,
          })),
        },
        route: sellerRouteRaw
          ? {
              title: sellerRouteRaw.title,
              date: sellerRouteRaw.date,
              zone: sellerRouteRaw.zone,
              totalStops: sellerRouteStops.length,
              visitedStops: sellerRouteStops.filter((stop) => stop.status === 'visitado').length,
              pendingStops: sellerRouteStops
                .filter((stop) => stop.status !== 'visitado')
                .slice(0, 8)
                .map((stop) => ({ name: stop.name, address: stop.address, zone: stop.zone })),
            }
          : null,
        clients: { total: sellerPortfolio.clients.length, atRisk: sellerRisk },
        month: {
          visits: sellerVisits.length,
          effectiveVisits: sellerVisits.filter((visit) => visit.outcome === 'efectiva').length,
          paymentsCount: sellerPayments.length,
          paymentsUsd: Math.round(sellerPayments.reduce((sum, payment) => sum + payment.totalUsd, 0) * 100) / 100,
          pipelineOpenUsd: Math.round(
            sellerCrm.deals
              .filter((deal) => deal.ownerId === user.id && deal.stage !== 'ganado' && deal.stage !== 'perdido')
              .reduce((sum, deal) => sum + deal.amount, 0) * 100,
          ) / 100,
          openDeals: sellerCrm.deals.filter(
            (deal) => deal.ownerId === user.id && deal.stage !== 'ganado' && deal.stage !== 'perdido',
          ).length,
        },
        goal: sellerPerf
          ? {
              period: sellerPerf.period,
              salesTargetUsd: sellerPerf.salesTargetUsd,
              salesActualUsd: sellerPerf.salesActualUsd,
              progressPct: sellerPerf.progressPct,
              baseLabel: sellerPerf.baseLabel,
              commissionPct: sellerPerf.commissionPct,
              commissionEstimateUsd: sellerPerf.commissionEstimateUsd,
              collectionTargetUsd: sellerPerf.collectionTargetUsd,
              collectionActualUsd: sellerPerf.collectionActualUsd,
            }
          : null,
        ...(sellerCartEnabled
          ? {
              orders: (() => {
                const docs = sales.listDocuments({ id: user.id, name: user.name, canManageAll: false });
                return {
                  quotesOpen: docs.filter((doc) => doc.type === 'quote' && (doc.status === 'draft' || doc.status === 'sent')).length,
                  ordersOpen: docs.filter(
                    (doc) =>
                      doc.type === 'order' &&
                      (doc.status === 'draft' || doc.status === 'sent' || doc.status === 'confirmed'),
                  ).length,
                  recent: docs.slice(0, 5).map((doc) => ({
                    number: doc.number,
                    type: doc.type,
                    status: doc.status,
                    clientName: doc.clientName,
                    date: doc.date,
                    totalUsd: doc.totalUsd,
                  })),
                };
              })(),
            }
          : {}),
      };
    } catch (error) {
      console.warn('[ai] no se pudo construir el contexto del vendedor:', (error as Error).message);
    }
    return { context, canSeeErp };
  }

  router.get('/ai/status', canUseAi, (req, res) => {
    res.json(ai.getAiStatus(req.user!.tenantId, req.user!.id));
  });

  router.get('/ai/history', canUseAi, (req, res) => {
    res.json({ messages: aiHistory.getAiHistory(req.user!.tenantId, req.user!.id) });
  });

  router.delete('/ai/history', canUseAi, (req, res) => {
    aiHistory.clearAiHistory(req.user!.tenantId, req.user!.id);
    res.json({ ok: true });
  });

  const canViewAiUsage = auth.requireAnyPermission(['admin.integrations.view', 'admin.integrations.manage', 'admin.credits.view']);

  router.get('/admin/ai/usage', canViewAiUsage, (req, res) => {
    const tenantId = selectedTenantId(req);
    const users = auth.listUsers(tenantId).map((user) => ({ id: user.id, name: user.name, email: user.email }));
    res.json({ ...ai.getAiUsageReport(tenantId, users), tenant: tenants.getTenant(tenantId) });
  });

  router.post(
    '/ai/chat',
    canUseAi,
    rateLimit('ai-chat', 20, 600, 'consultas al asistente IA'),
    ah(async (req, res) => {
      const { context, canSeeErp } = await buildAiContext(req, req.body?.question, req.body?.history);
      const result = await ai.chatWithAi({
        tenantId: req.user!.tenantId,
        userId: req.user!.id,
        question: req.body?.question,
        history: req.body?.history,
        context,
        canSeeErp,
      });
      const questionText = typeof req.body?.question === 'string' ? req.body.question.trim() : '';
      if (questionText) {
        aiHistory.appendAiExchange({
          tenantId: req.user!.tenantId,
          userId: req.user!.id,
          question: questionText,
          answer: result.answer,
          provider: result.provider,
          model: result.model,
        });
      }
      res.json(result);
    }),
  );

  /* -------------------------- CRM de ventas ----------------------- */

  const canCrmView = auth.requireAnyPermission(['crm.view', 'crm.manage']);
  const canCrmManage = auth.requirePermission('crm.manage');

  function crmActor(req: Request): crm.CrmActor {
    return {
      id: req.user!.id,
      name: req.user!.name,
      canViewAll: req.user!.permissions.includes('crm.view_all'),
    };
  }

  function crmOwners(tenantId: string): crm.OwnerOption[] {
    return auth
      .listUsers(tenantId)
      .filter((user) => user.active)
      .map((user) => ({ id: user.id, name: user.name, roleName: user.roleName }));
  }

  function companySummary(cod: string) {
    const entity = lookupCodesSync([cod])[0];
    return {
      cod_entidad: cod,
      razon_social: entity?.razon_social ?? `Entidad #${cod}`,
      tipo: entity?.tipo ?? null,
      estado: entity?.estado ?? null,
      ciudad: entity?.ciudad ?? null,
    };
  }

  function enrichDeal(deal: crm.Deal) {
    return { ...deal, empresa: companySummary(deal.cod_entidad) };
  }

  function enrichActivity(activity: crm.Activity) {
    return { ...activity, empresa: companySummary(activity.cod_entidad) };
  }

  router.get(
    '/crm/data',
    canCrmView,
    ah(async (req, res) => {
      await ensureCatalog().catch(() => null);
      const data = crm.getCrmData(crmActor(req), crmOwners(req.user!.tenantId));
      res.json({
        ...data,
        deals: data.deals.map((deal) => enrichDeal(deal)),
        activities: data.activities.map((activity) => enrichActivity(activity)),
      });
    }),
  );

  router.get('/crm/summary', canCrmView, (req, res) => {
    const summary = crm.getCrmSummary(crmActor(req));
    res.json({
      ...summary,
      next: summary.next
        ? { ...summary.next, empresa_nombre: companySummary(summary.next.cod_entidad).razon_social }
        : null,
    });
  });

  router.post(
    '/crm/deals',
    canCrmManage,
    ah(async (req, res) => {
      const cod = String(req.body?.cod_entidad ?? '').trim();
      if (!cod) throw new workspace.HttpError(422, 'Selecciona una empresa.');
      const [entity] = await lookupCodes([cod]);
      if (!entity) throw new workspace.HttpError(422, 'La empresa no existe en el catálogo.');
      const deal = crm.createDeal(req.body ?? {}, crmActor(req), crmOwners(req.user!.tenantId), entity.razon_social);
      auth.recordAudit(req.user!, 'crm.deal_create', `Oportunidad «${deal.title}» para #${cod}`);
      res.status(201).json({ deal: enrichDeal(deal) });
    }),
  );

  router.patch(
    '/crm/deals/:id',
    canCrmManage,
    ah(async (req, res) => {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const deal = crm.updateDeal(String(req.params.id), body, crmActor(req), crmOwners(req.user!.tenantId));
      if (body.stage !== undefined) {
        auth.recordAudit(req.user!, 'crm.deal_stage', `«${deal.title}» → ${deal.stage}`);
      }
      res.json({ deal: enrichDeal(deal) });
    }),
  );

  router.delete('/crm/deals/:id', canCrmManage, (req, res) => {
    crm.deleteDeal(String(req.params.id), crmActor(req));
    auth.recordAudit(req.user!, 'crm.deal_delete', `Oportunidad ${String(req.params.id)} eliminada`);
    res.json({ ok: true });
  });

  router.post(
    '/crm/activities',
    canCrmManage,
    ah(async (req, res) => {
      const body = (req.body ?? {}) as Record<string, unknown>;
      if (body.cod_entidad) {
        const [entity] = await lookupCodes([String(body.cod_entidad)]);
        if (!entity) throw new workspace.HttpError(422, 'La empresa no existe en el catálogo.');
      }
      const activity = crm.createActivity(body, crmActor(req), crmOwners(req.user!.tenantId));
      await ensureCatalog().catch(() => null);
      res.status(201).json({ activity: enrichActivity(activity) });
    }),
  );

  router.patch(
    '/crm/activities/:id',
    canCrmManage,
    ah(async (req, res) => {
      const activity = crm.updateActivity(String(req.params.id), (req.body ?? {}) as Record<string, unknown>, crmActor(req), crmOwners(req.user!.tenantId));
      res.json({ activity: enrichActivity(activity) });
    }),
  );

  router.delete('/crm/activities/:id', canCrmManage, (req, res) => {
    crm.deleteActivity(String(req.params.id), crmActor(req));
    res.json({ ok: true });
  });

  /* --------------- Metas, rendimiento y timeline unificado -------- */

  const canViewCart = auth.requireAnyPermission(['crm.view', 'crm.manage', 'field.view', 'field.manage', 'field.supervise']);
  const canManageCart = auth.requireAnyPermission(['crm.manage', 'field.manage']);
  const canManageGoals = auth.requireAnyPermission(['crm.view_all', 'field.supervise']);
  const canUseSellerToday = auth.requireAnyPermission([
    'crm.view', 'crm.manage', 'field.view', 'field.manage', 'field.supervise',
  ]);

  function isCartEnabled(tenantId: string): boolean {
    return tenants.getTenantFeatures(tenantId).cartEnabled;
  }

  function requireCartEnabled(req: Request, _res: Response, next: NextFunction): void {
    if (!req.user || !isCartEnabled(req.user.tenantId)) {
      next(new workspace.HttpError(404, 'Ruta no encontrada.'));
      return;
    }
    next();
  }

  function cartSalesActor(req: Request): sales.SalesActor {
    return {
      id: req.user!.id,
      name: req.user!.name,
      canManageAll:
        req.user!.permissions.includes('crm.view_all') ||
        req.user!.permissions.includes('field.supervise'),
    };
  }

  function dayKeyInCaracas(iso: string): string {
    const date = new Date(iso);
    if (!Number.isFinite(date.getTime())) return '';
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Caracas',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(date);
  }

  function monthKeyInCaracas(iso: string): string {
    return dayKeyInCaracas(iso).slice(0, 7);
  }

  interface SalesPerformanceRow {
    sellerId: string;
    sellerName: string;
    roleName: string;
    period: string;
    salesTargetUsd: number;
    salesActualUsd: number;
    progressPct: number | null;
    collectionTargetUsd: number;
    collectionActualUsd: number;
    collectionProgressPct: number | null;
    commissionPct: number;
    bonusUsd: number;
    commissionEstimateUsd: number;
    bonusQualified: boolean;
    base: 'orders' | 'deals';
    baseLabel: string;
    wonDealsUsd: number;
    orderDocsUsd: number;
    openOrders: number;
    openQuotes: number;
    pipelineOpenUsd: number;
    openDeals: number;
    visitsMonth: number;
    paymentsMonthCount: number;
    rank: number;
    goalId: string | null;
    goalNotes: string;
  }

  function buildSalesPerformance(period: string, tenantId: string, viewerId: string, canViewAll: boolean) {
    const cartEnabled = isCartEnabled(tenantId);
    const crmAll = crm.getCrmData({ id: viewerId, name: 'Sistema', canViewAll: true }, []);
    const docs = cartEnabled
      ? sales.listDocuments({ id: viewerId, name: 'Sistema', canManageAll: true })
      : [];
    const payments = field.listAllPayments();
    const visits = field.listAllVisits();
    const goals = sales.listGoals(period);
    const sellers = auth
      .listUsers(tenantId)
      .filter((user) => user.active && user.roleId !== 'superadmin')
      .filter((user) => user.permissions.includes('field.manage') || user.permissions.includes('crm.manage'));
    const rows: SalesPerformanceRow[] = sellers.map((seller) => {
      const goal = goals.find((entry) => entry.sellerId === seller.id) ?? null;
      const wonDeals = crmAll.deals.filter(
        (deal) =>
          deal.ownerId === seller.id &&
          deal.stage === 'ganado' &&
          Boolean(deal.wonAt && monthKeyInCaracas(deal.wonAt) === period),
      );
      const wonDealsUsd = roundMoney(wonDeals.reduce((sum, deal) => sum + deal.amount, 0));
      const sellerDocs = docs.filter((doc) => doc.sellerId === seller.id);
      const orderDocs = sellerDocs.filter(
        (doc) =>
          doc.type === 'order' &&
          (doc.status === 'confirmed' || doc.status === 'fulfilled') &&
          doc.date.startsWith(period),
      );
      const orderDocsUsd = roundMoney(orderDocs.reduce((sum, doc) => sum + doc.totalUsd, 0));
      const base: 'orders' | 'deals' = cartEnabled && orderDocs.length > 0 ? 'orders' : 'deals';
      const salesActualUsd = base === 'orders' ? orderDocsUsd : wonDealsUsd;
      const salesTargetUsd = goal?.salesTargetUsd ?? 0;
      const collectionTargetUsd = goal?.collectionTargetUsd ?? 0;
      const sellerPayments = payments.filter(
        (payment) => payment.sellerId === seller.id && monthKeyInCaracas(payment.collectedAt) === period,
      );
      const collectionActualUsd = roundMoney(sellerPayments.reduce((sum, payment) => sum + payment.totalUsd, 0));
      const openDeals = crmAll.deals.filter(
        (deal) => deal.ownerId === seller.id && deal.stage !== 'ganado' && deal.stage !== 'perdido',
      );
      const openQuotes = sellerDocs.filter(
        (doc) => doc.type === 'quote' && (doc.status === 'draft' || doc.status === 'sent') && doc.date.startsWith(period),
      ).length;
      const openOrders = sellerDocs.filter(
        (doc) => doc.type === 'order' && (doc.status === 'draft' || doc.status === 'sent' || doc.status === 'confirmed'),
      ).length;
      const bonusQualified = Boolean(goal && salesTargetUsd > 0 && salesActualUsd >= salesTargetUsd);
      const commissionEstimateUsd = goal
        ? roundMoney((salesActualUsd * goal.commissionPct) / 100 + (bonusQualified ? goal.bonusUsd : 0))
        : 0;
      return {
        sellerId: seller.id,
        sellerName: seller.name,
        roleName: seller.roleName,
        period,
        salesTargetUsd,
        salesActualUsd,
        progressPct: salesTargetUsd > 0 ? Math.round((salesActualUsd / salesTargetUsd) * 1000) / 10 : null,
        collectionTargetUsd,
        collectionActualUsd,
        collectionProgressPct:
          collectionTargetUsd > 0 ? Math.round((collectionActualUsd / collectionTargetUsd) * 1000) / 10 : null,
        commissionPct: goal?.commissionPct ?? 0,
        bonusUsd: goal?.bonusUsd ?? 0,
        commissionEstimateUsd,
        bonusQualified,
        base,
        baseLabel: base === 'orders' ? 'Pedidos locales' : 'Oportunidades ganadas',
        wonDealsUsd,
        orderDocsUsd,
        openOrders,
        openQuotes,
        pipelineOpenUsd: roundMoney(openDeals.reduce((sum, deal) => sum + deal.amount, 0)),
        openDeals: openDeals.length,
        visitsMonth: visits.filter(
          (visit) => visit.sellerId === seller.id && monthKeyInCaracas(visit.checkin.at) === period,
        ).length,
        paymentsMonthCount: sellerPayments.length,
        rank: 0,
        goalId: goal?.id ?? null,
        goalNotes: goal?.notes ?? '',
      };
    });
    rows.sort((a, b) => b.salesActualUsd - a.salesActualUsd || (b.progressPct ?? 0) - (a.progressPct ?? 0) || a.sellerName.localeCompare(b.sellerName, 'es'));
    rows.forEach((row, index) => {
      row.rank = index + 1;
    });
    const visible = canViewAll ? rows : rows.filter((row) => row.sellerId === viewerId);
    return { period, cartEnabled, rows: visible };
  }

  router.get('/crm/performance', canCrmView, (req, res) => {
    const periodRaw = typeof req.query.period === 'string' ? req.query.period.trim() : '';
    const period = /^\d{4}-(0[1-9]|1[0-2])$/.test(periodRaw) ? periodRaw : field.caracasToday().slice(0, 7);
    const actor = crmActor(req);
    res.json(buildSalesPerformance(period, req.user!.tenantId, req.user!.id, actor.canViewAll));
  });

  router.get('/crm/goals', canCrmView, (req, res) => {
    const period = typeof req.query.period === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(req.query.period) ? req.query.period : undefined;
    const actor = crmActor(req);
    const goals = sales.listGoals(period).filter((goal) => actor.canViewAll || goal.sellerId === actor.id);
    res.json({ goals, owners: crmOwners(req.user!.tenantId) });
  });

  router.put('/crm/goals', canManageGoals, (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const sellerId = String(body.sellerId ?? '').trim();
    const seller = auth.listUsers(req.user!.tenantId).find((user) => user.id === sellerId && user.active);
    if (!seller) throw new workspace.HttpError(422, 'El vendedor seleccionado no existe o está inactivo.');
    const goal = sales.upsertGoal({ ...body, sellerId: seller.id, sellerName: seller.name }, req.user!);
    auth.recordAudit(
      req.user!,
      'crm.goal_save',
      `Meta ${goal.period} para ${seller.name}: ventas USD ${goal.salesTargetUsd}, comisión ${goal.commissionPct}%`,
    );
    res.json({ goal });
  });

  router.delete('/crm/goals/:id', canManageGoals, (req, res) => {
    sales.deleteGoal(String(req.params.id));
    auth.recordAudit(req.user!, 'crm.goal_delete', `Meta ${String(req.params.id)} eliminada`);
    res.json({ ok: true });
  });

  router.get(
    '/crm/timeline',
    canCrmView,
    ah(async (req, res) => {
      await ensureCatalog().catch(() => null);
      const cod = String(req.query.cod ?? '').trim();
      if (!cod) throw new workspace.HttpError(422, 'Indica la empresa para consultar el historial.');
      const actor = crmActor(req);
      const tenantId = req.user!.tenantId;
      const cartEnabled = isCartEnabled(tenantId);
      const events: Array<Record<string, unknown>> = [];
      const crmData = crm.getCrmData(actor, crmOwners(tenantId));
      for (const deal of crmData.deals.filter((item) => item.cod_entidad === cod)) {
        events.push({
          id: `deal-${deal.id}`,
          type: 'deal',
          at: deal.updatedAt,
          title: `Oportunidad: ${deal.title}`,
          detail: `Etapa ${deal.stage} · USD ${deal.amount.toFixed(2)}${deal.lostReason ? ` · Motivo: ${deal.lostReason}` : ''}`,
          link: '/crm?tab=pipeline',
          meta: { stage: deal.stage, amount: deal.amount, ownerName: deal.ownerName },
        });
      }
      for (const activity of crmData.activities.filter((item) => item.cod_entidad === cod)) {
        events.push({
          id: `activity-${activity.id}`,
          type: 'activity',
          at: activity.completedAt || activity.dueAt,
          title: `${activity.type === 'visita' ? 'Actividad' : activity.type}: ${activity.title}`,
          detail: `Estado ${activity.status}${activity.outcome ? ` · ${activity.outcome}` : ''}${activity.notes ? ` · ${activity.notes}` : ''}`,
          link: '/crm?tab=actividades',
          meta: { status: activity.status, activityType: activity.type, ownerName: activity.ownerName, source: activity.source ?? 'crm' },
        });
      }
      const fieldVisits = field
        .listAllVisits()
        .filter((visit) => visit.cod_entidad === cod && (actor.canViewAll || visit.sellerId === actor.id));
      for (const visit of fieldVisits.slice(0, 60)) {
        events.push({
          id: `visit-${visit.id}`,
          type: 'visit',
          at: visit.checkin.at,
          title: `Visita de campo · ${visit.outcome === 'efectiva' ? 'Efectiva' : 'Sin gestión'}`,
          detail: `${visit.reasonLabel}${visit.nextStep ? ` · Próximo paso: ${visit.nextStep}` : ''}${visit.geofenceAlert ? ' · Alerta de geocerca' : ''}${visit.supervisorComment ? ` · Comentario: ${visit.supervisorComment}` : ''}`,
          link: '/campo',
          meta: { sellerName: visit.sellerName, geofenceAlert: visit.geofenceAlert, visitId: visit.id, notes: visit.notes },
        });
      }
      const fieldPayments = field
        .listAllPayments()
        .filter((payment) => payment.cod_entidad === cod && (actor.canViewAll || payment.sellerId === actor.id));
      for (const payment of fieldPayments.slice(0, 60)) {
        events.push({
          id: `payment-${payment.id}`,
          type: 'payment',
          at: payment.collectedAt,
          title: `Cobro de campo · USD ${payment.totalUsd.toFixed(2)}`,
          detail: `${payment.method}${payment.reference ? ` · Ref. ${payment.reference}` : ''} · ${payment.sellerName}`,
          link: '/campo',
          meta: { amountUsd: payment.totalUsd, method: payment.method, sellerName: payment.sellerName },
        });
      }
      if (cartEnabled) {
        const docs = sales
          .listDocuments({ id: actor.id, name: actor.name, canManageAll: actor.canViewAll })
          .filter((doc) => doc.clientCod === cod);
        for (const doc of docs.slice(0, 80)) {
          events.push({
            id: `doc-${doc.id}`,
            type: doc.type === 'quote' ? 'quote' : 'order',
            at: doc.date,
            title: `${doc.type === 'quote' ? 'Cotización' : 'Pedido'} local ${doc.number} · USD ${doc.totalUsd.toFixed(2)}`,
            detail: `Estado ${doc.status} · ${doc.lines.length} línea(s) · ${doc.sellerName}`,
            link: '/pedidos',
            meta: { docId: doc.id, status: doc.status, totalUsd: doc.totalUsd, number: doc.number },
          });
        }
      }
      if (actor.canViewAll && erp.getStatus(tenantId).settings.source === 'erp') {
        const snapshot = erp.getSnapshot(tenantId);
        const accountCodes = new Set(
          snapshot.cuentas.filter((account) => account.cod_entidad === cod).map((account) => account.codigo),
        );
        if (accountCodes.size) {
          for (const order of snapshot.pedidos.filter((item) => accountCodes.has(item.codigo_cliente)).slice(0, 50)) {
            events.push({
              id: `erp-order-${order.id}`,
              type: 'erp_order',
              at: order.fecha,
              title: `Pedido ERP ${order.numero} · USD ${order.total_usd.toFixed(2)}`,
              detail: `Estado ${order.estado} · ${order.lineas.length} línea(s) · solo lectura`,
              link: '/gerencia',
              meta: { estado: order.estado, totalUsd: order.total_usd },
            });
          }
          for (const invoice of snapshot.cuentas_por_cobrar.filter((item) => accountCodes.has(item.codigo_cliente)).slice(0, 50)) {
            events.push({
              id: `erp-invoice-${invoice.id}`,
              type: 'erp_invoice',
              at: invoice.fecha_emision,
              title: `Factura ERP ${invoice.numero_factura} · saldo USD ${invoice.saldo_usd.toFixed(2)}`,
              detail: `Vence ${invoice.fecha_vencimiento} · monto USD ${invoice.monto_usd.toFixed(2)} · solo lectura`,
              link: '/gerencia',
              meta: { saldoUsd: invoice.saldo_usd, vencimiento: invoice.fecha_vencimiento },
            });
          }
          for (const payment of snapshot.cobros.filter((item) => accountCodes.has(item.codigo_cliente)).slice(0, 50)) {
            events.push({
              id: `erp-payment-${payment.id}`,
              type: 'erp_payment',
              at: payment.fecha,
              title: `Cobro ERP USD ${payment.monto_usd.toFixed(2)}`,
              detail: `${payment.metodo}${payment.referencia ? ` · Ref. ${payment.referencia}` : ''} · solo lectura`,
              link: '/gerencia',
              meta: { montoUsd: payment.monto_usd, metodo: payment.metodo },
            });
          }
        }
      }
      events.sort((a, b) => String(b.at ?? '').localeCompare(String(a.at ?? '')));
      res.json({
        cod_entidad: cod,
        empresa: companySummary(cod),
        events: events.slice(0, 120),
      });
    }),
  );

  /* --------------- Carrito local opcional: cotizaciones/pedidos --- */

  router.get('/sales/documents', requireCartEnabled, canViewCart, (req, res) => {
    const filters = {
      type: typeof req.query.type === 'string' ? req.query.type : undefined,
      status: typeof req.query.status === 'string' ? req.query.status : undefined,
      from: typeof req.query.from === 'string' ? req.query.from : undefined,
      to: typeof req.query.to === 'string' ? req.query.to : undefined,
      search: typeof req.query.search === 'string' ? req.query.search : undefined,
    };
    const documents = sales.listDocuments(cartSalesActor(req), filters);
    res.json({
      documents,
      inventory: field.getInventory(),
      organizationName: tenants.getTenant(req.user!.tenantId)?.name ?? 'Organización',
    });
  });

  router.get('/sales/documents/:id', requireCartEnabled, canViewCart, (req, res) => {
    const document = sales.getDocument(String(req.params.id), cartSalesActor(req));
    res.json({ document });
  });

  router.post('/sales/documents', requireCartEnabled, canManageCart, (req, res) => {
    const input = (req.body ?? {}) as Record<string, unknown>;
    const result = sales.createDocument({ ...input, source: input.source ?? 'manual' }, cartSalesActor(req));
    if (!result.duplicate) {
      auth.recordAudit(
        req.user!,
        'sales.document_create',
        `${result.document.type === 'quote' ? 'Cotización' : 'Pedido'} local ${result.document.number} · ${result.document.clientName} · USD ${result.document.totalUsd}`,
      );
    }
    res.status(result.duplicate ? 200 : 201).json(result);
  });

  router.patch('/sales/documents/:id', requireCartEnabled, canManageCart, (req, res) => {
    const before = sales.getDocument(String(req.params.id), cartSalesActor(req));
    const previousStatus = before.status;
    const document = sales.updateDocument(String(req.params.id), (req.body ?? {}) as Record<string, unknown>, cartSalesActor(req));
    if (document.status !== previousStatus) {
      auth.recordAudit(
        req.user!,
        'sales.document_status',
        `${document.number} (${document.clientName}): ${previousStatus} → ${document.status}`,
      );
      if (document.sellerId !== req.user!.id) {
        notifications.createNotification({
          tenantId: req.user!.tenantId,
          userId: document.sellerId,
          title: `${document.type === 'quote' ? 'Cotización' : 'Pedido'} ${document.number} actualizado`,
          message: `${req.user!.name} cambió el estado a ${document.status}.`,
          kind: document.status === 'cancelled' ? 'warning' : document.status === 'confirmed' || document.status === 'fulfilled' ? 'success' : 'info',
          link: '/pedidos',
        });
      }
    }
    res.json({ document });
  });

  /* --------------- Mi día del vendedor (datos propios) ------------ */

  router.get(
    '/seller/today',
    canUseSellerToday,
    ah(async (req, res) => {
      await ensureCatalog().catch(() => null);
      const tenantId = req.user!.tenantId;
      const user = req.user!;
      const today = field.caracasToday();
      const period = today.slice(0, 7);
      const actor = { id: user.id, name: user.name, canViewAll: false };
      const crmData = crm.getCrmData(actor, []);
      const pending = crmData.activities
        .filter((activity) => activity.status === 'pendiente')
        .sort((a, b) => a.dueAt.localeCompare(b.dueAt));
      const todayKey = today;
      const todayActivities = pending.filter((activity) => dayKeyInCaracas(activity.dueAt) === todayKey);
      const overdueActivities = pending.filter((activity) => dayKeyInCaracas(activity.dueAt) < todayKey);
      const upcoming = pending.slice(0, 12).map((activity) => ({
        ...activity,
        empresa: companySummary(activity.cod_entidad),
      }));
      const portfolio = await buildFieldPortfolio(user.id, user.name);
      const routes = field.listRoutesForOwner(user.id);
      const todayRoutes = routes.filter((route) => route.date === today);
      const todayRoute = todayRoutes[0] ?? null;
      const routeStops = todayRoute ? todayRoute.stops.slice().sort((a, b) => a.order - b.order) : [];
      const visitedStops = routeStops.filter((stop) => stop.status === 'visitado').length;
      const routeSummary = todayRoute
        ? {
            id: todayRoute.id,
            title: todayRoute.title,
            date: todayRoute.date,
            zone: todayRoute.zone,
            totalStops: routeStops.length,
            visitedStops,
            pendingStops: routeStops
              .filter((stop) => stop.status !== 'visitado')
              .slice(0, 8)
              .map((stop) => ({ id: stop.id, name: stop.name, address: stop.address, zone: stop.zone, cod_entidad: stop.cod_entidad })),
          }
        : null;
      const riskClients = portfolio.clients
        .map((client) => {
          const days = client.lastVisitAt
            ? Math.floor((Date.now() - Date.parse(client.lastVisitAt)) / 86_400_000)
            : null;
          const creditRisk =
            client.credit.status === 'vencido' ||
            client.credit.status === 'excedido' ||
            client.credit.status === 'por_vencer';
          const priority =
            (days === null ? 120 : Math.min(180, days)) +
            (client.credit.status === 'vencido' || client.credit.status === 'excedido' ? 50 : creditRisk ? 25 : 0) +
            Math.min(30, client.openDeals * 10);
          const reasons: string[] = [];
          if (client.credit.status === 'vencido' || client.credit.status === 'excedido') reasons.push('cartera vencida/excedida');
          else if (client.credit.status === 'por_vencer') reasons.push('crédito por vencer');
          if (days === null) reasons.push('sin visitas registradas');
          else if (days >= 21) reasons.push(`${days} días sin visita`);
          if (client.openDeals > 0) reasons.push(`${client.openDeals} oportunidad(es) abierta(s)`);
          return {
            cod_entidad: client.cod_entidad,
            razon_social: client.razon_social,
            zone: client.zone,
            lastVisitAt: client.lastVisitAt,
            daysSinceVisit: days,
            creditStatus: client.credit.status,
            creditBalanceUsd: client.credit.balanceUsd,
            openDeals: client.openDeals,
            priority,
            reason: reasons.join(' · ') || 'Visita de seguimiento',
          };
        })
        .filter((client) => {
          return (
            client.daysSinceVisit === null ||
            client.daysSinceVisit >= 21 ||
            client.creditStatus === 'vencido' ||
            client.creditStatus === 'excedido' ||
            client.creditStatus === 'por_vencer'
          );
        })
        .sort((a, b) => b.priority - a.priority || a.razon_social.localeCompare(b.razon_social, 'es'))
        .slice(0, 10);
      const suggestions: Array<{ cod_entidad: string; name: string; zone: string; reason: string; kind: string }> = [];
      for (const stop of routeSummary?.pendingStops ?? []) {
        if (stop.cod_entidad) {
          suggestions.push({
            cod_entidad: stop.cod_entidad,
            name: stop.name,
            zone: stop.zone,
            reason: 'Parada pendiente de la ruta de hoy',
            kind: 'route',
          });
        }
      }
      for (const client of riskClients) {
        if (suggestions.some((entry) => entry.cod_entidad === client.cod_entidad)) continue;
        if (suggestions.length >= 10) break;
        suggestions.push({
          cod_entidad: client.cod_entidad,
          name: client.razon_social,
          zone: client.zone,
          reason: client.reason,
          kind: 'risk',
        });
      }
      const perf = buildSalesPerformance(period, tenantId, user.id, false);
      const goal = perf.rows[0] ?? null;
      const cartEnabled = isCartEnabled(tenantId);
      const visitsMonth = field
        .listVisitsForOwner(user.id)
        .filter((visit) => monthKeyInCaracas(visit.checkin.at) === period);
      const paymentsMonth = field
        .listPaymentsForOwner(user.id)
        .filter((payment) => monthKeyInCaracas(payment.collectedAt) === period);
      const payload: Record<string, unknown> = {
        today,
        generatedAt: new Date().toISOString(),
        seller: { id: user.id, name: user.name, roleName: user.roleName },
        activities: {
          pending: pending.length,
          overdue: overdueActivities.length,
          today: todayActivities.length,
          upcoming,
        },
        route: routeSummary,
        upcomingRoutes: routes
          .filter((route) => route.date > today && route.ownerId === user.id)
          .slice(0, 4)
          .map((route) => ({
            id: route.id,
            title: route.title,
            date: route.date,
            zone: route.zone,
            totalStops: route.stops.length,
            visitedStops: route.stops.filter((stop) => stop.status === 'visitado').length,
          })),
        clients: {
          total: portfolio.clients.length,
          atRisk: riskClients.length,
          risk: riskClients,
        },
        suggestions,
        goal,
        month: {
          visits: visitsMonth.length,
          effectiveVisits: visitsMonth.filter((visit) => visit.outcome === 'efectiva').length,
          paymentsCount: paymentsMonth.length,
          paymentsUsd: roundMoney(paymentsMonth.reduce((sum, payment) => sum + payment.totalUsd, 0)),
          pipelineOpenUsd: roundMoney(
            crmData.deals
              .filter((deal) => deal.ownerId === user.id && deal.stage !== 'ganado' && deal.stage !== 'perdido')
              .reduce((sum, deal) => sum + deal.amount, 0),
          ),
          openDeals: crmData.deals.filter(
            (deal) => deal.ownerId === user.id && deal.stage !== 'ganado' && deal.stage !== 'perdido',
          ).length,
        },
      };
      if (cartEnabled) {
        const documents = sales.listDocuments(cartSalesActor(req));
        payload.orders = {
          quotesOpen: documents.filter((doc) => doc.type === 'quote' && (doc.status === 'draft' || doc.status === 'sent')).length,
          ordersOpen: documents.filter(
            (doc) => doc.type === 'order' && (doc.status === 'draft' || doc.status === 'sent' || doc.status === 'confirmed'),
          ).length,
          recent: documents.slice(0, 5).map((doc) => ({
            id: doc.id,
            number: doc.number,
            type: doc.type,
            status: doc.status,
            clientName: doc.clientName,
            date: doc.date,
            totalUsd: doc.totalUsd,
          })),
        };
      }
      res.json(payload);
    }),
  );

  /* --------------- Administración de licencia y créditos ----------- */

  const canViewCredits = auth.requirePermission('admin.credits.view');
  const canManageCredits = auth.requirePermission('admin.credits.manage');

  function adminCreditUsers(tenantId: string) {
    return auth.listUsers(tenantId).map((user) => ({
      id: user.id,
      name: user.name,
      email: user.email,
      roleId: user.roleId,
      roleName: user.roleName,
      active: user.active,
    }));
  }

  function adminCreditsPayload(req: Request, tenantId: string) {
    return {
      ...commerce.getAdminCredits(adminCreditUsers(tenantId), tenantId),
      tenantId,
      tenant: tenants.getTenant(tenantId),
      tenants: req.user!.roleId === 'superadmin' ? tenants.listTenants() : undefined,
      suggestedLicense: tenants.getSuggestedLicense(),
    };
  }

  router.get('/admin/credits', canViewCredits, (req, res) => {
    const tenantId = selectedTenantId(req);
    res.json(adminCreditsPayload(req, tenantId));
  });

  router.patch('/admin/credits/company', canManageCredits, (req, res) => {
    const tenantId = selectedTenantId(req, { allowBody: true });
    const body = (req.body ?? {}) as Record<string, unknown>;
    if (body.resetDailyUsage || body.resetCycle) {
      commerce.resetWalletUsage(req.user!.id, req.user!.roleId, req.user!.name, tenantId);
      auth.recordAudit(req.user!, 'credits.reset', 'Consumo diario de créditos de la organización reiniciado');
    }
    res.json(adminCreditsPayload(req, tenantId));
  });

  router.patch('/admin/credits/costs', canManageCredits, (req, res) => {
    const tenantId = selectedTenantId(req, { allowBody: true });
    const costs = commerce.updateCosts((req.body ?? {}) as Record<string, unknown>, req.user!.name, tenantId);
    auth.recordAudit(req.user!, 'credits.costs', 'Tarifas de datos actualizadas');
    res.json({ costs });
  });

  /* ---------------------- Operación de campo ---------------------- */

  const canFieldAccess = auth.requireAnyPermission(['field.view', 'field.manage', 'field.supervise']);
  const canFieldManage = auth.requirePermission('field.manage');
  const canFieldSupervise = auth.requirePermission('field.supervise');

  function fieldActor(req: Request): field.FieldActor & { tenantId: string } {
    return {
      id: req.user!.id,
      name: req.user!.name,
      tenantId: req.user!.tenantId,
      canSupervise: req.user!.permissions.includes('field.supervise'),
    };
  }

  function fieldSellers(tenantId?: string): Array<{ id: string; name: string; roleName: string }> {
    return auth
      .listUsers(tenantId)
      .filter(
        (user) =>
          user.active &&
          (user.permissions.includes('field.manage') || user.permissions.includes('field.supervise')),
      )
      .map((user) => ({ id: user.id, name: user.name, roleName: user.roleName }));
  }

  function fieldOwnerOptions(tenantId?: string) {
    return fieldSellers(tenantId).map((user) => ({ id: user.id, name: user.name, roleName: user.roleName }));
  }

  function fieldDayKey(iso: string): string {
    const date = new Date(iso);
    if (!Number.isFinite(date.getTime())) return '';
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Caracas',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(date);
  }

  function parseFieldDay(value: unknown, fallback: string): string {
    const raw = typeof value === 'string' ? value.trim() : '';
    if (!raw) return fallback;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(raw) || !Number.isFinite(Date.parse(`${raw}T00:00:00Z`))) {
      throw new workspace.HttpError(422, 'Fecha inválida (formato AAAA-MM-DD).');
    }
    return raw;
  }

  function shiftFieldDay(day: string, delta: number): string {
    return new Date(Date.parse(`${day}T00:00:00Z`) + delta * 86_400_000).toISOString().slice(0, 10);
  }

  function resolveFieldOwner(rawOwnerId: unknown, actor: field.FieldActor & { tenantId?: string }): { id: string; name: string } {
    const raw = String(rawOwnerId ?? '').trim();
    if (!raw || raw === actor.id) return { id: actor.id, name: actor.name };
    if (!actor.canSupervise) {
      throw new workspace.HttpError(403, 'Solo un supervisor puede operar sobre la cartera de otro vendedor.');
    }
    const found = fieldSellers(actor.tenantId).find((user) => user.id === raw);
    if (!found) throw new workspace.HttpError(422, 'El vendedor seleccionado no existe o no está activo.');
    return { id: found.id, name: found.name };
  }

  function roundMoney(value: number): number {
    return Math.round(value * 100) / 100;
  }

  function notifyFieldSupervisors(tenantId: string, title: string, message: string, link = '/campo?tab=supervision') {
    const recipients = auth
      .listUsers(tenantId)
      .filter((user) => user.active && user.permissions.includes('field.supervise'))
      .map((user) => ({ tenantId: user.tenantId, userId: user.id }));
    if (recipients.length) {
      notifications.createNotifications(recipients, { title, message, kind: 'warning', link });
    }
  }

  function afterFieldVisitSaved(req: Request, visit: field.FieldVisit): void {
    try {
      crm.recordFieldVisitActivity(visit, req.user!.tenantId);
    } catch (error) {
      console.warn('[field] no se pudo crear actividad CRM para visita:', (error as Error).message);
    }
    if (visit.geofenceAlert) {
      notifyFieldSupervisors(
        req.user!.tenantId,
        'Alerta de geocerca en visita de campo',
        `${visit.sellerName} registró una visita a ${visit.clientName} fuera del radio permitido (${visit.geofenceRadiusM} m).`,
      );
    }
    if (visit.outcome === 'sin_gestion') {
      const users = auth
        .listUsers(visit.sellerId ? req.user!.tenantId : req.user!.tenantId)
        .filter((user) => user.active && user.id === visit.sellerId);
      if (users.length) {
        // Recordatorio ligero al vendedor para reprogramar el próximo paso.
        const next = visit.nextStep ? ` Próximo paso: ${visit.nextStep}.` : '';
        // No se envía en cada visita para evitar ruido; solo queda registrado en CRM.
        void next;
      }
    }
  }

  function normalizeFieldText(value: string): string {
    return value
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .trim();
  }

  async function buildFieldPortfolio(ownerId: string, ownerName: string) {
    const deals = crm.getCrmData({ id: ownerId, name: ownerName, canViewAll: false }, []).deals;
    const routes = field.listRoutesForOwner(ownerId);
    const visits = field.listVisitsForOwner(ownerId);
    const payments = field.listPaymentsForOwner(ownerId);
    const ws = workspace.getWorkspace();
    const codes = new Set<string>();
    for (const deal of deals) codes.add(deal.cod_entidad);
    for (const route of routes) {
      for (const stop of route.stops) if (stop.cod_entidad) codes.add(stop.cod_entidad);
    }
    for (const visit of visits) if (visit.cod_entidad) codes.add(visit.cod_entidad);
    for (const list of ws.lists) {
      for (const item of list.items) if (item.cod_sicm) codes.add(item.cod_sicm);
    }
    const entities = await lookupCodes([...codes]);
    const geos = field.getGeoMap();

    const visitsByCode = new Map<string, field.FieldVisit[]>();
    for (const visit of visits) {
      if (!visit.cod_entidad) continue;
      const list = visitsByCode.get(visit.cod_entidad) ?? [];
      list.push(visit);
      visitsByCode.set(visit.cod_entidad, list);
    }
    const paymentsByCode = new Map<string, field.FieldPayment[]>();
    for (const payment of payments) {
      if (!payment.cod_entidad) continue;
      const list = paymentsByCode.get(payment.cod_entidad) ?? [];
      list.push(payment);
      paymentsByCode.set(payment.cod_entidad, list);
    }
    const stopAddressByCode = new Map<string, string>();
    for (const route of routes.slice().sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))) {
      for (const stop of route.stops) {
        if (stop.cod_entidad && stop.address && !stopAddressByCode.has(stop.cod_entidad)) {
          stopAddressByCode.set(stop.cod_entidad, stop.address);
        }
      }
    }

    const clients = entities.map((entity) => {
      const cod = entity.cod_sicm;
      const clientVisits = visitsByCode.get(cod) ?? [];
      const last = clientVisits[0] ?? null;
      const clientPayments = paymentsByCode.get(cod) ?? [];
      const lastPayment = clientPayments[0] ?? null;
      const clientDeals = deals.filter((deal) => deal.cod_entidad === cod);
      const openDeals = clientDeals.filter((deal) => deal.stage !== 'ganado' && deal.stage !== 'perdido');
      const pipelineUsd = roundMoney(
        openDeals
          .filter((deal) => (deal.currency || 'USD').toUpperCase() !== 'VES')
          .reduce((sum, deal) => sum + (Number.isFinite(deal.amount) ? deal.amount : 0), 0),
      );
      const pipelineVes = roundMoney(
        openDeals
          .filter((deal) => (deal.currency || '').toUpperCase() === 'VES')
          .reduce((sum, deal) => sum + (Number.isFinite(deal.amount) ? deal.amount : 0), 0),
      );
      const geo = geos[`entity:${cod}`] ?? null;
      const credit = field.getCreditStatus(cod);
      return {
        cod_entidad: cod,
        razon_social: entity.razon_social,
        rif: entity.rif,
        tipo: entity.tipo,
        estado: entity.estado,
        ciudad: entity.ciudad,
        zone: [entity.estado, entity.ciudad].filter(Boolean).join(' / '),
        address: stopAddressByCode.get(cod) || entity.direccion || '',
        direccion: entity.direccion,
        email: entity.email,
        telefonos: entity.telefonos,
        contacto: entity.contacto,
        geo,
        lastVisitAt: last?.checkin.at ?? null,
        lastOutcome: last?.outcome ?? null,
        lastReasonLabel: last?.reasonLabel ?? null,
        lastNotes: last?.notes ?? '',
        nextStep: last?.nextStep ?? '',
        visitCount: clientVisits.length,
        geofenceAlerts: clientVisits.filter((visit) => visit.geofenceAlert).length,
        lastPaymentAt: lastPayment?.collectedAt ?? null,
        lastPaymentUsd: lastPayment?.totalUsd ?? 0,
        openDeals: openDeals.length,
        pipelineUsd,
        pipelineVes,
        credit,
        ownerId,
        ownerName,
      };
    });

    clients.sort((a, b) => a.razon_social.localeCompare(b.razon_social, 'es'));
    return { clients, deals, routes, visits, payments };
  }

  interface CoverageRow {
    cod_entidad: string;
    razon_social: string;
    rif: string | null;
    tipo: string | null;
    estado: string;
    ciudad: string;
    zone: string;
    geo: { lat: number; lng: number; source: string; updatedAt: string } | null;
    ownerId: string;
    ownerName: string;
    lastVisitAt: string | null;
    lastOutcome: string | null;
    lastReasonLabel: string | null;
    daysSinceVisit: number | null;
    visitCount: number;
    geofenceAlerts: number;
    credit: field.CreditStatus;
    lastPaymentAt: string | null;
  }

  async function buildCoverageRows(): Promise<CoverageRow[]> {
    const allDeals = crm.getCrmData({ id: 'system', name: 'Supervisión', canViewAll: true }, []).deals;
    const allRoutes = field.listAllRoutes();
    const allVisits = field.listAllVisits();
    const allPayments = field.listAllPayments();
    const ws = workspace.getWorkspace();
    const codes = new Set<string>();
    for (const deal of allDeals) codes.add(deal.cod_entidad);
    for (const route of allRoutes) {
      for (const stop of route.stops) if (stop.cod_entidad) codes.add(stop.cod_entidad);
    }
    for (const visit of allVisits) if (visit.cod_entidad) codes.add(visit.cod_entidad);
    for (const list of ws.lists) {
      for (const item of list.items) if (item.cod_sicm) codes.add(item.cod_sicm);
    }
    const entities = await lookupCodes([...codes]);
    const geos = field.getGeoMap();

    const ownerByCode = new Map<string, { id: string; name: string }>();
    const lastVisitByCode = new Map<string, field.FieldVisit>();
    const visitsCountByCode = new Map<string, number>();
    const alertsByCode = new Map<string, number>();
    for (const visit of allVisits) {
      if (!visit.cod_entidad) continue;
      visitsCountByCode.set(visit.cod_entidad, (visitsCountByCode.get(visit.cod_entidad) ?? 0) + 1);
      if (visit.geofenceAlert) alertsByCode.set(visit.cod_entidad, (alertsByCode.get(visit.cod_entidad) ?? 0) + 1);
      if (!lastVisitByCode.has(visit.cod_entidad)) lastVisitByCode.set(visit.cod_entidad, visit);
      if (!ownerByCode.has(visit.cod_entidad)) {
        ownerByCode.set(visit.cod_entidad, { id: visit.sellerId, name: visit.sellerName });
      }
    }
    const dealsByCode = new Map<string, crm.Deal[]>();
    for (const deal of allDeals.slice().sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))) {
      const list = dealsByCode.get(deal.cod_entidad) ?? [];
      list.push(deal);
      dealsByCode.set(deal.cod_entidad, list);
      if (!ownerByCode.has(deal.cod_entidad)) {
        ownerByCode.set(deal.cod_entidad, { id: deal.ownerId, name: deal.ownerName });
      }
    }
    for (const route of allRoutes.slice().sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))) {
      for (const stop of route.stops) {
        if (stop.cod_entidad && !ownerByCode.has(stop.cod_entidad)) {
          ownerByCode.set(stop.cod_entidad, { id: route.ownerId, name: route.ownerName });
        }
      }
    }
    const lastPaymentByCode = new Map<string, field.FieldPayment>();
    for (const payment of allPayments) {
      if (payment.cod_entidad && !lastPaymentByCode.has(payment.cod_entidad)) {
        lastPaymentByCode.set(payment.cod_entidad, payment);
      }
    }

    const now = Date.now();
    return entities.map((entity) => {
      const cod = entity.cod_sicm;
      const lastVisit = lastVisitByCode.get(cod) ?? null;
      const owner = ownerByCode.get(cod) ?? { id: '', name: 'Sin asignar' };
      const daysSinceVisit = lastVisit
        ? Math.max(0, Math.floor((now - Date.parse(lastVisit.checkin.at)) / 86_400_000))
        : null;
      return {
        cod_entidad: cod,
        razon_social: entity.razon_social,
        rif: entity.rif,
        tipo: entity.tipo,
        estado: entity.estado,
        ciudad: entity.ciudad,
        zone: [entity.estado, entity.ciudad].filter(Boolean).join(' / '),
        geo: geos[`entity:${cod}`] ?? null,
        ownerId: owner.id,
        ownerName: owner.name,
        lastVisitAt: lastVisit?.checkin.at ?? null,
        lastOutcome: lastVisit?.outcome ?? null,
        lastReasonLabel: lastVisit?.reasonLabel ?? null,
        daysSinceVisit,
        visitCount: visitsCountByCode.get(cod) ?? 0,
        geofenceAlerts: alertsByCode.get(cod) ?? 0,
        credit: field.getCreditStatus(cod),
        lastPaymentAt: lastPaymentByCode.get(cod)?.collectedAt ?? null,
      };
    });
  }

  function avgOrNull(values: number[]): number | null {
    if (!values.length) return null;
    return Math.round(values.reduce((sum, value) => sum + value, 0) / values.length);
  }

  router.get(
    '/field/bootstrap',
    canFieldAccess,
    ah(async (req, res) => {
      await ensureCatalog().catch(() => null);
      const actor = fieldActor(req);
      const requestedOwner = String(req.query.ownerId ?? '').trim();
      const owner = resolveFieldOwner(requestedOwner, actor);
      const portfolio = await buildFieldPortfolio(owner.id, owner.name);
      const settings = field.getFieldSettings();
      res.json({
        owner,
        today: field.caracasToday(),
        generatedAt: new Date().toISOString(),
        canSupervise: actor.canSupervise,
        settings,
        outcomeReasons: field.OUTCOME_REASONS,
        paymentMethods: field.PAYMENT_METHODS,
        clients: portfolio.clients,
        routes: portfolio.routes,
        prospects: field.listProspectsForOwner(owner.id),
        visits: portfolio.visits.slice(0, 250),
        payments: portfolio.payments.slice(0, 300),
        inventory: field.getInventory(),
        creditAccounts: field
          .listCreditStatuses()
          .filter(
            (credit) =>
              credit.updatedAt !== null &&
              (actor.canSupervise || portfolio.clients.some((client) => client.cod_entidad === credit.cod_entidad)),
          )
          .map((credit) => ({
            ...credit,
            razon_social:
              portfolio.clients.find((client) => client.cod_entidad === credit.cod_entidad)?.razon_social ??
              lookupCodesSync([credit.cod_entidad])[0]?.razon_social ??
              `Entidad #${credit.cod_entidad}`,
          })),
        sellers: actor.canSupervise
          ? fieldSellers(req.user!.tenantId).map((user) => ({ id: user.id, name: user.name }))
          : [{ id: req.user!.id, name: req.user!.name }],
      });
    }),
  );

  router.get(
    '/field/supervision',
    canFieldSupervise,
    ah(async (req, res) => {
      await ensureCatalog().catch(() => null);
      const today = field.caracasToday();
      const to = parseFieldDay(req.query.to, today);
      const from = parseFieldDay(req.query.from, shiftFieldDay(today, -29));
      if (from > to) throw new workspace.HttpError(422, 'El rango de fechas es inválido.');
      const ownerFilter = String(req.query.ownerId ?? '').trim();
      if (ownerFilter && ownerFilter !== 'all') {
        const validOwner = fieldSellers(req.user!.tenantId).some((user) => user.id === ownerFilter);
        if (!validOwner) throw new workspace.HttpError(422, 'Vendedor no encontrado.');
      }
      const filterOwner = ownerFilter && ownerFilter !== 'all' ? ownerFilter : '';
      const matchesOwner = (ownerId: string) => !filterOwner || ownerId === filterOwner;

      const sellersMap = new Map<string, { id: string; name: string }>();
      for (const seller of fieldSellers(req.user!.tenantId)) sellersMap.set(seller.id, { id: seller.id, name: seller.name });
      const allRangeRoutes = field.listAllRoutes(from, to);
      const allRangeVisits = field.listVisitsInRange(from, to);
      const allRangePayments = field.listPaymentsInRange(from, to);
      const allVisits = field.listAllVisits();
      for (const route of allRangeRoutes) sellersMap.set(route.ownerId, { id: route.ownerId, name: route.ownerName });
      for (const visit of allRangeVisits) sellersMap.set(visit.sellerId, { id: visit.sellerId, name: visit.sellerName });
      for (const payment of allRangePayments) sellersMap.set(payment.sellerId, { id: payment.sellerId, name: payment.sellerName });
      const sellers = [...sellersMap.values()].sort((a, b) => a.name.localeCompare(b.name, 'es'));

      const [, coverageAll] = await Promise.all([
        Promise.resolve(),
        buildCoverageRows(),
      ]);
      const coverage = coverageAll.filter((row) => matchesOwner(row.ownerId));
      const routes = allRangeRoutes.filter((route) => matchesOwner(route.ownerId));
      const rangeVisits = allRangeVisits.filter((visit) => matchesOwner(visit.sellerId));
      const rangePayments = allRangePayments.filter((payment) => matchesOwner(payment.sellerId));

      interface SellerRow {
        sellerId: string;
        sellerName: string;
        routes: number;
        plannedStops: number;
        visitedStops: number;
        compliancePct: number | null;
        visits: number;
        effectiveVisits: number;
        sinGestionVisits: number;
        geofenceAlerts: number;
        avgManagementSec: number | null;
        avgTravelSec: number | null;
        collectedUsd: number;
        collectedVes: number;
        collectedEquivalentUsd: number;
        payments: number;
        clientsAssigned: number;
        clientsUnvisited21: number;
        clientsVisited21: number;
      }

      const rowFor = (sellerId: string, sellerName: string): SellerRow => ({
        sellerId,
        sellerName,
        routes: 0,
        plannedStops: 0,
        visitedStops: 0,
        compliancePct: null,
        visits: 0,
        effectiveVisits: 0,
        sinGestionVisits: 0,
        geofenceAlerts: 0,
        avgManagementSec: null,
        avgTravelSec: null,
        collectedUsd: 0,
        collectedVes: 0,
        collectedEquivalentUsd: 0,
        payments: 0,
        clientsAssigned: 0,
        clientsUnvisited21: 0,
        clientsVisited21: 0,
      });

      const rowsBySeller = new Map<string, SellerRow>();
      for (const seller of sellers) rowsBySeller.set(seller.id, rowFor(seller.id, seller.name));

      const visitedStopIds = new Set<string>();
      for (const visit of allVisits) if (visit.stopId) visitedStopIds.add(visit.stopId);

      const dailyMap = new Map<string, { date: string; sellerId: string; sellerName: string; planned: number; visited: number }>();
      for (const route of routes) {
        const row = rowsBySeller.get(route.ownerId) ?? rowFor(route.ownerId, route.ownerName);
        rowsBySeller.set(route.ownerId, row);
        const planned = route.stops.length;
        const visited = route.stops.filter(
          (stop) => stop.status === 'visitado' || stop.visitId || visitedStopIds.has(stop.id),
        ).length;
        row.routes += 1;
        row.plannedStops += planned;
        row.visitedStops += visited;
        const key = `${route.date}|${route.ownerId}`;
        const day = dailyMap.get(key) ?? {
          date: route.date,
          sellerId: route.ownerId,
          sellerName: route.ownerName,
          planned: 0,
          visited: 0,
        };
        day.planned += planned;
        day.visited += visited;
        dailyMap.set(key, day);
      }

      const visitsBySeller = new Map<string, field.FieldVisit[]>();
      for (const visit of rangeVisits) {
        const list = visitsBySeller.get(visit.sellerId) ?? [];
        list.push(visit);
        visitsBySeller.set(visit.sellerId, list);
        const row = rowsBySeller.get(visit.sellerId) ?? rowFor(visit.sellerId, visit.sellerName);
        rowsBySeller.set(visit.sellerId, row);
        row.visits += 1;
        if (visit.outcome === 'efectiva') row.effectiveVisits += 1;
        else row.sinGestionVisits += 1;
        if (visit.geofenceAlert) row.geofenceAlerts += 1;
      }
      for (const [sellerId, visits] of visitsBySeller) {
        const row = rowsBySeller.get(sellerId);
        if (!row) continue;
        const durations = visits
          .map((visit) => visit.durationSec)
          .filter((value): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0);
        row.avgManagementSec = avgOrNull(durations);
        const sorted = visits.slice().sort((a, b) => a.checkin.at.localeCompare(b.checkin.at));
        const gaps: number[] = [];
        for (let index = 1; index < sorted.length; index += 1) {
          const previous = sorted[index - 1];
          const current = sorted[index];
          if (!previous.checkout) continue;
          if (fieldDayKey(previous.checkout.at) !== fieldDayKey(current.checkin.at)) continue;
          const gap = Math.round((Date.parse(current.checkin.at) - Date.parse(previous.checkout.at)) / 1000);
          if (gap >= 0 && gap <= 6 * 3600) gaps.push(gap);
        }
        row.avgTravelSec = avgOrNull(gaps);
      }

      for (const payment of rangePayments) {
        const row = rowsBySeller.get(payment.sellerId) ?? rowFor(payment.sellerId, payment.sellerName);
        rowsBySeller.set(payment.sellerId, row);
        row.collectedUsd = roundMoney(row.collectedUsd + payment.amountUsd);
        row.collectedVes = roundMoney(row.collectedVes + payment.amountVes);
        row.collectedEquivalentUsd = roundMoney(row.collectedEquivalentUsd + payment.totalUsd);
        row.payments += 1;
      }

      for (const row of rowsBySeller.values()) {
        row.compliancePct = row.plannedStops > 0 ? Math.round((row.visitedStops / row.plannedStops) * 1000) / 10 : null;
        const assigned = coverage.filter((client) => client.ownerId === row.sellerId);
        row.clientsAssigned = assigned.length;
        row.clientsVisited21 = assigned.filter(
          (client) => client.daysSinceVisit !== null && client.daysSinceVisit <= 21,
        ).length;
        row.clientsUnvisited21 = assigned.filter(
          (client) => client.daysSinceVisit === null || client.daysSinceVisit > 21,
        ).length;
      }

      const sellerRows = [...rowsBySeller.values()].sort((a, b) => {
        const aPct = a.compliancePct ?? -1;
        const bPct = b.compliancePct ?? -1;
        return bPct - aPct || b.visits - a.visits || a.sellerName.localeCompare(b.sellerName, 'es');
      });

      const daily = [...dailyMap.values()]
        .map((day) => ({
          ...day,
          pct: day.planned > 0 ? Math.round((day.visited / day.planned) * 1000) / 10 : 0,
        }))
        .sort((a, b) => b.date.localeCompare(a.date) || a.sellerName.localeCompare(b.sellerName, 'es'));

      const unvisited = coverage
        .filter((client) => client.daysSinceVisit === null || client.daysSinceVisit > 21)
        .sort((a, b) => {
          if (a.daysSinceVisit === null && b.daysSinceVisit === null) return a.razon_social.localeCompare(b.razon_social, 'es');
          if (a.daysSinceVisit === null) return -1;
          if (b.daysSinceVisit === null) return 1;
          return b.daysSinceVisit - a.daysSinceVisit;
        });

      const zoneMap = new Map<string, { zone: string; total: number; visited21: number; critical: number; geolocated: number }>();
      for (const client of coverage) {
        const key = client.zone || 'Sin zona';
        const zone = zoneMap.get(key) ?? { zone: key, total: 0, visited21: 0, critical: 0, geolocated: 0 };
        zone.total += 1;
        if (client.daysSinceVisit !== null && client.daysSinceVisit <= 21) zone.visited21 += 1;
        if (client.daysSinceVisit === null || client.daysSinceVisit > 21) zone.critical += 1;
        if (client.geo) zone.geolocated += 1;
        zoneMap.set(key, zone);
      }
      const zones = [...zoneMap.values()]
        .map((zone) => ({
          ...zone,
          coveragePct: zone.total > 0 ? Math.round((zone.visited21 / zone.total) * 1000) / 10 : 0,
        }))
        .sort((a, b) => b.critical - a.critical || b.total - a.total);

      const creditAccounts = field
        .listCreditStatuses()
        .filter((credit) => credit.updatedAt !== null)
        .map((credit) => {
          const client = coverageAll.find((row) => row.cod_entidad === credit.cod_entidad);
          return {
            ...credit,
            razon_social: client?.razon_social ?? companySummary(credit.cod_entidad).razon_social,
            ownerId: client?.ownerId ?? '',
            ownerName: client?.ownerName ?? 'Sin asignar',
          };
        })
        .filter((credit) => matchesOwner(credit.ownerId));

      const overdueCredits = creditAccounts.filter((credit) => credit.status === 'vencido' || credit.status === 'excedido');
      const inventory = field.getInventory();
      const lowStock = inventory.filter((item) => item.lowStock);

      const totalPlanned = sellerRows.reduce((sum, row) => sum + row.plannedStops, 0);
      const totalVisited = sellerRows.reduce((sum, row) => sum + row.visitedStops, 0);
      const allDurations = rangeVisits
        .map((visit) => visit.durationSec)
        .filter((value): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0);
      const travelGaps: number[] = [];
      for (const sellerVisits of visitsBySeller.values()) {
        const sorted = sellerVisits.slice().sort((a, b) => a.checkin.at.localeCompare(b.checkin.at));
        for (let index = 1; index < sorted.length; index += 1) {
          const previous = sorted[index - 1];
          const current = sorted[index];
          if (!previous.checkout) continue;
          if (fieldDayKey(previous.checkout.at) !== fieldDayKey(current.checkin.at)) continue;
          const gap = Math.round((Date.parse(current.checkin.at) - Date.parse(previous.checkout.at)) / 1000);
          if (gap >= 0 && gap <= 6 * 3600) travelGaps.push(gap);
        }
      }

      const recentVisits = rangeVisits
        .slice()
        .sort((a, b) => b.checkin.at.localeCompare(a.checkin.at))
        .slice(0, 120);

      const coveragePoints = coverage
        .filter((client) => client.geo !== null)
        .map((client) => ({
          cod_entidad: client.cod_entidad,
          razon_social: client.razon_social,
          zone: client.zone,
          estado: client.estado,
          ciudad: client.ciudad,
          ownerId: client.ownerId,
          ownerName: client.ownerName,
          geo: client.geo,
          lastVisitAt: client.lastVisitAt,
          daysSinceVisit: client.daysSinceVisit,
          visitCount: client.visitCount,
          geofenceAlerts: client.geofenceAlerts,
          creditStatus: client.credit.status,
        }));

      res.json({
        from,
        to,
        today,
        generatedAt: new Date().toISOString(),
        sellers,
        kpis: {
          plannedStops: totalPlanned,
          visitedStops: totalVisited,
          compliancePct: totalPlanned > 0 ? Math.round((totalVisited / totalPlanned) * 1000) / 10 : 0,
          totalVisits: rangeVisits.length,
          effectiveVisits: rangeVisits.filter((visit) => visit.outcome === 'efectiva').length,
          sinGestionVisits: rangeVisits.filter((visit) => visit.outcome === 'sin_gestion').length,
          geofenceAlerts: rangeVisits.filter((visit) => visit.geofenceAlert).length,
          avgManagementSec: avgOrNull(allDurations),
          avgTravelSec: avgOrNull(travelGaps),
          clientsTotal: coverage.length,
          clientsUnvisited21: unvisited.length,
          coveragePct:
            coverage.length > 0
              ? Math.round(
                  (coverage.filter((client) => client.daysSinceVisit !== null && client.daysSinceVisit <= 21).length /
                    coverage.length) *
                    1000,
                ) / 10
              : 0,
          collectedUsd: roundMoney(rangePayments.reduce((sum, payment) => sum + payment.amountUsd, 0)),
          collectedVes: roundMoney(rangePayments.reduce((sum, payment) => sum + payment.amountVes, 0)),
          collectedEquivalentUsd: roundMoney(rangePayments.reduce((sum, payment) => sum + payment.totalUsd, 0)),
          payments: rangePayments.length,
          creditBalanceUsd: roundMoney(creditAccounts.reduce((sum, credit) => sum + credit.balanceUsd, 0)),
          creditLimitUsd: roundMoney(creditAccounts.reduce((sum, credit) => sum + credit.limitUsd, 0)),
          creditOverdueUsd: roundMoney(overdueCredits.reduce((sum, credit) => sum + credit.balanceUsd, 0)),
          creditOverdueCount: overdueCredits.length,
          lowStockCount: lowStock.length,
        },
        sellerRows,
        daily,
        coverage: coveragePoints,
        zones,
        unvisitedClients: unvisited.slice(0, 120),
        recentVisits,
        creditAccounts,
        inventory: {
          items: inventory,
          lowStock,
          totalSkus: inventory.length,
          totalUnits: inventory.reduce((sum, item) => sum + item.stock, 0),
          availableUnits: inventory.reduce((sum, item) => sum + item.available, 0),
          stockValueUsd: roundMoney(inventory.reduce((sum, item) => sum + item.available * item.priceUsd, 0)),
        },
      });
    }),
  );

  router.post(
    '/field/routes',
    canFieldManage,
    ah(async (req, res) => {
      await ensureCatalog().catch(() => null);
      const actor = fieldActor(req);
      const route = field.createRoute((req.body ?? {}) as Record<string, unknown>, actor, fieldOwnerOptions(req.user!.tenantId));
      auth.recordAudit(req.user!, 'field.route_create', `Ruta «${route.title}» · ${route.stops.length} parada(s) · ${route.ownerName}`);
      res.status(201).json({ route });
    }),
  );

  router.post(
    '/field/routes/auto',
    canFieldManage,
    ah(async (req, res) => {
      await ensureCatalog().catch(() => null);
      const actor = fieldActor(req);
      const body = (req.body ?? {}) as Record<string, unknown>;
      const owner = resolveFieldOwner(body.ownerId, actor);
      const date = parseFieldDay(body.date, field.caracasToday());
      const rawDays = Number(body.daysSince ?? 21);
      const daysSince = Math.min(180, Math.max(7, Number.isFinite(rawDays) ? Math.trunc(rawDays) : 21));
      const rawLimit = Number(body.limit ?? 15);
      const limit = Math.min(40, Math.max(1, Number.isFinite(rawLimit) ? Math.trunc(rawLimit) : 15));
      const zone = typeof body.zone === 'string' ? body.zone.trim() : '';
      const { clients } = await buildFieldPortfolio(owner.id, owner.name);
      const targetDayTs = Date.parse(`${date}T12:00:00Z`);
      const scoredPool = clients
        .filter((client) => {
          if (client.lastVisitAt) {
            if (fieldDayKey(client.lastVisitAt) === date) return false;
            const days = (Date.now() - Date.parse(client.lastVisitAt)) / 86_400_000;
            if (days < daysSince) return false;
          }
          if (zone) {
            const target = normalizeFieldText(zone);
            const haystack = normalizeFieldText(`${client.estado} ${client.ciudad} ${client.zone}`);
            if (!haystack.includes(target)) return false;
          }
          return true;
        })
        .map((client) => {
          const daysOld = client.lastVisitAt
            ? Math.max(0, Math.round((targetDayTs - Date.parse(client.lastVisitAt)) / 86_400_000))
            : 180;
          const creditBoost =
            client.credit.status === 'vencido' || client.credit.status === 'excedido'
              ? 45
              : client.credit.status === 'por_vencer'
                ? 22
                : 0;
          const dealBoost = Math.min(30, client.openDeals * 10);
          const lastVisitBoost = client.lastOutcome === 'sin_gestion' ? 8 : 0;
          const priority = daysOld + creditBoost + dealBoost + lastVisitBoost;
          const reasons = [
            creditBoost >= 45
              ? `crédito ${client.credit.status}`
              : creditBoost > 0
                ? 'crédito por vencer'
                : '',
            client.openDeals > 0 ? `${client.openDeals} oportunidad(es) abierta(s)` : '',
            client.lastVisitAt ? `${daysOld} día(s) sin visita` : 'sin visitas registradas',
            lastVisitBoost > 0 ? 'última visita sin gestión' : '',
          ].filter(Boolean);
          return { client, priority, reasons };
        })
        .sort((a, b) => {
          if (b.priority !== a.priority) return b.priority - a.priority;
          const aTs = a.client.lastVisitAt ? Date.parse(a.client.lastVisitAt) : 0;
          const bTs = b.client.lastVisitAt ? Date.parse(b.client.lastVisitAt) : 0;
          if (aTs !== bTs) return aTs - bTs;
          return (
            (a.client.ciudad || '').localeCompare(b.client.ciudad || '', 'es') ||
            a.client.razon_social.localeCompare(b.client.razon_social, 'es')
          );
        })
        .slice(0, limit);
      if (!scoredPool.length) {
        throw new workspace.HttpError(
          422,
          'No hay clientes de la cartera que cumplan el criterio (sin visita reciente o fuera de zona).',
        );
      }
      // Orden geográfico voraz: máxima prioridad como punto de partida y luego el siguiente cliente más cercano por GPS.
      const remaining = scoredPool.slice();
      const orderedPool: typeof scoredPool = [];
      let currentEntry = remaining.shift()!;
      orderedPool.push(currentEntry);
      while (remaining.length) {
        const currentGeo = currentEntry.client.geo;
        let bestIndex = 0;
        if (currentGeo) {
          let bestDistance = Number.POSITIVE_INFINITY;
          remaining.forEach((candidate, index) => {
            const candidateGeo = candidate.client.geo;
            if (!candidateGeo) return;
            const distance = field.haversineMeters(currentGeo.lat, currentGeo.lng, candidateGeo.lat, candidateGeo.lng);
            if (distance < bestDistance) {
              bestDistance = distance;
              bestIndex = index;
            }
          });
        }
        currentEntry = remaining.splice(bestIndex, 1)[0];
        orderedPool.push(currentEntry);
      }
      const pool = orderedPool.map((entry) => entry.client);
      const route = field.createRoute(
        {
          date,
          title: `Ruta auto · ${zone || pool[0].ciudad || pool[0].estado || 'cartera'} · ${date}`,
          zone: zone || [pool[0].estado, pool[0].ciudad].filter(Boolean).join(' / '),
          notes: `Planificada automáticamente con prioridad comercial y cercanía GPS: clientes sin visita en ${daysSince}+ días${zone ? ` · zona ${zone}` : ''}.`,
          ownerId: owner.id,
          stops: orderedPool.map(({ client, priority, reasons }) => ({
            cod_entidad: client.cod_entidad,
            name: client.razon_social,
            address: client.address,
            zone: client.zone,
            rif: client.rif ?? '',
            lat: client.geo?.lat ?? null,
            lng: client.geo?.lng ?? null,
            notes: [
              reasons.length ? `Prioridad ${priority}: ${reasons.join(', ')}` : `Prioridad ${priority}`,
              client.lastVisitAt
                ? `Última visita: ${client.lastVisitAt.slice(0, 10)} · ${client.lastReasonLabel ?? ''}`
                : 'Sin visitas registradas',
            ].join(' · '),
          })),
        },
        actor,
        fieldOwnerOptions(req.user!.tenantId),
      );
      auth.recordAudit(
        req.user!,
        'field.route_auto',
        `Ruta ${route.id} · ${pool.length} parada(s) · ${owner.name} · sin visita ${daysSince}+ días · priorizada y ordenada por cercanía`,
      );
      res.status(201).json({ route, count: pool.length, daysSince, optimized: true });
    }),
  );

  router.patch('/field/routes/:id', canFieldManage, (req, res) => {
    const route = field.updateRoute(
      String(req.params.id),
      (req.body ?? {}) as Record<string, unknown>,
      fieldActor(req),
      fieldOwnerOptions(req.user!.tenantId),
    );
    res.json({ route });
  });

  router.delete('/field/routes/:id', canFieldManage, (req, res) => {
    field.deleteRoute(String(req.params.id), fieldActor(req));
    auth.recordAudit(req.user!, 'field.route_delete', `Ruta ${String(req.params.id)} eliminada`);
    res.json({ ok: true });
  });

  router.post('/field/prospects', canFieldManage, (req, res) => {
    const result = field.saveProspect((req.body ?? {}) as Record<string, unknown>, fieldActor(req));
    if (!result.duplicate) {
      auth.recordAudit(req.user!, 'field.prospect', `Prospecto «${result.prospect.name}» registrado en campo`);
    }
    res.status(result.duplicate ? 200 : 201).json(result);
  });

  router.patch('/field/prospects/:id', canFieldManage, (req, res) => {
    const prospect = field.updateProspect(
      String(req.params.id),
      (req.body ?? {}) as Record<string, unknown>,
      fieldActor(req),
    );
    res.json({ prospect });
  });

  router.post('/field/visits', canFieldManage, ah(async (req, res) => {
    const result = field.saveVisit((req.body ?? {}) as Record<string, unknown>, fieldActor(req));
    if (!result.duplicate) {
      const visit = result.visit;
      auth.recordAudit(
        req.user!,
        'field.visit',
        `Visita a ${visit.clientName} · ${visit.outcome === 'efectiva' ? 'efectiva' : 'sin gestión'}${visit.geofenceAlert ? ' · alerta de geocerca' : ''}`,
      );
      afterFieldVisitSaved(req, visit);
    }
    res.status(result.duplicate ? 200 : 201).json(result);
  }));

  router.post(
    '/field/sync',
    canFieldManage,
    rateLimit('field-sync', 30, 60, 'sincronizaciones de campo'),
    ah(async (req, res) => {
      await ensureCatalog().catch(() => null);
      const actor = fieldActor(req);
      const body = (req.body ?? {}) as Record<string, unknown>;
      const routes = Array.isArray(body.routes) ? (body.routes as Record<string, unknown>[]) : [];
      const photos = Array.isArray(body.photos) ? (body.photos as Record<string, unknown>[]) : [];
      const prospects = Array.isArray(body.prospects) ? (body.prospects as Record<string, unknown>[]) : [];
      const visits = Array.isArray(body.visits) ? (body.visits as Record<string, unknown>[]) : [];
      const payments = Array.isArray(body.payments) ? (body.payments as Record<string, unknown>[]) : [];
      const orders = Array.isArray(body.orders) ? (body.orders as Record<string, unknown>[]) : [];
      if (routes.length > 10) throw new workspace.HttpError(422, 'Máximo 10 rutas por lote.');
      if (photos.length > 30) throw new workspace.HttpError(422, 'Máximo 30 adjuntos por lote.');
      if (prospects.length > 25) throw new workspace.HttpError(422, 'Máximo 25 prospectos por lote.');
      if (visits.length > 25) throw new workspace.HttpError(422, 'Máximo 25 visitas por lote.');
      if (payments.length > 25) throw new workspace.HttpError(422, 'Máximo 25 cobros por lote.');
      if (orders.length > 12) throw new workspace.HttpError(422, 'Máximo 12 documentos por lote.');

      type SyncResult = { id: string; ok: boolean; duplicate?: boolean; error?: string };
      const result: {
        routes: SyncResult[];
        photos: SyncResult[];
        prospects: SyncResult[];
        visits: SyncResult[];
        payments: SyncResult[];
        orders: SyncResult[];
      } = { routes: [], photos: [], prospects: [], visits: [], payments: [], orders: [] };
      const fail = (error: unknown) => (error instanceof Error ? error.message : 'Error al procesar el registro');

      for (const route of routes) {
        const id = String(route.id ?? '');
        try {
          const existed = field.listAllRoutes().some((item) => item.id === id);
          const saved = field.createRoute(route, actor, fieldOwnerOptions(req.user!.tenantId));
          result.routes.push({ id: saved.id, ok: true, duplicate: existed });
        } catch (error) {
          result.routes.push({ id, ok: false, error: fail(error) });
        }
      }
      for (const photo of photos) {
        const id = String(photo.id ?? '');
        try {
          const saved = field.saveAttachment(photo, { id: actor.id });
          result.photos.push({ id: saved.attachment.id, ok: true, duplicate: saved.duplicate });
        } catch (error) {
          result.photos.push({ id, ok: false, error: fail(error) });
        }
      }
      for (const prospect of prospects) {
        const id = String(prospect.id ?? '');
        try {
          const saved = field.saveProspect(prospect, actor);
          result.prospects.push({ id: saved.prospect.id, ok: true, duplicate: saved.duplicate });
        } catch (error) {
          result.prospects.push({ id, ok: false, error: fail(error) });
        }
      }
      for (const visit of visits) {
        const id = String(visit.id ?? '');
        try {
          const saved = field.saveVisit(visit, actor);
          result.visits.push({ id: saved.visit.id, ok: true, duplicate: saved.duplicate });
          if (!saved.duplicate) afterFieldVisitSaved(req, saved.visit);
        } catch (error) {
          result.visits.push({ id, ok: false, error: fail(error) });
        }
      }
      for (const payment of payments) {
        const id = String(payment.id ?? '');
        try {
          const saved = field.savePayment(payment, actor);
          result.payments.push({ id: saved.payment.id, ok: true, duplicate: saved.duplicate });
        } catch (error) {
          result.payments.push({ id, ok: false, error: fail(error) });
        }
      }
      for (const order of orders) {
        const id = String(order.id ?? '');
        try {
          if (!isCartEnabled(req.user!.tenantId)) throw new workspace.HttpError(404, 'Ruta no encontrada.');
          const saved = sales.createDocument({ ...order, source: 'field' }, cartSalesActor(req));
          result.orders.push({ id: saved.document.id, ok: true, duplicate: saved.duplicate });
        } catch (error) {
          result.orders.push({ id, ok: false, error: fail(error) });
        }
      }

      const all = [...result.routes, ...result.photos, ...result.prospects, ...result.visits, ...result.payments, ...result.orders];
      const summary = {
        received: all.length,
        saved: all.filter((item) => item.ok && !item.duplicate).length,
        duplicates: all.filter((item) => item.ok && item.duplicate).length,
        errors: all.filter((item) => !item.ok).length,
      };
      if (summary.saved > 0) {
        auth.recordAudit(
          req.user!,
          'field.sync',
          `Lote de campo: ${result.routes.filter((i) => i.ok).length} ruta(s), ${result.photos.filter((i) => i.ok).length} adjunto(s), ${result.prospects.filter((i) => i.ok).length} prospecto(s), ${result.visits.filter((i) => i.ok).length} visita(s), ${result.payments.filter((i) => i.ok).length} cobro(s)${result.orders.filter((i) => i.ok).length ? `, ${result.orders.filter((i) => i.ok).length} documento(s) locales` : ''}`,
        );
      }
      res.json({ ok: true, serverTime: new Date().toISOString(), results: result, summary });
    }),
  );

  router.get('/field/visits/:id', canFieldAccess, (req, res) => {
    const visit = field.listAllVisits().find((entry) => entry.id === String(req.params.id));
    if (!visit) throw new workspace.HttpError(404, 'Visita no encontrada.');
    const actor = fieldActor(req);
    if (!actor.canSupervise && visit.sellerId !== actor.id) {
      throw new workspace.HttpError(403, 'No puedes ver visitas de otro vendedor.');
    }
    res.json({ visit });
  });

  router.patch('/field/visits/:id/comment', canFieldSupervise, (req, res) => {
    const visit = field.addVisitComment(
      String(req.params.id),
      String(req.body?.comment ?? ''),
      { id: req.user!.id, name: req.user!.name },
    );
    auth.recordAudit(req.user!, 'field.visit_comment', `Comentario de supervisión en visita a ${visit.clientName}`);
    if (visit.sellerId && visit.sellerId !== req.user!.id) {
      notifications.createNotification({
        tenantId: req.user!.tenantId,
        userId: visit.sellerId,
        title: 'Comentario de supervisión en tu visita',
        message: `${req.user!.name} comentó la visita a ${visit.clientName}: ${String(visit.supervisorComment ?? '').slice(0, 180)}`,
        kind: 'info',
        link: '/campo',
      });
    }
    res.json({ visit });
  });

  router.get(
    '/field/inventory',
    canFieldAccess,
    (req, res) => {
      res.json({ items: field.getInventory() });
    },
  );

  router.post('/field/inventory', canFieldSupervise, (req, res) => {
    const item = field.saveInventoryItem((req.body ?? {}) as Record<string, unknown>, { name: req.user!.name });
    auth.recordAudit(req.user!, 'field.inventory_save', `Producto local ${item.sku} · ${item.name}`);
    res.status(201).json({ item });
  });

  router.post('/field/inventory/import', canFieldSupervise, (req, res) => {
    const rows = Array.isArray(req.body?.items) ? (req.body.items as Array<Record<string, unknown>>) : [];
    if (!rows.length) throw new workspace.HttpError(422, 'Envía al menos un producto para importar.');
    const result = field.importInventory(rows, { name: req.user!.name });
    auth.recordAudit(
      req.user!,
      'field.inventory_import',
      `Importación local de productos: ${result.imported} nuevo(s), ${result.updated} actualizado(s), ${result.errors.length} error(es)`,
    );
    res.json({ ...result, inventory: field.getInventory() });
  });

  router.post('/field/prospects/import', canFieldManage, (req, res) => {
    const rows = Array.isArray(req.body?.items) ? (req.body.items as Array<Record<string, unknown>>) : [];
    if (!rows.length) throw new workspace.HttpError(422, 'Envía al menos un prospecto para importar.');
    if (rows.length > 500) throw new workspace.HttpError(422, 'Máximo 500 prospectos por importación.');
    const actor = fieldActor(req);
    let imported = 0;
    const errors: Array<{ row: number; error: string }> = [];
    rows.forEach((row, index) => {
      try {
        field.saveProspect(row, actor);
        imported += 1;
      } catch (error) {
        errors.push({ row: index + 1, error: error instanceof Error ? error.message : 'Fila inválida' });
      }
    });
    auth.recordAudit(req.user!, 'field.prospect_import', `Importación de prospectos: ${imported} creado(s), ${errors.length} error(es)`);
    res.json({ imported, errors });
  });

  router.get('/field/photos/:id', canFieldAccess, (req, res) => {
    const attachment = field.getAttachment(String(req.params.id));
    if (!attachment) throw new workspace.HttpError(404, 'Adjunto no encontrado.');
    const canSupervise = req.user!.permissions.includes('field.supervise');
    if (!canSupervise && attachment.uploadedBy !== req.user!.id) {
      throw new workspace.HttpError(403, 'No tienes acceso a este adjunto.');
    }
    const file = path.join(field.FIELD_UPLOADS_DIR, attachment.filename);
    if (!fs.existsSync(file)) throw new workspace.HttpError(404, 'Archivo de adjunto no encontrado.');
    res.setHeader('Content-Type', attachment.mime);
    res.setHeader('Content-Length', String(attachment.size));
    res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', `inline; filename="${attachment.id}.${attachment.filename.split('.').pop() ?? 'bin'}"`);
    fs.createReadStream(file).pipe(res);
  });

  router.patch('/field/settings', canFieldSupervise, (req, res) => {
    const settings = field.updateFieldSettings((req.body ?? {}) as Record<string, unknown>);
    auth.recordAudit(req.user!, 'field.settings', `Radio de geocerca actualizado a ${settings.geofenceRadiusM} m`);
    res.json({ settings });
  });

  router.patch('/field/credit/:cod', canFieldSupervise, (req, res) => {
    const credit = field.setCreditAccount(String(req.params.cod), (req.body ?? {}) as Record<string, unknown>, {
      id: req.user!.id,
      name: req.user!.name,
    });
    auth.recordAudit(
      req.user!,
      'field.credit',
      `Crédito de #${credit.cod_entidad}: cupo $${credit.limitUsd.toFixed(2)} · saldo $${credit.balanceUsd.toFixed(2)} · ${credit.status}`,
    );
    res.json({ credit });
  });

  router.patch('/field/inventory/:sku', canFieldSupervise, (req, res) => {
    const item = field.updateInventory(String(req.params.sku), (req.body ?? {}) as Record<string, unknown>, {
      name: req.user!.name,
    });
    auth.recordAudit(
      req.user!,
      'field.inventory',
      `Inventario ${item.sku}: stock ${item.stock}, reservado ${item.reserved}, precio $${item.priceUsd.toFixed(2)}`,
    );
    res.json({ item, inventory: field.getInventory() });
  });



  /* -------------------- Inteligencia de droguería ------------------ */
  // Combina la analítica de mercado con el snapshot del ERP (cuentas y
  // cartera) para priorizar farmacias objetivo, share of wallet, cross-sell
  // y clientes en riesgo. Preparado para datos reales vía integración.

  const canDrogueriaIntel = auth.requirePermission('opportunities.view');

  router.get(
    '/drogueria/intel',
    canDrogueriaIntel,
    rateLimit('drogueria-intel', 40, 60, 'consultas de inteligencia de droguería'),
    ah(async (req, res) => {
      await ensureCatalog().catch(() => null);
      const tenantId = selectedTenantId(req);
      const settings = erp.getStatus(tenantId).settings;
      const originCode = settings.originCode;
      const originEntity = lookupCodesSync([originCode])[0] ?? null;
      const snapshot = erp.getSnapshot(tenantId);
      const erpAccountsByEntity = new Map<string, erp.ErpAccount>();
      for (const account of snapshot.cuentas) {
        if (account.cod_entidad) erpAccountsByEntity.set(account.cod_entidad, account);
      }
      const warnings: string[] = [];
      const settle = async <T,>(path: string, query: Query): Promise<T | null> => {
        try {
          const raw = await cachedGet<T>(path, query, TTL.analytics);
          return localizePayload(raw);
        } catch (error) {
          warnings.push(`${path.split('/')[1] ?? 'fuente'}: ${error instanceof Error ? error.message : 'sin respuesta'}`);
          return null;
        }
      };
      const [oppsRaw, sowRaw, churnRaw, crossRaw] = await Promise.all([
        settle<{ opportunities?: Array<Record<string, unknown>>; total?: number; disclaimer?: string }>(
          `analytics/opportunities/${encodeURIComponent(originCode)}`,
          { limite: 200, meses: 12 },
        ),
        settle<{ items?: Array<Record<string, unknown>>; total?: number; disclaimer?: string }>(
          'analytics/relationships/sow',
          { cod_sicm_origen: originCode, meses: 6, limite: 100 },
        ),
        settle<{ items?: Array<Record<string, unknown>>; total?: number; disclaimer?: string }>(
          'analytics/relationships/churn',
          { cod_sicm_origen: originCode, meses: 6, limite: 100 },
        ),
        settle<{ items?: Array<Record<string, unknown>>; total?: number; disclaimer?: string }>(
          'analytics/relationships/cross-sell',
          { cod_sicm_origen: originCode, meses: 6, limite: 60 },
        ),
      ]);

      const rawOpps = Array.isArray(oppsRaw?.opportunities) ? oppsRaw!.opportunities! : [];
      const maxEnvios = Math.max(1, ...rawOpps.map((item) => Number(item.envios_mercado ?? 0) || 0));
      const farmaciaTypeRegex = /farmacia|cl[ií]nica|ambulatorio|hospital|centro de salud|consultorio/i;
      const opportunities = rawOpps
        .filter((item) => String(item.cod_entidad ?? '') !== originCode)
        .map((item) => {
          const cod = String(item.cod_entidad ?? '');
          const entity = lookupCodesSync([cod])[0] ?? null;
          const tipo = entity?.tipo ?? '';
          const envios = Number(item.envios_mercado ?? 0) || 0;
          const proveedores = Number(item.proveedores ?? 0) || 0;
          const erpAccount = erpAccountsByEntity.get(cod) ?? null;
          const score = Math.round(
            Math.min(
              100,
              70 * (Math.log1p(envios) / Math.log1p(maxEnvios)) +
                30 * (1 - Math.min(1, proveedores / 100)) +
                (erpAccount ? 0 : 6),
            ),
          );
          return {
            cod_entidad: cod,
            razon_social: String(item.razon_social ?? entity?.razon_social ?? `Entidad #${cod}`),
            edo_ciudad: String(item.edo_ciudad ?? [entity?.estado, entity?.ciudad].filter(Boolean).join('/')),
            estado: entity?.estado ?? String(item.edo_ciudad ?? '').split('/')[0]?.trim() ?? '',
            ciudad: entity?.ciudad ?? String(item.edo_ciudad ?? '').split('/')[1]?.trim() ?? '',
            tipo,
            esFarmacia: farmaciaTypeRegex.test(tipo),
            envios_mercado: envios,
            proveedores,
            enCarteraERP: Boolean(erpAccount),
            vendedorNombre: erpAccount?.vendedor_nombre ?? null,
            prioridadScore: score,
            prioridad: score >= 70 ? 'alta' : score >= 45 ? 'media' : 'baja',
          };
        })
        .sort((a, b) => b.prioridadScore - a.prioridadScore || b.envios_mercado - a.envios_mercado);

      const farmacias = opportunities.filter((item) => item.esFarmacia);
      const topZonesMap = new Map<string, { zona: string; farmacias: number; envios: number }>();
      for (const item of farmacias) {
        const zona = [item.estado, item.ciudad].filter(Boolean).join(' / ') || 'Sin zona';
        const entry = topZonesMap.get(zona) ?? { zona, farmacias: 0, envios: 0 };
        entry.farmacias += 1;
        entry.envios += item.envios_mercado;
        topZonesMap.set(zona, entry);
      }
      const topZonas = [...topZonesMap.values()].sort((a, b) => b.envios - a.envios).slice(0, 8);

      const sowItems = (Array.isArray(sowRaw?.items) ? sowRaw!.items! : [])
        .map((item) => {
          const cod = String(item.cod_entidad ?? '');
          const account = erpAccountsByEntity.get(cod) ?? null;
          const unidadesMias = Number(item.unidades_mias ?? 0) || 0;
          const unidadesTotal = Number(item.unidades_total ?? 0) || 0;
          return {
            cod_entidad: cod,
            razon_social: String(item.razon_social ?? account?.nombre ?? `Entidad #${cod}`),
            estado: String(item.estado ?? ''),
            tipo: lookupCodesSync([cod])[0]?.tipo ?? '',
            unidades_mias: unidadesMias,
            unidades_total: unidadesTotal,
            envios_mios: Number(item.envios_mios ?? 0) || 0,
            envios_total: Number(item.envios_total ?? 0) || 0,
            proveedores: Number(item.proveedores ?? 0) || 0,
            ultima: String(item.ultima ?? ''),
            share: Number(item.share ?? 0) || 0,
            tier: String(item.tier ?? 'marginal'),
            brecha_unidades: Math.max(0, unidadesTotal - unidadesMias),
            enCarteraERP: Boolean(account),
            vendedorNombre: account?.vendedor_nombre ?? null,
          };
        })
        .sort((a, b) => b.brecha_unidades - a.brecha_unidades || a.share - b.share);
      const tierCounts: Record<string, number> = {};
      for (const item of sowItems) tierCounts[item.tier] = (tierCounts[item.tier] ?? 0) + 1;
      const averageShare = sowItems.length
        ? Math.round((sowItems.reduce((sum, item) => sum + item.share, 0) / sowItems.length) * 1000) / 1000
        : 0;

      const riskRank: Record<string, number> = { alto: 0, medio: 1, bajo: 2 };
      const churnItems = (Array.isArray(churnRaw?.items) ? churnRaw!.items! : [])
        .map((item) => {
          const cod = String(item.cod_entidad ?? '');
          const account = erpAccountsByEntity.get(cod) ?? null;
          return {
            cod_entidad: cod,
            razon_social: String(item.razon_social ?? account?.nombre ?? `Entidad #${cod}`),
            estado: String(item.estado ?? ''),
            unidades_reciente: Number(item.unidades_reciente ?? 0) || 0,
            unidades_previa: Number(item.unidades_previa ?? 0) || 0,
            envios_total: Number(item.envios_total ?? 0) || 0,
            dias_activos: Number(item.dias_activos ?? 0) || 0,
            primera: String(item.primera ?? ''),
            ultima: String(item.ultima ?? ''),
            variacion: Number(item.variacion ?? 0) || 0,
            dias_sin_compra: Number(item.dias_sin_compra ?? 0) || 0,
            intervalo_promedio: Number(item.intervalo_promedio ?? 0) || 0,
            ratio_cadencia: Number(item.ratio_cadencia ?? 0) || 0,
            riesgo: String(item.riesgo ?? 'bajo'),
            enCarteraERP: Boolean(account),
            vendedorNombre: account?.vendedor_nombre ?? null,
          };
        })
        .sort(
          (a, b) =>
            (riskRank[a.riesgo] ?? 3) - (riskRank[b.riesgo] ?? 3) ||
            b.dias_sin_compra - a.dias_sin_compra ||
            b.unidades_previa - a.unidades_previa,
        );

      const crossSellItems = (Array.isArray(crossRaw?.items) ? crossRaw!.items! : [])
        .map((item) => ({
          producto: String(item.producto ?? ''),
          unidades_clientes: Number(item.unidades_clientes ?? 0) || 0,
          unidades_mias: Number(item.unidades_mias ?? 0) || 0,
          oportunidad: Number(item.oportunidad ?? 0) || 0,
          clientes_compra: Number(item.clientes_compra ?? 0) || 0,
        }))
        .filter((item) => item.producto && !/no est[aá] registrado/i.test(item.producto) && item.oportunidad > 0)
        .sort((a, b) => b.oportunidad - a.oportunidad);

      const erpStatus = erp.getStatus(tenantId);
      res.json({
        generatedAt: new Date().toISOString(),
        origin: {
          cod_entidad: originCode,
          razon_social: originEntity?.razon_social ?? settings.originName,
          tipo: originEntity?.tipo ?? '',
          estado: originEntity?.estado ?? '',
          ciudad: originEntity?.ciudad ?? '',
          rif: originEntity?.rif ?? null,
        },
        windows: {
          oportunidadesMeses: 12,
          relacionesMeses: 6,
        },
        erp: {
          source: erpStatus.settings.source,
          lastSyncAt: erpStatus.settings.lastSyncAt,
          accountsCount: erpStatus.counts.cuentas,
          matchedAccounts: opportunities.filter((item) => item.enCarteraERP).length,
        },
        opportunities,
        opportunitySummary: {
          count: opportunities.length,
          farmacias: farmacias.length,
          otros: opportunities.length - farmacias.length,
          altaPrioridad: farmacias.filter((item) => item.prioridad === 'alta').length,
          topZonas,
          disclaimer: oppsRaw?.disclaimer ?? null,
        },
        sow: {
          items: sowItems,
          total: Number(sowRaw?.total ?? sowItems.length) || sowItems.length,
          tierCounts,
          averageShare,
          disclaimer: sowRaw?.disclaimer ?? null,
        },
        churn: {
          items: churnItems,
          total: Number(churnRaw?.total ?? churnItems.length) || churnItems.length,
          disclaimer: churnRaw?.disclaimer ?? null,
        },
        crossSell: {
          items: crossSellItems,
          total: Number(crossRaw?.total ?? crossSellItems.length) || crossSellItems.length,
          disclaimer: crossRaw?.disclaimer ?? null,
        },
        warnings,
      });
    }),
  );

  /* --------------------- Tablero gerencial (G) --------------------- */

  const canGerenciaDashboard = auth.requireAnyPermission(['crm.view_all']);
  const canViewErpStatus = auth.requireAnyPermission(['admin.integrations.view', 'admin.integrations.manage']);
  const canManageErp = auth.requirePermission('admin.integrations.manage');

  router.get(
    '/gerencia/dashboard',
    canGerenciaDashboard,
    ah(async (req, res) => {
      await ensureCatalog().catch(() => null);
      const today = erp.caracasToday();
      const toRaw = typeof req.query.to === 'string' && req.query.to.trim() ? req.query.to.trim() : today;
      const fromRaw = typeof req.query.from === 'string' && req.query.from.trim() ? req.query.from.trim() : shiftFieldDay(today, -29);
      const checkDay = (value: string, label: string): string => {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(Date.parse(`${value}T00:00:00Z`))) {
          throw new workspace.HttpError(422, `${label}: fecha inválida (AAAA-MM-DD).`);
        }
        return value;
      };
      const to = checkDay(toRaw, 'Hasta');
      const from = checkDay(fromRaw, 'Desde');
      if (from > to) throw new workspace.HttpError(422, 'El rango de fechas es inválido.');
      const rangeDays = Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1;
      if (rangeDays > 180) throw new workspace.HttpError(422, 'El rango máximo del tablero es de 180 días.');

      const tenantId = selectedTenantId(req);
      const snapshot = erp.getSnapshot(tenantId);
      const dashboard = erp.buildErpDashboard(snapshot, from, to, tenantId);

      // Superposición con la operación de campo (offline) y el CRM.
      const fieldRoutes = field.listAllRoutes(from, to);
      const fieldVisits = field.listVisitsInRange(from, to);
      const fieldPayments = field.listPaymentsInRange(from, to);
      const visitedStopIds = new Set(fieldVisits.map((visit) => visit.stopId).filter(Boolean));
      const plannedStops = fieldRoutes.reduce((sum, route) => sum + route.stops.length, 0);
      const visitedStops = fieldRoutes.reduce(
        (sum, route) => sum + route.stops.filter((stop) => stop.status === 'visitado' || stop.visitId || visitedStopIds.has(stop.id)).length,
        0,
      );
      const crmDeals = crm.getCrmData({ id: req.user!.id, name: req.user!.name, canViewAll: true }, []).deals;
      const openDeals = crmDeals.filter((deal) => deal.stage !== 'ganado' && deal.stage !== 'perdido');
      const fieldOps = {
        visitas: fieldVisits.length,
        efectivas: fieldVisits.filter((visit) => visit.outcome === 'efectiva').length,
        sinGestion: fieldVisits.filter((visit) => visit.outcome === 'sin_gestion').length,
        rutas: fieldRoutes.length,
        paradasPlanificadas: plannedStops,
        paradasVisitadas: visitedStops,
        cumplimientoRutaPct: plannedStops > 0 ? Math.round((visitedStops / plannedStops) * 1000) / 10 : 0,
        cobranzaCampoUsd: roundMoney(fieldPayments.reduce((sum, payment) => sum + payment.totalUsd, 0)),
        alertasGeocerca: fieldVisits.filter((visit) => visit.geofenceAlert).length,
      };
      const crmOps = {
        oportunidadesAbiertas: openDeals.length,
        pipelineUsd: roundMoney(openDeals.filter((deal) => (deal.currency || 'USD').toUpperCase() !== 'VES').reduce((sum, deal) => sum + deal.amount, 0)),
        pipelineVes: roundMoney(openDeals.filter((deal) => (deal.currency || '').toUpperCase() === 'VES').reduce((sum, deal) => sum + deal.amount, 0)),
        ganadas: crmDeals.filter((deal) => deal.stage === 'ganado').length,
      };
      const erpStatus = erp.getStatus(tenantId);
      res.json({
        ...dashboard,
        integration: {
          source: erpStatus.settings.source,
          lastSyncAt: erpStatus.settings.lastSyncAt,
          lastSyncStatus: erpStatus.settings.lastSyncStatus,
          lastSyncMessage: erpStatus.settings.lastSyncMessage,
          version: erpStatus.settings.snapshotVersion,
          originCode: erpStatus.settings.originCode,
          originName: erpStatus.settings.originName,
          pullConfigured: erpStatus.pullConfigured,
        },
        fieldOps,
        crmOps,
      });
    }),
  );

  /* ---------------- Administración de integraciones ERP ------------ */

  function erpAdminPayload(req: Request, tenantId: string) {
    return {
      ...erp.getStatus(tenantId),
      accounts: erp.listOriginAccounts(tenantId),
      tenant: tenants.getTenant(tenantId),
      tenants: req.user!.roleId === 'superadmin' ? tenants.listTenants() : undefined,
      suggestedLicense: tenants.getSuggestedLicense(),
      connectors: listConnectorDefs(),
      connections: erp.listConnections(tenantId),
    };
  }

  function connectorDisplayName(id: string): string {
    return getConnector(id)?.def.name ?? id;
  }

  router.get('/admin/integrations/erp', canViewErpStatus, (req, res) => {
    const tenantId = selectedTenantId(req);
    res.json(erpAdminPayload(req, tenantId));
  });

  router.patch('/admin/integrations/erp', canManageErp, (req, res) => {
    const tenantId = selectedTenantId(req, { allowBody: true });
    const originCode = String(req.body?.originCode ?? '').trim();
    if (!originCode) throw new workspace.HttpError(422, 'Indica el código de la droguería en el catálogo.');
    const settings = erp.setOrigin(originCode, req.user!.name, tenantId);
    auth.recordAudit(req.user!, 'integration.origin', `Droguería configurada: ${settings.originName} (#${settings.originCode})`);
    res.json(erpAdminPayload(req, tenantId));
  });

  router.post('/admin/integrations/erp/key', canManageErp, (req, res) => {
    const tenantId = selectedTenantId(req, { allowBody: true });
    const created = erp.createIntegrationKey(tenantId);
    auth.recordAudit(req.user!, 'integration.key', `Clave de integración ERP generada (${created.preview})`);
    res.json({ ...created, status: erpAdminPayload(req, tenantId) });
  });

  router.post('/admin/integrations/erp/demo', canManageErp, (req, res) => {
    const tenantId = selectedTenantId(req, { allowBody: true });
    erp.resetDemo(req.user!.name, tenantId);
    auth.recordAudit(req.user!, 'integration.demo', 'Snapshot de demostración restaurado');
    res.json(erpAdminPayload(req, tenantId));
  });

  router.post(
    '/admin/integrations/erp/pull',
    canManageErp,
    ah(async (req, res) => {
      const tenantId = selectedTenantId(req, { allowBody: true });
      const result = await erp.pullFromErp(tenantId);
      auth.recordAudit(
        req.user!,
        'integration.pull',
        `Sincronización ERP (${result.version}): ${result.counts.cuentas} cuentas, ${result.counts.pedidos} pedidos`,
      );
      res.json({ ok: true, ...result, status: erpAdminPayload(req, tenantId) });
    }),
  );

  /* Conectores ERP nativos (Odoo, WooCommerce, Magento, ERPNext, Dolibarr, SAP B1, SAP S/4HANA) */

  router.put('/admin/integrations/erp/connections/:connector', canManageErp, (req, res) => {
    const tenantId = selectedTenantId(req, { allowBody: true });
    const connectorId = String(req.params.connector);
    const body = (req.body ?? {}) as Record<string, unknown>;
    const connection = erp.saveConnection(
      tenantId,
      connectorId,
      {
        publicConfig: body.publicConfig as Record<string, unknown> | undefined,
        secrets: body.secrets as Record<string, unknown> | undefined,
        clearSecrets: body.clearSecrets,
      },
      req.user!.name,
    );
    const configured = connection.configured ? 'configuración completa' : `faltan ${connection.missingFields.length} campo(s)`;
    auth.recordAudit(req.user!, 'integration.connector_save', `Conector ${connectorDisplayName(connectorId)} guardado (${configured})`);
    res.json({ ok: true, connection, status: erpAdminPayload(req, tenantId) });
  });

  router.delete('/admin/integrations/erp/connections/:connector', canManageErp, (req, res) => {
    const tenantId = selectedTenantId(req, { allowBody: true });
    const connectorId = String(req.params.connector);
    erp.deleteConnection(tenantId, connectorId);
    auth.recordAudit(req.user!, 'integration.connector_delete', `Conector ${connectorDisplayName(connectorId)} eliminado`);
    res.json({ ok: true, status: erpAdminPayload(req, tenantId) });
  });

  router.post(
    '/admin/integrations/erp/connections/:connector/test',
    canManageErp,
    rateLimit('erp-connector-test', 30, 60, 'pruebas de conexión ERP'),
    ah(async (req, res) => {
      const tenantId = selectedTenantId(req, { allowBody: true });
      const connectorId = String(req.params.connector);
      const result = await erp.testConnection(tenantId, connectorId);
      auth.recordAudit(
        req.user!,
        'integration.connector_test',
        `Conector ${connectorDisplayName(connectorId)}: ${result.ok ? 'conexión verificada' : 'falló'} — ${result.message.slice(0, 160)}`,
      );
      res.json({ ...result, status: erpAdminPayload(req, tenantId) });
    }),
  );

  router.post(
    '/admin/integrations/erp/connections/:connector/sync',
    canManageErp,
    rateLimit('erp-connector-sync', 12, 60, 'sincronizaciones de conectores ERP'),
    ah(async (req, res) => {
      const tenantId = selectedTenantId(req, { allowBody: true });
      const connectorId = String(req.params.connector);
      try {
        const result = await erp.syncConnection(tenantId, connectorId);
        auth.recordAudit(
          req.user!,
          'integration.connector_sync',
          `Conector ${connectorDisplayName(connectorId)} sincronizado (${result.version}): ${result.counts.cuentas} cuentas, ${result.counts.pedidos} pedidos`,
        );
        void webhooks.dispatchEvent(tenantId, 'erp.sync.ok', {
          connector: connectorId,
          connectorName: connectorDisplayName(connectorId),
          version: result.version,
          counts: result.counts,
        });
        res.json({ ...result, status: erpAdminPayload(req, tenantId) });
      } catch (error) {
        const message = error instanceof Error ? error.message : 'error';
        auth.recordAudit(
          req.user!,
          'integration.connector_sync_error',
          `Conector ${connectorDisplayName(connectorId)} falló: ${message.slice(0, 180)}`,
        );
        void webhooks.dispatchEvent(tenantId, 'erp.sync.error', {
          connector: connectorId,
          connectorName: connectorDisplayName(connectorId),
          error: message.slice(0, 400),
        });
        notifyTenant(tenantId, 'admin.integrations.view', {
          title: `Error de sincronización ${connectorDisplayName(connectorId)}`,
          message: message.slice(0, 240),
          kind: 'error',
          link: '/admin?tab=integrations',
        });
        throw error;
      }
    }),
  );



  router.post(
    '/admin/integrations/erp/sync-all',
    canManageErp,
    rateLimit('erp-sync-all', 6, 60, 'sincronizaciones completas ERP'),
    ah(async (req, res) => {
      const tenantId = selectedTenantId(req, { allowBody: true });
      const connections = erp.listConnections(tenantId);
      const results: Array<{
        connector: string;
        name: string;
        ok: boolean;
        version?: string;
        counts?: Record<string, number>;
        warnings?: number;
        error?: string;
      }> = [];
      for (const [connectorId, connection] of Object.entries(connections)) {
        if (!connection?.configured) continue;
        try {
          const result = await erp.syncConnection(tenantId, connectorId);
          results.push({
            connector: connectorId,
            name: connectorDisplayName(connectorId),
            ok: true,
            version: result.version,
            counts: result.counts,
            warnings: result.warnings.length,
          });
          void webhooks.dispatchEvent(tenantId, 'erp.sync.ok', {
            connector: connectorId,
            connectorName: connectorDisplayName(connectorId),
            version: result.version,
            counts: result.counts,
            manual: 'sync-all',
          });
        } catch (error) {
          const message = error instanceof Error ? error.message : 'error';
          results.push({ connector: connectorId, name: connectorDisplayName(connectorId), ok: false, error: message });
          void webhooks.dispatchEvent(tenantId, 'erp.sync.error', {
            connector: connectorId,
            connectorName: connectorDisplayName(connectorId),
            error: message.slice(0, 400),
          });
        }
      }
      auth.recordAudit(
        req.user!,
        'integration.sync_all',
        `Sincronización completa: ${results.filter((item) => item.ok).length} exitosa(s) de ${results.length} conector(es)`,
      );
      res.json({
        ok: results.every((item) => item.ok),
        results,
        status: erpAdminPayload(req, tenantId),
      });
    }),
  );

  /* -------------------------- Webhooks salientes ------------------- */

  router.get('/admin/webhooks', canViewErpStatus, (req, res) => {
    const tenantId = selectedTenantId(req);
    const webhookId = firstString(req.query.webhookId)?.trim();
    res.json({
      webhooks: webhooks.listWebhooks(tenantId),
      deliveries: webhooks.listDeliveries(tenantId, webhookId, 50),
      events: webhooks.WEBHOOK_EVENTS,
      tenant: tenants.getTenant(tenantId),
      tenants: req.user!.roleId === 'superadmin' ? tenants.listTenants() : undefined,
    });
  });

  router.post('/admin/webhooks', canManageErp, (req, res) => {
    const tenantId = selectedTenantId(req, { allowBody: true });
    const body = (req.body ?? {}) as Record<string, unknown>;
    const created = webhooks.createWebhook(
      tenantId,
      { name: body.name, url: body.url, events: body.events, description: body.description, active: body.active },
      { id: req.user!.id, name: req.user!.name },
    );
    auth.recordAudit(req.user!, 'webhook.create', `Webhook «${created.webhook.name}» creado: ${created.webhook.url}`);
    res.status(201).json(created);
  });

  router.patch('/admin/webhooks/:id', canManageErp, (req, res) => {
    const tenantId = selectedTenantId(req, { allowBody: true });
    const webhook = webhooks.updateWebhook(tenantId, String(req.params.id), (req.body ?? {}) as Record<string, unknown>);
    auth.recordAudit(req.user!, 'webhook.update', `Webhook «${webhook.name}» actualizado`);
    res.json({ webhook });
  });

  router.delete('/admin/webhooks/:id', canManageErp, (req, res) => {
    const tenantId = selectedTenantId(req, { allowBody: true });
    webhooks.deleteWebhook(tenantId, String(req.params.id));
    auth.recordAudit(req.user!, 'webhook.delete', `Webhook eliminado (${String(req.params.id)})`);
    res.json({ ok: true });
  });

  router.post('/admin/webhooks/:id/rotate-secret', canManageErp, (req, res) => {
    const tenantId = selectedTenantId(req, { allowBody: true });
    const rotated = webhooks.rotateWebhookSecret(tenantId, String(req.params.id));
    auth.recordAudit(req.user!, 'webhook.rotate', `Secreto del webhook «${rotated.webhook.name}» rotado`);
    res.json(rotated);
  });

  router.post('/admin/webhooks/:id/test', canManageErp, ah(async (req, res) => {
    const tenantId = selectedTenantId(req, { allowBody: true });
    const delivery = await webhooks.testWebhook(tenantId, String(req.params.id));
    auth.recordAudit(
      req.user!,
      'webhook.test',
      `Prueba de webhook ${String(req.params.id)}: ${delivery.status === 'success' ? 'entregado' : `falló (${delivery.error ?? delivery.statusCode})`}`,
    );
    res.json({ delivery });
  }));

  /* ---------------------- Visitadores médicos ----------------------- */

  const canVisitadores = auth.requirePermission('opportunities.view');

  router.get(
    '/visitadores/ranking',
    canVisitadores,
    rateLimit('visitadores', 60, 60, 'consultas de visitadores médicos'),
    ah(async (_req, res) => {
      res.json(await visitadores.getVisitadoresRanking());
    }),
  );

  router.get(
    '/visitadores/:cod',
    canVisitadores,
    rateLimit('visitadores', 120, 60, 'consultas de visitadores médicos'),
    ah(async (req, res) => {
      res.json(await visitadores.getVisitadorDetail(String(req.params.cod)));
    }),
  );

  /* ------------------------- Manejo de errores --------------------- */

  router.use((_req, res) => {
    res.status(404).json({ error: 'Ruta no encontrada' });
  });

  router.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (res.headersSent) return;
    if (error instanceof ApiError) {
      res.status(error.status).json({ error: error.detail, detail: error.detail, source: 'datos' });
      return;
    }
    if (error instanceof workspace.HttpError) {
      res.status(error.status).json({ error: error.message });
      return;
    }
    console.error('[api] error no controlado:', error);
    res.status(500).json({ error: 'Error interno del servidor' });
  });

  return router;
}
