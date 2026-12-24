import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DATA_DIR } from './catalog.js';
import { HttpError } from './workspace.js';
import * as tenants from './tenants.js';
import { runWithTenant } from './tenantContext.js';
import { registerStore, saveRegistered } from './persistence.js';
import type { NextFunction, Request, Response } from 'express';

/* ------------------------------------------------------------------ */
/* API pública v1: claves por organización con permisos (scopes)       */
/* ------------------------------------------------------------------ */

export type ApiScope =
  | 'catalog:read'
  | 'contacts:reveal'
  | 'credits:read'
  | 'erp:read'
  | 'erp:write'
  | 'rates:read';

export interface ApiScopeDef {
  key: ApiScope;
  label: string;
  description: string;
}

export const API_SCOPES: ApiScopeDef[] = [
  {
    key: 'catalog:read',
    label: 'Catálogo de empresas',
    description: 'Buscar, filtrar y consultar entidades y su inteligencia. Los datos de contacto permanecen protegidos.',
  },
  {
    key: 'contacts:reveal',
    label: 'Revelar contactos',
    description: 'Revelar teléfono, correo, dirección o contacto de una entidad consumiendo créditos de la organización.',
  },
  {
    key: 'credits:read',
    label: 'Créditos y plan',
    description: 'Consultar plan, saldo compartido, consumo y movimientos recientes de la organización.',
  },
  {
    key: 'erp:read',
    label: 'ERP: lectura',
    description: 'Consultar estado del ERP, snapshot normalizado y tablero gerencial de la organización.',
  },
  {
    key: 'erp:write',
    label: 'ERP: sincronización',
    description: 'Enviar o reemplazar el snapshot del ERP y el estado de sincronización de la organización.',
  },
  {
    key: 'rates:read',
    label: 'Tasas BCV',
    description: 'Consultar las tasas oficiales de Dólar y Euro publicadas por el BCV.',
  },
];

const SCOPE_KEYS = API_SCOPES.map((scope) => scope.key);
const SCOPE_SET = new Set<string>(SCOPE_KEYS);
const API_KEYS_FILE = path.join(DATA_DIR, 'api_keys.json');

export interface ApiKeyPublic {
  id: string;
  tenantId: string;
  name: string;
  scopes: ApiScope[];
  active: boolean;
  prefix: string;
  preview: string;
  createdAt: string;
  createdBy: string;
  createdByName: string;
  lastUsedAt: string | null;
  expiresAt: string | null;
}

interface ApiKeyRecord extends ApiKeyPublic {
  keyHash: string;
}

interface ApiKeyStore {
  keys: ApiKeyRecord[];
}

function normalizeStore(input: unknown): ApiKeyStore {
  const parsed = input && typeof input === 'object' ? (input as Partial<ApiKeyStore>) : {};
  const keys = Array.isArray(parsed.keys)
    ? parsed.keys.filter(
        (key): key is ApiKeyRecord =>
          Boolean(key) &&
          typeof key.id === 'string' &&
          typeof key.tenantId === 'string' &&
          typeof key.keyHash === 'string' &&
          typeof key.prefix === 'string',
      )
    : [];
  return { keys };
}

function loadStore(): ApiKeyStore {
  try {
    if (fs.existsSync(API_KEYS_FILE)) {
      return normalizeStore(JSON.parse(fs.readFileSync(API_KEYS_FILE, 'utf8')));
    }
  } catch (error) {
    console.warn('[api-keys] no se pudo leer api_keys.json, se reinicia:', (error as Error).message);
  }
  return { keys: [] };
}

let store: ApiKeyStore = loadStore();

registerStore('api_keys', {
  get: () => store,
  set: (data) => {
    store = normalizeStore(data);
  },
});

