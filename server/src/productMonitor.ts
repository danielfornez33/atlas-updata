import { HttpError } from './workspace.js';
import {
  caracasToday,
  getSnapshot,
  getStatus,
  type ErpAccount,
  type ErpInventoryLot,
  type ErpOrder,
  type ErpProduct,
  type ErpSnapshot,
} from './erp.js';

/* ------------------------------------------------------------------ */
/* Monitor de productos: analítica nativa sobre el snapshot ERP         */
/* ------------------------------------------------------------------ */

export const DEMAND_WINDOW_DAYS = 30;
export const DEFAULT_RANGE_DAYS = 90;
export const RISK_DAYS = 7;
export const EXCESS_DAYS = 60;

export interface MonitorRange {
  from: string;
  to: string;
  days: number;
  today: string;
}

export interface MonitorSource {
  source: 'demo' | 'erp';
  version: string;
  lastSyncAt: string | null;
  lastSyncStatus: 'demo' | 'ok' | 'error';
  lastSyncMessage: string;
  originCode: string;
  originName: string;
  generatedAt: string;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

function num(value: unknown, fallback = 0): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function text(value: unknown, fallback = ''): string {
  return typeof value === 'string' && value.trim() ? value.trim() : fallback;
}

function normalize(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .trim();
}

function dayKey(value: unknown): string {
  const raw = typeof value === 'string' ? value.trim() : '';
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(raw);
  return match ? match[1] : '';
}

function addDays(day: string, delta: number): string {
  const ts = Date.parse(`${day}T00:00:00Z`);
  if (!Number.isFinite(ts)) return day;
  return new Date(ts + delta * 86_400_000).toISOString().slice(0, 10);
}

function daysBetween(from: string, to: string): number {
  const a = Date.parse(`${from}T00:00:00Z`);
  const b = Date.parse(`${to}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 1;
  return Math.max(1, Math.round((b - a) / 86_400_000) + 1);
}

function validDay(value: unknown, label: string): string | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  const raw = value.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw) || !Number.isFinite(Date.parse(`${raw}T00:00:00Z`))) {
    throw new HttpError(422, `${label}: fecha inválida (usa AAAA-MM-DD).`);
  }
  return raw;
}

export function resolveRange(query: {
  desde?: unknown;
  hasta?: unknown;
  dias?: unknown;
  defaultDays?: number;
  maxDays?: number;
}): MonitorRange {
  const today = caracasToday();
  const defaultDays = Math.min(365, Math.max(1, Math.trunc(num(query.defaultDays, DEFAULT_RANGE_DAYS)) || DEFAULT_RANGE_DAYS));
  const maxDays = Math.min(730, Math.max(1, Math.trunc(num(query.maxDays, 365)) || 365));
  const desde = validDay(query.desde, 'Desde');
  const hasta = validDay(query.hasta, 'Hasta');
  if (desde && !hasta) throw new HttpError(422, 'Indica también la fecha «hasta».');
  if (!desde && hasta) throw new HttpError(422, 'Indica también la fecha «desde».');
  let from: string;
  let to: string;
  if (desde && hasta) {
    if (desde > hasta) throw new HttpError(422, 'El rango de fechas es inválido: «desde» no puede ser posterior a «hasta».');
    from = desde;
    to = hasta;
  } else {
    const diasRaw = Math.trunc(num(query.dias, defaultDays));
    const dias = Math.min(maxDays, Math.max(1, diasRaw || defaultDays));
    to = today;
    from = addDays(to, -(dias - 1));
  }
  const days = daysBetween(from, to);
  if (days > maxDays) {
    throw new HttpError(422, `El rango máximo es de ${maxDays} días.`);
  }
  return { from, to, days, today };
}

function isCancelled(order: ErpOrder): boolean {
  const state = normalize(String(order.estado ?? ''));
  return state.includes('anul') || state.includes('cancel');
}

function sourceInfo(snapshot: ErpSnapshot, tenantId: string): MonitorSource {
  const status = getStatus(tenantId);
  return {
    source: status.settings.source === 'erp' ? 'erp' : 'demo',
    version: status.settings.snapshotVersion,
    lastSyncAt: status.settings.lastSyncAt,
    lastSyncStatus: status.settings.lastSyncStatus,
    lastSyncMessage: status.settings.lastSyncMessage,
    originCode: status.settings.originCode,
    originName: status.settings.originName,
    generatedAt: snapshot.generado_en,
  };
}

/* ------------------------------------------------------------------ */
/* Base normalizada                                                    */
/* ------------------------------------------------------------------ */

interface ProductInfo {
  sku: string;
  producto: string;
  categoria: string;
  laboratorio: string;
  presentacion: string;
  precioLista: number;
  costo: number | null;
  stockMinimo: number;
}

interface LineFact {
  date: string;
  orderId: string;
  orderState: string;
  sku: string;
  producto: string;
  categoria: string;
  laboratorio: string;
  presentacion: string;
  precioLista: number;
  costo: number | null;
  precioUnitario: number;
  cantidad: number;
  totalUsd: number;
  accountCode: string;
  accountName: string;
  channel: string;
  ciudad: string;
  zona: string;
  vendedor: string;
}

interface BaseData {
  snapshot: ErpSnapshot;
  products: ProductInfo[];
  productBySku: Map<string, ProductInfo>;
  accounts: ErpAccount[];
  accountByCode: Map<string, ErpAccount>;
  orders: ErpOrder[];
  lines: LineFact[];
}

function accountChannel(account: ErpAccount | undefined): string {
  return text(account?.estado, 'Sin estado');
}

function buildBase(snapshot: ErpSnapshot): BaseData {
  const products: ProductInfo[] = snapshot.productos.map((product) => ({
    sku: text(product.sku, 'SKU-?'),
    producto: text(product.nombre, product.sku || 'Producto'),
    categoria: text(product.categoria, 'Sin categoría'),
    laboratorio: text(product.laboratorio, 'Sin laboratorio'),
    presentacion: text(product.presentacion, '—'),
    precioLista: Math.max(0, num(product.precio_usd)),
    costo: Number.isFinite(Number(product.costo_usd)) && product.costo_usd !== null ? Math.max(0, Number(product.costo_usd)) : null,
    stockMinimo: Math.max(0, Math.round(num(product.stock_minimo))),
  }));
  const productBySku = new Map(products.map((product) => [product.sku, product]));
  const accounts = snapshot.cuentas;
  const accountByCode = new Map(accounts.map((account) => [account.codigo, account]));
  const orders = snapshot.pedidos.filter((order) => !isCancelled(order) && Boolean(dayKey(order.fecha)));
  const lines: LineFact[] = [];
  for (const order of orders) {
    const date = dayKey(order.fecha);
    const account = accountByCode.get(order.codigo_cliente);
    const channel = accountChannel(account);
    for (const line of order.lineas ?? []) {
      const sku = text(line.sku, 'SKU-?');
      const product = productBySku.get(sku);
      const cantidad = Math.max(0, num(line.cantidad));
      if (!cantidad) continue;
      const lista = product?.precioLista ?? 0;
      const unitPrice = num(line.precio_unitario_usd, lista);
      lines.push({
        date,
        orderId: text(order.id || order.numero, '—'),
        orderState: text(order.estado, '—'),
        sku,
        producto: text(line.producto, product?.producto ?? sku),
        categoria: product?.categoria ?? 'Sin categoría',
        laboratorio: product?.laboratorio ?? 'Sin laboratorio',
        presentacion: product?.presentacion ?? '—',
        precioLista: lista,
        costo: product?.costo ?? null,
        precioUnitario: unitPrice,
        cantidad,
        totalUsd: round2(num(line.total_usd, cantidad * unitPrice)),
        accountCode: text(order.codigo_cliente, '—'),
        accountName: text(account?.nombre, text(order.cliente_nombre, order.codigo_cliente || '—')),
        channel,
        ciudad: text(account?.ciudad, '—'),
        zona: text(account?.zona, channel),
        vendedor: text(order.vendedor_nombre || account?.vendedor_nombre, '—'),
      });
    }
  }
  return { snapshot, products, productBySku, accounts, accountByCode, orders, lines };
}

/* ------------------------------------------------------------------ */
/* Inventario y cobertura                                              */
/* ------------------------------------------------------------------ */

export interface InventoryRow {
  sku: string;
  producto: string;
  categoria: string;
  laboratorio: string;
  presentacion: string;
  stockTotal: number;
  reservado: number;
  disponible: number;
  stockMinimo: number;
  bajoMinimo: boolean;
  lotes: number;
  almacenes: string[];
  proximoVencimiento: string | null;
  diasParaVencer: number | null;
  unidadVentaMedia: number;
  diasCobertura: number | null;
  estado: 'out_of_stock' | 'risk' | 'normal' | 'excess' | 'no_sales';
  confianzaBaja: boolean;
  ventaPerdida7dUnidades: number;
  ventaPerdida7dUsd: number;
  precioLista: number;
  costoUnitario: number | null;
  margenPct: number | null;
  valorInventarioUsd: number;
}

interface RangeContext {
  base: BaseData;
  range: MonitorRange;
  orders: ErpOrder[];
  lines: LineFact[];
  demandBySku: Map<string, number>;
  inventory: InventoryRow[];
  inventoryBySku: Map<string, InventoryRow>;
}

function buildInventory(base: BaseData, demandBySku: Map<string, number>, today: string): InventoryRow[] {
  const lotMap = new Map<string, ErpInventoryLot[]>();
  for (const lot of base.snapshot.inventario ?? []) {
    const sku = text(lot.sku, 'SKU-?');
    const list = lotMap.get(sku) ?? [];
    list.push(lot);
    lotMap.set(sku, list);
  }
  const skus = new Set<string>([...base.products.map((product) => product.sku), ...lotMap.keys()]);
  const rows: InventoryRow[] = [];
  for (const sku of skus) {
    const product = base.productBySku.get(sku);
    const lots = lotMap.get(sku) ?? [];
    let stockTotal = 0;
    let reservado = 0;
    let proximoVencimiento: string | null = null;
    let diasParaVencer: number | null = null;
    let costoUnitario = product?.costo ?? null;
    const almacenes = new Set<string>();
    for (const lot of lots) {
      stockTotal += Math.max(0, num(lot.cantidad));
      reservado += Math.max(0, num(lot.reservado));
      const almacen = text(lot.almacen);
      if (almacen) almacenes.add(almacen);
      if (costoUnitario === null && Number.isFinite(Number(lot.costo_unitario_usd))) {
        costoUnitario = Math.max(0, Number(lot.costo_unitario_usd));
      }
      const expiry = dayKey(lot.fecha_vencimiento);
      if (expiry && expiry >= today && (!proximoVencimiento || expiry < proximoVencimiento)) {
        proximoVencimiento = expiry;
      }
    }
    if (proximoVencimiento) {
      diasParaVencer = Math.max(0, Math.round((Date.parse(`${proximoVencimiento}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000));
    }
    const disponible = Math.max(0, stockTotal - reservado);
    const stockMinimo = product?.stockMinimo ?? 0;
    const unitsWindow = demandBySku.get(sku) ?? 0;
    const avgDaily = unitsWindow / DEMAND_WINDOW_DAYS;
    const precioLista = product?.precioLista ?? 0;
    const cobertura = avgDaily > 0 ? round2(disponible / avgDaily) : null;
    let estado: InventoryRow['estado'] = 'normal';
    if (disponible <= 0) estado = 'out_of_stock';
    else if (avgDaily <= 0) estado = 'no_sales';
    else if (cobertura !== null && cobertura <= RISK_DAYS) estado = 'risk';
    else if (cobertura !== null && cobertura >= EXCESS_DAYS) estado = 'excess';
    let lostUnits = 0;
    if (estado === 'out_of_stock') lostUnits = avgDaily * RISK_DAYS;
    else if (estado === 'risk' && cobertura !== null) lostUnits = Math.max(0, RISK_DAYS - cobertura) * avgDaily;
    rows.push({
      sku,
      producto: product?.producto ?? text(lots[0]?.producto, sku),
      categoria: product?.categoria ?? 'Sin categoría',
      laboratorio: product?.laboratorio ?? 'Sin laboratorio',
      presentacion: product?.presentacion ?? '—',
      stockTotal: Math.round(stockTotal),
      reservado: Math.round(reservado),
      disponible: Math.round(disponible),
      stockMinimo,
      bajoMinimo: stockMinimo > 0 && disponible < stockMinimo,
      lotes: lots.length,
      almacenes: [...almacenes],
      proximoVencimiento,
      diasParaVencer,
      unidadVentaMedia: round2(avgDaily),
      diasCobertura: cobertura,
      estado,
      confianzaBaja: unitsWindow > 0 && unitsWindow < 5,
      ventaPerdida7dUnidades: round2(lostUnits),
      ventaPerdida7dUsd: round2(lostUnits * precioLista),
      precioLista,
      costoUnitario,
      margenPct: product?.costo !== null && product?.costo !== undefined && precioLista > 0
        ? round2(((precioLista - product.costo) / precioLista) * 100)
        : null,
      valorInventarioUsd: round2(stockTotal * (costoUnitario ?? 0)),
    });
  }
  return rows.sort((a, b) => a.producto.localeCompare(b.producto, 'es'));
}

