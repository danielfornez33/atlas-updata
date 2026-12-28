import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DATA_DIR } from './catalog.js';
import { HttpError } from './workspace.js';
import { registerStore, saveRegistered } from './persistence.js';

/* ------------------------------------------------------------------ */
/* Multi-tenant: organizaciones (droguerías) clientes de la plataforma  */
/* ------------------------------------------------------------------ */

export interface TenantLicense {
  maxUsers: number;
  dailyCreditsPerUser: number;
}

export interface Tenant extends TenantLicense {
  id: string;
  name: string;
  slug: string;
  active: boolean;
  /** Módulo opcional de carrito/pedidos/cotizaciones locales. Apagado por defecto. */
  cartEnabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface TenantFeatures {
  cartEnabled: boolean;
}

interface TenantStore {
  tenants: Tenant[];
}

export const DEFAULT_TENANT_ID = 'tnt_default';

/** Valores indicativos sugeridos por Updata al crear una organización. */
export const SUGGESTED_LICENSE: TenantLicense = { maxUsers: 5, dailyCreditsPerUser: 50 };

/** Valores de continuidad para organizaciones existentes sin licencia explícita. */
export const DEFAULT_TENANT_LICENSE: TenantLicense = { maxUsers: 10, dailyCreditsPerUser: 80 };

const TENANTS_FILE = path.join(DATA_DIR, 'tenants.json');

function clampInt(value: unknown, fallback: number, min: number, max: number): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  const rounded = Math.trunc(num);
  if (rounded < min || rounded > max) return fallback;
  return rounded;
}

function parseLicenseInt(value: unknown, fallback: number, min: number, max: number, label: string): number {
  if (value === undefined || value === null || String(value).trim() === '') return fallback;
  const num = Number(value);
  if (!Number.isFinite(num) || !Number.isInteger(num) || num < min || num > max) {
    throw new HttpError(422, `${label} debe ser un número entero entre ${min.toLocaleString('es-VE')} y ${max.toLocaleString('es-VE')}.`);
  }
  return num;
}

function parseMaxUsers(value: unknown, fallback: number): number {
  return parseLicenseInt(value, fallback, 1, 500, 'La cantidad de usuarios de la licencia');
}

function parseDailyCredits(value: unknown, fallback: number): number {
  return parseLicenseInt(value, fallback, 1, 10_000, 'El máximo de créditos diarios por usuario');
}

function defaultTenant(): Tenant {
  const now = new Date().toISOString();
  return {
    id: DEFAULT_TENANT_ID,
    name: 'Droguería Vitalclinic',
    slug: 'drogueria-vitalclinic',
    active: true,
    cartEnabled: false,
    maxUsers: DEFAULT_TENANT_LICENSE.maxUsers,
    dailyCreditsPerUser: DEFAULT_TENANT_LICENSE.dailyCreditsPerUser,
    createdAt: now,
    updatedAt: now,
  };
}

