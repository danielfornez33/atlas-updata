import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sicmGet } from './source.js';
import { getMasterFilter, getMasterFilterRevision, isExcludedByMasterFilter } from './masterFilter.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const DATA_DIR = path.resolve(__dirname, '../data');
const CACHE_DIR = path.join(DATA_DIR, 'cache');
const CATALOG_FILE = path.join(CACHE_DIR, 'entities.json');
const PAGE_SIZE = 5000;
const CATALOG_TTL_MS = Math.max(5, Number(process.env.CATALOG_TTL_MIN || 360)) * 60_000;

export interface Entity {
  cod_sicm: string;
  razon_social: string;
  rif: string | null;
  tipo: string | null;
  direccion: string | null;
  edo_ciudad: string | null;
  telefonos: string | null;
  contacto: string | null;
  email: string | null;
}

export interface CatalogEntity extends Entity {
  estado: string;
  ciudad: string;
}

interface InternalEntity extends CatalogEntity {
  _haystack: string;
}

interface CatalogState {
  items: InternalEntity[];
  byCode: Map<string, CatalogEntity>;
  byRif: Map<string, string>;
  byName: Map<string, string>;
  byLooseName: Map<string, string>;
  facets: {
    tipos: Array<{ value: string; count: number }>;
    estados: Array<{ value: string; count: number }>;
  };
  fetchedAt: string;
  loadedAt: number;
}

let state: CatalogState | null = null;
let loading: Promise<CatalogState> | null = null;
let lastError: string | null = null;
let staleWarning: string | null = null;
let lastSyncInfo: { fetchedAt: string; count: number; source: 'network' | 'disk' | 'stale' } | null = null;

/* ------------------------------------------------------------------ */
/* Filtro maestro: vistas visibles y facetas filtradas                  */
/* ------------------------------------------------------------------ */

let visibleItemsCache: { key: string; items: InternalEntity[] } | null = null;
let facetsCache = new Map<string, { total: number; fetchedAt: string; tipos: Array<{ value: string; count: number }>; estados: Array<{ value: string; count: number }> }>();

function getVisibleItems(catalog: CatalogState): InternalEntity[] {
  const key = `${catalog.fetchedAt}|${getMasterFilterRevision()}`;
  if (visibleItemsCache && visibleItemsCache.key === key) return visibleItemsCache.items;
  const items = catalog.items.filter((item) => !isExcludedByMasterFilter(item));
  visibleItemsCache = { key, items };
  return items;
}

function buildFacets(catalog: CatalogState, segment?: string): { total: number; fetchedAt: string; tipos: Array<{ value: string; count: number }>; estados: Array<{ value: string; count: number }> } {
  const key = `${catalog.fetchedAt}|${getMasterFilterRevision()}|${segment ?? 'all'}`;
  const cached = facetsCache.get(key);
  if (cached) return cached;
  const items = getVisibleItems(catalog).filter((item) => (segment === 'comercial' ? isExplorerEntityType(item.tipo) : true));
  const tipoCounts = new Map<string, number>();
  const estadoCounts = new Map<string, number>();
  for (const item of items) {
    const tipo = item.tipo || 'Sin clasificar';
    const estado = item.estado || 'Sin estado';
    tipoCounts.set(tipo, (tipoCounts.get(tipo) ?? 0) + 1);
    estadoCounts.set(estado, (estadoCounts.get(estado) ?? 0) + 1);
  }
  const result = {
    total: items.length,
    fetchedAt: catalog.fetchedAt,
    tipos: [...tipoCounts.entries()].map(([value, count]) => ({ value, count })).sort((a, b) => b.count - a.count || a.value.localeCompare(b.value, 'es')),
    estados: [...estadoCounts.entries()].map(([value, count]) => ({ value, count })).sort((a, b) => b.count - a.count || a.value.localeCompare(b.value, 'es')),
  };
  facetsCache.set(key, result);
  if (facetsCache.size > 12) {
    const first = facetsCache.keys().next().value;
    if (first !== undefined) facetsCache.delete(first);
  }
  return result;
}

export async function getCatalogFacets(segment?: string) {
  const catalog = await ensureCatalog();
  return buildFacets(catalog, segment);
}

export interface CatalogMasterFilterStats {
  totalEntities: number;
  visibleEntities: number;
  hiddenEntities: number;
  hiddenByType: Array<{ tipo: string; count: number }>;
  typeOptions: Array<{ value: string; count: number; selected: boolean }>;
  hiddenSample: Array<{ cod_sicm: string; razon_social: string; tipo: string }>;
}

