import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DATA_DIR } from './catalog.js';
import { HttpError } from './workspace.js';
import { currentTenantId, runWithTenant } from './tenantContext.js';
import { registerStore, saveRegistered } from './persistence.js';

/* ------------------------------------------------------------------ */
/* CRM para fuerzas de ventas en campo                                  */
/* ------------------------------------------------------------------ */

export type CrmStage = 'prospeccion' | 'contactado' | 'calificado' | 'propuesta' | 'negociacion' | 'ganado' | 'perdido';
export type ActivityType = 'visita' | 'llamada' | 'whatsapp' | 'email' | 'seguimiento' | 'nota';
export type Priority = 'alta' | 'media' | 'baja';
export type ActivityStatus = 'pendiente' | 'completada' | 'cancelada';

export interface CrmStageDef {
  id: CrmStage;
  label: string;
  probability: number;
  open: boolean;
}

export const CRM_STAGES: CrmStageDef[] = [
  { id: 'prospeccion', label: 'Prospección', probability: 10, open: true },
  { id: 'contactado', label: 'Contactado', probability: 25, open: true },
  { id: 'calificado', label: 'Calificado', probability: 45, open: true },
  { id: 'propuesta', label: 'Propuesta', probability: 65, open: true },
  { id: 'negociacion', label: 'Negociación', probability: 80, open: true },
  { id: 'ganado', label: 'Ganado', probability: 100, open: false },
  { id: 'perdido', label: 'Perdido', probability: 0, open: false },
];

const STAGE_IDS = new Set(CRM_STAGES.map((stage) => stage.id));

export interface ActivityTypeDef {
  id: ActivityType;
  label: string;
  short: string;
}

export const ACTIVITY_TYPES: ActivityTypeDef[] = [
  { id: 'visita', label: 'Visita presencial', short: 'Visita' },
  { id: 'llamada', label: 'Llamada telefónica', short: 'Llamada' },
  { id: 'whatsapp', label: 'WhatsApp', short: 'WhatsApp' },
  { id: 'email', label: 'Correo electrónico', short: 'Email' },
  { id: 'seguimiento', label: 'Seguimiento', short: 'Seguimiento' },
  { id: 'nota', label: 'Nota interna', short: 'Nota' },
];

const ACTIVITY_TYPE_IDS = new Set(ACTIVITY_TYPES.map((type) => type.id));
const PRIORITIES = new Set<Priority>(['alta', 'media', 'baja']);

export interface Deal {
  id: string;
  cod_entidad: string;
  title: string;
  ownerId: string;
  ownerName: string;
  stage: CrmStage;
  amount: number;
  currency: string;
  probability: number;
  priority: Priority;
  expectedCloseDate: string | null;
  products: string;
  notes: string;
  source: string;
  lostReason: string | null;
  wonAt: string | null;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
}

export interface Activity {
  id: string;
  dealId: string | null;
  cod_entidad: string;
  ownerId: string;
  ownerName: string;
  type: ActivityType;
  title: string;
  notes: string;
  dueAt: string;
  status: ActivityStatus;
  completedAt: string | null;
  outcome: string;
  source?: 'crm' | 'field' | 'order' | 'system';
  sourceId?: string | null;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
}

interface CrmStore {
  deals: Deal[];
  activities: Activity[];
}

export interface CrmActor {
  id: string;
  name: string;
  canViewAll: boolean;
}

export interface OwnerOption {
  id: string;
  name: string;
  roleName: string;
}

const CRM_FILE = path.join(DATA_DIR, 'crm.json');

function normalizeCrmStore(parsed: Partial<CrmStore> | undefined): CrmStore {
  return {
    deals: Array.isArray(parsed?.deals) ? parsed.deals : [],
    activities: Array.isArray(parsed?.activities) ? parsed.activities : [],
  };
}

