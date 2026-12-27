import { currentTenantId } from './tenantContext.js';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DATA_DIR, lookupCodesSync } from './catalog.js';
import { HttpError } from './workspace.js';
import { registerStore, saveRegistered } from './persistence.js';

/* ------------------------------------------------------------------ */
/* Operación de campo: rutas, visitas, prospectos y geocercas           */
/* ------------------------------------------------------------------ */

export type FieldOutcome = 'efectiva' | 'sin_gestion';

export interface OutcomeReasonDef {
  code: string;
  label: string;
  outcome: FieldOutcome;
}

export const OUTCOME_REASONS: OutcomeReasonDef[] = [
  { code: 'pedido_otro_canal', label: 'Levantó pedido por otro canal', outcome: 'efectiva' },
  { code: 'cotizacion', label: 'Dejó cotización', outcome: 'efectiva' },
  { code: 'cobranza', label: 'Realizó cobranza', outcome: 'efectiva' },
  { code: 'fidelizacion', label: 'Fidelización / relación comercial', outcome: 'efectiva' },
  { code: 'otro_efectiva', label: 'Otra gestión efectiva', outcome: 'efectiva' },
  { code: 'local_cerrado', label: 'Local cerrado', outcome: 'sin_gestion' },
  { code: 'encargado_ausente', label: 'Encargado ausente', outcome: 'sin_gestion' },
  { code: 'exceso_inventario', label: 'Exceso de inventario', outcome: 'sin_gestion' },
  { code: 'falta_liquidez', label: 'Falta de liquidez', outcome: 'sin_gestion' },
  { code: 'compra_competencia', label: 'Compra a la competencia', outcome: 'sin_gestion' },
  { code: 'otro_sin_gestion', label: 'Otro motivo sin gestión', outcome: 'sin_gestion' },
];

const REASON_MAP = new Map(OUTCOME_REASONS.map((item) => [item.code, item]));

export type StopStatus = 'pendiente' | 'visitado';
export type ProspectStatus = 'nuevo' | 'convertido' | 'descartado';
export type AttachmentKind = 'fachada' | 'evidencia' | 'prospecto' | 'audio' | 'firma';

export interface RouteStop {
  id: string;
  order: number;
  cod_entidad: string | null;
  prospectId: string | null;
  name: string;
  address: string;
  zone: string;
  rif: string;
  lat: number | null;
  lng: number | null;
  status: StopStatus;
  visitId: string | null;
  notes: string;
}

export interface FieldRoute {
  id: string;
  title: string;
  date: string;
  zone: string;
  ownerId: string;
  ownerName: string;
  notes: string;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
  stops: RouteStop[];
}

export interface FieldProspect {
  id: string;
  name: string;
  rif: string;
  phone: string;
  address: string;
  zone: string;
  lat: number | null;
  lng: number | null;
  photoId: string | null;
  notes: string;
  status: ProspectStatus;
  ownerId: string;
  ownerName: string;
  createdAt: string;
  updatedAt: string;
}

export interface VisitCheckpoint {
  at: string;
  lat: number;
  lng: number;
  accuracy: number | null;
  distanceM: number | null;
  withinGeofence: boolean | null;
  alert: boolean;
  reference: 'cliente' | 'prospecto' | 'primera_visita' | null;
}

export interface FieldVisit {
  id: string;
  routeId: string | null;
  stopId: string | null;
  cod_entidad: string | null;
  prospectId: string | null;
  clientName: string;
  sellerId: string;
  sellerName: string;
  checkin: VisitCheckpoint;
  checkout: VisitCheckpoint | null;
  outcome: FieldOutcome;
  reason: string;
  reasonLabel: string;
  notes: string;
  nextStep: string;
  photos: string[];
  voiceNoteId: string | null;
  signatureId?: string | null;
  supervisorComment?: string;
  commentedAt?: string;
  commentedBy?: string;
  paymentId?: string | null;
  durationSec: number | null;
  geofenceRadiusM: number;
  geofenceAlert: boolean;
  createdAt: string;
  syncedAt: string;
  device: string;
}

export interface FieldAttachment {
  id: string;
  mime: string;
  size: number;
  kind: AttachmentKind;
  filename: string;
  uploadedBy: string;
  uploadedAt: string;
}

export interface GeoRef {
  lat: number;
  lng: number;
  updatedAt: string;
  source: 'plan' | 'primera_visita' | 'prospecto';
  accuracy?: number | null;
}

export interface FieldSettings {
  geofenceRadiusM: number;
  lastRate: number;
}

export type PaymentCurrency = 'USD' | 'VES' | 'MIXTO';

export interface PaymentMethodDef {
  id: string;
  label: string;
  currency: PaymentCurrency;
}

export const PAYMENT_METHODS: PaymentMethodDef[] = [
  { id: 'efectivo_usd', label: 'Efectivo USD', currency: 'USD' },
  { id: 'zelle', label: 'Zelle', currency: 'USD' },
  { id: 'efectivo_ves', label: 'Efectivo Bs', currency: 'VES' },
  { id: 'pago_movil', label: 'Pago Móvil', currency: 'VES' },
  { id: 'transferencia', label: 'Transferencia Bs', currency: 'VES' },
  { id: 'punto_venta', label: 'Punto de venta', currency: 'VES' },
  { id: 'mixto', label: 'Pago mixto (USD + Bs)', currency: 'MIXTO' },
];
const PAYMENT_METHOD_IDS = new Set(PAYMENT_METHODS.map((item) => item.id));

export interface FieldPayment {
  id: string;
  visitId: string | null;
  cod_entidad: string | null;
  prospectId: string | null;
  clientName: string;
  sellerId: string;
  sellerName: string;
  currency: PaymentCurrency;
  amountUsd: number;
  amountVes: number;
  rate: number;
  totalUsd: number;
  method: string;
  reference: string;
  notes: string;
  appliesToCredit: boolean;
  collectedAt: string;
  createdAt: string;
  syncedAt: string;
  device: string;
}

export type CreditState = 'sin_credito' | 'al_dia' | 'por_vencer' | 'vencido' | 'excedido';

export interface CreditAccount {
  cod_entidad: string;
  limitUsd: number;
  balanceUsd: number;
  dueDate: string | null;
  notes: string;
  updatedAt: string;
  updatedBy: string;
}

export interface CreditStatus {
  cod_entidad: string;
  limitUsd: number;
  balanceUsd: number;
  availableUsd: number;
  dueDate: string | null;
  status: CreditState;
  notes: string;
  updatedAt: string | null;
}

