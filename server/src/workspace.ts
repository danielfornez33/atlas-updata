import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DATA_DIR } from './catalog.js';
import { currentTenantId } from './tenantContext.js';
import { registerStore, saveRegistered } from './persistence.js';

const FILE = path.join(DATA_DIR, 'workspace.json');

export const STAGES = ['nuevo', 'contactado', 'calificado', 'propuesta', 'cliente', 'descartado'] as const;
export type Stage = (typeof STAGES)[number];

export const RULE_TYPES = ['score_below', 'score_above', 'units_drop_pct', 'no_activity', 'tier_in'] as const;
export type RuleType = (typeof RULE_TYPES)[number];

export const TIERS = ['AAA', 'AA', 'A', 'BBB', 'BB', 'B', 'C', 'D'] as const;

export interface ListItem {
  cod_sicm: string;
  stage: Stage;
  note: string;
  addedAt: string;
}

export interface ProspectList {
  id: string;
  name: string;
  description: string;
  createdAt: string;
  updatedAt: string;
  items: ListItem[];
}

export interface WatchItem {
  cod_sicm: string;
  addedAt: string;
}

export interface AlertRule {
  id: string;
  name: string;
  type: RuleType;
  role: 'ORIGEN' | 'DESTINO';
  threshold: number | null;
  tiers: string[];
  cod_sicm: string | null;
  severity: 'alta' | 'media' | 'baja';
  enabled: boolean;
  createdAt: string;
}

export interface Workspace {
  lists: ProspectList[];
  watchlist: WatchItem[];
  rules: AlertRule[];
}

function emptyWorkspace(): Workspace {
  return { lists: [], watchlist: [], rules: [] };
}

function normalizeWorkspace(parsed: Partial<Workspace> | undefined): Workspace {
  return {
    lists: Array.isArray(parsed?.lists) ? parsed.lists : [],
    watchlist: Array.isArray(parsed?.watchlist) ? parsed.watchlist : [],
    rules: Array.isArray(parsed?.rules) ? parsed.rules : [],
  };
}

function load(): Record<string, Workspace> {
  try {
    if (fs.existsSync(FILE)) {
      const parsed = JSON.parse(fs.readFileSync(FILE, 'utf8')) as Partial<Workspace> & {
        tenants?: Record<string, Partial<Workspace>>;
      };
      if (parsed.tenants && typeof parsed.tenants === 'object') {
        const tenants: Record<string, Workspace> = {};
        for (const [tenantId, data] of Object.entries(parsed.tenants)) {
          if (tenantId.trim()) tenants[tenantId] = normalizeWorkspace(data);
        }
        return tenants;
      }
      // Migración del formato anterior de un solo tenant.
      return { tnt_default: normalizeWorkspace(parsed) };
    }
  } catch (error) {
    console.warn('[workspace] no se pudo leer workspace.json, se reinicia:', (error as Error).message);
  }
  return { tnt_default: emptyWorkspace() };
}

function normalizeTenantsStore(input: unknown): Record<string, Workspace> {
  const parsed = input && typeof input === 'object' ? (input as { tenants?: Record<string, Partial<Workspace>> }) : {};
  const map: Record<string, Workspace> = {};
  if (parsed.tenants && typeof parsed.tenants === 'object') {
    for (const [tenantId, data] of Object.entries(parsed.tenants)) {
      if (tenantId.trim()) map[tenantId] = normalizeWorkspace(data);
    }
  }
  if (Object.keys(map).length === 0) map.tnt_default = emptyWorkspace();
  return map;
}

let tenants: Record<string, Workspace> = load();

registerStore('workspace', {
  get: () => ({ tenants }),
  set: (data) => {
    tenants = normalizeTenantsStore(data);
  },
});

function tenantWorkspace(tenantId: string = currentTenantId()): Workspace {
  if (!tenants[tenantId]) tenants[tenantId] = emptyWorkspace();
  return tenants[tenantId];
}

function persist(): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = `${FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ tenants }, null, 2));
  fs.renameSync(tmp, FILE);
  saveRegistered('workspace');
}

const state = new Proxy({} as Workspace, {
  get(_target, prop, receiver) {
    return Reflect.get(tenantWorkspace(), prop, receiver);
  },
  set(_target, prop, value) {
    return Reflect.set(tenantWorkspace(), prop, value);
  },
  ownKeys() {
    return Reflect.ownKeys(tenantWorkspace());
  },
  getOwnPropertyDescriptor(_target, prop) {
    return Reflect.getOwnPropertyDescriptor(tenantWorkspace(), prop);
  },
});

function newId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(5).toString('hex')}`;
}

