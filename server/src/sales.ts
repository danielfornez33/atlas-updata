import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DATA_DIR } from './catalog.js';
import { HttpError } from './workspace.js';
import { currentTenantId } from './tenantContext.js';
import { registerStore, saveRegistered } from './persistence.js';

/* ------------------------------------------------------------------ */
/* Módulo local opcional: carrito, cotizaciones, pedidos y metas       */
/* ------------------------------------------------------------------ */
/* No escribe en el ERP del cliente. Es una herramienta local de       */
/* apoyo comercial para el vendedor y su supervisión.                  */

export type SalesDocType = 'quote' | 'order';
export type SalesDocStatus = 'draft' | 'sent' | 'confirmed' | 'fulfilled' | 'cancelled';

export interface SalesLine {
  sku: string;
  name: string;
  unit: string;
  quantity: number;
  priceUsd: number;
  totalUsd: number;
}

export interface SalesDocument {
  id: string;
  number: string;
  type: SalesDocType;
  status: SalesDocStatus;
  clientCod: string | null;
  prospectId: string | null;
  clientName: string;
  clientPhone: string;
  sellerId: string;
  sellerName: string;
  date: string;
  validUntil: string | null;
  notes: string;
  lines: SalesLine[];
  subtotalUsd: number;
  discountPct: number;
  totalUsd: number;
  signatureId: string | null;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
  source: 'manual' | 'field';
}

export interface SalesGoal {
  id: string;
  period: string;
  sellerId: string;
  sellerName: string;
  salesTargetUsd: number;
  collectionTargetUsd: number;
  commissionPct: number;
  bonusUsd: number;
  notes: string;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
}

interface SalesStore {
  documents: SalesDocument[];
  goals: SalesGoal[];
  counters: { quote: number; order: number };
}

export interface SalesActor {
  id: string;
  name: string;
  canManageAll: boolean;
}

const SALES_FILE = path.join(DATA_DIR, 'sales.json');
const DOC_TYPES = new Set<SalesDocType>(['quote', 'order']);
const DOC_STATUSES = new Set<SalesDocStatus>(['draft', 'sent', 'confirmed', 'fulfilled', 'cancelled']);
const ID_PATTERN = /^[A-Za-z0-9_-]{6,80}$/;

function emptyStore(): SalesStore {
  return { documents: [], goals: [], counters: { quote: 0, order: 0 } };
}

function normalizeStore(parsed: Partial<SalesStore> | undefined): SalesStore {
  return {
    documents: Array.isArray(parsed?.documents) ? parsed.documents : [],
    goals: Array.isArray(parsed?.goals) ? parsed.goals : [],
    counters: {
      quote: Number.isFinite(Number(parsed?.counters?.quote)) ? Math.max(0, Math.trunc(Number(parsed?.counters?.quote))) : 0,
      order: Number.isFinite(Number(parsed?.counters?.order)) ? Math.max(0, Math.trunc(Number(parsed?.counters?.order))) : 0,
    },
  };
}

function loadStore(): Record<string, SalesStore> {
  try {
    if (fs.existsSync(SALES_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(SALES_FILE, 'utf8')) as Partial<SalesStore> & {
        tenants?: Record<string, Partial<SalesStore>>;
      };
      if (parsed.tenants && typeof parsed.tenants === 'object') {
        const tenants: Record<string, SalesStore> = {};
        for (const [tenantId, data] of Object.entries(parsed.tenants)) {
          if (tenantId.trim()) tenants[tenantId] = normalizeStore(data);
        }
        return tenants;
      }
      return { tnt_default: normalizeStore(parsed) };
    }
  } catch (error) {
    console.warn('[sales] no se pudo leer sales.json, se reinicia:', (error as Error).message);
  }
  return { tnt_default: emptyStore() };
}

let tenants: Record<string, SalesStore> = loadStore();

registerStore('sales', {
  get: () => ({ tenants }),
  set: (data) => {
    const parsed = data && typeof data === 'object' ? (data as { tenants?: Record<string, Partial<SalesStore>> }) : {};
    const map: Record<string, SalesStore> = {};
    if (parsed.tenants && typeof parsed.tenants === 'object') {
      for (const [tenantId, store] of Object.entries(parsed.tenants)) {
        if (tenantId.trim()) map[tenantId] = normalizeStore(store);
      }
    }
    if (Object.keys(map).length === 0) map.tnt_default = emptyStore();
    tenants = map;
  },
});