export async function getCatalogMasterFilterStats(): Promise<CatalogMasterFilterStats> {
  const catalog = await ensureCatalog();
  const filter = getMasterFilter();
  const selectedTypes = new Set(filter.excludedTypes.map((value) => normalizeText(value)));
  const typeCounts = new Map<string, number>();
  const hiddenTypeCounts = new Map<string, number>();
  const hiddenSample: Array<{ cod_sicm: string; razon_social: string; tipo: string }> = [];
  let hidden = 0;
  for (const item of catalog.items) {
    const tipo = item.tipo?.trim() || 'Sin clasificar';
    typeCounts.set(tipo, (typeCounts.get(tipo) ?? 0) + 1);
    if (isExcludedByMasterFilter(item)) {
      hidden += 1;
      hiddenTypeCounts.set(tipo, (hiddenTypeCounts.get(tipo) ?? 0) + 1);
      if (hiddenSample.length < 30) {
        hiddenSample.push({ cod_sicm: item.cod_sicm, razon_social: item.razon_social, tipo });
      }
    }
  }
  return {
    totalEntities: catalog.items.length,
    visibleEntities: catalog.items.length - hidden,
    hiddenEntities: hidden,
    hiddenByType: [...hiddenTypeCounts.entries()]
      .map(([tipo, count]) => ({ tipo, count }))
      .sort((a, b) => b.count - a.count || a.tipo.localeCompare(b.tipo, 'es'))
      .slice(0, 12),
    typeOptions: [...typeCounts.entries()]
      .map(([value, count]) => ({ value, count, selected: selectedTypes.has(normalizeText(value)) }))
      .sort((a, b) => b.count - a.count || a.value.localeCompare(b.value, 'es')),
    hiddenSample: hiddenSample.sort((a, b) => a.razon_social.localeCompare(b.razon_social, 'es')),
  };
}

