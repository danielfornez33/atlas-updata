/* ------------------------------------------------------------------ */
/* Tipos compartidos con el BFF (Updata) y la fuente de datos                 */
/* ------------------------------------------------------------------ */

export type Role = 'ORIGEN' | 'DESTINO';

export interface EntitySummary {
  cod_entidad: string;
  razon_social: string;
  rif: string | null;
  tipo: string | null;
  direccion: string | null;
  edo_ciudad: string | null;
  telefonos: string | null;
  contacto: string | null;
  email: string | null;
  estado: string;
  ciudad: string;
  /** Campos de contacto premium que existen pero están bloqueados por créditos. */
  locked_fields?: string[];
  /** Estado de recepción de envíos: activa si recibió en los últimos 45 días. */
  activa_recepcion?: boolean | null;
  ultima_recepcion?: string | null;
  dias_sin_recepcion?: number | null;
  actividad_regla_dias?: number;
}

export interface CatalogFacets {
  total: number;
  fetchedAt: string;
  staleWarning: string | null;
  tipos: Array<{ value: string; count: number }>;
  estados: Array<{ value: string; count: number }>;
}

export interface CatalogSearchResult {
  items: EntitySummary[];
  total: number;
  page: number;
  pageSize: number;
  pages: number;
  tookMs: number;
}

export interface Resumen {
  envios: number;
  detalle: number;
  entidades: number;
  fecha_min: string;
  fecha_max: string;
  distribucion_estatus: Array<{ estatus: string; n: number }>;
  distribucion_tipos: Array<{ tipo: string; n: number }>;
  registros_estado: number;
}

export interface Coverage {
  desde: string;
  hasta: string;
  meses: string | number;
}

export interface AnalyticsStatus {
  enabled: boolean;
  coverage: Coverage;
  watermark: string;
  historical_complete: boolean;
  backfill_next: string | null;
  backfill_until: string | null;
  last_run: {
    run_id?: string;
    started_at?: string;
    finished_at?: string;
    status?: string;
    months_refreshed?: number;
    detail?: string;
  } | null;
}

export interface MetaInfo {
  enabled: boolean;
  coverage: Coverage;
  watermark: string;
  historical_complete: boolean;
  backfill_next?: string | null;
  backfill_until?: string | null;
  last_run?: AnalyticsStatus['last_run'];
}

export interface OverviewSeriesRow {
  month: string;
  rol: Role;
  envios: number;
  unidades: number;
  entidades_activas: number;
}

export interface OverviewResponse {
  months: number;
  series: OverviewSeriesRow[];
  metadata?: MetaInfo;
  range?: { desde: string; hasta: string } | null;
}

export interface TopEntityRow {
  cod_entidad: string;
  razon_social: string;
  envios: number;
  unidades: number;
}

export interface TopProductRow {
  producto: string;
  unidades: number;
  renglones: number;
  envios?: number | null;
}

export interface OverviewDetails {
  top_droguerias: TopEntityRow[];
  top_farmacias: TopEntityRow[];
  top_productos: TopProductRow[];
  geografia: Array<{ estado: string; envios: number; unidades: number }>;
  categorias: Array<{ categoria: string; envios: number; unidades: number }>;
  methodology?: string;
}

export interface ScoreComponents {
  volumen: number;
  frecuencia: number;
  diversificacion: number;
  antiguedad: number;
  estabilidad: number;
  crecimiento: number;
}

export interface ScoreItem {
  cod_entidad: string;
  rol: Role;
  total_envios: number;
  total_unidades: number;
  contrapartes: number;
  primera: string;
  ultima: string;
  meses: number;
  razon_social: string;
  estado: string;
  componentes: ScoreComponents;
  score: number;
  tier: string;
  tier_label: string;
  percentil: number;
}

export interface ScoresResponse {
  items: ScoreItem[];
  total: number;
  metadata?: MetaInfo;
  methodology?: string;
}

export interface BenchmarkComparative {
  factor: string;
  valor: number;
  max: number;
  mediana: number;
  p75: number;
  percentil: number;
}

export interface BenchmarkResponse {
  entidad: {
    cod_entidad: string;
    razon_social: string;
    estado: string;
    score: number;
    tier: string;
    percentil_global: number;
  };
  peer_group: { criterio: string; tamano: number };
  ranking: { posicion: number; de: number };
  score_percentil_peers: number;
  comparativos: BenchmarkComparative[];
  metadata?: MetaInfo;
  methodology?: string;
}

export interface EntityAnalytics {
  entity: EntitySummary;
  trend: Array<{
    month: string;
    rol: Role;
    envios: number;
    contrapartes: number;
    unidades: number;
    productos_distintos: number;
  }>;
  signals: {
    meses_con_actividad: number;
    compras_promedio: number;
    compras_maximas: number;
    proveedores_promedio: number;
    senal_volumen: string;
  };
  disclaimer?: string;
  metadata?: MetaInfo;
}

export interface IntelData {
  cod_entidad: string;
  meses: number;
  entity: EntitySummary | null;
  analytics: EntityAnalytics | null;
  scores: { ORIGEN: ScoreItem | null; DESTINO: ScoreItem | null };
  benchmarks: { ORIGEN: BenchmarkResponse | null; DESTINO: BenchmarkResponse | null };
  generatedAt: string;
}

export interface GrafoResponse {
  centro: string;
  lado?: string;
  contrapartes: Array<{
    cod_entidad: string;
    razon_social: string;
    estado: string;
    cod_contraparte: string;
    tipo: string;
    envios: number;
    unidades: number;
  }>;
  metadata?: MetaInfo;
  methodology?: string;
}

export interface OpportunitiesResponse {
  origin: { cod_entidad: string; edo_ciudad: string };
  opportunities: Array<{
    cod_entidad: string;
    razon_social: string;
    edo_ciudad: string;
    envios_mercado: number;
    proveedores: number;
  }>;
  total?: number;
  disclaimer?: string;
  metadata?: MetaInfo;
}

