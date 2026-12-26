import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DATA_DIR, normalizeText } from './catalog.js';
import { HttpError } from './workspace.js';
import { DEFAULT_TENANT_ID, getTenantLicense, type TenantLicense } from './tenants.js';
import { registerStore, saveRegistered } from './persistence.js';

/* ------------------------------------------------------------------ */
/* Licencia manual por organización, créditos diarios y salvaguardas    */
/* ------------------------------------------------------------------ */

export type PremiumField = 'email' | 'telefonos' | 'direccion' | 'contacto';
export type RevealRequest = PremiumField | 'pack';

export const PREMIUM_FIELDS: PremiumField[] = ['email', 'telefonos', 'direccion', 'contacto'];

export const FIELD_LABELS: Record<PremiumField, string> = {
  email: 'Correo electrónico',
  telefonos: 'Teléfono',
  direccion: 'Dirección',
  contacto: 'Persona de contacto',
};

export interface CostTable {
  email: number;
  telefonos: number;
  direccion: number;
  contacto: number;
  pack: number;
}

const DEFAULT_COSTS: CostTable = { email: 3, telefonos: 2, direccion: 1, contacto: 2, pack: 6 };
const MAX_EXPORT_ROWS_PER_REQUEST = 200;

/** Salvaguardas generales de la plataforma (independientes de la licencia). */
export const PLATFORM_DAILY_CATALOG_ROWS = 20_000;
export const PLATFORM_DAILY_EXPORT_ROWS = 3_000;
export const PLATFORM_DAILY_REVEALS = 500;

export interface CreditTransaction {
  id: string;
  at: string;
  userId: string;
  userName: string;
  type: 'reveal' | 'grant' | 'plan' | 'reset' | 'export' | 'config';
  credits: number;
  detail: string;
  traceId?: string;
  tenantId?: string;
}

interface DayCounters {
  day: string;
  reveals: number;
  catalogRows: number;
  exportRows: number;
  exports: number;
}

export interface UserDailyUsage {
  day: string;
  creditsUsed: number;
  reveals: number;
}

/** Almacén de datos desbloqueados y salvaguardas de la organización. */
interface Wallet {
  userId: string;
  tenantId: string;
  unlocked: Record<string, string[]>;
  counters: DayCounters;
  dailyByUser: Record<string, UserDailyUsage>;
  createdAt: string;
  updatedAt: string;
}

interface CommerceStore {
  pools: Record<string, Wallet>;
  costs: CostTable;
  transactions: CreditTransaction[];
}

export interface WalletSummary {
  license: TenantLicense;
  credits: { dailyLimit: number; usedToday: number; remainingToday: number; revealsToday: number };
  costs: CostTable;
  costMultipliers: { visitadoresMedicos: number };
  /** true: los datos revelados quedan desbloqueados para toda la organización. */
  sharedUnlocked: boolean;
  unlockedCount: number;
  limits: {
    dailyCatalogRows: number;
    dailyExportRows: number;
    dailyReveals: number;
    maxRowsPerExport: number;
  };
  today: { reveals: number; catalogRows: number; exportRows: number; exports: number };
  transactions: CreditTransaction[];
}

export interface AdminWalletRow {
  userId: string;
  name: string;
  email: string;
  roleId: string;
  roleName: string;
  active: boolean;
  usedToday: number;
  revealsToday: number;
  dailyLimit: number;
  remainingToday: number;
}

const COMMERCE_FILE = path.join(DATA_DIR, 'commerce.json');

function todayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

function positiveInt(value: unknown, fallback: number): number {
  const num = Number(value);
  return Number.isFinite(num) && num >= 0 ? Math.trunc(num) : fallback;
}

function freshCounters(day = todayKey()): DayCounters {
  return { day, reveals: 0, catalogRows: 0, exportRows: 0, exports: 0 };
}

function freshPool(tenantId: string = DEFAULT_TENANT_ID): Wallet {
  const now = new Date().toISOString();
  return {
    userId: 'company',
    tenantId,
    unlocked: {},
    counters: freshCounters(),
    dailyByUser: {},
    createdAt: now,
    updatedAt: now,
  };
}