export function normalizeText(value: unknown): string {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/* ------------------------------------------------------------------ */
/* Segmento comercial del explorador y canales de distribución         */
/* ------------------------------------------------------------------ */

/** Tipos de entidad visibles en el Explorador de envíos y en el Directorio. */
export const EXPLORER_ENTITY_TYPES = [
  'Farmacias Comerciales',
  'Droguerias',
  'Farmacia Comunitaria',
  'Centros de Salud',
  'Consultorio Popular Tipo I (C.P.T.I)',
  'Consultorio Popular Tipo II (C.P.T.II)',
  'Consultorio Popular Tipo III (C.P.T.III)',
  'Casas Naturistas',
  'Persona Natural',
  'Farmacias No Registradas en SACS',
  'Almacenes',
  'Clinicas Privadas',
  'Botica',
  'Operador Logistico',
  'Operador Logistico en Revision',
  'Distribuidores',
  'Distribuidores Reactivos Equipos y MMQX',
  'Droguerias en Revision',
  'Medicina Veterinaria',
];

const EXPLORER_TYPE_SET = new Set(EXPLORER_ENTITY_TYPES.map((type) => normalizeText(type)));

export function isExplorerEntityType(tipo: string | null | undefined): boolean {
  return EXPLORER_TYPE_SET.has(normalizeText(tipo ?? ''));
}

/** Tipos que representan droguerías, distribuidores, operadores logísticos o almacenes. */
const DISTRIBUTION_CHANNEL_TYPES = [
  'Droguerias',
  'Droguerias en Revision',
  'Centro de Distribucion',
  'Distribuidores',
  'Distribuidores Reactivos Equipos y MMQX',
  'Operador Logistico',
  'Operador Logistico en Revision',
  'Almacenes',
];

const DISTRIBUTION_CHANNEL_SET = new Set(DISTRIBUTION_CHANNEL_TYPES.map((type) => normalizeText(type)));

export function isDistributionChannelType(tipo: string | null | undefined): boolean {
  return DISTRIBUTION_CHANNEL_SET.has(normalizeText(tipo ?? ''));
}

function splitLocation(edoCiudad: string | null | undefined): { estado: string; ciudad: string } {
  const raw = String(edoCiudad ?? '').trim();
  if (!raw) return { estado: '', ciudad: '' };
  const sep = raw.indexOf('/');
  if (sep === -1) return { estado: raw, ciudad: '' };
  return { estado: raw.slice(0, sep).trim(), ciudad: raw.slice(sep + 1).trim() };
}

function makeInternal(entity: Entity): InternalEntity {
  const { estado, ciudad } = splitLocation(entity.edo_ciudad);
  const clean = (v: unknown) => (v === undefined ? null : (v as string | null));
  const normalized: CatalogEntity = {
    cod_sicm: String(entity.cod_sicm ?? '').trim(),
    razon_social: String(entity.razon_social ?? '').trim(),
    rif: clean(entity.rif),
    tipo: clean(entity.tipo),
    direccion: clean(entity.direccion),
    edo_ciudad: clean(entity.edo_ciudad),
    telefonos: clean(entity.telefonos),
    contacto: clean(entity.contacto),
    email: clean(entity.email),
    estado,
    ciudad,
  };
  const haystack = normalizeText(
    [normalized.razon_social, normalized.cod_sicm, normalized.rif, normalized.tipo, normalized.estado, normalized.ciudad]
      .filter(Boolean)
      .join(' '),
  );
  return { ...normalized, _haystack: haystack };
}

export function toPublicEntity(entity: CatalogEntity): CatalogEntity {
  return {
    cod_sicm: entity.cod_sicm,
    razon_social: entity.razon_social,
    rif: entity.rif,
    tipo: entity.tipo,
    direccion: entity.direccion,
    edo_ciudad: entity.edo_ciudad,
    telefonos: entity.telefonos,
    contacto: entity.contacto,
    email: entity.email,
    estado: entity.estado,
    ciudad: entity.ciudad,
  };
}

function buildState(rawItems: Entity[], fetchedAt: string): CatalogState {
  const seen = new Set<string>();
  const items: InternalEntity[] = [];
  for (const raw of rawItems) {
    const internal = makeInternal(raw);
    if (!internal.cod_sicm || seen.has(internal.cod_sicm)) continue;
    seen.add(internal.cod_sicm);
    items.push(internal);
  }
  items.sort((a, b) => a.razon_social.localeCompare(b.razon_social, 'es'));

  const byCode = new Map<string, CatalogEntity>();
  const byRif = new Map<string, string>();
  const byName = new Map<string, string>();
  const byLooseName = new Map<string, string>();
  const looseCounts = new Map<string, number>();
  const looseKey = (value: string) =>
    value
      .replace(/\b(c\.?a|s\.?a|s\.?r\.?l|f\.?p|ca|sa)\b\.?/g, ' ')
      .replace(/[^a-z0-9 ]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  const tipoCounts = new Map<string, number>();
  const estadoCounts = new Map<string, number>();
  for (const item of items) {
    const { _haystack, ...publicItem } = item;
    byCode.set(item.cod_sicm, publicItem);
    const rifKey = normalizeText(item.rif ?? '').replace(/\s+/g, '');
    const rifDigits = rifKey.replace(/[^a-z0-9]/g, '');
    if (rifKey && !byRif.has(rifKey)) byRif.set(rifKey, item.cod_sicm);
    if (rifDigits && !byRif.has(rifDigits)) byRif.set(rifDigits, item.cod_sicm);
    const nameKey = normalizeText(item.razon_social);
    if (nameKey && !byName.has(nameKey)) byName.set(nameKey, item.cod_sicm);
    const loose = nameKey ? looseKey(nameKey) : '';
    if (loose.length >= 6) {
      looseCounts.set(loose, (looseCounts.get(loose) ?? 0) + 1);
      byLooseName.set(loose, item.cod_sicm);
    }
    const tipo = item.tipo || 'Sin clasificar';
    const estado = item.estado || 'Sin estado';
    tipoCounts.set(tipo, (tipoCounts.get(tipo) || 0) + 1);
    estadoCounts.set(estado, (estadoCounts.get(estado) || 0) + 1);
  }

  const facets = {
    tipos: [...tipoCounts.entries()].map(([value, count]) => ({ value, count })).sort((a, b) => b.count - a.count),
    estados: [...estadoCounts.entries()].map(([value, count]) => ({ value, count })).sort((a, b) => b.count - a.count),
  };

  for (const [key, count] of looseCounts) {
    if (count !== 1) byLooseName.delete(key);
  }
  return { items, byCode, byRif, byName, byLooseName, facets, fetchedAt, loadedAt: Date.now() };
}

function readDiskCache(): { items: Entity[]; fetchedAt: string } | null {
  try {
    if (!fs.existsSync(CATALOG_FILE)) return null;
    const parsed = JSON.parse(fs.readFileSync(CATALOG_FILE, 'utf8')) as { items?: Entity[]; fetchedAt?: string };
    if (!Array.isArray(parsed.items) || parsed.items.length === 0) return null;
    return { items: parsed.items, fetchedAt: parsed.fetchedAt || new Date(0).toISOString() };
  } catch (error) {
    console.warn('[catalog] no se pudo leer caché en disco:', (error as Error).message);
    return null;
  }
}

function writeDiskCache(items: Entity[], fetchedAt: string): void {
  try {
    fs.mkdirSync(CACHE_DIR, { recursive: true });
    const tmp = `${CATALOG_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ fetchedAt, items }));
    fs.renameSync(tmp, CATALOG_FILE);
  } catch (error) {
    console.warn('[catalog] no se pudo escribir caché en disco:', (error as Error).message);
  }
}

async function fetchAllEntities(): Promise<Entity[]> {
  const all: Entity[] = [];
  const maxPages = 100;
  for (let page = 0; page < maxPages; page++) {
    const offset = page * PAGE_SIZE;
    const batch = await sicmGet<Entity[]>('export/entidades', { limit: PAGE_SIZE, offset });
    if (!Array.isArray(batch)) throw new Error('Respuesta inesperada de export/entidades');
    all.push(...batch);
    console.log(`[catalog] sincronizadas ${all.length} entidades (página ${page + 1})`);
    if (batch.length < PAGE_SIZE) break;
  }
  if (all.length === 0) throw new Error('El catálogo de entidades llegó vacío');
  return all;
}

async function fetchAndBuild(): Promise<CatalogState> {
  try {
    const items = await fetchAllEntities();
    const fetchedAt = new Date().toISOString();
    writeDiskCache(items, fetchedAt);
    lastError = null;
    staleWarning = null;
    lastSyncInfo = { fetchedAt, count: items.length, source: 'network' };
    console.log(`[catalog] catálogo listo: ${items.length} entidades`);
    return buildState(items, fetchedAt);
  } catch (error) {
    lastError = (error as Error).message;
    if (state) {
      staleWarning = `No se pudo sincronizar con la API (${lastError}). Usando catálogo en caché de ${state.fetchedAt}.`;
      lastSyncInfo = { fetchedAt: state.fetchedAt, count: state.items.length, source: 'stale' };
      console.warn('[catalog] usando catálogo en memoria desactualizado:', lastError);
      return state;
    }
    const disk = readDiskCache();
    if (disk) {
      staleWarning = `No se pudo sincronizar con la API (${lastError}). Usando caché local de ${disk.fetchedAt}.`;
      lastSyncInfo = { fetchedAt: disk.fetchedAt, count: disk.items.length, source: 'stale' };
      console.warn('[catalog] usando caché en disco desactualizada:', lastError);
      return buildState(disk.items, disk.fetchedAt);
    }
    throw new Error(`Catálogo no disponible: ${lastError}`);
  }
}

function startRefresh(): Promise<CatalogState> {
  if (loading) return loading;
  loading = fetchAndBuild()
    .then((next) => {
      state = next;
      return next;
    })
    .catch((error) => {
      if (state) {
        console.warn('[catalog] no se pudo refrescar el catálogo; se mantiene la caché local:', (error as Error).message);
        return state;
      }
      throw error;
    })
    .finally(() => {
      loading = null;
    });
  return loading;
}

export async function ensureCatalog(force = false): Promise<CatalogState> {
  if (!force && state) {
    const age = Date.now() - state.loadedAt;
    if (age < CATALOG_TTL_MS) return state;
    // Caché vencida: se sirve inmediatamente el catálogo disponible y se refresca en segundo plano.
    void startRefresh().catch(() => undefined);
    return state;
  }

  // Caché en disco: carga instantánea. Si está vencida, se sirve y se refresca en segundo plano.
  if (!force && !state) {
    const disk = readDiskCache();
    if (disk) {
      state = buildState(disk.items, disk.fetchedAt);
      lastSyncInfo = { fetchedAt: disk.fetchedAt, count: disk.items.length, source: 'disk' };
      const age = Date.now() - Date.parse(disk.fetchedAt);
      if (Number.isFinite(age) && age >= 0 && age < CATALOG_TTL_MS) {
        staleWarning = null;
        console.log(`[catalog] cargado desde caché local: ${disk.items.length} entidades (${disk.fetchedAt})`);
      } else {
        console.log(`[catalog] caché local vencida; se sirve mientras se refresca en segundo plano: ${disk.items.length} entidades`);
        void startRefresh().catch(() => undefined);
      }
      return state;
    }
  }

  if (loading) return loading;
  return startRefresh();
}

export function getLoadedCatalog(): CatalogState | null {
  return state;
}

export function catalogInfo() {
  return {
    loaded: Boolean(state),
    loading: Boolean(loading),
    count: state ? getVisibleItems(state).length : 0,
    rawCount: state?.items.length ?? 0,
    hiddenCount: state ? state.items.length - getVisibleItems(state).length : 0,
    fetchedAt: state?.fetchedAt ?? lastSyncInfo?.fetchedAt ?? null,
    source: lastSyncInfo?.source ?? null,
    ttlMinutes: Math.round(CATALOG_TTL_MS / 60000),
    lastError,
    staleWarning,
    facets: state ? buildFacets(state) : null,
  };
}

export interface CatalogSearchParams {
  q?: string;
  tipo?: string;
  estado?: string;
  segmento?: 'comercial';
  page?: number;
  pageSize?: number;
  sort?: 'name' | 'name_desc' | 'cod' | 'relevance';
  rank?: boolean;
}

export interface CatalogSearchResult {
  items: CatalogEntity[];
  total: number;
  page: number;
  pageSize: number;
  pages: number;
  tookMs: number;
}


/** Puntuación de relevancia para búsquedas typeahead (nombre > código/RIF > tipo/ubicación). */
function relevanceScore(item: InternalEntity, qNorm: string, tokens: string[]): number {
  const name = normalizeText(item.razon_social);
  const code = normalizeText(item.cod_sicm);
  const rif = normalizeText(item.rif ?? '');
  let score = 0;

  if (qNorm) {
    if (name === qNorm) score += 1200;
    else if (name.startsWith(qNorm)) score += 520;
    else if (name.includes(qNorm)) score += 280;
    if (code === qNorm) score += 1000;
    else if (code.startsWith(qNorm)) score += 340;
    if (rif) {
      if (rif === qNorm) score += 900;
      else if (rif.startsWith(qNorm)) score += 240;
    }
  }

  const words = name.split(/[^a-z0-9]+/).filter(Boolean);
  for (const token of tokens) {
    if (words.some((word) => word.startsWith(token))) score += 95;
    else if (name.includes(token)) score += 48;
    else if (code.startsWith(token) || rif.startsWith(token)) score += 32;
  }

  if (tokens.length && tokens.every((token) => name.includes(token))) score += 140;
  if (tokens.length && tokens.every((token) => words.some((word) => word.startsWith(token)))) score += 90;

  // Desempate suave: nombres más cortos primero
  score -= Math.min(name.length, 120) * 0.15;
  return score;
}

export async function searchCatalog(params: CatalogSearchParams): Promise<CatalogSearchResult> {
  const started = Date.now();
  const catalog = await ensureCatalog();
  const q = normalizeText(params.q || '');
  const tokens = q ? q.split(' ').filter(Boolean) : [];
  const tipo = params.tipo?.trim();
  const estado = params.estado?.trim();

  const commercialSegment = params.segmento === 'comercial';
  const visibleCatalogItems = getVisibleItems(catalog);
  const baseItems = commercialSegment
    ? visibleCatalogItems.filter((item) => isExplorerEntityType(item.tipo))
    : visibleCatalogItems;
  let filtered: InternalEntity[];
  if (!tokens.length && !tipo && !estado) {
    filtered = baseItems;
  } else {
    filtered = baseItems.filter((item) => {
      if (tipo && (item.tipo || 'Sin clasificar') !== tipo) return false;
      if (estado && (item.estado || 'Sin estado') !== estado) return false;
      if (tokens.length) {
        for (const token of tokens) if (!item._haystack.includes(token)) return false;
      }
      return true;
    });
  }

  const useRelevance = Boolean(params.rank) || params.sort === 'relevance';
  if (useRelevance && tokens.length) {
    const scores = new Map<string, number>();
    for (const item of filtered) scores.set(item.cod_sicm, relevanceScore(item, q, tokens));
    filtered = [...filtered].sort(
      (a, b) =>
        (scores.get(b.cod_sicm) ?? 0) - (scores.get(a.cod_sicm) ?? 0) ||
        a.razon_social.localeCompare(b.razon_social, 'es'),
    );
  } else if (params.sort === 'cod') {
    filtered = [...filtered].sort((a, b) => a.cod_sicm.localeCompare(b.cod_sicm, undefined, { numeric: true }));
  } else if (params.sort === 'name_desc') {
    filtered = [...filtered].sort((a, b) => b.razon_social.localeCompare(a.razon_social, 'es'));
  }

  const pageSize = Math.min(Math.max(Math.round(params.pageSize || 25), 1), 200);
  const total = filtered.length;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(Math.max(Math.round(params.page || 1), 1), pages);
  const start = (page - 1) * pageSize;
  const items = filtered.slice(start, start + pageSize).map(toPublicEntity);

  return { items, total, page, pageSize, pages, tookMs: Date.now() - started };
}

export interface CatalogLocationMatch {
  estado: string;
  ciudad: string | null;
  label: string;
}

interface CatalogPlaceIndex {
  fetchedAt: string;
  states: Array<{ norm: string; estado: string; count: number }>;
  cities: Array<{ norm: string; ciudad: string; estado: string; count: number }>;
}

let placeIndexCache: CatalogPlaceIndex | null = null;

function placeNorm(value: unknown): string {
  return normalizeText(value).replace(/[^a-z0-9]+/g, ' ').trim();
}

function getPlaceIndex(catalog: CatalogState): CatalogPlaceIndex {
  const indexKey = `${catalog.fetchedAt}|${getMasterFilterRevision()}`;
  if (placeIndexCache && placeIndexCache.fetchedAt === indexKey) return placeIndexCache;
  const stateMap = new Map<string, { estado: string; count: number }>();
  const cityMap = new Map<string, { norm: string; ciudad: string; estado: string; count: number }>();
  for (const item of getVisibleItems(catalog)) {
    const estado = String(item.estado ?? '').trim();
    if (!estado || estado === 'Sin estado') continue;
    const estadoNorm = placeNorm(estado);
    if (!estadoNorm) continue;
    const stateEntry = stateMap.get(estadoNorm) ?? { estado, count: 0 };
    stateEntry.count += 1;
    stateMap.set(estadoNorm, stateEntry);
    const ciudad = String(item.ciudad ?? '').trim();
    if (!ciudad || ciudad === 'Sin ciudad') continue;
    const ciudadNorm = placeNorm(ciudad);
    if (!ciudadNorm) continue;
    const key = `${estadoNorm}|${ciudadNorm}`;
    const cityEntry = cityMap.get(key) ?? { norm: ciudadNorm, ciudad, estado, count: 0 };
    cityEntry.count += 1;
    cityMap.set(key, cityEntry);
  }
  placeIndexCache = {
    fetchedAt: indexKey,
    states: [...stateMap.entries()].map(([norm, entry]) => ({ norm, estado: entry.estado, count: entry.count })),
    cities: [...cityMap.values()],
  };
  return placeIndexCache;
}

/** Detecta ciudades o estados venezolanos mencionados en una pregunta usando el catálogo local. */
export async function detectCatalogLocations(question: string, max = 2): Promise<CatalogLocationMatch[]> {
  const catalog = await ensureCatalog();
  const index = getPlaceIndex(catalog);
  const q = ` ${placeNorm(question)} `;
  if (q.trim().length < 3) return [];
  const has = (phrase: string) => phrase.length >= 4 && q.includes(` ${phrase} `);
  const cityMatches = index.cities
    .filter((city) => has(city.norm))
    .sort((a, b) => b.norm.length - a.norm.length || b.count - a.count);
  const stateMatches = index.states
    .filter((state) => has(state.norm) && !cityMatches.some((city) => placeNorm(city.estado) === state.norm))
    .sort((a, b) => b.norm.length - a.norm.length || b.count - a.count);
  const matches: CatalogLocationMatch[] = [
    ...cityMatches.map((city) => ({
      estado: city.estado,
      ciudad: city.ciudad,
      label: `${city.ciudad}, ${city.estado}`,
    })),
    ...stateMatches.map((state) => ({
      estado: state.estado,
      ciudad: null,
      label: state.estado,
    })),
  ];
  const seen = new Set<string>();
  const unique: CatalogLocationMatch[] = [];
  for (const match of matches) {
    const key = `${placeNorm(match.estado)}|${match.ciudad ? placeNorm(match.ciudad) : '*'}`;
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(match);
    if (unique.length >= max) break;
  }
  return unique;
}

/** Entidades del catálogo local ubicadas en una ciudad/estado detectado. */
export async function listCatalogAtLocation(location: CatalogLocationMatch): Promise<CatalogEntity[]> {
  const catalog = await ensureCatalog();
  const estadoNorm = placeNorm(location.estado);
  const ciudadNorm = location.ciudad ? placeNorm(location.ciudad) : null;
  return getVisibleItems(catalog).filter(
    (item) =>
      placeNorm(item.estado) === estadoNorm &&
      (ciudadNorm === null || placeNorm(item.ciudad) === ciudadNorm),
  );
}

export interface CatalogMarketSummary {
  totalEntities: number;
  pharmacyEntities: number;
  states: number;
  cities: number;
  topTypes: Array<{ tipo: string; count: number }>;
  topStatesByPharmacies: Array<{ estado: string; farmacias: number; totalEntidades: number }>;
  topCitiesByPharmacies: Array<{ ciudad: string; estado: string; farmacias: number; totalEntidades: number }>;
}

let marketSummaryCache: { fetchedAt: string; summary: CatalogMarketSummary } | null = null;

function isPharmacyTypeValue(tipo: unknown): boolean {
  return /farmacia|droguer|botica/.test(placeNorm(tipo));
}

export async function getCatalogMarketSummary(): Promise<CatalogMarketSummary> {
  const catalog = await ensureCatalog();
  const summaryKey = `${catalog.fetchedAt}|${getMasterFilterRevision()}`;
  if (marketSummaryCache && marketSummaryCache.fetchedAt === summaryKey) return marketSummaryCache.summary;
  const states = new Set<string>();
  const cities = new Set<string>();
  const typeCounts = new Map<string, number>();
  const stateStats = new Map<string, { estado: string; farmacias: number; totalEntidades: number }>();
  const cityStats = new Map<string, { ciudad: string; estado: string; farmacias: number; totalEntidades: number }>();
  let pharmacyEntities = 0;
  const visible = getVisibleItems(catalog);
  for (const item of visible) {
    const tipo = item.tipo?.trim() || 'Sin clasificar';
    typeCounts.set(tipo, (typeCounts.get(tipo) ?? 0) + 1);
    const isPharmacy = isPharmacyTypeValue(tipo);
    if (isPharmacy) pharmacyEntities += 1;
    const estado = item.estado?.trim();
    if (estado && estado !== 'Sin estado') {
      states.add(placeNorm(estado));
      const ciudad = item.ciudad?.trim();
      if (ciudad && ciudad !== 'Sin ciudad') {
        const cityKey = `${placeNorm(estado)}|${placeNorm(ciudad)}`;
        cities.add(cityKey);
        const cityEntry = cityStats.get(cityKey) ?? { ciudad, estado, farmacias: 0, totalEntidades: 0 };
        cityEntry.totalEntidades += 1;
        if (isPharmacy) cityEntry.farmacias += 1;
        cityStats.set(cityKey, cityEntry);
      }
      const key = placeNorm(estado);
      const entry = stateStats.get(key) ?? { estado, farmacias: 0, totalEntidades: 0 };
      entry.totalEntidades += 1;
      if (isPharmacy) entry.farmacias += 1;
      stateStats.set(key, entry);
    }
  }
  const summary: CatalogMarketSummary = {
    totalEntities: visible.length,
    pharmacyEntities,
    states: states.size,
    cities: cities.size,
    topTypes: [...typeCounts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'es'))
      .slice(0, 8)
      .map(([tipo, count]) => ({ tipo, count })),
    topStatesByPharmacies: [...stateStats.values()]
      .sort((a, b) => b.farmacias - a.farmacias || b.totalEntidades - a.totalEntidades || a.estado.localeCompare(b.estado, 'es'))
      .slice(0, 8),
    topCitiesByPharmacies: [...cityStats.values()]
      .sort(
        (a, b) =>
          b.farmacias - a.farmacias ||
          b.totalEntidades - a.totalEntidades ||
          a.ciudad.localeCompare(b.ciudad, 'es') ||
          a.estado.localeCompare(b.estado, 'es'),
      )
      .slice(0, 8),
  };
  marketSummaryCache = { fetchedAt: summaryKey, summary };
  return summary;
}

export interface CatalogTypeRequest {
  key: string;
  label: string;
}

export interface CatalogTypeSummary {
  label: string;
  total: number;
  byType: Array<{ tipo: string; count: number }>;
  topStates: Array<{ estado: string; count: number }>;
  topCities: Array<{ ciudad: string; estado: string; count: number }>;
}

export function detectCatalogTypeRequest(question: string): CatalogTypeRequest | null {
  const q = placeNorm(question);
  if (/farmacias? comerciales?/.test(q)) return { key: 'farmacias_comerciales', label: 'farmacias comerciales' };
  if (/farmacias? comunitarias?/.test(q)) return { key: 'farmacias_comunitarias', label: 'farmacias comunitarias' };
  if (/farmacias? hospitalarias?/.test(q)) return { key: 'farmacias_hospitalarias', label: 'farmacias hospitalarias' };
  if (/farmacias? no registradas?/.test(q)) return { key: 'farmacias_no_registradas', label: 'farmacias no registradas' };
  if (/droguerias?/.test(q)) return { key: 'droguerias', label: 'droguerías' };
  if (/boticas?/.test(q)) return { key: 'boticas', label: 'boticas' };
  if (/consultorios? populares?/.test(q)) return { key: 'consultorios_populares', label: 'consultorios populares' };
  if (/visitadores? medicos?/.test(q)) return { key: 'visitadores_medicos', label: 'visitadores médicos' };
  if (/farmacias?/.test(q)) return { key: 'farmacias', label: 'farmacias, droguerías y boticas' };
  return null;
}

export function catalogTypeMatches(key: string, tipoNorm: string): boolean {
  switch (key) {
    case 'farmacias_comerciales':
      return tipoNorm === 'farmacias comerciales';
    case 'farmacias_comunitarias':
      return tipoNorm.includes('farmacia comunitaria');
    case 'farmacias_hospitalarias':
      return tipoNorm.includes('farmacia hospitalaria');
    case 'farmacias_no_registradas':
      return tipoNorm.includes('farmacias no registradas');
    case 'droguerias':
      return tipoNorm.includes('droguer');
    case 'boticas':
      return tipoNorm.includes('botica');
    case 'consultorios_populares':
      return tipoNorm.startsWith('consultorio popular');
    case 'visitadores_medicos':
      return tipoNorm.includes('visitadores medicos');
    case 'farmacias':
      return /farmacia|droguer|botica/.test(tipoNorm);
    default:
      return false;
  }
}

export async function getCatalogTypeSummary(request: CatalogTypeRequest): Promise<CatalogTypeSummary> {
  const catalog = await ensureCatalog();
  const byTypeMap = new Map<string, number>();
  const stateMap = new Map<string, number>();
  const cityMap = new Map<string, { ciudad: string; estado: string; count: number }>();
  let total = 0;
  for (const item of getVisibleItems(catalog)) {
    const tipo = item.tipo?.trim() || 'Sin clasificar';
    if (!catalogTypeMatches(request.key, placeNorm(tipo))) continue;
    total += 1;
    byTypeMap.set(tipo, (byTypeMap.get(tipo) ?? 0) + 1);
    const estado = item.estado?.trim();
    if (estado && estado !== 'Sin estado') {
      stateMap.set(estado, (stateMap.get(estado) ?? 0) + 1);
      const ciudad = item.ciudad?.trim();
      if (ciudad && ciudad !== 'Sin ciudad') {
        const key = `${placeNorm(estado)}|${placeNorm(ciudad)}`;
        const entry = cityMap.get(key) ?? { ciudad, estado, count: 0 };
        entry.count += 1;
        cityMap.set(key, entry);
      }
    }
  }
  return {
    label: request.label,
    total,
    byType: [...byTypeMap.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'es'))
      .slice(0, 8)
      .map(([tipo, count]) => ({ tipo, count })),
    topStates: [...stateMap.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'es'))
      .slice(0, 6)
      .map(([estado, count]) => ({ estado, count })),
    topCities: [...cityMap.values()]
      .sort((a, b) => b.count - a.count || a.ciudad.localeCompare(b.ciudad, 'es') || a.estado.localeCompare(b.estado, 'es'))
      .slice(0, 6),
  };
}

export async function listCatalogPharmacies(): Promise<CatalogEntity[]> {
  const catalog = await ensureCatalog();
  return getVisibleItems(catalog).filter((item) => isPharmacyTypeValue(item.tipo));
}

export async function listVisibleCatalogItems(): Promise<CatalogEntity[]> {
  const catalog = await ensureCatalog();
  return getVisibleItems(catalog).map(toPublicEntity);
}

export async function lookupCodes(codes: string[]): Promise<CatalogEntity[]> {
  const catalog = await ensureCatalog();
  const result: CatalogEntity[] = [];
  const seen = new Set<string>();
  for (const raw of codes) {
    const code = String(raw).trim();
    if (!code || seen.has(code)) continue;
    seen.add(code);
    const found = catalog.byCode.get(code);
    if (found && !isExcludedByMasterFilter(found)) result.push(found);
  }
  return result;
}

export function lookupCodesSync(codes: string[]): CatalogEntity[] {
  if (!state) return [];
  const result: CatalogEntity[] = [];
  const seen = new Set<string>();
  for (const raw of codes) {
    const code = String(raw).trim();
    if (!code || seen.has(code)) continue;
    seen.add(code);
    const found = state.byCode.get(code);
    if (found && !isExcludedByMasterFilter(found)) result.push(found);
  }
  return result;
}

export function isCatalogCodeExcluded(code: string | null | undefined): boolean {
  if (!code || !state) return false;
  const found = state.byCode.get(String(code));
  return Boolean(found && isExcludedByMasterFilter(found));
}

export function lookupName(code: string | null | undefined): string | null {
  if (!code || !state) return null;
  const found = state.byCode.get(String(code));
  if (!found || isExcludedByMasterFilter(found)) return null;
  return found.razon_social ?? null;
}

/**
 * Intenta enlazar un cliente del ERP externo con una entidad del catálogo
 * comercial por RIF o razón social (sin acentos ni signos). Devuelve null si
 * el catálogo no está cargado o no hay coincidencia.
 */
export function matchEntityCode(rif: string | null | undefined, name: string | null | undefined): string | null {
  if (!state) return null;
  const visibleCode = (code: string | undefined): string | null => {
    if (!code) return null;
    const found = state!.byCode.get(code);
    if (found && isExcludedByMasterFilter(found)) return null;
    return code;
  };
  const rifRaw = normalizeText(rif ?? '').replace(/\s+/g, '');
  if (rifRaw) {
    const digits = rifRaw.replace(/[^a-z0-9]/g, '');
    const found = state.byRif.get(rifRaw) ?? (digits ? state.byRif.get(digits) : undefined);
    const visible = visibleCode(found);
    if (visible) return visible;
  }
  const nameKey = normalizeText(name ?? '');
  if (nameKey) {
    const direct = state.byName.get(nameKey);
    const visibleDirect = visibleCode(direct);
    if (visibleDirect) return visibleDirect;
    // Coincidencia laxa: quita sufijos societarios habituales (C.A., S.A., etc.)
    const stripped = nameKey
      .replace(/\b(c\.?a|s\.?a|s\.?r\.?l|f\.?p|ca|sa)\b\.?/g, ' ')
      .replace(/[^a-z0-9 ]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (stripped.length >= 6) {
      const loose = state.byLooseName.get(stripped);
      const visibleLoose = visibleCode(loose);
      if (visibleLoose) return visibleLoose;
    }
  }
  return null;
}