export interface SowItem {
  cod_entidad: string;
  razon_social: string;
  estado: string;
  unidades_mias: number;
  unidades_total: number;
  envios_mios: number;
  envios_total: number;
  proveedores: number;
  ultima: string;
  unidades_propias_total: number;
  share: number;
  tier: 'exclusivo' | 'primario' | 'secundario' | 'marginal' | string;
}

export interface SowResponse {
  items: SowItem[];
  total: number;
  metadata?: MetaInfo;
  disclaimer?: string;
}

export interface ChurnItem {
  cod_entidad: string;
  razon_social: string;
  estado: string;
  unidades_reciente: number;
  unidades_previa: number;
  envios_total: number;
  dias_activos: number;
  primera: string;
  ultima: string;
  variacion: number;
  dias_sin_compra: number;
  intervalo_promedio: number;
  ratio_cadencia: number;
  riesgo: 'alto' | 'medio' | 'bajo' | string;
}

export interface ChurnResponse {
  items: ChurnItem[];
  total: number;
  metadata?: MetaInfo;
  disclaimer?: string;
}

export interface CrossSellItem {
  producto: string;
  unidades_clientes: number;
  unidades_mias: number;
  oportunidad: number;
  clientes_compra: number;
}

export interface CrossSellResponse {
  items: CrossSellItem[];
  total: number;
  metadata?: MetaInfo;
  disclaimer?: string;
}

export interface SupplyResponse {
  items: Array<{
    cod_entidad: string;
    razon_social: string;
    tipo: string;
    unidades: number;
    envios: number;
    ultima: string;
    share: number;
  }>;
  total: number;
  metadata?: MetaInfo;
  disclaimer?: string;
}

export interface ProductRow {
  producto: string;
  unidades: number;
  renglones: number;
  envios: number | null;
}

export interface ProductsResponse {
  items: ProductRow[];
  total: number;
  pharmacy?: string;
  proveedor?: string;
  alcance?: string;
  methodology?: string;
  metadata?: MetaInfo;
}

export interface SupplierPharmaciesResponse {
  items: Array<{
    cod_entidad: string;
    razon_social: string;
    estado: string;
    tipo: string;
    envios: number;
    unidades: number;
    top_productos: Array<{ producto: string; unidades: number; renglones: number }>;
  }>;
  total: number;
  metadata?: MetaInfo;
}

export interface ResilienciaResponse {
  items: Array<{
    cod_entidad: string;
    razon_social: string;
    estado: string;
    n_proveedores: number;
    hhi: number;
    top_share: number;
    unidades: number;
  }>;
  total: number;
  metadata?: MetaInfo;
  methodology?: string;
}

export interface NodosCriticosResponse {
  items: Array<{
    cod_entidad: string;
    razon_social: string;
    estado: string;
    farmacias_exclusivas: number;
  }>;
  total: number;
  metadata?: MetaInfo;
  methodology?: string;
}

export interface MonopolioResponse {
  items: Array<{
    estado: string;
    farmacias: number;
    con_un_solo_proveedor: number;
    proveedores_promedio: number;
  }>;
  total: number;
  metadata?: MetaInfo;
  methodology?: string;
}

export interface ProductDeclinesResponse {
  items: Array<{
    producto: string;
    unidades_reciente: number;
    unidades_previa: number;
    variacion: number | null;
  }>;
  coverage?: { meses?: number; envios_recientes?: number };
  complete: boolean;
  metadata?: MetaInfo;
  methodology?: string;
}

export interface GuideDetail {
  envio: {
    nro_envio: number;
    estatus: string;
    fecha_emision: string;
    fecha_vencimiento: string;
    documentos: string;
    cod_origen: string;
    cod_destino: string;
    bultos: number;
    renglones: number;
    unidades: number;
  };
  origen: EntitySummary;
  destino: EntitySummary;
  productos: Array<{ producto: string; lote: string; cantidad: number }>;
  metadata?: MetaInfo;
}

export interface EnvioListRow {
  nro_envio: number;
  estatus: string;
  fecha_emision: string;
  fecha_vencimiento: string;
  documentos: string;
  cod_origen: string;
  cod_destino: string;
  bultos: number;
  renglones: number;
  unidades: number;
  origen_nombre: string | null;
  destino_nombre: string | null;
  origen_tipo?: string | null;
  destino_tipo?: string | null;
}

export interface EnvioListResponse {
  items: EnvioListRow[];
  count: number;
  filtered_out?: number;
  limite: number;
  offset: number;
  hasMore: boolean;
}

export interface MonitorStatus {
  available: boolean;
  worker_active?: boolean;
  status?: {
    running?: boolean;
    mode?: string;
    continuous?: { forward?: boolean; backward?: boolean; forward_target?: number; backward_floor?: number };
    checkpoints?: Record<string, { last_processed?: number; next_id?: number }>;
    power?: { mode?: string; slots?: number; gap?: number; forward_workers?: number; backward_workers?: number; historico_workers?: number };
    sessions?: Record<
      string,
      { running?: boolean; workers?: number; processed?: number; rate?: number; target_id?: number; start_id?: number }
    >;
    [key: string]: unknown;
  };
  total?: number;
  envios_por_minuto?: number;
  total_completado?: number;
  total_no_encontrada?: number;
  total_error?: number;
  forward_coverage?: number;
  forward_gap?: number;
  ultimo_fwd?: number;
  ultimo_bwd?: number;
  [key: string]: unknown;
}

/* ----------------------------- BFF ------------------------------- */

export interface BcvRate {
  code: 'USD' | 'EUR';
  label: string;
  value: number;
  updatedAt: string | null;
}

export interface BcvRatesPayload {
  source: 'BCV';
  fetchedAt: string;
  updatedAt: string | null;
  stale: boolean;
  usd: BcvRate | null;
  eur: BcvRate | null;
}

export interface TickerData {
  resumen: Resumen;
  status: AnalyticsStatus;
  latest: {
    month: string;
    envios: number;
    unidades: number;
    entidades_origen: number;
    entidades_destino: number;
  } | null;
  prev: {
    month: string;
    envios: number;
    unidades: number;
    entidades_origen: number;
    entidades_destino: number;
  } | null;
  generatedAt: string;
}