export interface InventoryItem {
  sku: string;
  name: string;
  category: string;
  unit: string;
  barcode?: string;
  stock: number;
  reserved: number;
  priceUsd: number;
  updatedAt: string;
  updatedBy: string;
}

export interface InventoryView extends InventoryItem {
  available: number;
  lowStock: boolean;
}

interface FieldStore {
  routes: FieldRoute[];
  visits: FieldVisit[];
  prospects: FieldProspect[];
  geos: Record<string, GeoRef>;
  photos: FieldAttachment[];
  payments: FieldPayment[];
  credit: Record<string, CreditAccount>;
  inventory: InventoryItem[];
  settings: FieldSettings;
}

export interface FieldActor {
  id: string;
  name: string;
  canSupervise: boolean;
}

export const FIELD_UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
const FIELD_FILE = path.join(DATA_DIR, 'field.json');
const MAX_ATTACHMENT_BYTES = 900_000;

function seedInventory(): InventoryItem[] {
  const now = new Date().toISOString();
  const rows: Array<[string, string, string, string, number, number, number]> = [
    ['HAR-1K', 'Harina de maíz precocida 1 kg', 'Consumo masivo', 'bulto x 20 und', 480, 120, 22.5],
    ['ARR-1K', 'Arroz blanco 1 kg', 'Consumo masivo', 'bulto x 20 und', 320, 60, 24.0],
    ['ACE-1L', 'Aceite vegetal 1 L', 'Consumo masivo', 'caja x 12 und', 210, 48, 26.8],
    ['AZU-1K', 'Azúcar refinada 1 kg', 'Consumo masivo', 'bulto x 20 und', 150, 30, 21.2],
    ['PAS-500', 'Pasta alimenticia 500 g', 'Consumo masivo', 'caja x 20 und', 390, 90, 18.6],
    ['CAF-500', 'Café molido 500 g', 'Consumo masivo', 'caja x 10 und', 96, 24, 31.5],
    ['DET-1K', 'Detergente en polvo 1 kg', 'Cuidado hogar', 'bulto x 12 und', 168, 12, 27.4],
    ['FIL-30', 'Filtro de aceite universal', 'Repuestos', 'caja x 10 und', 64, 8, 38.0],
    ['ACE-15W', 'Aceite de motor 15W-40 1 gal', 'Repuestos', 'caja x 6 und', 54, 6, 34.5],
    ['BAT-12', 'Batería 12V 60Ah', 'Repuestos', 'unidad', 18, 2, 118.0],
  ];
  return rows.map(([sku, name, category, unit, stock, reserved, priceUsd], index) => ({
    sku,
    name,
    category,
    unit,
    barcode: `759000000${String(index + 1).padStart(3, '0')}`,
    stock,
    reserved,
    priceUsd,
    updatedAt: now,
    updatedBy: 'sistema',
  }));
}

function freshStore(): FieldStore {
  return {
    routes: [],
    visits: [],
    prospects: [],
    geos: {},
    photos: [],
    payments: [],
    credit: {},
    inventory: seedInventory(),
    settings: { geofenceRadiusM: 120, lastRate: 0 },
  };
}

function normalizeFieldStore(parsed: Partial<FieldStore> | undefined): FieldStore {
  return {
    routes: Array.isArray(parsed?.routes) ? parsed.routes : [],
    visits: Array.isArray(parsed?.visits) ? parsed.visits : [],
    prospects: Array.isArray(parsed?.prospects) ? parsed.prospects : [],
    geos: parsed?.geos && typeof parsed.geos === 'object' ? parsed.geos : {},
    photos: Array.isArray(parsed?.photos) ? parsed.photos : [],
    payments: Array.isArray(parsed?.payments) ? parsed.payments : [],
    credit: parsed?.credit && typeof parsed.credit === 'object' ? parsed.credit : {},
    inventory:
      Array.isArray(parsed?.inventory) && parsed.inventory.length > 0 ? parsed.inventory : seedInventory(),
    settings: {
      geofenceRadiusM:
        typeof parsed?.settings?.geofenceRadiusM === 'number' ? parsed.settings.geofenceRadiusM : 120,
      lastRate:
        typeof parsed?.settings?.lastRate === 'number' && parsed.settings.lastRate > 0 ? parsed.settings.lastRate : 0,
    },
  };
}

function loadStore(): Record<string, FieldStore> {
  try {
    if (fs.existsSync(FIELD_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(FIELD_FILE, 'utf8')) as Partial<FieldStore> & {
        tenants?: Record<string, Partial<FieldStore>>;
      };
      if (parsed.tenants && typeof parsed.tenants === 'object') {
        const tenants: Record<string, FieldStore> = {};
        for (const [tenantId, data] of Object.entries(parsed.tenants)) {
          if (tenantId.trim()) tenants[tenantId] = normalizeFieldStore(data);
        }
        return tenants;
      }
      return { tnt_default: normalizeFieldStore(parsed) };
    }
  } catch (error) {
    console.warn('[field] no se pudo leer field.json, se reinicia:', (error as Error).message);
  }
  return { tnt_default: freshStore() };
}

function normalizeTenantsStore(input: unknown): Record<string, FieldStore> {
  const parsed = input && typeof input === 'object' ? (input as { tenants?: Record<string, Partial<FieldStore>> }) : {};
  const map: Record<string, FieldStore> = {};
  if (parsed.tenants && typeof parsed.tenants === 'object') {
    for (const [tenantId, data] of Object.entries(parsed.tenants)) {
      if (tenantId.trim()) map[tenantId] = normalizeFieldStore(data);
    }
  }
  if (Object.keys(map).length === 0) map.tnt_default = freshStore();
  return map;
}

let tenants: Record<string, FieldStore> = loadStore();

registerStore('field', {
  get: () => ({ tenants }),
  set: (data) => {
    tenants = normalizeTenantsStore(data);
  },
});

function tenantStore(tenantId: string = currentTenantId()): FieldStore {
  if (!tenants[tenantId]) tenants[tenantId] = freshStore();
  return tenants[tenantId];
}