function persist(): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = `${API_KEYS_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(store, null, 2));
  fs.renameSync(tmp, API_KEYS_FILE);
  saveRegistered('api_keys');
}

function toPublic(record: ApiKeyRecord): ApiKeyPublic {
  const { keyHash: _hash, ...publicRecord } = record;
  return { ...publicRecord, scopes: [...publicRecord.scopes] };
}

function hashKey(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function generateKey(): string {
  return `upd_live_${crypto.randomBytes(24).toString('hex')}`;
}

function keyPreview(key: string): string {
  return `${key.slice(0, 17)}…${key.slice(-4)}`;
}

function normalizeName(raw: unknown): string {
  const name = String(raw ?? '').trim();
  if (name.length < 2 || name.length > 80) {
    throw new HttpError(422, 'El nombre de la clave debe tener entre 2 y 80 caracteres.');
  }
  return name;
}

function normalizeScopes(raw: unknown): ApiScope[] {
  if (!Array.isArray(raw)) throw new HttpError(422, 'Indica los permisos (scopes) de la clave de API.');
  const unique = new Set<string>();
  for (const item of raw) {
    const scope = String(item ?? '').trim();
    if (!scope) continue;
    if (!SCOPE_SET.has(scope)) throw new HttpError(422, `Permiso de API inválido: ${scope}.`);
    unique.add(scope);
  }
  if (unique.size === 0) throw new HttpError(422, 'Selecciona al menos un permiso para la clave de API.');
  return SCOPE_KEYS.filter((scope): scope is ApiScope => unique.has(scope));
}

function normalizeExpiresAt(raw: unknown): string | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const value = String(raw).trim();
  if (!value) return null;
  let date: Date;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    date = new Date(`${value}T23:59:59.999Z`);
  } else {
    date = new Date(value);
  }
  if (!Number.isFinite(date.getTime())) throw new HttpError(422, 'Fecha de expiración inválida.');
  if (date.getTime() <= Date.now()) throw new HttpError(422, 'La fecha de expiración debe ser futura.');
  return date.toISOString();
}

export function listApiKeys(tenantId: string): ApiKeyPublic[] {
  return store.keys
    .filter((key) => key.tenantId === tenantId)
    .map(toPublic)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function createApiKey(
  tenantId: string,
  input: { name?: unknown; scopes?: unknown; expiresAt?: unknown },
  actor: { id: string; name: string },
): { key: string; record: ApiKeyPublic } {
  const tenant = tenants.getTenant(tenantId);
  if (!tenant) throw new HttpError(404, 'Organización no encontrada.');
  const name = normalizeName(input.name);
  const scopes = normalizeScopes(input.scopes);
  const expiresAt = normalizeExpiresAt(input.expiresAt);
  const key = generateKey();
  const now = new Date().toISOString();
  const record: ApiKeyRecord = {
    id: `key_${crypto.randomBytes(6).toString('hex')}`,
    tenantId,
    name,
    scopes,
    active: true,
    prefix: key.slice(0, 9),
    preview: keyPreview(key),
    createdAt: now,
    createdBy: actor.id,
    createdByName: actor.name,
    lastUsedAt: null,
    expiresAt,
    keyHash: hashKey(key),
  };
  store.keys.unshift(record);
  persist();
  return { key, record: toPublic(record) };
}

export function updateApiKey(
  tenantId: string,
  id: string,
  patch: { name?: unknown; scopes?: unknown; active?: unknown; expiresAt?: unknown },
): ApiKeyPublic {
  const record = store.keys.find((key) => key.id === id && key.tenantId === tenantId);
  if (!record) throw new HttpError(404, 'Clave de API no encontrada.');
  if (patch.name !== undefined) record.name = normalizeName(patch.name);
  if (patch.scopes !== undefined) record.scopes = normalizeScopes(patch.scopes);
  if (patch.active !== undefined) record.active = Boolean(patch.active);
  if (patch.expiresAt !== undefined) record.expiresAt = normalizeExpiresAt(patch.expiresAt);
  persist();
  return toPublic(record);
}

export function rotateApiKey(
  tenantId: string,
  id: string,
  actor: { id: string; name: string },
): { key: string; record: ApiKeyPublic } {
  const record = store.keys.find((key) => key.id === id && key.tenantId === tenantId);
  if (!record) throw new HttpError(404, 'Clave de API no encontrada.');
  const key = generateKey();
  record.prefix = key.slice(0, 9);
  record.preview = keyPreview(key);
  record.keyHash = hashKey(key);
  record.active = true;
  record.createdBy = actor.id;
  record.createdByName = actor.name;
  record.createdAt = new Date().toISOString();
  record.lastUsedAt = null;
  persist();
  return { key, record: toPublic(record) };
}

export function deleteApiKey(tenantId: string, id: string): void {
  const index = store.keys.findIndex((key) => key.id === id && key.tenantId === tenantId);
  if (index < 0) throw new HttpError(404, 'Clave de API no encontrada.');
  store.keys.splice(index, 1);
  persist();
}

export function extractApiKey(req: Request): string | null {
  const headerKey = req.headers['x-api-key'];
  if (typeof headerKey === 'string' && headerKey.trim()) return headerKey.trim();
  if (Array.isArray(headerKey) && typeof headerKey[0] === 'string' && headerKey[0].trim()) return headerKey[0].trim();
  const authorization = req.headers.authorization;
  if (typeof authorization === 'string' && /^bearer\s+/i.test(authorization)) {
    const token = authorization.replace(/^bearer\s+/i, '').trim();
    return token || null;
  }
  return null;
}

function resolveRecord(token: string): ApiKeyRecord | null {
  const provided = Buffer.from(hashKey(token), 'hex');
  for (const record of store.keys) {
    if (!record.active || !record.keyHash) continue;
    let expected: Buffer;
    try {
      expected = Buffer.from(record.keyHash, 'hex');
    } catch {
      continue;
    }
    if (expected.length !== provided.length) continue;
    if (!crypto.timingSafeEqual(expected, provided)) continue;
    if (record.expiresAt) {
      const expires = Date.parse(record.expiresAt);
      if (Number.isFinite(expires) && expires <= Date.now()) return null;
    }
    return record;
  }
  return null;
}

const lastTouch = new Map<string, number>();

function touch(record: ApiKeyRecord): void {
  const now = Date.now();
  const previous = lastTouch.get(record.id) ?? 0;
  if (now - previous < 20_000) return;
  lastTouch.set(record.id, now);
  record.lastUsedAt = new Date(now).toISOString();
  persist();
}

export function requireApiKey(requiredScopes: ApiScope[] = []) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const token = extractApiKey(req);
    const record = token ? resolveRecord(token) : null;
    if (!record) {
      res.status(401).json({
        error: 'Clave de API inválida, inactiva o vencida. Envía Authorization: Bearer upd_live_… o x-api-key.',
        code: 'INVALID_API_KEY',
      });
      return;
    }
    const tenant = tenants.getTenant(record.tenantId);
    if (!tenant || !tenant.active) {
      res.status(403).json({ error: 'La organización de esta clave de API está inactiva.', code: 'TENANT_INACTIVE' });
      return;
    }
    const missing = requiredScopes.filter((scope) => !record.scopes.includes(scope));
    if (missing.length) {
      res.status(403).json({
        error: `La clave de API no tiene permiso para: ${missing.join(', ')}.`,
        code: 'INSUFFICIENT_SCOPE',
        required: missing,
      });
      return;
    }
    req.apiKey = toPublic(record);
    req.apiTenantId = record.tenantId;
    touch(record);
    runWithTenant(record.tenantId, next);
  };
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      apiKey?: ApiKeyPublic;
      apiTenantId?: string;
    }
  }
}
