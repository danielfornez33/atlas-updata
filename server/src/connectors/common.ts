import type { ConnectorConfig, ConnectorFieldDef } from './types.js';
import { ConnectorError } from './types.js';
import type { ErpSnapshot } from '../erp.js';

export function text(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value).trim();
}

export function num(value: unknown): number {
  if (value === null || value === undefined || value === '') return 0;
  const parsed = Number(String(value).replace(',', '.'));
  return Number.isFinite(parsed) ? parsed : 0;
}

export function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export function normalizeBaseUrl(raw: unknown): string {
  let value = text(raw);
  if (!value) throw new ConnectorError('La URL del ERP es obligatoria.');
  if (!/^https?:\/\//i.test(value)) value = `https://${value}`;
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new ConnectorError('La URL del ERP no es válida.');
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) throw new ConnectorError('La URL del ERP debe usar http o https.');
  return value.replace(/\/+$/, '');
}

export async function fetchJson<T = unknown>(
  url: string,
  init: RequestInit = {},
  timeoutMs = 18_000,
): Promise<{ data: T; headers: Headers; status: number }> {
  let response: Response;
  try {
    response = await fetch(url, {
      ...init,
      headers: {
        Accept: 'application/json',
        'User-Agent': 'Updata/1.0 (ERP connector)',
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        ...(init.headers ?? {}),
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'error de red';
    throw new ConnectorError(`No se pudo conectar con ${url}: ${message}`);
  }
  const raw = await response.text();
  let data: unknown = null;
  if (raw) {
    try {
      data = JSON.parse(raw);
    } catch {
      data = raw;
    }
  }
  if (!response.ok) {
    const snippet = typeof data === 'string' ? data.slice(0, 200) : JSON.stringify(data).slice(0, 200);
    throw new ConnectorError(`El ERP respondió HTTP ${response.status}${snippet ? `: ${snippet}` : ''}`);
  }
  return { data: data as T, headers: response.headers, status: response.status };
}

export function basicAuth(username: string, password: string): string {
  return `Basic ${Buffer.from(`${username}:${password}`, 'utf8').toString('base64')}`;
}

/** Convierte fechas ISO, timestamps Unix (s/ms) o 'YYYY-MM-DD HH:mm:ss' a AAAA-MM-DD. */
export function dayKey(value: unknown): string {
  if (value === null || value === undefined || value === '') return '';
  if (typeof value === 'number' || /^\d{9,13}$/.test(String(value))) {
    const raw = Number(value);
    const ms = raw > 100_000_000_000 ? raw : raw * 1000;
    const date = new Date(ms);
    return Number.isFinite(date.getTime()) ? date.toISOString().slice(0, 10) : '';
  }
  const raw = String(value).trim();
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(raw);
  if (match) return match[1];
  const parsed = Date.parse(raw);
  if (!Number.isFinite(parsed)) return '';
  return new Date(parsed).toISOString().slice(0, 10);
}

export function addDays(day: string, days: number): string {
  const ts = Date.parse(`${day}T00:00:00Z`);
  if (!Number.isFinite(ts)) return day;
  return new Date(ts + days * 86_400_000).toISOString().slice(0, 10);
}

export function asArray<T = unknown>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

export function record(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

export function getPublic(config: ConnectorConfig, key: string): string {
  const value = config.publicConfig?.[key];
  return value === undefined || value === null ? '' : String(value).trim();
}

export function getBool(config: ConnectorConfig, key: string, fallback = false): boolean {
  const value = config.publicConfig?.[key];
  if (value === undefined || value === null || value === '') return fallback;
  if (typeof value === 'boolean') return value;
  return ['1', 'true', 'si', 'sí', 'yes', 'on'].includes(String(value).toLowerCase());
}

export function getSecret(config: ConnectorConfig, key: string): string {
  const value = config.secrets?.[key];
  return value === undefined || value === null ? '' : String(value).trim();
}

export function requireField(value: string, label: string): string {
  if (!value) throw new ConnectorError(`Falta el campo obligatorio «${label}».`);
  return value;
}

export function requireSecret(config: ConnectorConfig, key: string, label: string): string {
  return requireField(getSecret(config, key), label);
}

/** Ejecuta promesas con límite de concurrencia para no saturar el ERP del cliente. */
export async function mapLimit<T, R>(items: T[], limit: number, mapper: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let cursor = 0;
  async function worker(): Promise<void> {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      results[index] = await mapper(items[index], index);
    }
  }
  const workers = Array.from({ length: Math.min(Math.max(1, limit), Math.max(1, items.length)) }, () => worker());
  await Promise.all(workers);
  return results;
}

export function daysAgoKey(days: number): string {
  return new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
}

export function todayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

export function emptySnapshot(origen: string, version: string): ErpSnapshot {
  return {
    version,
    generado_en: new Date().toISOString(),
    origen,
    cuentas: [],
    productos: [],
    pedidos: [],
    cuentas_por_cobrar: [],
    cobros: [],
    inventario: [],
  };
}

export function assertSnapshotReady(snapshot: ErpSnapshot): void {
  if (!snapshot.cuentas.length) throw new ConnectorError('El conector no encontró clientes/farmacias en el ERP.');
  if (!snapshot.productos.length) throw new ConnectorError('El conector no encontró productos en el ERP.');
  if (!snapshot.pedidos.length) throw new ConnectorError('El conector no encontró pedidos o facturas en el ERP.');
}

export function pickSecretFields(defFields: ConnectorFieldDef[]): ConnectorFieldDef[] {
  return defFields.filter((field) => field.secret);
}
