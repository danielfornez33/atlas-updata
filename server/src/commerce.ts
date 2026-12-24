import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DATA_DIR, normalizeText } from './catalog.js';
import { HttpError } from './workspace.js';
import { DEFAULT_TENANT_ID } from './tenants.js';
import { registerStore, saveRegistered } from './persistence.js';

/* ------------------------------------------------------------------ */
/* Planes de droguería, bolsa compartida de créditos y salvaguardas     */
/* ------------------------------------------------------------------ */

export type PlanId = 'basico' | 'profesional' | 'enterprise';
export type PremiumField = 'email' | 'telefonos' | 'direccion' | 'contacto';
export type RevealRequest = PremiumField | 'pack';

export const PREMIUM_FIELDS: PremiumField[] = ['email', 'telefonos', 'direccion', 'contacto'];

export const FIELD_LABELS: Record<PremiumField, string> = {
  email: 'Correo electrónico',
  telefonos: 'Teléfono',
  direccion: 'Dirección',
  contacto: 'Persona de contacto',
};

export interface PlanDef {
  id: PlanId;
  name: string;
  tagline: string;
  priceUsd: number;
  monthlyCredits: number;
  dailyRevealLimit: number;
  dailyExportRows: number;
  dailyCatalogRows: number;
  /** Número máximo de vendedores activos incluidos; null = ilimitados. */
  seats: number | null;
  features: string[];
}

export const PLANS: PlanDef[] = [
  {
    id: 'basico',
    name: 'Droguería Inicio',
    tagline: 'Para droguerías que empiezan a ordenar su operación comercial',
    priceUsd: 19,
    monthlyCredits: 60,
    dailyRevealLimit: 30,
    dailyExportRows: 150,
    dailyCatalogRows: 2500,
    seats: 3,
    features: [
      'Hasta 3 vendedores incluidos',
      '60 créditos/mes compartidos',
      '30 revelaciones/día',
      '150 filas de exportación/día',
      '2.500 filas de catálogo/día',
      'CRM, cartera y rutero offline',
    ],
  },
  {
    id: 'profesional',
    name: 'Droguería Comercial',
    tagline: 'Para droguerías con preventa y cobranza en la calle',
    priceUsd: 49,
    monthlyCredits: 250,
    dailyRevealLimit: 80,
    dailyExportRows: 600,
    dailyCatalogRows: 5000,
    seats: 8,
    features: [
      'Hasta 8 vendedores incluidos',
      '250 créditos/mes compartidos',
      '80 revelaciones/día',
      '600 filas de exportación/día',
      '5.000 filas de catálogo/día',
      'Inteligencia de farmacias, supervisión y cobranza',
    ],
  },
  {
    id: 'enterprise',
    name: 'Droguería Corporativo',
    tagline: 'Para cadenas y distribuidores multi-sucursal',
    priceUsd: 129,
    monthlyCredits: 1000,
    dailyRevealLimit: 250,
    dailyExportRows: 3000,
    dailyCatalogRows: 20000,
    seats: null,
    features: [
      'Vendedores ilimitados',
      '1.000 créditos/mes compartidos',
      '250 revelaciones/día',
      '3.000 filas de exportación/día',
      '20.000 filas de catálogo/día',
      'Multi-sucursal, integración ERP, API y reportes',
    ],
  },
];

export const DEFAULT_COMPANY_PLAN: PlanId = 'profesional';

export interface CostTable {
  email: number;
  telefonos: number;
  direccion: number;
  contacto: number;
  pack: number;
}

const DEFAULT_COSTS: CostTable = { email: 3, telefonos: 2, direccion: 1, contacto: 2, pack: 6 };
const PERIOD_DAYS = 30;
const MAX_EXPORT_ROWS_PER_REQUEST = 200;