function normalizePool(raw: unknown, tenantId: string): Wallet {
  const base = freshPool(tenantId);
  if (!raw || typeof raw !== 'object') return base;
  const input = raw as Partial<Wallet> & {
    counters?: Partial<DayCounters>;
    dailyByUser?: Record<string, Partial<UserDailyUsage>>;
  };
  const unlocked: Record<string, string[]> = {};
  if (input.unlocked && typeof input.unlocked === 'object') {
    for (const [cod, fields] of Object.entries(input.unlocked)) {
      if (!cod.trim() || !Array.isArray(fields)) continue;
      const clean = [...new Set(fields.map((field) => String(field)).filter(Boolean))];
      if (clean.length) unlocked[cod] = clean;
    }
  }
  const counters =
    input.counters && input.counters.day === todayKey()
      ? {
          day: todayKey(),
          reveals: positiveInt(input.counters.reveals, 0),
          catalogRows: positiveInt(input.counters.catalogRows, 0),
          exportRows: positiveInt(input.counters.exportRows, 0),
          exports: positiveInt(input.counters.exports, 0),
        }
      : freshCounters();
  const dailyByUser: Record<string, UserDailyUsage> = {};
  if (input.dailyByUser && typeof input.dailyByUser === 'object') {
    for (const [userId, usage] of Object.entries(input.dailyByUser)) {
      if (!userId.trim() || !usage || typeof usage !== 'object' || typeof usage.day !== 'string') continue;
      dailyByUser[userId] = {
        day: usage.day,
        creditsUsed: positiveInt(usage.creditsUsed, 0),
        reveals: positiveInt(usage.reveals, 0),
      };
    }
  }
  return {
    userId: 'company',
    tenantId,
    unlocked,
    counters,
    dailyByUser,
    createdAt: typeof input.createdAt === 'string' ? input.createdAt : base.createdAt,
    updatedAt: typeof input.updatedAt === 'string' ? input.updatedAt : base.updatedAt,
  };
}

function normalizeStoredStore(input: unknown): CommerceStore {
  const parsed = input && typeof input === 'object' ? (input as Partial<CommerceStore>) : {};
  const pools: Record<string, Wallet> = {};
  if (parsed.pools && typeof parsed.pools === 'object') {
    for (const [tenantId, pool] of Object.entries(parsed.pools)) {
      if (tenantId.trim() && pool && typeof pool === 'object') pools[tenantId] = normalizePool(pool, tenantId);
    }
  }
  if (Object.keys(pools).length === 0) pools[DEFAULT_TENANT_ID] = freshPool(DEFAULT_TENANT_ID);
  return {
    pools,
    costs: { ...DEFAULT_COSTS, ...(parsed.costs ?? {}) },
    transactions: Array.isArray(parsed.transactions) ? parsed.transactions : [],
  };
}

