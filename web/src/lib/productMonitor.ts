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

export interface MonitorRange {
  from: string;
  to: string;
  days: number;
  today: string;
}

export interface MonitorInsight {
  id: string;
  category: string;
  title: string;
  detail: string;
  tone: 'positive' | 'negative' | 'warning' | 'neutral';
  value?: string;
}

export interface MonitorKpiSummary {
  activeSkus: number;
  soldSkus: number;
  inventoryUnits: number;
  inventoryValueUsd: number;
  stockoutSkus: number;
  riskSkus: number;
  belowMinSkus: number;
  excessSkus: number;
  noSalesSkus: number;
  salesUsd: number;
  units: number;
  orders: number;
  activeClients: number;
  avgTicketUsd: number;
  avgDailySalesUsd: number;
  lostUsd7d: number;
  lostUnits7d: number;
  priceAlerts: number;
  discounts: number;
  monthChangePct: number | null;
}

export interface MonitorProductRow {
  sku: string;
  producto: string;
  categoria: string;
  laboratorio: string;
  unidades: number;
  ventasUsd: number;
  pedidos: number;
  sharePct: number;
}

export interface MonitorChannelRow {
  canal: string;
  unidades: number;
  ventasUsd: number;
  pedidos: number;
  sharePct: number;
}

export interface MonitorClientRow {
  codigo: string;
  cliente: string;
  canal: string;
  vendedor: string;
  unidades: number;
  ventasUsd: number;
  pedidos: number;
  sharePct: number;
}

export type InventoryStatus = 'out_of_stock' | 'risk' | 'normal' | 'excess' | 'no_sales';

export interface MonitorInventoryRow {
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
  estado: InventoryStatus;
  confianzaBaja: boolean;
  ventaPerdida7dUnidades: number;
  ventaPerdida7dUsd: number;
  precioLista: number;
  costoUnitario: number | null;
  margenPct: number | null;
  valorInventarioUsd: number;
}

export interface MonitorPriceAlertRow {
  sku: string;
  producto: string;
  categoria: string;
  laboratorio: string;
  canal: string;
  fechaAnterior: string;
  fechaActual: string;
  precioAnterior: number;
  precioActual: number;
  cambioPct: number;
  direccion: 'up' | 'down';
  unidades: number;
}

export interface MonitorDiscountEvent {
  orderId: string;
  date: string;
  sku: string;
  producto: string;
  categoria: string;
  laboratorio: string;
  canal: string;
  cliente: string;
  unidades: number;
  precioLista: number;
  precioUnitario: number;
  descuentoPct: number;
  ahorroUsd: number;
  totalUsd: number;
}

export interface MonitorThresholds {
  riskDays: number;
  excessDays: number;
  demandWindowDays: number;
}

export interface ProductMonitorSummary {
  generatedAt: string;
  source: MonitorSource;
  range: MonitorRange;
  thresholds: MonitorThresholds;
  kpis: MonitorKpiSummary;
  topProducts: MonitorProductRow[];
  topChannels: MonitorChannelRow[];
  topClients: MonitorClientRow[];
  inventoryAlerts: MonitorInventoryRow[];
  expiring: MonitorInventoryRow[];
  priceAlerts: MonitorPriceAlertRow[];
  discounts: MonitorDiscountEvent[];
  monthlySales: Array<{ month: string; usd: number; units: number; orders: number }>;
  insights: MonitorInsight[];
  topProduct: MonitorProductRow | null;
  topChannel: MonitorChannelRow | null;
  topClient: MonitorClientRow | null;
  worstInventory: MonitorInventoryRow | null;
  market: {
    topProducts: Array<{ producto: string; unidades: number; renglones: number }>;
    methodology: string | null;
    months: number;
  } | null;
  marketWarning: string | null;
}

export interface PriceComparisonRow {
  sku: string;
  producto: string;
  categoria: string;
  laboratorio: string;
  presentacion: string;
  precioLista: number;
  precioPromedio: number | null;
  precioMin: number | null;
  precioMax: number | null;
  dispersionPct: number | null;
  cheapestChannels: string[];
  priciestChannels: string[];
  prices: Record<string, number | null>;
  unidades: number;
  ventasUsd: number;
  pedidos: number;
}

export interface PriceComparisonResponse {
  generatedAt: string;
  source: MonitorSource;
  range: MonitorRange;
  channels: string[];
  providerColumns: Array<{ key: string; label: string; salesUsd: number }>;
  kpis: {
    products: number;
    soldProducts: number;
    activeChannels: number;
    priceAlerts: number;
    stockoutProducts: number;
  };
  filters: { categorias: string[]; laboratorios: string[]; canales: string[] };
  rows: PriceComparisonRow[];
  meta: {
    total: number;
    page: number;
    pages: number;
    limit: number;
    sort: string;
    dir: 'asc' | 'desc';
    hasMore: boolean;
  };
}