export interface TerminalData {
  meses: number;
  range?: { desde: string; hasta: string } | null;
  rango?: 'meses' | 'historico' | 'custom';
  resumen: Resumen | null;
  analyticsStatus: AnalyticsStatus | null;
  overview: OverviewResponse | null;
  details: { ORIGEN: OverviewDetails | null; DESTINO: OverviewDetails | null };
  generatedAt: string;
}

export interface DatosData {
  resumen: Resumen | null;
  analyticsStatus: AnalyticsStatus | null;
  monitor: MonitorStatus | null;
  cache: {
    entries: number;
    liveEntries: number;
    inflight: number;
    hits: number;
    misses: number;
    dedup: number;
    evictions: number;
  };
  upstream: {
    upstreamRequests: number;
    upstreamErrors: number;
    upstreamRetries: number;
    lastError: string | null;
    lastErrorAt: string | null;
    avgMs: number;
  };
  catalog: {
    loaded: boolean;
    loading: boolean;
    count: number;
    fetchedAt: string | null;
    source: string | null;
    ttlMinutes: number;
    lastError: string | null;
    staleWarning: string | null;
  };
  generatedAt: string;
}

/* --------------------------- Workspace --------------------------- */

export type Stage = 'nuevo' | 'contactado' | 'calificado' | 'propuesta' | 'cliente' | 'descartado';

export interface ListItem {
  cod_entidad: string;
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
  cod_entidad: string;
  addedAt: string;
}

export type RuleType = 'score_below' | 'score_above' | 'units_drop_pct' | 'no_activity' | 'tier_in';
export type Severity = 'alta' | 'media' | 'baja';

export interface AlertRule {
  id: string;
  name: string;
  type: RuleType;
  role: Role;
  threshold: number | null;
  tiers: string[];
  cod_entidad: string | null;
  severity: Severity;
  enabled: boolean;
  createdAt: string;
}

export interface Workspace {
  lists: ProspectList[];
  watchlist: WatchItem[];
  rules: AlertRule[];
}

export interface EntityMetrics {
  cod_entidad: string;
  razon_social: string;
  tipo: string | null;
  estado: string | null;
  scores: {
    ORIGEN: { score: number; tier: string; percentil: number; total_envios?: number; total_unidades?: number; contrapartes?: number; meses?: number } | null;
    DESTINO: { score: number; tier: string; percentil: number; total_envios?: number; total_unidades?: number; contrapartes?: number; meses?: number } | null;
  };
  activityMonths: number | null;
  signal: string | null;
  trend: {
    ORIGEN: TrendBrief | null;
    DESTINO: TrendBrief | null;
  };
}

export interface TrendBrief {
  latest_month: string | null;
  latest_envios: number | null;
  prev_envios: number | null;
  latest_unidades: number | null;
  prev_unidades: number | null;
  units_change_pct: number | null;
  envios_change_pct: number | null;
}

export interface TriggeredAlert {
  id: string;
  ruleId: string;
  ruleName: string;
  type: RuleType;
  severity: Severity;
  cod_entidad: string;
  razon_social: string;
  role: Role;
  message: string;
  value: number | string | null;
  threshold: number | string | null;
  triggeredAt: string;
}

export interface AlertsEvaluation {
  evaluatedAt: string;
  watchlist: EntityMetrics[];
  alerts: TriggeredAlert[];
  rulesActive: number;
  rulesTotal: number;
}

export interface MetaResponse {
  name: string;
  version: string;
  uptimeSec: number;
  now: string;
  config: {
    keyConfigured: boolean;
    cacheTtlMinutes: Record<string, number>;
  };
  cache: DatosData['cache'];
  upstream: DatosData['upstream'];
  catalog: DatosData['catalog'];
}

/* ----------------------------- Auth / RBAC ----------------------- */

export interface UserOverrides {
  allow: string[];
  deny: string[];
}

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  tenantId: string;
  roleId: string;
  roleName: string;
  permissions: string[];
  overrides: UserOverrides;
  active: boolean;
  createdAt: string;
  updatedAt?: string;
  lastLoginAt?: string | null;
  twoFactorEnabled?: boolean;
}

export type AdminUser = AuthUser;

export interface PermissionDef {
  key: string;
  label: string;
  module: string;
  description: string;
}

export interface RoleDef {
  id: string;
  name: string;
  description: string;
  permissions: string[];
  locked?: boolean;
}