function loadStore(): Record<string, CrmStore> {
  try {
    if (fs.existsSync(CRM_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(CRM_FILE, 'utf8')) as Partial<CrmStore> & {
        tenants?: Record<string, Partial<CrmStore>>;
      };
      if (parsed.tenants && typeof parsed.tenants === 'object') {
        const tenants: Record<string, CrmStore> = {};
        for (const [tenantId, data] of Object.entries(parsed.tenants)) {
          if (tenantId.trim()) tenants[tenantId] = normalizeCrmStore(data);
        }
        return tenants;
      }
      return { tnt_default: normalizeCrmStore(parsed) };
    }
  } catch (error) {
    console.warn('[crm] no se pudo leer crm.json, se reinicia:', (error as Error).message);
  }
  return { tnt_default: { deals: [], activities: [] } };
}

function normalizeTenantsStore(input: unknown): Record<string, CrmStore> {
  const parsed = input && typeof input === 'object' ? (input as { tenants?: Record<string, Partial<CrmStore>> }) : {};
  const map: Record<string, CrmStore> = {};
  if (parsed.tenants && typeof parsed.tenants === 'object') {
    for (const [tenantId, data] of Object.entries(parsed.tenants)) {
      if (tenantId.trim()) map[tenantId] = normalizeCrmStore(data);
    }
  }
  if (Object.keys(map).length === 0) map.tnt_default = { deals: [], activities: [] };
  return map;
}

let tenants: Record<string, CrmStore> = loadStore();

registerStore('crm', {
  get: () => ({ tenants }),
  set: (data) => {
    tenants = normalizeTenantsStore(data);
  },
});

function tenantStore(tenantId: string = currentTenantId()): CrmStore {
  if (!tenants[tenantId]) tenants[tenantId] = { deals: [], activities: [] };
  return tenants[tenantId];
}

