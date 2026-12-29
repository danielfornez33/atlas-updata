import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { DATA_DIR } from './catalog.js';
import { HttpError } from './workspace.js';
import { registerStore, saveRegistered } from './persistence.js';
import * as tenants from './tenants.js';
import * as mailer from './mailer.js';

/* ------------------------------------------------------------------ */
/* Catálogo de permisos granulares                                     */
/* ------------------------------------------------------------------ */

export interface PermissionDef {
  key: string;
  label: string;
  module: string;
  description: string;
}

export const PERMISSIONS: PermissionDef[] = [
  { key: 'dashboard.view', module: 'Mercado', label: 'Ver terminal de mercado', description: 'KPIs, evolución, rankings, geografía y cobertura.' },
  { key: 'screener.view', module: 'Mercado', label: 'Ver screener de actividad', description: 'Ranking de entidades por score y filtros.' },
  { key: 'screener.export', module: 'Mercado', label: 'Exportar screener', description: 'Descargar resultados filtrados en CSV.' },
  { key: 'network.view', module: 'Mercado', label: 'Ver mapa de red', description: 'Grafo interactivo de relaciones comerciales.' },

  { key: 'directory.view', module: 'Directorio y empresas', label: 'Ver directorio', description: 'Buscar y filtrar el catálogo de empresas.' },
  { key: 'directory.export', module: 'Directorio y empresas', label: 'Exportar directorio', description: 'Descargar páginas del directorio en CSV.' },
  { key: 'contacts.view', module: 'Directorio y empresas', label: 'Ver datos de contacto', description: 'Email, teléfonos y persona de contacto de las entidades.' },
  { key: 'companies.view', module: 'Directorio y empresas', label: 'Ver ficha 360', description: 'Score, tendencia, productos, red y cartera de una empresa.' },

  { key: 'opportunities.view', module: 'Inteligencia comercial', label: 'Ver oportunidades', description: 'Prospección por zona, share of wallet y cross-sell.' },
  { key: 'risk.view', module: 'Inteligencia comercial', label: 'Ver radar de riesgo', description: 'Resiliencia, nodos críticos, monopolio, churn y caídas.' },
  { key: 'compare.view', module: 'Inteligencia comercial', label: 'Usar comparador', description: 'Comparar hasta 4 empresas lado a lado.' },
  { key: 'products.view', module: 'Inteligencia comercial', label: 'Ver monitor de productos', description: 'Precios, inventario, alertas, ventas y cobertura de productos sobre el ERP de la organización y el contexto de mercado.' },

  { key: 'crm.view', module: 'Operación', label: 'Ver CRM y listas', description: 'Consultar pipeline, agenda, actividades, rendimiento y listas.' },
  { key: 'crm.view_all', module: 'Operación', label: 'Ver CRM de todo el equipo', description: 'Ver y reasignar oportunidades y actividades de otros vendedores.' },
  { key: 'crm.manage', module: 'Operación', label: 'Gestionar listas y CRM', description: 'Crear/editar listas, añadir empresas, etapas y notas.' },
  { key: 'crm.export', module: 'Operación', label: 'Exportar listas', description: 'Descargar listas de prospección en CSV.' },
  { key: 'alerts.view', module: 'Operación', label: 'Ver alertas y watchlist', description: 'Consultar empresas vigiladas, reglas y alertas.' },
  { key: 'alerts.manage', module: 'Operación', label: 'Gestionar alertas', description: 'Editar watchlist y crear/modificar reglas de alerta.' },
  { key: 'field.view', module: 'Operación', label: 'Ver Ruta de campo', description: 'Acceder al módulo de campo, cartera offline y rutas.' },
  { key: 'field.manage', module: 'Operación', label: 'Operar ruta y visitas', description: 'Planificar rutero, check-in/out, prospectos, fotos y sincronización.' },
  { key: 'field.supervise', module: 'Operación', label: 'Supervisar rutas y cobertura', description: 'Ver rutas del equipo, cumplimiento, tiempos, mapa de calor y ajustar geocercas.' },
  { key: 'shipments.view', module: 'Operación', label: 'Ver explorador de envíos', description: 'Consultar envíos y su trazabilidad.' },
  { key: 'shipments.export', module: 'Operación', label: 'Exportar envíos', description: 'Descargar páginas de envíos en CSV.' },

  { key: 'data.view', module: 'Sistema', label: 'Ver datos y cobertura', description: 'Estado del recolector, cobertura, caché y gobernanza.' },

  { key: 'admin.users.view', module: 'Administración', label: 'Ver usuarios', description: 'Listar usuarios, roles y estado de las cuentas.' },
  { key: 'admin.users.manage', module: 'Administración', label: 'Gestionar usuarios', description: 'Crear, editar, desactivar o eliminar usuarios y sus permisos.' },
  { key: 'admin.roles.manage', module: 'Administración', label: 'Gestionar roles', description: 'Editar los permisos de los roles del sistema.' },
  { key: 'admin.audit.view', module: 'Administración', label: 'Ver registro de actividad', description: 'Consultar la auditoría de accesos y cambios.' },
  { key: 'admin.bi.view', module: 'Administración', label: 'Ver inteligencia de negocios', description: 'Acceso al módulo ejecutivo de inteligencia de negocios del mercado nacional de medicamentos.' },
  { key: 'admin.credits.view', module: 'Administración', label: 'Ver licencia y consumo', description: 'Consultar la licencia de la organización, usuarios activos, consumo diario de créditos y salvaguardas.' },
  { key: 'admin.credits.manage', module: 'Administración', label: 'Gestionar créditos y tarifas', description: 'Reiniciar el consumo diario de créditos y ajustar las tarifas de datos. La licencia solo la edita el superadministrador.' },
  { key: 'admin.integrations.view', module: 'Administración', label: 'Ver integraciones ERP', description: 'Consultar el estado de la integración con el ERP de la droguería, origen configurado y metadatos del snapshot.' },
  { key: 'admin.integrations.manage', module: 'Administración', label: 'Gestionar integraciones ERP', description: 'Configurar la droguería, generar o rotar la clave de integración, cargar datos demo y sincronizar con el ERP.' },
];

