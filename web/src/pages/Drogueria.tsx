import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowUpRight,
  Briefcase,
  Building2,
  Clock,
  Copy,
  Crosshair,
  Filter,
  Info,
  ListPlus,
  MapPin,
  Package,
  RefreshCw,
  Search,
  Share2,
  ShieldCheck,
  Sparkles,
  Star,
  TrendingUp,
  TriangleAlert,
  Users,
} from 'lucide-react';
import { api } from '../lib/api';
import { useAsync } from '../lib/hooks';
import { useApp } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { CHART, sowTierStyle } from '../lib/constants';
import { cn, fmtCompact, fmtInt, fmtShare, timeAgo } from '../lib/format';
import type { DrogueriaIntel, EntitySummary } from '../lib/types';
import {
  Badge,
  EmptyState,
  ErrorBlock,
  MiniBar,
  Panel,
  Skeleton,
  StatCard,
} from '../components/ui';
import { Link } from 'react-router-dom';

type Tab = 'objetivo' | 'sow' | 'cross' | 'churn';
const TABS: Array<{ id: Tab; label: string; icon: typeof Crosshair }> = [
  { id: 'objetivo', label: 'Farmacias objetivo', icon: Crosshair },
  { id: 'sow', label: 'Share of wallet', icon: Share2 },
  { id: 'cross', label: 'Ventas cruzadas', icon: Package },
  { id: 'churn', label: 'Recuperar clientes', icon: TriangleAlert },
];
const SOW_TIERS = ['exclusivo', 'primario', 'secundario', 'marginal'];

function priorityStyle(priority: string): string {
  if (priority === 'alta') return 'border-signal/45 bg-signal/10 text-signal-bright';
  if (priority === 'media') return 'border-amber-400/45 bg-amber-400/10 text-amber-300';
  return 'border-line-strong bg-abyss-800 text-mist-400';
}

function churnStyle(risk: string): string {
  if (risk === 'alto') return 'border-rose-400/50 bg-rose-400/10 text-rose-300';
  if (risk === 'medio') return 'border-amber-400/50 bg-amber-400/10 text-amber-300';
  return 'border-emerald-400/45 bg-emerald-400/10 text-emerald-300';
}

function churnLabel(risk: string): string {
  return risk === 'alto' ? 'Riesgo alto' : risk === 'medio' ? 'Riesgo medio' : 'Riesgo bajo';
}

function riskRank(risk: string): number {
  return risk === 'alto' ? 0 : risk === 'medio' ? 1 : 2;
}