export interface RolesResponse {
  roles: RoleDef[];
  permissions: PermissionDef[];
  modules: Array<{ module: string; permissions: PermissionDef[] }>;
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


/* ------------------------- Licencia / créditos ------------------- */

export type PremiumField = 'email' | 'telefonos' | 'direccion' | 'contacto';
export type RevealRequest = PremiumField | 'pack';

export interface CreditTransaction {
  id: string;
  at: string;
  tenantId?: string;
  userId: string;
  userName: string;
  type: 'reveal' | 'grant' | 'plan' | 'reset' | 'export' | 'config';
  credits: number;
  detail: string;
  traceId?: string;
}

export interface CostTable {
  email: number;
  telefonos: number;
  direccion: number;
  contacto: number;
  pack: number;
}

export interface WalletSummary {
  license: TenantLicense;
  credits: { dailyLimit: number; usedToday: number; remainingToday: number; revealsToday: number };
  costs: CostTable;
  costMultipliers: { visitadoresMedicos: number };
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

export interface RevealResult {
  cod_entidad: string;
  values: Partial<Record<PremiumField, string | null>>;
  newly_unlocked: PremiumField[];
  charged: number;
  request: RevealRequest;
  costMultiplier?: number;
  wallet: WalletSummary;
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

export interface AdminCreditsData {
  tenantId?: string;
  license: TenantLicense & { activeUsers: number; totalUsers: number; seatsExceeded: boolean };
  costs: CostTable;
  wallets: AdminWalletRow[];
  transactions: CreditTransaction[];
  safeguards: {
    maxRowsPerExport: number;
    dailyCatalogRows: number;
    dailyExportRows: number;
    dailyRevealsPerUser: number;
    notes: string[];
  };
  tenant?: Tenant | null;
  tenants?: Tenant[];
  suggestedLicense?: TenantLicense;
}

/* ----------------------------- CRM ------------------------------- */

export type CrmStage = 'prospeccion' | 'contactado' | 'calificado' | 'propuesta' | 'negociacion' | 'ganado' | 'perdido';
export type ActivityType = 'visita' | 'llamada' | 'whatsapp' | 'email' | 'seguimiento' | 'nota';
export type ActivityStatus = 'pendiente' | 'completada' | 'cancelada';
export type DealPriority = 'alta' | 'media' | 'baja';

export interface CrmStageDef {
  id: CrmStage;
  label: string;
  probability: number;
  open: boolean;
}

export interface CrmActivityTypeDef {
  id: ActivityType;
  label: string;
  short: string;
}

export interface CrmEmpresaResumen {
  cod_entidad: string;
  razon_social: string;
  tipo: string | null;
  estado: string | null;
  ciudad: string | null;
}

export interface CrmDeal {
  id: string;
  cod_entidad: string;
  title: string;
  ownerId: string;
  ownerName: string;
  stage: CrmStage;
  amount: number;
  currency: string;
  probability: number;
  priority: DealPriority;
  expectedCloseDate: string | null;
  products: string;
  notes: string;
  source: string;
  lostReason: string | null;
  wonAt: string | null;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
  empresa: CrmEmpresaResumen;
}

export interface CrmActivity {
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
  createdAt: string;
  updatedAt: string;
  createdBy: string;
  empresa: CrmEmpresaResumen;
}

export interface CrmOwner {
  id: string;
  name: string;
  roleName: string;
}

export interface CrmData {
  deals: CrmDeal[];
  activities: CrmActivity[];
  stages: CrmStageDef[];
  activityTypes: CrmActivityTypeDef[];
  owners: CrmOwner[];
  canViewAll: boolean;
  currentUserId: string;
}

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
    empresa_nombre?: string;
  } | null;
}

/* ---------------------------- Ruta de campo --------------------------- */

export type FieldOutcome = 'efectiva' | 'sin_gestion';

export interface FieldOutcomeReason {
  code: string;
  label: string;
  outcome: FieldOutcome;
}

export type FieldStopStatus = 'pendiente' | 'visitado';

export interface FieldRouteStop {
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
  status: FieldStopStatus;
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
  stops: FieldRouteStop[];
}

export type FieldProspectStatus = 'nuevo' | 'convertido' | 'descartado';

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
  status: FieldProspectStatus;
  ownerId: string;
  ownerName: string;
  createdAt: string;
  updatedAt: string;
}

export interface FieldCheckpoint {
  at: string;
  lat: number;
  lng: number;
  accuracy: number | null;
  distanceM?: number | null;
  withinGeofence?: boolean | null;
  alert?: boolean;
  reference?: 'cliente' | 'prospecto' | 'primera_visita' | null;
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
  checkin: FieldCheckpoint;
  checkout: FieldCheckpoint | null;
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

export type PaymentCurrency = 'USD' | 'VES' | 'MIXTO';

export interface PaymentMethodDef {
  id: string;
  label: string;
  currency: PaymentCurrency;
}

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
  available: number;
  lowStock: boolean;
  updatedAt: string;
  updatedBy: string;
}

export interface FieldClient {
  cod_entidad: string;
  razon_social: string;
  rif: string | null;
  tipo: string | null;
  estado: string;
  ciudad: string;
  zone: string;
  address: string;
  direccion: string | null;
  email: string | null;
  telefonos: string | null;
  contacto: string | null;
  locked_fields?: string[];
  geo: { lat: number; lng: number; source: string; updatedAt: string; accuracy?: number | null } | null;
  lastVisitAt: string | null;
  lastOutcome: FieldOutcome | null;
  lastReasonLabel: string | null;
  lastNotes: string;
  nextStep: string;
  visitCount: number;
  geofenceAlerts: number;
  lastPaymentAt: string | null;
  lastPaymentUsd: number;
  openDeals: number;
  pipelineUsd: number;
  pipelineVes: number;
  credit: CreditStatus;
  ownerId: string;
  ownerName: string;
}

export interface FieldSettings {
  geofenceRadiusM: number;
  lastRate: number;
}

export interface FieldSellerOption {
  id: string;
  name: string;
}

export interface FieldCreditAccount extends CreditStatus {
  razon_social: string;
  ownerId: string;
  ownerName: string;
}

export interface FieldBootstrap {
  owner: { id: string; name: string };
  today: string;
  generatedAt: string;
  canSupervise: boolean;
  settings: FieldSettings;
  outcomeReasons: FieldOutcomeReason[];
  paymentMethods: PaymentMethodDef[];
  clients: FieldClient[];
  routes: FieldRoute[];
  prospects: FieldProspect[];
  visits: FieldVisit[];
  payments: FieldPayment[];
  inventory: InventoryItem[];
  creditAccounts: Array<CreditStatus & { razon_social: string }>;
  sellers: FieldSellerOption[];
}

export interface FieldSupervisionSellerRow {
  sellerId: string;
  sellerName: string;
  routes: number;
  plannedStops: number;
  visitedStops: number;
  compliancePct: number | null;
  visits: number;
  effectiveVisits: number;
  sinGestionVisits: number;
  geofenceAlerts: number;
  avgManagementSec: number | null;
  avgTravelSec: number | null;
  collectedUsd: number;
  collectedVes: number;
  collectedEquivalentUsd: number;
  payments: number;
  clientsAssigned: number;
  clientsUnvisited21: number;
  clientsVisited21: number;
}

export interface FieldSupervisionDailyRow {
  date: string;
  sellerId: string;
  sellerName: string;
  planned: number;
  visited: number;
  pct: number;
}