export const ALL_PERMISSIONS = PERMISSIONS.map((p) => p.key);
const PERMISSION_SET = new Set(ALL_PERMISSIONS);

const MODULE_ORDER = ['Mercado', 'Directorio y empresas', 'Inteligencia comercial', 'Operación', 'Sistema', 'Administración'];

export function permissionsByModule(): Array<{ module: string; permissions: PermissionDef[] }> {
  return MODULE_ORDER.map((module) => ({ module, permissions: PERMISSIONS.filter((p) => p.module === module) }));
}

/* ------------------------------------------------------------------ */
/* Roles y usuarios                                                    */
/* ------------------------------------------------------------------ */

export type RoleId = 'superadmin' | 'gerente' | 'supervisor' | 'vendedor';

export interface RoleRecord {
  id: RoleId;
  name: string;
  description: string;
  permissions: string[];
  locked?: boolean;
}

export interface UserOverrides {
  allow: string[];
  deny: string[];
}

export interface UserRecord {
  id: string;
  name: string;
  email: string;
  passwordHash: string;
  passwordSalt: string;
  roleId: RoleId;
  tenantId: string;
  active: boolean;
  overrides: UserOverrides;
  createdAt: string;
  updatedAt: string;
  lastLoginAt?: string | null;
  inviteTokenHash?: string | null;
  inviteExpiresAt?: string | null;
  passwordResetTokenHash?: string | null;
  passwordResetExpiresAt?: string | null;
  twoFactorEnabled?: boolean;
  twoFactorSecret?: string | null;
  twoFactorPendingSecret?: string | null;
  twoFactorPendingCreatedAt?: string | null;
  twoFactorRecoveryHashes?: string[];
  failedLoginCount?: number;
  lockedUntil?: string | null;
}

export interface PublicUser {
  id: string;
  name: string;
  email: string;
  roleId: RoleId;
  tenantId: string;
  roleName: string;
  permissions: string[];
  overrides: UserOverrides;
  active: boolean;
  createdAt: string;
  updatedAt: string;
  lastLoginAt: string | null;
  twoFactorEnabled: boolean;
}

export interface AuditEntry {
  id: string;
  at: string;
  userId: string | null;
  userName: string;
  userEmail: string;
  action: string;
  detail: string;
}

interface SessionRecord {
  tokenHash: string;
  userId: string;
  createdAt: string;
  expiresAt: string;
}

interface LoginChallenge {
  tokenHash: string;
  userId: string;
  createdAt: string;
  expiresAt: string;
}

interface AuthStore {
  roles: RoleRecord[];
  users: UserRecord[];
  sessions: SessionRecord[];
  audit: AuditEntry[];
  loginChallenges: LoginChallenge[];
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: PublicUser;
      authTokenHash?: string;
    }
  }
}

const AUTH_FILE = path.join(DATA_DIR, 'auth.json');
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const COOKIE_NAME = 'atlas_session';

function defaultRoles(): RoleRecord[] {
  const gerente = ALL_PERMISSIONS.filter((key) => !key.startsWith('admin.') || key === 'admin.credits.view');
  const supervisor = [
    'dashboard.view',
    'screener.view',
    'screener.export',
    'network.view',
    'directory.view',
    'directory.export',
    'contacts.view',
    'companies.view',
    'opportunities.view',
    'risk.view',
    'compare.view',
    'crm.view',
    'crm.view_all',
    'crm.manage',
    'crm.export',
    'alerts.view',
    'alerts.manage',
    'field.view',
    'field.manage',
    'field.supervise',
    'shipments.view',
    'shipments.export',
  ];
  const vendedor = [
    'dashboard.view',
    'directory.view',
    'contacts.view',
    'companies.view',
    'opportunities.view',
    'compare.view',
    'products.view',
    'crm.view',
    'crm.manage',
    'alerts.view',
    'alerts.manage',
    'field.view',
    'field.manage',
  ];
  return [
    {
      id: 'superadmin',
      name: 'Superadministrador',
      description: 'Control total de la plataforma, usuarios, roles y auditoría.',
      permissions: [...ALL_PERMISSIONS],
      locked: true,
    },
    {
      id: 'gerente',
      name: 'Gerente',
      description: 'Acceso completo a módulos de negocio, exportaciones, CRM y alertas. Sin administración de usuarios.',
      permissions: gerente,
    },
    {
      id: 'supervisor',
      name: 'Supervisor de ventas',
      description: 'Supervisa el mercado, la red, oportunidades, riesgo y la operación comercial del equipo.',
      permissions: supervisor,
    },
    {
      id: 'vendedor',
      name: 'Vendedor',
      description: 'Enfoque comercial: directorio, fichas, oportunidades, comparador, listas y alertas.',
      permissions: vendedor,
    },
  ];
}

function hashPassword(password: string, salt = crypto.randomBytes(16).toString('hex')): { hash: string; salt: string } {
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { hash, salt };
}

