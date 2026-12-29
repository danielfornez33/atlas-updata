import {
  BarChart3,
  BellRing,
  Briefcase,
  Building2,
  Crosshair,
  Database,
  FileText,
  Gauge,
  GitCompareArrows,
  LayoutDashboard,
  ListChecks,
  PackageSearch,
  Route,
  ShieldAlert,
  ShoppingCart,
  Plug,
  SlidersHorizontal,
  Stethoscope,
  Store,
  UserCog,
  Waypoints,
  type LucideIcon,
} from 'lucide-react';
import type { RuleType, Severity, Stage, TenantFeatures } from './types';

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  description: string;
  keywords: string;
  /** Permisos que habilitan la vista (basta con uno de ellos). */
  permission?: string[];
  badgeKey?: 'watchlist' | 'alerts' | 'lists' | 'crm';
  feature?: keyof TenantFeatures;
}

export interface NavGroup {
  title: string;
  items: NavItem[];
}

export const NAV_GROUPS: NavGroup[] = [
  {
    title: 'Mercado',
    items: [
      {
        to: '/',
        label: 'Terminal',
        icon: LayoutDashboard,
        description: 'Panorama del mercado farmacéutico, KPIs, rankings y cobertura',
        keywords: 'dashboard inicio mercado overview kpi resumen',
        permission: ['dashboard.view'],
      },
      {
        to: '/screener',
        label: 'Screener',
        icon: SlidersHorizontal,
        description: 'Ranking de actividad de mercado con filtros por tier, estado y score',
        keywords: 'ranking scores tier filtros empresas proveedores farmacias',
        permission: ['screener.view'],
      },
      {
        to: '/red',
        label: 'Mapa de red',
        icon: Waypoints,
        description: 'Grafo interactivo de relaciones comerciales origen → destino',
        keywords: 'grafo network relaciones proveedores clientes nodos',
        permission: ['network.view'],
      },
    ],
  },
  {
    title: 'Inteligencia',
    items: [
      {
        to: '/inteligencia-negocio',
        label: 'Inteligencia de negocios',
        icon: BarChart3,
        description: 'Insights ejecutivos del mercado nacional de medicamentos y comportamiento del sector',
        keywords: 'bi inteligencia negocios mercado nacional medicamentos sector insights ejecutivo administrador',
        permission: ['admin.bi.view'],
      },
      {
        to: '/monitor-productos',
        label: 'Monitor de productos',
        icon: PackageSearch,
        description: 'Precios por canal, histórico, inventario, alertas, ventas, cobertura, scorecard y descuentos',
        keywords: 'productos precios inventario alertas ventas diarias cobertura scorecard descuentos comparador historico monitor kpi',
        permission: ['products.view'],
      },
      {
        to: '/empresas',
        label: 'Directorio',
        icon: Building2,
        description: 'Buscar y explorar las 32.882 entidades del catálogo maestro',
        keywords: 'empresas companias directorio buscar farmacias droguerias catalogo',
        permission: ['directory.view'],
      },
      {
        to: '/oportunidades',
        label: 'Oportunidades',
        icon: Crosshair,
        description: 'Prospección por zona, share of wallet y cross-sell',
        keywords: 'prospeccion sow share wallet cross sell ventas cartera',
        permission: ['opportunities.view'],
      },
      {
        to: '/drogueria',
        label: 'Inteligencia de farmacias',
        icon: Store,
        description: 'Farmacias objetivo, share of wallet, ventas cruzadas y clientes en riesgo para tu droguería',
        keywords: 'drogueria farmacias objetivo share wallet cross sell ventas cruzadas recuperar clientes riesgo erp',
        permission: ['opportunities.view'],
      },
      {
        to: '/visitadores',
        label: 'Visitadores médicos',
        icon: Stethoscope,
        description: 'Ranking de visitadores médicos y su relación comercial con droguerías y distribuidores',
        keywords: 'visitadores medicos ranking droguerias relacion comercial red medica representantes',
        permission: ['opportunities.view'],
      },
      {
        to: '/riesgo',
        label: 'Radar de riesgo',
        icon: ShieldAlert,
        description: 'Resiliencia de suministro, nodos críticos, churn y caídas de producto',
        keywords: 'riesgo churn resiliencia hhi monopolio caidas productos',
        permission: ['risk.view'],
      },
      {
        to: '/comparador',
        label: 'Comparador',
        icon: GitCompareArrows,
        description: 'Comparar hasta 4 empresas lado a lado',
        keywords: 'comparar comparador benchmark versus',
        permission: ['compare.view'],
      },
    ],
  },
  {
    title: 'Operación',
    items: [
      {
        to: '/gerencia',
        label: 'Tablero gerencial',
        icon: Gauge,
        description: 'Ventas, cobranza, cartera, farmacias activas e inventario de la droguería',
        keywords: 'gerencia tablero dashboard ventas cobranza cartera aging inventario farmacias drogueria erp',
        permission: ['crm.view_all'],
      },
      {
        to: '/crm',
        label: 'CRM de ventas',
        icon: Briefcase,
        description: 'Pipeline, agenda de visitas, actividades, rendimiento y listas',
        keywords: 'crm pipeline ventas oportunidades agenda visitas actividades rendimiento listas prospectos',
        permission: ['crm.view', 'crm.manage'],
        badgeKey: 'crm',
      },
      {
        to: '/campo',
        label: 'Ruta de campo',
        icon: Route,
        description: 'Operación offline: rutero, cartera, check-in/out con geocerca, prospectos, cobranza multimoneda, crédito e inventario',
        keywords: 'campo ruta rutero visitas offline cartera prospectos geocerca cobranza credito inventario vendedor calle',
        permission: ['field.view', 'field.manage', 'field.supervise'],
      },
      {
        to: '/pedidos',
        label: 'Pedidos y cotizaciones',
        icon: ShoppingCart,
        description: 'Documentos locales de apoyo comercial, con PDF y WhatsApp',
        keywords: 'pedidos cotizaciones carrito documentos pdf whatsapp ventas local',
        permission: ['field.view', 'field.manage', 'crm.view', 'crm.manage'],
        feature: 'cartEnabled',
      },
      {
        to: '/alertas',
        label: 'Alertas',
        icon: BellRing,
        description: 'Watchlist de empresas y reglas de alerta automáticas',
        keywords: 'alertas watchlist reglas monitoreo vigilancia',
        permission: ['alerts.view', 'alerts.manage'],
        badgeKey: 'watchlist',
      },
      {
        to: '/envios',
        label: 'Envíos',
        icon: FileText,
        description: 'Trazabilidad de envíos y su detalle',
        keywords: 'envios trazabilidad despachos lotes',
        permission: ['shipments.view'],
      },
    ],
  },
  {
    title: 'Sistema',
    items: [
      {
        to: '/datos',
        label: 'Datos & cobertura',
        icon: Database,
        description: 'Estado del recolector, cobertura analítica, metodología y advertencias',
        keywords: 'datos cobertura recoleccion calidad metodologia estado',
        permission: ['data.view'],
      },
    ],
  },
  {
    title: 'Administración',
    items: [
      {
        to: '/admin',
        label: 'Administración',
        icon: UserCog,
        description: 'Usuarios, roles, créditos, integraciones ERP y registro de actividad',
        keywords: 'admin usuarios roles permisos seguridad auditoria actividad creditos integraciones erp',
        permission: ['admin.users.view', 'admin.users.manage', 'admin.roles.manage', 'admin.audit.view', 'admin.credits.view', 'admin.credits.manage', 'admin.integrations.view', 'admin.integrations.manage'],
      },
    ],
  },
];