export interface FieldCoveragePoint {
  cod_entidad: string;
  razon_social: string;
  zone: string;
  estado: string;
  ciudad: string;
  ownerId: string;
  ownerName: string;
  geo: { lat: number; lng: number; source: string; updatedAt: string } | null;
  lastVisitAt: string | null;
  daysSinceVisit: number | null;
  visitCount: number;
  geofenceAlerts: number;
  creditStatus: CreditState;
}

export interface FieldCoverageClient {
  cod_entidad: string;
  razon_social: string;
  rif: string | null;
  estado: string;
  ciudad: string;
  zone: string;
  geo: { lat: number; lng: number; source: string; updatedAt: string } | null;
  ownerId: string;
  ownerName: string;
  lastVisitAt: string | null;
  lastOutcome: FieldOutcome | null;
  lastReasonLabel: string | null;
  daysSinceVisit: number | null;
  visitCount: number;
  geofenceAlerts: number;
  credit: CreditStatus;
  lastPaymentAt: string | null;
}

export interface FieldZoneCoverage {
  zone: string;
  total: number;
  visited21: number;
  critical: number;
  geolocated: number;
  coveragePct: number;
}

export interface FieldSupervision {
  from: string;
  to: string;
  today: string;
  generatedAt: string;
  sellers: FieldSellerOption[];
  kpis: {
    plannedStops: number;
    visitedStops: number;
    compliancePct: number;
    totalVisits: number;
    effectiveVisits: number;
    sinGestionVisits: number;
    geofenceAlerts: number;
    avgManagementSec: number | null;
    avgTravelSec: number | null;
    clientsTotal: number;
    clientsUnvisited21: number;
    coveragePct: number;
    collectedUsd: number;
    collectedVes: number;
    collectedEquivalentUsd: number;
    payments: number;
    creditBalanceUsd: number;
    creditLimitUsd: number;
    creditOverdueUsd: number;
    creditOverdueCount: number;
    lowStockCount: number;
  };
  sellerRows: FieldSupervisionSellerRow[];
  daily: FieldSupervisionDailyRow[];
  coverage: FieldCoveragePoint[];
  zones: FieldZoneCoverage[];
  unvisitedClients: FieldCoverageClient[];
  recentVisits: FieldVisit[];
  creditAccounts: FieldCreditAccount[];
  inventory: {
    items: InventoryItem[];
    lowStock: InventoryItem[];
    totalSkus: number;
    totalUnits: number;
    availableUnits: number;
    stockValueUsd: number;
  };
}

export interface FieldSyncResultItem {
  id: string;
  ok: boolean;
  duplicate?: boolean;
  error?: string;
}

export interface FieldSyncResponse {
  ok: boolean;
  serverTime: string;
  results: {
    photos: FieldSyncResultItem[];
    prospects: FieldSyncResultItem[];
    visits: FieldSyncResultItem[];
    payments: FieldSyncResultItem[];
    routes?: FieldSyncResultItem[];
    orders?: FieldSyncResultItem[];
  };
  summary: {
    received: number;
    saved: number;
    duplicates: number;
    errors: number;
  };
}

/* ------------------- Inteligencia de farmacias ---------------------- */

export interface DrogueriaIntelOpportunity {
  cod_entidad: string;
  razon_social: string;
  edo_ciudad: string;
  estado: string;
  ciudad: string;
  tipo: string;
  esFarmacia: boolean;
  envios_mercado: number;
  proveedores: number;
  enCarteraERP: boolean;
  vendedorNombre: string | null;
  prioridadScore: number;
  prioridad: 'alta' | 'media' | 'baja';
}

export interface DrogueriaIntelSowItem {
  cod_entidad: string;
  razon_social: string;
  estado: string;
  tipo: string;
  unidades_mias: number;
  unidades_total: number;
  envios_mios: number;
  envios_total: number;
  proveedores: number;
  ultima: string;
  share: number;
  tier: string;
  brecha_unidades: number;
  enCarteraERP: boolean;
  vendedorNombre: string | null;
}

export interface DrogueriaIntelChurnItem {
  cod_entidad: string;
  razon_social: string;
  estado: string;
  unidades_reciente: number;
  unidades_previa: number;
  envios_total: number;
  dias_activos: number;
  primera: string;
  ultima: string;
  variacion: number;
  dias_sin_compra: number;
  intervalo_promedio: number;
  ratio_cadencia: number;
  riesgo: string;
  enCarteraERP: boolean;
  vendedorNombre: string | null;
}

export interface DrogueriaIntelCrossItem {
  producto: string;
  unidades_clientes: number;
  unidades_mias: number;
  oportunidad: number;
  clientes_compra: number;
}

export interface DrogueriaIntel {
  generatedAt: string;
  origin: {
    cod_entidad: string;
    razon_social: string;
    tipo: string;
    estado: string;
    ciudad: string;
    rif: string | null;
  };
  windows: { oportunidadesMeses: number; relacionesMeses: number };
  erp: {
    source: 'demo' | 'erp';
    lastSyncAt: string | null;
    accountsCount: number;
    matchedAccounts: number;
  };
  opportunities: DrogueriaIntelOpportunity[];
  opportunitySummary: {
    count: number;
    farmacias: number;
    otros: number;
    altaPrioridad: number;
    topZonas: Array<{ zona: string; farmacias: number; envios: number }>;
    disclaimer: string | null;
  };
  sow: {
    items: DrogueriaIntelSowItem[];
    total: number;
    tierCounts: Record<string, number>;
    averageShare: number;
    disclaimer: string | null;
  };
  churn: {
    items: DrogueriaIntelChurnItem[];
    total: number;
    disclaimer: string | null;
  };
  crossSell: {
    items: DrogueriaIntelCrossItem[];
    total: number;
    disclaimer: string | null;
  };
  warnings: string[];
}

/* ----------------------- Integración ERP ---------------------------- */