function persist(): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = `${FIELD_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ tenants }, null, 2));
  fs.renameSync(tmp, FIELD_FILE);
  saveRegistered('field');
}

const store = new Proxy({} as FieldStore, {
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

function validClientId(value: unknown): string {
  const id = cleanText(value, 80);
  if (!/^[A-Za-z0-9_-]{8,80}$/.test(id)) throw new HttpError(422, 'Identificador de registro inválido.');
  return id;
}

function validCoords(latRaw: unknown, lngRaw: unknown, required: boolean): { lat: number; lng: number } | null {
  if (latRaw === undefined || latRaw === null || latRaw === '' || lngRaw === undefined || lngRaw === null || lngRaw === '') {
    if (required) throw new HttpError(422, 'Coordenadas GPS obligatorias.');
    return null;
  }
  const lat = Number(latRaw);
  const lng = Number(lngRaw);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    throw new HttpError(422, 'Coordenadas GPS inválidas.');
  }
  return { lat, lng };
}

function parseIsoDate(value: unknown, label: string): string {
  const raw = String(value ?? '').trim();
  const ts = Date.parse(raw);
  if (!raw || !Number.isFinite(ts)) throw new HttpError(422, `${label} inválida.`);
  return new Date(ts).toISOString();
}

function parseDay(value: unknown, label = 'fecha'): string {
  const raw = String(value ?? '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw) || !Number.isFinite(Date.parse(`${raw}T00:00:00Z`))) {
    throw new HttpError(422, `La ${label} debe tener formato AAAA-MM-DD.`);
  }
  return raw;
}

function dayKeyFromIso(iso: string): string {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return '';
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

export function haversineMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (value: number) => (value * Math.PI) / 180;
  const R = 6_371_000;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

function geoKey(codEntidad: string | null, prospectId: string | null): string | null {
  if (prospectId) return `prospect:${prospectId}`;
  if (codEntidad) return `entity:${codEntidad}`;
  return null;
}

function getGeo(key: string | null): GeoRef | null {
  if (!key) return null;
  return store.geos[key] ?? null;
}

function setGeo(key: string | null, lat: number, lng: number, source: GeoRef['source'], accuracy?: number | null): void {
  if (!key) return;
  store.geos[key] = {
    lat,
    lng,
    updatedAt: new Date().toISOString(),
    source,
    accuracy: accuracy ?? null,
  };
}

export function getFieldSettings(): FieldSettings {
  return { ...store.settings };
}

export function updateFieldSettings(input: Record<string, unknown>): FieldSettings {
  if (input.geofenceRadiusM !== undefined) {
    const value = Number(input.geofenceRadiusM);
    if (!Number.isFinite(value) || value < 20 || value > 2000) {
      throw new HttpError(422, 'El radio de geocerca debe estar entre 20 y 2000 metros.');
    }
    store.settings.geofenceRadiusM = Math.round(value);
  }
  persist();
  return getFieldSettings();
}

/* ------------------------------------------------------------------ */
/* Prospectos                                                           */
/* ------------------------------------------------------------------ */

export function listProspectsForOwner(ownerId: string): FieldProspect[] {
  return store.prospects.filter((prospect) => prospect.ownerId === ownerId);
}

export function saveProspect(input: Record<string, unknown>, actor: FieldActor): { prospect: FieldProspect; duplicate: boolean } {
  const id = input.id ? validClientId(input.id) : newId('prsp');
  const existing = store.prospects.find((prospect) => prospect.id === id);
  if (existing) return { prospect: existing, duplicate: true };

  const name = cleanText(input.name, 160);
  if (name.length < 2) throw new HttpError(422, 'El nombre del prospecto es obligatorio.');
  const coords = validCoords(input.lat, input.lng, false);
  const now = new Date().toISOString();
  const prospect: FieldProspect = {
    id,
    name,
    rif: cleanText(input.rif, 40),
    phone: cleanText(input.phone, 60),
    address: cleanText(input.address, 300),
    zone: cleanText(input.zone, 120),
    lat: coords?.lat ?? null,
    lng: coords?.lng ?? null,
    photoId: cleanText(input.photoId, 80) || null,
    notes: cleanText(input.notes, 1000),
    status: 'nuevo',
    ownerId: actor.id,
    ownerName: actor.name,
    createdAt: now,
    updatedAt: now,
  };
  store.prospects.push(prospect);
  if (coords) setGeo(geoKey(null, id), coords.lat, coords.lng, 'prospecto');
  persist();
  return { prospect, duplicate: false };
}

export function updateProspect(id: string, patch: Record<string, unknown>, actor: FieldActor): FieldProspect {
  const prospect = store.prospects.find((item) => item.id === id);
  if (!prospect) throw new HttpError(404, 'Prospecto no encontrado.');
  if (prospect.ownerId !== actor.id && !actor.canSupervise) {
    throw new HttpError(403, 'Solo puedes editar tus propios prospectos.');
  }
  if (patch.name !== undefined) {
    const name = cleanText(patch.name, 160);
    if (name.length < 2) throw new HttpError(422, 'El nombre del prospecto es obligatorio.');
    prospect.name = name;
  }
  if (patch.rif !== undefined) prospect.rif = cleanText(patch.rif, 40);
  if (patch.phone !== undefined) prospect.phone = cleanText(patch.phone, 60);
  if (patch.address !== undefined) prospect.address = cleanText(patch.address, 300);
  if (patch.zone !== undefined) prospect.zone = cleanText(patch.zone, 120);
  if (patch.notes !== undefined) prospect.notes = cleanText(patch.notes, 1000);
  if (patch.status !== undefined) {
    const status = String(patch.status);
    if (!['nuevo', 'convertido', 'descartado'].includes(status)) throw new HttpError(422, 'Estado de prospecto inválido.');
    prospect.status = status as ProspectStatus;
  }
  if (patch.lat !== undefined || patch.lng !== undefined) {
    const coords = validCoords(patch.lat ?? prospect.lat, patch.lng ?? prospect.lng, true);
    if (coords) {
      prospect.lat = coords.lat;
      prospect.lng = coords.lng;
      setGeo(geoKey(null, prospect.id), coords.lat, coords.lng, 'prospecto');
    }
  }
  prospect.updatedAt = new Date().toISOString();
  persist();
  return prospect;
}

/* ------------------------------------------------------------------ */
/* Rutas                                                                */
/* ------------------------------------------------------------------ */

function resolveStopInput(input: Record<string, unknown>, order: number): RouteStop {
  const stopId = input.id ? validClientId(input.id) : newId('stop');
  const cod = cleanText(input.cod_entidad, 64) || null;
  const prospectId = cleanText(input.prospectId, 80) || null;
  if (!cod && !prospectId) throw new HttpError(422, 'Cada parada requiere una entidad del catálogo o un prospecto.');
  const entity = cod ? lookupCodesSync([cod])[0] : null;
  const prospect = prospectId ? store.prospects.find((item) => item.id === prospectId) : null;
  if (cod && !entity) throw new HttpError(422, `La entidad #${cod} no existe en el catálogo.`);
  if (prospectId && !prospect) throw new HttpError(422, 'El prospecto indicado no existe.');

  const name = cleanText(input.name, 180) || entity?.razon_social || prospect?.name || `Cliente #${cod ?? prospectId}`;
  const address =
    cleanText(input.address, 300) ||
    entity?.direccion ||
    prospect?.address ||
    '';
  const zone =
    cleanText(input.zone, 120) ||
    (entity ? [entity.estado, entity.ciudad].filter(Boolean).join(' / ') : '') ||
    prospect?.zone ||
    '';
  const rif = cleanText(input.rif, 40) || entity?.rif || prospect?.rif || '';
  const coords =
    validCoords(input.lat, input.lng, false) ??
    (prospect?.lat !== null && prospect?.lat !== undefined && prospect?.lng !== null && prospect?.lng !== undefined
      ? { lat: prospect.lat, lng: prospect.lng }
      : null) ??
    (() => {
      const geo = getGeo(geoKey(cod, prospectId));
      return geo ? { lat: geo.lat, lng: geo.lng } : null;
    })();

  if (coords) setGeo(geoKey(cod, prospectId), coords.lat, coords.lng, 'plan');

  return {
    id: stopId,
    order,
    cod_entidad: cod,
    prospectId,
    name,
    address,
    zone,
    rif,
    lat: coords?.lat ?? null,
    lng: coords?.lng ?? null,
    status: 'pendiente',
    visitId: null,
    notes: cleanText(input.notes, 500),
  };
}