function verifyPassword(password: string, salt: string, expectedHash: string): boolean {
  const computed = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHash, 'hex');
  if (computed.length !== expected.length) return false;
  return crypto.timingSafeEqual(computed, expected);
}

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function newId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(5).toString('hex')}`;
}

function seedUser(name: string, email: string, password: string, roleId: RoleId): UserRecord {
  const { hash, salt } = hashPassword(password);
  const now = new Date().toISOString();
  return {
    id: newId('usr'),
    name,
    email,
    passwordHash: hash,
    passwordSalt: salt,
    roleId,
    tenantId: tenants.DEFAULT_TENANT_ID,
    active: true,
    overrides: { allow: [], deny: [] },
    createdAt: now,
    updatedAt: now,
    lastLoginAt: null,
  };
}

function seedUsers(): UserRecord[] {
  return [
    seedUser('Sofía Ramírez', 'admin@atlas.local', 'AtlasAdmin#2026', 'superadmin'),
    seedUser('Carlos Mendoza', 'gerente@atlas.local', 'AtlasDemo#2026', 'gerente'),
    seedUser('Laura Gómez', 'supervisor@atlas.local', 'AtlasDemo#2026', 'supervisor'),
    seedUser('Diego Pérez', 'vendedor@atlas.local', 'AtlasDemo#2026', 'vendedor'),
  ];
}

function freshStore(): AuthStore {
  return { roles: defaultRoles(), users: seedUsers(), sessions: [], audit: [], loginChallenges: [] };
}

const RENAMED_PERMISSIONS: Record<string, string> = {
  'admin.billing.view': 'admin.credits.view',
  'admin.billing.manage': 'admin.credits.manage',
};

function migratePermissionList(input: unknown): string[] {
  const raw = Array.isArray(input) ? input : [];
  const migrated = raw.map((value) => RENAMED_PERMISSIONS[String(value)] ?? String(value));
  return [...new Set(migrated.filter((permission) => PERMISSION_SET.has(permission)))];
}

function migrateOverrides(input: unknown): UserOverrides {
  const raw = (input ?? {}) as { allow?: unknown; deny?: unknown };
  const deny = migratePermissionList(raw.deny);
  const allow = migratePermissionList(raw.allow).filter((permission) => !deny.includes(permission));
  return { allow, deny };
}

function normalizeStore(input: unknown): AuthStore {
  const parsed = input && typeof input === 'object' ? (input as Partial<AuthStore>) : {};
  const rawRoles = Array.isArray(parsed.roles) && parsed.roles.length ? parsed.roles : defaultRoles();
  const roles = rawRoles.map((role) => ({
    ...role,
    permissions: role.id === 'superadmin' ? [...ALL_PERMISSIONS] : migratePermissionList(role.permissions),
  }));
  const users = (Array.isArray(parsed.users) ? parsed.users : []).map((user) => ({
    ...user,
    overrides: user.roleId === 'superadmin' ? { allow: [], deny: [] } : migrateOverrides(user.overrides),
  }));
  const store: AuthStore = {
    roles,
    users,
    sessions: Array.isArray(parsed.sessions) ? parsed.sessions : [],
    audit: Array.isArray(parsed.audit) ? parsed.audit : [],
    loginChallenges: Array.isArray(parsed.loginChallenges) ? parsed.loginChallenges : [],
  };
  // Fusiona roles nuevos que no existan en archivos antiguos
  for (const role of defaultRoles()) {
    if (!store.roles.some((r) => r.id === role.id)) store.roles.push(role);
  }
  // Garantiza que el rol superadmin siempre tenga todos los permisos
  const superadmin = store.roles.find((r) => r.id === 'superadmin');
  if (superadmin) {
    superadmin.permissions = [...ALL_PERMISSIONS];
    superadmin.locked = true;
  }
  // Migración: incorpora el monitor de productos a los roles operativos existentes.
  for (const role of store.roles) {
    if ((role.id === 'gerente' || role.id === 'supervisor') && !role.permissions.includes('products.view')) {
      role.permissions.push('products.view');
    }
  }
  if (store.users.length === 0) store.users = seedUsers();
  for (const user of store.users) {
    if (!user.tenantId || !tenants.getTenant(user.tenantId)) user.tenantId = tenants.DEFAULT_TENANT_ID;
  }
  return store;
}

function loadStore(): AuthStore {
  try {
    if (fs.existsSync(AUTH_FILE)) {
      return normalizeStore(JSON.parse(fs.readFileSync(AUTH_FILE, 'utf8')));
    }
  } catch (error) {
    console.warn('[auth] no se pudo leer auth.json, se reinicia el almacén:', (error as Error).message);
  }
  return freshStore();
}

let store: AuthStore = loadStore();

registerStore('auth', {
  get: () => store,
  set: (data) => {
    store = normalizeStore(data);
  },
});

function persist(): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = `${AUTH_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(store, null, 2));
  fs.renameSync(tmp, AUTH_FILE);
  saveRegistered('auth');
}

// Persiste la semilla inicial para que los IDs y hashes sean estables entre reinicios
if (!fs.existsSync(AUTH_FILE)) persist();

function cleanupSessions(): void {
  const now = Date.now();
  const before = store.sessions.length;
  store.sessions = store.sessions.filter((s) => Date.parse(s.expiresAt) > now);
  const beforeChallenges = store.loginChallenges.length;
  store.loginChallenges = store.loginChallenges.filter((c) => Date.parse(c.expiresAt) > now);
  if (store.sessions.length !== before || store.loginChallenges.length !== beforeChallenges) persist();
}

/* ------------------------------------------------------------------ */
/* Auditoría                                                           */
/* ------------------------------------------------------------------ */

export function recordAudit(
  actor: { id: string; name: string; email: string } | null,
  action: string,
  detail: string,
): void {
  store.audit.unshift({
    id: newId('aud'),
    at: new Date().toISOString(),
    userId: actor?.id ?? null,
    userName: actor?.name ?? 'Sistema',
    userEmail: actor?.email ?? '—',
    action,
    detail,
  });
  if (store.audit.length > 500) store.audit = store.audit.slice(0, 500);
  persist();
}

export function listAudit(): AuditEntry[] {
  return store.audit;
}

/* ------------------------------------------------------------------ */
/* Utilidades de permisos                                              */
/* ------------------------------------------------------------------ */

function getRole(roleId: string): RoleRecord | undefined {
  return store.roles.find((r) => r.id === roleId);
}

export function effectivePermissions(user: Pick<UserRecord, 'roleId' | 'overrides'>): string[] {
  if (user.roleId === 'superadmin') return [...ALL_PERMISSIONS];
  const role = getRole(user.roleId);
  const result = new Set((role?.permissions ?? []).filter((p) => PERMISSION_SET.has(p)));
  for (const permission of user.overrides?.allow ?? []) {
    if (PERMISSION_SET.has(permission)) result.add(permission);
  }
  for (const permission of user.overrides?.deny ?? []) {
    result.delete(permission);
  }
  return [...result];
}

export function toPublicUser(user: UserRecord): PublicUser {
  const role = getRole(user.roleId);
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    roleId: user.roleId,
    tenantId: user.tenantId,
    roleName: role?.name ?? user.roleId,
    permissions: effectivePermissions(user),
    overrides: {
      allow: [...(user.overrides?.allow ?? [])],
      deny: [...(user.overrides?.deny ?? [])],
    },
    active: user.active,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
    lastLoginAt: user.lastLoginAt ?? null,
    twoFactorEnabled: Boolean(user.twoFactorEnabled),
  };
}