function tenantStore(tenantId: string = currentTenantId()): SalesStore {
  if (!tenants[tenantId]) tenants[tenantId] = emptyStore();
  return tenants[tenantId];
}

function persist(): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = `${SALES_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ tenants }, null, 2));
  fs.renameSync(tmp, SALES_FILE);
  saveRegistered('sales');
}

const store = new Proxy({} as SalesStore, {
  get(_target, prop, receiver) {
    return Reflect.get(tenantStore(), prop, receiver);
  },
  set(_target, prop, value) {
    return Reflect.set(tenantStore(), prop, value);
  },
  ownKeys() {
    return Reflect.ownKeys(tenantStore());
  },
  getOwnPropertyDescriptor(_target, prop) {
    return Reflect.getOwnPropertyDescriptor(tenantStore(), prop);
  },
});

function newId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(6).toString('hex')}`;
}

function cleanText(value: unknown, max = 500): string {
  return String(value ?? '').trim().slice(0, max);
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function num(value: unknown, fallback: number, min: number, max: number, label: string): number {
  if (value === undefined || value === null || value === '') return fallback;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < min || parsed > max) {
    throw new HttpError(422, `${label} inválido.`);
  }
  return parsed;
}

function caracasToday(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Caracas',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function parseDay(value: unknown, fallback: string, label: string): string {
  const raw = cleanText(value, 10);
  if (!raw) return fallback;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw) || !Number.isFinite(Date.parse(`${raw}T00:00:00Z`))) {
    throw new HttpError(422, `${label} debe tener formato AAAA-MM-DD.`);
  }
  return raw;
}

function parseOptionalDay(value: unknown, label: string): string | null {
  if (value === undefined || value === null || String(value).trim() === '') return null;
  return parseDay(value, '', label);
}

function parseType(value: unknown, fallback: SalesDocType = 'quote'): SalesDocType {
  const raw = String(value ?? '').trim();
  if (!raw) return fallback;
  if (!DOC_TYPES.has(raw as SalesDocType)) throw new HttpError(422, 'Tipo de documento inválido.');
  return raw as SalesDocType;
}

function parseStatus(value: unknown, fallback: SalesDocStatus = 'draft'): SalesDocStatus {
  const raw = String(value ?? '').trim();
  if (!raw) return fallback;
  if (!DOC_STATUSES.has(raw as SalesDocStatus)) throw new HttpError(422, 'Estado del documento inválido.');
  return raw as SalesDocStatus;
}

function parseLines(value: unknown): SalesLine[] {
  if (!Array.isArray(value) || value.length === 0) {
    throw new HttpError(422, 'Agrega al menos un producto al documento.');
  }
  if (value.length > 100) throw new HttpError(422, 'Máximo 100 líneas por documento.');
  return value.map((rawLine, index) => {
    const row = (rawLine ?? {}) as Record<string, unknown>;
    const sku = cleanText(row.sku, 40).toUpperCase();
    const name = cleanText(row.name, 120);
    if (!sku || !name) throw new HttpError(422, `Producto inválido en la línea ${index + 1}.`);
    const quantityRaw = Number(row.quantity);
    if (!Number.isFinite(quantityRaw) || quantityRaw <= 0 || quantityRaw > 1_000_000) {
      throw new HttpError(422, `Cantidad inválida en la línea ${index + 1}.`);
    }
    const quantity = Math.round(quantityRaw * 100) / 100;
    const priceUsd = round2(num(row.priceUsd, 0, 0, 1_000_000, `Precio de la línea ${index + 1}`));
    return {
      sku,
      name,
      unit: cleanText(row.unit, 60) || 'unidad',
      quantity,
      priceUsd,
      totalUsd: round2(quantity * priceUsd),
    };
  });
}

function applyTotals(lines: SalesLine[], discountPct: number) {
  const subtotalUsd = round2(lines.reduce((sum, line) => sum + line.totalUsd, 0));
  const totalUsd = round2(subtotalUsd * (1 - discountPct / 100));
  return { subtotalUsd, totalUsd };
}

function assertDocAccess(doc: SalesDocument, actor: SalesActor): void {
  if (!actor.canManageAll && doc.sellerId !== actor.id) {
    throw new HttpError(403, 'Solo puedes gestionar tus propios documentos locales.');
  }
}

