import { cached, cachedGet } from './source.js';
import { localizePayload } from './localize.js';
import {
  isDistributionChannelType,
  listVisibleCatalogItems,
  lookupCodesSync,
  type CatalogEntity,
} from './catalog.js';
import { getMasterFilterRevision } from './masterFilter.js';
import { HttpError } from './workspace.js';

/* ------------------------------------------------------------------ */
/* Módulo de visitadores médicos: ranking y relación comercial          */
/* ------------------------------------------------------------------ */

const VISITADOR_TYPE = 'Visitadores Medicos';
const RANKING_WINDOW_MONTHS = 12;
const BATCH_SIZE = 100;
const RANKING_TTL_MS = 30 * 60_000;

interface RawScoreItem {
  cod_entidad?: string;
  cod_sicm?: string;
  total_envios?: number;
  total_guias?: number;
  total_unidades?: number;
  contrapartes?: number;
  primera?: string;
  ultima?: string;
  meses?: number;
  score?: number;
  tier?: string;
  percentil?: number;
}

export interface VisitadorRankingItem {
  cod_entidad: string;
  razon_social: string;
  estado: string;
  ciudad: string;
  activo: boolean;
  posicion: number | null;
  envios: number;
  unidades: number;
  contrapartes: number;
  score: number | null;
  tier: string | null;
  ultima: string | null;
  primera: string | null;
  meses: number;
  topPct: number | null;
}

export interface VisitadorRelacion {
  cod_entidad: string;
  razon_social: string;
  tipo: string;
  estado: string;
  envios: number;
  unidades: number;
  esCanal: boolean;
}

export interface VisitadoresRanking {
  summary: {
    totalVisitadores: number;
    conActividad: number;
    sinActividad: number;
    totalEnvios: number;
    totalUnidades: number;
    promedioEnviosActivos: number;
    ventanaMeses: number;
    generatedAt: string;
    warnings: string[];
  };
  items: VisitadorRankingItem[];
}

function toNumber(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function chunk<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let index = 0; index < items.length; index += size) chunks.push(items.slice(index, index + size));
  return chunks;
}

async function fetchScoresForCodes(codes: string[]): Promise<{ items: Map<string, RawScoreItem>; failures: number }> {
  const batches = chunk(codes, BATCH_SIZE);
  const results = await Promise.allSettled(
    batches.map(async (batch) => {
      const raw = await cachedGet<{ items?: RawScoreItem[] }>(
        'analytics/advanced/scores',
        { rol: 'DESTINO', meses: RANKING_WINDOW_MONTHS, limite: BATCH_SIZE, cod_sicms: batch },
        RANKING_TTL_MS,
      );
      const localized = localizePayload(raw);
      return Array.isArray(localized?.items) ? localized.items : [];
    }),
  );
  const items = new Map<string, RawScoreItem>();
  let failures = 0;
  for (const result of results) {
    if (result.status === 'fulfilled') {
      for (const item of result.value) {
        const cod = String(item.cod_entidad ?? item.cod_sicm ?? '');
        if (cod) items.set(cod, item);
      }
    } else {
      failures += 1;
    }
  }
  return { items, failures };
}

export async function getVisitadoresRanking(): Promise<VisitadoresRanking> {
  return cached(`visitadores:ranking:v1:${getMasterFilterRevision()}`, RANKING_TTL_MS, async () => {
    const visitadores = (await listVisibleCatalogItems()).filter((item) => item.tipo === VISITADOR_TYPE);
    if (!visitadores.length) {
      throw new HttpError(503, 'El catálogo no tiene visitadores médicos cargados.');
    }
    const codes = visitadores.map((item) => item.cod_sicm);
    const { items: scores, failures } = await fetchScoresForCodes(codes);
    if (failures > 0 && scores.size === 0) {
      throw new HttpError(502, 'No se pudo consultar la actividad de los visitadores médicos en este momento.');
    }

    const rows: VisitadorRankingItem[] = visitadores.map((entity) => {
      const score = scores.get(entity.cod_sicm);
      const envios = toNumber(score?.total_envios ?? score?.total_guias);
      const active = Boolean(score && envios > 0);
      return {
        cod_entidad: entity.cod_sicm,
        razon_social: entity.razon_social,
        estado: entity.estado,
        ciudad: entity.ciudad,
        activo: active,
        posicion: null,
        envios,
        unidades: toNumber(score?.total_unidades),
        contrapartes: toNumber(score?.contrapartes),
        score: score?.score !== undefined ? toNumber(score.score) : null,
        tier: score?.tier ? String(score.tier) : null,
        ultima: score?.ultima ? String(score.ultima).slice(0, 10) : null,
        primera: score?.primera ? String(score.primera).slice(0, 10) : null,
        meses: toNumber(score?.meses),
        topPct: null,
      };
    });

    const activeRows = rows
      .filter((row) => row.activo)
      .sort(
        (a, b) =>
          b.envios - a.envios ||
          b.unidades - a.unidades ||
          (b.score ?? 0) - (a.score ?? 0) ||
          a.razon_social.localeCompare(b.razon_social, 'es'),
      );
    const inactiveRows = rows
      .filter((row) => !row.activo)
      .sort((a, b) => a.estado.localeCompare(b.estado, 'es') || a.razon_social.localeCompare(b.razon_social, 'es'));

    const total = rows.length;
    activeRows.forEach((row, index) => {
      row.posicion = index + 1;
      row.topPct = Math.round((row.posicion / total) * 10000) / 100;
    });

    const items = [...activeRows, ...inactiveRows];
    const totalEnvios = activeRows.reduce((sum, row) => sum + row.envios, 0);
    const totalUnidades = activeRows.reduce((sum, row) => sum + row.unidades, 0);
    const warnings: string[] = [];
    if (failures > 0) warnings.push(`No se pudo consultar ${failures} lote(s) de actividad; el ranking muestra los datos disponibles.`);
    return {
      summary: {
        totalVisitadores: total,
        conActividad: activeRows.length,
        sinActividad: inactiveRows.length,
        totalEnvios,
        totalUnidades,
        promedioEnviosActivos: activeRows.length ? Math.round((totalEnvios / activeRows.length) * 10) / 10 : 0,
        ventanaMeses: RANKING_WINDOW_MONTHS,
        generatedAt: new Date().toISOString(),
        warnings,
      },
      items,
    };
  });
}

