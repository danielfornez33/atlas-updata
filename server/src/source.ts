import crypto from 'node:crypto';
import * as redisCache from './redisCache.js';

const BASE_URL = (process.env.SOURCE_BASE_URL || '').replace(/\/+$/, '');
const API_KEY = process.env.SOURCE_API_KEY || '';
const TIMEOUT_MS = Number(process.env.SOURCE_TIMEOUT_MS || 30000);
const MAX_CONCURRENCY = Number(process.env.SOURCE_MAX_CONCURRENCY || 5);

export class ApiError extends Error {
  status: number;
  detail: string;
  constructor(status: number, detail: string) {
    super(detail);
    this.name = 'ApiError';
    this.status = status;
    this.detail = detail;
  }
}

export type QueryValue = string | number | boolean | undefined | null | Array<string | number>;
export type Query = Record<string, QueryValue>;

export function isKeyConfigured(): boolean {
  return Boolean(API_KEY) && Boolean(BASE_URL) && !API_KEY.includes('reemplazar_por_clave_real');
}

const stats = {
  upstreamRequests: 0,
  upstreamErrors: 0,
  upstreamRetries: 0,
  lastError: null as string | null,
  lastErrorAt: null as string | null,
  totalUpstreamMs: 0,
};

export function upstreamStats() {
  return {
    ...stats,
    avgMs: stats.upstreamRequests ? Math.round(stats.totalUpstreamMs / stats.upstreamRequests) : 0,
  };
}

/* ------------------------------------------------------------------ */
/* Cache en memoria con deduplicación de peticiones en vuelo          */
/* ------------------------------------------------------------------ */

interface CacheEntry {
  value: unknown;
  expires: number;
  createdAt: number;
}

const MAX_CACHE_ENTRIES = 600;
const store = new Map<string, CacheEntry>();
const inflight = new Map<string, Promise<unknown>>();
const cacheStats = { hits: 0, misses: 0, dedup: 0, evictions: 0 };

export function cacheStatsSnapshot() {
  let live = 0;
  const now = Date.now();
  for (const entry of store.values()) if (entry.expires > now) live++;
  return {
    entries: store.size,
    liveEntries: live,
    inflight: inflight.size,
    ...cacheStats,
    redis: redisCache.redisStatus(),
  };
}

function pruneCache() {
  if (store.size <= MAX_CACHE_ENTRIES) return;
  const now = Date.now();
  for (const [key, entry] of store) {
    if (entry.expires <= now) {
      store.delete(key);
      cacheStats.evictions++;
    }
  }
  while (store.size > MAX_CACHE_ENTRIES) {
    const oldest = store.keys().next().value as string | undefined;
    if (oldest === undefined) break;
    store.delete(oldest);
    cacheStats.evictions++;
  }
}

function redisKey(key: string): string {
  return `updata:source:${crypto.createHash('sha256').update(key).digest('hex')}`;
}

export async function cached<T>(key: string, ttlMs: number, fn: () => Promise<T>): Promise<T> {
  const hit = store.get(key);
  if (hit && hit.expires > Date.now()) {
    cacheStats.hits++;
    return hit.value as T;
  }
  const pending = inflight.get(key);
  if (pending) {
    cacheStats.dedup++;
    return pending as Promise<T>;
  }
  const promise = (async () => {
    const remoteKey = redisKey(key);
    // Caché L2 compartida/persistente en Redis (sobrevive reinicios y múltiples instancias).
    const remote = await redisCache.redisGet<T>(remoteKey);
    if (remote.hit) {
      cacheStats.hits++;
      store.set(key, { value: remote.value, expires: Date.now() + ttlMs, createdAt: Date.now() });
      pruneCache();
      return remote.value;
    }
    cacheStats.misses++;
    const value = await fn();
    store.set(key, { value, expires: Date.now() + ttlMs, createdAt: Date.now() });
    pruneCache();
    void redisCache.redisSet(remoteKey, value, ttlMs);
    return value;
  })().finally(() => {
    inflight.delete(key);
  });
  inflight.set(key, promise);
  return promise;
}

/* ------------------------------------------------------------------ */
/* Cliente HTTP de la fuente                                                   */
/* ------------------------------------------------------------------ */

export function buildQueryString(query?: Query): string {
  if (!query) return '';
  const parts: string[] = [];
  for (const [key, raw] of Object.entries(query)) {
    if (raw === undefined || raw === null || raw === '') continue;
    const values = Array.isArray(raw) ? raw : [raw];
    for (const value of values) {
      if (value === undefined || value === null || value === '') continue;
      parts.push(`${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`);
    }
  }
  return parts.length ? `?${parts.join('&')}` : '';
}