function buildRangeContext(base: BaseData, range: MonitorRange): RangeContext {
  const orders = base.orders.filter((order) => {
    const date = dayKey(order.fecha);
    return date >= range.from && date <= range.to;
  });
  const lines = base.lines.filter((line) => line.date >= range.from && line.date <= range.to);
  const demandFrom = addDays(range.to, -(DEMAND_WINDOW_DAYS - 1));
  const demandBySku = new Map<string, number>();
  for (const line of base.lines) {
    if (line.date < demandFrom || line.date > range.to) continue;
    demandBySku.set(line.sku, (demandBySku.get(line.sku) ?? 0) + line.cantidad);
  }
  const inventory = buildInventory(base, demandBySku, range.to);
  return {
    base,
    range,
    orders,
    lines,
    demandBySku,
    inventory,
    inventoryBySku: new Map(inventory.map((row) => [row.sku, row])),
  };
}

/* ------------------------------------------------------------------ */
/* Resumen                                                             */
/* ------------------------------------------------------------------ */

export interface MonitorInsight {
  id: string;
  category: string;
  title: string;
  detail: string;
  tone: 'positive' | 'negative' | 'warning' | 'neutral';
  value?: string;
}

function groupLines(lines: LineFact[], keyFn: (line: LineFact) => string) {
  const map = new Map<string, { key: string; units: number; usd: number; orders: Set<string>; lines: number }>();
  for (const line of lines) {
    const key = keyFn(line);
    const entry = map.get(key) ?? { key, units: 0, usd: 0, orders: new Set<string>(), lines: 0 };
    entry.units += line.cantidad;
    entry.usd += line.totalUsd;
    entry.orders.add(line.orderId);
    entry.lines += 1;
    map.set(key, entry);
  }
  return [...map.values()];
}

function monthlySeriesFromOrders(orders: ErpOrder[], months: number, anchorDay: string) {
  const [year, month] = anchorDay.split('-').map(Number);
  const keys: string[] = [];
  for (let i = months - 1; i >= 0; i -= 1) {
    const date = new Date(Date.UTC(year, (month || 1) - 1 - i, 1));
    keys.push(date.toISOString().slice(0, 7));
  }
  const map = new Map(keys.map((key) => [key, { month: key, usd: 0, units: 0, orders: 0 }]));
  for (const order of orders) {
    const key = dayKey(order.fecha).slice(0, 7);
    const entry = map.get(key);
    if (!entry) continue;
    entry.orders += 1;
    entry.usd += num(order.total_usd);
    for (const line of order.lineas ?? []) entry.units += Math.max(0, num(line.cantidad));
  }
  return [...map.values()].map((row) => ({
    month: row.month,
    usd: round2(row.usd),
    units: Math.round(row.units),
    orders: row.orders,
  }));
}