export default function DrogueriaPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { toast, workspace, addWatch, removeWatch, openAddToList } = useApp();
  const { can } = useAuth();
  const canWatch = can('alerts.manage');
  const canList = can('crm.manage');
  const canCrm = can('crm.manage');
  const canGerencia = can('crm.view_all');
  const canIntegrations = can('admin.integrations.manage');
  const canAdmin = can(['admin.integrations.view', 'admin.integrations.manage']);

  const tabParam = searchParams.get('tab') ?? '';
  const tab: Tab = (['objetivo', 'sow', 'cross', 'churn'].includes(tabParam) ? tabParam : 'objetivo') as Tab;
  const patch = (values: Record<string, string | null>) => {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        for (const [key, value] of Object.entries(values)) {
          if (value === null || value === '') next.delete(key);
          else next.set(key, value);
        }
        return next;
      },
      { replace: true },
    );
  };

  const state = useAsync<DrogueriaIntel>(() => api.get<DrogueriaIntel>('/drogueria/intel'), []);
  const data = state.data;

  /* Filtros: farmacias objetivo */
  const [oppSearch, setOppSearch] = useState('');
  const [oppZone, setOppZone] = useState('');
  const [oppPriority, setOppPriority] = useState('');
  const [includeOthers, setIncludeOthers] = useState(false);
  const [oppLimit, setOppLimit] = useState(40);

  /* Filtros: share of wallet */
  const [sowTier, setSowTier] = useState('');
  const [sowSearch, setSowSearch] = useState('');

  /* Filtros: recuperar clientes */
  const [churnRisk, setChurnRisk] = useState('');
  const [churnSearch, setChurnSearch] = useState('');

  /* Cross-sell */
  const [crossLimit, setCrossLimit] = useState(30);

  const watched = useMemo(
    () => new Set((workspace?.watchlist ?? []).map((item) => item.cod_entidad)),
    [workspace],
  );

  const farmacias = useMemo(() => (data?.opportunities ?? []).filter((item) => item.esFarmacia), [data]);
  const oppZones = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of farmacias) {
      const zone = [item.estado, item.ciudad].filter(Boolean).join(' / ') || 'Sin zona';
      counts.set(zone, (counts.get(zone) ?? 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1]);
  }, [farmacias]);
  const priorityCounts = useMemo(() => {
    const counts: Record<string, number> = { alta: 0, media: 0, baja: 0 };
    for (const item of farmacias) counts[item.prioridad] = (counts[item.prioridad] ?? 0) + 1;
    return counts;
  }, [farmacias]);

  const filteredOpps = useMemo(() => {
    const query = oppSearch.trim().toLowerCase();
    const maxEnvios = Math.max(1, ...farmacias.map((item) => item.envios_mercado));
    void maxEnvios;
    return (data?.opportunities ?? [])
      .filter((item) => {
        if (!includeOthers && !item.esFarmacia) return false;
        if (oppZone && ([item.estado, item.ciudad].filter(Boolean).join(' / ') || 'Sin zona') !== oppZone) return false;
        if (oppPriority && item.prioridad !== oppPriority) return false;
        if (!query) return true;
        return `${item.razon_social} ${item.cod_entidad} ${item.tipo} ${item.edo_ciudad}`.toLowerCase().includes(query);
      })
      .sort((a, b) => b.prioridadScore - a.prioridadScore || b.envios_mercado - a.envios_mercado);
  }, [data, farmacias, includeOthers, oppPriority, oppSearch, oppZone]);
  const maxOppEnvios = Math.max(1, ...filteredOpps.map((item) => item.envios_mercado));

  const filteredSow = useMemo(() => {
    const query = sowSearch.trim().toLowerCase();
    return (data?.sow.items ?? [])
      .filter((item) => {
        if (sowTier && item.tier !== sowTier) return false;
        if (!query) return true;
        return `${item.razon_social} ${item.cod_entidad} ${item.estado} ${item.tipo} ${item.vendedorNombre ?? ''}`.toLowerCase().includes(query);
      })
      .sort((a, b) => b.brecha_unidades - a.brecha_unidades || a.share - b.share);
  }, [data, sowSearch, sowTier]);

  const maxBrecha = Math.max(1, ...filteredSow.map((item) => item.brecha_unidades));

  const filteredChurn = useMemo(() => {
    const query = churnSearch.trim().toLowerCase();
    return (data?.churn.items ?? [])
      .filter((item) => {
        if (churnRisk && item.riesgo !== churnRisk) return false;
        if (!query) return true;
        return `${item.razon_social} ${item.cod_entidad} ${item.estado} ${item.vendedorNombre ?? ''}`.toLowerCase().includes(query);
      })
      .sort(
        (a, b) =>
          riskRank(a.riesgo) - riskRank(b.riesgo) ||
          b.dias_sin_compra - a.dias_sin_compra ||
          b.unidades_previa - a.unidades_previa,
      );
  }, [churnRisk, churnSearch, data]);

  const churnCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const item of data?.churn.items ?? []) counts[item.riesgo] = (counts[item.riesgo] ?? 0) + 1;
    return counts;
  }, [data]);

  const crossItems = data?.crossSell.items ?? [];
  const maxCrossOpp = Math.max(1, ...crossItems.map((item) => item.oportunidad));
  const suggestions = useMemo(() => {
    const items: Array<{ summary: string; product: string }> = [];
    if (!data) return items;
    if (data.opportunitySummary.farmacias > 0) {
      items.push({
        summary: `Hay ${fmtInt(data.opportunitySummary.farmacias)} farmacias en tu zona sin relación reciente observada; ${fmtInt(data.opportunitySummary.altaPrioridad)} son prioridad alta.`,
        product: 'Farmacias objetivo',
      });
    }
    if (data.sow.items.length > 0) {
      const lowShare = data.sow.items.filter((item) => item.tier === 'marginal' || item.tier === 'secundario').length;
      if (lowShare > 0) {
        items.push({
          summary: `${fmtInt(lowShare)} clientes del top analizado tienen share secundario o marginal: hay espacio para crecer share of wallet.`,
          product: 'Share of wallet',
        });
      }
    }
    const topCross = [...crossItems].sort((a, b) => b.oportunidad - a.oportunidad)[0];
    if (topCross) {
      items.push({
        summary: `Tu mayor oportunidad de venta cruzada es «${topCross.producto.slice(0, 64)}${topCross.producto.length > 64 ? '…' : ''}» (${fmtCompact(topCross.oportunidad)} unidades potenciales).`,
        product: 'Ventas cruzadas',
      });
    }
    if (data.churn.items.length > 0) {
      items.push({
        summary: `${fmtInt(data.churn.total)} clientes muestran señales de inactividad; ${fmtInt(churnCounts.alto ?? 0)} del top están en riesgo alto.`,
        product: 'Recuperar clientes',
      });
    }
    return items;
  }, [churnCounts, crossItems, data]);

  const toggleWatch = async (entity: EntitySummary) => {
    try {
      if (watched.has(entity.cod_entidad)) await removeWatch(entity.cod_entidad);
      else await addWatch([entity.cod_entidad]);
    } catch (error) {
      toast(error instanceof Error ? error.message : 'No se pudo actualizar la watchlist', 'error');
    }
  };

  const createOpportunity = (cod: string) => {
    navigate(`/crm?tab=pipeline&nuevo=1&cod=${encodeURIComponent(cod)}`);
  };

  const copyProduct = async (product: string) => {
    try {
      await navigator.clipboard.writeText(product);
      toast('Producto copiado al portapapeles', 'success');
    } catch {
      toast('No se pudo copiar el producto', 'error');
    }
  };

  const origin = data?.origin ?? null;
  const activeCount = tab === 'objetivo' ? filteredOpps.length : tab === 'sow' ? filteredSow.length : tab === 'cross' ? crossItems.length : filteredChurn.length;

  return (
    <div className="animate-fade-up space-y-4">
      {/* Encabezado */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="label mb-1.5">Inteligencia comercial · Droguería</div>
          <h1 className="text-[24px] font-semibold tracking-[-0.01em] text-mist-50 lg:text-[27px]">Inteligencia de farmacias</h1>
          <p className="mt-1 max-w-3xl text-[12.5px] leading-relaxed text-mist-500">
            Detecta farmacias de tu zona que aún no atiendes, mide tu participación en cada cliente y descubre productos que ya
            compran tus farmacias para venderles más. La cartera de tu ERP se cruza con la analítica de mercado para priorizar acciones.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="btn btn-sm" onClick={state.reload} disabled={state.loading}>
            <RefreshCw className={cn('h-3.5 w-3.5', state.loading && 'animate-spin')} /> Actualizar
          </button>
          {canGerencia && (
            <Link to="/gerencia" className="btn btn-sm btn-primary">
              <TrendingUp className="h-3.5 w-3.5" /> Tablero gerencial
            </Link>
          )}
        </div>
      </div>

      {/* Tarjeta de origen / mi droguería */}
      <Panel bodyClassName="p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-signal/35 bg-signal/10 text-signal">
              <Building2 className="h-5 w-5" strokeWidth={1.8} />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[14px] font-semibold text-mist-50">{origin?.razon_social ?? 'Cargando droguería…'}</span>
                {origin && <Badge className="border-signal/35 bg-signal/10 text-signal-bright">{origin.tipo || 'Droguería'}</Badge>}
                {origin && <Badge className="border-line-strong bg-abyss-800 text-mist-300">#{origin.cod_entidad}</Badge>}
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-mist-500">
                {origin && (origin.estado || origin.ciudad) && (
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="h-3 w-3" /> {[origin.estado, origin.ciudad].filter(Boolean).join(' · ')}
                  </span>
                )}
                {origin?.rif && <span>RIF {origin.rif}</span>}
                <span>Oportunidades: últimos {data?.windows.oportunidadesMeses ?? 12} meses</span>
                <span>Share y cross-sell: últimos {data?.windows.relacionesMeses ?? 6} meses</span>
              </div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {data && (
              <span
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[10.5px] font-medium',
                  data.erp.source === 'demo'
                    ? 'border-amber-400/40 bg-amber-400/10 text-amber-300'
                    : 'border-emerald-400/35 bg-emerald-400/10 text-emerald-300',
                )}
                title={data.erp.lastSyncAt ? `Última sincronización ${timeAgo(data.erp.lastSyncAt)}` : 'Snapshot de demostración'}
              >
                <ShieldCheck className="h-3 w-3" />
                {data.erp.source === 'demo' ? 'ERP en modo demo' : 'ERP conectado'}
                {' · '}
                {fmtInt(data.erp.accountsCount)} cuenta(s)
              </span>
            )}
            {canAdmin && (
              <Link to="/admin?tab=integrations" className="btn btn-xs btn-ghost">
                Configurar integración <ArrowUpRight className="h-3 w-3" />
              </Link>
            )}
          </div>
        </div>
      </Panel>

      {state.loading && !data ? (
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          {[0, 1, 2, 3].map((index) => (
            <Skeleton key={index} className="h-28" />
          ))}
        </div>
      ) : state.error && !data ? (
        <ErrorBlock message={state.error} onRetry={state.reload} />
      ) : data ? (
        <>
          {/* KPIs */}
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            <StatCard
              label="Farmacias objetivo"
              value={fmtInt(data.opportunitySummary.farmacias)}
              sub={`${fmtInt(data.opportunitySummary.altaPrioridad)} de prioridad alta · ${fmtInt(data.opportunitySummary.topZonas.length)} zona(s) con actividad`}
              icon={Crosshair}
              tone="signal"
            />
            <StatCard
              label="Clientes en cartera analizada"
              value={fmtInt(data.sow.total)}
              sub={`Share promedio ${fmtShare(data.sow.averageShare)} · top ${fmtInt(data.sow.items.length)} clientes`}
              icon={Share2}
              tone="violet"
            />
            <StatCard
              label="Oportunidades cross-sell"
              value={fmtInt(data.crossSell.total)}
              sub="Productos que compran tus clientes y aún no despachas"
              icon={Package}
              tone="amber"
            />
            <StatCard
              label="Clientes en riesgo de fuga"
              value={fmtInt(data.churn.total)}
              sub={`Top ${fmtInt(data.churn.items.length)} analizados · ${fmtInt(churnCounts.alto ?? 0)} en riesgo alto`}
              icon={TriangleAlert}
              tone="neg"
            />
          </div>

          {data.warnings.length > 0 && (
            <div className="flex items-start gap-2 rounded-lg border border-amber/30 bg-amber/[0.06] px-3.5 py-2.5 text-[11.5px] leading-relaxed text-amber-soft">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>Algunas fuentes de mercado no respondieron: {data.warnings.join(' · ')}. Se muestran los datos disponibles.</span>
            </div>
          )}

          {/* Playbook / siguiente acción */}
          {suggestions.length > 0 && (
            <Panel title="Qué hacer con estos datos" eyebrow="Sugerencias priorizadas para tu equipo comercial" icon={Sparkles} bodyClassName="p-0">
              <ul className="divide-y divide-line/60">
                {suggestions.map((suggestion) => (
                  <li key={suggestion.product} className="flex items-start gap-2.5 px-4 py-2.5 text-[12px] leading-snug text-mist-300">
                    <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-signal" />
                    <span className="flex-1">{suggestion.summary}</span>
                  </li>
                ))}
              </ul>
            </Panel>
          )}

          {/* Pestañas */}
          <div className="flex flex-wrap items-center gap-1 border-b border-line">
            {TABS.map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              const count =
                item.id === 'objetivo'
                  ? data.opportunitySummary.farmacias
                  : item.id === 'sow'
                    ? data.sow.total
                    : item.id === 'cross'
                      ? data.crossSell.total
                      : data.churn.total;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => patch({ tab: item.id === 'objetivo' ? null : item.id })}
                  className={cn(
                    '-mb-px flex items-center gap-2 border-b-2 px-3.5 py-2.5 text-[12.5px] font-medium transition-colors',
                    active ? 'border-signal text-mist-50' : 'border-transparent text-mist-500 hover:text-mist-200',
                  )}
                >
                  <Icon className={cn('h-3.5 w-3.5', active ? 'text-signal' : 'text-mist-600')} strokeWidth={1.8} />
                  {item.label}
                  <span className="nums rounded border border-line bg-abyss-900 px-1.5 py-0.5 font-mono text-[9.5px] text-mist-400">
                    {fmtInt(count)}
                  </span>
                </button>
              );
            })}
          </div>

          {state.error && (
            <div className="flex items-center gap-2 rounded-lg border border-amber/30 bg-amber/[0.06] px-3 py-2 text-[11.5px] text-amber-soft">
              <Info className="h-3.5 w-3.5" /> No se pudo actualizar: {state.error}. Se muestra la última información disponible.
            </div>
          )}

          {/* ------------------------- Farmacias objetivo ------------------------- */}
          {tab === 'objetivo' && (
            <div className="space-y-3">
              <Panel bodyClassName="space-y-3 p-3.5">
                <div className="grid gap-3 lg:grid-cols-12 lg:items-end">
                  <div className="lg:col-span-5">
                    <div className="label mb-2">Buscar farmacia</div>
                    <div className="relative">
                      <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-mist-500" />
                      <input
                        className="input !pl-8"
                        placeholder="Nombre, RIF/código, municipio o tipo…"
                        value={oppSearch}
                        onChange={(event) => setOppSearch(event.target.value)}
                        aria-label="Buscar farmacia objetivo"
                      />
                    </div>
                  </div>
                  <div className="lg:col-span-3">
                    <label className="label mb-2" htmlFor="opp-zone">
                      Zona
                    </label>
                    <select id="opp-zone" className="input" value={oppZone} onChange={(event) => setOppZone(event.target.value)}>
                      <option value="">Todas las zonas</option>
                      {oppZones.map(([zone, count]) => (
                        <option key={zone} value={zone}>
                          {zone} ({count})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="lg:col-span-4">
                    <div className="label mb-2">Prioridad</div>
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        className={cn(
                          'rounded-md border px-2 py-1 font-mono text-[10px] uppercase tracking-wider transition-colors',
                          !oppPriority ? 'border-signal/45 bg-signal/10 text-signal-bright' : 'border-line bg-abyss-925 text-mist-500 hover:text-mist-200',
                        )}
                        onClick={() => setOppPriority('')}
                      >
                        Todas ({farmacias.length})
                      </button>
                      {(['alta', 'media', 'baja'] as const).map((priority) => (
                        <button
                          key={priority}
                          type="button"
                          disabled={!priorityCounts[priority]}
                          className={cn(
                            'rounded-md border px-2 py-1 font-mono text-[10px] uppercase tracking-wider transition-colors disabled:cursor-not-allowed disabled:opacity-40',
                            oppPriority === priority ? priorityStyle(priority) : 'border-line bg-abyss-925 text-mist-400 hover:text-mist-100',
                          )}
                          onClick={() => setOppPriority(oppPriority === priority ? '' : priority)}
                        >
                          {priority} ({priorityCounts[priority] ?? 0})
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="flex items-center gap-1.5 text-[11px] text-mist-500">
                      <Filter className="h-3.5 w-3.5" /> Zonas con más oportunidad:
                    </span>
                    {data.opportunitySummary.topZonas.slice(0, 5).map((zone) => (
                      <button
                        key={zone.zona}
                        type="button"
                        onClick={() => setOppZone(oppZone === zone.zona ? '' : zone.zona)}
                        className={cn(
                          'rounded-md border px-2 py-0.5 text-[10.5px] transition-colors',
                          oppZone === zone.zona
                            ? 'border-signal/45 bg-signal/10 text-signal-bright'
                            : 'border-line bg-abyss-925 text-mist-400 hover:text-mist-100',
                        )}
                        title={`${fmtInt(zone.farmacias)} farmacia(s) · ${fmtInt(zone.envios)} envíos de mercado`}
                      >
                        {zone.zona} <span className="nums opacity-70">({zone.farmacias})</span>
                      </button>
                    ))}
                  </div>
                  <label className="flex cursor-pointer items-center gap-2 text-[11px] text-mist-400">
                    <input
                      type="checkbox"
                      className="h-3.5 w-3.5 accent-[var(--brand-bg)]"
                      checked={includeOthers}
                      onChange={(event) => setIncludeOthers(event.target.checked)}
                    />
                    Incluir droguerías y otros negocios
                  </label>
                </div>
              </Panel>

              <Panel noPadding>
                {filteredOpps.length === 0 ? (
                  <EmptyState
                    icon={Crosshair}
                    title="Sin farmacias objetivo con estos filtros"
                    description="Prueba con otra zona, otra prioridad o incluye otros negocios. Si la fuente de mercado no responde, revisa los avisos superiores."
                  />
                ) : (
                  <>
                    <div className="overflow-x-auto">
                      <table className="table-shell">
                        <thead>
                          <tr>
                            <th className="w-10">#</th>
                            <th>Farmacia / negocio</th>
                            <th>Ubicación</th>
                            <th>Prioridad</th>
                            <th>Actividad de mercado</th>
                            <th className="text-right">Proveedores</th>
                            <th>ERP</th>
                            <th className="w-[150px] text-right">Acciones</th>
                          </tr>
                        </thead>
                        <tbody>
                          {filteredOpps.slice(0, oppLimit).map((item, index) => {
                            const isWatched = watched.has(item.cod_entidad);
                            const entitySummary: EntitySummary = {
                              cod_entidad: item.cod_entidad,
                              razon_social: item.razon_social,
                              tipo: item.tipo,
                              estado: item.estado,
                              ciudad: item.ciudad,
                            } as EntitySummary;
                            return (
                              <tr key={item.cod_entidad} className="cursor-pointer" onClick={() => navigate(`/empresas/${item.cod_entidad}`)}>
                                <td className="nums font-mono text-[10.5px] text-mist-500">{String(index + 1).padStart(2, '0')}</td>
                                <td className="max-w-[320px]">
                                  <div className="line-clamp-1 text-[12.5px] font-medium text-mist-50">{item.razon_social}</div>
                                  <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] text-mist-500">
                                    <span className="font-mono">#{item.cod_entidad}</span>
                                    {item.tipo && <span>{item.tipo}</span>}
                                  </div>
                                </td>
                                <td className="whitespace-nowrap text-[11.5px] text-mist-300">{item.edo_ciudad || '—'}</td>
                                <td>
                                  <div className="flex items-center gap-1.5">
                                    <span className={cn('rounded border px-1.5 py-0.5 text-[10px] font-semibold uppercase', priorityStyle(item.prioridad))}>
                                      {item.prioridad}
                                    </span>
                                    <span className="nums font-mono text-[10.5px] text-mist-400">{item.prioridadScore}</span>
                                  </div>
                                </td>
                                <td>
                                  <div className="flex items-center gap-2">
                                    <div className="w-24">
                                      <MiniBar value={item.envios_mercado} max={maxOppEnvios} color={CHART.signal} height={4} />
                                    </div>
                                    <span className="nums font-mono text-[11px] text-mist-200">{fmtInt(item.envios_mercado)}</span>
                                  </div>
                                </td>
                                <td className="nums text-right font-mono text-[11.5px] text-mist-300">{fmtInt(item.proveedores)}</td>
                                <td>
                                  {item.enCarteraERP ? (
                                    <span className="inline-flex flex-col">
                                      <span className="inline-flex w-fit items-center gap-1 rounded border border-emerald-400/35 bg-emerald-400/10 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300">
                                        <Users className="h-3 w-3" /> En cartera
                                      </span>
                                      {item.vendedorNombre && <span className="mt-0.5 text-[10px] text-mist-500">{item.vendedorNombre}</span>}
                                    </span>
                                  ) : (
                                    <span className="text-[10.5px] text-mist-600">Prospecto</span>
                                  )}
                                </td>
                                <td onClick={(event) => event.stopPropagation()}>
                                  <div className="flex items-center justify-end gap-0.5">
                                    {canWatch && (
                                      <button
                                        type="button"
                                        className={cn('btn btn-xs btn-ghost !px-1.5', isWatched && 'text-amber')}
                                        title={isWatched ? 'Quitar de la watchlist' : 'Añadir a la watchlist'}
                                        onClick={() => void toggleWatch(entitySummary)}
                                      >
                                        <Star className={cn('h-3.5 w-3.5', isWatched && 'fill-amber')} />
                                      </button>
                                    )}
                                    {canList && (
                                      <button
                                        type="button"
                                        className="btn btn-xs btn-ghost !px-1.5"
                                        title="Añadir a una lista"
                                        onClick={() => openAddToList([item.cod_entidad], item.razon_social)}
                                      >
                                        <ListPlus className="h-3.5 w-3.5" />
                                      </button>
                                    )}
                                    {canCrm && (
                                      <button
                                        type="button"
                                        className="btn btn-xs btn-ghost !px-1.5"
                                        title="Crear oportunidad en el CRM"
                                        onClick={() => createOpportunity(item.cod_entidad)}
                                      >
                                        <Briefcase className="h-3.5 w-3.5" />
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      className="btn btn-xs btn-ghost !px-1.5"
                                      title="Abrir ficha 360"
                                      onClick={() => navigate(`/empresas/${item.cod_entidad}`)}
                                    >
                                      <ArrowUpRight className="h-3.5 w-3.5" />
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-4 py-3 text-[10.5px] text-mist-500">
                      <span>
                        Mostrando {fmtInt(Math.min(filteredOpps.length, oppLimit))} de {fmtInt(filteredOpps.length)} farmacias/negocios con estos filtros.
                        {data.opportunitySummary.disclaimer ? ` ${data.opportunitySummary.disclaimer}` : ''}
                      </span>
                      {filteredOpps.length > oppLimit && (
                        <button type="button" className="btn btn-xs" onClick={() => setOppLimit((value) => value + 40)}>
                          Mostrar más
                        </button>
                      )}
                    </div>
                  </>
                )}
              </Panel>
            </div>
          )}

          {/* ---------------------------- Share of wallet ---------------------------- */}
          {tab === 'sow' && (
            <Panel noPadding>
              <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
                <div className="relative min-w-[210px] flex-1 sm:max-w-xs">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-mist-500" />
                  <input
                    className="input !pl-8"
                    placeholder="Buscar cliente por nombre, estado o vendedor…"
                    value={sowSearch}
                    onChange={(event) => setSowSearch(event.target.value)}
                    aria-label="Buscar cliente en share of wallet"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    className={cn(
                      'rounded-md border px-2 py-1 font-mono text-[10px] uppercase tracking-wider transition-colors',
                      !sowTier ? 'border-signal/45 bg-signal/10 text-signal-bright' : 'border-line bg-abyss-925 text-mist-500 hover:text-mist-200',
                    )}
                    onClick={() => setSowTier('')}
                  >
                    Todos ({data.sow.items.length})
                  </button>
                  {SOW_TIERS.map((tier) => (
                    <button
                      key={tier}
                      type="button"
                      disabled={!data.sow.tierCounts[tier]}
                      onClick={() => setSowTier(sowTier === tier ? '' : tier)}
                      className={cn(
                        'rounded-md border px-2 py-1 font-mono text-[10px] uppercase tracking-wider transition-all disabled:cursor-not-allowed disabled:opacity-40',
                        sowTier === tier ? sowTierStyle(tier) : 'border-line bg-abyss-925 text-mist-400 hover:text-mist-100',
                      )}
                    >
                      {tier} ({data.sow.tierCounts[tier] ?? 0})
                    </button>
                  ))}
                </div>
                <span className="ml-auto text-[10.5px] text-mist-500">
                  {fmtInt(data.sow.total)} clientes en cartera · share promedio {fmtShare(data.sow.averageShare)}
                </span>
              </div>
              {filteredSow.length === 0 ? (
                <EmptyState
                  icon={Share2}
                  title="Sin clientes para este análisis"
                  description="No se observaron compras de clientes hacia esta droguería en los últimos 6 meses, o no hay clientes en el tier/búsqueda seleccionados."
                />
              ) : (
                <>
                  <div className="overflow-x-auto">
                    <table className="table-shell">
                      <thead>
                        <tr>
                          <th className="w-10">#</th>
                          <th>Cliente</th>
                          <th>Tier</th>
                          <th className="w-[16%]">Share of wallet</th>
                          <th className="text-right">Unidades mías / total</th>
                          <th>Brecha de unidades</th>
                          <th className="text-right">Proveedores</th>
                          <th>Última</th>
                          <th className="w-[118px] text-right">Acciones</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredSow.slice(0, 70).map((item, index) => {
                          const isWatched = watched.has(item.cod_entidad);
                          const entitySummary: EntitySummary = {
                            cod_entidad: item.cod_entidad,
                            razon_social: item.razon_social,
                            tipo: item.tipo,
                            estado: item.estado,
                          } as EntitySummary;
                          return (
                            <tr key={item.cod_entidad} className="cursor-pointer" onClick={() => navigate(`/empresas/${item.cod_entidad}`)}>
                              <td className="nums font-mono text-[10.5px] text-mist-500">{String(index + 1).padStart(2, '0')}</td>
                              <td className="max-w-[290px]">
                                <div className="line-clamp-1 text-[12.5px] font-medium text-mist-50">{item.razon_social}</div>
                                <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[10px] text-mist-500">
                                  <span className="font-mono">#{item.cod_entidad}</span>
                                  {item.tipo && <span>{item.tipo}</span>}
                                  {item.vendedorNombre && <span className="text-mist-400">· {item.vendedorNombre}</span>}
                                </div>
                              </td>
                              <td>
                                <span className={cn('rounded border px-1.5 py-0.5 text-[10px] font-semibold uppercase', sowTierStyle(item.tier))}>
                                  {item.tier}
                                </span>
                              </td>
                              <td>
                                <div className="flex items-center gap-2">
                                  <div className="w-20">
                                    <MiniBar
                                      value={item.share * 100}
                                      max={100}
                                      color={item.share >= 0.8 ? 'var(--success-fg)' : item.share >= 0.3 ? CHART.amber : CHART.neg}
                                      height={4}
                                    />
                                  </div>
                                  <span className="nums font-mono text-[11px] text-mist-200">{fmtShare(item.share)}</span>
                                </div>
                              </td>
                              <td className="nums whitespace-nowrap text-right font-mono text-[11px] text-mist-300">
                                {fmtCompact(item.unidades_mias)} <span className="text-mist-600">/</span> {fmtCompact(item.unidades_total)}
                              </td>
                              <td>
                                <div className="flex items-center gap-2">
                                  <div className="w-20">
                                    <MiniBar value={item.brecha_unidades} max={maxBrecha} color={CHART.signal} height={4} />
                                  </div>
                                  <span className="nums font-mono text-[10.5px] text-mist-400">{fmtCompact(item.brecha_unidades)}</span>
                                </div>
                              </td>
                              <td className="nums text-right font-mono text-[11.5px] text-mist-300">{fmtInt(item.proveedores)}</td>
                              <td className="whitespace-nowrap text-[11px] text-mist-400">{item.ultima || '—'}</td>
                              <td onClick={(event) => event.stopPropagation()}>
                                <div className="flex items-center justify-end gap-0.5">
                                  {canWatch && (
                                    <button
                                      type="button"
                                      className={cn('btn btn-xs btn-ghost !px-1.5', isWatched && 'text-amber')}
                                      title={isWatched ? 'Quitar de la watchlist' : 'Añadir a la watchlist'}
                                      onClick={() => void toggleWatch(entitySummary)}
                                    >
                                      <Star className={cn('h-3.5 w-3.5', isWatched && 'fill-amber')} />
                                    </button>
                                  )}
                                  {canList && (
                                    <button
                                      type="button"
                                      className="btn btn-xs btn-ghost !px-1.5"
                                      title="Añadir a una lista"
                                      onClick={() => openAddToList([item.cod_entidad], item.razon_social)}
                                    >
                                      <ListPlus className="h-3.5 w-3.5" />
                                    </button>
                                  )}
                                  {canCrm && (
                                    <button
                                      type="button"
                                      className="btn btn-xs btn-ghost !px-1.5"
                                      title="Crear oportunidad en el CRM"
                                      onClick={() => createOpportunity(item.cod_entidad)}
                                    >
                                      <Briefcase className="h-3.5 w-3.5" />
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    className="btn btn-xs btn-ghost !px-1.5"
                                    title="Abrir ficha 360"
                                    onClick={() => navigate(`/empresas/${item.cod_entidad}`)}
                                  >
                                    <ArrowUpRight className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  <div className="border-t border-line px-4 py-3 text-[10.5px] leading-relaxed text-mist-500">
                    Ordenado por brecha de unidades (unidades totales del cliente menos las tuyas), sobre el top {fmtInt(data.sow.items.length)} de {fmtInt(data.sow.total)} clientes.
                    {data.sow.disclaimer ? ` ${data.sow.disclaimer}` : ''}
                  </div>
                </>
              )}
            </Panel>
          )}

          {/* ----------------------------- Cross-sell ------------------------------ */}
          {tab === 'cross' && (
            <div className="space-y-3">
              <div className="flex items-start gap-2 rounded-lg border border-signal/30 bg-signal/[0.06] px-3.5 py-2.5 text-[11.5px] leading-relaxed text-mist-300">
                <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-signal" />
                <span>
                  Estos productos ya los compran tus farmacias según la actividad de mercado, pero tu droguería aún no los despacha.
                  Úsalos para preparar una campaña de venta cruzada o una lista de oferta para tus vendedores.
                </span>
              </div>
              <Panel noPadding>
                {crossItems.length === 0 ? (
                  <EmptyState
                    icon={Package}
                    title="Sin oportunidades de venta cruzada"
                    description="No se detectaron productos comprados por tus clientes que tu droguería no despache en el período analizado."
                  />
                ) : (
                  <>
                    <div className="overflow-x-auto">
                      <table className="table-shell">
                        <thead>
                          <tr>
                            <th className="w-10">#</th>
                            <th>Producto</th>
                            <th className="text-right">Farmacias que lo compran</th>
                            <th className="text-right">Unidades mías</th>
                            <th className="text-right">Unidades de tus clientes</th>
                            <th className="w-[22%]">Oportunidad estimada</th>
                            <th className="w-[74px] text-right">Copiar</th>
                          </tr>
                        </thead>
                        <tbody>
                          {crossItems.slice(0, crossLimit).map((item, index) => (
                            <tr key={`${item.producto}-${index}`}>
                              <td className="nums font-mono text-[10.5px] text-mist-500">{String(index + 1).padStart(2, '0')}</td>
                              <td className="max-w-[380px]">
                                <div className="text-[12px] font-medium leading-snug text-mist-50">{item.producto}</div>
                              </td>
                              <td className="nums text-right font-mono text-[11.5px] text-mist-300">{fmtInt(item.clientes_compra)}</td>
                              <td className="nums text-right font-mono text-[11.5px] text-mist-400">{fmtCompact(item.unidades_mias)}</td>
                              <td className="nums text-right font-mono text-[11.5px] text-mist-300">{fmtCompact(item.unidades_clientes)}</td>
                              <td>
                                <div className="flex items-center gap-2">
                                  <div className="w-24">
                                    <MiniBar value={item.oportunidad} max={maxCrossOpp} color={CHART.signal} height={4} />
                                  </div>
                                  <span className="nums font-mono text-[11px] font-semibold text-mist-100">{fmtCompact(item.oportunidad)}</span>
                                </div>
                              </td>
                              <td>
                                <div className="flex justify-end">
                                  <button
                                    type="button"
                                    className="btn btn-xs btn-ghost !px-1.5"
                                    title="Copiar nombre del producto"
                                    onClick={() => void copyProduct(item.producto)}
                                    aria-label={`Copiar ${item.producto}`}
                                  >
                                    <Copy className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-4 py-3 text-[10.5px] leading-relaxed text-mist-500">
                      <span>
                        Mostrando {fmtInt(Math.min(crossItems.length, crossLimit))} de {fmtInt(data.crossSell.total)} productos con oportunidad
                        {data.crossSell.disclaimer ? ` · ${data.crossSell.disclaimer}` : ''}
                      </span>
                      {crossItems.length > crossLimit && (
                        <button type="button" className="btn btn-xs" onClick={() => setCrossLimit((value) => value + 30)}>
                          Mostrar más
                        </button>
                      )}
                    </div>
                  </>
                )}
              </Panel>
            </div>
          )}

          {/* --------------------------- Recuperar clientes ------------------------- */}
          {tab === 'churn' && (
            <Panel noPadding>
              <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
                <div className="relative min-w-[210px] flex-1 sm:max-w-xs">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-mist-500" />
                  <input
                    className="input !pl-8"
                    placeholder="Buscar farmacia por nombre o estado…"
                    value={churnSearch}
                    onChange={(event) => setChurnSearch(event.target.value)}
                    aria-label="Buscar farmacia en riesgo"
                  />
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {[
                    { value: '', label: `Todos (${data.churn.items.length})` },
                    { value: 'alto', label: `Alto (${churnCounts.alto ?? 0})` },
                    { value: 'medio', label: `Medio (${churnCounts.medio ?? 0})` },
                    { value: 'bajo', label: `Bajo (${churnCounts.bajo ?? 0})` },
                  ].map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      onClick={() => setChurnRisk(option.value)}
                      disabled={option.value !== '' && !(churnCounts[option.value] ?? 0)}
                      className={cn(
                        'rounded-md border px-2 py-1 font-mono text-[10px] uppercase tracking-wider transition-colors disabled:cursor-not-allowed disabled:opacity-40',
                        churnRisk === option.value
                          ? option.value === 'alto'
                            ? churnStyle('alto')
                            : option.value === 'medio'
                              ? churnStyle('medio')
                              : option.value === 'bajo'
                                ? churnStyle('bajo')
                                : 'border-signal/45 bg-signal/10 text-signal-bright'
                          : 'border-line bg-abyss-925 text-mist-400 hover:text-mist-100',
                      )}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
                <span className="ml-auto inline-flex items-center gap-1 text-[10.5px] text-mist-500">
                  <Clock className="h-3 w-3" /> {fmtInt(data.churn.total)} clientes con señales de inactividad
                </span>
              </div>
              {filteredChurn.length === 0 ? (
                <EmptyState
                  icon={TriangleAlert}
                  title="Sin clientes en riesgo con estos filtros"
                  description="No se detectaron clientes con caída de compras en el período analizado o no coinciden con la búsqueda."
                />
              ) : (
                <>
                  <div className="overflow-x-auto">
                    <table className="table-shell">
                      <thead>
                        <tr>
                          <th className="w-10">#</th>
                          <th>Farmacia / cliente</th>
                          <th>Estado</th>
                          <th>Riesgo</th>
                          <th className="text-right">Días sin compra</th>
                          <th className="text-right">Unidades previas</th>
                          <th className="text-right">Última compra</th>
                          <th>ERP</th>
                          <th className="w-[118px] text-right">Acciones</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredChurn.slice(0, 60).map((item, index) => {
                          const isWatched = watched.has(item.cod_entidad);
                          const entitySummary: EntitySummary = {
                            cod_entidad: item.cod_entidad,
                            razon_social: item.razon_social,
                            estado: item.estado,
                          } as EntitySummary;
                          return (
                            <tr key={item.cod_entidad} className="cursor-pointer" onClick={() => navigate(`/empresas/${item.cod_entidad}`)}>
                              <td className="nums font-mono text-[10.5px] text-mist-500">{String(index + 1).padStart(2, '0')}</td>
                              <td className="max-w-[330px]">
                                <div className="line-clamp-1 text-[12.5px] font-medium text-mist-50">{item.razon_social}</div>
                                <div className="mt-0.5 text-[10px] text-mist-500">
                                  <span className="font-mono">#{item.cod_entidad}</span>
                                </div>
                              </td>
                              <td className="whitespace-nowrap text-[11.5px] text-mist-300">{item.estado || '—'}</td>
                              <td>
                                <span className={cn('rounded border px-1.5 py-0.5 text-[10px] font-semibold', churnStyle(item.riesgo))}>
                                  {churnLabel(item.riesgo)}
                                </span>
                              </td>
                              <td className="nums text-right font-mono text-[12px] font-semibold text-mist-100">{fmtInt(item.dias_sin_compra)}</td>
                              <td className="nums text-right font-mono text-[11.5px] text-mist-300">{fmtCompact(item.unidades_previa)}</td>
                              <td className="whitespace-nowrap text-[11px] text-mist-400">{item.ultima || '—'}</td>
                              <td>
                                {item.enCarteraERP ? (
                                  <span className="inline-flex flex-col">
                                    <span className="inline-flex w-fit items-center gap-1 rounded border border-emerald-400/35 bg-emerald-400/10 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300">
                                      <Users className="h-3 w-3" /> En cartera
                                    </span>
                                    {item.vendedorNombre && <span className="mt-0.5 text-[10px] text-mist-500">{item.vendedorNombre}</span>}
                                  </span>
                                ) : (
                                  <span className="text-[10.5px] text-mist-600">Fuera del ERP</span>
                                )}
                              </td>
                              <td onClick={(event) => event.stopPropagation()}>
                                <div className="flex items-center justify-end gap-0.5">
                                  {canWatch && (
                                    <button
                                      type="button"
                                      className={cn('btn btn-xs btn-ghost !px-1.5', isWatched && 'text-amber')}
                                      title={isWatched ? 'Quitar de la watchlist' : 'Añadir a la watchlist'}
                                      onClick={() => void toggleWatch(entitySummary)}
                                    >
                                      <Star className={cn('h-3.5 w-3.5', isWatched && 'fill-amber')} />
                                    </button>
                                  )}
                                  {canList && (
                                    <button
                                      type="button"
                                      className="btn btn-xs btn-ghost !px-1.5"
                                      title="Añadir a una lista"
                                      onClick={() => openAddToList([item.cod_entidad], item.razon_social)}
                                    >
                                      <ListPlus className="h-3.5 w-3.5" />
                                    </button>
                                  )}
                                  {canCrm && (
                                    <button
                                      type="button"
                                      className="btn btn-xs btn-ghost !px-1.5"
                                      title="Crear oportunidad en el CRM"
                                      onClick={() => createOpportunity(item.cod_entidad)}
                                    >
                                      <Briefcase className="h-3.5 w-3.5" />
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    className="btn btn-xs btn-ghost !px-1.5"
                                    title="Abrir ficha 360"
                                    onClick={() => navigate(`/empresas/${item.cod_entidad}`)}
                                  >
                                    <ArrowUpRight className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  <div className="border-t border-line px-4 py-3 text-[10.5px] leading-relaxed text-mist-500">
                    Señales de inactividad calculadas con compras observadas en los últimos {data.windows.relacionesMeses} meses.
                    {data.churn.disclaimer ? ` ${data.churn.disclaimer}` : ''}
                  </div>
                </>
              )}
            </Panel>
          )}

          <p className="text-[10.5px] leading-relaxed text-mist-500">
            Los indicadores de mercado se basan en actividad observada y pueden estar incompletos; úsalos como señales comerciales
            y valida cada cuenta antes de contactar. La cartera marcada como «En cartera» proviene del snapshot del ERP configurado.
            {data.erp.lastSyncAt ? ` Última sincronización ERP: ${timeAgo(data.erp.lastSyncAt)}.` : ' Usando datos demo del ERP.'}
          </p>
        </>
      ) : null}
    </div>
  );
}