function loadStore(): CommerceStore {
  try {
    if (fs.existsSync(COMMERCE_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(COMMERCE_FILE, 'utf8')) as Partial<CommerceStore> & {
        pool?: Partial<Wallet>;
        wallets?: Record<string, Partial<Wallet>>;
      };
      const transactions = Array.isArray(parsed.transactions)
        ? parsed.transactions.map((tx) => ({ ...tx, tenantId: tx.tenantId ?? DEFAULT_TENANT_ID }))
        : [];
      if (parsed.pools && typeof parsed.pools === 'object') {
        const pools: Record<string, Wallet> = {};
        for (const [tenantId, wallet] of Object.entries(parsed.pools)) {
          pools[tenantId] = normalizePool(wallet, tenantId);
        }
        if (!pools[DEFAULT_TENANT_ID]) pools[DEFAULT_TENANT_ID] = freshPool(DEFAULT_TENANT_ID);
        return { pools, costs: { ...DEFAULT_COSTS, ...(parsed.costs ?? {}) }, transactions };
      }
      if (parsed.pool && typeof parsed.pool === 'object') {
        const tenantId = (parsed.pool as Partial<Wallet>).tenantId || DEFAULT_TENANT_ID;
        return {
          pools: { [tenantId]: normalizePool(parsed.pool, tenantId) },
          costs: { ...DEFAULT_COSTS, ...(parsed.costs ?? {}) },
          transactions,
        };
      }
      // Migración desde el modelo anterior (billeteras separadas por usuario):
      // se conservan los datos desbloqueados por organización.
      const legacyWallets = parsed.wallets && typeof parsed.wallets === 'object' ? Object.values(parsed.wallets) : [];
      if (legacyWallets.length) {
        const byTenant = new Map<string, Partial<Wallet>[]>();
        for (const wallet of legacyWallets) {
          if (!wallet || typeof wallet !== 'object') continue;
          const tenantId = wallet.tenantId || DEFAULT_TENANT_ID;
          const list = byTenant.get(tenantId) ?? [];
          list.push(wallet);
          byTenant.set(tenantId, list);
        }
        const pools: Record<string, Wallet> = {};
        for (const [tenantId, wallets] of byTenant) {
          const pool = freshPool(tenantId);
          for (const wallet of wallets) {
            for (const [cod, fields] of Object.entries(wallet.unlocked ?? {})) {
              pool.unlocked[cod] = [...new Set([...(pool.unlocked[cod] ?? []), ...fields])];
            }
          }
          pools[tenantId] = pool;
        }
        return { pools, costs: { ...DEFAULT_COSTS, ...(parsed.costs ?? {}) }, transactions };
      }
    }
  } catch (error) {
    console.warn('[commerce] no se pudo leer commerce.json, se reinicia:', (error as Error).message);
  }
  return { pools: { [DEFAULT_TENANT_ID]: freshPool(DEFAULT_TENANT_ID) }, costs: { ...DEFAULT_COSTS }, transactions: [] };
}

let store: CommerceStore = loadStore();

registerStore('commerce', {
  get: () => store,
  set: (data) => {
    store = normalizeStoredStore(data);
  },
});

function persist(): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = `${COMMERCE_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(store, null, 2));
  fs.renameSync(tmp, COMMERCE_FILE);
  saveRegistered('commerce');
}

function newId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(5).toString('hex')}`;
}

function addTransaction(tx: Omit<CreditTransaction, 'id' | 'at'>): void {
  store.transactions.unshift({
    id: newId('ctx'),
    at: new Date().toISOString(),
    tenantId: tx.tenantId ?? DEFAULT_TENANT_ID,
    ...tx,
  });
  if (store.transactions.length > 1000) store.transactions = store.transactions.slice(0, 1000);
}

function resetDailyCountersIfNeeded(wallet: Wallet): boolean {
  const today = todayKey();
  if (wallet.counters?.day !== today) {
    wallet.counters = freshCounters();
    return true;
  }
  return false;
}

function ensureWallet(tenantId: string = DEFAULT_TENANT_ID): Wallet {
  const key = tenantId || DEFAULT_TENANT_ID;
  if (!store.pools) store.pools = {};
  if (!store.pools[key]) store.pools[key] = freshPool(key);
  const wallet = store.pools[key];
  if (resetDailyCountersIfNeeded(wallet)) {
    wallet.updatedAt = new Date().toISOString();
    persist();
  }
  return wallet;
}

function peekDaily(wallet: Wallet, userId: string): UserDailyUsage {
  const day = todayKey();
  const current = wallet.dailyByUser[userId];
  if (!current || current.day !== day) return { day, creditsUsed: 0, reveals: 0 };
  return current;
}

function ensureDailyMutable(wallet: Wallet, userId: string): UserDailyUsage {
  const current = peekDaily(wallet, userId);
  if (wallet.dailyByUser[userId]?.day !== current.day) wallet.dailyByUser[userId] = current;
  return current;
}