function sanitizeOverrides(input: unknown): UserOverrides {
  const raw = (input ?? {}) as { allow?: unknown; deny?: unknown };
  const allowRaw = Array.isArray(raw.allow) ? raw.allow : [];
  const denyRaw = Array.isArray(raw.deny) ? raw.deny : [];
  const deny = [...new Set(denyRaw.map((v) => String(v)).filter((p) => PERMISSION_SET.has(p)))];
  const allow = [...new Set(allowRaw.map((v) => String(v)).filter((p) => PERMISSION_SET.has(p) && !deny.includes(p)))];
  return { allow, deny };
}

/* ------------------------------------------------------------------ */
/* Sesiones y cookies                                                  */
/* ------------------------------------------------------------------ */

export function parseCookies(header: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!header) return result;
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index === -1) continue;
    const key = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    if (!key) continue;
    try {
      result[key] = decodeURIComponent(value);
    } catch {
      result[key] = value;
    }
  }
  return result;
}

export function startSession(userId: string): { token: string; maxAgeSec: number } {
  cleanupSessions();
  const token = crypto.randomBytes(32).toString('hex');
  const now = Date.now();
  store.sessions.push({
    tokenHash: hashToken(token),
    userId,
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(now + SESSION_TTL_MS).toISOString(),
  });
  persist();
  return { token, maxAgeSec: Math.floor(SESSION_TTL_MS / 1000) };
}

export function endSession(tokenHash: string | undefined): void {
  if (!tokenHash) return;
  const before = store.sessions.length;
  store.sessions = store.sessions.filter((s) => s.tokenHash !== tokenHash);
  if (store.sessions.length !== before) persist();
}

export function endUserSessions(userId: string, exceptTokenHash?: string): void {
  store.sessions = store.sessions.filter((s) => s.userId !== userId || (exceptTokenHash !== undefined && s.tokenHash === exceptTokenHash));
  persist();
}

export function userFromToken(token: string | undefined): { user: PublicUser; tokenHash: string } | null {
  if (!token) return null;
  const tokenHash = hashToken(token);
  const session = store.sessions.find((s) => s.tokenHash === tokenHash);
  if (!session) return null;
  if (Date.parse(session.expiresAt) <= Date.now()) {
    endSession(tokenHash);
    return null;
  }
  const record = store.users.find((u) => u.id === session.userId && u.active);
  if (!record) return null;
  return { user: toPublicUser(record), tokenHash };
}

export function setSessionCookie(res: Response, token: string, maxAgeSec: number): void {
  const secure = process.env.COOKIE_SECURE === 'true' ? '; Secure' : '';
  res.setHeader(
    'Set-Cookie',
    `${COOKIE_NAME}=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAgeSec}${secure}`,
  );
}

export function clearSessionCookie(res: Response): void {
  const secure = process.env.COOKIE_SECURE === 'true' ? '; Secure' : '';
  res.setHeader('Set-Cookie', `${COOKIE_NAME}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${secure}`);
}

export function extractRequestToken(req: Request): string | undefined {
  const cookies = parseCookies(req.headers.cookie);
  if (cookies[COOKIE_NAME]) return cookies[COOKIE_NAME];
  const auth = req.headers.authorization;
  if (auth?.toLowerCase().startsWith('bearer ')) return auth.slice(7).trim();
  return undefined;
}

/* ------------------------------------------------------------------ */
/* Middlewares                                                         */
/* ------------------------------------------------------------------ */

export function attachUser(req: Request, _res: Response, next: NextFunction): void {
  const token = extractRequestToken(req);
  const resolved = userFromToken(token);
  if (resolved) {
    req.user = resolved.user;
    req.authTokenHash = resolved.tokenHash;
  }
  next();
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  if (!req.user) {
    res.status(401).json({ error: 'No autenticado. Inicia sesión para continuar.' });
    return;
  }
  next();
}

export function hasAnyPermission(user: PublicUser | undefined, permissions: string[]): boolean {
  if (!user) return false;
  if (permissions.length === 0) return true;
  return permissions.some((permission) => user.permissions.includes(permission));
}

export function requirePermission(permission: string) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'No autenticado. Inicia sesión para continuar.' });
      return;
    }
    if (!req.user.permissions.includes(permission)) {
      res.status(403).json({
        error: 'No tienes permiso para realizar esta acción.',
        required: permission,
        code: 'FORBIDDEN',
      });
      return;
    }
    next();
  };
}

export function requireAnyPermission(permissions: string[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'No autenticado. Inicia sesión para continuar.' });
      return;
    }
    if (!hasAnyPermission(req.user, permissions)) {
      res.status(403).json({
        error: 'No tienes permiso para realizar esta acción.',
        required: permissions,
        code: 'FORBIDDEN',
      });
      return;
    }
    next();
  };
}

/* ------------------------------------------------------------------ */
/* Autenticación y gestión de usuarios                                 */
/* ------------------------------------------------------------------ */

const MAX_LOGIN_ATTEMPTS = 5;
const LOGIN_LOCK_MINUTES = 15;
const RESET_TOKEN_MINUTES = 30;
const INVITE_TOKEN_DAYS = 7;
const CHALLENGE_MINUTES = 5;

function generateRawToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

function hashOpaqueToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function safeHashEquals(expectedHash: string, rawToken: string): boolean {
  try {
    const expected = Buffer.from(expectedHash, 'hex');
    const provided = Buffer.from(hashOpaqueToken(rawToken), 'hex');
    return expected.length === provided.length && crypto.timingSafeEqual(expected, provided);
  } catch {
    return false;
  }
}

function finishLogin(record: UserRecord): PublicUser {
  record.lastLoginAt = new Date().toISOString();
  record.failedLoginCount = 0;
  record.lockedUntil = null;
  record.updatedAt = new Date().toISOString();
  const user = toPublicUser(record);
  recordAudit(user, 'auth.login', 'Inicio de sesión correcto');
  persist();
  return user;
}

