import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DATA_DIR, lookupCodesSync } from './catalog.js';
import { HttpError } from './workspace.js';
import { DEFAULT_TENANT_ID } from './tenants.js';
import { registerStore, saveRegistered } from './persistence.js';
import { getConnector } from './connectors/index.js';
import { decryptSecrets, encryptSecrets } from './secrets.js';
import type { ConnectorId, ConnectorTestResult } from './connectors/types.js';

/* ------------------------------------------------------------------ */
/* Capa de integración ERP (contrato normalizado + snapshot local)      */
/* ------------------------------------------------------------------ */

export interface ErpAccount {
  codigo: string;
  nombre: string;
  cod_entidad: string | null;
  rif: string | null;
  estado: string;
  ciudad: string;
  zona: string;
  telefono: string | null;
  email: string | null;
  vendedor_id: string;
  vendedor_nombre: string;
  credito_limite_usd: number;
  activo: boolean;
}

export interface ErpProduct {
  sku: string;
  nombre: string;
  categoria: string;
  laboratorio: string;
  presentacion: string;
  precio_usd: number;
  costo_usd: number | null;
  stock_minimo: number;
}

export interface ErpOrderLine {
  sku: string;
  producto: string;
  cantidad: number;
  precio_unitario_usd: number;
  total_usd: number;
}

export interface ErpOrder {
  id: string;
  numero: string;
  codigo_cliente: string;
  cliente_nombre: string;
  fecha: string;
  estado: string;
  vendedor_id: string;
  vendedor_nombre: string;
  lineas: ErpOrderLine[];
  total_usd: number;
  moneda: string;
  tasa: number | null;
  notas: string;
}

export interface ErpReceivable {
  id: string;
  codigo_cliente: string;
  cliente_nombre: string;
  numero_factura: string;
  fecha_emision: string;
  fecha_vencimiento: string;
  monto_usd: number;
  abonado_usd: number;
  saldo_usd: number;
  vendedor_id: string;
  vendedor_nombre: string;
}

export interface ErpPayment {
  id: string;
  codigo_cliente: string;
  cliente_nombre: string;
  fecha: string;
  monto_usd: number;
  monto_ves: number | null;
  tasa: number | null;
  metodo: string;
  factura_id: string | null;
  referencia: string;
}

export interface ErpInventoryLot {
  sku: string;
  producto: string;
  lote: string;
  cantidad: number;
  reservado: number;
  fecha_vencimiento: string | null;
  almacen: string;
  costo_unitario_usd: number | null;
  stock_minimo: number | null;
}

export interface ErpSnapshot {
  version: string;
  generado_en: string;
  origen: string;
  cuentas: ErpAccount[];
  productos: ErpProduct[];
  pedidos: ErpOrder[];
  cuentas_por_cobrar: ErpReceivable[];
  cobros: ErpPayment[];
  inventario: ErpInventoryLot[];
}

export interface ErpSettings {
  originCode: string;
  originName: string;
  source: 'demo' | 'erp';
  snapshotVersion: string;
  lastSyncAt: string | null;
  lastSyncStatus: 'demo' | 'ok' | 'error';
  lastSyncMessage: string;
  integrationKeyHash: string | null;
  integrationKeyPreview: string | null;
  integrationKeyCreatedAt: string | null;
  updatedAt: string;
}

export interface ErpConnectionPublic {
  connector: ConnectorId;
  publicConfig: Record<string, string | boolean>;
  hasSecrets: boolean;
  secretFieldsConfigured: string[];
  configured: boolean;
  missingFields: string[];
  lastTestAt: string | null;
  lastTestStatus: 'ok' | 'error' | null;
  lastTestMessage: string;
  lastSyncAt: string | null;
  lastSyncStatus: 'ok' | 'error' | null;
  lastSyncMessage: string;
  lastSyncCounts: Record<string, number> | null;
  lastSyncWarnings: string[];
  updatedAt: string;
  updatedBy: string | null;
}

interface ErpConnectionStored extends ErpConnectionPublic {
  secretsEncrypted: string | null;
}

export interface TenantErpState {
  settings: ErpSettings;
  snapshot: ErpSnapshot | null;
  connections: Partial<Record<ConnectorId, ErpConnectionStored>>;
}

interface ErpStore {
  tenants: Record<string, TenantErpState>;
}

export const ERP_FILE = path.join(DATA_DIR, 'erp.json');
export const ERP_DEFAULT_ORIGIN = '32330';

const LIMITS = {
  cuentas: 5000,
  productos: 3000,
  pedidos: 8000,
  cuentas_por_cobrar: 15000,
  cobros: 15000,
  inventario: 10000,
};

/* ------------------------------------------------------------------ */
/* Persistencia                                                         */
/* ------------------------------------------------------------------ */

function nowIso(): string {
  return new Date().toISOString();
}

function defaultSettings(): ErpSettings {
  return {
    originCode: ERP_DEFAULT_ORIGIN,
    originName: 'DROGUERIA VITALCLINIC C.A.',
    source: 'demo',
    snapshotVersion: 'demo-1',
    lastSyncAt: null,
    lastSyncStatus: 'demo',
    lastSyncMessage: 'Datos de demostración locales. Conecta tu ERP para reemplazarlos.',
    integrationKeyHash: null,
    integrationKeyPreview: null,
    integrationKeyCreatedAt: null,
    updatedAt: nowIso(),
  };
}

function freshConnection(connector: ConnectorId): ErpConnectionStored {
  const now = nowIso();
  return {
    connector,
    publicConfig: {},
    secretsEncrypted: null,
    hasSecrets: false,
    secretFieldsConfigured: [],
    configured: false,
    missingFields: [],
    lastTestAt: null,
    lastTestStatus: null,
    lastTestMessage: '',
    lastSyncAt: null,
    lastSyncStatus: null,
    lastSyncMessage: '',
    lastSyncCounts: null,
    lastSyncWarnings: [],
    updatedAt: now,
    updatedBy: null,
  };
}

function freshTenantState(): TenantErpState {
  return {
    settings: defaultSettings(),
    snapshot: buildDemoSnapshot(),
    connections: {},
  };
}

function normalizeTenantState(raw: unknown): TenantErpState {
  const source = raw && typeof raw === 'object' ? (raw as Partial<TenantErpState>) : {};
  const settings = { ...defaultSettings(), ...(source.settings ?? {}) };
  const snapshot =
    source.snapshot && Array.isArray(source.snapshot.cuentas) ? source.snapshot : buildDemoSnapshot();
  const connections: Partial<Record<ConnectorId, ErpConnectionStored>> = {};
  if (source.connections && typeof source.connections === 'object') {
    for (const [id, value] of Object.entries(source.connections)) {
      const connector = getConnector(id);
      if (!connector || !value || typeof value !== 'object') continue;
      const rawConn = value as Partial<ErpConnectionStored>;
      const publicConfig: Record<string, string | boolean> = {};
      if (rawConn.publicConfig && typeof rawConn.publicConfig === 'object') {
        for (const field of connector.def.fields) {
          if (field.secret) continue;
          const val = rawConn.publicConfig[field.key];
          if (typeof val === 'string' || typeof val === 'boolean') publicConfig[field.key] = val;
        }
      }
      connections[connector.def.id] = {
        ...freshConnection(connector.def.id),
        ...rawConn,
        connector: connector.def.id,
        publicConfig,
        lastSyncCounts: rawConn.lastSyncCounts ?? null,
        lastSyncWarnings: Array.isArray(rawConn.lastSyncWarnings) ? rawConn.lastSyncWarnings : [],
      };
    }
  }
  return { settings, snapshot, connections };
}

function loadStore(): ErpStore {
  try {
    if (fs.existsSync(ERP_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(ERP_FILE, 'utf8')) as Record<string, unknown>;
      if (parsed && parsed.tenants && typeof parsed.tenants === 'object') {
        const tenants: Record<string, TenantErpState> = {};
        for (const [tenantId, raw] of Object.entries(parsed.tenants as Record<string, unknown>)) {
          if (!tenantId?.trim()) continue;
          tenants[tenantId] = normalizeTenantState(raw);
        }
        if (!tenants[DEFAULT_TENANT_ID]) tenants[DEFAULT_TENANT_ID] = freshTenantState();
        return { tenants };
      }
      // Migración desde el modelo anterior de un solo tenant:
      if (parsed.settings && parsed.snapshot && Array.isArray((parsed.snapshot as ErpSnapshot).cuentas)) {
        return {
          tenants: {
            [DEFAULT_TENANT_ID]: normalizeTenantState({ settings: parsed.settings, snapshot: parsed.snapshot }),
          },
        };
      }
    }
  } catch (error) {
    console.warn('[erp] no se pudo leer erp.json, se regenera:', (error as Error).message);
  }
  return { tenants: { [DEFAULT_TENANT_ID]: freshTenantState() } };
}

let store: ErpStore;