export function listDocuments(
  actor: SalesActor,
  filters: { type?: string; status?: string; from?: string; to?: string; search?: string } = {},
): SalesDocument[] {
  const type = filters.type && DOC_TYPES.has(filters.type as SalesDocType) ? (filters.type as SalesDocType) : null;
  const status = filters.status && DOC_STATUSES.has(filters.status as SalesDocStatus) ? (filters.status as SalesDocStatus) : null;
  const search = cleanText(filters.search, 120).toLowerCase();
  return store.documents
    .filter((doc) => actor.canManageAll || doc.sellerId === actor.id)
    .filter((doc) => (!type || doc.type === type))
    .filter((doc) => (!status || doc.status === status))
    .filter((doc) => (!filters.from || doc.date >= filters.from))
    .filter((doc) => (!filters.to || doc.date <= filters.to))
    .filter((doc) => {
      if (!search) return true;
      return `${doc.number} ${doc.clientName} ${doc.sellerName} ${doc.notes}`.toLowerCase().includes(search);
    })
    .slice()
    .sort((a, b) => b.date.localeCompare(a.date) || b.updatedAt.localeCompare(a.updatedAt));
}

export function getDocument(id: string, actor: SalesActor): SalesDocument {
  const doc = store.documents.find((entry) => entry.id === id);
  if (!doc) throw new HttpError(404, 'Documento no encontrado.');
  assertDocAccess(doc, actor);
  return doc;
}

export function createDocument(
  input: Record<string, unknown>,
  actor: SalesActor,
): { document: SalesDocument; duplicate: boolean } {
  const providedId = cleanText(input.id, 80);
  if (providedId) {
    if (!ID_PATTERN.test(providedId)) throw new HttpError(422, 'Identificador de documento inválido.');
    const existing = store.documents.find((entry) => entry.id === providedId);
    if (existing) {
      assertDocAccess(existing, actor);
      return { document: existing, duplicate: true };
    }
  }
  const type = parseType(input.type, 'quote');
  const status = parseStatus(input.status, 'draft');
  if (!actor.canManageAll && (status === 'confirmed' || status === 'fulfilled')) {
    throw new HttpError(403, 'Solo un supervisor o gerente puede confirmar o cerrar pedidos locales.');
  }
  const lines = parseLines(input.lines);
  const discountPct = Math.round(num(input.discountPct, 0, 0, 100, 'Descuento') * 100) / 100;
  const { subtotalUsd, totalUsd } = applyTotals(lines, discountPct);
  const today = caracasToday();
  const date = parseDay(input.date, today, 'Fecha del documento');
  const validUntil = parseOptionalDay(input.validUntil, 'Vigencia');
  const clientCod = cleanText(input.clientCod, 64) || null;
  const prospectId = cleanText(input.prospectId, 80) || null;
  const clientName = cleanText(input.clientName, 180);
  if (!clientCod && !prospectId && !clientName) {
    throw new HttpError(422, 'Selecciona un cliente para el documento.');
  }
  if (!clientName) throw new HttpError(422, 'Indica el nombre del cliente.');
  const now = new Date().toISOString();
  const id = providedId || newId('doc');
  const nextCounter = (store.counters[type] ?? 0) + 1;
  store.counters[type] = nextCounter;
  const number = `${type === 'quote' ? 'COT' : 'PED'}-${String(nextCounter).padStart(4, '0')}`;
  const signatureId = cleanText(input.signatureId, 80) || null;
  if (signatureId && !ID_PATTERN.test(signatureId)) throw new HttpError(422, 'Identificador de firma inválido.');
  const document: SalesDocument = {
    id,
    number,
    type,
    status,
    clientCod,
    prospectId,
    clientName,
    clientPhone: cleanText(input.clientPhone, 40),
    sellerId: actor.id,
    sellerName: actor.name,
    date,
    validUntil,
    notes: cleanText(input.notes, 1500),
    lines,
    subtotalUsd,
    discountPct,
    totalUsd,
    signatureId,
    createdAt: now,
    updatedAt: now,
    createdBy: actor.id,
    source: input.source === 'field' ? 'field' : 'manual',
  };
  store.documents.push(document);
  persist();
  return { document, duplicate: false };
}