function summarizeWallet(wallet: Wallet, userId: string): WalletSummary {
  const license = getTenantLicense(wallet.tenantId);
  const daily = peekDaily(wallet, userId);
  const dailyLimit = license.dailyCreditsPerUser;
  return {
    license,
    credits: {
      dailyLimit,
      usedToday: daily.creditsUsed,
      remainingToday: Math.max(0, dailyLimit - daily.creditsUsed),
      revealsToday: daily.reveals,
    },
    costs: { ...store.costs },
    costMultipliers: { visitadoresMedicos: VISITADOR_COST_MULTIPLIER },
    sharedUnlocked: true,
    unlockedCount: Object.values(wallet.unlocked).reduce((acc, fields) => acc + fields.length, 0),
    limits: {
      dailyCatalogRows: PLATFORM_DAILY_CATALOG_ROWS,
      dailyExportRows: PLATFORM_DAILY_EXPORT_ROWS,
      dailyReveals: PLATFORM_DAILY_REVEALS,
      maxRowsPerExport: MAX_EXPORT_ROWS_PER_REQUEST,
    },
    today: {
      reveals: wallet.counters.reveals,
      catalogRows: wallet.counters.catalogRows,
      exportRows: wallet.counters.exportRows,
      exports: wallet.counters.exports,
    },
    transactions: store.transactions.filter((tx) => (tx.tenantId ?? DEFAULT_TENANT_ID) === wallet.tenantId).slice(0, 20),
  };
}

export function getWalletSummary(userId: string, _roleId?: string, tenantId: string = DEFAULT_TENANT_ID): WalletSummary {
  const wallet = ensureWallet(tenantId);
  return summarizeWallet(wallet, userId);
}

/** Datos desbloqueados: son de la organización y quedan disponibles para todo el equipo. */
export function getUnlockedFields(_userId: string, codEntidad: string, tenantId: string = DEFAULT_TENANT_ID): string[] {
  return store.pools?.[tenantId || DEFAULT_TENANT_ID]?.unlocked?.[codEntidad] ?? [];
}

/* ------------------------------------------------------------------ */
/* Revelación de datos premium con créditos diarios por usuario         */
/* ------------------------------------------------------------------ */

export const VISITADOR_COST_MULTIPLIER = 2;

/** Los datos de contacto de visitadores médicos cuestan el doble de créditos. */
export function premiumCostMultiplier(entityType?: string | null): number {
  return normalizeText(entityType ?? '') === normalizeText('Visitadores Medicos') ? VISITADOR_COST_MULTIPLIER : 1;
}

export function computeRevealCost(missing: PremiumField[], request: RevealRequest, multiplier = 1): number {
  if (!missing.length) return 0;
  const sum = missing.reduce((acc, field) => acc + store.costs[field], 0);
  const base = request === 'pack' ? Math.min(store.costs.pack, sum) : sum;
  return base * multiplier;
}

export function revealContactFields(input: {
  userId: string;
  roleId?: string;
  userName: string;
  codEntidad: string;
  request: RevealRequest;
  entityType?: string | null;
  tenantId?: string;
  contact: { email: string | null; telefonos: string | null; direccion: string | null; contacto: string | null };
}) {
  const { userId, userName, codEntidad, request, contact } = input;
  const wallet = ensureWallet(input.tenantId);
  const license = getTenantLicense(wallet.tenantId);
  const costMultiplier = premiumCostMultiplier(input.entityType);
  const requestedFields: PremiumField[] = request === 'pack' ? [...PREMIUM_FIELDS] : [request];

  const clean = (value: string | null | undefined): string | null => {
    const text = String(value ?? '').trim();
    return text ? text : null;
  };
  const contactValues: Record<PremiumField, string | null> = {
    email: clean(contact.email),
    telefonos: clean(contact.telefonos),
    direccion: clean(contact.direccion),
    contacto: clean(contact.contacto),
  };

  const unlockedSet = new Set(wallet.unlocked[codEntidad] ?? []);
  const missing = requestedFields.filter((field) => contactValues[field] && !unlockedSet.has(field));

  let charged = 0;
  if (missing.length > 0) {
    const daily = ensureDailyMutable(wallet, userId);
    if (daily.reveals + missing.length > PLATFORM_DAILY_REVEALS) {
      throw new HttpError(
        429,
        `Alcanzaste el límite diario de ${PLATFORM_DAILY_REVEALS} revelaciones de la plataforma. Podrás revelar más datos mañana.`,
      );
    }
    const cost = computeRevealCost(missing, request, costMultiplier);
    const remainingDaily = Math.max(0, license.dailyCreditsPerUser - daily.creditsUsed);
    if (cost > remainingDaily) {
      throw new HttpError(
        402,
        `Créditos diarios insuficientes: esta revelación cuesta ${cost} crédito(s) y te quedan ${remainingDaily} de tu límite de ${license.dailyCreditsPerUser} créditos diarios por usuario. Podrás continuar mañana o solicitar un ajuste de licencia al administrador.`,
      );
    }
    charged = cost;
    daily.creditsUsed += cost;
    daily.reveals += missing.length;
    wallet.counters.reveals += missing.length;
    wallet.unlocked[codEntidad] = [...new Set([...unlockedSet, ...missing])];
    addTransaction({
      userId,
      userName,
      tenantId: wallet.tenantId,
      type: 'reveal',
      credits: -cost,
      detail: `Reveló ${missing.map((field) => FIELD_LABELS[field]).join(', ')} de la entidad #${codEntidad}${
        costMultiplier > 1 ? ` (tarifa ×${costMultiplier} visitador médico)` : ''
      }`,
    });
  }

  wallet.updatedAt = new Date().toISOString();
  persist();

  const values: Partial<Record<PremiumField, string | null>> = {};
  for (const field of requestedFields) values[field] = contactValues[field];

  return {
    cod_entidad: codEntidad,
    values,
    newly_unlocked: missing,
    charged,
    request,
    costMultiplier,
    wallet: summarizeWallet(wallet, userId),
  };
}