function normalizeStore(input: unknown): TenantStore {
  const parsed = input && typeof input === 'object' ? (input as Partial<TenantStore>) : {};
  const list = Array.isArray(parsed.tenants) ? (parsed.tenants as Array<Partial<Tenant>>) : [];
  const normalized = list
    .filter((item) => item && typeof item.id === 'string' && item.id.trim())
    .map((item) => ({
      id: item.id as string,
      name: typeof item.name === 'string' && item.name.trim() ? item.name : (item.id as string),
      slug: typeof item.slug === 'string' && item.slug.trim() ? item.slug : (item.id as string),
      active: item.active !== false,
      cartEnabled: item.cartEnabled === true,
      maxUsers: clampInt(item.maxUsers, DEFAULT_TENANT_LICENSE.maxUsers, 1, 500),
      dailyCreditsPerUser: clampInt(item.dailyCreditsPerUser, DEFAULT_TENANT_LICENSE.dailyCreditsPerUser, 1, 10_000),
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
  const maxUsers = parseMaxUsers(input.maxUsers, SUGGESTED_LICENSE.maxUsers);
  const dailyCreditsPerUser = parseDailyCredits(input.dailyCreditsPerUser, SUGGESTED_LICENSE.dailyCreditsPerUser);
  const now = new Date().toISOString();
  const tenant: Tenant = {
    id: `tnt_${slug.replace(/-/g, '_')}_${crypto.randomBytes(3).toString('hex')}`,
    name,
    slug,
    active: input.active !== false,
    cartEnabled: input.cartEnabled === true,
    maxUsers,
    dailyCreditsPerUser,
    createdAt: now,
    updatedAt: now,
  };
  store.tenants.push(tenant);
  persist();
  return tenant;
}

export function getSuggestedLicense(): TenantLicense {
  return { ...SUGGESTED_LICENSE };
}

export function getTenantLicense(tenantId: string): TenantLicense {
  const tenant = getTenant(tenantId);
  return {
    maxUsers: tenant?.maxUsers ?? DEFAULT_TENANT_LICENSE.maxUsers,
    dailyCreditsPerUser: tenant?.dailyCreditsPerUser ?? DEFAULT_TENANT_LICENSE.dailyCreditsPerUser,
  };
}

export function updateTenantLicense(id: string, input: Record<string, unknown>): Tenant {
  const tenant = getTenant(id);
  if (!tenant) throw new HttpError(404, 'Organización (tenant) no encontrada.');
  const hasUsers = input.maxUsers !== undefined && input.maxUsers !== null && String(input.maxUsers).trim() !== '';
  const hasCredits =
    input.dailyCreditsPerUser !== undefined && input.dailyCreditsPerUser !== null && String(input.dailyCreditsPerUser).trim() !== '';
  if (!hasUsers && !hasCredits) {
    throw new HttpError(422, 'Indica la cantidad de usuarios o el máximo de créditos diarios por usuario.');
  }
  tenant.maxUsers = hasUsers ? parseMaxUsers(input.maxUsers, tenant.maxUsers) : tenant.maxUsers;
  tenant.dailyCreditsPerUser = hasCredits ? parseDailyCredits(input.dailyCreditsPerUser, tenant.dailyCreditsPerUser) : tenant.dailyCreditsPerUser;
  tenant.updatedAt = new Date().toISOString();
  persist();
  return tenant;
}

export function getTenantFeatures(tenantId: string): TenantFeatures {
  const tenant = getTenant(tenantId);
  return { cartEnabled: tenant?.cartEnabled === true };
}

export function updateTenantFeatures(id: string, input: Record<string, unknown>): Tenant {
  const tenant = getTenant(id);
  if (!tenant) throw new HttpError(404, 'Organización (tenant) no encontrada.');
  if (input.cartEnabled === undefined) {
    throw new HttpError(422, 'Indica el estado del módulo de carrito.');
  }
  tenant.cartEnabled = input.cartEnabled === true;
  tenant.updatedAt = new Date().toISOString();
  persist();
  return tenant;
}

export function updateTenant(id: string, input: Record<string, unknown>): Tenant {
  const tenant = getTenant(id);
  if (!tenant) throw new HttpError(404, 'Organización (tenant) no encontrada.');
  let changed = false;
  if (input.name !== undefined) {
    const name = String(input.name ?? '').trim();
    if (name.length < 2 || name.length > 80) throw new HttpError(422, 'El nombre de la organización debe tener entre 2 y 80 caracteres.');
    if (name !== tenant.name) {
      tenant.name = name;
      changed = true;
    }
  }
  if (input.slug !== undefined) {
    const raw = String(input.slug ?? '').trim();
    const slug = slugify(raw || tenant.name);
    if (!slug) throw new HttpError(422, 'El identificador (slug) de la organización es inválido.');
    if (store.tenants.some((item) => item.id !== tenant.id && item.slug === slug)) {
      throw new HttpError(409, 'Ya existe una organización con ese identificador (slug).');
    }
    if (slug !== tenant.slug) {
      tenant.slug = slug;
      changed = true;
    }
  }
  if (input.active !== undefined) {
    const active = input.active === true;
    if (active !== tenant.active) {
      tenant.active = active;
      changed = true;
    }
  }
  if (input.cartEnabled !== undefined) {
    const cartEnabled = input.cartEnabled === true;
    if (cartEnabled !== tenant.cartEnabled) {
      tenant.cartEnabled = cartEnabled;
      changed = true;
    }
  }
  if (input.maxUsers !== undefined) {
    const maxUsers = parseMaxUsers(input.maxUsers, tenant.maxUsers);
    if (maxUsers !== tenant.maxUsers) {
      tenant.maxUsers = maxUsers;
      changed = true;
    }
  }
  if (input.dailyCreditsPerUser !== undefined) {
    const dailyCredits = parseDailyCredits(input.dailyCreditsPerUser, tenant.dailyCreditsPerUser);
    if (dailyCredits !== tenant.dailyCreditsPerUser) {
      tenant.dailyCreditsPerUser = dailyCredits;
      changed = true;
    }
  }
  if (!changed) return tenant;
  tenant.updatedAt = new Date().toISOString();
  persist();
  return tenant;
}

export function assertUserLimit(tenantId: string, activeUsersAfter: number): void {
  const tenant = requireTenant(tenantId);
  if (activeUsersAfter > tenant.maxUsers) {
    throw new HttpError(
      422,
      `La licencia de «${tenant.name}» permite hasta ${tenant.maxUsers} usuario(s) activo(s). Ajusta la licencia desde Administración antes de agregar o activar más usuarios.`,
    );
  }
}