export interface ErpIntegrationSettings {
  originCode: string;
  originName: string;
  source: 'demo' | 'erp';
  snapshotVersion: string;
  lastSyncAt: string | null;
  lastSyncStatus: 'demo' | 'ok' | 'error';
  lastSyncMessage: string;
  integrationKeyPreview: string | null;
  integrationKeyCreatedAt: string | null;
  updatedAt: string;
}

export interface ErpIntegrationCounts {
  cuentas: number;
  productos: number;
  pedidos: number;
  cuentas_por_cobrar: number;
  cobros: number;
  inventario: number;
}

export interface TenantLicense {
  maxUsers: number;
  dailyCreditsPerUser: number;
}

export interface TenantFeatures {
  cartEnabled: boolean;
}

export interface Tenant extends TenantLicense {
  id: string;
  name: string;
  slug: string;
  active: boolean;
  cartEnabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface TenantStats {
  totalUsers: number;
  activeUsers: number;
  byRole: Record<string, number>;
}

export interface AdminTenant extends Tenant {
  stats: TenantStats;
}

export type ApiScope =
  | 'catalog:read'
  | 'contacts:reveal'
  | 'credits:read'
  | 'erp:read'
  | 'erp:write'
  | 'rates:read';

export interface ApiScopeDef {
  key: ApiScope;
  label: string;
  description: string;
}

export interface ApiKeyRecord {
  id: string;
  tenantId: string;
  name: string;
  scopes: ApiScope[];
  active: boolean;
  prefix: string;
  preview: string;
  createdAt: string;
  createdBy: string;
  createdByName: string;
  lastUsedAt: string | null;
  expiresAt: string | null;
}

export interface ApiKeysResponse {
  keys: ApiKeyRecord[];
  scopes: ApiScopeDef[];
  tenant: Tenant | null;
  tenants?: Tenant[];
  baseUrl: string;
}

export type NotificationKind = 'info' | 'success' | 'warning' | 'error';

export interface NotificationRecord {
  id: string;
  tenantId: string;
  userId: string;
  title: string;
  message: string;
  kind: NotificationKind;
  link: string | null;
  readAt: string | null;
  createdAt: string;
}

export interface WebhookRecord {
  id: string;
  tenantId: string;
  name: string;
  url: string;
  events: string[];
  active: boolean;
  secretPreview: string;
  description: string;
  createdAt: string;
  createdBy: string;
  updatedAt: string;
}

export interface WebhookEventDef {
  key: string;
  label: string;
}

export interface WebhookDelivery {
  id: string;
  webhookId: string;
  tenantId: string;
  event: string;
  url: string;
  status: 'success' | 'failed';
  statusCode: number | null;
  error: string | null;
  durationMs: number;
  attempt: number;
  createdAt: string;
}

export interface WebhooksResponse {
  webhooks: WebhookRecord[];
  deliveries: WebhookDelivery[];
  events: WebhookEventDef[];
  tenant?: Tenant | null;
  tenants?: Tenant[];
}

export interface AiUsageCounters {
  requests: number;
  localAnswers: number;
  promptTokens: number;
  completionTokens: number;
  estimatedCostUsd: number;
}

export interface AiUsageSnapshot {
  date: string;
  user: AiUsageCounters;
  tenant: AiUsageCounters;
  limits: { perUser: number; perTenant: number };
  remaining: { user: number; tenant: number };
}

export interface AiLimits {
  maxOutputTokens: number;
  temperature: number;
  maxHistoryMessages: number;
  maxQuestionChars: number;
  dailyRequestsPerUser: number;
  dailyRequestsPerTenant: number;
  timeoutMs: number;
  inputCostPerMillion: number;
  outputCostPerMillion: number;
}

export interface AiStatus {
  mode: 'auto' | 'local' | 'openrouter';
  provider: 'openrouter' | 'local';
  configured: boolean;
  openRouterConfigured: boolean;
  localFallbackEnabled: boolean;
  model: string;
  defaultModel: string;
  modeLabel: string;
  pricing: { inputPerMillion: number; outputPerMillion: number; note: string };
  limits: AiLimits;
  usage: AiUsageSnapshot;
  cheapModels: Array<{ id: string; label: string; note: string }>;
}

export interface AiChatResult {
  answer: string;
  provider: 'openrouter' | 'local';
  model: string;
  usedFallback: boolean;
  note: string | null;
  usage: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
    estimatedCostUsd: number;
  };
  today: AiUsageSnapshot;
}

export type ConnectorId = 'odoo' | 'woocommerce' | 'magento' | 'erpnext' | 'dolibarr' | 'sapb1' | 'sap_s4';

export interface ConnectorFieldDef {
  key: string;
  label: string;
  type: 'url' | 'text' | 'password' | 'select' | 'boolean';
  required?: boolean;
  secret?: boolean;
  placeholder?: string;
  help?: string;
  options?: Array<{ value: string; label: string }>;
  defaultValue?: string | boolean;
  when?: { key: string; value: string };
}

export interface ConnectorDef {
  id: ConnectorId;
  name: string;
  tagline: string;
  description: string;
  docsUrl?: string;
  fields: ConnectorFieldDef[];
  notes: string[];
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
  lastSyncCounts: Partial<ErpIntegrationCounts> | null;
  lastSyncWarnings: string[];
  updatedAt: string;
  updatedBy: string | null;
}

export interface ConnectorTestResponse {
  ok: boolean;
  message: string;
  details?: Record<string, unknown>;
  status: ErpIntegrationStatus;
}

export interface ConnectorSyncResponse {
  ok: true;
  counts: ErpIntegrationCounts;
  version: string;
  syncedAt: string;
  warnings: string[];
  connection: ErpConnectionPublic;
  status: ErpIntegrationStatus;
}

export interface ErpIntegrationStatus {
  tenantId?: string;
  settings: ErpIntegrationSettings;
  hasIntegrationKey: boolean;
  counts: ErpIntegrationCounts;
  datasetGeneratedAt: string;
  endpoint: string;
  pullConfigured: boolean;
  ranges: { ordersFrom: string; ordersTo: string };
  accounts?: Array<{ codigo: string; nombre: string; cod_entidad: string | null }>;
  tenant?: Tenant | null;
  tenants?: Tenant[];
  suggestedLicense?: TenantLicense;
  connectors?: ConnectorDef[];
  connections?: Partial<Record<ConnectorId, ErpConnectionPublic>>;
}