export type LoginResult =
  | { requiresTwoFactor: false; user: PublicUser }
  | { requiresTwoFactor: true; challengeToken: string; name: string; email: string };

export function beginLogin(emailInput: string, password: string): LoginResult {
  const email = emailInput.trim().toLowerCase();
  const record = store.users.find((u) => u.email.toLowerCase() === email);
  if (record?.lockedUntil && Date.parse(record.lockedUntil) > Date.now()) {
    const minutes = Math.max(1, Math.ceil((Date.parse(record.lockedUntil) - Date.now()) / 60_000));
    recordAudit(null, 'auth.login_blocked', `Cuenta bloqueada temporalmente para ${email} (${minutes} min restantes)`);
    throw new HttpError(423, `Demasiados intentos fallidos. Intenta de nuevo en ${minutes} minuto(s).`);
  }
  if (!record || !verifyPassword(password, record.passwordSalt, record.passwordHash)) {
    if (record) {
      record.failedLoginCount = (record.failedLoginCount ?? 0) + 1;
      if (record.failedLoginCount >= MAX_LOGIN_ATTEMPTS) {
        record.lockedUntil = new Date(Date.now() + LOGIN_LOCK_MINUTES * 60_000).toISOString();
        record.failedLoginCount = 0;
        recordAudit(null, 'auth.login_blocked', `Cuenta bloqueada por intentos fallidos: ${email}`);
        persist();
        throw new HttpError(423, `Demasiados intentos fallidos. La cuenta quedó bloqueada por ${LOGIN_LOCK_MINUTES} minutos.`);
      }
      persist();
    }
    recordAudit(null, 'auth.login_failed', `Intento fallido para ${email || '(sin email)'}`);
    throw new HttpError(401, 'Credenciales inválidas. Revisa tu email y contraseña.');
  }
  if (record.inviteTokenHash) {
    recordAudit(null, 'auth.login_blocked', `Invitación pendiente de activación: ${email}`);
    throw new HttpError(403, 'Tu cuenta está pendiente de activación. Revisa el enlace de invitación enviado a tu correo.');
  }
  if (!record.active) {
    recordAudit(null, 'auth.login_blocked', `Cuenta inactiva ${email}`);
    throw new HttpError(403, 'Tu cuenta está desactivada. Contacta con un administrador.');
  }
  if (record.twoFactorEnabled && record.twoFactorSecret) {
    cleanupSessions();
    const challengeToken = generateRawToken();
    const now = Date.now();
    store.loginChallenges.push({
      tokenHash: hashOpaqueToken(challengeToken),
      userId: record.id,
      createdAt: new Date(now).toISOString(),
      expiresAt: new Date(now + CHALLENGE_MINUTES * 60_000).toISOString(),
    });
    record.failedLoginCount = 0;
    record.lockedUntil = null;
    persist();
    return { requiresTwoFactor: true, challengeToken, name: record.name, email: record.email };
  }
  return { requiresTwoFactor: false, user: finishLogin(record) };
}

export function verifyTwoFactorLogin(challengeTokenInput: string, codeInput: string, recoveryCodeInput?: string): PublicUser {
  const challengeToken = String(challengeTokenInput ?? '').trim();
  const challenge = challengeToken
    ? store.loginChallenges.find((item) => safeHashEquals(item.tokenHash, challengeToken))
    : undefined;
  if (!challenge) throw new HttpError(401, 'El desafío de verificación expiró o es inválido. Inicia sesión de nuevo.');
  if (Date.parse(challenge.expiresAt) <= Date.now()) {
    store.loginChallenges = store.loginChallenges.filter((item) => item.tokenHash !== challenge.tokenHash);
    persist();
    throw new HttpError(401, 'El código de verificación expiró. Inicia sesión de nuevo.');
  }
  const record = store.users.find((u) => u.id === challenge.userId && u.active);
  if (!record || !record.twoFactorEnabled || !record.twoFactorSecret) {
    store.loginChallenges = store.loginChallenges.filter((item) => item.tokenHash !== challenge.tokenHash);
    persist();
    throw new HttpError(403, 'La verificación en dos pasos no está disponible para esta cuenta.');
  }
  let valid = false;
  const recoveryRaw = String(recoveryCodeInput ?? '').trim();
  if (recoveryRaw) {
    const hashes = record.twoFactorRecoveryHashes ?? [];
    const index = hashes.findIndex((hash) => safeHashEquals(hash, recoveryRaw.toUpperCase()));
    if (index >= 0) {
      hashes.splice(index, 1);
      record.twoFactorRecoveryHashes = hashes;
      valid = true;
    }
  } else {
    valid = verifyTotp(record.twoFactorSecret, String(codeInput ?? ''));
  }
  if (!valid) {
    recordAudit(toPublicUser(record), 'auth.2fa_failed', 'Código 2FA inválido');
    throw new HttpError(401, 'Código de verificación inválido.');
  }
  store.loginChallenges = store.loginChallenges.filter((item) => item.tokenHash !== challenge.tokenHash);
  record.updatedAt = new Date().toISOString();
  return finishLogin(record);
}

export async function requestPasswordReset(emailInput: string): Promise<{ ok: true; devResetUrl?: string }> {
  const email = String(emailInput ?? '').trim().toLowerCase();
  const record = store.users.find((u) => u.email.toLowerCase() === email && u.active && !u.inviteTokenHash);
  if (!record) return { ok: true };
  const token = generateRawToken();
  record.passwordResetTokenHash = hashOpaqueToken(token);
  record.passwordResetExpiresAt = new Date(Date.now() + RESET_TOKEN_MINUTES * 60_000).toISOString();
  record.updatedAt = new Date().toISOString();
  persist();
  const resetUrl = `${mailer.publicAppUrl()}/restablecer?token=${token}`;
  await mailer.sendMail({
    to: record.email,
    subject: 'Restablece tu contraseña de Updata',
    text: `Hola ${record.name},\n\nRecibimos una solicitud para restablecer tu contraseña de Updata. Abre este enlace (vence en ${RESET_TOKEN_MINUTES} minutos):\n${resetUrl}\n\nSi no solicitaste este cambio, ignora este correo.`,
  });
  recordAudit(
    { id: record.id, name: record.name, email: record.email },
    'auth.password_reset_requested',
    'Solicitud de restablecimiento de contraseña',
  );
  if (!mailer.isMailConfigured() && process.env.NODE_ENV !== 'production') {
    return { ok: true, devResetUrl: resetUrl };
  }
  return { ok: true };
}