export const PAGES: NavItem[] = NAV_GROUPS.flatMap((group) => group.items);

/* ------------------------------------------------------------------ */
/* Tiers                                                               */
/* ------------------------------------------------------------------ */

export const ALL_TIERS = ['AAA', 'AA', 'A', 'BBB', 'BB', 'B', 'C', 'D'];

const TIER_STYLES: Record<string, string> = {
  AAA: 'border-emerald-400/50 bg-emerald-400/10 text-emerald-300',
  AA: 'border-teal-300/50 bg-teal-300/10 text-teal-200',
  A: 'border-sky-400/45 bg-sky-400/10 text-sky-300',
  BBB: 'border-indigo-400/45 bg-indigo-400/10 text-indigo-300',
  BB: 'border-violet-400/45 bg-violet-400/10 text-violet-300',
  B: 'border-amber-400/45 bg-amber-400/10 text-amber-300',
  C: 'border-orange-400/45 bg-orange-400/10 text-orange-300',
  D: 'border-rose-400/45 bg-rose-400/10 text-rose-300',
};

export function tierStyle(tier: string | null | undefined): string {
  return TIER_STYLES[String(tier || '').toUpperCase()] || 'border-line-strong bg-abyss-700 text-mist-300';
}

export const TIER_COLORS: Record<string, string> = {
  AAA: 'var(--tier-aaa)',
  AA: 'var(--tier-aa)',
  A: 'var(--tier-a)',
  BBB: 'var(--tier-bbb)',
  BB: 'var(--tier-bb)',
  B: 'var(--tier-b)',
  C: 'var(--tier-c)',
  D: 'var(--tier-d)',
};