export interface VisitadorDetail {
  visitador: VisitadorRankingItem & {
    tipo: string;
    rif: string | null;
    edo_ciudad: string | null;
    email?: string | null;
    telefonos?: string | null;
    direccion?: string | null;
    contacto?: string | null;
  };
  resumen: VisitadoresRanking['summary'];
  relaciones: VisitadorRelacion[];
  relacionesCanal: VisitadorRelacion[];
  relacionesOtras: VisitadorRelacion[];
  warnings: string[];
}

export async function getVisitadorDetail(codRaw: string): Promise<VisitadorDetail> {
  const cod = String(codRaw ?? '').trim();
  if (!/^[A-Za-z0-9_-]{1,40}$/.test(cod)) throw new HttpError(422, 'Código de visitador inválido.');
  const ranking = await getVisitadoresRanking();
  const found = ranking.items.find((item) => item.cod_entidad === cod);
  if (!found) throw new HttpError(404, 'Visitador médico no encontrado en el catálogo.');
  const entity: CatalogEntity | undefined = lookupCodesSync([cod])[0];
  if (entity && entity.tipo !== VISITADOR_TYPE) {
    throw new HttpError(404, 'La entidad seleccionada no es un visitador médico.');
  }

  const warnings = [...ranking.summary.warnings];
  let relaciones: VisitadorRelacion[] = [];
  if (found.activo) {
    try {
      const raw = await cachedGet<Record<string, unknown>>(
        'analytics/advanced/grafo',
        { cod_sicm: cod, rol: 'DESTINO', meses: RANKING_WINDOW_MONTHS, limite: 60 },
        RANKING_TTL_MS,
      );
      const localized = localizePayload(raw) as { contrapartes?: Array<Record<string, unknown>> };
      const parts = Array.isArray(localized?.contrapartes) ? localized.contrapartes : [];
      relaciones = parts
        .map((part) => {
          const partnerCode = String(part.cod_entidad ?? part.cod_contraparte ?? '');
          const catalogEntity = lookupCodesSync([partnerCode])[0];
          const tipo = String(part.tipo ?? catalogEntity?.tipo ?? '');
          return {
            cod_entidad: partnerCode,
            razon_social: String(part.razon_social ?? catalogEntity?.razon_social ?? `Entidad #${partnerCode}`),
            tipo,
            estado: String(part.estado ?? catalogEntity?.estado ?? ''),
            envios: toNumber(part.envios ?? part.guias),
            unidades: toNumber(part.unidades),
            esCanal: isDistributionChannelType(tipo),
          };
        })
        .filter((part) => part.cod_entidad)
        .sort(
          (a, b) =>
            Number(b.esCanal) - Number(a.esCanal) ||
            b.envios - a.envios ||
            b.unidades - a.unidades ||
            a.razon_social.localeCompare(b.razon_social, 'es'),
        );
    } catch (error) {
      warnings.push(`No se pudo consultar la relación comercial: ${error instanceof Error ? error.message : 'error de red'}`);
    }
  }

  return {
    visitador: {
      ...found,
      tipo: entity?.tipo ?? VISITADOR_TYPE,
      rif: entity?.rif ?? null,
      edo_ciudad: entity?.edo_ciudad ?? null,
      email: entity?.email ?? null,
      telefonos: entity?.telefonos ?? null,
      direccion: entity?.direccion ?? null,
      contacto: entity?.contacto ?? null,
    },
    resumen: ranking.summary,
    relaciones,
    relacionesCanal: relaciones.filter((rel) => rel.esCanal),
    relacionesOtras: relaciones.filter((rel) => !rel.esCanal),
    warnings,
  };
}