export interface CreditTransaction {
  id: string;
  at: string;
  userId: string;
  userName: string;
  type: 'reveal' | 'grant' | 'plan' | 'reset' | 'export';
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

/** Billetera única de la droguería (bolsa compartida por todo el equipo). */
interface Wallet {
  userId: string;
  tenantId: string;
  planId: PlanId;
  periodStart: string;
  periodEnd: string;
  bonusCredits: number;
  usedThisPeriod: number;
  unlocked: Record<string, string[]>;
  counters: DayCounters;
  createdAt: string;
  updatedAt: string;
}

interface CommerceStore {
  pools: Record<string, Wallet>;
  costs: CostTable;
  transactions: CreditTransaction[];
}

export interface WalletSummary {
  plan: PlanDef;
  plans: PlanDef[];
  credits: { included: number; bonus: number; used: number; remaining: number };
  costs: CostTable;
  costMultipliers: { visitadoresMedicos: number };
  /** true: los créditos pertenecen a la bolsa compartida de la droguería. */
  pooled: boolean;
  payer: 'drogueria';
  period: { start: string; end: string };
  unlockedCount: number;
  limits: { dailyRevealLimit: number; dailyExportRows: number; dailyCatalogRows: number; maxRowsPerExport: number };
  today: { reveals: number; catalogRows: number; exportRows: number; exports: number };
  transactions: CreditTransaction[];
}

export interface AdminWalletRow extends WalletSummary {
  userId: string;
  name: string;
  email: string;
  roleId: string;
  roleName: string;
  active: boolean;
  /** Créditos consumidos por este usuario durante el ciclo actual. */
  usedThisCycle: number;
}

const COMMERCE_FILE = path.join(DATA_DIR, 'commerce.json');

function todayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

function addDaysIso(days: number): string {
  return new Date(Date.now() + days * 86_400_000).toISOString();
}

function freshCounters(): DayCounters {
  return { day: todayKey(), reveals: 0, catalogRows: 0, exportRows: 0, exports: 0 };
}

function freshPool(tenantId: string = DEFAULT_TENANT_ID, planId: PlanId = DEFAULT_COMPANY_PLAN): Wallet {
  const now = new Date().toISOString();
  return {
    userId: 'company',
    tenantId,
    planId,
    periodStart: now,
    periodEnd: addDaysIso(PERIOD_DAYS),
    bonusCredits: 0,
    usedThisPeriod: 0,
    unlocked: {},
    counters: freshCounters(),
    createdAt: now,
    updatedAt: now,
  };
}

function normalizePool(raw: Partial<Wallet> | undefined, tenantId: string): Wallet {
  const base = freshPool(tenantId);
  if (!raw || typeof raw !== 'object') return base;
  const plan = getPlan(String(raw.planId ?? '')) ? (String(raw.planId) as PlanId) : base.planId;
  return {
    userId: 'company',
    tenantId,
    planId: plan,
    periodStart: typeof raw.periodStart === 'string' ? raw.periodStart : base.periodStart,
    periodEnd: typeof raw.periodEnd === 'string' ? raw.periodEnd : base.periodEnd,
    bonusCredits: Number.isFinite(Number(raw.bonusCredits)) ? Math.max(0, Number(raw.bonusCredits)) : 0,
    usedThisPeriod: Number.isFinite(Number(raw.usedThisPeriod)) ? Math.max(0, Number(raw.usedThisPeriod)) : 0,
    unlocked: raw.unlocked && typeof raw.unlocked === 'object' ? raw.unlocked : {},
    counters: raw.counters && typeof raw.counters === 'object' ? { ...freshCounters(), ...raw.counters } : freshCounters(),
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : base.createdAt,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : base.updatedAt,
  };
}

export function getPlan(planId: string): PlanDef | undefined {
  return PLANS.find((plan) => plan.id === planId);
}

export function getPlans(): PlanDef[] {
  return PLANS;
}

function bestPlanForWallets(wallets: Array<Partial<Wallet>>): PlanId {
  const rank: Record<string, number> = { basico: 0, profesional: 1, enterprise: 2 };
  let best: PlanId = DEFAULT_COMPANY_PLAN;
  let bestRank = -1;
  for (const wallet of wallets) {
    const r = rank[String(wallet.planId ?? '')] ?? 0;
    if (r > bestRank) {
      bestRank = r;
      best = getPlan(String(wallet.planId ?? '')) ? (String(wallet.planId) as PlanId) : DEFAULT_COMPANY_PLAN;
    }
  }
  return best;
}

function loadStore(): CommerceStore {
  try {
    if (fs.existsSync(COMMERCE_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(COMMERCE_FILE, 'utf8')) as Partial<CommerceStore> & {
        pool?: Partial<Wallet>;
        wallets?: Record<string, Wallet>;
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
      // se agrupan por tenant y se unen los datos ya desbloqueados del equipo.
      const legacyWallets = parsed.wallets && typeof parsed.wallets === 'object' ? Object.values(parsed.wallets) : [];
      if (legacyWallets.length) {
        const byTenant = new Map<string, Wallet[]>();
        for (const wallet of legacyWallets) {
          const tenantId = (wallet as Partial<Wallet>).tenantId || DEFAULT_TENANT_ID;
          const list = byTenant.get(tenantId) ?? [];
          list.push(wallet);
          byTenant.set(tenantId, list);
        }
        const pools: Record<string, Wallet> = {};
        for (const [tenantId, wallets] of byTenant) {
          const pool = freshPool(tenantId, bestPlanForWallets(wallets));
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

function normalizeStoredStore(input: unknown): CommerceStore {
  const parsed = input && typeof input === 'object' ? (input as Partial<CommerceStore>) : {};
  const pools: Record<string, Wallet> = {};
  if (parsed.pools && typeof parsed.pools === 'object') {
    for (const [tenantId, pool] of Object.entries(parsed.pools)) {
      if (tenantId.trim() && pool && typeof pool === 'object') pools[tenantId] = pool;
    }
  }
  if (Object.keys(pools).length === 0) pools[DEFAULT_TENANT_ID] = freshPool(DEFAULT_TENANT_ID);
  return {
    pools,
    costs: { ...DEFAULT_COSTS, ...(parsed.costs ?? {}) },
    transactions: Array.isArray(parsed.transactions) ? parsed.transactions : [],
  };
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

function rolloverIfNeeded(wallet: Wallet): boolean {
  let changed = resetDailyCountersIfNeeded(wallet);
  if (Date.parse(wallet.periodEnd) <= Date.now()) {
    const periodMs = PERIOD_DAYS * 86_400_000;
    let start = Date.parse(wallet.periodEnd);
    while (start + periodMs <= Date.now()) start += periodMs;
    wallet.periodStart = new Date(start).toISOString();
    wallet.periodEnd = new Date(start + periodMs).toISOString();
    wallet.usedThisPeriod = 0;
    changed = true;
    addTransaction({
      userId: 'company',
      userName: 'Sistema',
      tenantId: wallet.tenantId,
      type: 'reset',
      credits: 0,
      detail: `Nuevo ciclo mensual de la droguería iniciado (${PERIOD_DAYS} días)`,
    });
  }
  return changed;
}

/**
 * Devuelve la billetera compartida de la droguería. Todos los usuarios de la
 * empresa consumen de la misma bolsa; los vendedores no tienen plan ni pago
 * individual. Se conserva la firma (userId, roleId) por compatibilidad.
 */
function ensureWallet(_userId?: string, _roleId?: string, tenantId: string = DEFAULT_TENANT_ID): Wallet {
  const key = tenantId || DEFAULT_TENANT_ID;
  if (!store.pools) store.pools = {};
  if (!store.pools[key]) store.pools[key] = freshPool(key);
  const wallet = store.pools[key];
  let changed = false;
  if (rolloverIfNeeded(wallet)) changed = true;
  if (changed) {
    wallet.updatedAt = new Date().toISOString();
    persist();
  }
  return wallet;
}

function creditsRemaining(wallet: Wallet, plan: PlanDef): number {
  return Math.max(0, plan.monthlyCredits + wallet.bonusCredits - wallet.usedThisPeriod);
}

function summarizeWallet(wallet: Wallet, _userId: string): WalletSummary {
  const plan = getPlan(wallet.planId) ?? PLANS[0];
  return {
    plan,
    plans: PLANS,
    credits: {
      included: plan.monthlyCredits,
      bonus: wallet.bonusCredits,
      used: wallet.usedThisPeriod,
      remaining: creditsRemaining(wallet, plan),
    },
    costs: { ...store.costs },
    costMultipliers: { visitadoresMedicos: VISITADOR_COST_MULTIPLIER },
    pooled: true,
    payer: 'drogueria',
    period: { start: wallet.periodStart, end: wallet.periodEnd },
    unlockedCount: Object.values(wallet.unlocked).reduce((acc, fields) => acc + fields.length, 0),
    limits: {
      dailyRevealLimit: plan.dailyRevealLimit,
      dailyExportRows: plan.dailyExportRows,
      dailyCatalogRows: plan.dailyCatalogRows,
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

export function getWalletSummary(userId: string, roleId?: string, tenantId: string = DEFAULT_TENANT_ID): WalletSummary {
  const wallet = ensureWallet(userId, roleId, tenantId);
  return summarizeWallet(wallet, userId);
}

export function getCompanyPlan(tenantId: string = DEFAULT_TENANT_ID): PlanDef {
  const wallet = ensureWallet('company', undefined, tenantId);
  return getPlan(wallet.planId) ?? PLANS[0];
}

/** Valida el límite de vendedores activos del plan de la droguería. */
export function assertVendedorSeat(activeSellersAfterChange: number, tenantId: string = DEFAULT_TENANT_ID): void {
  const plan = getCompanyPlan(tenantId);
  if (plan.seats !== null && activeSellersAfterChange > plan.seats) {
    throw new HttpError(
      422,
      `El plan ${plan.name} permite hasta ${plan.seats} vendedores activos. Mejora el plan de la droguería para agregar más vendedores.`,
    );
  }
}

/** Datos desbloqueados: son de la droguería y quedan disponibles para todo el equipo del tenant. */
export function getUnlockedFields(_userId: string, codEntidad: string, tenantId: string = DEFAULT_TENANT_ID): string[] {
  return store.pools?.[tenantId || DEFAULT_TENANT_ID]?.unlocked?.[codEntidad] ?? [];
}

/* ------------------------------------------------------------------ */
/* Revelación de datos premium con créditos                             */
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
  const { userId, roleId, userName, codEntidad, request, contact } = input;
  const wallet = ensureWallet(userId, roleId, input.tenantId);
  const plan = getPlan(wallet.planId) ?? PLANS[0];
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
    const remainingDaily = plan.dailyRevealLimit - wallet.counters.reveals;
    if (missing.length > remainingDaily) {
      throw new HttpError(
        429,
        `Alcanzaste el límite diario de ${plan.dailyRevealLimit} revelaciones del plan ${plan.name}. Podrás revelar más datos mañana o mejorar el plan de la droguería.`,
      );
    }
    const cost = computeRevealCost(missing, request, costMultiplier);
    const remaining = creditsRemaining(wallet, plan);
    if (cost > remaining) {
      throw new HttpError(
        402,
        `Créditos insuficientes: esta revelación cuesta ${cost} crédito(s) y a la droguería le quedan ${remaining} en la bolsa compartida. Pide una recarga al administrador.`,
      );
    }
    charged = cost;
    wallet.usedThisPeriod += cost;
    wallet.unlocked[codEntidad] = [...new Set([...unlockedSet, ...missing])];
    wallet.counters.reveals += missing.length;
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
/* Salvaguardas: cuotas diarias de catálogo, exportación y auditoría    */
/* ------------------------------------------------------------------ */

export function consumeCatalogRows(
  userId: string,
  roleId: string | undefined,
  rows: number,
  unlimited = false,
  tenantId: string = DEFAULT_TENANT_ID,
) {
  const wallet = ensureWallet(userId, roleId, tenantId);
  const plan = getPlan(wallet.planId) ?? PLANS[0];
  const limit = plan.dailyCatalogRows;
  if (!unlimited && wallet.counters.catalogRows + rows > limit) {
    throw new HttpError(
      429,
      `Límite diario de consulta del catálogo alcanzado (${limit.toLocaleString('es-VE')} filas en el plan ${plan.name}). Refina tu búsqueda con filtros o inténtalo mañana.`,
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
  const { userId, roleId, userName, scope, rows } = input;
  if (!Number.isFinite(rows) || rows < 1) throw new HttpError(422, 'La exportación no contiene filas.');
  if (rows > MAX_EXPORT_ROWS_PER_REQUEST) {
    throw new HttpError(422, `Máximo ${MAX_EXPORT_ROWS_PER_REQUEST} filas por exportación. Filtra mejor tus resultados.`);
  }
  const wallet = ensureWallet(userId, roleId, input.tenantId);
  const plan = getPlan(wallet.planId) ?? PLANS[0];
  const limit = plan.dailyExportRows;
  if (wallet.counters.exportRows + rows > limit) {
    throw new HttpError(
      429,
      `Límite diario de exportación alcanzado (${limit.toLocaleString('es-VE')} filas en el plan ${plan.name}). Hoy ya exportaste ${wallet.counters.exportRows.toLocaleString('es-VE')} filas.`,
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
/* Administración de créditos (bolsa única de la droguería)             */
/* ------------------------------------------------------------------ */

export function getAdminCredits(
  users: Array<{ id: string; name: string; email: string; roleId: string; roleName: string; active?: boolean }>,
  tenantId: string = DEFAULT_TENANT_ID,
) {
  const pool = ensureWallet('company', undefined, tenantId);
  const summary = summarizeWallet(pool, 'company');
  const plan = summary.plan;
  const seatsUsed = users.filter((user) => user.roleId === 'vendedor' && user.active !== false).length;
  const cycleStart = Date.parse(pool.periodStart);
  const usageByUser = new Map<string, number>();
  for (const tx of store.transactions) {
    if ((tx.tenantId ?? DEFAULT_TENANT_ID) !== tenantId) continue;
    if (tx.type !== 'reveal' || tx.credits >= 0) continue;
    if (Number.isFinite(cycleStart) && Date.parse(tx.at) < cycleStart) continue;
    usageByUser.set(tx.userId, (usageByUser.get(tx.userId) ?? 0) + Math.abs(tx.credits));
  }
  const wallets: AdminWalletRow[] = users.map((user) => ({
    userId: user.id,
    name: user.name,
    email: user.email,
    roleId: user.roleId,
    roleName: user.roleName,
    active: user.active !== false,
    usedThisCycle: usageByUser.get(user.id) ?? 0,
    ...summary,
  }));
  return {
    plans: PLANS,
    costs: { ...store.costs },
    pool: {
      ...summary,
      seatsUsed,
      seatsLimit: plan.seats,
      seatsExceeded: plan.seats !== null && seatsUsed > plan.seats,
    },
    wallets,
    transactions: store.transactions.filter((tx) => (tx.tenantId ?? DEFAULT_TENANT_ID) === tenantId).slice(0, 120),
    safeguards: {
      maxRowsPerExport: MAX_EXPORT_ROWS_PER_REQUEST,
      periodDays: PERIOD_DAYS,
      notes: [
        'La droguería paga un único plan con una bolsa de créditos compartida para todo su equipo; los vendedores no pagan ni tienen saldo individual.',
        'Las revelaciones se cobran una sola vez por entidad y el dato queda desbloqueado para toda la droguería.',
        'Cada plan define el máximo de vendedores activos y límites diarios compartidos de revelaciones, filas de catálogo y filas de exportación.',
        'Las exportaciones CSV quedan registradas con un trace id por usuario y están limitadas por filas y por día.',
        'Los datos de contacto de visitadores médicos se cobran al doble de la tarifa base.',
        'Sin permiso «Ver datos de contacto» los campos premium nunca se envían al navegador.',
      ],
    },
  };
}

export function setWalletPlan(
  _userId: string,
  _roleId: string | undefined,
  planId: string,
  actorName: string,
  actorId: string,
  tenantId: string = DEFAULT_TENANT_ID,
) {
  const plan = getPlan(planId);
  if (!plan) throw new HttpError(422, 'Plan inválido.');
  const wallet = ensureWallet('company', undefined, tenantId);
  wallet.planId = plan.id;
  wallet.periodStart = new Date().toISOString();
  wallet.periodEnd = addDaysIso(PERIOD_DAYS);
  wallet.usedThisPeriod = 0;
  wallet.updatedAt = new Date().toISOString();
  addTransaction({
    userId: actorId,
    userName: actorName,
    tenantId: wallet.tenantId,
    type: 'plan',
    credits: 0,
    detail: `Plan de la droguería cambiado a ${plan.name} (${plan.monthlyCredits} créditos/mes compartidos · ${
      plan.seats === null ? 'vendedores ilimitados' : `hasta ${plan.seats} vendedores`
    })`,
  });
  persist();
  return { userId: 'company', tenantId: wallet.tenantId, planId: plan.id, actorId };
}

export function grantBonusCredits(
  userId: string,
  roleId: string | undefined,
  delta: number,
  actorName: string,
  tenantId: string = DEFAULT_TENANT_ID,
) {
  const amount = Math.trunc(Number(delta));
  if (!Number.isFinite(amount) || amount === 0) throw new HttpError(422, 'Indica una cantidad de créditos distinta de cero.');
  if (Math.abs(amount) > 50_000) throw new HttpError(422, 'La bonificación máxima es de 50.000 créditos.');
  const wallet = ensureWallet(userId, roleId, tenantId);
  wallet.bonusCredits = Math.max(0, wallet.bonusCredits + amount);
  wallet.updatedAt = new Date().toISOString();
  addTransaction({
    userId,
    userName: actorName,
    tenantId: wallet.tenantId,
    type: 'grant',
    credits: amount,
    detail: amount > 0 ? `Recarga de ${amount} crédito(s) a la bolsa de la droguería` : `Ajuste de ${Math.abs(amount)} crédito(s) en la bolsa de la droguería`,
  });
  persist();
  return wallet;
}

export function resetWalletUsage(
  userId: string,
  roleId: string | undefined,
  actorName: string,
  tenantId: string = DEFAULT_TENANT_ID,
) {
  const wallet = ensureWallet(userId, roleId, tenantId);
  wallet.periodStart = new Date().toISOString();
  wallet.periodEnd = addDaysIso(PERIOD_DAYS);
  wallet.usedThisPeriod = 0;
  wallet.counters = freshCounters();
  wallet.updatedAt = new Date().toISOString();
  addTransaction({
    userId,
    userName: actorName,
    tenantId: wallet.tenantId,
    type: 'reset',
    credits: 0,
    detail: 'Ciclo y consumo de la droguería reiniciados por administración',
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
    type: 'plan',
    credits: 0,
    detail: `Tarifas de datos actualizadas (correo ${next.email}, teléfono ${next.telefonos}, dirección ${next.direccion}, contacto ${next.contacto}, pack ${next.pack})`,
  });
  persist();
  return { ...store.costs };
}

export function getCosts(): CostTable {
  return { ...store.costs };
}