export const TIER_ORDER: Record<string, number> = { AAA: 0, AA: 1, A: 2, BBB: 3, BB: 4, B: 5, C: 6, D: 7 };

/* ------------------------------------------------------------------ */
/* Etapas CRM                                                          */
/* ------------------------------------------------------------------ */

export const STAGE_META: Record<Stage, { label: string; className: string; dot: string }> = {
  nuevo: { label: 'Nuevo', className: 'border-mist-500/40 bg-mist-500/10 text-mist-300', dot: 'var(--chart-gray)' },
  contactado: { label: 'Contactado', className: 'border-sky-400/45 bg-sky-400/10 text-sky-300', dot: 'var(--chart-blue)' },
  calificado: { label: 'Calificado', className: 'border-violet-400/45 bg-violet-400/10 text-violet-300', dot: 'var(--chart-purple)' },
  propuesta: { label: 'Propuesta', className: 'border-amber-400/45 bg-amber-400/10 text-amber-300', dot: 'var(--chart-gold)' },
  cliente: { label: 'Cliente', className: 'border-emerald-400/45 bg-emerald-400/10 text-emerald-300', dot: 'var(--chart-green)' },
  descartado: { label: 'Descartado', className: 'border-rose-400/40 bg-rose-400/10 text-rose-300', dot: 'var(--chart-red)' },
};

export const STAGES: Stage[] = ['nuevo', 'contactado', 'calificado', 'propuesta', 'cliente', 'descartado'];

/* ------------------------------------------------------------------ */
/* Riesgo / severidad                                                  */
/* ------------------------------------------------------------------ */

export const SEVERITY_META: Record<Severity, { label: string; className: string; dot: string; bar: string }> = {
  alta: { label: 'Alta', className: 'border-rose-400/50 bg-rose-400/10 text-rose-300', dot: 'var(--chart-red)', bar: 'bg-rose-400' },
  media: { label: 'Media', className: 'border-amber-400/50 bg-amber-400/10 text-amber-300', dot: 'var(--chart-gold)', bar: 'bg-amber-400' },
  baja: { label: 'Baja', className: 'border-sky-400/45 bg-sky-400/10 text-sky-300', dot: 'var(--chart-blue)', bar: 'bg-sky-400' },
};

export function churnStyle(risk: string): string {
  if (risk === 'alto') return SEVERITY_META.media.className.replace('amber', 'rose');
  if (risk === 'medio') return 'border-amber-400/50 bg-amber-400/10 text-amber-300';
  return 'border-emerald-400/45 bg-emerald-400/10 text-emerald-300';
}