export function getWorkspace(tenantId?: string): Workspace {
  return tenantId ? tenantWorkspace(tenantId) : state;
}

/* ----------------------------- Listas ----------------------------- */

export function createList(input: { name?: unknown; description?: unknown }): Workspace {
  const name = String(input.name ?? '').trim();
  if (!name) throw new HttpError(422, 'El nombre de la lista es obligatorio');
  if (name.length > 80) throw new HttpError(422, 'El nombre de la lista es demasiado largo (máx. 80)');
  const now = new Date().toISOString();
  const list: ProspectList = {
    id: newId('lst'),
    name,
    description: String(input.description ?? '').trim().slice(0, 240),
    createdAt: now,
    updatedAt: now,
    items: [],
  };
  state.lists.push(list);
  persist();
  return state;
}

export function updateList(id: string, patch: { name?: unknown; description?: unknown }): Workspace {
  const list = state.lists.find((l) => l.id === id);
  if (!list) throw new HttpError(404, 'Lista no encontrada');
  if (patch.name !== undefined) {
    const name = String(patch.name).trim();
    if (!name) throw new HttpError(422, 'El nombre de la lista es obligatorio');
    list.name = name.slice(0, 80);
  }
  if (patch.description !== undefined) list.description = String(patch.description).trim().slice(0, 240);
  list.updatedAt = new Date().toISOString();
  persist();
  return state;
}

export function deleteList(id: string): Workspace {
  const before = state.lists.length;
  state.lists = state.lists.filter((l) => l.id !== id);
  if (state.lists.length === before) throw new HttpError(404, 'Lista no encontrada');
  persist();
  return state;
}

export function addListItems(id: string, codesInput: unknown): Workspace {
  const list = state.lists.find((l) => l.id === id);
  if (!list) throw new HttpError(404, 'Lista no encontrada');
  const codes = Array.isArray(codesInput) ? codesInput : [codesInput];
  const cleaned = [...new Set(codes.map((c) => String(c ?? '').trim()).filter(Boolean))].slice(0, 1000);
  if (!cleaned.length) throw new HttpError(422, 'Debes indicar al menos un código de entidad');
  const existing = new Set(list.items.map((i) => i.cod_sicm));
  const now = new Date().toISOString();
  let added = 0;
  for (const code of cleaned) {
    if (existing.has(code)) continue;
    existing.add(code);
    list.items.push({ cod_sicm: code, stage: 'nuevo', note: '', addedAt: now });
    added++;
  }
  if (added > 0) {
    list.updatedAt = now;
    persist();
  }
  return state;
}

export function updateListItem(listId: string, cod: string, patch: { stage?: unknown; note?: unknown }): Workspace {
  const list = state.lists.find((l) => l.id === listId);
  if (!list) throw new HttpError(404, 'Lista no encontrada');
  const item = list.items.find((i) => i.cod_sicm === cod);
  if (!item) throw new HttpError(404, 'La entidad no está en la lista');
  if (patch.stage !== undefined) {
    if (!STAGES.includes(patch.stage as Stage)) throw new HttpError(422, 'Etapa inválida');
    item.stage = patch.stage as Stage;
  }
  if (patch.note !== undefined) item.note = String(patch.note).slice(0, 2000);
  list.updatedAt = new Date().toISOString();
  persist();
  return state;
}

export function removeListItem(listId: string, cod: string): Workspace {
  const list = state.lists.find((l) => l.id === listId);
  if (!list) throw new HttpError(404, 'Lista no encontrada');
  const before = list.items.length;
  list.items = list.items.filter((i) => i.cod_sicm !== cod);
  if (list.items.length === before) throw new HttpError(404, 'La entidad no está en la lista');
  list.updatedAt = new Date().toISOString();
  persist();
  return state;
}

/* --------------------------- Watchlist --------------------------- */

export function addWatch(codesInput: unknown): Workspace {
  const codes = Array.isArray(codesInput) ? codesInput : [codesInput];
  const cleaned = [...new Set(codes.map((c) => String(c ?? '').trim()).filter(Boolean))].slice(0, 500);
  if (!cleaned.length) throw new HttpError(422, 'Debes indicar al menos un código de entidad');
  const existing = new Set(state.watchlist.map((w) => w.cod_sicm));
  const now = new Date().toISOString();
  for (const code of cleaned) {
    if (existing.has(code)) continue;
    existing.add(code);
    state.watchlist.push({ cod_sicm: code, addedAt: now });
  }
  persist();
  return state;
}