/* ------------------------------------------------------------------ */
/* Salvaguardas: cuotas diarias de catálogo y exportación               */
/* ------------------------------------------------------------------ */

export function consumeCatalogRows(
  _userId: string,
  _roleId: string | undefined,
  rows: number,
  unlimited = false,
  tenantId: string = DEFAULT_TENANT_ID,
) {
  const wallet = ensureWallet(tenantId);
  const limit = PLATFORM_DAILY_CATALOG_ROWS;
  if (!unlimited && wallet.counters.catalogRows + rows > limit) {
    throw new HttpError(
      429,
      `Límite diario de consulta del catálogo alcanzado (${limit.toLocaleString('es-VE')} filas). Refina tu búsqueda con filtros o inténtalo mañana.`,
    );
  }
  wallet.counters.catalogRows += rows;
  wallet.updatedAt = new Date().toISOString();
  persist();
  return { used: wallet.counters.catalogRows, limit };
}

const EXPORT_SCOPE_LABELS: Record<string, string> = {
  directory: 'Directorio',
  screener: 'Screener',
  crm: 'Listas CRM',
  shipments: 'Envíos',
};

export function consumeExportRows(input: {
  userId: string;
  roleId?: string;
  userName: string;
  scope: string;
  rows: number;
  tenantId?: string;
}) {
  const { userId, userName, scope, rows } = input;
  if (!Number.isFinite(rows) || rows < 1) throw new HttpError(422, 'La exportación no contiene filas.');
  if (rows > MAX_EXPORT_ROWS_PER_REQUEST) {
    throw new HttpError(422, `Máximo ${MAX_EXPORT_ROWS_PER_REQUEST} filas por exportación. Filtra mejor tus resultados.`);
  }
  const wallet = ensureWallet(input.tenantId);
  const limit = PLATFORM_DAILY_EXPORT_ROWS;
  if (wallet.counters.exportRows + rows > limit) {
    throw new HttpError(
      429,
      `Límite diario de exportación alcanzado (${limit.toLocaleString('es-VE')} filas). Hoy ya exportaste ${wallet.counters.exportRows.toLocaleString('es-VE')} filas.`,
    );
  }
  wallet.counters.exportRows += rows;
  wallet.counters.exports += 1;
  wallet.updatedAt = new Date().toISOString();
  const exportId = newId('exp');
  const traceId = `trc_${crypto.randomBytes(5).toString('hex')}`;
  addTransaction({
    userId,
    userName,
    tenantId: wallet.tenantId,
    type: 'export',
    credits: 0,
    detail: `Exportación CSV · ${EXPORT_SCOPE_LABELS[scope] ?? scope} · ${rows} fila(s)`,
    traceId,
  });
  persist();
  return {
    allowed: true,
    exportId,
    traceId,
    rows,
    scope,
    remainingToday: Math.max(0, limit - wallet.counters.exportRows),
    dailyLimit: limit,
  };
}