export function churnLabel(risk: string): string {
  const labels: Record<string, string> = { alto: 'Alto', medio: 'Medio', bajo: 'Bajo' };
  return labels[risk] || risk;
}

export function sowTierStyle(tier: string): string {
  switch (tier) {
    case 'exclusivo':
      return 'border-emerald-400/50 bg-emerald-400/10 text-emerald-300';
    case 'primario':
      return 'border-teal-300/50 bg-teal-300/10 text-teal-200';
    case 'secundario':
      return 'border-amber-400/45 bg-amber-400/10 text-amber-300';
    default:
      return 'border-mist-500/40 bg-mist-500/10 text-mist-400';
  }
}

export function guideStatusStyle(status: string): string {
  switch (status) {
    case 'APROBADA':
      return 'border-emerald-400/45 bg-emerald-400/10 text-emerald-300';
    case 'RECIBIDA':
      return 'border-sky-400/45 bg-sky-400/10 text-sky-300';
    case 'Abierta':
      return 'border-amber-400/45 bg-amber-400/10 text-amber-300';
    case 'Anulada':
      return 'border-rose-400/45 bg-rose-400/10 text-rose-300';
    default:
      return 'border-line-strong bg-abyss-700 text-mist-300';
  }
}

/* ------------------------------------------------------------------ */
/* Reglas de alerta                                                    */
/* ------------------------------------------------------------------ */

export interface RuleTypeMeta {
  label: string;
  short: string;
  hint: string;
  needsThreshold: boolean;
  thresholdLabel: string;
  unit: string;
  defaultThreshold: number;
  defaultName: string;
}

export const RULE_META: Record<RuleType, RuleTypeMeta> = {
  score_below: {
    label: 'Score por debajo del umbral',
    short: 'Score <',
    hint: 'Se dispara cuando el score de actividad del mercado del rol elegido cae por debajo del umbral (0–100).',
    needsThreshold: true,
    thresholdLabel: 'Score mínimo',
    unit: 'pts',
    defaultThreshold: 50,
    defaultName: 'Score bajo',
  },
  score_above: {
    label: 'Score por encima del umbral',
    short: 'Score ≥',
    hint: 'Se dispara cuando el score del rol elegido alcanza o supera el umbral. Útil para priorizar cuentas de alto potencial.',
    needsThreshold: true,
    thresholdLabel: 'Score objetivo',
    unit: 'pts',
    defaultThreshold: 80,
    defaultName: 'Score alto',
  },
  units_drop_pct: {
    label: 'Caída de unidades',
    short: 'Caída %',
    hint: 'Compara las unidades del último mes con actividad frente al mes anterior del rol elegido. Se dispara si la caída es igual o mayor al umbral.',
    needsThreshold: true,
    thresholdLabel: 'Caída mínima',
    unit: '%',
    defaultThreshold: 30,
    defaultName: 'Caída de unidades',
  },
  no_activity: {
    label: 'Baja actividad',
    short: 'Actividad',
    hint: 'Se dispara si la empresa registra menos meses con actividad que el umbral en los últimos 12 meses.',
    needsThreshold: true,
    thresholdLabel: 'Meses mínimos',
    unit: 'meses',
    defaultThreshold: 2,
    defaultName: 'Baja actividad',
  },
  tier_in: {
    label: 'Tier objetivo',
    short: 'Tier',
    hint: 'Se dispara cuando el tier de actividad de la empresa está dentro de los seleccionados.',
    needsThreshold: false,
    thresholdLabel: '',
    unit: '',
    defaultThreshold: 0,
    defaultName: 'Tier objetivo',
  },
};

export const CHART = {
  grid: 'var(--chart-grid)',
  axis: 'var(--chart-axis)',
  signal: 'var(--chart-blue)',
  amber: 'var(--chart-gold)',
  violet: 'var(--chart-purple)',
  sky: 'var(--chart-sky)',
  pos: 'var(--chart-green)',
  neg: 'var(--chart-red)',
  mist: 'var(--chart-gray)',
  orange: 'var(--chart-orange)',
};