function persist(): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = `${CRM_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ tenants }, null, 2));
  fs.renameSync(tmp, CRM_FILE);
  saveRegistered('crm');
}

const store = new Proxy({} as CrmStore, {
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
  return `${prefix}_${crypto.randomBytes(5).toString('hex')}`;
}

function cleanText(value: unknown, max = 2000): string {
  return String(value ?? '').trim().slice(0, max);
}

function toNumber(value: unknown, fallback: number, min: number, max: number): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(Math.max(num, min), max);
}

function parseStage(value: unknown, fallback: CrmStage = 'prospeccion'): CrmStage {
  if (typeof value === 'string' && STAGE_IDS.has(value as CrmStage)) return value as CrmStage;
  if (value === undefined || value === null || value === '') return fallback;
  throw new HttpError(422, 'Etapa del pipeline inválida.');
}

function parseActivityType(value: unknown, fallback: ActivityType = 'visita'): ActivityType {
  if (typeof value === 'string' && ACTIVITY_TYPE_IDS.has(value as ActivityType)) return value as ActivityType;
  if (value === undefined || value === null || value === '') return fallback;
  throw new HttpError(422, 'Tipo de actividad inválido.');
}

function parsePriority(value: unknown, fallback: Priority = 'media'): Priority {
  if (typeof value === 'string' && PRIORITIES.has(value as Priority)) return value as Priority;
  if (value === undefined || value === null || value === '') return fallback;
  throw new HttpError(422, 'Prioridad inválida.');
}

function parseDateInput(value: unknown, fieldLabel: string): string {
  const raw = String(value ?? '').trim();
  const ts = Date.parse(raw);
  if (!raw || !Number.isFinite(ts)) throw new HttpError(422, `${fieldLabel} debe ser una fecha válida.`);
  return new Date(ts).toISOString();
}

function parseOptionalDateOnly(value: unknown): string | null {
  if (value === undefined || value === null || String(value).trim() === '') return null;
  const raw = String(value).trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) throw new HttpError(422, 'La fecha de cierre debe tener formato AAAA-MM-DD.');
  const ts = Date.parse(`${raw}T00:00:00Z`);
  if (!Number.isFinite(ts)) throw new HttpError(422, 'La fecha de cierre no es válida.');
  return raw;
}

function resolveOwner(
  requestedOwnerId: unknown,
  actor: CrmActor,
  owners: OwnerOption[],
): { id: string; name: string } {
  if (!actor.canViewAll) return { id: actor.id, name: actor.name };
  const raw = requestedOwnerId === undefined || requestedOwnerId === null ? '' : String(requestedOwnerId).trim();
  if (!raw || raw === actor.id) {
    if (raw === actor.id) return { id: actor.id, name: actor.name };
    const self = owners.find((owner) => owner.id === actor.id);
    return self ? { id: self.id, name: self.name } : { id: actor.id, name: actor.name };
  }
  const found = owners.find((owner) => owner.id === raw);
  if (!found) throw new HttpError(422, 'El responsable seleccionado no existe o está inactivo.');
  return { id: found.id, name: found.name };
}

function assertDealAccess(deal: Deal, actor: CrmActor): void {
  if (!actor.canViewAll && deal.ownerId !== actor.id) {
    throw new HttpError(403, 'Solo puedes gestionar las oportunidades asignadas a tu cartera.');
  }
}

function assertActivityAccess(activity: Activity, actor: CrmActor): void {
  if (!actor.canViewAll && activity.ownerId !== actor.id) {
    throw new HttpError(403, 'Solo puedes gestionar las actividades asignadas a tu cartera.');
  }
}

function stageDef(stage: CrmStage): CrmStageDef {
  return CRM_STAGES.find((item) => item.id === stage) ?? CRM_STAGES[0];
}

/* ------------------------------------------------------------------ */
/* Lectura                                                              */
/* ------------------------------------------------------------------ */

export function getCrmData(actor: CrmActor, owners: OwnerOption[]) {
  const deals = store.deals
    .filter((deal) => actor.canViewAll || deal.ownerId === actor.id)
    .slice()
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const dealIds = new Set(deals.map((deal) => deal.id));
  const activities = store.activities
    .filter((activity) => (actor.canViewAll ? true : activity.ownerId === actor.id && (!activity.dealId || dealIds.has(activity.dealId))))
    .slice()
    .sort((a, b) => a.dueAt.localeCompare(b.dueAt));
  return {
    deals,
    activities,
    stages: CRM_STAGES,
    activityTypes: ACTIVITY_TYPES,
    owners,
    canViewAll: actor.canViewAll,
    currentUserId: actor.id,
  };
}

/* ------------------------------------------------------------------ */
/* Oportunidades (deals)                                                */
/* ------------------------------------------------------------------ */

export function createDeal(input: Record<string, unknown>, actor: CrmActor, owners: OwnerOption[], entityName: string): Deal {
  const cod = cleanText(input.cod_entidad, 64);
  if (!cod) throw new HttpError(422, 'Selecciona una empresa para la oportunidad.');
  const stage = parseStage(input.stage, 'prospeccion');
  const owner = resolveOwner(input.ownerId, actor, owners);
  const now = new Date().toISOString();
  const deal: Deal = {
    id: newId('deal'),
    cod_entidad: cod,
    title: cleanText(input.title, 160) || entityName || `Oportunidad #${cod}`,
    ownerId: owner.id,
    ownerName: owner.name,
    stage,
    amount: Number(toNumber(input.amount, 0, 0, 1_000_000_000_000).toFixed(2)),
    currency: 'USD',
    probability: Math.round(toNumber(input.probability, stageDef(stage).probability, 0, 100)),
    priority: parsePriority(input.priority, 'media'),
    expectedCloseDate: parseOptionalDateOnly(input.expectedCloseDate),
    products: cleanText(input.products, 500),
    notes: cleanText(input.notes, 4000),
    source: cleanText(input.source, 120) || 'Prospección',
    lostReason: stage === 'perdido' ? cleanText(input.lostReason, 500) || 'Sin especificar' : null,
    wonAt: stage === 'ganado' ? now : null,
    createdAt: now,
    updatedAt: now,
    createdBy: actor.id,
  };
  store.deals.push(deal);
  persist();
  return deal;
}