export interface ResolvedOwner {
  id: string;
  name: string;
}

function resolveRouteOwner(inputOwnerId: unknown, actor: FieldActor, users: ResolvedOwner[]): ResolvedOwner {
  const raw = cleanText(inputOwnerId, 64);
  if (!raw || raw === actor.id) {
    const self = users.find((user) => user.id === actor.id);
    return self ?? { id: actor.id, name: actor.name };
  }
  if (!actor.canSupervise) throw new HttpError(403, 'Solo un supervisor puede planificar rutas para otro vendedor.');
  const found = users.find((user) => user.id === raw);
  if (!found) throw new HttpError(422, 'El vendedor seleccionado no existe o no está activo.');
  return found;
}

export function createRoute(
  input: Record<string, unknown>,
  actor: FieldActor,
  users: ResolvedOwner[],
): FieldRoute {
  const id = input.id ? validClientId(input.id) : newId('route');
  const existing = store.routes.find((route) => route.id === id);
  if (existing) return existing;
  const date = parseDay(input.date, 'fecha de la ruta');
  const owner = resolveRouteOwner(input.ownerId, actor, users);
  const rawStops = Array.isArray(input.stops) ? input.stops : [];
  if (!rawStops.length) throw new HttpError(422, 'Agrega al menos un cliente a la ruta.');
  if (rawStops.length > 80) throw new HttpError(422, 'Una ruta no puede tener más de 80 paradas.');
  const stops = rawStops.map((stop, index) => resolveStopInput(stop as Record<string, unknown>, index + 1));
  const now = new Date().toISOString();
  const zone = cleanText(input.zone, 120) || stops.find((stop) => stop.zone)?.zone || '';
  const route: FieldRoute = {
    id,
    title: cleanText(input.title, 140) || `Rutero ${zone || 'general'} · ${date}`,
    date,
    zone,
    ownerId: owner.id,
    ownerName: owner.name,
    notes: cleanText(input.notes, 1000),
    createdAt: now,
    updatedAt: now,
    createdBy: actor.id,
    stops,
  };
  store.routes.push(route);
  persist();
  return route;
}

function assertRouteAccess(route: FieldRoute, actor: FieldActor): void {
  if (route.ownerId !== actor.id && !actor.canSupervise) {
    throw new HttpError(403, 'Solo puedes gestionar tus propias rutas.');
  }
}

export function updateRoute(
  id: string,
  patch: Record<string, unknown>,
  actor: FieldActor,
  users: ResolvedOwner[],
): FieldRoute {
  const route = store.routes.find((item) => item.id === id);
  if (!route) throw new HttpError(404, 'Ruta no encontrada.');
  assertRouteAccess(route, actor);

  if (patch.title !== undefined) route.title = cleanText(patch.title, 140) || route.title;
  if (patch.date !== undefined) route.date = parseDay(patch.date, 'fecha de la ruta');
  if (patch.zone !== undefined) route.zone = cleanText(patch.zone, 120);
  if (patch.notes !== undefined) route.notes = cleanText(patch.notes, 1000);
  if (patch.ownerId !== undefined) {
    const owner = resolveRouteOwner(patch.ownerId, actor, users);
    route.ownerId = owner.id;
    route.ownerName = owner.name;
  }
  if (Array.isArray(patch.removeStopIds)) {
    const remove = new Set(patch.removeStopIds.map((value) => String(value)));
    route.stops = route.stops.filter((stop) => !remove.has(stop.id));
  }
  if (Array.isArray(patch.addStops)) {
    let nextOrder = Math.max(0, ...route.stops.map((stop) => stop.order)) + 1;
    for (const stop of patch.addStops) {
      route.stops.push(resolveStopInput(stop as Record<string, unknown>, nextOrder));
      nextOrder += 1;
    }
  }
  if (Array.isArray(patch.order)) {
    const sequence = patch.order.map((value) => String(value));
    const byId = new Map(route.stops.map((stop) => [stop.id, stop]));
    const ordered: RouteStop[] = [];
    for (const stopId of sequence) {
      const stop = byId.get(stopId);
      if (stop) {
        ordered.push(stop);
        byId.delete(stopId);
      }
    }
    for (const remaining of byId.values()) ordered.push(remaining);
    route.stops = ordered.map((stop, index) => ({ ...stop, order: index + 1 }));
  }
  route.updatedAt = new Date().toISOString();
  persist();
  return route;
}

export function deleteRoute(id: string, actor: FieldActor): void {
  const route = store.routes.find((item) => item.id === id);
  if (!route) throw new HttpError(404, 'Ruta no encontrada.');
  assertRouteAccess(route, actor);
  store.routes = store.routes.filter((item) => item.id !== id);
  persist();
}

export function listRoutesForOwner(ownerId: string, from?: string, to?: string): FieldRoute[] {
  return store.routes
    .filter((route) => route.ownerId === ownerId && (!from || route.date >= from) && (!to || route.date <= to))
    .slice()
    .sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt));
}

export function listAllRoutes(from?: string, to?: string): FieldRoute[] {
  return store.routes
    .filter((route) => (!from || route.date >= from) && (!to || route.date <= to))
    .slice()
    .sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt));
}