function persist(): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = `${ERP_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(store));
  fs.renameSync(tmp, ERP_FILE);
  saveRegistered('erp');
}

function tenantState(tenantId: string = DEFAULT_TENANT_ID): TenantErpState {
  const key = tenantId?.trim() || DEFAULT_TENANT_ID;
  let state = store.tenants[key];
  if (!state) {
    state = freshTenantState();
    store.tenants[key] = state;
    persist();
  }
  return state;
}

/* ------------------------------------------------------------------ */
/* Utilidades y snapshot de demostración                                */
/* ------------------------------------------------------------------ */

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function dayKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function caracasToday(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Caracas',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function addDays(day: string, days: number): string {
  const ts = Date.parse(`${day}T00:00:00Z`);
  return new Date(ts + days * 86_400_000).toISOString().slice(0, 10);
}

function daysAgo(days: number): string {
  return dayKey(new Date(Date.now() - days * 86_400_000));
}

function clampDay(value: unknown, label: string): string {
  const raw = typeof value === 'string' ? value.trim().slice(0, 10) : '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw) || !Number.isFinite(Date.parse(`${raw}T00:00:00Z`))) {
    throw new HttpError(422, `${label}: fecha inválida (usa AAAA-MM-DD).`);
  }
  return raw;
}

function makeRng(seed: number): () => number {
  let state = seed >>> 0 || 1;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4_294_967_296;
  };
}

function hashText(text: string): number {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

const DEMO_SELLERS = [
  { id: 'erp_vendedor_1', nombre: 'Diego Pérez' },
  { id: 'erp_vendedor_2', nombre: 'Valentina Ríos' },
  { id: 'erp_vendedor_3', nombre: 'Jesús Marcano' },
];

store = loadStore();

function normalizeStoredErpStore(input: unknown): ErpStore {
  const parsed = input && typeof input === 'object' ? (input as { tenants?: Record<string, unknown> }) : {};
  const tenants: Record<string, TenantErpState> = {};
  if (parsed.tenants && typeof parsed.tenants === 'object') {
    for (const [tenantId, raw] of Object.entries(parsed.tenants)) {
      if (tenantId?.trim()) tenants[tenantId] = normalizeTenantState(raw);
    }
  }
  if (!tenants[DEFAULT_TENANT_ID]) tenants[DEFAULT_TENANT_ID] = freshTenantState();
  return { tenants };
}

registerStore('erp', {
  get: () => store,
  set: (data) => {
    store = normalizeStoredErpStore(data);
  },
});

function demoAccounts(): Array<{
  cod_entidad: string;
  nombre: string;
  estado: string;
  ciudad: string;
  seller: number;
}> {
  return [
    { cod_entidad: '22439', nombre: 'SERVOFARMA C.A. (ZONA INDUSTRIAL)', estado: 'Carabobo', ciudad: 'Valencia', seller: 0 },
    { cod_entidad: '6762', nombre: 'FARMA DON ORIENTE, C.A', estado: 'Monagas', ciudad: 'Maturín', seller: 0 },
    { cod_entidad: '53191', nombre: 'FARMAPAZ LAS COCUIZAS, C.A (SUCURSAL 04)', estado: 'Monagas', ciudad: 'Maturín', seller: 1 },
    { cod_entidad: '36164', nombre: 'FARMATUYA, C.A.', estado: 'Miranda', ciudad: 'Caracas', seller: 2 },
    { cod_entidad: '48333', nombre: 'GRUPO SUPERFARMA C.A', estado: 'Anzoátegui', ciudad: 'Barcelona', seller: 1 },
    { cod_entidad: '6905', nombre: 'FARMACIA MULTIAHORRO, C.A', estado: 'Anzoátegui', ciudad: 'Barcelona', seller: 1 },
    { cod_entidad: '56409', nombre: 'FARMACIA SANTA BÁRBARA 22, C.A', estado: 'Delta Amacuro', ciudad: 'Tucupita', seller: 2 },
    { cod_entidad: '46921', nombre: 'FARMACIA VIDA Y SALUD CARÚPANO, C.A', estado: 'Sucre', ciudad: 'Carúpano', seller: 2 },
    { cod_entidad: '51405', nombre: 'FARMA AMIGA J & V C.A', estado: 'Bolívar', ciudad: 'Ciudad Bolívar', seller: 0 },
    { cod_entidad: '6073', nombre: 'PLANSUAREZ, C.A.', estado: 'Miranda', ciudad: 'Los Teques', seller: 2 },
    { cod_entidad: '7715', nombre: 'FARMACIA ZAMORA C.A', estado: 'Miranda', ciudad: 'Caracas', seller: 1 },
    { cod_entidad: '16330', nombre: 'FARMA TINA C.A.', estado: 'Monagas', ciudad: 'Maturín', seller: 0 },
    { cod_entidad: '7252', nombre: 'FARMACIA LUZ, C.A', estado: 'Monagas', ciudad: 'Maturín', seller: 1 },
    { cod_entidad: '5771', nombre: 'MEGAFARMA, C.A', estado: 'Monagas', ciudad: 'Maturín', seller: 0 },
    { cod_entidad: '3688', nombre: 'FARMACIA ORTOPÉDICA C.A.', estado: 'Anzoátegui', ciudad: 'Barcelona', seller: 1 },
    { cod_entidad: '943', nombre: 'FARMACIA TARI-TARI, F.P.', estado: 'Nueva Esparta', ciudad: 'Porlamar', seller: 2 },
  ];
}

function demoProducts(): ErpProduct[] {
  return [
    { sku: 'MED-001', nombre: 'Diclofenac potásico 50 mg x 10 tab', categoria: 'Analgésicos', laboratorio: 'Drotafarma', presentacion: 'Caja x 10', precio_usd: 2.8, costo_usd: 1.85, stock_minimo: 60 },
    { sku: 'MED-002', nombre: 'Ibuprofeno 800 mg x 10 tab', categoria: 'Analgésicos', laboratorio: 'Drotafarma', presentacion: 'Caja x 10', precio_usd: 3.1, costo_usd: 2.05, stock_minimo: 60 },
    { sku: 'MED-003', nombre: 'Amoxicilina 500 mg x 12 cap', categoria: 'Antibióticos', laboratorio: 'Genfar', presentacion: 'Caja x 12', precio_usd: 4.2, costo_usd: 2.85, stock_minimo: 50 },
    { sku: 'MED-004', nombre: 'Cetirizina 10 mg x 10 tab', categoria: 'Antialérgicos', laboratorio: 'Drotafarma', presentacion: 'Caja x 10', precio_usd: 2.1, costo_usd: 1.35, stock_minimo: 50 },
    { sku: 'MED-005', nombre: 'Omeprazol 20 mg x 10 cap', categoria: 'Digestivos', laboratorio: 'Drotafarma', presentacion: 'Caja x 10', precio_usd: 3.4, costo_usd: 2.2, stock_minimo: 60 },
    { sku: 'MED-006', nombre: 'Acetaminofén 650 mg x 10 tab', categoria: 'Analgésicos', laboratorio: 'Elter', presentacion: 'Caja x 10', precio_usd: 2.6, costo_usd: 1.7, stock_minimo: 60 },
    { sku: 'MED-007', nombre: 'Losartán 50 mg x 30 tab', categoria: 'Cardiovascular', laboratorio: 'La Sante', presentacion: 'Frasco x 30', precio_usd: 4.9, costo_usd: 3.3, stock_minimo: 40 },
    { sku: 'MED-008', nombre: 'Metformina 850 mg x 30 tab', categoria: 'Diabetes', laboratorio: 'La Sante', presentacion: 'Frasco x 30', precio_usd: 5.2, costo_usd: 3.55, stock_minimo: 40 },
    { sku: 'MED-009', nombre: 'Salbutamol inhalador 100 mcg', categoria: 'Respiratorio', laboratorio: 'GSK', presentacion: 'Inhalador', precio_usd: 7.8, costo_usd: 5.4, stock_minimo: 24 },
    { sku: 'MED-010', nombre: 'Suero oral 500 ml', categoria: 'Consumo masivo', laboratorio: 'Electrolit', presentacion: 'Botella 500 ml', precio_usd: 1.9, costo_usd: 1.15, stock_minimo: 80 },
    { sku: 'MED-011', nombre: 'Vitamina C 500 mg x 10 tab', categoria: 'Vitaminas', laboratorio: 'Genfar', presentacion: 'Caja x 10', precio_usd: 2.2, costo_usd: 1.4, stock_minimo: 50 },
    { sku: 'MED-012', nombre: 'Jeringa 5 ml x 100 und', categoria: 'Insumos', laboratorio: 'Terumo', presentacion: 'Caja x 100', precio_usd: 9.5, costo_usd: 6.6, stock_minimo: 30 },
  ];
}

export function buildDemoSnapshot(): ErpSnapshot {
  const today = caracasToday();
  const products = demoProducts();
  const accountsDef = demoAccounts();
  const cuentas: ErpAccount[] = accountsDef.map((item, index) => {
    const seller = DEMO_SELLERS[item.seller];
    const r = makeRng(hashText(`account-${item.cod_entidad}`));
    return {
      codigo: `CLI-${String(index + 1).padStart(3, '0')}`,
      nombre: item.nombre,
      cod_entidad: item.cod_entidad,
      rif: `J-${30000000 + hashText(item.cod_entidad) % 9999999}-${index % 9}`,
      estado: item.estado,
      ciudad: item.ciudad,
      zona: `${item.estado} / ${item.ciudad}`,
      telefono: `0414-${String(1000000 + Math.floor(r() * 8999999)).slice(0, 7)}`,
      email: `compras@farmacia${index + 1}.com.ve`,
      vendedor_id: seller.id,
      vendedor_nombre: seller.nombre,
      credito_limite_usd: [1200, 1800, 2500, 1500, 3000][index % 5],
      activo: true,
    };
  });

  const pedidos: ErpOrder[] = [];
  const cuentas_por_cobrar: ErpReceivable[] = [];
  const cobros: ErpPayment[] = [];
  const dormant = new Set([5, 11, 13, 15]);
  let orderSeq = 0;
  let invoiceSeq = 0;
  let paymentSeq = 0;

  cuentas.forEach((account, accountIndex) => {
    const r = makeRng(hashText(`orders-${account.codigo}`));
    const isDormant = dormant.has(accountIndex);
    const count = isDormant ? 3 : 4 + Math.floor(r() * 2);
    for (let k = 0; k < count; k += 1) {
      const offset = isDormant
        ? 34 + k * 11 + Math.floor(r() * 5)
        : k === 0
          ? 1 + Math.floor(r() * 5)
          : 8 + k * 11 + Math.floor(r() * 5);
      const fecha = Math.max(0, offset) <= 95 ? daysAgo(offset) : daysAgo(95);
      const lineCount = 1 + Math.floor(r() * 4);
      const used = new Set<number>();
      const lineas: ErpOrderLine[] = [];
      for (let l = 0; l < lineCount; l += 1) {
        let productIndex = Math.floor(r() * products.length);
        let guard = 0;
        while (used.has(productIndex) && guard < products.length) {
          productIndex = (productIndex + 1) % products.length;
          guard += 1;
        }
        used.add(productIndex);
        const product = products[productIndex];
        const baseQty = product.sku === 'MED-012' ? 2 + Math.floor(r() * 7) : product.sku === 'MED-009' ? 2 + Math.floor(r() * 8) : 6 + Math.floor(r() * 38);
        const cantidad = Math.max(1, baseQty);
        const total = round2(cantidad * product.precio_usd);
        lineas.push({
          sku: product.sku,
          producto: product.nombre,
          cantidad,
          precio_unitario_usd: product.precio_usd,
          total_usd: total,
        });
      }
      const totalUsd = round2(lineas.reduce((sum, line) => sum + line.total_usd, 0));
      let estado: string;
      if (accountIndex === 9 && k === count - 1) estado = 'anulado';
      else if (offset <= 3) estado = r() < 0.55 ? 'pendiente' : 'despachado';
      else if (offset <= 10) estado = r() < 0.5 ? 'despachado' : 'facturado';
      else estado = r() < 0.78 ? 'facturado' : 'entregado';
      orderSeq += 1;
      const orderId = `PED-${String(orderSeq).padStart(5, '0')}`;
      const order: ErpOrder = {
        id: orderId,
        numero: orderId,
        codigo_cliente: account.codigo,
        cliente_nombre: account.nombre,
        fecha,
        estado,
        vendedor_id: account.vendedor_id,
        vendedor_nombre: account.vendedor_nombre,
        lineas,
        total_usd: totalUsd,
        moneda: 'USD',
        tasa: null,
        notas: '',
      };
      pedidos.push(order);

      if (estado !== 'facturado' && estado !== 'entregado') continue;
      invoiceSeq += 1;
      const invoiceId = `FAC-${String(invoiceSeq).padStart(5, '0')}`;
      const dueDays = [15, 30, 15, 30, 7][accountIndex % 5];
      const vencimiento = addDays(fecha, dueDays);
      const roll = r();
      let abonado = 0;
      if (roll < 0.4) abonado = totalUsd;
      else if (roll < 0.7) abonado = round2(totalUsd * (0.25 + r() * 0.5));
      const saldo = round2(Math.max(0, totalUsd - abonado));
      cuentas_por_cobrar.push({
        id: `${invoiceId}-CxC`,
        codigo_cliente: account.codigo,
        cliente_nombre: account.nombre,
        numero_factura: invoiceId,
        fecha_emision: fecha,
        fecha_vencimiento: vencimiento,
        monto_usd: totalUsd,
        abonado_usd: abonado,
        saldo_usd: saldo,
        vendedor_id: account.vendedor_id,
        vendedor_nombre: account.vendedor_nombre,
      });
      if (abonado > 0) {
        paymentSeq += 1;
        const payOffset = Math.min(offset, Math.max(0, Math.floor(r() * Math.min(dueDays + 6, Math.max(1, offset)))));
        const payDate = addDays(fecha, payOffset) > today ? today : addDays(fecha, payOffset);
        const methodRoll = r();
        const metodo = methodRoll < 0.35 ? 'Pago Móvil' : methodRoll < 0.6 ? 'Transferencia Bs' : methodRoll < 0.8 ? 'Efectivo USD' : 'Mixto';
        cobros.push({
          id: `PAG-${String(paymentSeq).padStart(5, '0')}`,
          codigo_cliente: account.codigo,
          cliente_nombre: account.nombre,
          fecha: payDate,
          monto_usd: abonado,
          monto_ves: metodo === 'Pago Móvil' || metodo === 'Transferencia Bs' ? round2(abonado * 38.5) : null,
          tasa: metodo === 'Pago Móvil' || metodo === 'Transferencia Bs' ? 38.5 : null,
          metodo,
          factura_id: invoiceId,
          referencia: `REF-${100000 + paymentSeq}`,
        });
      }
    }
  });

  const inventario: ErpInventoryLot[] = [];
  const expiryByProduct = [420, 300, 520, 260, 35, 240, 410, 28, 310, 180, 460, 90];
  products.forEach((product, index) => {
    const r = makeRng(hashText(`stock-${product.sku}`));
    const lowStock = [4, 7, 11].includes(index);
    const firstQty = lowStock ? (index === 7 ? 12 : 18) : Math.max(product.stock_minimo + 20, Math.round(product.stock_minimo * (1.5 + r())));
    inventario.push({
      sku: product.sku,
      producto: product.nombre,
      lote: `L-${String(index + 1).padStart(2, '0')}A`,
      cantidad: firstQty,
      reservado: Math.min(firstQty - 2, Math.floor(r() * 10)),
      fecha_vencimiento: addDays(today, expiryByProduct[index] ?? 365),
      almacen: 'Almacén principal',
      costo_unitario_usd: product.costo_usd,
      stock_minimo: product.stock_minimo,
    });
    if (!lowStock && index % 3 === 0) {
      const extra = Math.round(product.stock_minimo * (0.8 + r() * 0.8));
      inventario.push({
        sku: product.sku,
        producto: product.nombre,
        lote: `L-${String(index + 1).padStart(2, '0')}B`,
        cantidad: extra,
        reservado: Math.floor(r() * 6),
        fecha_vencimiento: addDays(today, (expiryByProduct[index] ?? 365) + 180),
        almacen: 'Almacén principal',
        costo_unitario_usd: product.costo_usd,
        stock_minimo: null,
      });
    }
  });

  return {
    version: 'demo-1',
    generado_en: nowIso(),
    origen: 'demo',
    cuentas,
    productos: products,
    pedidos,
    cuentas_por_cobrar,
    cobros,
    inventario,
  };
}

/* ------------------------------------------------------------------ */
/* Normalización de payloads externos (integración flexible)            */
/* ------------------------------------------------------------------ */

function str(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value).trim();
}

function num(value: unknown): number {
  if (value === null || value === undefined || value === '') return 0;
  const parsed = Number(String(value).replace(',', '.'));
  return Number.isFinite(parsed) ? parsed : 0;
}

function optNum(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(String(value).replace(',', '.'));
  return Number.isFinite(parsed) ? parsed : null;
}

function pick(record: Record<string, unknown>, keys: string[]): unknown {
  for (const key of keys) {
    if (record[key] !== undefined && record[key] !== null && record[key] !== '') return record[key];
  }
  return undefined;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function arrayFrom(raw: Record<string, unknown>, keys: string[], label: string): unknown[] {
  const value = pick(raw, keys);
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new HttpError(422, `${label}: se esperaba un arreglo.`);
  return value;
}

function normalizeDate(value: unknown, label: string): string {
  const raw = str(value);
  if (!raw) throw new HttpError(422, `${label}: fecha obligatoria.`);
  return clampDay(raw, label);
}

function optionalDate(value: unknown): string | null {
  const raw = str(value);
  if (!raw) return null;
  try {
    return clampDay(raw, 'fecha');
  } catch {
    return null;
  }
}

export function normalizeSnapshot(rawInput: unknown): { snapshot: ErpSnapshot; counts: Record<string, number> } {
  const raw = asRecord(rawInput);
  if (!Object.keys(raw).length) throw new HttpError(422, 'El snapshot ERP está vacío o no es un objeto JSON.');

  const cuentasRaw = arrayFrom(raw, ['cuentas', 'accounts', 'clientes'], 'cuentas');
  const productosRaw = arrayFrom(raw, ['productos', 'products'], 'productos');
  const pedidosRaw = arrayFrom(raw, ['pedidos', 'orders', 'facturas'], 'pedidos');
  const cxcRaw = arrayFrom(raw, ['cuentas_por_cobrar', 'receivables', 'cxc'], 'cuentas_por_cobrar');
  const cobrosRaw = arrayFrom(raw, ['cobros', 'payments', 'pagos'], 'cobros');
  const inventarioRaw = arrayFrom(raw, ['inventario', 'inventory', 'lotes'], 'inventario');

  if (!cuentasRaw.length) throw new HttpError(422, 'El snapshot debe incluir al menos una cuenta (farmacias/clientes) en "cuentas".');
  if (!productosRaw.length) throw new HttpError(422, 'El snapshot debe incluir al menos un producto en "productos".');
  if (!pedidosRaw.length) throw new HttpError(422, 'El snapshot debe incluir al menos un pedido en "pedidos".');

  const checkLimit = (items: unknown[], max: number, label: string) => {
    if (items.length > max) throw new HttpError(422, `${label}: máximo ${max} registros por snapshot.`);
  };
  checkLimit(cuentasRaw, LIMITS.cuentas, 'cuentas');
  checkLimit(productosRaw, LIMITS.productos, 'productos');
  checkLimit(pedidosRaw, LIMITS.pedidos, 'pedidos');
  checkLimit(cxcRaw, LIMITS.cuentas_por_cobrar, 'cuentas_por_cobrar');
  checkLimit(cobrosRaw, LIMITS.cobros, 'cobros');
  checkLimit(inventarioRaw, LIMITS.inventario, 'inventario');

  const cuentas: ErpAccount[] = cuentasRaw.map((entry, index) => {
    const record = asRecord(entry);
    const codigo = str(pick(record, ['codigo', 'id', 'cod_cliente', 'codigo_cliente', 'clientId', 'rif'])) || `CLI-${index + 1}`;
    const nombre = str(pick(record, ['nombre', 'razon_social', 'name', 'cliente'])) || `Cliente ${codigo}`;
    const codEntidadRaw = str(pick(record, ['cod_entidad', 'cod_sicm', 'entityCode']));
    const estado = str(pick(record, ['estado', 'state'])) || '';
    const ciudad = str(pick(record, ['ciudad', 'city'])) || '';
    const zona = str(pick(record, ['zona', 'zone', 'municipio'])) || [estado, ciudad].filter(Boolean).join(' / ');
    const vendedorRaw = pick(record, ['vendedor', 'seller']);
    const vendedorRecord = asRecord(vendedorRaw);
    const vendedorId =
      str(pick(record, ['vendedor_id', 'sellerId', 'seller_id'])) ||
      str(pick(vendedorRecord, ['id', 'codigo'])) ||
      (typeof vendedorRaw === 'string' && vendedorRaw.trim() ? `seller_${vendedorRaw.trim().toLowerCase().replace(/\s+/g, '_')}` : '') ||
      'sin_asignar';
    const vendedorNombre =
      str(pick(record, ['vendedor_nombre', 'sellerName', 'seller_name'])) ||
      str(pick(vendedorRecord, ['nombre', 'name'])) ||
      (typeof vendedorRaw === 'string' ? vendedorRaw.trim() : '') ||
      (vendedorId === 'sin_asignar' ? 'Sin vendedor' : vendedorId);
    return {
      codigo,
      nombre,
      cod_entidad: codEntidadRaw || null,
      rif: str(pick(record, ['rif', 'RIF'])) || null,
      estado,
      ciudad,
      zona,
      telefono: str(pick(record, ['telefono', 'phone'])) || null,
      email: str(pick(record, ['email', 'correo'])) || null,
      vendedor_id: vendedorId,
      vendedor_nombre: vendedorNombre,
      credito_limite_usd: Math.max(0, num(pick(record, ['credito_limite_usd', 'creditLimit', 'limite_credito']))),
      activo: pick(record, ['activo', 'active']) === false ? false : true,
    };
  });
  const accountCodes = new Set(cuentas.map((account) => account.codigo));
  if (accountCodes.size !== cuentas.length) throw new HttpError(422, 'cuentas: los códigos de cliente deben ser únicos.');

  const productos: ErpProduct[] = productosRaw.map((entry, index) => {
    const record = asRecord(entry);
    const sku = str(pick(record, ['sku', 'codigo', 'id', 'cod_producto'])) || `SKU-${index + 1}`;
    return {
      sku,
      nombre: str(pick(record, ['nombre', 'name', 'producto', 'descripcion'])) || `Producto ${sku}`,
      categoria: str(pick(record, ['categoria', 'category', 'grupo'])) || 'General',
      laboratorio: str(pick(record, ['laboratorio', 'lab', 'marca', 'proveedor'])) || '',
      presentacion: str(pick(record, ['presentacion', 'presentation', 'unidad'])) || '',
      precio_usd: Math.max(0, num(pick(record, ['precio_usd', 'precio', 'price', 'precio_venta_usd']))),
      costo_usd: optNum(pick(record, ['costo_usd', 'costo', 'cost'])) ?? null,
      stock_minimo: Math.max(0, Math.round(num(pick(record, ['stock_minimo', 'minimo', 'minStock'])))),
    };
  });
  const productMap = new Map(productos.map((product) => [product.sku, product]));

  const pedidos: ErpOrder[] = pedidosRaw.map((entry, index) => {
    const record = asRecord(entry);
    const id = str(pick(record, ['id', 'numero', 'nro', 'numero_pedido'])) || `PED-${index + 1}`;
    const codigoCliente = str(pick(record, ['codigo_cliente', 'cliente_codigo', 'clientId', 'codigo', 'cliente_id']));
    const clienteRecord = asRecord(pick(record, ['cliente']));
    const resolvedClient =
      codigoCliente ||
      str(pick(clienteRecord, ['codigo', 'id'])) ||
      cuentas.find((account) => account.nombre === str(pick(record, ['cliente_nombre', 'cliente', 'clientName'])))?.codigo ||
      '';
    if (!resolvedClient) throw new HttpError(422, `pedidos[${index}]: falta codigo_cliente.`);
    const rawLines = pick(record, ['lineas', 'items', 'detalle', 'lines']);
    if (!Array.isArray(rawLines) || !rawLines.length) {
      throw new HttpError(422, `pedidos[${index}]: incluye al menos una línea en "lineas".`);
    }
    const lineas: ErpOrderLine[] = (rawLines as unknown[]).map((lineEntry, lineIndex) => {
      const line = asRecord(lineEntry);
      const sku = str(pick(line, ['sku', 'codigo', 'producto_id', 'id'])) || `SKU-?`;
      const product = productMap.get(sku);
      const cantidad = Math.max(0, Math.round(num(pick(line, ['cantidad', 'qty', 'units']))));
      const precio = num(pick(line, ['precio_unitario_usd', 'precio_unitario', 'precio', 'unitPrice'])) || product?.precio_usd || 0;
      const total = num(pick(line, ['total_usd', 'total'])) || round2(cantidad * precio);
      if (!cantidad) throw new HttpError(422, `pedidos[${index}].lineas[${lineIndex}]: cantidad inválida.`);
      return {
        sku,
        producto: str(pick(line, ['producto', 'nombre', 'name'])) || product?.nombre || sku,
        cantidad,
        precio_unitario_usd: round2(precio),
        total_usd: round2(total),
      };
    });
    const fallbackClient = cuentas.find((account) => account.codigo === resolvedClient);
    const vendedorId = str(pick(record, ['vendedor_id', 'sellerId'])) || fallbackClient?.vendedor_id || 'sin_asignar';
    const vendedorNombre = str(pick(record, ['vendedor_nombre', 'sellerName'])) || fallbackClient?.vendedor_nombre || 'Sin vendedor';
    const declaredTotal = optNum(pick(record, ['total_usd', 'total']));
    const totalUsd = declaredTotal !== null ? round2(declaredTotal) : round2(lineas.reduce((sum, line) => sum + line.total_usd, 0));
    return {
      id,
      numero: str(pick(record, ['numero', 'nro', 'numero_pedido'])) || id,
      codigo_cliente: resolvedClient,
      cliente_nombre: str(pick(record, ['cliente_nombre', 'clientName'])) || fallbackClient?.nombre || 'Cliente',
      fecha: normalizeDate(pick(record, ['fecha', 'fecha_pedido', 'date', 'createdAt']), `pedidos[${index}].fecha`),
      estado: str(pick(record, ['estado', 'status'])) || 'pendiente',
      vendedor_id: vendedorId,
      vendedor_nombre: vendedorNombre,
      lineas,
      total_usd: totalUsd,
      moneda: str(pick(record, ['moneda', 'currency'])) || 'USD',
      tasa: optNum(pick(record, ['tasa', 'rate'])),
      notas: str(pick(record, ['notas', 'notes'])),
    };
  });

  const cuentas_por_cobrar: ErpReceivable[] = cxcRaw.map((entry, index) => {
    const record = asRecord(entry);
    const id = str(pick(record, ['id', 'factura_id', 'numero_factura'])) || `CXC-${index + 1}`;
    const codigoCliente = str(pick(record, ['codigo_cliente', 'cliente_codigo', 'clientId', 'codigo'])) || '';
    if (!codigoCliente) throw new HttpError(422, `cuentas_por_cobrar[${index}]: falta codigo_cliente.`);
    const fallbackClient = cuentas.find((account) => account.codigo === codigoCliente);
    const monto = Math.max(0, num(pick(record, ['monto_usd', 'monto', 'amount', 'total_usd'])));
    const abonado = Math.max(0, num(pick(record, ['abonado_usd', 'abonado', 'pagado_usd'])));
    const saldoRaw = optNum(pick(record, ['saldo_usd', 'saldo', 'balance']));
    const saldo = saldoRaw !== null ? Math.max(0, saldoRaw) : round2(Math.max(0, monto - abonado));
    const emision = normalizeDate(pick(record, ['fecha_emision', 'emision', 'issueDate', 'fecha']), `cuentas_por_cobrar[${index}].fecha_emision`);
    const vencimiento = normalizeDate(pick(record, ['fecha_vencimiento', 'vencimiento', 'dueDate']), `cuentas_por_cobrar[${index}].fecha_vencimiento`);
    const vendedorId = str(pick(record, ['vendedor_id', 'sellerId'])) || fallbackClient?.vendedor_id || 'sin_asignar';
    const vendedorNombre = str(pick(record, ['vendedor_nombre', 'sellerName'])) || fallbackClient?.vendedor_nombre || 'Sin vendedor';
    return {
      id,
      codigo_cliente: codigoCliente,
      cliente_nombre: str(pick(record, ['cliente_nombre', 'clientName'])) || fallbackClient?.nombre || 'Cliente',
      numero_factura: str(pick(record, ['numero_factura', 'factura', 'numero', 'invoice'])) || id,
      fecha_emision: emision,
      fecha_vencimiento: vencimiento,
      monto_usd: round2(monto),
      abonado_usd: round2(abonado),
      saldo_usd: round2(saldo),
      vendedor_id: vendedorId,
      vendedor_nombre: vendedorNombre,
    };
  });

  const cobros: ErpPayment[] = cobrosRaw.map((entry, index) => {
    const record = asRecord(entry);
    const id = str(pick(record, ['id', 'pago_id', 'referencia'])) || `PAG-${index + 1}`;
    const codigoCliente = str(pick(record, ['codigo_cliente', 'cliente_codigo', 'clientId', 'codigo'])) || '';
    if (!codigoCliente) throw new HttpError(422, `cobros[${index}]: falta codigo_cliente.`);
    const fallbackClient = cuentas.find((account) => account.codigo === codigoCliente);
    const tasa = optNum(pick(record, ['tasa', 'rate']));
    let montoUsd = num(pick(record, ['monto_usd', 'monto', 'amount', 'total_usd']));
    const montoVes = optNum(pick(record, ['monto_ves', 'monto_bs', 'amountBs']));
    if (!montoUsd && montoVes !== null && tasa && tasa > 0) montoUsd = montoVes / tasa;
    return {
      id,
      codigo_cliente: codigoCliente,
      cliente_nombre: str(pick(record, ['cliente_nombre', 'clientName'])) || fallbackClient?.nombre || 'Cliente',
      fecha: normalizeDate(pick(record, ['fecha', 'fecha_pago', 'date', 'collectedAt']), `cobros[${index}].fecha`),
      monto_usd: round2(Math.max(0, montoUsd)),
      monto_ves: montoVes !== null ? round2(Math.max(0, montoVes)) : null,
      tasa: tasa !== null ? round2(Math.max(0, tasa)) : null,
      metodo: str(pick(record, ['metodo', 'method', 'forma_pago'])) || 'No indicado',
      factura_id: str(pick(record, ['factura_id', 'invoiceId', 'factura'])) || null,
      referencia: str(pick(record, ['referencia', 'reference', 'ref'])) || '',
    };
  });

  const inventario: ErpInventoryLot[] = inventarioRaw.map((entry, index) => {
    const record = asRecord(entry);
    const sku = str(pick(record, ['sku', 'codigo', 'producto_id'])) || `SKU-?`;
    const product = productMap.get(sku);
    const cantidad = Math.max(0, Math.round(num(pick(record, ['cantidad', 'stock', 'qty', 'units']))));
    const reservado = Math.max(0, Math.round(num(pick(record, ['reservado', 'reserved', 'comprometido']))));
    return {
      sku,
      producto: str(pick(record, ['producto', 'nombre', 'name'])) || product?.nombre || sku,
      lote: str(pick(record, ['lote', 'lot', 'batch'])) || `L-${index + 1}`,
      cantidad,
      reservado: Math.min(cantidad, reservado),
      fecha_vencimiento: optionalDate(pick(record, ['fecha_vencimiento', 'vencimiento', 'expiry', 'expirationDate'])),
      almacen: str(pick(record, ['almacen', 'warehouse', 'deposito'])) || 'Principal',
      costo_unitario_usd: optNum(pick(record, ['costo_unitario_usd', 'costo_usd', 'costo', 'unitCost'])) ?? product?.costo_usd ?? null,
      stock_minimo: optNum(pick(record, ['stock_minimo', 'minimo', 'minStock'])) ?? null,
    };
  });

  const snapshot: ErpSnapshot = {
    version: str(pick(raw, ['version', 'snapshot_version', 'syncId'])) || `erp-${Date.now()}`,
    generado_en: str(pick(raw, ['generado_en', 'generatedAt', 'generated_at'])) || nowIso(),
    origen: str(pick(raw, ['origen', 'source', 'erp'])) || 'erp',
    cuentas,
    productos,
    pedidos,
    cuentas_por_cobrar,
    cobros,
    inventario,
  };
  return {
    snapshot,
    counts: {
      cuentas: cuentas.length,
      productos: productos.length,
      pedidos: pedidos.length,
      cuentas_por_cobrar: cuentas_por_cobrar.length,
      cobros: cobros.length,
      inventario: inventario.length,
    },
  };
}

/* ------------------------------------------------------------------ */
/* Operaciones de estado / integración                                  */
/* ------------------------------------------------------------------ */

export function snapshotCounts(
  snapshot?: ErpSnapshot | null,
  tenantId: string = DEFAULT_TENANT_ID,
): Record<string, number> {
  const snap = snapshot ?? tenantState(tenantId).snapshot;
  return {
    cuentas: snap?.cuentas.length ?? 0,
    productos: snap?.productos.length ?? 0,
    pedidos: snap?.pedidos.length ?? 0,
    cuentas_por_cobrar: snap?.cuentas_por_cobrar.length ?? 0,
    cobros: snap?.cobros.length ?? 0,
    inventario: snap?.inventario.length ?? 0,
  };
}

export function getSnapshot(tenantId: string = DEFAULT_TENANT_ID): ErpSnapshot {
  const state = tenantState(tenantId);
  if (!state.snapshot) {
    state.snapshot = buildDemoSnapshot();
    persist();
  }
  return state.snapshot;
}

export function getStatus(tenantId: string = DEFAULT_TENANT_ID) {
  const state = tenantState(tenantId);
  const snapshot = getSnapshot(tenantId);
  return {
    tenantId,
    settings: {
      originCode: state.settings.originCode,
      originName: state.settings.originName,
      source: state.settings.source,
      snapshotVersion: state.settings.snapshotVersion,
      lastSyncAt: state.settings.lastSyncAt,
      lastSyncStatus: state.settings.lastSyncStatus,
      lastSyncMessage: state.settings.lastSyncMessage,
      integrationKeyPreview: state.settings.integrationKeyPreview,
      integrationKeyCreatedAt: state.settings.integrationKeyCreatedAt,
      updatedAt: state.settings.updatedAt,
    },
    hasIntegrationKey: Boolean(state.settings.integrationKeyHash),
    counts: snapshotCounts(snapshot),
    datasetGeneratedAt: snapshot.generado_en,
    endpoint: '/api/integrations/erp/snapshot',
    pullConfigured: Boolean(process.env.ERP_SYNC_URL),
    ranges: {
      ordersFrom: snapshot.pedidos.reduce((min, order) => (!min || order.fecha < min ? order.fecha : min), ''),
      ordersTo: snapshot.pedidos.reduce((max, order) => (!max || order.fecha > max ? order.fecha : max), ''),
    },
  };
}

export function listOriginAccounts(
  tenantId: string = DEFAULT_TENANT_ID,
): Array<{ codigo: string; nombre: string; cod_entidad: string | null }> {
  return getSnapshot(tenantId).cuentas.slice(0, 100).map((account) => ({
    codigo: account.codigo,
    nombre: account.nombre,
    cod_entidad: account.cod_entidad,
  }));
}

export function setOrigin(originCode: string, actorName: string, tenantId: string = DEFAULT_TENANT_ID): ErpSettings {
  const state = tenantState(tenantId);
  const code = originCode.trim();
  if (!/^[A-Za-z0-9_-]{1,40}$/.test(code)) throw new HttpError(422, 'Código de entidad inválido.');
  const [entity] = lookupCodesSync([code]);
  if (!entity) throw new HttpError(422, 'La entidad seleccionada no existe en el catálogo.');
  state.settings.originCode = code;
  state.settings.originName = entity.razon_social;
  state.settings.updatedAt = nowIso();
  persist();
  void actorName;
  return state.settings;
}

export function createIntegrationKey(
  tenantId: string = DEFAULT_TENANT_ID,
): { key: string; preview: string; createdAt: string } {
  const state = tenantState(tenantId);
  const key = `upd_erp_${crypto.randomBytes(24).toString('hex')}`;
  const hash = crypto.createHash('sha256').update(key).digest('hex');
  const preview = `${key.slice(0, 12)}…${key.slice(-4)}`;
  state.settings.integrationKeyHash = hash;
  state.settings.integrationKeyPreview = preview;
  state.settings.integrationKeyCreatedAt = nowIso();
  state.settings.updatedAt = nowIso();
  persist();
  return { key, preview, createdAt: state.settings.integrationKeyCreatedAt };
}

/** Devuelve el tenant al que pertenece una clave de integración (o null). */
export function resolveIntegrationKey(token: string | null | undefined): string | null {
  if (!token) return null;
  const trimmed = token.trim();
  if (!trimmed) return null;
  const provided = crypto.createHash('sha256').update(trimmed).digest();
  for (const [tenantId, state] of Object.entries(store.tenants)) {
    const hash = state.settings.integrationKeyHash;
    if (!hash) continue;
    try {
      const expected = Buffer.from(hash, 'hex');
      if (expected.length === provided.length && crypto.timingSafeEqual(provided, expected)) return tenantId;
    } catch {
      // hash inválido en disco: se ignora esa clave
    }
  }
  return null;
}

export function verifyIntegrationKey(token: string | null | undefined, tenantId: string = DEFAULT_TENANT_ID): boolean {
  return resolveIntegrationKey(token) === tenantId;
}

export function ingestSnapshot(
  raw: unknown,
  sourceLabel = 'erp',
  tenantId: string = DEFAULT_TENANT_ID,
): { counts: Record<string, number>; version: string; syncedAt: string; source: 'erp' } {
  const state = tenantState(tenantId);
  const { snapshot, counts } = normalizeSnapshot(raw);
  snapshot.origen = snapshot.origen || sourceLabel;
  state.snapshot = snapshot;
  state.settings.source = 'erp';
  state.settings.snapshotVersion = snapshot.version;
  state.settings.lastSyncAt = nowIso();
  state.settings.lastSyncStatus = 'ok';
  state.settings.lastSyncMessage = `Snapshot recibido: ${counts.cuentas} cuentas, ${counts.pedidos} pedidos, ${counts.cuentas_por_cobrar} CxC, ${counts.inventario} lotes.`;
  state.settings.updatedAt = state.settings.lastSyncAt;
  persist();
  return { counts, version: snapshot.version, syncedAt: state.settings.lastSyncAt, source: 'erp' };
}

export function recordSyncError(message: string, tenantId: string = DEFAULT_TENANT_ID): void {
  const state = tenantState(tenantId);
  state.settings.lastSyncStatus = 'error';
  state.settings.lastSyncMessage = message.slice(0, 300);
  state.settings.updatedAt = nowIso();
  persist();
}

export async function pullFromErp(
  tenantId: string = DEFAULT_TENANT_ID,
): Promise<{ counts: Record<string, number>; version: string; syncedAt: string }> {
  const url = process.env.ERP_SYNC_URL?.trim();
  if (!url) {
    throw new HttpError(422, 'Configura ERP_SYNC_URL (y opcionalmente ERP_SYNC_TOKEN) en server/.env para habilitar la sincronización saliente.');
  }
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new HttpError(422, 'ERP_SYNC_URL no es una URL válida.');
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) throw new HttpError(422, 'ERP_SYNC_URL debe usar http o https.');
  try {
    const response = await fetch(url, {
      headers: {
        Accept: 'application/json',
        ...(process.env.ERP_SYNC_TOKEN ? { Authorization: `Bearer ${process.env.ERP_SYNC_TOKEN}` } : {}),
      },
      signal: AbortSignal.timeout(25_000),
    });
    if (!response.ok) {
      throw new Error(`El ERP respondió HTTP ${response.status}.`);
    }
    const body = (await response.json()) as unknown;
    const result = ingestSnapshot(body, 'erp-pull', tenantId);
    return { counts: result.counts, version: result.version, syncedAt: result.syncedAt };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Error consultando el ERP.';
    recordSyncError(message, tenantId);
    throw new HttpError(502, `No se pudo sincronizar desde el ERP: ${message}`);
  }
}

export function resetDemo(actorName: string, tenantId: string = DEFAULT_TENANT_ID): void {
  const state = tenantState(tenantId);
  state.snapshot = buildDemoSnapshot();
  state.settings.source = 'demo';
  state.settings.snapshotVersion = state.snapshot.version;
  state.settings.lastSyncAt = null;
  state.settings.lastSyncStatus = 'demo';
  state.settings.lastSyncMessage = 'Datos de demostración restaurados.';
  state.settings.updatedAt = nowIso();
  persist();
  void actorName;
}

/* ------------------------------------------------------------------ */
/* Conectores ERP multi-tenant (credenciales cifradas)                  */
/* ------------------------------------------------------------------ */

function missingConnectionFields(
  connector: NonNullable<ReturnType<typeof getConnector>>,
  publicConfig: Record<string, string | boolean>,
  secrets: Record<string, string>,
): { keys: string[]; labels: string[] } {
  const keys: string[] = [];
  const labels: string[] = [];
  for (const field of connector.def.fields) {
    if (!field.required) continue;
    if (field.when && String(publicConfig[field.when.key] ?? '') !== field.when.value) continue;
    const value = field.secret ? secrets[field.key] : publicConfig[field.key];
    if (value === undefined || value === null || String(value).trim() === '') {
      keys.push(field.key);
      labels.push(field.label);
    }
  }
  return { keys, labels };
}

function publicConnection(
  connector: NonNullable<ReturnType<typeof getConnector>>,
  stored: ErpConnectionStored,
): ErpConnectionPublic {
  const secrets = decryptSecrets(stored.secretsEncrypted);
  const secretFieldsConfigured = connector.def.fields
    .filter((field) => field.secret && String(secrets[field.key] ?? '').trim() !== '')
    .map((field) => field.key);
  const missing = missingConnectionFields(connector, stored.publicConfig, secrets);
  const { secretsEncrypted: _encrypted, ...rest } = stored;
  return {
    ...rest,
    connector: connector.def.id,
    publicConfig: { ...stored.publicConfig },
    hasSecrets: secretFieldsConfigured.length > 0,
    secretFieldsConfigured,
    configured: missing.keys.length === 0,
    missingFields: missing.keys,
  };
}

function connectorConfig(stored: ErpConnectionStored): {
  publicConfig: Record<string, string | boolean>;
  secrets: Record<string, string>;
} {
  return {
    publicConfig: { ...stored.publicConfig },
    secrets: decryptSecrets(stored.secretsEncrypted),
  };
}

export function listConnections(
  tenantId: string = DEFAULT_TENANT_ID,
): Partial<Record<ConnectorId, ErpConnectionPublic>> {
  const state = tenantState(tenantId);
  const result: Partial<Record<ConnectorId, ErpConnectionPublic>> = {};
  for (const [id, stored] of Object.entries(state.connections)) {
    const connector = getConnector(id);
    if (!connector || !stored) continue;
    result[connector.def.id] = publicConnection(connector, stored);
  }
  return result;
}

export function saveConnection(
  tenantId: string,
  connectorId: string,
  input: {
    publicConfig?: Record<string, unknown>;
    secrets?: Record<string, unknown>;
    clearSecrets?: unknown;
  },
  actorName?: string,
): ErpConnectionPublic {
  const connector = getConnector(connectorId);
  if (!connector) throw new HttpError(404, 'Conector ERP no encontrado.');
  const state = tenantState(tenantId);
  const existing = state.connections[connector.def.id];
  const publicConfig: Record<string, string | boolean> = {};
  for (const field of connector.def.fields) {
    if (field.secret) continue;
    if (field.defaultValue !== undefined) publicConfig[field.key] = field.defaultValue;
  }
  Object.assign(publicConfig, existing?.publicConfig ?? {});
  const secrets: Record<string, string> = existing ? decryptSecrets(existing.secretsEncrypted) : {};

  const rawPublic = input.publicConfig && typeof input.publicConfig === 'object' ? input.publicConfig : {};
  for (const field of connector.def.fields) {
    if (field.secret) continue;
    if (!(field.key in rawPublic)) continue;
    const value = rawPublic[field.key];
    if (field.type === 'boolean') {
      publicConfig[field.key] = value === true || ['true', '1', 'on', 'si', 'sí'].includes(String(value).toLowerCase());
    } else if (field.type === 'select') {
      const str = value === undefined || value === null ? '' : String(value).trim();
      if (field.options?.length) {
        publicConfig[field.key] = field.options.some((option) => option.value === str)
          ? str
          : String(field.defaultValue ?? field.options[0].value);
      } else {
        publicConfig[field.key] = str.slice(0, 120);
      }
    } else {
      publicConfig[field.key] = (value === undefined || value === null ? '' : String(value)).trim().slice(0, 600);
    }
  }

  const rawSecrets = input.secrets && typeof input.secrets === 'object' ? input.secrets : {};
  for (const field of connector.def.fields) {
    if (!field.secret) continue;
    const value = rawSecrets[field.key];
    if (typeof value === 'string' && value.trim() !== '') secrets[field.key] = value.trim().slice(0, 2000);
  }
  if (Array.isArray(input.clearSecrets)) {
    for (const key of input.clearSecrets) {
      if (typeof key === 'string') delete secrets[key];
    }
  }

  const now = nowIso();
  const base: ErpConnectionStored = existing ?? freshConnection(connector.def.id);
  const stored: ErpConnectionStored = {
    ...base,
    connector: connector.def.id,
    publicConfig,
    secretsEncrypted: Object.keys(secrets).length ? encryptSecrets(secrets) : null,
    updatedAt: now,
    updatedBy: actorName ?? null,
  };
  state.connections[connector.def.id] = stored;
  persist();
  return publicConnection(connector, stored);
}

export function deleteConnection(tenantId: string, connectorId: string): void {
  const connector = getConnector(connectorId);
  if (!connector) throw new HttpError(404, 'Conector ERP no encontrado.');
  const state = tenantState(tenantId);
  if (!state.connections[connector.def.id]) return;
  delete state.connections[connector.def.id];
  persist();
}

export async function testConnection(
  tenantId: string,
  connectorId: string,
): Promise<ConnectorTestResult & { connection: ErpConnectionPublic }> {
  const connector = getConnector(connectorId);
  if (!connector) throw new HttpError(404, 'Conector ERP no encontrado.');
  const state = tenantState(tenantId);
  const stored = state.connections[connector.def.id];
  if (!stored) throw new HttpError(404, `Primero guarda la configuración de ${connector.def.name}.`);
  const cfg = connectorConfig(stored);
  const missing = missingConnectionFields(connector, cfg.publicConfig, cfg.secrets);
  let result: ConnectorTestResult;
  if (missing.keys.length) {
    result = { ok: false, message: `Faltan campos obligatorios: ${missing.labels.join(', ')}.` };
  } else {
    try {
      result = await connector.test(cfg);
    } catch (error) {
      result = { ok: false, message: error instanceof Error ? error.message : 'No se pudo probar la conexión.' };
    }
  }
  const now = nowIso();
  stored.lastTestAt = now;
  stored.lastTestStatus = result.ok ? 'ok' : 'error';
  stored.lastTestMessage = result.message.slice(0, 300);
  const current = state.connections[connector.def.id] ?? stored;
  state.connections[connector.def.id] = current;
  persist();
  return { ...result, connection: publicConnection(connector, current) };
}

export async function syncConnection(
  tenantId: string,
  connectorId: string,
): Promise<{
  ok: true;
  counts: Record<string, number>;
  version: string;
  syncedAt: string;
  warnings: string[];
  connection: ErpConnectionPublic;
}> {
  const connector = getConnector(connectorId);
  if (!connector) throw new HttpError(404, 'Conector ERP no encontrado.');
  const state = tenantState(tenantId);
  const stored = state.connections[connector.def.id];
  if (!stored) throw new HttpError(404, `Primero guarda la configuración de ${connector.def.name}.`);
  const cfg = connectorConfig(stored);
  const missing = missingConnectionFields(connector, cfg.publicConfig, cfg.secrets);
  if (missing.keys.length) {
    throw new HttpError(422, `Completa la configuración de ${connector.def.name}: faltan ${missing.labels.join(', ')}.`);
  }
  try {
    const fetched = await connector.fetchSnapshot(cfg);
    if (!fetched.snapshot.origen) fetched.snapshot.origen = connector.def.id;
    const result = ingestSnapshot(fetched.snapshot, `connector:${connector.def.id}`, tenantId);
    const currentState = tenantState(tenantId);
    const current = currentState.connections[connector.def.id]!;
    const message = `Sincronizado desde ${connector.def.name}: ${result.counts.cuentas} cuentas, ${result.counts.productos} productos, ${result.counts.pedidos} pedidos, ${result.counts.cuentas_por_cobrar} CxC, ${result.counts.inventario} lotes.`;
    current.lastSyncAt = result.syncedAt;
    current.lastSyncStatus = 'ok';
    current.lastSyncMessage = message.slice(0, 300);
    current.lastSyncCounts = result.counts;
    current.lastSyncWarnings = fetched.warnings.slice(0, 20);
    current.updatedAt = nowIso();
    currentState.settings.lastSyncAt = result.syncedAt;
    currentState.settings.lastSyncStatus = 'ok';
    currentState.settings.lastSyncMessage = message;
    currentState.settings.snapshotVersion = result.version;
    currentState.settings.source = 'erp';
    currentState.settings.updatedAt = result.syncedAt;
    persist();
    return {
      ok: true,
      counts: result.counts,
      version: result.version,
      syncedAt: result.syncedAt,
      warnings: fetched.warnings,
      connection: publicConnection(connector, current),
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Error sincronizando con el ERP.';
    const currentState = tenantState(tenantId);
    const current = currentState.connections[connector.def.id];
    if (current) {
      current.lastSyncAt = nowIso();
      current.lastSyncStatus = 'error';
      current.lastSyncMessage = message.slice(0, 300);
      current.lastSyncCounts = null;
      current.lastSyncWarnings = [];
      current.updatedAt = nowIso();
    }
    currentState.settings.lastSyncStatus = 'error';
    currentState.settings.lastSyncMessage = message.slice(0, 300);
    currentState.settings.updatedAt = nowIso();
    persist();
    throw new HttpError(502, `No se pudo sincronizar con ${connector.def.name}: ${message}`);
  }
}

/* ------------------------------------------------------------------ */
/* Agregaciones para el tablero gerencial                               */
/* ------------------------------------------------------------------ */

export interface ErpDashboard {
  source: {
    source: 'demo' | 'erp';
    version: string;
    lastSyncAt: string | null;
    generatedAt: string;
  };
  range: { from: string; to: string; days: number; today: string };
  kpis: {
    ventasUsd: number;
    pedidos: number;
    unidades: number;
    ticketPromedioUsd: number;
    farmaciasActivas: number;
    farmaciasTotales: number;
    farmaciasEnRiesgo: number;
    clientesNuevos: number;
    cobranzaUsd: number;
    carteraTotalUsd: number;
    carteraVencidaUsd: number;
    facturasAbiertas: number;
    facturasVencidas: number;
    inventarioValorUsd: number;
    skusBajoStock: number;
    lotesPorVencer: number;
    diasPromedioCobro: number;
  };
  series: Array<{ date: string; ventasUsd: number; pedidos: number; cobranzaUsd: number }>;
  sellerRows: Array<{
    sellerId: string;
    sellerName: string;
    ventasUsd: number;
    pedidos: number;
    farmaciasActivas: number;
    farmaciasAsignadas: number;
    ticketPromedioUsd: number;
    cobranzaUsd: number;
    carteraTotalUsd: number;
    carteraVencidaUsd: number;
  }>;
  zoneRows: Array<{
    zona: string;
    ventasUsd: number;
    pedidos: number;
    farmaciasActivas: number;
    cobranzaUsd: number;
    carteraVencidaUsd: number;
  }>;
  topProducts: Array<{ sku: string; producto: string; unidades: number; ingresosUsd: number; farmacias: number; categoria: string }>;
  topClients: Array<{
    codigo: string;
    cod_entidad: string | null;
    nombre: string;
    zona: string;
    vendedorNombre: string;
    ventasUsd: number;
    pedidos: number;
    ultimoPedido: string | null;
    carteraTotalUsd: number;
    carteraVencidaUsd: number;
    diasSinCompra: number | null;
  }>;
  aging: Array<{ key: string; label: string; montoUsd: number; facturas: number }>;
  alerts: Array<{
    id: string;
    tipo: 'cobranza' | 'reactivacion' | 'inventario' | 'logistica';
    severidad: 'alta' | 'media' | 'baja';
    titulo: string;
    detalle: string;
    montoUsd?: number;
    codigoCliente?: string;
    codEntidad?: string | null;
    sku?: string;
  }>;
  inventory: {
    items: Array<{
      sku: string;
      producto: string;
      categoria: string;
      laboratorio: string;
      disponible: number;
      reservado: number;
      stockTotal: number;
      minimo: number;
      lotes: number;
      proximoVencimiento: string | null;
      diasParaVencer: number | null;
      cantidadPorVencer: number;
      valorUsd: number;
      stockBajo: boolean;
    }>;
    valorDisponibleUsd: number;
    lotesPorVencer: number;
    cantidadPorVencer: number;
    stockBajo: number;
  };
  ordersSummary: Array<{ estado: string; pedidos: number; montoUsd: number }>;
}

function daysBetween(fromDay: string, toDayValue: string): number {
  const a = Date.parse(`${fromDay}T00:00:00Z`);
  const b = Date.parse(`${toDayValue}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
  return Math.round((b - a) / 86_400_000);
}