export function updateDeal(id: string, patch: Record<string, unknown>, actor: CrmActor, owners: OwnerOption[]): Deal {
  const deal = store.deals.find((item) => item.id === id);
  if (!deal) throw new HttpError(404, 'Oportunidad no encontrada.');
  assertDealAccess(deal, actor);

  if (patch.title !== undefined) deal.title = cleanText(patch.title, 160) || deal.title;
  if (patch.amount !== undefined) deal.amount = Number(toNumber(patch.amount, deal.amount, 0, 1_000_000_000_000).toFixed(2));
  if (patch.priority !== undefined) deal.priority = parsePriority(patch.priority, deal.priority);
  if (patch.expectedCloseDate !== undefined) deal.expectedCloseDate = parseOptionalDateOnly(patch.expectedCloseDate);
  if (patch.products !== undefined) deal.products = cleanText(patch.products, 500);
  if (patch.notes !== undefined) deal.notes = cleanText(patch.notes, 4000);
  if (patch.source !== undefined) deal.source = cleanText(patch.source, 120) || deal.source;

  if (patch.ownerId !== undefined) {
    if (!actor.canViewAll) {
      if (String(patch.ownerId) !== actor.id) throw new HttpError(403, 'Solo un supervisor o gerente puede reasignar oportunidades.');
    } else {
      const owner = resolveOwner(patch.ownerId, actor, owners);
      if (owner.id !== deal.ownerId) {
        deal.ownerId = owner.id;
        deal.ownerName = owner.name;
        for (const activity of store.activities) {
          if (activity.dealId === deal.id) {
            activity.ownerId = owner.id;
            activity.ownerName = owner.name;
            activity.updatedAt = new Date().toISOString();
          }
        }
      }
    }
  }

  if (patch.stage !== undefined) {
    const nextStage = parseStage(patch.stage, deal.stage);
    if (nextStage !== deal.stage) {
      deal.stage = nextStage;
      if (patch.probability === undefined) deal.probability = stageDef(nextStage).probability;
      if (nextStage === 'ganado') {
        deal.wonAt = new Date().toISOString();
        deal.lostReason = null;
      } else if (nextStage === 'perdido') {
        deal.wonAt = null;
        deal.lostReason = cleanText(patch.lostReason, 500) || deal.lostReason || 'Sin especificar';
      } else {
        deal.wonAt = null;
        deal.lostReason = null;
      }
    }
  }
  if (patch.probability !== undefined) {
    deal.probability = Math.round(toNumber(patch.probability, deal.probability, 0, 100));
  }
  if (patch.lostReason !== undefined && deal.stage === 'perdido') {
    deal.lostReason = cleanText(patch.lostReason, 500) || deal.lostReason;
  }

  deal.updatedAt = new Date().toISOString();
  persist();
  return deal;
}

export function deleteDeal(id: string, actor: CrmActor): void {
  const deal = store.deals.find((item) => item.id === id);
  if (!deal) throw new HttpError(404, 'Oportunidad no encontrada.');
  assertDealAccess(deal, actor);
  store.deals = store.deals.filter((item) => item.id !== id);
  store.activities = store.activities.filter((activity) => activity.dealId !== id);
  persist();
}

/* ------------------------------------------------------------------ */
/* Actividades / agenda                                                 */
/* ------------------------------------------------------------------ */