/* ------------------------------------------------------------------ */
/* Adjuntos (fotos comprimidas y notas de voz)                          */
/* ------------------------------------------------------------------ */

const MIME_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'audio/webm': 'webm',
  'audio/ogg': 'ogg',
  'audio/mpeg': 'mp3',
  'audio/mp4': 'm4a',
};

export function saveAttachment(
  input: Record<string, unknown>,
  actor: { id: string },
): { attachment: FieldAttachment; duplicate: boolean } {
  const id = cleanText(input.id, 80);
  if (!/^[A-Za-z0-9_-]{8,80}$/.test(id)) throw new HttpError(422, 'Identificador de adjunto inválido.');
  const existing = store.photos.find((photo) => photo.id === id);
  if (existing) return { attachment: existing, duplicate: true };
  const dataUrl = String(input.dataUrl ?? '');
  const match = /^data:([a-z0-9.+/-]+);base64,([A-Za-z0-9+/=\s]+)$/i.exec(dataUrl);
  if (!match) throw new HttpError(422, 'Adjunto inválido: se esperaba una imagen o audio en base64.');
  const mime = match[1].toLowerCase();
  const ext = MIME_EXT[mime];
  if (!ext) throw new HttpError(422, 'Formato de adjunto no permitido.');
  const buffer = Buffer.from(match[2].replace(/\s+/g, ''), 'base64');
  if (!buffer.length) throw new HttpError(422, 'El adjunto está vacío.');
  if (buffer.length > MAX_ATTACHMENT_BYTES) {
    throw new HttpError(422, 'El adjunto supera el tamaño máximo permitido (900 KB). Comprime la foto antes de enviarla.');
  }
  const rawKind = String(input.kind ?? 'evidencia');
  const kind: AttachmentKind = ['fachada', 'evidencia', 'prospecto', 'audio', 'firma'].includes(rawKind)
    ? (rawKind as AttachmentKind)
    : 'evidencia';
  fs.mkdirSync(FIELD_UPLOADS_DIR, { recursive: true });
  const filename = `${id}.${ext}`;
  fs.writeFileSync(path.join(FIELD_UPLOADS_DIR, filename), buffer);
  const attachment: FieldAttachment = {
    id,
    mime,
    size: buffer.length,
    kind,
    filename,
    uploadedBy: actor.id,
    uploadedAt: new Date().toISOString(),
  };
  store.photos.push(attachment);
  persist();
  return { attachment, duplicate: false };
}

export function getAttachment(id: string): FieldAttachment | null {
  if (!/^[A-Za-z0-9_-]{8,80}$/.test(id)) return null;
  return store.photos.find((photo) => photo.id === id) ?? null;
}

/* ------------------------------------------------------------------ */
/* Visitas con geocerca verificada                                      */
/* ------------------------------------------------------------------ */

interface RawCheckpoint {
  at: string;
  lat: number;
  lng: number;
  accuracy: number | null;
}

function parseCheckpoint(input: unknown, label: string): RawCheckpoint {
  const raw = (input ?? {}) as Record<string, unknown>;
  const at = parseIsoDate(raw.at, `fecha de ${label}`);
  const coords = validCoords(raw.lat, raw.lng, true)!;
  const accuracyRaw = raw.accuracy === undefined || raw.accuracy === null ? null : Number(raw.accuracy);
  const accuracy = accuracyRaw !== null && Number.isFinite(accuracyRaw) && accuracyRaw >= 0 ? Math.round(accuracyRaw) : null;
  return { at, ...coords, accuracy };
}