export function removeWatch(cod: string): Workspace {
  const before = state.watchlist.length;
  state.watchlist = state.watchlist.filter((w) => w.cod_sicm !== cod);
  if (state.watchlist.length === before) throw new HttpError(404, 'La entidad no está en la watchlist');
  state.rules = state.rules.map((r) => (r.cod_sicm === cod ? { ...r, cod_sicm: null } : r));
  persist();
  return state;
}

/* ----------------------------- Reglas ---------------------------- */

const ROLES: Array<'ORIGEN' | 'DESTINO'> = ['ORIGEN', 'DESTINO'];
const SEVERITIES: Array<'alta' | 'media' | 'baja'> = ['alta', 'media', 'baja'];

function defaultRuleName(type: RuleType): string {
  switch (type) {
    case 'score_below':
      return 'Score por debajo del umbral';
    case 'score_above':
      return 'Score por encima del umbral';
    case 'units_drop_pct':
      return 'Caída de unidades';
    case 'no_activity':
      return 'Baja actividad';
    case 'tier_in':
      return 'Tier objetivo';
  }
}

function sanitizeRule(input: Partial<AlertRule>, existing?: AlertRule): AlertRule {
  const type = (input.type ?? existing?.type ?? 'score_below') as RuleType;
  if (!RULE_TYPES.includes(type)) throw new HttpError(422, 'Tipo de regla inválido');
  const role = (input.role ?? existing?.role ?? 'ORIGEN') as 'ORIGEN' | 'DESTINO';
  if (!ROLES.includes(role)) throw new HttpError(422, 'Rol inválido');
  const severity = (input.severity ?? existing?.severity ?? 'media') as 'alta' | 'media' | 'baja';
  if (!SEVERITIES.includes(severity)) throw new HttpError(422, 'Severidad inválida');

  const needsThreshold = type === 'score_below' || type === 'score_above' || type === 'units_drop_pct' || type === 'no_activity';
  let threshold: number | null = null;
  if (needsThreshold) {
    const raw = input.threshold ?? existing?.threshold ?? (type === 'no_activity' ? 2 : type === 'units_drop_pct' ? 30 : 50);
    threshold = Number(raw);
    if (!Number.isFinite(threshold)) throw new HttpError(422, 'El umbral debe ser numérico');
    if (type === 'score_below' || type === 'score_above') {
      if (threshold < 0 || threshold > 100) throw new HttpError(422, 'El score debe estar entre 0 y 100');
    } else if (type === 'units_drop_pct') {
      if (threshold <= 0 || threshold > 100) throw new HttpError(422, 'La caída debe estar entre 1 y 100 (%)');
    } else if (type === 'no_activity') {
      if (threshold < 0 || threshold > 24) throw new HttpError(422, 'Los meses deben estar entre 0 y 24');
    }
  }

  let tiers: string[] = [];
  if (type === 'tier_in') {
    const rawTiers = input.tiers ?? existing?.tiers ?? [];
    tiers = (Array.isArray(rawTiers) ? rawTiers : [rawTiers]).map((t) => String(t).trim().toUpperCase()).filter((t) => TIERS.includes(t as (typeof TIERS)[number]));
    tiers = [...new Set(tiers)];
    if (!tiers.length) throw new HttpError(422, 'Selecciona al menos un tier');
  }

  const rawName = String(input.name ?? existing?.name ?? '').trim();
  const name = (rawName || defaultRuleName(type)).slice(0, 100);
  const cod = input.cod_sicm !== undefined ? input.cod_sicm : existing?.cod_sicm ?? null;
  const cod_sicm = cod === null || cod === '' ? null : String(cod).trim();

  return {
    id: existing?.id ?? newId('rule'),
    name,
    type,
    role,
    threshold,
    tiers,
    cod_sicm,
    severity,
    enabled: input.enabled !== undefined ? Boolean(input.enabled) : existing?.enabled ?? true,
    createdAt: existing?.createdAt ?? new Date().toISOString(),
  };
}

export function createRule(input: Partial<AlertRule>): Workspace {
  const rule = sanitizeRule(input);
  state.rules.push(rule);
  persist();
  return state;
}

export function updateRule(id: string, patch: Partial<AlertRule>): Workspace {
  const idx = state.rules.findIndex((r) => r.id === id);
  if (idx === -1) throw new HttpError(404, 'Regla no encontrada');
  state.rules[idx] = sanitizeRule(patch, state.rules[idx]);
  persist();
  return state;
}

export function deleteRule(id: string): Workspace {
  const before = state.rules.length;
  state.rules = state.rules.filter((r) => r.id !== id);
  if (state.rules.length === before) throw new HttpError(404, 'Regla no encontrada');
  persist();
  return state;
}

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}