/* ------------------------------------------------------------------ */
/* Administración de licencia manual y consumo diario                  */
/* ------------------------------------------------------------------ */

export function getAdminCredits(
  users: Array<{ id: string; name: string; email: string; roleId: string; roleName: string; active?: boolean }>,
  tenantId: string = DEFAULT_TENANT_ID,
) {
  const wallet = ensureWallet(tenantId);
  const license = getTenantLicense(tenantId);
  const activeUsers = users.filter((user) => user.active !== false).length;
  const wallets: AdminWalletRow[] = users.map((user) => {
    const daily = peekDaily(wallet, user.id);
    const dailyLimit = license.dailyCreditsPerUser;
    return {
      userId: user.id,
      name: user.name,
      email: user.email,
      roleId: user.roleId,
      roleName: user.roleName,
      active: user.active !== false,
      usedToday: daily.creditsUsed,
      revealsToday: daily.reveals,
      dailyLimit,
      remainingToday: Math.max(0, dailyLimit - daily.creditsUsed),
    };
  });
  return {
    license: {
      ...license,
      activeUsers,
      totalUsers: users.length,
      seatsExceeded: activeUsers > license.maxUsers,
    },
    costs: { ...store.costs },
    wallets,
    transactions: store.transactions.filter((tx) => (tx.tenantId ?? DEFAULT_TENANT_ID) === tenantId).slice(0, 120),
    safeguards: {
      maxRowsPerExport: MAX_EXPORT_ROWS_PER_REQUEST,
      dailyCatalogRows: PLATFORM_DAILY_CATALOG_ROWS,
      dailyExportRows: PLATFORM_DAILY_EXPORT_ROWS,
      dailyRevealsPerUser: PLATFORM_DAILY_REVEALS,
      notes: [
        'La licencia es manual: el superadministrador define la cantidad de usuarios y el máximo de créditos diarios por usuario.',
        'Cada usuario consume su propio máximo diario de créditos; los datos revelados quedan desbloqueados para toda la organización.',
        'Los créditos diarios se renuevan automáticamente cada día. No hay mensualidad, facturación automática ni pasarelas de pago.',
        'Los datos de contacto de visitadores médicos se cobran al doble de la tarifa base.',
        'Las exportaciones CSV quedan registradas con un trace id por usuario y están limitadas por filas y por día.',
        'Sin permiso «Ver datos de contacto» los campos premium nunca se envían al navegador.',
      ],
    },
  };
}

export function resetWalletUsage(
  _userId: string,
  _roleId: string | undefined,
  actorName: string,
  tenantId: string = DEFAULT_TENANT_ID,
) {
  const wallet = ensureWallet(tenantId);
  wallet.dailyByUser = {};
  wallet.counters = freshCounters();
  wallet.updatedAt = new Date().toISOString();
  addTransaction({
    userId: 'system',
    userName: actorName,
    tenantId: wallet.tenantId,
    type: 'reset',
    credits: 0,
    detail: 'Consumo diario de créditos reiniciado por administración',
  });
  persist();
  return wallet;
}

export function updateCosts(patch: Record<string, unknown>, actorName: string, tenantId: string = DEFAULT_TENANT_ID) {
  const next: CostTable = { ...store.costs };
  const keys: Array<keyof CostTable> = ['email', 'telefonos', 'direccion', 'contacto', 'pack'];
  for (const key of keys) {
    if (patch[key] === undefined) continue;
    const value = Number(patch[key]);
    if (!Number.isFinite(value) || value < 0 || value > 100 || !Number.isInteger(value)) {
      throw new HttpError(422, `El costo de ${key} debe ser un entero entre 0 y 100 créditos.`);
    }
    next[key] = value;
  }
  store.costs = next;
  addTransaction({
    userId: 'system',
    userName: actorName,
    tenantId,
    type: 'config',
    credits: 0,
    detail: `Tarifas de datos actualizadas (correo ${next.email}, teléfono ${next.telefonos}, dirección ${next.direccion}, contacto ${next.contacto}, pack ${next.pack})`,
  });
  persist();
  return { ...store.costs };
}

export function getCosts(): CostTable {
  return { ...store.costs };
}