export function buildMonitorSummary(tenantId: string, query: { desde?: unknown; hasta?: unknown; dias?: unknown }) {
  const snapshot = getSnapshot(tenantId);
  const range = resolveRange(query);
  const base = buildBase(snapshot);
  const ctx = buildRangeContext(base, range);
  const lines = ctx.lines;
  const orders = ctx.orders;
  const salesUsd = round2(lines.reduce((sum, line) => sum + line.totalUsd, 0));
  const units = Math.round(lines.reduce((sum, line) => sum + line.cantidad, 0));
  const activeClients = new Set(lines.map((line) => line.accountCode)).size;
  const activeSkusSold = new Set(lines.map((line) => line.sku)).size;
  const inventoryUnits = ctx.inventory.reduce((sum, row) => sum + row.disponible, 0);
  const inventoryValueUsd = round2(ctx.inventory.reduce((sum, row) => sum + row.valorInventarioUsd, 0));
  const stockout = ctx.inventory.filter((row) => row.estado === 'out_of_stock');
  const risk = ctx.inventory.filter((row) => row.estado === 'risk');
  const excess = ctx.inventory.filter((row) => row.estado === 'excess');
  const noSales = ctx.inventory.filter((row) => row.estado === 'no_sales');
  const belowMin = ctx.inventory.filter((row) => row.bajoMinimo);
  const lostUsd7d = round2(ctx.inventory.reduce((sum, row) => sum + row.ventaPerdida7dUsd, 0));
  const lostUnits7d = round2(ctx.inventory.reduce((sum, row) => sum + row.ventaPerdida7dUnidades, 0));
  const alertCounts = buildPriceAlertData(base, range, 10);
  const discountData = buildDiscountData(ctx, 10);
  const avgTicket = orders.length ? round2(salesUsd / orders.length) : 0;
  const avgDailyUsd = round2(salesUsd / Math.max(1, range.days));

  const productRows = groupLines(lines, (line) => line.sku)
    .map((entry) => {
      const sample = lines.find((line) => line.sku === entry.key);
      const product = base.productBySku.get(entry.key);
      return {
        sku: entry.key,
        producto: sample?.producto ?? product?.producto ?? entry.key,
        categoria: sample?.categoria ?? product?.categoria ?? 'Sin categoría',
        laboratorio: sample?.laboratorio ?? product?.laboratorio ?? 'Sin laboratorio',
        unidades: Math.round(entry.units),
        ventasUsd: round2(entry.usd),
        pedidos: entry.orders.size,
        sharePct: salesUsd > 0 ? round2((entry.usd / salesUsd) * 100) : 0,
      };
    })
    .sort((a, b) => b.ventasUsd - a.ventasUsd);

  const channelRows = groupLines(lines, (line) => line.channel)
    .map((entry) => ({
      canal: entry.key,
      unidades: Math.round(entry.units),
      ventasUsd: round2(entry.usd),
      pedidos: entry.orders.size,
      sharePct: salesUsd > 0 ? round2((entry.usd / salesUsd) * 100) : 0,
    }))
    .sort((a, b) => b.ventasUsd - a.ventasUsd);

  const clientRows = groupLines(lines, (line) => line.accountCode)
    .map((entry) => {
      const sample = lines.find((line) => line.accountCode === entry.key);
      return {
        codigo: entry.key,
        cliente: sample?.accountName ?? entry.key,
        canal: sample?.channel ?? 'Sin estado',
        vendedor: sample?.vendedor ?? '—',
        unidades: Math.round(entry.units),
        ventasUsd: round2(entry.usd),
        pedidos: entry.orders.size,
        sharePct: salesUsd > 0 ? round2((entry.usd / salesUsd) * 100) : 0,
      };
    })
    .sort((a, b) => b.ventasUsd - a.ventasUsd);

  const inventoryAlerts = ctx.inventory
    .filter((row) => row.estado !== 'normal' || row.bajoMinimo)
    .slice()
    .sort((a, b) => {
      const rank: Record<InventoryRow['estado'], number> = { out_of_stock: 0, risk: 1, no_sales: 2, excess: 3, normal: 4 };
      const diff = rank[a.estado] - rank[b.estado];
      if (diff !== 0) return diff;
      return b.ventaPerdida7dUsd - a.ventaPerdida7dUsd || a.producto.localeCompare(b.producto, 'es');
    })
    .slice(0, 8);

  const expiring = ctx.inventory
    .filter((row) => row.diasParaVencer !== null)
    .slice()
    .sort((a, b) => (a.diasParaVencer ?? 9999) - (b.diasParaVencer ?? 9999))
    .slice(0, 6);

  const monthlySales = monthlySeriesFromOrders(base.orders, 6, range.to);
  const lastMonth = monthlySales[monthlySales.length - 1];
  const prevMonth = monthlySales[monthlySales.length - 2];
  const monthChangePct =
    lastMonth && prevMonth && prevMonth.usd > 0
      ? round2(((lastMonth.usd - prevMonth.usd) / prevMonth.usd) * 100)
      : null;

  const topProduct = productRows[0] ?? null;
  const topChannel = channelRows[0] ?? null;
  const topClient = clientRows[0] ?? null;
  const worstInventory = inventoryAlerts.find((row) => row.estado === 'out_of_stock' || row.estado === 'risk') ?? null;
  const nextExpiry = expiring[0] ?? null;

  const insights: MonitorInsight[] = [];
  if (lastMonth && prevMonth) {
    insights.push({
      id: 'sales-trend',
      category: 'Ventas',
      title: `Último mes: ${lastMonth.month} · $${lastMonth.usd.toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
      detail:
        monthChangePct === null
          ? 'Sin base comparable del mes anterior.'
          : `Variación de ${monthChangePct > 0 ? '+' : ''}${monthChangePct.toFixed(1)}% frente a ${prevMonth.month} ($${prevMonth.usd.toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}).`,
      tone: monthChangePct === null ? 'neutral' : monthChangePct >= 0 ? 'positive' : 'negative',
      value: monthChangePct === null ? undefined : `${monthChangePct > 0 ? '+' : ''}${monthChangePct.toFixed(1)}%`,
    });
  } else if (lastMonth) {
    insights.push({
      id: 'sales-trend',
      category: 'Ventas',
      title: `Ventas del mes ${lastMonth.month}`,
      detail: `No hay mes anterior comparable en la serie disponible.`,
      tone: 'neutral',
      value: `$${lastMonth.usd.toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
    });
  }
  if (topProduct) {
    insights.push({
      id: 'top-product',
      category: 'Productos',
      title: `Producto líder: ${topProduct.producto}`,
      detail: `${topProduct.unidades.toLocaleString('es-VE')} unidades vendidas · $${topProduct.ventasUsd.toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} (${topProduct.sharePct.toFixed(1)}% de las ventas del período).`,
      tone: 'neutral',
      value: `${topProduct.sharePct.toFixed(1)}%`,
    });
  }
  if (topChannel) {
    insights.push({
      id: 'top-channel',
      category: 'Canales',
      title: `Canal líder: ${topChannel.canal}`,
      detail: `Concentra ${topChannel.sharePct.toFixed(1)}% de las ventas del período ($${topChannel.ventasUsd.toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} en ${topChannel.pedidos} pedido(s)).`,
      tone: topChannel.sharePct >= 60 ? 'warning' : 'neutral',
      value: `${topChannel.sharePct.toFixed(1)}%`,
    });
  }
  if (stockout.length || risk.length) {
    insights.push({
      id: 'inventory-risk',
      category: 'Inventario',
      title: `${stockout.length + risk.length} SKU(s) en quiebre o riesgo`,
      detail: `${stockout.length} sin stock y ${risk.length} con cobertura ≤ ${RISK_DAYS} días. Venta en riesgo estimada a ${RISK_DAYS} días: $${lostUsd7d.toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} (${lostUnits7d.toLocaleString('es-VE')} uds).`,
      tone: stockout.length > 0 ? 'negative' : risk.length > 0 ? 'warning' : 'positive',
      value: `${stockout.length + risk.length}`,
    });
  } else if (ctx.inventory.length) {
    insights.push({
      id: 'inventory-ok',
      category: 'Inventario',
      title: 'Sin quiebres ni riesgos inmediatos de inventario',
      detail: `Los ${ctx.inventory.length} SKU(s) del catálogo tienen cobertura superior a ${RISK_DAYS} días o no presentan demanda reciente.`,
      tone: 'positive',
    });
  }
  if (ctx.inventory.length) {
    insights.push({
      id: 'inventory-value',
      category: 'Inventario',
      title: `Valor de inventario: $${inventoryValueUsd.toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
      detail: `${Math.round(inventoryUnits).toLocaleString('es-VE')} unidades disponibles · ${belowMin.length} SKU(s) por debajo del mínimo · ${excess.length} SKU(s) en exceso (≥ ${EXCESS_DAYS} días de cobertura).`,
      tone: belowMin.length > 0 ? 'warning' : 'neutral',
      value: `${ctx.inventory.length} SKU`,
    });
  }
  if (noSales.length) {
    insights.push({
      id: 'no-sales',
      category: 'Rotación',
      title: `${noSales.length} SKU(s) sin ventas en ${DEMAND_WINDOW_DAYS} días`,
      detail: `${noSales.slice(0, 3).map((row) => row.producto).join(' · ')}${noSales.length > 3 ? ` y ${noSales.length - 3} más` : ''}. Revisa exhibición, precio o compra del producto.`,
      tone: 'warning',
      value: `${noSales.length}`,
    });
  }
  if (nextExpiry) {
    insights.push({
      id: 'next-expiry',
      category: 'Vencimientos',
      title: `Próximo vencimiento: ${nextExpiry.producto}`,
      detail: `Lote con vencimiento ${nextExpiry.proximoVencimiento ?? '—'} (${nextExpiry.diasParaVencer ?? '—'} días) · ${nextExpiry.stockTotal.toLocaleString('es-VE')} unidades en inventario.`,
      tone: (nextExpiry.diasParaVencer ?? 999) <= 60 ? 'warning' : 'neutral',
      value: nextExpiry.diasParaVencer !== null ? `${nextExpiry.diasParaVencer} d` : undefined,
    });
  }
  if (alertCounts.rows.length) {
    insights.push({
      id: 'price-alerts',
      category: 'Precios',
      title: `${alertCounts.rows.length} cambio(s) de precio ≥ ${alertCounts.thresholdPct}%`,
      detail: `${alertCounts.kpis.rising} al alza y ${alertCounts.kpis.falling} a la baja en el período analizado.`,
      tone: alertCounts.kpis.rising > alertCounts.kpis.falling ? 'warning' : 'neutral',
      value: `${alertCounts.rows.length}`,
    });
  }
  if (discountData.events.length) {
    insights.push({
      id: 'discounts',
      category: 'Descuentos',
      title: `${discountData.summary.events} línea(s) con descuento ≥ ${discountData.summary.thresholdPct}%`,
      detail: `Descuento promedio ponderado ${discountData.summary.avgDiscountPct.toFixed(1)}% · ahorro otorgado $${discountData.summary.savingsUsd.toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}.`,
      tone: 'neutral',
      value: `$${discountData.summary.savingsUsd.toLocaleString('es-VE', { maximumFractionDigits: 0 })}`,
    });
  }

  return {
    generatedAt: new Date().toISOString(),
    source: sourceInfo(snapshot, tenantId),
    range,
    thresholds: { riskDays: RISK_DAYS, excessDays: EXCESS_DAYS, demandWindowDays: DEMAND_WINDOW_DAYS },
    kpis: {
      activeSkus: base.products.length,
      soldSkus: activeSkusSold,
      inventoryUnits: Math.round(inventoryUnits),
      inventoryValueUsd,
      stockoutSkus: stockout.length,
      riskSkus: risk.length,
      belowMinSkus: belowMin.length,
      excessSkus: excess.length,
      noSalesSkus: noSales.length,
      salesUsd,
      units,
      orders: orders.length,
      activeClients,
      avgTicketUsd: avgTicket,
      avgDailySalesUsd: avgDailyUsd,
      lostUsd7d,
      lostUnits7d,
      priceAlerts: alertCounts.rows.length,
      discounts: discountData.summary.events,
      monthChangePct,
    },
    topProducts: productRows.slice(0, 8),
    topChannels: channelRows.slice(0, 8),
    topClients: clientRows.slice(0, 6),
    inventoryAlerts,
    expiring,
    priceAlerts: alertCounts.rows.slice(0, 6),
    discounts: discountData.events.slice(0, 6),
    monthlySales,
    insights,
    topProduct,
    topChannel,
    topClient,
    worstInventory,
  };
}

/* ------------------------------------------------------------------ */
/* Comparador de precios por canal (estado / plaza)                    */
/* ------------------------------------------------------------------ */

export interface PriceComparisonParams {
  desde?: unknown;
  hasta?: unknown;
  dias?: unknown;
  q?: string;
  categoria?: string;
  laboratorio?: string;
  canal?: string;
  sort?: string;
  dir?: 'asc' | 'desc';
  page?: number;
  limit?: number;
}

export function buildPriceComparison(tenantId: string, params: PriceComparisonParams) {
  const snapshot = getSnapshot(tenantId);
  const range = resolveRange(params);
  const base = buildBase(snapshot);
  const ctx = buildRangeContext(base, range);
  const allChannels = new Set<string>();
  for (const line of ctx.lines) allChannels.add(line.channel);
  for (const account of base.accounts) allChannels.add(accountChannel(account));
  const channelList = [...allChannels].filter(Boolean).sort((a, b) => a.localeCompare(b, 'es'));
  const channelSales = groupLines(ctx.lines, (line) => line.channel)
    .sort((a, b) => b.usd - a.usd);
  const selectedChannel = text(params.canal);
  const displayedChannels = selectedChannel && channelList.includes(selectedChannel)
    ? [selectedChannel]
    : (channelSales.length ? channelSales.map((entry) => entry.key) : channelList);

  const productMap = new Map<
    string,
    {
      sku: string;
      producto: string;
      categoria: string;
      laboratorio: string;
      presentacion: string;
      precioLista: number;
      unidades: number;
      ventasUsd: number;
      pedidos: Set<string>;
      byChannel: Map<string, { units: number; usd: number }>;
    }
  >();
  for (const product of base.products) {
    productMap.set(product.sku, {
      sku: product.sku,
      producto: product.producto,
      categoria: product.categoria,
      laboratorio: product.laboratorio,
      presentacion: product.presentacion,
      precioLista: product.precioLista,
      unidades: 0,
      ventasUsd: 0,
      pedidos: new Set<string>(),
      byChannel: new Map<string, { units: number; usd: number }>(),
    });
  }
  for (const line of ctx.lines) {
    const entry = productMap.get(line.sku) ?? {
      sku: line.sku,
      producto: line.producto,
      categoria: line.categoria,
      laboratorio: line.laboratorio,
      presentacion: line.presentacion,
      precioLista: line.precioLista,
      unidades: 0,
      ventasUsd: 0,
      pedidos: new Set<string>(),
      byChannel: new Map<string, { units: number; usd: number }>(),
    };
    entry.unidades += line.cantidad;
    entry.ventasUsd += line.totalUsd;
    entry.pedidos.add(line.orderId);
    const channelEntry = entry.byChannel.get(line.channel) ?? { units: 0, usd: 0 };
    channelEntry.units += line.cantidad;
    channelEntry.usd += line.totalUsd;
    entry.byChannel.set(line.channel, channelEntry);
    productMap.set(line.sku, entry);
  }

  const query = normalize(params.q ?? '');
  const categoryFilter = normalize(params.categoria ?? '');
  const labFilter = normalize(params.laboratorio ?? '');
  const rows = [...productMap.values()]
    .filter((entry) => {
      if (query && !`${entry.producto} ${entry.sku} ${entry.laboratorio}`.toLowerCase().includes(query)) return false;
      if (categoryFilter && normalize(entry.categoria) !== categoryFilter) return false;
      if (labFilter && normalize(entry.laboratorio) !== labFilter) return false;
      return true;
    })
    .map((entry) => {
      const prices: Record<string, number | null> = {};
      for (const channel of displayedChannels) {
        const channelEntry = entry.byChannel.get(channel);
        prices[channel] = channelEntry && channelEntry.units > 0 ? round4(channelEntry.usd / channelEntry.units) : null;
      }
      const present = displayedChannels
        .map((channel) => ({ channel, price: prices[channel] }))
        .filter((item): item is { channel: string; price: number } => item.price !== null);
      const values = present.map((item) => item.price);
      const minPrice = values.length ? Math.min(...values) : null;
      const maxPrice = values.length ? Math.max(...values) : null;
      const cheapest = minPrice !== null ? present.filter((item) => Math.abs(item.price - minPrice) < 0.00005).map((item) => item.channel) : [];
      const priciest = maxPrice !== null && minPrice !== null && maxPrice > minPrice
        ? present.filter((item) => Math.abs(item.price - maxPrice) < 0.00005).map((item) => item.channel)
        : [];
      const avgPrice = entry.unidades > 0 ? round4(entry.ventasUsd / entry.unidades) : null;
      return {
        sku: entry.sku,
        producto: entry.producto,
        categoria: entry.categoria,
        laboratorio: entry.laboratorio,
        presentacion: entry.presentacion,
        precioLista: entry.precioLista,
        precioPromedio: avgPrice,
        precioMin: minPrice,
        precioMax: maxPrice,
        dispersionPct: minPrice !== null && maxPrice !== null && minPrice > 0 ? round2(((maxPrice - minPrice) / minPrice) * 100) : null,
        cheapestChannels: cheapest,
        priciestChannels: priciest,
        prices,
        unidades: Math.round(entry.unidades),
        ventasUsd: round2(entry.ventasUsd),
        pedidos: entry.pedidos.size,
      };
    });

  type Row = (typeof rows)[number];
  const sort = text(params.sort, 'ventas');
  const dir: 'asc' | 'desc' = params.dir === 'asc' ? 'asc' : 'desc';
  const valueOf = (row: Row): number | string => {
    if (sort === 'producto') return row.producto.toLowerCase();
    if (sort === 'categoria') return row.categoria.toLowerCase();
    if (sort === 'laboratorio') return row.laboratorio.toLowerCase();
    if (sort === 'sku') return row.sku.toLowerCase();
    if (sort === 'precio_lista') return row.precioLista;
    if (sort === 'precio_promedio') return row.precioPromedio ?? 0;
    if (sort === 'dispersion') return row.dispersionPct ?? 0;
    if (sort === 'unidades') return row.unidades;
    if (sort === 'pedidos') return row.pedidos;
    if (sort.startsWith('precio:')) {
      const channel = sort.slice('precio:'.length);
      return row.prices[channel] ?? -1;
    }
    return row.ventasUsd;
  };
  rows.sort((a, b) => {
    const va = valueOf(a);
    const vb = valueOf(b);
    if (typeof va === 'string' || typeof vb === 'string') {
      const result = String(va).localeCompare(String(vb), 'es');
      return dir === 'asc' ? result : -result;
    }
    return dir === 'asc' ? va - vb : vb - va;
  });

  const limit = Math.min(100, Math.max(5, Math.trunc(num(params.limit, 10)) || 10));
  const total = rows.length;
  const pages = Math.max(1, Math.ceil(total / limit));
  const page = Math.min(pages, Math.max(1, Math.trunc(num(params.page, 1)) || 1));
  const paginated = rows.slice((page - 1) * limit, page * limit);

  const categories = [...new Set(base.products.map((product) => product.categoria))].sort((a, b) => a.localeCompare(b, 'es'));
  const laboratories = [...new Set(base.products.map((product) => product.laboratorio))].sort((a, b) => a.localeCompare(b, 'es'));
  const alertData = buildPriceAlertData(base, range, 10);

  return {
    generatedAt: new Date().toISOString(),
    source: sourceInfo(snapshot, tenantId),
    range,
    channels: channelList,
    providerColumns: displayedChannels.map((channel) => ({
      key: channel,
      label: channel,
      salesUsd: round2(channelSales.find((entry) => entry.key === channel)?.usd ?? 0),
    })),
    kpis: {
      products: base.products.length,
      soldProducts: new Set(ctx.lines.map((line) => line.sku)).size,
      activeChannels: channelSales.length,
      priceAlerts: alertData.rows.length,
      stockoutProducts: ctx.inventory.filter((row) => row.estado === 'out_of_stock').length,
    },
    filters: {
      categorias: categories,
      laboratorios: laboratories,
      canales: channelList,
    },
    rows: paginated,
    meta: {
      total,
      page,
      pages,
      limit,
      sort,
      dir,
      hasMore: page < pages,
    },
  };
}

/* ------------------------------------------------------------------ */
/* Histórico de precios por producto y canal                           */
/* ------------------------------------------------------------------ */

export function buildPriceHistory(
  tenantId: string,
  params: { sku?: string; canal?: string; desde?: unknown; hasta?: unknown; dias?: unknown; skus?: string },
) {
  const snapshot = getSnapshot(tenantId);
  const range = resolveRange({ ...params, defaultDays: 90, maxDays: 365 });
  const base = buildBase(snapshot);
  const ctx = buildRangeContext(base, range);
  const requested = [
    ...(params.sku ? [params.sku] : []),
    ...(params.skus ? String(params.skus).split(',').map((item) => item.trim()) : []),
  ].filter(Boolean);
  const skuOptions = base.products.map((product) => ({ sku: product.sku, producto: product.producto }));
  const allLines = base.lines.filter((line) => line.date >= range.from && line.date <= range.to);
  const productCandidates = [...new Set(allLines.map((line) => line.sku))];
  const chosen = requested.length
    ? requested.filter((sku) => base.productBySku.has(sku) || allLines.some((line) => line.sku === sku)).slice(0, 5)
    : productCandidates.length
      ? [productCandidates[0]]
      : skuOptions.length
        ? [skuOptions[0].sku]
        : [];
  if (!chosen.length) {
    return {
      generatedAt: new Date().toISOString(),
      source: sourceInfo(snapshot, tenantId),
      range,
      skuOptions,
      products: [],
      channels: [],
      dates: [],
      price: [],
      units: [],
      meta: { productLimit: 5, rangeClipped: false, days: range.days },
    };
  }
  const lines = ctx.lines.filter((line) => chosen.includes(line.sku));
  const channelFilter = text(params.canal);
  const channelSet = new Set(lines.map((line) => line.channel));
  if (channelFilter) channelSet.add(channelFilter);
  const channels = [...channelSet].filter(Boolean).sort((a, b) => a.localeCompare(b, 'es'));
  const dateSet = new Set(lines.map((line) => line.date));
  const dates = [...dateSet].sort();
  const price: Array<{ sku: string; channel: string; values: Array<number | null> }> = [];
  const units: Array<{ sku: string; channel: string; values: Array<number | null> }> = [];
  for (const sku of chosen) {
    for (const channel of channels) {
      const relevant = lines.filter((line) => line.sku === sku && line.channel === channel);
      if (!relevant.length) continue;
      const prices: Array<number | null> = [];
      const unitValues: Array<number | null> = [];
      for (const date of dates) {
        const dayLines = relevant.filter((line) => line.date === date);
        if (!dayLines.length) {
          prices.push(null);
          unitValues.push(null);
          continue;
        }
        const dayUnits = dayLines.reduce((sum, line) => sum + line.cantidad, 0);
        const dayUsd = dayLines.reduce((sum, line) => sum + line.totalUsd, 0);
        prices.push(dayUnits > 0 ? round4(dayUsd / dayUnits) : null);
        unitValues.push(dayUnits);
      }
      price.push({ sku, channel, values: prices });
      units.push({ sku, channel, values: unitValues });
    }
  }
  const products = base.products
    .filter((product) => chosen.includes(product.sku))
    .map((product) => ({
      sku: product.sku,
      producto: product.producto,
      categoria: product.categoria,
      laboratorio: product.laboratorio,
      presentacion: product.presentacion,
      precioLista: product.precioLista,
    }));
  return {
    generatedAt: new Date().toISOString(),
    source: sourceInfo(snapshot, tenantId),
    range,
    skuOptions,
    products,
    channels,
    dates,
    price,
    units,
    meta: {
      productLimit: 5,
      rangeClipped: false,
      days: range.days,
      totalSkus: skuOptions.length,
    },
  };
}

/* ------------------------------------------------------------------ */
/* Alertas y cobertura de inventario                                   */
/* ------------------------------------------------------------------ */

export function buildInventoryAlerts(
  tenantId: string,
  params: { desde?: unknown; hasta?: unknown; dias?: unknown; estado?: string; categoria?: string; laboratorio?: string; q?: string },
) {
  const snapshot = getSnapshot(tenantId);
  const range = resolveRange(params);
  const base = buildBase(snapshot);
  const ctx = buildRangeContext(base, range);
  const estadoFilter = text(params.estado);
  const categoryFilter = normalize(params.categoria ?? '');
  const labFilter = normalize(params.laboratorio ?? '');
  const query = normalize(params.q ?? '');
  const filtered = ctx.inventory.filter((row) => {
    if (estadoFilter && row.estado !== estadoFilter) return false;
    if (categoryFilter && normalize(row.categoria) !== categoryFilter) return false;
    if (labFilter && normalize(row.laboratorio) !== labFilter) return false;
    if (query && !`${row.producto} ${row.sku} ${row.laboratorio} ${row.categoria}`.toLowerCase().includes(query)) return false;
    return true;
  });
  const byStatus = ctx.inventory.reduce<Record<string, number>>((acc, row) => {
    acc[row.estado] = (acc[row.estado] ?? 0) + 1;
    return acc;
  }, {});
  const summary = {
    totalSkus: ctx.inventory.length,
    outOfStock: byStatus.out_of_stock ?? 0,
    risk: byStatus.risk ?? 0,
    normal: byStatus.normal ?? 0,
    excess: byStatus.excess ?? 0,
    noSales: byStatus.no_sales ?? 0,
    belowMin: ctx.inventory.filter((row) => row.bajoMinimo).length,
    inventoryUnits: Math.round(ctx.inventory.reduce((sum, row) => sum + row.disponible, 0)),
    inventoryValueUsd: round2(ctx.inventory.reduce((sum, row) => sum + row.valorInventarioUsd, 0)),
    lostUsd7d: round2(ctx.inventory.reduce((sum, row) => sum + row.ventaPerdida7dUsd, 0)),
    lostUnits7d: round2(ctx.inventory.reduce((sum, row) => sum + row.ventaPerdida7dUnidades, 0)),
    excessUnits: Math.round(ctx.inventory.filter((row) => row.estado === 'excess').reduce((sum, row) => sum + row.disponible, 0)),
  };
  return {
    generatedAt: new Date().toISOString(),
    source: sourceInfo(snapshot, tenantId),
    range,
    thresholds: { riskDays: RISK_DAYS, excessDays: EXCESS_DAYS, demandWindowDays: DEMAND_WINDOW_DAYS },
    summary,
    filters: {
      categorias: [...new Set(base.products.map((product) => product.categoria))].sort((a, b) => a.localeCompare(b, 'es')),
      laboratorios: [...new Set(base.products.map((product) => product.laboratorio))].sort((a, b) => a.localeCompare(b, 'es')),
    },
    rows: filtered,
  };
}

/* ------------------------------------------------------------------ */
/* Alertas de precio                                                   */
/* ------------------------------------------------------------------ */

interface PriceAlertRow {
  sku: string;
  producto: string;
  categoria: string;
  laboratorio: string;
  channel: string;
  lastPriceDate: string;
  currentPriceDate: string;
  lastPriceUsd: number;
  currentPriceUsd: number;
  pctChange: number;
  direction: 'up' | 'down';
  units: number;
}

function buildPriceAlertData(base: BaseData, range: MonitorRange, thresholdPct: number) {
  const grouped = new Map<string, Array<{ date: string; price: number; units: number }>>();
  for (const line of base.lines) {
    if (line.date > range.to) continue;
    const key = `${line.sku}::${line.channel}`;
    const list = grouped.get(key) ?? [];
    list.push({ date: line.date, price: line.precioUnitario, units: line.cantidad });
    grouped.set(key, list);
  }
  const rows: PriceAlertRow[] = [];
  for (const [key, entries] of grouped) {
    const [sku, channel] = key.split('::');
    const sorted = entries.slice().sort((a, b) => a.date.localeCompare(b.date));
    const latestDate = sorted[sorted.length - 1]?.date;
    if (!latestDate) continue;
    const latestEntries = sorted.filter((entry) => entry.date === latestDate);
    const latestPrice =
      latestEntries.reduce((sum, entry) => sum + entry.price * entry.units, 0) /
      Math.max(1, latestEntries.reduce((sum, entry) => sum + entry.units, 0));
    const previousEntries = sorted.filter((entry) => entry.date < latestDate);
    if (!previousEntries.length) continue;
    // Precio inmediatamente anterior distinto al actual.
    let previousPrice: number | null = null;
    let previousDate: string | null = null;
    for (let i = previousEntries.length - 1; i >= 0; i -= 1) {
      const candidate = previousEntries[i];
      if (Math.abs(candidate.price - latestPrice) > 0.00005) {
        previousPrice = candidate.price;
        previousDate = candidate.date;
        break;
      }
    }
    if (previousPrice === null || previousDate === null || previousPrice <= 0) continue;
    const pctChange = round2(((latestPrice - previousPrice) / previousPrice) * 100);
    if (Math.abs(pctChange) < thresholdPct) continue;
    const product = base.productBySku.get(sku);
    const sample = base.lines.find((line) => line.sku === sku);
    rows.push({
      sku,
      producto: product?.producto ?? sample?.producto ?? sku,
      categoria: product?.categoria ?? sample?.categoria ?? 'Sin categoría',
      laboratorio: product?.laboratorio ?? sample?.laboratorio ?? 'Sin laboratorio',
      channel,
      lastPriceDate: previousDate,
      currentPriceDate: latestDate,
      lastPriceUsd: round4(previousPrice),
      currentPriceUsd: round4(latestPrice),
      pctChange,
      direction: pctChange >= 0 ? 'up' : 'down',
      units: Math.round(latestEntries.reduce((sum, entry) => sum + entry.units, 0)),
    });
  }
  rows.sort((a, b) => Math.abs(b.pctChange) - Math.abs(a.pctChange) || b.currentPriceDate.localeCompare(a.currentPriceDate));
  return {
    rows,
    thresholdPct,
    kpis: {
      rising: rows.filter((row) => row.direction === 'up').length,
      falling: rows.filter((row) => row.direction === 'down').length,
    },
  };
}

export function buildPriceAlerts(
  tenantId: string,
  params: { desde?: unknown; hasta?: unknown; dias?: unknown; umbral?: unknown; canal?: string; q?: string },
) {
  const snapshot = getSnapshot(tenantId);
  const range = resolveRange(params);
  const base = buildBase(snapshot);
  const threshold = Math.min(90, Math.max(1, num(params.umbral, 10)));
  const data = buildPriceAlertData(base, range, threshold);
  const channelFilter = text(params.canal);
  const query = normalize(params.q ?? '');
  const filtered = data.rows.filter((row) => {
    if (channelFilter && row.channel !== channelFilter) return false;
    if (query && !`${row.producto} ${row.sku} ${row.laboratorio}`.toLowerCase().includes(query)) return false;
    return true;
  });
  const channels = [...new Set(base.accounts.map((account) => accountChannel(account)))].filter(Boolean).sort((a, b) => a.localeCompare(b, 'es'));
  const rowsWithState = filtered.map((row) => ({
    sku: row.sku,
    producto: row.producto,
    categoria: row.categoria,
    laboratorio: row.laboratorio,
    canal: row.channel,
    fechaAnterior: row.lastPriceDate,
    fechaActual: row.currentPriceDate,
    precioAnterior: row.lastPriceUsd,
    precioActual: row.currentPriceUsd,
    cambioPct: row.pctChange,
    direccion: row.direction,
    unidades: row.units,
  }));
  const limit = 200;
  return {
    generatedAt: new Date().toISOString(),
    source: sourceInfo(snapshot, tenantId),
    range,
    thresholdPct: threshold,
    kpis: {
      rising: rowsWithState.filter((row) => row.direccion === 'up').length,
      falling: rowsWithState.filter((row) => row.direccion === 'down').length,
      total: rowsWithState.length,
    },
    filters: { canales: channels },
    rows: rowsWithState.slice(0, limit),
    truncated: rowsWithState.length > limit,
    meta: { total: rowsWithState.length, limit },
  };
}

/* ------------------------------------------------------------------ */
/* Monitor de ventas (mensual)                                         */
/* ------------------------------------------------------------------ */

export interface SalesMonitorParams {
  meses?: unknown;
  desde?: unknown;
  hasta?: unknown;
  canal?: string;
  categoria?: string;
  laboratorio?: string;
  metrica?: 'usd' | 'unidades';
}

function listMonthKeys(anchorDay: string, count: number): string[] {
  const [year, month] = anchorDay.split('-').map(Number);
  const keys: string[] = [];
  for (let i = count - 1; i >= 0; i -= 1) {
    const date = new Date(Date.UTC(year, (month || 1) - 1 - i, 1));
    keys.push(date.toISOString().slice(0, 7));
  }
  return keys;
}

export function buildSalesMonitor(tenantId: string, params: SalesMonitorParams) {
  const snapshot = getSnapshot(tenantId);
  const base = buildBase(snapshot);
  const today = caracasToday();
  const meses = Math.min(24, Math.max(1, Math.trunc(num(params.meses, 6)) || 6));
  const months = listMonthKeys(today, meses);
  const monthSet = new Set(months);
  const channelFilter = text(params.canal);
  const categoryFilter = normalize(params.categoria ?? '');
  const labFilter = normalize(params.laboratorio ?? '');
  const metric = params.metrica === 'unidades' ? 'unidades' : 'usd';
  const lines = base.lines.filter((line) => {
    if (!monthSet.has(line.date.slice(0, 7))) return false;
    if (channelFilter && line.channel !== channelFilter) return false;
    if (categoryFilter && normalize(line.categoria) !== categoryFilter) return false;
    if (labFilter && normalize(line.laboratorio) !== labFilter) return false;
    return true;
  });
  const orders = base.orders.filter((order) => {
    const key = dayKey(order.fecha).slice(0, 7);
    if (!monthSet.has(key)) return false;
    if (channelFilter) {
      const account = base.accountByCode.get(order.codigo_cliente);
      if (accountChannel(account) !== channelFilter) return false;
    }
    return (order.lineas ?? []).some((line) => {
      const product = base.productBySku.get(text(line.sku));
      if (categoryFilter && normalize(product?.categoria ?? 'Sin categoría') !== categoryFilter) return false;
      if (labFilter && normalize(product?.laboratorio ?? 'Sin laboratorio') !== labFilter) return false;
      return true;
    });
  });
  const totalUsd = round2(lines.reduce((sum, line) => sum + line.totalUsd, 0));
  const totalUnits = Math.round(lines.reduce((sum, line) => sum + line.cantidad, 0));
  const previousRange = { from: `${addDays(`${months[0]}-01`, -1).slice(0, 7)}-01`, to: addDays(`${months[0]}-01`, -1) };
  const prevLines = base.lines.filter((line) => {
    if (line.date < previousRange.from || line.date > previousRange.to) return false;
    if (channelFilter && line.channel !== channelFilter) return false;
    if (categoryFilter && normalize(line.categoria) !== categoryFilter) return false;
    if (labFilter && normalize(line.laboratorio) !== labFilter) return false;
    return true;
  });
  const prevUsd = round2(prevLines.reduce((sum, line) => sum + line.totalUsd, 0));
  const prevUnits = Math.round(prevLines.reduce((sum, line) => sum + line.cantidad, 0));
  const variationUsdPct = prevUsd > 0 ? round2(((totalUsd - prevUsd) / prevUsd) * 100) : null;
  const variationUnitsPct = prevUnits > 0 ? round2(((totalUnits - prevUnits) / prevUnits) * 100) : null;

  const totalSeries = months.map((month) => {
    const monthLines = lines.filter((line) => line.date.slice(0, 7) === month);
    return {
      month,
      usd: round2(monthLines.reduce((sum, line) => sum + line.totalUsd, 0)),
      units: Math.round(monthLines.reduce((sum, line) => sum + line.cantidad, 0)),
      orders: new Set(monthLines.map((line) => line.orderId)).size,
    };
  });

  const summarize = (keyFn: (line: LineFact) => string, labelFn: (line: LineFact) => string, limit = 8) => {
    const groups = groupLines(lines, keyFn);
    const total = metric === 'unidades' ? totalUnits : totalUsd;
    const previousGroups = new Map(groupLines(prevLines, keyFn).map((entry) => [entry.key, entry]));
    return groups
      .map((entry) => {
        const sample = lines.find((line) => keyFn(line) === entry.key);
        const previous = previousGroups.get(entry.key);
        const label = sample ? labelFn(sample) : entry.key;
        return {
          key: entry.key,
          label: label || entry.key,
          units: Math.round(entry.units),
          usd: round2(entry.usd),
          sharePct: total > 0 ? round2(((metric === 'unidades' ? entry.units : entry.usd) / total) * 100) : 0,
          deltaUsd: previous ? round2(entry.usd - previous.usd) : null,
          deltaUnits: previous ? Math.round(entry.units - previous.units) : null,
          deltaPct:
            previous && (metric === 'unidades' ? previous.units : previous.usd) > 0
              ? round2(
                  (((metric === 'unidades' ? entry.units : entry.usd) - (metric === 'unidades' ? previous.units : previous.usd)) /
                    (metric === 'unidades' ? previous.units : previous.usd)) *
                    100,
                )
              : null,
        };
      })
      .sort((a, b) => (metric === 'unidades' ? b.units - a.units : b.usd - a.usd))
      .slice(0, limit);
  };

  const topProducts = summarize((line) => line.sku, (line) => line.producto, 8).map((row) => ({
    sku: row.key,
    producto: row.label,
    categoria: lines.find((line) => line.sku === row.key)?.categoria ?? 'Sin categoría',
    laboratorio: lines.find((line) => line.sku === row.key)?.laboratorio ?? 'Sin laboratorio',
    units: row.units,
    usd: row.usd,
    sharePct: row.sharePct,
    deltaUsd: row.deltaUsd,
    deltaUnits: row.deltaUnits,
    deltaPct: row.deltaPct,
  }));
  const topLaboratories = summarize((line) => line.laboratorio, (line) => line.laboratorio, 8).map((row) => ({
    laboratorio: row.label,
    units: row.units,
    usd: row.usd,
    sharePct: row.sharePct,
    deltaUsd: row.deltaUsd,
    deltaUnits: row.deltaUnits,
    deltaPct: row.deltaPct,
  }));
  const byCategory = summarize((line) => line.categoria, (line) => line.categoria, 10).map((row) => ({
    categoria: row.label,
    units: row.units,
    usd: row.usd,
    sharePct: row.sharePct,
    deltaUsd: row.deltaUsd,
    deltaUnits: row.deltaUnits,
    deltaPct: row.deltaPct,
  }));
  const byPresentation = summarize((line) => line.presentacion, (line) => line.presentacion, 10).map((row) => ({
    presentacion: row.label,
    units: row.units,
    usd: row.usd,
    sharePct: row.sharePct,
    deltaUsd: row.deltaUsd,
    deltaUnits: row.deltaUnits,
    deltaPct: row.deltaPct,
  }));
  const shareByChannel = summarize((line) => line.channel, (line) => line.channel, 12).map((row) => ({
    canal: row.label,
    units: row.units,
    usd: row.usd,
    sharePct: row.sharePct,
    deltaUsd: row.deltaUsd,
    deltaUnits: row.deltaUnits,
    deltaPct: row.deltaPct,
  }));
  const byMonthByChannel = shareByChannel.map((channel) => ({
    canal: channel.canal,
    points: months.map((month) => {
      const monthLines = lines.filter((line) => line.channel === channel.canal && line.date.slice(0, 7) === month);
      return {
        month,
        usd: round2(monthLines.reduce((sum, line) => sum + line.totalUsd, 0)),
        units: Math.round(monthLines.reduce((sum, line) => sum + line.cantidad, 0)),
      };
    }),
  }));

  return {
    generatedAt: new Date().toISOString(),
    source: sourceInfo(snapshot, tenantId),
    metric,
    months,
    range: { from: `${months[0]}-01`, to: today, days: daysBetween(`${months[0]}-01`, today) },
    kpis: {
      totalUsd,
      totalUnits,
      orders: new Set(lines.map((line) => line.orderId)).size,
      activeClients: new Set(lines.map((line) => line.accountCode)).size,
      activeSkus: new Set(lines.map((line) => line.sku)).size,
      avgTicketUsd: orders.length ? round2(totalUsd / new Set(lines.map((line) => line.orderId)).size) : 0,
      variationUsdPct,
      variationUnitsPct,
      previousUsd: prevUsd,
      previousUnits: prevUnits,
    },
    totalSeries,
    topProducts,
    topLaboratories,
    byCategory,
    byPresentation,
    shareByChannel,
    byMonthByChannel,
    filters: {
      canales: [...new Set(base.accounts.map((account) => accountChannel(account)))].filter(Boolean).sort((a, b) => a.localeCompare(b, 'es')),
      categorias: [...new Set(base.products.map((product) => product.categoria))].sort((a, b) => a.localeCompare(b, 'es')),
      laboratorios: [...new Set(base.products.map((product) => product.laboratorio))].sort((a, b) => a.localeCompare(b, 'es')),
    },
    meta: {
      months,
      label: `Últimos ${meses} meses`,
      denominator: `${new Set(base.accounts.map((account) => accountChannel(account))).size} canales/plazas · ${base.products.length} SKU en catálogo`,
      partialMonth: null,
      coverage: {
        withStock: ctxCoverageCount(base),
        total: base.products.length,
      },
    },
  };
}

function ctxCoverageCount(base: BaseData): number {
  const withStock = new Set(
    base.snapshot.inventario
      .filter((lot) => num(lot.cantidad) > 0)
      .map((lot) => text(lot.sku)),
  );
  return withStock.size;
}

/* ------------------------------------------------------------------ */
/* Ventas diarias                                                      */
/* ------------------------------------------------------------------ */

function startOfWeek(day: string): string {
  const date = new Date(`${day}T00:00:00Z`);
  const weekday = date.getUTCDay(); // 0 dom .. 6 sáb
  const diff = weekday === 0 ? -6 : 1 - weekday;
  return addDays(day, diff);
}

function periodKey(date: string, gran: 'day' | 'week' | 'month'): string {
  if (gran === 'month') return date.slice(0, 7);
  if (gran === 'week') return startOfWeek(date);
  return date;
}

function buildPeriods(range: MonitorRange, gran: 'day' | 'week' | 'month') {
  const starts: string[] = [];
  if (gran === 'day') {
    for (let day = range.from; day <= range.to; day = addDays(day, 1)) starts.push(day);
    return starts.map((start) => ({ start, end: start, label: start.slice(5) }));
  }
  if (gran === 'week') {
    let cursor = startOfWeek(range.from);
    while (cursor <= range.to) {
      const end = addDays(cursor, 6);
      starts.push(cursor);
      cursor = addDays(cursor, 7);
      if (starts.length > 80) break;
      void end;
    }
    return starts.map((start) => ({ start, end: addDays(start, 6), label: `${start.slice(5)}` }));
  }
  const keys: string[] = [];
  let cursor = `${range.from.slice(0, 7)}-01`;
  while (cursor.slice(0, 7) <= range.to.slice(0, 7)) {
    keys.push(cursor.slice(0, 7));
    cursor = addDays(cursor, 32).slice(0, 7) + '-01';
    if (keys.length > 36) break;
  }
  return keys.map((key) => ({ start: key, end: key, label: key }));
}

export function buildDailySales(
  tenantId: string,
  params: {
    desde?: unknown;
    hasta?: unknown;
    dias?: unknown;
    gran?: string;
    metrica?: string;
    canal?: string;
    state?: string;
  },
) {
  const snapshot = getSnapshot(tenantId);
  const range = resolveRange({ ...params, defaultDays: 90, maxDays: 365 });
  const base = buildBase(snapshot);
  const gran = params.gran === 'week' || params.gran === 'month' ? params.gran : 'day';
  const metric = params.metrica === 'unidades' ? 'unidades' : 'usd';
  const channelFilter = text(params.state || params.canal);
  const filteredLines = base.lines.filter((line) => {
    if (line.date < range.from || line.date > range.to) return false;
    if (channelFilter && line.channel !== channelFilter) return false;
    return true;
  });
  const channels = [...new Set(base.lines.filter((line) => line.date >= range.from && line.date <= range.to).map((line) => line.channel))]
    .filter(Boolean)
    .sort((a, b) => a.localeCompare(b, 'es'));
  const periodsDef = buildPeriods(range, gran);
  const periods = periodsDef.map((def) => {
    const periodLines = filteredLines.filter((line) => {
      if (gran === 'day') return line.date === def.start;
      if (gran === 'week') return line.date >= def.start && line.date <= def.end;
      return line.date.slice(0, 7) === def.start;
    });
    const valueMetric = (line: LineFact) => (metric === 'unidades' ? line.cantidad : line.totalUsd);
    const usd = round2(periodLines.reduce((sum, line) => sum + line.totalUsd, 0));
    const units = Math.round(periodLines.reduce((sum, line) => sum + line.cantidad, 0));
    const value = metric === 'unidades' ? units : usd;
    const ordersSet = new Set(periodLines.map((line) => line.orderId));
    const channelMap = new Map<string, number>();
    for (const line of periodLines) {
      channelMap.set(line.channel, (channelMap.get(line.channel) ?? 0) + valueMetric(line));
    }
    const byChannel = [...channelMap.entries()].map(([canal, channelValue]) => ({
      canal,
      value: metric === 'unidades' ? Math.round(channelValue) : round2(channelValue),
    }));
    const leaderEntry = [...channelMap.entries()].sort((a, b) => b[1] - a[1])[0];
    const totalForPeriod = metric === 'unidades' ? units : usd;
    return {
      start: def.start,
      end: def.end,
      label: def.label,
      value: metric === 'unidades' ? Math.round(value) : round2(value),
      usd,
      units,
      orders: ordersSet.size,
      days: gran === 'day' ? 1 : gran === 'week' ? Math.min(7, daysBetween(def.start, minDay(def.end, range.to))) : daysBetween(`${def.start}-01`, minDay(`${addDays(`${def.start}-01`, 31).slice(0, 7)}-01`, range.to)),
      byChannel,
      leader: leaderEntry ? { canal: leaderEntry[0], sharePct: totalForPeriod > 0 ? round2((leaderEntry[1] / totalForPeriod) * 100) : 0 } : null,
      partial: def.end > range.to,
    };
  });
  const valueOfLines = (lines: LineFact[]) =>
    metric === 'unidades'
      ? Math.round(lines.reduce((sum, line) => sum + line.cantidad, 0))
      : round2(lines.reduce((sum, line) => sum + line.totalUsd, 0));
  const totalValue = valueOfLines(filteredLines);
  const totalUnits = Math.round(filteredLines.reduce((sum, line) => sum + line.cantidad, 0));
  const totalUsd = round2(filteredLines.reduce((sum, line) => sum + line.totalUsd, 0));
  const totalOrders = new Set(filteredLines.map((line) => line.orderId)).size;
  const best = periods.slice().sort((a, b) => b.value - a.value)[0] ?? null;
  const channelTotals = new Map<string, number>();
  for (const line of filteredLines) {
    channelTotals.set(line.channel, (channelTotals.get(line.channel) ?? 0) + (metric === 'unidades' ? line.cantidad : line.totalUsd));
  }
  const leaderEntry = [...channelTotals.entries()].sort((a, b) => b[1] - a[1])[0];
  const last7From = addDays(range.to, -6);
  const prev7From = addDays(last7From, -7);
  const last7Lines = filteredLines.filter((line) => line.date >= last7From && line.date <= range.to);
  const prev7Lines = filteredLines.filter((line) => line.date >= prev7From && line.date < last7From);
  const last7Value = valueOfLines(last7Lines);
  const prev7Value = valueOfLines(prev7Lines);

  const movingAvg7 = gran === 'day'
    ? periods.map((period, index) => {
        if (index < 6) return { date: period.start, value: null as number | null };
        const slice = periods.slice(index - 6, index + 1);
        return {
          date: period.start,
          value: metric === 'unidades'
            ? Math.round(slice.reduce((sum, item) => sum + item.units, 0) / 7)
            : round2(slice.reduce((sum, item) => sum + item.usd, 0) / 7),
        };
      })
    : null;

  const clientMap = new Map<
    string,
    {
      codigo: string;
      cliente: string;
      canal: string;
      ciudad: string;
      value: number;
      usd: number;
      units: number;
      orders: Set<string>;
      lastSale: string;
      spark: Array<number | null>;
    }
  >();
  const sparkDates = (() => {
    if (gran === 'day') {
      const start = addDays(range.to, -13);
      return Array.from({ length: 14 }, (_, index) => addDays(start, index));
    }
    const start = addDays(range.to, -13);
    return Array.from({ length: 14 }, (_, index) => addDays(start, index));
  })();
  for (const line of filteredLines) {
    const entry = clientMap.get(line.accountCode) ?? {
      codigo: line.accountCode,
      cliente: line.accountName,
      canal: line.channel,
      ciudad: line.ciudad,
      value: 0,
      usd: 0,
      units: 0,
      orders: new Set<string>(),
      lastSale: line.date,
      spark: sparkDates.map(() => null),
    };
    entry.value += metric === 'unidades' ? line.cantidad : line.totalUsd;
    entry.usd += line.totalUsd;
    entry.units += line.cantidad;
    entry.orders.add(line.orderId);
    if (line.date > entry.lastSale) entry.lastSale = line.date;
    const sparkIndex = sparkDates.indexOf(line.date);
    if (sparkIndex >= 0) entry.spark[sparkIndex] = (entry.spark[sparkIndex] ?? 0) + (metric === 'unidades' ? line.cantidad : line.totalUsd);
    clientMap.set(line.accountCode, entry);
  }
  const clients = [...clientMap.values()]
    .sort((a, b) => b.value - a.value)
    .map((entry, index) => ({
      rank: index + 1,
      codigo: entry.codigo,
      cliente: entry.cliente,
      canal: entry.canal,
      ciudad: entry.ciudad,
      value: metric === 'unidades' ? Math.round(entry.value) : round2(entry.value),
      usd: round2(entry.usd),
      units: Math.round(entry.units),
      orders: entry.orders.size,
      sharePct: totalValue > 0 ? round2((entry.value / totalValue) * 100) : 0,
      lastSale: entry.lastSale,
      spark: entry.spark,
    }));

  const stateRows = [...new Set(clients.map((client) => client.canal))]
    .map((state) => {
      const rows = clients.filter((client) => client.canal === state);
      const value = rows.reduce((sum, row) => sum + row.value, 0);
      return {
        state,
        value: metric === 'unidades' ? Math.round(value) : round2(value),
        clients: rows.length,
        sharePct: totalValue > 0 ? round2((value / totalValue) * 100) : 0,
      };
    })
    .sort((a, b) => b.value - a.value);

  const statesDataset = base.accounts.map((account) => ({
    codigo: account.codigo,
    nombre: account.nombre,
    estado: accountChannel(account),
    ciudad: account.ciudad,
    zona: account.zona,
  }));

  return {
    generatedAt: new Date().toISOString(),
    source: sourceInfo(snapshot, tenantId),
    range,
    granularity: gran,
    metric,
    channelFilter: channelFilter || null,
    channels,
    periods,
    movingAvg7,
    rangeSummary: {
      value: totalValue,
      usd: totalUsd,
      units: totalUnits,
      orders: totalOrders,
      days: range.days,
      avgDaily: range.days > 0 ? (metric === 'unidades' ? Math.round(totalUnits / range.days) : round2(totalUsd / range.days)) : 0,
      last7: {
        from: last7From,
        to: range.to,
        value: last7Value,
        previousValue: prev7Value,
        changePct: prev7Value > 0 ? round2(((last7Value - prev7Value) / prev7Value) * 100) : null,
      },
      best: best ? { start: best.start, end: best.end, value: best.value, label: best.label } : null,
      leader: leaderEntry ? { canal: leaderEntry[0], sharePct: totalValue > 0 ? round2((leaderEntry[1] / totalValue) * 100) : 0 } : null,
    },
    clients: { items: clients.slice(0, 200), total: clients.length, stores: statesDataset.length },
    states: stateRows,
    stores: statesDataset,
  };
}

function minDay(a: string, b: string): string {
  return a <= b ? a : b;
}

/* ------------------------------------------------------------------ */
/* Scorecard de canales                                                */
/* ------------------------------------------------------------------ */

export function buildScorecard(tenantId: string, params: { desde?: unknown; hasta?: unknown; dias?: unknown; canal?: string }) {
  const snapshot = getSnapshot(tenantId);
  const range = resolveRange(params);
  const base = buildBase(snapshot);
  const ctx = buildRangeContext(base, range);
  const prevTo = addDays(range.from, -1);
  const prevFrom = addDays(prevTo, -(range.days - 1));
  const prevLines = base.lines.filter((line) => line.date >= prevFrom && line.date <= prevTo);
  const totalUsd = round2(ctx.lines.reduce((sum, line) => sum + line.totalUsd, 0));
  const totalUnits = Math.round(ctx.lines.reduce((sum, line) => sum + line.cantidad, 0));
  const group = (lines: LineFact[]) => {
    const map = new Map<
      string,
      { usd: number; units: number; orders: Set<string>; clients: Set<string>; skus: Set<string> }
    >();
    for (const line of lines) {
      const entry = map.get(line.channel) ?? { usd: 0, units: 0, orders: new Set<string>(), clients: new Set<string>(), skus: new Set<string>() };
      entry.usd += line.totalUsd;
      entry.units += line.cantidad;
      entry.orders.add(line.orderId);
      entry.clients.add(line.accountCode);
      entry.skus.add(line.sku);
      map.set(line.channel, entry);
    }
    return map;
  };
  const currentGroup = group(ctx.lines);
  const prevGroup = group(prevLines);
  const channelFilter = text(params.canal);
  const channels = [...new Set([...currentGroup.keys(), ...prevGroup.keys()])]
    .filter((channel) => !channelFilter || channel === channelFilter)
    .sort((a, b) => (currentGroup.get(b)?.usd ?? 0) - (currentGroup.get(a)?.usd ?? 0));
  const rows = channels.map((channel) => {
    const current = currentGroup.get(channel);
    const previous = prevGroup.get(channel);
    const usd = round2(current?.usd ?? 0);
    const units = Math.round(current?.units ?? 0);
    const prevUsd = previous ? round2(previous.usd) : 0;
    const growthPct = prevUsd > 0 ? round2(((usd - prevUsd) / prevUsd) * 100) : null;
    const orders = current?.orders.size ?? 0;
    const clients = current?.clients.size ?? 0;
    return {
      canal: channel,
      ventasUsd: usd,
      unidades: units,
      pedidos: orders,
      clientes: clients,
      skus: current?.skus.size ?? 0,
      ticketPromedioUsd: orders > 0 ? round2(usd / orders) : 0,
      sharePct: totalUsd > 0 ? round2((usd / totalUsd) * 100) : 0,
      variacionPct: growthPct,
      ventasPeriodoAnteriorUsd: prevUsd,
    };
  });
  rows.sort((a, b) => b.ventasUsd - a.ventasUsd);
  return {
    generatedAt: new Date().toISOString(),
    source: sourceInfo(snapshot, tenantId),
    range,
    previousRange: { from: prevFrom, to: prevTo },
    kpis: {
      totalUsd,
      totalUnits,
      totalOrders: ctx.orders.length,
      totalClients: new Set(ctx.lines.map((line) => line.accountCode)).size,
      activeChannels: rows.filter((row) => row.ventasUsd > 0).length,
      leader: rows[0] ?? null,
    },
    filters: { canales: [...new Set(base.accounts.map((account) => accountChannel(account)))].filter(Boolean).sort((a, b) => a.localeCompare(b, 'es')) },
    rows,
    meta: {
      windowDays: range.days,
      denominator: `${rows.length} canales/plazas · ${base.products.length} SKU en catálogo`,
    },
  };
}

/* ------------------------------------------------------------------ */
/* Descuentos sobre precio de lista                                    */
/* ------------------------------------------------------------------ */

function buildDiscountData(ctx: RangeContext, thresholdPct: number) {
  const events = ctx.lines
    .map((line) => {
      if (line.precioLista <= 0) return null;
      const discountPct = round2(((line.precioLista - line.precioUnitario) / line.precioLista) * 100);
      if (discountPct < thresholdPct) return null;
      const savingsUsd = round2((line.precioLista - line.precioUnitario) * line.cantidad);
      return {
        orderId: line.orderId,
        date: line.date,
        sku: line.sku,
        producto: line.producto,
        categoria: line.categoria,
        laboratorio: line.laboratorio,
        canal: line.channel,
        cliente: line.accountName,
        unidades: Math.round(line.cantidad),
        precioLista: round4(line.precioLista),
        precioUnitario: round4(line.precioUnitario),
        descuentoPct: discountPct,
        ahorroUsd: savingsUsd,
        totalUsd: round2(line.totalUsd),
      };
    })
    .filter((event): event is NonNullable<typeof event> => event !== null)
    .sort((a, b) => b.date.localeCompare(a.date) || b.ahorroUsd - a.ahorroUsd);
  const savingsUsd = round2(events.reduce((sum, event) => sum + event.ahorroUsd, 0));
  const discountedUnits = events.reduce((sum, event) => sum + event.unidades, 0);
  const totalUnits = ctx.lines.reduce((sum, line) => sum + line.cantidad, 0);
  const weightedDiscount =
    events.length > 0
      ? round2(events.reduce((sum, event) => sum + event.descuentoPct * event.unidades, 0) / Math.max(1, discountedUnits))
      : 0;
  return {
    events,
    summary: {
      thresholdPct,
      events: events.length,
      discountedUnits,
      discountedUnitsPct: totalUnits > 0 ? round2((discountedUnits / totalUnits) * 100) : 0,
      savingsUsd,
      avgDiscountPct: weightedDiscount,
      skusAffected: new Set(events.map((event) => event.sku)).size,
    },
  };
}

export function buildDiscounts(
  tenantId: string,
  params: { desde?: unknown; hasta?: unknown; dias?: unknown; umbral?: unknown; canal?: string; q?: string },
) {
  const snapshot = getSnapshot(tenantId);
  const range = resolveRange(params);
  const base = buildBase(snapshot);
  const ctx = buildRangeContext(base, range);
  const threshold = Math.min(90, Math.max(1, num(params.umbral, 10)));
  const data = buildDiscountData(ctx, threshold);
  const channelFilter = text(params.canal);
  const query = normalize(params.q ?? '');
  const events = data.events.filter((event) => {
    if (channelFilter && event.canal !== channelFilter) return false;
    if (query && !`${event.producto} ${event.sku} ${event.cliente}`.toLowerCase().includes(query)) return false;
    return true;
  });
  const limit = 200;
  return {
    generatedAt: new Date().toISOString(),
    source: sourceInfo(snapshot, tenantId),
    range,
    summary: {
      ...data.summary,
      events: events.length,
      savingsUsd: round2(events.reduce((sum, event) => sum + event.ahorroUsd, 0)),
      discountedUnits: events.reduce((sum, event) => sum + event.unidades, 0),
    },
    filters: { canales: [...new Set(base.accounts.map((account) => accountChannel(account)))].filter(Boolean).sort((a, b) => a.localeCompare(b, 'es')) },
    events: events.slice(0, limit),
    truncated: events.length > limit,
    meta: { total: events.length, limit },
  };
}

export type ProductMonitorSnapshot = ErpSnapshot;
export type ProductMonitorProduct = ErpProduct;
export type ProductMonitorInventoryLot = ErpInventoryLot;