export interface PriceHistoryResponse {
  generatedAt: string;
  source: MonitorSource;
  range: MonitorRange;
  skuOptions: Array<{ sku: string; producto: string }>;
  products: Array<{
    sku: string;
    producto: string;
    categoria: string;
    laboratorio: string;
    presentacion: string;
    precioLista: number;
  }>;
  channels: string[];
  dates: string[];
  price: Array<{ sku: string; channel: string; values: Array<number | null> }>;
  units: Array<{ sku: string; channel: string; values: Array<number | null> }>;
  meta: { productLimit: number; rangeClipped: boolean; days: number; totalSkus: number };
}

export interface InventoryAlertsResponse {
  generatedAt: string;
  source: MonitorSource;
  range: MonitorRange;
  thresholds: MonitorThresholds;
  summary: {
    totalSkus: number;
    outOfStock: number;
    risk: number;
    normal: number;
    excess: number;
    noSales: number;
    belowMin: number;
    inventoryUnits: number;
    inventoryValueUsd: number;
    lostUsd7d: number;
    lostUnits7d: number;
    excessUnits: number;
  };
  filters: { categorias: string[]; laboratorios: string[] };
  rows: MonitorInventoryRow[];
}

export interface PriceAlertsResponse {
  generatedAt: string;
  source: MonitorSource;
  range: MonitorRange;
  thresholdPct: number;
  kpis: { rising: number; falling: number; total: number };
  filters: { canales: string[] };
  rows: MonitorPriceAlertRow[];
  truncated: boolean;
  meta: { total: number; limit: number };
}

export interface SalesRankingRow {
  key: string;
  label: string;
  units: number;
  usd: number;
  sharePct: number;
  deltaUsd: number | null;
  deltaUnits: number | null;
  deltaPct: number | null;
}

export interface SalesProductRow {
  sku: string;
  producto: string;
  categoria: string;
  laboratorio: string;
  units: number;
  usd: number;
  sharePct: number;
  deltaUsd: number | null;
  deltaUnits: number | null;
  deltaPct: number | null;
}

export interface SalesMonitorResponse {
  generatedAt: string;
  source: MonitorSource;
  metric: 'usd' | 'unidades';
  months: string[];
  range: { from: string; to: string; days: number };
  kpis: {
    totalUsd: number;
    totalUnits: number;
    orders: number;
    activeClients: number;
    activeSkus: number;
    avgTicketUsd: number;
    variationUsdPct: number | null;
    variationUnitsPct: number | null;
    previousUsd: number;
    previousUnits: number;
  };
  totalSeries: Array<{ month: string; usd: number; units: number; orders: number }>;
  topProducts: SalesProductRow[];
  topLaboratories: Array<SalesRankingRow & { laboratorio: string }>;
  byCategory: Array<SalesRankingRow & { categoria: string }>;
  byPresentation: Array<SalesRankingRow & { presentacion: string }>;
  shareByChannel: Array<SalesRankingRow & { canal: string }>;
  byMonthByChannel: Array<{ canal: string; points: Array<{ month: string; usd: number; units: number }> }>;
  filters: { canales: string[]; categorias: string[]; laboratorios: string[] };
  meta: {
    months: string[];
    label: string;
    denominator: string;
    partialMonth: string | null;
    coverage: { withStock: number; total: number };
  };
}

export interface DailySalesPeriod {
  start: string;
  end: string;
  label: string;
  value: number;
  usd: number;
  units: number;
  orders: number;
  days: number;
  byChannel: Array<{ canal: string; value: number }>;
  leader: { canal: string; sharePct: number } | null;
  partial: boolean;
}

export interface DailySalesClient {
  rank: number;
  codigo: string;
  cliente: string;
  canal: string;
  ciudad: string;
  value: number;
  usd: number;
  units: number;
  orders: number;
  sharePct: number;
  lastSale: string;
  spark: Array<number | null>;
}

export interface DailySalesResponse {
  generatedAt: string;
  source: MonitorSource;
  range: MonitorRange;
  granularity: 'day' | 'week' | 'month';
  metric: 'usd' | 'unidades';
  channelFilter: string | null;
  channels: string[];
  periods: DailySalesPeriod[];
  movingAvg7: Array<{ date: string; value: number | null }> | null;
  rangeSummary: {
    value: number;
    usd: number;
    units: number;
    orders: number;
    days: number;
    avgDaily: number;
    last7: { from: string; to: string; value: number; previousValue: number; changePct: number | null };
    best: { start: string; end: string; value: number; label: string } | null;
    leader: { canal: string; sharePct: number } | null;
  };
  clients: { items: DailySalesClient[]; total: number; stores: number };
  states: Array<{ state: string; value: number; clients: number; sharePct: number }>;
  stores: Array<{ codigo: string; nombre: string; estado: string; ciudad: string; zona: string }>;
}