export function resetPasswordWithToken(tokenInput: string, newPassword: string): PublicUser {
  const token = String(tokenInput ?? '').trim();
  const record = token
    ? store.users.find((u) => u.passwordResetTokenHash && safeHashEquals(u.passwordResetTokenHash, token))
    : undefined;
  if (
    !record ||
    !record.passwordResetExpiresAt ||
    Date.parse(record.passwordResetExpiresAt) <= Date.now() ||
    !record.active
  ) {
    throw new HttpError(422, 'El enlace para restablecer la contraseña es inválido o venció.');
  }
  validatePassword(newPassword);
  const { hash, salt } = hashPassword(newPassword);
  record.passwordHash = hash;
  record.passwordSalt = salt;
  record.passwordResetTokenHash = null;
  record.passwordResetExpiresAt = null;
  record.failedLoginCount = 0;
  record.lockedUntil = null;
  record.updatedAt = new Date().toISOString();
  endUserSessions(record.id);
  persist();
  const user = toPublicUser(record);
  recordAudit(user, 'auth.password_reset', 'Contraseña restablecida con enlace de recuperación');
  return user;
}

export async function inviteUser(
  input: Record<string, unknown>,
  actor: PublicUser,
): Promise<{ user: PublicUser; devInviteUrl?: string }> {
  const name = validateName(input.name);
  const email = validateEmail(input.email);
  if (store.users.some((u) => u.email.toLowerCase() === email)) {
    throw new HttpError(409, 'Ya existe un usuario con ese email.');
  }
  const roleId = validateRole(input.roleId);
  const tenantId = input.tenantId !== undefined && String(input.tenantId).trim() ? String(input.tenantId).trim() : actor.tenantId;
  const tenant = tenants.getTenant(tenantId);
  if (!tenant) throw new HttpError(422, 'La organización (tenant) indicada no existe.');
  if (!tenant.active) throw new HttpError(403, 'La organización indicada está inactiva.');
  const willBeActive = input.active === undefined ? true : Boolean(input.active);
  if (willBeActive) tenants.assertUserLimit(tenantId, countActiveTenantUsers(tenantId) + 1);
  const overrides = sanitizeOverrides(input.overrides);
  const token = generateRawToken();
  const now = new Date().toISOString();
  const randomPassword = crypto.randomBytes(24).toString('hex');
  const { hash, salt } = hashPassword(randomPassword);
  const record: UserRecord = {
    id: newId('usr'),
    name,
    email,
    passwordHash: hash,
    passwordSalt: salt,
    roleId,
    tenantId,
    active: willBeActive,
    overrides: roleId === 'superadmin' ? { allow: [], deny: [] } : overrides,
    createdAt: now,
    updatedAt: now,
    lastLoginAt: null,
    inviteTokenHash: hashOpaqueToken(token),
    inviteExpiresAt: new Date(Date.now() + INVITE_TOKEN_DAYS * 86_400_000).toISOString(),
    twoFactorEnabled: false,
  };
  store.users.push(record);
  persist();
  const inviteUrl = `${mailer.publicAppUrl()}/activar?token=${token}`;
  await mailer.sendMail({
    to: record.email,
    subject: 'Te invitaron a Updata',
    text: `Hola ${record.name},\n\n${actor.name} te invitó a unirte a Updata para la organización ${tenant.name}. Activa tu cuenta con una contraseña en este enlace (vence en ${INVITE_TOKEN_DAYS} días):\n${inviteUrl}`,
  });
  const user = toPublicUser(record);
  recordAudit(actor, 'user.invite', `Invitación enviada: ${user.name} (${user.email}) · rol ${user.roleName}`);
  if (!mailer.isMailConfigured() && process.env.NODE_ENV !== 'production') {
    return { user, devInviteUrl: inviteUrl };
  }
  return { user };
}

export function acceptInvitation(tokenInput: string, newPassword: string): PublicUser {
  const token = String(tokenInput ?? '').trim();
  const record = token ? store.users.find((u) => u.inviteTokenHash && safeHashEquals(u.inviteTokenHash, token)) : undefined;
  if (
    !record ||
    !record.inviteExpiresAt ||
    Date.parse(record.inviteExpiresAt) <= Date.now()
  ) {
    throw new HttpError(422, 'La invitación es inválida o venció. Solicita una nueva invitación.');
  }
  validatePassword(newPassword);
  if (!record.active) tenants.assertUserLimit(record.tenantId, countActiveTenantUsers(record.tenantId, record.id) + 1);
  const { hash, salt } = hashPassword(newPassword);
  record.passwordHash = hash;
  record.passwordSalt = salt;
  record.inviteTokenHash = null;
  record.inviteExpiresAt = null;
  record.active = true;
  record.updatedAt = new Date().toISOString();
  persist();
  const user = toPublicUser(record);
  recordAudit(user, 'user.accepted_invite', 'Invitación aceptada y contraseña establecida');
  return user;
}

/* --------------------------- 2FA (TOTP) --------------------------- */

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function base32Encode(buffer: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = '';
  for (const byte of buffer) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  return output;
}

function base32Decode(input: string): Buffer {
  const clean = input.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const char of clean) {
    const index = BASE32_ALPHABET.indexOf(char);
    if (index < 0) continue;
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

function totpAt(secret: string, step: number): string {
  const key = base32Decode(secret);
  const counter = Buffer.alloc(8);
  counter.writeUInt32BE(Math.floor(step / 0x100000000), 0);
  counter.writeUInt32BE(step >>> 0, 4);
  const hmac = crypto.createHmac('sha1', key).update(counter).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return String(binary % 1_000_000).padStart(6, '0');
}

export function verifyTotp(secret: string, codeInput: string, window = 1): boolean {
  const code = String(codeInput ?? '').replace(/\D/g, '').slice(0, 6);
  if (!secret || code.length !== 6) return false;
  const step = Math.floor(Date.now() / 30_000);
  for (let delta = -window; delta <= window; delta += 1) {
    const expected = totpAt(secret, step + delta);
    if (expected.length === code.length) {
      try {
        if (crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(code))) return true;
      } catch {
        // continúa
      }
    }
  }
  return false;
}