function evaluateCheckpoint(
  raw: RawCheckpoint,
  geo: GeoRef | null,
  reference: VisitCheckpoint['reference'],
  radiusM: number,
): VisitCheckpoint {
  if (!geo) {
    return { ...raw, distanceM: null, withinGeofence: null, alert: false, reference };
  }
  const distanceM = Math.round(haversineMeters(raw.lat, raw.lng, geo.lat, geo.lng));
  const within = distanceM <= radiusM;
  return { ...raw, distanceM, withinGeofence: within, alert: !within, reference };
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export function caracasToday(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Caracas',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

export function applyPaymentToCredit(codEntidad: string | null, totalUsd: number): void {
  if (!codEntidad || totalUsd <= 0) return;
  const account = store.credit[codEntidad];
  if (!account) return;
  account.balanceUsd = Math.max(0, round2(account.balanceUsd - totalUsd));
  account.updatedAt = new Date().toISOString();
}

export function savePayment(
  input: Record<string, unknown>,
  actor: FieldActor,
  forcedVisitId?: string | null,
): { payment: FieldPayment; duplicate: boolean } {
  const id = input.id ? validClientId(input.id) : newId('pay');
  const existing = store.payments.find((payment) => payment.id === id);
  if (existing) return { payment: existing, duplicate: true };

  const amountUsdRaw = Number(input.amountUsd ?? 0);
  const amountVesRaw = Number(input.amountVes ?? 0);
  const rateRaw = Number(input.rate ?? 0);
  if (!Number.isFinite(amountUsdRaw) || !Number.isFinite(amountVesRaw) || !Number.isFinite(rateRaw)) {
    throw new HttpError(422, 'Montos de cobranza inválidos.');
  }
  const amountUsd = round2(Math.max(0, amountUsdRaw));
  const amountVes = round2(Math.max(0, amountVesRaw));
  const rate = round2(Math.max(0, rateRaw));
  if (amountUsd <= 0 && amountVes <= 0) throw new HttpError(422, 'Indica al menos un monto cobrado.');
  if (amountVes > 0 && rate <= 0) {
    throw new HttpError(422, 'Para cobros en bolívares indica la tasa de cambio (Bs/USD).');
  }
  const totalUsd = round2(amountUsd + (amountVes > 0 && rate > 0 ? amountVes / rate : 0));
  if (totalUsd <= 0) throw new HttpError(422, 'El total equivalente en USD debe ser mayor a cero.');

  const method = cleanText(input.method, 40) || (amountUsd > 0 && amountVes > 0 ? 'mixto' : amountVes > 0 ? 'efectivo_ves' : 'efectivo_usd');
  if (!PAYMENT_METHOD_IDS.has(method)) throw new HttpError(422, 'Método de cobranza inválido.');
  const methodDef = PAYMENT_METHODS.find((item) => item.id === method)!;
  const hasUsd = amountUsd > 0;
  const hasVes = amountVes > 0;
  if (methodDef.currency === 'USD' && hasVes) throw new HttpError(422, 'El método seleccionado solo admite USD.');
  if (methodDef.currency === 'VES' && hasUsd) throw new HttpError(422, 'El método seleccionado solo admite bolívares.');
  if (methodDef.currency === 'MIXTO' && (!hasUsd || !hasVes)) {
    throw new HttpError(422, 'El pago mixto requiere un monto en USD y otro en bolívares.');
  }
  const currency: PaymentCurrency = hasUsd && hasVes ? 'MIXTO' : hasVes ? 'VES' : 'USD';

  const visitId = forcedVisitId ?? (cleanText(input.visitId, 80) || null);
  if (visitId) {
    const visit = store.visits.find((item) => item.id === visitId);
    if (!visit) throw new HttpError(422, 'La visita asociada al cobro no existe.');
  }
  const codEntidad = cleanText(input.cod_entidad, 64) || null;
  const prospectId = cleanText(input.prospectId, 80) || null;
  if (!codEntidad && !prospectId && !visitId) {
    throw new HttpError(422, 'El cobro requiere un cliente, prospecto o visita.');
  }
  const collectedAtRaw = String(input.collectedAt ?? '').trim();
  const collectedTs = collectedAtRaw ? Date.parse(collectedAtRaw) : Date.now();
  if (!Number.isFinite(collectedTs)) throw new HttpError(422, 'Fecha de cobro inválida.');
  const now = new Date().toISOString();
  let clientName = cleanText(input.clientName, 180);
  if (!clientName && codEntidad) {
    clientName = lookupCodesSync([codEntidad])[0]?.razon_social ?? '';
  }
  if (!clientName && prospectId) {
    clientName = store.prospects.find((item) => item.id === prospectId)?.name ?? '';
  }
  if (!clientName && visitId) {
    clientName = store.visits.find((item) => item.id === visitId)?.clientName ?? '';
  }

  const payment: FieldPayment = {
    id,
    visitId,
    cod_entidad: codEntidad,
    prospectId,
    clientName: clientName || 'Cliente',
    sellerId: actor.id,
    sellerName: actor.name,
    currency,
    amountUsd,
    amountVes,
    rate,
    totalUsd,
    method,
    reference: cleanText(input.reference, 80),
    notes: cleanText(input.notes, 500),
    appliesToCredit: input.appliesToCredit === true,
    collectedAt: new Date(collectedTs).toISOString(),
    createdAt: now,
    syncedAt: now,
    device: cleanText(input.device, 120),
  };
  store.payments.push(payment);
  if (rate > 0) store.settings.lastRate = rate;
  if (payment.appliesToCredit) applyPaymentToCredit(codEntidad, totalUsd);
  persist();
  return { payment, duplicate: false };
}

export function saveVisit(
  input: Record<string, unknown>,
  actor: FieldActor,
): { visit: FieldVisit; duplicate: boolean } {
  const id = input.id ? validClientId(input.id) : newId('visit');
  const existing = store.visits.find((visit) => visit.id === id);
  if (existing) return { visit: existing, duplicate: true };

  const outcome = String(input.outcome ?? '') as FieldOutcome;
  if (outcome !== 'efectiva' && outcome !== 'sin_gestion') {
    throw new HttpError(422, 'Selecciona el resultado de la visita (efectiva o sin gestión).');
  }
  const reasonDef = REASON_MAP.get(String(input.reason ?? ''));
  if (!reasonDef || reasonDef.outcome !== outcome) {
    throw new HttpError(422, 'Selecciona un motivo válido para el resultado de la visita.');
  }
  const checkinRaw = parseCheckpoint(input.checkin, 'check-in');
  const checkoutRaw = input.checkout ? parseCheckpoint(input.checkout, 'check-out') : null;

  const routeId = cleanText(input.routeId, 80) || null;
  const stopId = cleanText(input.stopId, 80) || null;
  const route = routeId ? store.routes.find((item) => item.id === routeId) : null;
  if (routeId && !route) throw new HttpError(422, 'La ruta indicada no existe.');
  if (route) assertRouteAccess(route, actor);
  const stop = route && stopId ? route.stops.find((item) => item.id === stopId) : null;

  let codEntidad = cleanText(input.cod_entidad, 64) || stop?.cod_entidad || null;
  let prospectId = cleanText(input.prospectId, 80) || stop?.prospectId || null;
  if (!codEntidad && !prospectId) throw new HttpError(422, 'La visita requiere una empresa del catálogo o un prospecto.');
  if (codEntidad) {
    const entity = lookupCodesSync([codEntidad])[0];
    if (!entity) throw new HttpError(422, 'La empresa de la visita no existe en el catálogo.');
  }
  const prospect = prospectId ? store.prospects.find((item) => item.id === prospectId) : null;
  if (prospectId && !prospect) throw new HttpError(422, 'El prospecto de la visita no existe.');

  const key = geoKey(codEntidad, prospectId);
  let geo = getGeo(key);
  if (!geo && prospect?.lat !== null && prospect?.lat !== undefined && prospect?.lng !== null && prospect?.lng !== undefined) {
    geo = {
      lat: prospect.lat,
      lng: prospect.lng,
      updatedAt: prospect.updatedAt,
      source: 'prospecto',
    };
    setGeo(key, prospect.lat, prospect.lng, 'prospecto');
  }

  const radiusM = store.settings.geofenceRadiusM;
  const referenceType: VisitCheckpoint['reference'] = geo ? (prospect ? 'prospecto' : 'cliente') : 'primera_visita';
  const checkin = evaluateCheckpoint(checkinRaw, geo, referenceType, radiusM);
  if (!geo) {
    // Primera visita: la ubicación del check-in queda como referencia del cliente
    setGeo(key, checkinRaw.lat, checkinRaw.lng, 'primera_visita', checkinRaw.accuracy);
    if (prospectId && prospect) {
      prospect.lat = checkinRaw.lat;
      prospect.lng = checkinRaw.lng;
      prospect.updatedAt = new Date().toISOString();
    }
    geo = getGeo(key);
  }
  const checkout = checkoutRaw ? evaluateCheckpoint(checkoutRaw, geo, geo?.source === 'prospecto' ? 'prospecto' : 'cliente', radiusM) : null;

  const routeStop = stop ?? (route ? route.stops.find((item) => (codEntidad && item.cod_entidad === codEntidad) || (prospectId && item.prospectId === prospectId)) : null);
  const clientName =
    cleanText(input.clientName, 180) ||
    routeStop?.name ||
    prospect?.name ||
    (codEntidad ? lookupCodesSync([codEntidad])[0]?.razon_social : '') ||
    `Cliente #${codEntidad ?? prospectId}`;

  const photoIds = Array.isArray(input.photos)
    ? [...new Set(input.photos.map((value) => String(value)).filter((value) => /^[A-Za-z0-9_-]{8,80}$/.test(value)))].slice(0, 4)
    : [];
  const voiceNoteId = cleanText(input.voiceNoteId, 80) || null;
  const signatureId = cleanText(input.signatureId, 80) || null;
  if (signatureId && !/^[A-Za-z0-9_-]{8,80}$/.test(signatureId)) {
    throw new HttpError(422, 'Identificador de firma inválido.');
  }
  const rawPayment = input.payment && typeof input.payment === 'object' ? (input.payment as Record<string, unknown>) : null;
  const paymentId = rawPayment ? (rawPayment.id ? validClientId(rawPayment.id) : newId('pay')) : null;
  const now = new Date().toISOString();
  const visit: FieldVisit = {
    id,
    routeId: route?.id ?? null,
    stopId: routeStop?.id ?? stopId,
    cod_entidad: codEntidad,
    prospectId,
    clientName,
    sellerId: actor.id,
    sellerName: actor.name,
    checkin,
    checkout,
    outcome,
    reason: reasonDef.code,
    reasonLabel: reasonDef.label,
    notes: cleanText(input.notes, 1500),
    nextStep: cleanText(input.nextStep, 600),
    photos: photoIds,
    voiceNoteId,
    signatureId,
    paymentId,
    durationSec: checkout ? Math.max(0, Math.round((Date.parse(checkout.at) - Date.parse(checkin.at)) / 1000)) : null,
    geofenceRadiusM: radiusM,
    geofenceAlert: Boolean(checkin.alert || checkout?.alert),
    createdAt: now,
    syncedAt: now,
    device: cleanText(input.device, 120),
  };
  store.visits.push(visit);

  if (rawPayment) {
    savePayment(
      {
        ...rawPayment,
        id: paymentId,
        cod_entidad: codEntidad,
        prospectId,
        clientName,
        collectedAt: rawPayment.collectedAt ?? now,
      },
      actor,
      visit.id,
    );
  }

  if (route && routeStop) {
    routeStop.status = 'visitado';
    routeStop.visitId = visit.id;
    route.updatedAt = now;
  }
  persist();
  return { visit, duplicate: false };
}

export function listPaymentsForOwner(ownerId: string): FieldPayment[] {
  return store.payments
    .filter((payment) => payment.sellerId === ownerId)
    .slice()
    .sort((a, b) => b.collectedAt.localeCompare(a.collectedAt));
}

export function listAllPayments(): FieldPayment[] {
  return store.payments.slice().sort((a, b) => b.collectedAt.localeCompare(a.collectedAt));
}

export function listPaymentsInRange(from: string, to: string): FieldPayment[] {
  return store.payments
    .filter((payment) => {
      const key = dayKeyFromIso(payment.collectedAt);
      return key >= from && key <= to;
    })
    .slice()
    .sort((a, b) => a.collectedAt.localeCompare(b.collectedAt));
}

/* ------------------------------------------------------------------ */
/* Crédito y cartera                                                    */
/* ------------------------------------------------------------------ */

export function getCreditStatus(codEntidad: string): CreditStatus {
  const account = store.credit[codEntidad];
  if (!account) {
    return {
      cod_entidad: codEntidad,
      limitUsd: 0,
      balanceUsd: 0,
      availableUsd: 0,
      dueDate: null,
      status: 'sin_credito',
      notes: '',
      updatedAt: null,
    };
  }
  const limitUsd = round2(Math.max(0, account.limitUsd));
  const balanceUsd = round2(Math.max(0, account.balanceUsd));
  const availableUsd = Math.max(0, round2(limitUsd - balanceUsd));
  const today = caracasToday();
  let status: CreditState = 'al_dia';
  if (balanceUsd > limitUsd + 0.009) status = 'excedido';
  else if (balanceUsd <= 0.009) status = 'al_dia';
  else if (account.dueDate && account.dueDate < today) status = 'vencido';
  else if (account.dueDate) {
    const due = Date.parse(`${account.dueDate}T00:00:00Z`);
    const now = Date.parse(`${today}T00:00:00Z`);
    if (Number.isFinite(due) && due - now <= 7 * 86_400_000) status = 'por_vencer';
  }
  return {
    cod_entidad: codEntidad,
    limitUsd,
    balanceUsd,
    availableUsd,
    dueDate: account.dueDate,
    status,
    notes: account.notes,
    updatedAt: account.updatedAt,
  };
}

export function listCreditStatuses(): CreditStatus[] {
  return Object.keys(store.credit)
    .map((cod) => getCreditStatus(cod))
    .sort((a, b) => {
      const weight = (s: CreditState) => (s === 'vencido' ? 0 : s === 'excedido' ? 1 : s === 'por_vencer' ? 2 : 3);
      return weight(a.status) - weight(b.status) || b.balanceUsd - a.balanceUsd;
    });
}

export function setCreditAccount(
  codEntidad: string,
  input: Record<string, unknown>,
  actor: { id: string; name: string },
): CreditStatus {
  const id = cleanText(codEntidad, 64);
  if (!lookupCodesSync([id])[0]) throw new HttpError(422, 'La empresa no existe en el catálogo.');
  const existing = store.credit[id];
  const limitRaw = input.limitUsd !== undefined ? Number(input.limitUsd) : existing?.limitUsd ?? 0;
  const balanceRaw = input.balanceUsd !== undefined ? Number(input.balanceUsd) : existing?.balanceUsd ?? 0;
  if (!Number.isFinite(limitRaw) || limitRaw < 0 || limitRaw > 1_000_000) {
    throw new HttpError(422, 'Límite de crédito inválido.');
  }
  if (!Number.isFinite(balanceRaw) || balanceRaw < 0 || balanceRaw > 1_000_000) {
    throw new HttpError(422, 'Saldo de crédito inválido.');
  }
  let dueDate = existing?.dueDate ?? null;
  if (input.dueDate !== undefined) {
    const raw = cleanText(input.dueDate, 10);
    if (!raw) dueDate = null;
    else if (!/^\d{4}-\d{2}-\d{2}$/.test(raw) || !Number.isFinite(Date.parse(`${raw}T00:00:00Z`))) {
      throw new HttpError(422, 'Fecha de vencimiento inválida (AAAA-MM-DD).');
    } else dueDate = raw;
  }
  const notes = input.notes !== undefined ? cleanText(input.notes, 400) : existing?.notes ?? '';
  store.credit[id] = {
    cod_entidad: id,
    limitUsd: round2(limitRaw),
    balanceUsd: round2(balanceRaw),
    dueDate,
    notes,
    updatedAt: new Date().toISOString(),
    updatedBy: actor.name,
  };
  persist();
  return getCreditStatus(id);
}

/* ------------------------------------------------------------------ */
/* Inventario en tiempo real                                            */
/* ------------------------------------------------------------------ */

export function getInventory(): InventoryView[] {
  return store.inventory
    .map((item) => {
      const available = Math.max(0, item.stock - item.reserved);
      return { ...item, available, lowStock: available <= Math.max(20, Math.round(item.stock * 0.15)) };
    })
    .slice()
    .sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name));
}