/* ---------------------- Tablero gerencial --------------------------- */

export interface GerenciaDashboard {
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
  topProducts: Array<{
    sku: string;
    producto: string;
    unidades: number;
    ingresosUsd: number;
    farmacias: number;
    categoria: string;
  }>;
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
  integration: {
    source: 'demo' | 'erp';
    lastSyncAt: string | null;
    lastSyncStatus: 'demo' | 'ok' | 'error';
    lastSyncMessage: string;
    version: string;
    originCode: string;
    originName: string;
    pullConfigured: boolean;
  };
  fieldOps: {
    visitas: number;
    efectivas: number;
    sinGestion: number;
    rutas: number;
    paradasPlanificadas: number;
    paradasVisitadas: number;
    cumplimientoRutaPct: number;
    cobranzaCampoUsd: number;
    alertasGeocerca: number;
  };
  crmOps: {
    oportunidadesAbiertas: number;
    pipelineUsd: number;
    pipelineVes: number;
    ganadas: number;
  };
}


/* --------------------- Visitadores médicos -------------------------- */

export interface VisitadorRankingItem {
  cod_entidad: string;
  razon_social: string;
  estado: string;
  ciudad: string;
  activo: boolean;
  posicion: number | null;
  envios: number;
  unidades: number;
  contrapartes: number;
  score: number | null;
  tier: string | null;
  ultima: string | null;
  primera: string | null;
  meses: number;
  topPct: number | null;
}

export interface VisitadoresRanking {
  summary: {
    totalVisitadores: number;
    conActividad: number;
    sinActividad: number;
    totalEnvios: number;
    totalUnidades: number;
    promedioEnviosActivos: number;
    ventanaMeses: number;
    generatedAt: string;
    warnings: string[];
  };
  items: VisitadorRankingItem[];
}

export interface VisitadorRelacion {
  cod_entidad: string;
  razon_social: string;
  tipo: string;
  estado: string;
  envios: number;
  unidades: number;
  esCanal: boolean;
}

export interface VisitadorDetail {
  visitador: VisitadorRankingItem & {
    tipo: string;
    rif: string | null;
    edo_ciudad: string | null;
    email?: string | null;
    telefonos?: string | null;
    direccion?: string | null;
    contacto?: string | null;
    locked_fields?: string[];
  };
  resumen: VisitadoresRanking['summary'];
  relaciones: VisitadorRelacion[];
  relacionesCanal: VisitadorRelacion[];
  relacionesOtras: VisitadorRelacion[];
  warnings: string[];
}


/* ------------------- Carrito local opcional y metas ---------------- */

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

export interface SalesPerformanceRow {
  sellerId: string;
  sellerName: string;
  roleName: string;
  period: string;
  salesTargetUsd: number;
  salesActualUsd: number;
  progressPct: number | null;
  collectionTargetUsd: number;
  collectionActualUsd: number;
  collectionProgressPct: number | null;
  commissionPct: number;
  bonusUsd: number;
  commissionEstimateUsd: number;
  bonusQualified: boolean;
  base: 'orders' | 'deals';
  baseLabel: string;
  wonDealsUsd: number;
  orderDocsUsd: number;
  openOrders: number;
  openQuotes: number;
  pipelineOpenUsd: number;
  openDeals: number;
  visitsMonth: number;
  paymentsMonthCount: number;
  rank: number;
  goalId: string | null;
  goalNotes: string;
}

export interface SalesPerformanceResponse {
  period: string;
  cartEnabled: boolean;
  rows: SalesPerformanceRow[];
}

export interface SellerTodayResponse {
  today: string;
  generatedAt: string;
  seller: { id: string; name: string; roleName: string };
  activities: {
    pending: number;
    overdue: number;
    today: number;
    upcoming: Array<CrmActivity & { empresa?: { razon_social?: string } }>;
  };
  route: {
    id: string;
    title: string;
    date: string;
    zone: string;
    totalStops: number;
    visitedStops: number;
    pendingStops: Array<{ id: string; name: string; address: string; zone: string; cod_entidad: string | null }>;
  } | null;
  upcomingRoutes: Array<{
    id: string;
    title: string;
    date: string;
    zone: string;
    totalStops: number;
    visitedStops: number;
  }>;
  clients: {
    total: number;
    atRisk: number;
    risk: Array<{
      cod_entidad: string;
      razon_social: string;
      zone: string;
      lastVisitAt: string | null;
      daysSinceVisit: number | null;
      creditStatus: CreditState;
      creditBalanceUsd: number;
      openDeals: number;
      priority: number;
      reason: string;
    }>;
  };
  suggestions: Array<{
    cod_entidad: string;
    name: string;
    zone: string;
    reason: string;
    kind: string;
  }>;
  goal: SalesPerformanceRow | null;
  month: {
    visits: number;
    effectiveVisits: number;
    paymentsCount: number;
    paymentsUsd: number;
    pipelineOpenUsd: number;
    openDeals: number;
  };
  orders?: {
    quotesOpen: number;
    ordersOpen: number;
    recent: Array<{
      id: string;
      number: string;
      type: SalesDocType;
      status: SalesDocStatus;
      clientName: string;
      date: string;
      totalUsd: number;
    }>;
  };
}

export interface TimelineEvent {
  id: string;
  type: 'deal' | 'activity' | 'visit' | 'payment' | 'quote' | 'order' | 'erp_order' | 'erp_invoice' | 'erp_payment';
  at: string;
  title: string;
  detail: string;
  link?: string;
  meta?: Record<string, unknown>;
}

export interface CustomerTimelineResponse {
  cod_entidad: string;
  empresa: { cod_entidad: string; razon_social: string; tipo: string | null; estado: string | null; ciudad: string | null };
  events: TimelineEvent[];
}