export function startTwoFactorSetup(userId: string): { secret: string; otpauthUrl: string } {
  const record = store.users.find((u) => u.id === userId);
  if (!record) throw new HttpError(404, 'Usuario no encontrado.');
  const secret = base32Encode(crypto.randomBytes(20));
  record.twoFactorPendingSecret = secret;
  record.twoFactorPendingCreatedAt = new Date().toISOString();
  record.updatedAt = new Date().toISOString();
  persist();
  const issuer = encodeURIComponent('Updata');
  const account = encodeURIComponent(record.email);
  return {
    secret,
    otpauthUrl: `otpauth://totp/${issuer}:${account}?secret=${secret}&issuer=${issuer}&algorithm=SHA1&digits=6&period=30`,
  };
}

export function enableTwoFactor(userId: string, code: string): { user: PublicUser; recoveryCodes: string[] } {
  const record = store.users.find((u) => u.id === userId);
  if (!record) throw new HttpError(404, 'Usuario no encontrado.');
  if (!record.twoFactorPendingSecret) throw new HttpError(422, 'Primero inicia la configuración de 2FA.');
  if (!verifyTotp(record.twoFactorPendingSecret, code)) {
    throw new HttpError(422, 'El código de 6 dígitos no es válido. Verifica la hora de tu dispositivo.');
  }
  const recoveryCodes = Array.from({ length: 10 }, () => crypto.randomBytes(4).toString('hex').toUpperCase());
  record.twoFactorSecret = record.twoFactorPendingSecret;
  record.twoFactorPendingSecret = null;
  record.twoFactorPendingCreatedAt = null;
  record.twoFactorEnabled = true;
  record.twoFactorRecoveryHashes = recoveryCodes.map((codeValue) => hashOpaqueToken(codeValue));
  record.updatedAt = new Date().toISOString();
  persist();
  const user = toPublicUser(record);
  recordAudit(user, 'auth.2fa_enabled', 'Verificación en dos pasos activada');
  return { user, recoveryCodes };
}

export function disableTwoFactor(userId: string, credential: string): PublicUser {
  const record = store.users.find((u) => u.id === userId);
  if (!record) throw new HttpError(404, 'Usuario no encontrado.');
  if (!record.twoFactorEnabled) throw new HttpError(422, 'La verificación en dos pasos no está activa.');
  const raw = String(credential ?? '').trim();
  const recoveryHashes = record.twoFactorRecoveryHashes ?? [];
  const recoveryIndex = recoveryHashes.findIndex((hash) => safeHashEquals(hash, raw.toUpperCase()));
  const valid = recoveryIndex >= 0 || verifyTotp(record.twoFactorSecret ?? '', raw);
  if (!valid) throw new HttpError(422, 'Código 2FA o código de recuperación inválido.');
  if (recoveryIndex >= 0) recoveryHashes.splice(recoveryIndex, 1);
  record.twoFactorEnabled = false;
  record.twoFactorSecret = null;
  record.twoFactorPendingSecret = null;
  record.twoFactorPendingCreatedAt = null;
  record.twoFactorRecoveryHashes = [];
  record.updatedAt = new Date().toISOString();
  persist();
  const user = toPublicUser(record);
  recordAudit(user, 'auth.2fa_disabled', 'Verificación en dos pasos desactivada');
  return user;
}

export function logoutAudit(user: PublicUser | undefined): void {
  if (!user) return;
  recordAudit(user, 'auth.logout', 'Cierre de sesión');
}

export function changeOwnPassword(userId: string, currentPassword: string, newPassword: string): PublicUser {
  const record = store.users.find((u) => u.id === userId);
  if (!record) throw new HttpError(404, 'Usuario no encontrado');
  if (!verifyPassword(currentPassword, record.passwordSalt, record.passwordHash)) {
    throw new HttpError(422, 'La contraseña actual no es correcta.');
  }
  validatePassword(newPassword);
  const { hash, salt } = hashPassword(newPassword);
  record.passwordHash = hash;
  record.passwordSalt = salt;
  record.updatedAt = new Date().toISOString();
  const user = toPublicUser(record);
  recordAudit(user, 'auth.password_change', 'Cambio de contraseña propio');
  persist();
  return user;
}

function validatePassword(password: unknown): string {
  const value = String(password ?? '');
  if (value.length < 8) throw new HttpError(422, 'La contraseña debe tener al menos 8 caracteres.');
  if (value.length > 200) throw new HttpError(422, 'La contraseña es demasiado larga.');
  return value;
}