export function updateInventory(
  sku: string,
  patch: Record<string, unknown>,
  actor: { name: string },
): InventoryView {
  const item = store.inventory.find((entry) => entry.sku.toLowerCase() === sku.trim().toLowerCase());
  if (!item) throw new HttpError(404, 'Producto de inventario no encontrado.');
  if (patch.name !== undefined) {
    const name = cleanText(patch.name, 120);
    if (name.length < 2) throw new HttpError(422, 'Nombre de producto inválido.');
    item.name = name;
  }
  if (patch.category !== undefined) item.category = cleanText(patch.category, 80) || item.category;
  if (patch.unit !== undefined) item.unit = cleanText(patch.unit, 60) || item.unit;
  if (patch.barcode !== undefined) item.barcode = cleanText(patch.barcode, 64) || undefined;
  const num = (value: unknown, label: string, min: number, max: number): number => {
    const parsed = Number(value);
    if (!Number.isFinite(parsed) || parsed < min || parsed > max) throw new HttpError(422, `${label} inválido.`);
    return parsed;
  };
  if (patch.priceUsd !== undefined) item.priceUsd = round2(num(patch.priceUsd, 'Precio USD', 0, 1_000_000));
  if (patch.stock !== undefined) item.stock = Math.round(num(patch.stock, 'Stock', 0, 10_000_000));
  if (patch.reserved !== undefined) item.reserved = Math.round(num(patch.reserved, 'Reservado', 0, 10_000_000));
  if (item.reserved > item.stock) throw new HttpError(422, 'Lo reservado no puede superar el stock total.');
  item.updatedAt = new Date().toISOString();
  item.updatedBy = actor.name;
  persist();
  return getInventory().find((entry) => entry.sku === item.sku)!;
}