export function updateDocument(
  id: string,
  patch: Record<string, unknown>,
  actor: SalesActor,
): SalesDocument {
  const doc = store.documents.find((entry) => entry.id === id);
  if (!doc) throw new HttpError(404, 'Documento no encontrado.');
  assertDocAccess(doc, actor);
  if (patch.lines !== undefined) {
    const lines = parseLines(patch.lines);
    doc.lines = lines;
  }
  if (patch.discountPct !== undefined) {
    doc.discountPct = Math.round(num(patch.discountPct, doc.discountPct, 0, 100, 'Descuento') * 100) / 100;
  }
  if (patch.notes !== undefined) doc.notes = cleanText(patch.notes, 1500);
  if (patch.validUntil !== undefined) doc.validUntil = parseOptionalDay(patch.validUntil, 'Vigencia');
  if (patch.clientPhone !== undefined) doc.clientPhone = cleanText(patch.clientPhone, 40);
  if (patch.status !== undefined) {
    const nextStatus = parseStatus(patch.status, doc.status);
    if (!actor.canManageAll && (nextStatus === 'confirmed' || nextStatus === 'fulfilled')) {
      throw new HttpError(403, 'Solo un supervisor o gerente puede confirmar o cerrar pedidos locales.');
    }
    doc.status = nextStatus;
  }
  if (patch.date !== undefined) doc.date = parseDay(patch.date, doc.date, 'Fecha del documento');
  if (patch.signatureId !== undefined) {
    const signatureId = cleanText(patch.signatureId, 80) || null;
    if (signatureId && !ID_PATTERN.test(signatureId)) throw new HttpError(422, 'Identificador de firma inválido.');
    doc.signatureId = signatureId;
  }
  const totals = applyTotals(doc.lines, doc.discountPct);
  doc.subtotalUsd = totals.subtotalUsd;
  doc.totalUsd = totals.totalUsd;
  doc.updatedAt = new Date().toISOString();
  persist();
  return doc;
}

export function listGoals(period?: string): SalesGoal[] {
  return store.goals
    .filter((goal) => (!period || goal.period === period))
    .slice()
    .sort((a, b) => b.period.localeCompare(a.period) || a.sellerName.localeCompare(b.sellerName, 'es'));
}

export function upsertGoal(
  input: Record<string, unknown>,
  actor: { id: string; name: string },
): SalesGoal {
  const period = cleanText(input.period, 7);
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) throw new HttpError(422, 'El período debe tener formato AAAA-MM.');
  const sellerId = cleanText(input.sellerId, 80);
  if (!sellerId) throw new HttpError(422, 'Selecciona un vendedor para la meta.');
  const sellerName = cleanText(input.sellerName, 160) || sellerId;
  const providedId = cleanText(input.id, 80);
  const existing = providedId
    ? store.goals.find((goal) => goal.id === providedId)
    : store.goals.find((goal) => goal.period === period && goal.sellerId === sellerId);
  const salesTargetUsd = round2(num(input.salesTargetUsd, existing?.salesTargetUsd ?? 0, 0, 1_000_000_000, 'Meta de ventas'));
  const collectionTargetUsd = round2(
    num(input.collectionTargetUsd, existing?.collectionTargetUsd ?? 0, 0, 1_000_000_000, 'Meta de cobranza'),
  );
  const commissionPct = Math.round(num(input.commissionPct, existing?.commissionPct ?? 0, 0, 100, 'Comisión') * 100) / 100;
  const bonusUsd = round2(num(input.bonusUsd, existing?.bonusUsd ?? 0, 0, 1_000_000_000, 'Bono'));
  const now = new Date().toISOString();
  if (existing) {
    existing.period = period;
    existing.sellerId = sellerId;
    existing.sellerName = sellerName;
    existing.salesTargetUsd = salesTargetUsd;
    existing.collectionTargetUsd = collectionTargetUsd;
    existing.commissionPct = commissionPct;
    existing.bonusUsd = bonusUsd;
    existing.notes = input.notes !== undefined ? cleanText(input.notes, 600) : existing.notes;
    existing.updatedAt = now;
    persist();
    return existing;
  }
  const goal: SalesGoal = {
    id: newId('goal'),
    period,
    sellerId,
    sellerName,
    salesTargetUsd,
    collectionTargetUsd,
    commissionPct,
    bonusUsd,
    notes: cleanText(input.notes, 600),
    createdAt: now,
    updatedAt: now,
    createdBy: actor.id,
  };
  store.goals.push(goal);
  persist();
  return goal;
}

export function deleteGoal(id: string): void {
  const existing = store.goals.find((goal) => goal.id === id);
  if (!existing) throw new HttpError(404, 'Meta no encontrada.');
  store.goals = store.goals.filter((goal) => goal.id !== id);
  persist();
}

export function listAllDocuments(): SalesDocument[] {
  return store.documents.slice();
}