function validateEmail(emailInput: unknown): string {
  const email = String(emailInput ?? '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(422, 'Ingresa un email válido.');
  if (email.length > 160) throw new HttpError(422, 'El email es demasiado largo.');
  return email;
}

function validateName(nameInput: unknown): string {
  const name = String(nameInput ?? '').trim();
  if (name.length < 2) throw new HttpError(422, 'El nombre debe tener al menos 2 caracteres.');
  if (name.length > 100) throw new HttpError(422, 'El nombre es demasiado largo.');
  return name;
}

function validateRole(roleId: unknown): RoleId {
  const role = store.roles.find((r) => r.id === roleId);
  if (!role) throw new HttpError(422, 'Rol inválido.');
  return role.id;
}

function countActiveSuperadmins(): number {
  return store.users.filter((u) => u.active && u.roleId === 'superadmin').length;
}

function countActiveTenantUsers(tenantId: string, excludeId?: string): number {
  return store.users.filter((u) => u.tenantId === tenantId && u.active && u.id !== excludeId).length;
}

export function listUsers(tenantId?: string): PublicUser[] {
  return store.users
    .filter((u) => !tenantId || u.tenantId === tenantId)
    .map((u) => toPublicUser(u))
    .sort((a, b) => a.name.localeCompare(b.name, 'es'));
}

export function listRoles(): { roles: RoleRecord[]; permissions: PermissionDef[]; modules: Array<{ module: string; permissions: PermissionDef[] }> } {
  return {
    roles: store.roles.map((r) => ({ ...r, permissions: r.id === 'superadmin' ? [...ALL_PERMISSIONS] : [...r.permissions] })),
    permissions: PERMISSIONS,
    modules: permissionsByModule(),
  };
}

export function createUser(input: Record<string, unknown>, actor: PublicUser): PublicUser {
  const name = validateName(input.name);
  const email = validateEmail(input.email);
  if (store.users.some((u) => u.email.toLowerCase() === email)) {
    throw new HttpError(409, 'Ya existe un usuario con ese email.');
  }
  const password = validatePassword(input.password);
  const roleId = validateRole(input.roleId);
  const tenantId = input.tenantId !== undefined && String(input.tenantId).trim() ? String(input.tenantId).trim() : actor.tenantId;
  const tenant = tenants.getTenant(tenantId);
  if (!tenant) throw new HttpError(422, 'La organización (tenant) indicada no existe.');
  if (!tenant.active) throw new HttpError(403, 'La organización indicada está inactiva.');
  const willBeActive = input.active === undefined ? true : Boolean(input.active);
  if (willBeActive) tenants.assertUserLimit(tenantId, countActiveTenantUsers(tenantId) + 1);
  const overrides = sanitizeOverrides(input.overrides);
  const now = new Date().toISOString();
  const { hash, salt } = hashPassword(password);
  const record: UserRecord = {
    id: newId('usr'),
    name,
    email,
    passwordHash: hash,
    passwordSalt: salt,
    roleId,
    tenantId,
    active: willBeActive,
    overrides: roleId === 'superadmin' ? { allow: [], deny: [] } : overrides,
    createdAt: now,
    updatedAt: now,
    lastLoginAt: null,
  };
  store.users.push(record);
  persist();
  const user = toPublicUser(record);
  recordAudit(actor, 'user.create', `Usuario creado: ${user.name} (${user.email}) · rol ${user.roleName}`);
  return user;
}

export function updateUser(id: string, patch: Record<string, unknown>, actor: PublicUser): PublicUser {
  const record = store.users.find((u) => u.id === id);
  if (!record) throw new HttpError(404, 'Usuario no encontrado.');

  const nextRoleId = patch.roleId !== undefined ? validateRole(patch.roleId) : record.roleId;
  const nextActive = patch.active !== undefined ? Boolean(patch.active) : record.active;

  if (!record.active && nextActive) {
    tenants.assertUserLimit(record.tenantId, countActiveTenantUsers(record.tenantId, record.id) + 1);
  }

  if (record.roleId === 'superadmin' && record.active && !(nextRoleId === 'superadmin' && nextActive)) {
    if (countActiveSuperadmins() <= 1) {
      throw new HttpError(422, 'Debe existir al menos un superadministrador activo.');
    }
  }

  const changes: string[] = [];
  if (patch.name !== undefined) {
    const name = validateName(patch.name);
    if (name !== record.name) {
      record.name = name;
      changes.push('nombre');
    }
  }
  if (patch.email !== undefined) {
    const email = validateEmail(patch.email);
    if (email !== record.email) {
      if (store.users.some((u) => u.id !== id && u.email.toLowerCase() === email)) {
        throw new HttpError(409, 'Ya existe un usuario con ese email.');
      }
      record.email = email;
      changes.push('email');
    }
  }
  if (nextRoleId !== record.roleId) {
    record.roleId = nextRoleId;
    changes.push('rol');
    if (nextRoleId === 'superadmin') record.overrides = { allow: [], deny: [] };
  }
  if (nextActive !== record.active) {
    record.active = nextActive;
    changes.push(nextActive ? 'activado' : 'desactivado');
  }
  if (patch.overrides !== undefined && record.roleId !== 'superadmin') {
    record.overrides = sanitizeOverrides(patch.overrides);
    changes.push('permisos individuales');
  }
  if (patch.password !== undefined && String(patch.password).trim() !== '') {
    const password = validatePassword(patch.password);
    const { hash, salt } = hashPassword(password);
    record.passwordHash = hash;
    record.passwordSalt = salt;
    changes.push('contraseña');
    endUserSessions(record.id);
  }
  if (!nextActive) endUserSessions(record.id);
  record.updatedAt = new Date().toISOString();
  persist();
  const user = toPublicUser(record);
  if (changes.length) {
    recordAudit(actor, 'user.update', `Usuario actualizado: ${user.name} (${user.email}) · cambios: ${changes.join(', ')}`);
  }
  return user;
}

export function deleteUser(id: string, actor: PublicUser): void {
  const record = store.users.find((u) => u.id === id);
  if (!record) throw new HttpError(404, 'Usuario no encontrado.');
  if (record.id === actor.id) throw new HttpError(422, 'No puedes eliminar tu propia cuenta.');
  if (record.roleId === 'superadmin' && record.active && countActiveSuperadmins() <= 1) {
    throw new HttpError(422, 'Debe existir al menos un superadministrador activo.');
  }
  const user = toPublicUser(record);
  store.users = store.users.filter((u) => u.id !== id);
  endUserSessions(id);
  persist();
  recordAudit(actor, 'user.delete', `Usuario eliminado: ${user.name} (${user.email})`);
}

export function updateRole(id: string, permissionsInput: unknown, actor: PublicUser): RoleRecord[] {
  const role = store.roles.find((r) => r.id === id);
  if (!role) throw new HttpError(404, 'Rol no encontrado.');
  if (role.locked || role.id === 'superadmin') {
    throw new HttpError(422, 'El rol Superadministrador siempre conserva todos los permisos y no se puede modificar.');
  }
  if (!Array.isArray(permissionsInput)) throw new HttpError(422, 'La lista de permisos es inválida.');
  const permissions = [...new Set(permissionsInput.map((p) => String(p)).filter((p) => PERMISSION_SET.has(p)))];
  role.permissions = permissions;
  persist();
  recordAudit(actor, 'role.update', `Permisos actualizados para el rol ${role.name} (${permissions.length} permisos)`);
  return listRoles().roles;
}