export function stableCacheKey(path: string, query?: Query): string {
  if (!query) return path;
  const keys = Object.keys(query).sort();
  const normalized: Query = {};
  for (const key of keys) normalized[key] = query[key];
  return `${path}${buildQueryString(normalized)}`;
}

let active = 0;
const waiters: Array<() => void> = [];

async function acquire(): Promise<void> {
  if (active < MAX_CONCURRENCY) {
    active++;
    return;
  }
  await new Promise<void>((resolve) => waiters.push(resolve));
  active++;
}

function release(): void {
  active--;
  const next = waiters.shift();
  if (next) next();
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function parseRetryAfter(header: string | null): number {
  if (!header) return 0;
  const seconds = Number(header);
  if (Number.isFinite(seconds)) return Math.min(seconds * 1000, 10000);
  const date = Date.parse(header);
  if (Number.isFinite(date)) return Math.min(Math.max(date - Date.now(), 0), 10000);
  return 0;
}

const sleepJitter = () => 250 + Math.random() * 300;

export async function sicmGet<T = unknown>(path: string, query?: Query): Promise<T> {
  if (!isKeyConfigured()) {
    throw new ApiError(503, 'Fuente de datos no configurada en el servidor');
  }
  const cleanPath = path.replace(/^\/+/, '');
  const url = `${BASE_URL}/${cleanPath}${buildQueryString(query)}`;
  const maxAttempts = 3;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    await acquire();
    const started = Date.now();
    stats.upstreamRequests++;
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
      const response = await fetch(url, {
        method: 'GET',
        headers: {
          'X-API-Key': API_KEY,
          Accept: 'application/json',
          'User-Agent': 'Updata/1.0 (BFF)',
        },
        signal: controller.signal,
      }).finally(() => clearTimeout(timer));
      const elapsed = Date.now() - started;
      stats.totalUpstreamMs += elapsed;
      console.log(`[fuente] GET /${cleanPath} -> ${response.status} (${elapsed}ms)`);

      if (response.ok) {
        return (await response.json()) as T;
      }

      let detail = `Error ${response.status}`;
      try {
        const body = (await response.json()) as { detail?: string; error?: string; message?: string };
        detail = body?.detail || body?.error || body?.message || detail;
      } catch {
        // respuesta no JSON
      }

      const retryable = response.status === 429 || response.status >= 500;
      if (retryable && attempt < maxAttempts) {
        const retryAfter = parseRetryAfter(response.headers.get('retry-after'));
        const delay = retryAfter || (300 * 2 ** (attempt - 1) + sleepJitter());
        stats.upstreamRetries++;
        await sleep(delay);
        continue;
      }
      stats.upstreamErrors++;
      stats.lastError = `${response.status} ${detail}`;
      stats.lastErrorAt = new Date().toISOString();
      throw new ApiError(response.status, detail);
    } catch (error) {
      if (error instanceof ApiError) throw error;
      const elapsed = Date.now() - started;
      stats.totalUpstreamMs += elapsed;
      const isAbort = error instanceof Error && error.name === 'AbortError';
      if (attempt < maxAttempts) {
        stats.upstreamRetries++;
        console.warn(`[fuente] GET /${cleanPath} fallo de red (${isAbort ? 'timeout' : 'network'}), reintento ${attempt}`);
        await sleep(300 * 2 ** (attempt - 1) + sleepJitter());
        continue;
      }
      stats.upstreamErrors++;
      const detail = isAbort ? 'Tiempo de espera agotado con la fuente de datos' : 'No se pudo contactar la fuente de datos';
      stats.lastError = detail;
      stats.lastErrorAt = new Date().toISOString();
      throw new ApiError(502, detail);
    } finally {
      release();
    }
  }
  throw new ApiError(502, 'No se pudo contactar la fuente de datos');
}

export async function cachedGet<T = unknown>(
  path: string,
  query: Query | undefined,
  ttlMs: number,
  keyOverride?: string,
): Promise<T> {
  const key = keyOverride ? `${keyOverride}::${stableCacheKey(path, query)}` : stableCacheKey(path, query);
  return cached<T>(key, ttlMs, () => sicmGet<T>(path, query));
}

export function shortHash(value: string): string {
  return crypto.createHash('sha1').update(value).digest('hex').slice(0, 10);
}
