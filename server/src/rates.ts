import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './catalog.js';

/* ------------------------------------------------------------------ */
/* Tasas oficiales BCV: Dólar (USD) y Euro (EUR)                        */
/* ------------------------------------------------------------------ */

export interface BcvRate {
  code: 'USD' | 'EUR';
  label: string;
  value: number;
  updatedAt: string | null;
}

export interface BcvRatesPayload {
  source: 'BCV';
  fetchedAt: string;
  updatedAt: string | null;
  stale: boolean;
  usd: BcvRate | null;
  eur: BcvRate | null;
}

const RATES_FILE = path.join(DATA_DIR, 'rates.json');
const CACHE_TTL_MS = 15 * 60_000;
const FETCH_TIMEOUT_MS = 8_000;
const ENDPOINTS: Array<{ code: 'USD' | 'EUR'; label: string; url: string }> = [
  { code: 'USD', label: 'Dólar BCV', url: 'https://ve.dolarapi.com/v1/dolares/oficial' },
  { code: 'EUR', label: 'Euro BCV', url: 'https://ve.dolarapi.com/v1/euros/oficial' },
];

interface DiskCache {
  fetchedAt?: string;
  usd?: BcvRate | null;
  eur?: BcvRate | null;
}

let memoryCache: { payload: BcvRatesPayload; expiresAt: number } | null = null;
let inflight: Promise<BcvRatesPayload> | null = null;

function readDiskCache(): BcvRatesPayload | null {
  try {
    if (!fs.existsSync(RATES_FILE)) return null;
    const parsed = JSON.parse(fs.readFileSync(RATES_FILE, 'utf8')) as DiskCache;
    const usd = parsed.usd && Number.isFinite(parsed.usd.value) && parsed.usd.value > 0 ? parsed.usd : null;
    const eur = parsed.eur && Number.isFinite(parsed.eur.value) && parsed.eur.value > 0 ? parsed.eur : null;
    if (!usd && !eur) return null;
    const updatedAt = [usd?.updatedAt, eur?.updatedAt].filter((value): value is string => Boolean(value)).sort().at(-1) ?? null;
    return {
      source: 'BCV',
      fetchedAt: typeof parsed.fetchedAt === 'string' ? parsed.fetchedAt : new Date().toISOString(),
      updatedAt,
      stale: true,
      usd,
      eur,
    };
  } catch (error) {
    console.warn('[rates] no se pudo leer rates.json:', (error as Error).message);
    return null;
  }
}

function writeDiskCache(payload: BcvRatesPayload): void {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmp = `${RATES_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ fetchedAt: payload.fetchedAt, usd: payload.usd, eur: payload.eur }, null, 2));
    fs.renameSync(tmp, RATES_FILE);
  } catch (error) {
    console.warn('[rates] no se pudo guardar la caché de tasas:', (error as Error).message);
  }
}

function validValue(raw: unknown): number | null {
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

async function fetchRate(entry: { code: 'USD' | 'EUR'; label: string; url: string }): Promise<BcvRate | null> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const response = await fetch(entry.url, {
        headers: { Accept: 'application/json', 'User-Agent': 'Updata/1.0 (BFF)' },
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const body = (await response.json()) as Record<string, unknown>;
      const value = validValue(body.promedio) ?? validValue(body.venta) ?? validValue(body.compra);
      if (value === null) throw new Error('Respuesta sin tasa');
      const updatedAt = typeof body.fechaActualizacion === 'string' && body.fechaActualizacion ? body.fechaActualizacion : null;
      return {
        code: entry.code,
        label: entry.label,
        value: Math.round(value * 10000) / 10000,
        updatedAt,
      };
    } catch {
      if (attempt === 0) await new Promise((resolve) => setTimeout(resolve, 400));
    }
  }
  return null;
}

async function loadRates(force: boolean): Promise<BcvRatesPayload> {
  const now = Date.now();
  if (!force && memoryCache && memoryCache.expiresAt > now) {
    return { ...memoryCache.payload, stale: false };
  }
  if (!force && inflight) return inflight;

  const previous = readDiskCache();
  const task = (async () => {
    const results = await Promise.all(ENDPOINTS.map((entry) => fetchRate(entry)));
    const fetchedUsd = results.find((rate) => rate?.code === 'USD') ?? null;
    const fetchedEur = results.find((rate) => rate?.code === 'EUR') ?? null;
    const usd = fetchedUsd ?? previous?.usd ?? null;
    const eur = fetchedEur ?? previous?.eur ?? null;
    const usedFallback = Boolean((!fetchedUsd && previous?.usd) || (!fetchedEur && previous?.eur));
    const hasAny = Boolean(usd || eur);
    const payload: BcvRatesPayload = {
      source: 'BCV',
      fetchedAt: new Date().toISOString(),
      updatedAt:
        [usd?.updatedAt, eur?.updatedAt].filter((value): value is string => Boolean(value)).sort().at(-1) ?? null,
      stale: usedFallback,
      usd,
      eur,
    };
    if (hasAny) {
      memoryCache = {
        payload,
        // Si algún endpoint falló y se usó la última copia, reintenta antes.
        expiresAt: Date.now() + (usedFallback || !fetchedUsd || !fetchedEur ? 2 * 60_000 : CACHE_TTL_MS),
      };
      if (fetchedUsd || fetchedEur) writeDiskCache(payload);
    } else {
      memoryCache = { payload, expiresAt: Date.now() + 15_000 };
    }
    return payload;
  })();

  inflight = task;
  try {
    return await task;
  } finally {
    if (inflight === task) inflight = null;
  }
}

export async function getBcvRates(force = false): Promise<BcvRatesPayload> {
  return loadRates(force);
}