export function createActivity(input: Record<string, unknown>, actor: CrmActor, owners: OwnerOption[]): Activity {
  let dealId: string | null = cleanText(input.dealId, 64) || null;
  let cod = cleanText(input.cod_entidad, 64);
  if (dealId) {
    const deal = store.deals.find((item) => item.id === dealId);
    if (!deal) throw new HttpError(404, 'La oportunidad indicada no existe.');
    assertDealAccess(deal, actor);
    if (!cod) cod = deal.cod_entidad;
  }
  if (!cod) throw new HttpError(422, 'Selecciona una empresa o una oportunidad para la actividad.');
  const owner = resolveOwner(input.ownerId, actor, owners);
  const type = parseActivityType(input.type, 'visita');
  const typeLabel = ACTIVITY_TYPES.find((item) => item.id === type)?.short ?? 'Actividad';
  const dueAt = parseDateInput(input.dueAt, 'La fecha y hora de la actividad');
  const statusRaw = String(input.status ?? 'pendiente');
  const status: ActivityStatus = statusRaw === 'completada' || statusRaw === 'cancelada' ? statusRaw : 'pendiente';
  const now = new Date().toISOString();
  const activity: Activity = {
    id: newId('act'),
    dealId,
    cod_entidad: cod,
    ownerId: owner.id,
    ownerName: owner.name,
    type,
    title: cleanText(input.title, 160) || `${typeLabel} · #${cod}`,
    notes: cleanText(input.notes, 2000),
    dueAt,
    status,
    completedAt: status === 'completada' ? now : null,
    outcome: cleanText(input.outcome, 2000),
    source: ['crm', 'field', 'order', 'system'].includes(String(input.source ?? ''))
      ? (String(input.source) as Activity['source'])
      : 'crm',
    sourceId: cleanText(input.sourceId, 80) || null,
    createdAt: now,
    updatedAt: now,
    createdBy: actor.id,
  };
  store.activities.push(activity);
  if (dealId) {
    const deal = store.deals.find((item) => item.id === dealId);
    if (deal) deal.updatedAt = now;
  }
  persist();
  return activity;
}

export function updateActivity(id: string, patch: Record<string, unknown>, actor: CrmActor, owners: OwnerOption[]): Activity {
  const activity = store.activities.find((item) => item.id === id);
  if (!activity) throw new HttpError(404, 'Actividad no encontrada.');
  assertActivityAccess(activity, actor);

  if (patch.title !== undefined) activity.title = cleanText(patch.title, 160) || activity.title;
  if (patch.notes !== undefined) activity.notes = cleanText(patch.notes, 2000);
  if (patch.type !== undefined) activity.type = parseActivityType(patch.type, activity.type);
  if (patch.dueAt !== undefined) activity.dueAt = parseDateInput(patch.dueAt, 'La fecha y hora de la actividad');
  if (patch.outcome !== undefined) activity.outcome = cleanText(patch.outcome, 2000);

  if (patch.ownerId !== undefined) {
    if (!actor.canViewAll) {
      if (String(patch.ownerId) !== actor.id) throw new HttpError(403, 'Solo un supervisor o gerente puede reasignar actividades.');
    } else {
      const owner = resolveOwner(patch.ownerId, actor, owners);
      activity.ownerId = owner.id;
      activity.ownerName = owner.name;
    }
  }

  if (patch.status !== undefined) {
    const next = String(patch.status);
    if (next !== 'pendiente' && next !== 'completada' && next !== 'cancelada') {
      throw new HttpError(422, 'Estado de actividad inválido.');
    }
    if (next !== activity.status) {
      activity.status = next;
      if (next === 'completada') activity.completedAt = new Date().toISOString();
      else activity.completedAt = null;
    }
  }

  if (patch.dealId !== undefined) {
    const nextDealId = cleanText(patch.dealId, 64) || null;
    if (nextDealId) {
      const deal = store.deals.find((item) => item.id === nextDealId);
      if (!deal) throw new HttpError(404, 'La oportunidad indicada no existe.');
      assertDealAccess(deal, actor);
    }
    activity.dealId = nextDealId;
  }

  activity.updatedAt = new Date().toISOString();
  if (activity.dealId) {
    const deal = store.deals.find((item) => item.id === activity.dealId);
    if (deal) deal.updatedAt = activity.updatedAt;
  }
  persist();
  return activity;
}

export function deleteActivity(id: string, actor: CrmActor): void {
  const activity = store.activities.find((item) => item.id === id);
  if (!activity) throw new HttpError(404, 'Actividad no encontrada.');
  assertActivityAccess(activity, actor);
  store.activities = store.activities.filter((item) => item.id !== id);
  persist();
}

/* ------------------------------------------------------------------ */
/* Integración Campo → CRM: una visita genera actividad completada      */
/* ------------------------------------------------------------------ */