export interface FieldInventoryImportResult {
  imported: number;
  updated: number;
  errors: Array<{ row: number; error: string }>;
  inventory: InventoryItem[];
}

/* ------------------- Filtro maestro de catálogo -------------------- */

export interface CatalogMasterFilterConfig {
  enabled: boolean;
  excludedTypes: string[];
  excludeKeywords: string[];
  excludedCodes: string[];
  updatedAt: string;
  updatedBy: string;
}

export interface CatalogMasterFilterStats {
  totalEntities: number;
  visibleEntities: number;
  hiddenEntities: number;
  hiddenByType: Array<{ tipo: string; count: number }>;
  typeOptions: Array<{ value: string; count: number; selected: boolean }>;
  hiddenSample: Array<{ cod_sicm: string; razon_social: string; tipo: string }>;
}

export interface CatalogFilterResponse {
  config: CatalogMasterFilterConfig;
  defaults: CatalogMasterFilterConfig;
  stats: CatalogMasterFilterStats;
  catalog?: {
    count: number;
    rawCount?: number;
    hiddenCount?: number;
    fetchedAt?: string | null;
    staleWarning?: string | null;
  };
  generatedAt?: string;
}

/* ------------------- Inteligencia de negocios ---------------------- */

export interface BiInsight {
  id: string;
  category: string;
  title: string;
  detail: string;
  tone: 'positive' | 'negative' | 'warning' | 'neutral';
  value?: string;
}

export interface BiSeriesMonth {
  month: string;
  envios: number;
  unidades: number;
  entidades_origen: number;
  entidades_destino: number;
}

export interface BiEntityRow {
  cod_entidad?: string;
  razon_social: string;
  estado?: string | null;
  unidades: number;
  envios?: number;
  sharePct?: number;
}

export interface BiProductRow {
  producto: string;
  unidades: number;
  renglones: number;
  envios?: number;
  sharePct?: number;
}

export interface BiGeoRow {
  estado: string;
  unidades: number;
  envios?: number;
  sharePct?: number;
}

export interface BiCategoryRow {
  categoria: string;
  unidades: number;
  envios?: number;
  sharePct?: number;
}

export interface BiScoreRow {
  cod_entidad: string;
  razon_social: string;
  estado: string;
  rol: Role;
  tier: string;
  tier_label: string;
  score: number;
  percentil: number;
  total_envios: number;
  total_unidades: number;
  contrapartes: number;
  meses: number;
  primera: string;
  ultima: string;
}

export interface BiScoresSummary {
  role: Role;
  analyzed: number;
  total: number;
  avgScore: number | null;
  tierCounts: Array<{ tier: string; count: number }>;
  top: BiScoreRow[];
}

export interface BiRiskNode {
  cod_entidad: string;
  razon_social: string;
  estado: string;
  n_proveedores?: number;
  hhi?: number;
  top_share?: number;
  unidades?: number;
  farmacias_exclusivas?: number;
}

export interface BiMonopolioState {
  estado: string;
  farmacias: number;
  con_un_solo_proveedor: number;
  proveedores_promedio: number;
  singleProviderPct: number;
}

export interface BiResponse {
  mode: 'meses' | 'historico' | 'custom';
  meses: number;
  range: { desde: string; hasta: string } | null;
  generatedAt: string;
  analyticsStatus: AnalyticsStatus | null;
  resumen: Resumen | null;
  sourceSummary: {
    envios: number;
    detalle: number;
    entidades: number;
    fecha_min: string;
    fecha_max: string;
    distribucion_estatus: Array<{ estatus: string; n: number }>;
    distribucion_tipos: Array<{ tipo: string; n: number }>;
  } | null;
  overview: {
    series: OverviewSeriesRow[];
    range?: { desde?: string; hasta?: string } | null;
    metadata?: MetaInfo | null;
  } | null;
  details: {
    ORIGEN: OverviewDetails | null;
    DESTINO: OverviewDetails | null;
  };
  digest: {
    seriesStats: {
      monthCount: number;
      latest: BiSeriesMonth | null;
      prev: BiSeriesMonth | null;
      yoy: BiSeriesMonth | null;
      latestChangePct: number | null;
      latestUnitsChangePct: number | null;
      yoyChangePct: number | null;
      last3AvgEnvios: number;
      prev3AvgEnvios: number;
      momentumPct: number | null;
      totalEnvios: number;
      totalUnidades: number;
      avgEnviosPerMonth: number;
      avgUnidadesPerMonth: number;
      peak: BiSeriesMonth | null;
      trough: BiSeriesMonth | null;
    };
    leaders: {
      topDroguerias: BiEntityRow[];
      topFarmacias: BiEntityRow[];
      topProductos: BiProductRow[];
      geografia: BiGeoRow[];
      categorias: BiCategoryRow[];
      topDrogueriasSharePct: number | null;
      topFarmaciasSharePct: number | null;
      geographyHhi: number | null;
    };
    scores: {
      ORIGEN: BiScoresSummary;
      DESTINO: BiScoresSummary;
    };
    risk: {
      resiliencia: {
        total: number;
        analyzed: number;
        avgHhi: number | null;
        criticalCount: number;
        avgProviders: number | null;
        topRisk: BiRiskNode[];
        methodology: string;
      };
      nodosCriticos: {
        total: number;
        analyzed: number;
        top: BiRiskNode[];
        methodology: string;
      };
      monopolio: {
        total: number;
        states: BiMonopolioState[];
        methodology: string;
      };
    };
    catalog: {
      totalEntities: number;
      pharmacyEntities: number;
      states: number;
      cities: number;
      topTypes: Array<{ tipo: string; count: number }>;
      topStatesByPharmacies: Array<{ estado: string; farmacias: number; totalEntidades: number }>;
      topCitiesByPharmacies: Array<{ ciudad: string; estado: string; farmacias: number; totalEntidades: number }>;
      rawEntities?: number;
      hiddenEntities?: number;
    } | null;
    insights: BiInsight[];
  };
}
