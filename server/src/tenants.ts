import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DATA_DIR } from './catalog.js';
import { HttpError } from './workspace.js';
import { registerStore, saveRegistered } from './persistence.js';

/* ------------------------------------------------------------------ */
/* Multi-tenant: organizaciones (droguerías) clientes de la plataforma  */
/* ------------------------------------------------------------------ */

export interface Tenant {
  id: string;
  name: string;
  slug: string;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

interface TenantStore {
  tenants: Tenant[];
}

export const DEFAULT_TENANT_ID = 'tnt_default';
const TENANTS_FILE = path.join(DATA_DIR, 'tenants.json');

function defaultTenant(): Tenant {
  const now = new Date().toISOString();
  return {
    id: DEFAULT_TENANT_ID,
    name: 'Droguería Vitalclinic',
    slug: 'drogueria-vitalclinic',
    active: true,
    createdAt: now,
    updatedAt: now,
  };
}

function normalizeStore(input: unknown): TenantStore {
  const parsed = input && typeof input === 'object' ? (input as Partial<TenantStore>) : {};
  const list = Array.isArray(parsed.tenants) ? parsed.tenants : [];
  const normalized = list
    .filter((item) => item && typeof item.id === 'string' && item.id.trim())
    .map((item) => ({
      id: item.id,
      name: typeof item.name === 'string' && item.name.trim() ? item.name : item.id,
      slug: typeof item.slug === 'string' && item.slug.trim() ? item.slug : item.id,
      active: item.active !== false,
      createdAt: typeof item.createdAt === 'string' ? item.createdAt : new Date().toISOString(),
      updatedAt: typeof item.updatedAt === 'string' ? item.updatedAt : new Date().toISOString(),
    }));
  if (!normalized.some((item) => item.id === DEFAULT_TENANT_ID)) normalized.unshift(defaultTenant());
  return { tenants: normalized };
}

function loadStore(): TenantStore {
  try {
    if (fs.existsSync(TENANTS_FILE)) {
      return normalizeStore(JSON.parse(fs.readFileSync(TENANTS_FILE, 'utf8')));
    }
  } catch (error) {
    console.warn('[tenants] no se pudo leer tenants.json, se reinicia:', (error as Error).message);
  }
  return { tenants: [defaultTenant()] };
}

let store: TenantStore = loadStore();

registerStore('tenants', {
  get: () => store,
  set: (data) => {
    store = normalizeStore(data);
  },
});

function persist(): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = `${TENANTS_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(store, null, 2));
  fs.renameSync(tmp, TENANTS_FILE);
  saveRegistered('tenants');
}

// Garantiza que el archivo exista desde el arranque para los respaldos.
if (!fs.existsSync(TENANTS_FILE)) {
  try {
    persist();
  } catch {
    // sin permisos de escritura: se mantiene en memoria
  }
}

export function listTenants(): Tenant[] {
  return store.tenants.slice().sort((a, b) => a.name.localeCompare(b.name, 'es'));
}

export function getTenant(id: string): Tenant | null {
  return store.tenants.find((tenant) => tenant.id === id) ?? null;
}

export function requireTenant(id: string): Tenant {
  const tenant = getTenant(id);
  if (!tenant) throw new HttpError(404, 'Organización (tenant) no encontrada.');
  if (!tenant.active) throw new HttpError(403, 'La organización está inactiva.');
  return tenant;
}

function slugify(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
}

export function createTenant(input: Record<string, unknown>): Tenant {
  const name = String(input.name ?? '').trim();
  if (name.length < 2 || name.length > 80) throw new HttpError(422, 'El nombre de la organización debe tener entre 2 y 80 caracteres.');
  const baseSlug = slugify(name) || 'organizacion';
  let slug = String(input.slug ?? '').trim() || baseSlug;
  slug = slugify(slug) || baseSlug;
  if (store.tenants.some((tenant) => tenant.slug === slug)) {
    throw new HttpError(409, 'Ya existe una organización con ese identificador (slug).');
  }
  const now = new Date().toISOString();
  const tenant: Tenant = {
    id: `tnt_${slug.replace(/-/g, '_')}_${crypto.randomBytes(3).toString('hex')}`,
    name,
    slug,
    active: true,
    createdAt: now,
    updatedAt: now,
  };
  store.tenants.push(tenant);
  persist();
  return tenant;
}