export function recordFieldVisitActivity(
  visit: {
    id: string;
    cod_entidad: string | null;
    clientName: string;
    sellerId: string;
    sellerName: string;
    checkin: { at: string };
    outcome: 'efectiva' | 'sin_gestion';
    reasonLabel: string;
    notes?: string;
    nextStep?: string;
    geofenceAlert?: boolean;
  },
  tenantId?: string,
): Activity | null {
  if (!visit.cod_entidad) return null;
  const execute = (): Activity | null => {
    const existing = store.activities.find(
      (activity) => activity.source === 'field' && activity.sourceId === visit.id,
    );
    if (existing) return existing;
    const now = new Date().toISOString();
    const parts = [
      visit.reasonLabel ? `Resultado: ${visit.reasonLabel}` : '',
      visit.notes ? `Notas: ${visit.notes}` : '',
      visit.nextStep ? `Próximo paso: ${visit.nextStep}` : '',
      visit.geofenceAlert ? 'Alerta: check-in fuera de la geocerca configurada.' : '',
    ].filter(Boolean);
    const activity: Activity = {
      id: newId('act'),
      dealId: null,
      cod_entidad: visit.cod_entidad as string,
      ownerId: visit.sellerId,
      ownerName: visit.sellerName,
      type: 'visita',
      title: `Visita de campo · ${visit.clientName}`.slice(0, 160),
      notes: parts.join(' · ').slice(0, 2000),
      dueAt: visit.checkin.at,
      status: 'completada',
      completedAt: visit.checkin.at,
      outcome: visit.outcome === 'efectiva' ? 'Visita efectiva' : 'Visita sin gestión',
      source: 'field',
      sourceId: visit.id,
      createdAt: now,
      updatedAt: now,
      createdBy: visit.sellerId,
    };
    store.activities.push(activity);
    persist();
    return activity;
  };
  return tenantId ? runWithTenant(tenantId, execute) : execute();
}

/* ------------------------------------------------------------------ */
/* Resumen ligero para navegación / Mi día                              */
/* ------------------------------------------------------------------ */

export interface CrmSummary {
  openDeals: number;
  pending: number;
  overdue: number;
  today: number;
  completedToday: number;
  next: {
    id: string;
    title: string;
    type: ActivityType;
    dueAt: string;
    dealId: string | null;
    cod_entidad: string;
  } | null;
}

export function getCrmSummary(actor: CrmActor): CrmSummary {
  const deals = store.deals.filter((deal) => actor.canViewAll || deal.ownerId === actor.id);
  const dealIds = new Set(deals.map((deal) => deal.id));
  const activities = store.activities.filter(
    (activity) =>
      actor.canViewAll ||
      (activity.ownerId === actor.id && (!activity.dealId || dealIds.has(activity.dealId))),
  );
  const pendingList = activities
    .filter((activity) => activity.status === 'pendiente')
    .sort((a, b) => a.dueAt.localeCompare(b.dueAt));
  const now = Date.now();
  const today = new Date();
  const dayStart = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  const dayEnd = dayStart + 86_400_000;
  const next = pendingList[0] ?? null;

  return {
    openDeals: deals.filter((deal) => deal.stage !== 'ganado' && deal.stage !== 'perdido').length,
    pending: pendingList.length,
    overdue: pendingList.filter((activity) => Date.parse(activity.dueAt) < now).length,
    today: pendingList.filter((activity) => {
      const ts = Date.parse(activity.dueAt);
      return ts >= dayStart && ts < dayEnd;
    }).length,
    completedToday: activities.filter((activity) => {
      if (activity.status !== 'completada' || !activity.completedAt) return false;
      const ts = Date.parse(activity.completedAt);
      return ts >= dayStart && ts < dayEnd;
    }).length,
    next: next
      ? {
          id: next.id,
          title: next.title,
          type: next.type,
          dueAt: next.dueAt,
          dealId: next.dealId,
          cod_entidad: next.cod_entidad,
        }
      : null,
  };
}