export function buildErpDashboard(snapshot: ErpSnapshot, from: string, to: string, tenantId: string = DEFAULT_TENANT_ID): ErpDashboard {
  const today = caracasToday();
  const rangeDays = Math.max(1, daysBetween(from, to) + 1);
  const productsBySku = new Map(snapshot.productos.map((product) => [product.sku, product]));
  const accountsByCode = new Map(snapshot.cuentas.map((account) => [account.codigo, account]));
  const sellerName = (id: string, fallback: string) =>
    fallback || snapshot.cuentas.find((account) => account.vendedor_id === id)?.vendedor_nombre || (id === 'sin_asignar' ? 'Sin vendedor' : id);

  const validOrders = snapshot.pedidos.filter((order) => order.estado.toLowerCase() !== 'anulado');
  const rangeOrders = validOrders.filter((order) => order.fecha >= from && order.fecha <= to);

  const ventasUsd = round2(rangeOrders.reduce((sum, order) => sum + order.total_usd, 0));
  const unidades = rangeOrders.reduce((sum, order) => sum + order.lineas.reduce((lineSum, line) => lineSum + line.cantidad, 0), 0);
  const pedidos = rangeOrders.length;
  const activeCodes = new Set(rangeOrders.map((order) => order.codigo_cliente));
  const activeAccounts = snapshot.cuentas.filter((account) => account.activo && activeCodes.has(account.codigo));

  const lastOrderByClient = new Map<string, string>();
  const firstOrderByClient = new Map<string, string>();
  for (const order of validOrders) {
    const previousLast = lastOrderByClient.get(order.codigo_cliente);
    if (!previousLast || order.fecha > previousLast) lastOrderByClient.set(order.codigo_cliente, order.fecha);
    const previousFirst = firstOrderByClient.get(order.codigo_cliente);
    if (!previousFirst || order.fecha < previousFirst) firstOrderByClient.set(order.codigo_cliente, order.fecha);
  }

  const accountsRisk: Array<{ account: ErpAccount; lastOrder: string | null; daysWithout: number | null }> = [];
  for (const account of snapshot.cuentas) {
    if (!account.activo) continue;
    const lastOrder = lastOrderByClient.get(account.codigo) ?? null;
    const daysWithout = lastOrder ? daysBetween(lastOrder, today) : null;
    if (daysWithout !== null && daysWithout > 30) accountsRisk.push({ account, lastOrder, daysWithout });
  }
  accountsRisk.sort((a, b) => (b.daysWithout ?? 0) - (a.daysWithout ?? 0));

  const openReceivables = snapshot.cuentas_por_cobrar.filter((item) => item.saldo_usd > 0.005);
  const overdueReceivables = openReceivables.filter((item) => item.fecha_vencimiento < today);
  const carteraTotalUsd = round2(openReceivables.reduce((sum, item) => sum + item.saldo_usd, 0));
  const carteraVencidaUsd = round2(overdueReceivables.reduce((sum, item) => sum + item.saldo_usd, 0));

  const rangePayments = snapshot.cobros.filter((payment) => payment.fecha >= from && payment.fecha <= to);
  const cobranzaUsd = round2(rangePayments.reduce((sum, payment) => sum + payment.monto_usd, 0));

  /* Serie diaria */
  const seriesMap = new Map<string, { date: string; ventasUsd: number; pedidos: number; cobranzaUsd: number }>();
  for (let offset = 0; offset < rangeDays; offset += 1) {
    const day = addDays(from, offset);
    if (day > to) break;
    seriesMap.set(day, { date: day, ventasUsd: 0, pedidos: 0, cobranzaUsd: 0 });
  }
  for (const order of rangeOrders) {
    const entry = seriesMap.get(order.fecha);
    if (entry) {
      entry.ventasUsd = round2(entry.ventasUsd + order.total_usd);
      entry.pedidos += 1;
    }
  }
  for (const payment of rangePayments) {
    const entry = seriesMap.get(payment.fecha);
    if (entry) entry.cobranzaUsd = round2(entry.cobranzaUsd + payment.monto_usd);
  }
  const series = [...seriesMap.values()];

  /* Vendedores */
  interface SellerAcc {
    sellerId: string;
    sellerName: string;
    ventasUsd: number;
    pedidos: number;
    activeClients: Set<string>;
    assignedClients: Set<string>;
    cobranzaUsd: number;
    carteraTotalUsd: number;
    carteraVencidaUsd: number;
  }
  const sellerMap = new Map<string, SellerAcc>();
  const ensureSeller = (id: string, name: string): SellerAcc => {
    let entry = sellerMap.get(id);
    if (!entry) {
      entry = {
        sellerId: id,
        sellerName: sellerName(id, name),
        ventasUsd: 0,
        pedidos: 0,
        activeClients: new Set(),
        assignedClients: new Set(),
        cobranzaUsd: 0,
        carteraTotalUsd: 0,
        carteraVencidaUsd: 0,
      };
      sellerMap.set(id, entry);
    }
    return entry;
  };
  for (const account of snapshot.cuentas) {
    const entry = ensureSeller(account.vendedor_id || 'sin_asignar', account.vendedor_nombre);
    entry.assignedClients.add(account.codigo);
  }
  for (const order of rangeOrders) {
    const account = accountsByCode.get(order.codigo_cliente);
    const sellerId = order.vendedor_id || account?.vendedor_id || 'sin_asignar';
    const entry = ensureSeller(sellerId, order.vendedor_nombre || account?.vendedor_nombre || '');
    entry.ventasUsd = round2(entry.ventasUsd + order.total_usd);
    entry.pedidos += 1;
    entry.activeClients.add(order.codigo_cliente);
  }
  for (const payment of rangePayments) {
    const account = accountsByCode.get(payment.codigo_cliente);
    const entry = ensureSeller(account?.vendedor_id || 'sin_asignar', account?.vendedor_nombre || '');
    entry.cobranzaUsd = round2(entry.cobranzaUsd + payment.monto_usd);
  }
  for (const item of openReceivables) {
    const account = accountsByCode.get(item.codigo_cliente);
    const entry = ensureSeller(item.vendedor_id || account?.vendedor_id || 'sin_asignar', item.vendedor_nombre || account?.vendedor_nombre || '');
    entry.carteraTotalUsd = round2(entry.carteraTotalUsd + item.saldo_usd);
    if (item.fecha_vencimiento < today) entry.carteraVencidaUsd = round2(entry.carteraVencidaUsd + item.saldo_usd);
  }
  const sellerRows = [...sellerMap.values()]
    .map((entry) => ({
      sellerId: entry.sellerId,
      sellerName: entry.sellerName,
      ventasUsd: entry.ventasUsd,
      pedidos: entry.pedidos,
      farmaciasActivas: entry.activeClients.size,
      farmaciasAsignadas: entry.assignedClients.size,
      ticketPromedioUsd: entry.pedidos > 0 ? round2(entry.ventasUsd / entry.pedidos) : 0,
      cobranzaUsd: entry.cobranzaUsd,
      carteraTotalUsd: entry.carteraTotalUsd,
      carteraVencidaUsd: entry.carteraVencidaUsd,
    }))
    .sort((a, b) => b.ventasUsd - a.ventasUsd);

  /* Zonas */
  const zoneMap = new Map<
    string,
    { zona: string; ventasUsd: number; pedidos: number; activeClients: Set<string>; cobranzaUsd: number; carteraVencidaUsd: number }
  >();
  const ensureZone = (zona: string) => {
    let entry = zoneMap.get(zona);
    if (!entry) {
      entry = { zona, ventasUsd: 0, pedidos: 0, activeClients: new Set(), cobranzaUsd: 0, carteraVencidaUsd: 0 };
      zoneMap.set(zona, entry);
    }
    return entry;
  };
  for (const order of rangeOrders) {
    const account = accountsByCode.get(order.codigo_cliente);
    const zone = account?.zona || 'Sin zona';
    const entry = ensureZone(zone);
    entry.ventasUsd = round2(entry.ventasUsd + order.total_usd);
    entry.pedidos += 1;
    entry.activeClients.add(order.codigo_cliente);
  }
  for (const payment of rangePayments) {
    const account = accountsByCode.get(payment.codigo_cliente);
    const entry = ensureZone(account?.zona || 'Sin zona');
    entry.cobranzaUsd = round2(entry.cobranzaUsd + payment.monto_usd);
  }
  for (const item of openReceivables) {
    if (item.fecha_vencimiento >= today) continue;
    const account = accountsByCode.get(item.codigo_cliente);
    const entry = ensureZone(account?.zona || 'Sin zona');
    entry.carteraVencidaUsd = round2(entry.carteraVencidaUsd + item.saldo_usd);
  }
  const zoneRows = [...zoneMap.values()]
    .map((entry) => ({
      zona: entry.zona,
      ventasUsd: entry.ventasUsd,
      pedidos: entry.pedidos,
      farmaciasActivas: entry.activeClients.size,
      cobranzaUsd: entry.cobranzaUsd,
      carteraVencidaUsd: entry.carteraVencidaUsd,
    }))
    .sort((a, b) => b.ventasUsd - a.ventasUsd);

  /* Top productos */
  const productMap = new Map<
    string,
    { sku: string; producto: string; unidades: number; ingresosUsd: number; clients: Set<string>; categoria: string }
  >();
  for (const order of rangeOrders) {
    for (const line of order.lineas) {
      let entry = productMap.get(line.sku);
      if (!entry) {
        const product = productsBySku.get(line.sku);
        entry = {
          sku: line.sku,
          producto: line.producto || product?.nombre || line.sku,
          unidades: 0,
          ingresosUsd: 0,
          clients: new Set(),
          categoria: product?.categoria || 'General',
        };
        productMap.set(line.sku, entry);
      }
      entry.unidades += line.cantidad;
      entry.ingresosUsd = round2(entry.ingresosUsd + line.total_usd);
      entry.clients.add(order.codigo_cliente);
    }
  }
  const topProducts = [...productMap.values()]
    .map((entry) => ({
      sku: entry.sku,
      producto: entry.producto,
      unidades: entry.unidades,
      ingresosUsd: entry.ingresosUsd,
      farmacias: entry.clients.size,
      categoria: entry.categoria,
    }))
    .sort((a, b) => b.ingresosUsd - a.ingresosUsd)
    .slice(0, 10);

  /* Top clientes */
  const clientSales = new Map<string, { ventasUsd: number; pedidos: number }>();
  for (const order of rangeOrders) {
    const entry = clientSales.get(order.codigo_cliente) ?? { ventasUsd: 0, pedidos: 0 };
    entry.ventasUsd = round2(entry.ventasUsd + order.total_usd);
    entry.pedidos += 1;
    clientSales.set(order.codigo_cliente, entry);
  }
  const openByClient = new Map<string, { total: number; overdue: number }>();
  for (const item of openReceivables) {
    const entry = openByClient.get(item.codigo_cliente) ?? { total: 0, overdue: 0 };
    entry.total = round2(entry.total + item.saldo_usd);
    if (item.fecha_vencimiento < today) entry.overdue = round2(entry.overdue + item.saldo_usd);
    openByClient.set(item.codigo_cliente, entry);
  }
  const topClients = [...clientSales.entries()]
    .map(([code, sales]) => {
      const account = accountsByCode.get(code);
      const lastOrder = lastOrderByClient.get(code) ?? null;
      const balance = openByClient.get(code) ?? { total: 0, overdue: 0 };
      return {
        codigo: code,
        cod_entidad: account?.cod_entidad ?? null,
        nombre: account?.nombre ?? snapshot.pedidos.find((order) => order.codigo_cliente === code)?.cliente_nombre ?? code,
        zona: account?.zona || 'Sin zona',
        vendedorNombre: account?.vendedor_nombre || 'Sin vendedor',
        ventasUsd: sales.ventasUsd,
        pedidos: sales.pedidos,
        ultimoPedido: lastOrder,
        carteraTotalUsd: balance.total,
        carteraVencidaUsd: balance.overdue,
        diasSinCompra: lastOrder ? daysBetween(lastOrder, today) : null,
      };
    })
    .sort((a, b) => b.ventasUsd - a.ventasUsd)
    .slice(0, 10);

  /* Aging */
  const agingBuckets = [
    { key: 'corriente', label: 'Corriente', min: -100000, max: 0, montoUsd: 0, facturas: 0 },
    { key: 'd1_30', label: '1–30 días', min: 1, max: 30, montoUsd: 0, facturas: 0 },
    { key: 'd31_60', label: '31–60 días', min: 31, max: 60, montoUsd: 0, facturas: 0 },
    { key: 'd61_90', label: '61–90 días', min: 61, max: 90, montoUsd: 0, facturas: 0 },
    { key: 'd90mas', label: '+90 días', min: 91, max: 100000, montoUsd: 0, facturas: 0 },
  ];
  for (const item of openReceivables) {
    const overdueDays = daysBetween(item.fecha_vencimiento, today);
    const bucket = agingBuckets.find((entry) => overdueDays >= entry.min && overdueDays <= entry.max) ?? agingBuckets[0];
    bucket.montoUsd = round2(bucket.montoUsd + item.saldo_usd);
    bucket.facturas += 1;
  }
  const aging = agingBuckets.map(({ key, label, montoUsd, facturas }) => ({ key, label, montoUsd, facturas }));

  /* Inventario */
  interface StockAcc {
    sku: string;
    producto: string;
    categoria: string;
    laboratorio: string;
    disponible: number;
    reservado: number;
    stockTotal: number;
    minimo: number;
    lotes: number;
    proximoVencimiento: string | null;
    diasParaVencer: number | null;
    cantidadPorVencer: number;
    valorUsd: number;
  }
  const stockMap = new Map<string, StockAcc>();
  for (const lot of snapshot.inventario) {
    const product = productsBySku.get(lot.sku);
    let entry = stockMap.get(lot.sku);
    if (!entry) {
      entry = {
        sku: lot.sku,
        producto: lot.producto || product?.nombre || lot.sku,
        categoria: product?.categoria || 'General',
        laboratorio: product?.laboratorio || '',
        disponible: 0,
        reservado: 0,
        stockTotal: 0,
        minimo: lot.stock_minimo ?? product?.stock_minimo ?? 0,
        lotes: 0,
        proximoVencimiento: null,
        diasParaVencer: null,
        cantidadPorVencer: 0,
        valorUsd: 0,
      };
      stockMap.set(lot.sku, entry);
    }
    const available = Math.max(0, lot.cantidad - lot.reservado);
    entry.disponible += available;
    entry.reservado += lot.reservado;
    entry.stockTotal += lot.cantidad;
    entry.lotes += 1;
    if (entry.minimo === 0 && lot.stock_minimo) entry.minimo = lot.stock_minimo;
    const cost = lot.costo_unitario_usd ?? product?.costo_usd ?? 0;
    entry.valorUsd = round2(entry.valorUsd + available * cost);
    if (lot.fecha_vencimiento) {
      const expiryDays = daysBetween(today, lot.fecha_vencimiento);
      if (expiryDays >= 0) {
        if (entry.diasParaVencer === null || expiryDays < entry.diasParaVencer) {
          entry.diasParaVencer = expiryDays;
          entry.proximoVencimiento = lot.fecha_vencimiento;
        }
        if (expiryDays <= 60) entry.cantidadPorVencer += available;
      }
    }
  }
  const inventoryItems = [...stockMap.values()]
    .map((entry) => ({ ...entry, stockBajo: entry.disponible <= Math.max(1, entry.minimo) }))
    .sort((a, b) => {
      if (a.stockBajo !== b.stockBajo) return a.stockBajo ? -1 : 1;
      return (a.diasParaVencer ?? 99999) - (b.diasParaVencer ?? 99999);
    });
  const inventory = {
    items: inventoryItems,
    valorDisponibleUsd: round2(inventoryItems.reduce((sum, item) => sum + item.valorUsd, 0)),
    lotesPorVencer: inventoryItems.reduce((sum, item) => sum + (item.diasParaVencer !== null && item.diasParaVencer <= 60 ? item.lotes : 0), 0),
    cantidadPorVencer: inventoryItems.reduce((sum, item) => sum + item.cantidadPorVencer, 0),
    stockBajo: inventoryItems.filter((item) => item.stockBajo).length,
  };

  /* Pedidos por estado (en rango + pendientes globales recientes) */
  const orderStatusMap = new Map<string, { estado: string; pedidos: number; montoUsd: number }>();
  for (const order of rangeOrders) {
    const key = order.estado || 'pendiente';
    const entry = orderStatusMap.get(key) ?? { estado: key, pedidos: 0, montoUsd: 0 };
    entry.pedidos += 1;
    entry.montoUsd = round2(entry.montoUsd + order.total_usd);
    orderStatusMap.set(key, entry);
  }
  const ordersSummary = [...orderStatusMap.values()].sort((a, b) => b.pedidos - a.pedidos);

  /* Alertas accionables */
  const alerts: ErpDashboard['alerts'] = [];
  const overdueByClient = new Map<string, { monto: number; facturas: number; maxDays: number }>();
  for (const item of overdueReceivables) {
    const entry = overdueByClient.get(item.codigo_cliente) ?? { monto: 0, facturas: 0, maxDays: 0 };
    entry.monto = round2(entry.monto + item.saldo_usd);
    entry.facturas += 1;
    entry.maxDays = Math.max(entry.maxDays, daysBetween(item.fecha_vencimiento, today));
    overdueByClient.set(item.codigo_cliente, entry);
  }
  const overdueSorted = [...overdueByClient.entries()].sort((a, b) => b[1].monto - a[1].monto);
  for (const [code, info] of overdueSorted.slice(0, 4)) {
    const account = accountsByCode.get(code);
    alerts.push({
      id: `cobranza-${code}`,
      tipo: 'cobranza',
      severidad: info.maxDays > 60 ? 'alta' : info.maxDays > 30 ? 'media' : 'baja',
      titulo: `Cartera vencida: ${account?.nombre ?? code}`,
      detalle: `${fmtIntLocal(info.facturas)} factura(s) vencida(s), la más antigua hace ${info.maxDays} días · ${account?.vendedor_nombre ?? 'Sin vendedor'}`,
      montoUsd: info.monto,
      codigoCliente: code,
      codEntidad: account?.cod_entidad ?? null,
    });
  }
  for (const entry of accountsRisk.slice(0, 4)) {
    const prevSales = validOrders
      .filter((order) => order.codigo_cliente === entry.account.codigo)
      .reduce((sum, order) => sum + order.total_usd, 0);
    alerts.push({
      id: `reactivacion-${entry.account.codigo}`,
      tipo: 'reactivacion',
      severidad: (entry.daysWithout ?? 0) > 45 ? 'alta' : 'media',
      titulo: `Reactivar farmacia: ${entry.account.nombre}`,
      detalle: `Sin pedidos hace ${entry.daysWithout} días · última compra ${entry.lastOrder ?? '—'} · ${entry.account.vendedor_nombre}`,
      montoUsd: round2(prevSales),
      codigoCliente: entry.account.codigo,
      codEntidad: entry.account.cod_entidad,
    });
  }
  for (const item of inventoryItems.filter((product) => product.stockBajo).slice(0, 4)) {
    alerts.push({
      id: `inventario-${item.sku}`,
      tipo: 'inventario',
      severidad: item.disponible === 0 ? 'alta' : 'media',
      titulo: `Stock bajo: ${item.producto}`,
      detalle: `Disponible ${fmtIntLocal(item.disponible)} · mínimo ${fmtIntLocal(item.minimo)} · ${item.laboratorio || item.categoria}`,
      sku: item.sku,
    });
  }
  const expiringSoon = inventoryItems
    .filter((item) => item.diasParaVencer !== null && item.diasParaVencer <= 60 && item.cantidadPorVencer > 0)
    .slice(0, 4);
  for (const item of expiringSoon) {
    alerts.push({
      id: `vencimiento-${item.sku}`,
      tipo: 'inventario',
      severidad: (item.diasParaVencer ?? 0) <= 30 ? 'alta' : 'media',
      titulo: `Próximo a vencer: ${item.producto}`,
      detalle: `${fmtIntLocal(item.cantidadPorVencer)} unidad(es) vencen en ${item.diasParaVencer} días (${item.proximoVencimiento ?? '—'}) · lote en ${item.lotes} registro(s)`,
      sku: item.sku,
    });
  }
  const staleOrders = validOrders.filter(
    (order) => ['pendiente', 'despachado'].includes(order.estado.toLowerCase()) && daysBetween(order.fecha, today) >= 3,
  );
  if (staleOrders.length > 0) {
    alerts.push({
      id: 'logistica-pendientes',
      tipo: 'logistica',
      severidad: staleOrders.length >= 5 ? 'alta' : 'media',
      titulo: `${staleOrders.length} pedido(s) pendientes de entrega/facturación`,
      detalle: `Con 3 o más días abiertos · monto acumulado ${fmtUsdLocal(round2(staleOrders.reduce((sum, order) => sum + order.total_usd, 0)))}`,
      montoUsd: round2(staleOrders.reduce((sum, order) => sum + order.total_usd, 0)),
    });
  }

  /* DSO aproximado: cartera total / ventas diarias promedio (últimos 30 días) */
  const last30From = addDays(today, -29);
  const sales30 = validOrders
    .filter((order) => order.fecha >= last30From && order.fecha <= today)
    .reduce((sum, order) => sum + order.total_usd, 0);
  const diasPromedioCobro = sales30 > 0 ? Math.round((carteraTotalUsd / (sales30 / 30)) * 10) / 10 : 0;

  const clientesNuevos = snapshot.cuentas.filter((account) => {
    const first = firstOrderByClient.get(account.codigo);
    return first !== undefined && first >= from && first <= to;
  }).length;

  return {
    source: {
      source: tenantState(tenantId).settings.source,
      version: snapshot.version,
      lastSyncAt: tenantState(tenantId).settings.lastSyncAt,
      generatedAt: snapshot.generado_en,
    },
    range: { from, to, days: rangeDays, today },
    kpis: {
      ventasUsd,
      pedidos,
      unidades,
      ticketPromedioUsd: pedidos > 0 ? round2(ventasUsd / pedidos) : 0,
      farmaciasActivas: activeAccounts.length,
      farmaciasTotales: snapshot.cuentas.filter((account) => account.activo).length,
      farmaciasEnRiesgo: accountsRisk.length,
      clientesNuevos,
      cobranzaUsd,
      carteraTotalUsd,
      carteraVencidaUsd,
      facturasAbiertas: openReceivables.length,
      facturasVencidas: overdueReceivables.length,
      inventarioValorUsd: inventory.valorDisponibleUsd,
      skusBajoStock: inventory.stockBajo,
      lotesPorVencer: inventory.cantidadPorVencer,
      diasPromedioCobro,
    },
    series,
    sellerRows,
    zoneRows,
    topProducts,
    topClients,
    aging,
    alerts: alerts.slice(0, 14),
    inventory,
    ordersSummary,
  };
}

function fmtIntLocal(value: number): string {
  return new Intl.NumberFormat('es-VE').format(Math.round(value));
}

function fmtUsdLocal(value: number): string {
  return `$${new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value)}`;
}