export function saveInventoryItem(
  input: Record<string, unknown>,
  actor: { name: string },
): InventoryView {
  const sku = cleanText(input.sku, 40).toUpperCase();
  if (!/^[A-Z0-9][A-Z0-9._-]{1,39}$/.test(sku)) {
    throw new HttpError(422, 'SKU inválido (2 a 40 caracteres: letras, números, punto, guion o guion bajo).');
  }
  const existing = store.inventory.find((entry) => entry.sku.toUpperCase() === sku);
  if (existing) {
    // Si viene de importación o del carrito solo actualizamos los campos enviados.
    return updateInventory(existing.sku, input, actor);
  }
  const name = cleanText(input.name, 120);
  if (name.length < 2) throw new HttpError(422, 'Nombre de producto inválido.');
  const num = (value: unknown, label: string, min: number, max: number, fallback: number): number => {
    if (value === undefined || value === null || value === '') return fallback;
    const parsed = Number(value);
    if (!Number.isFinite(parsed) || parsed < min || parsed > max) throw new HttpError(422, `${label} inválido.`);
    return parsed;
  };
  const stock = Math.round(num(input.stock, 'Stock', 0, 10_000_000, 0));
  const reserved = Math.round(num(input.reserved, 'Reservado', 0, 10_000_000, 0));
  if (reserved > stock) throw new HttpError(422, 'Lo reservado no puede superar el stock total.');
  const priceUsd = round2(num(input.priceUsd, 'Precio USD', 0, 1_000_000, 0));
  const now = new Date().toISOString();
  const item: InventoryItem = {
    sku,
    name,
    category: cleanText(input.category, 80) || 'General',
    unit: cleanText(input.unit, 60) || 'unidad',
    barcode: cleanText(input.barcode, 64) || undefined,
    stock,
    reserved,
    priceUsd,
    updatedAt: now,
    updatedBy: actor.name,
  };
  store.inventory.push(item);
  persist();
  return getInventory().find((entry) => entry.sku === item.sku)!;
}

export function importInventory(
  rows: Array<Record<string, unknown>>,
  actor: { name: string },
): { imported: number; updated: number; errors: Array<{ row: number; error: string }> } {
  if (!Array.isArray(rows)) throw new HttpError(422, 'El archivo no contiene filas de productos.');
  if (rows.length > 2000) throw new HttpError(422, 'Máximo 2.000 productos por importación.');
  let imported = 0;
  let updated = 0;
  const errors: Array<{ row: number; error: string }> = [];
  rows.forEach((row, index) => {
    try {
      const sku = cleanText(row.sku, 40).toUpperCase();
      const existed = store.inventory.some((entry) => entry.sku.toUpperCase() === sku);
      saveInventoryItem(row, actor);
      if (existed) updated += 1;
      else imported += 1;
    } catch (error) {
      errors.push({ row: index + 1, error: error instanceof Error ? error.message : 'Fila inválida' });
    }
  });
  return { imported, updated, errors };
}

export function addVisitComment(
  visitId: string,
  comment: string,
  actor: { id: string; name: string },
): FieldVisit {
  const visit = store.visits.find((entry) => entry.id === visitId);
  if (!visit) throw new HttpError(404, 'Visita no encontrada.');
  const text = cleanText(comment, 1000);
  if (!text) throw new HttpError(422, 'Escribe un comentario de supervisión.');
  visit.supervisorComment = text;
  visit.commentedAt = new Date().toISOString();
  visit.commentedBy = actor.name;
  persist();
  return visit;
}

export function listVisitsForOwner(ownerId: string): FieldVisit[] {
  return store.visits
    .filter((visit) => visit.sellerId === ownerId)
    .slice()
    .sort((a, b) => b.checkin.at.localeCompare(a.checkin.at));
}

export function listAllVisits(): FieldVisit[] {
  return store.visits.slice().sort((a, b) => b.checkin.at.localeCompare(a.checkin.at));
}

export function listVisitsInRange(from: string, to: string): FieldVisit[] {
  return store.visits
    .filter((visit) => {
      const key = dayKeyFromIso(visit.checkin.at);
      return key >= from && key <= to;
    })
    .slice()
    .sort((a, b) => a.checkin.at.localeCompare(b.checkin.at));
}

export function getGeoMap(): Record<string, GeoRef> {
  return store.geos;
}