export interface ScorecardRow {
  canal: string;
  ventasUsd: number;
  unidades: number;
  pedidos: number;
  clientes: number;
  skus: number;
  ticketPromedioUsd: number;
  sharePct: number;
  variacionPct: number | null;
  ventasPeriodoAnteriorUsd: number;
}

export interface ScorecardResponse {
  generatedAt: string;
  source: MonitorSource;
  range: MonitorRange;
  previousRange: { from: string; to: string };
  kpis: {
    totalUsd: number;
    totalUnits: number;
    totalOrders: number;
    totalClients: number;
    activeChannels: number;
    leader: ScorecardRow | null;
  };
  filters: { canales: string[] };
  rows: ScorecardRow[];
  meta: { windowDays: number; denominator: string };
}

export interface DiscountsResponse {
  generatedAt: string;
  source: MonitorSource;
  range: MonitorRange;
  summary: {
    thresholdPct: number;
    events: number;
    discountedUnits: number;
    discountedUnitsPct: number;
    savingsUsd: number;
    avgDiscountPct: number;
    skusAffected: number;
  };
  filters: { canales: string[] };
  events: MonitorDiscountEvent[];
  truncated: boolean;
  meta: { total: number; limit: number };
}

/* ----------------------------- Formatos ---------------------------- */

const MONTHS_SHORT = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

export function monitorUsd(value: number | null | undefined, digits = 2): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  const abs = Math.abs(value);
  const formatted = new Intl.NumberFormat('es-VE', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(abs);
  return `${value < 0 ? '-$' : '$'}${formatted}`;
}

export function monitorNum(value: number | null | undefined, digits = 0): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return new Intl.NumberFormat('es-VE', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value);
}

export function monitorPct(value: number | null | undefined, digits = 1, signed = false): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  const sign = signed && value > 0 ? '+' : '';
  return `${sign}${monitorNum(value, digits)}%`;
}

export function monitorDate(day: string | null | undefined): string {
  if (!day) return '—';
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(day);
  if (!match) return day;
  const month = Number(match[2]);
  return `${Number(match[3])} ${MONTHS_SHORT[month - 1] ?? match[2]} ${match[1]}`;
}

export function monitorDateShort(day: string | null | undefined): string {
  if (!day) return '—';
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(day);
  if (!match) return day;
  return `${match[3]}/${match[2]}/${match[1]}`;
}

export function monitorMonth(month: string | null | undefined): string {
  if (!month) return '—';
  const match = /^(\d{4})-(\d{2})/.exec(month);
  if (!match) return month;
  const index = Number(match[2]) - 1;
  return `${MONTHS_SHORT[index] ?? match[2]} ${match[1]}`;
}

export function monitorMonthShort(month: string | null | undefined): string {
  if (!month) return '—';
  const match = /^(\d{4})-(\d{2})/.exec(month);
  if (!match) return month;
  const index = Number(match[2]) - 1;
  return `${MONTHS_SHORT[index] ?? match[2]} ${match[1].slice(2)}`;
}

export const INVENTORY_STATUS_META: Record<
  InventoryStatus,
  { label: string; badge: string; tone: string }
> = {
  out_of_stock: {
    label: 'Sin stock',
    badge: 'border-rose-400/45 bg-rose-400/10 text-rose-300',
    tone: 'text-rose-300',
  },
  risk: {
    label: 'Riesgo',
    badge: 'border-amber-400/45 bg-amber-400/10 text-amber-300',
    tone: 'text-amber-300',
  },
  normal: {
    label: 'Normal',
    badge: 'border-emerald-400/45 bg-emerald-400/10 text-emerald-300',
    tone: 'text-emerald-300',
  },
  excess: {
    label: 'Exceso',
    badge: 'border-sky-400/45 bg-sky-400/10 text-sky-300',
    tone: 'text-sky-300',
  },
  no_sales: {
    label: 'Sin venta',
    badge: 'border-line-strong bg-abyss-800 text-mist-400',
    tone: 'text-mist-400',
  },
};

export const PROVIDER_COLORS = [
  'var(--chart-blue)',
  'var(--chart-teal)',
  'var(--chart-purple)',
  'var(--chart-orange)',
  'var(--chart-gold)',
  'var(--chart-sky)',
  'var(--chart-green)',
  'var(--chart-indigo)',
  'var(--chart-red)',
  'var(--chart-gray)',
];

export function channelColor(index: number): string {
  return PROVIDER_COLORS[index % PROVIDER_COLORS.length];
}
