import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowUpRight,
  Building2,
  Crosshair,
  Info,
  ListPlus,
  MapPin,
  Package,
  RefreshCw,
  Share2,
  Star,
  TrendingUp,
  Users,
} from 'lucide-react';
import { api } from '../lib/api';
import { useAsync } from '../lib/hooks';
import { useApp } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { CHART, sowTierStyle } from '../lib/constants';
import { cn, fmtCompact, fmtInt, fmtShare } from '../lib/format';
import type {
  CrossSellResponse,
  EntitySummary,
  OpportunitiesResponse,
  Role,
  SowResponse,
} from '../lib/types';
import { EntitySearchInput } from '../components/EntitySearchInput';
import {
  Badge,
  EmptyState,
  ErrorBlock,
  LoadingBlock,
  MiniBar,
  Panel,
  Skeleton,
  StatCard,
} from '../components/ui';

type Tab = 'prospeccion' | 'sow' | 'cross';

const TABS: Array<{ id: Tab; label: string; icon: typeof Crosshair }> = [
  { id: 'prospeccion', label: 'Prospección por zona', icon: Crosshair },
  { id: 'sow', label: 'Share of Wallet', icon: Share2 },
  { id: 'cross', label: 'Cross-sell', icon: Package },
];

const SOW_TIERS = ['exclusivo', 'primario', 'secundario', 'marginal'];

export default function OportunidadesPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const { workspace, addWatch, removeWatch, openAddToList } = useApp();
  const { can } = useAuth();
  const canWatch = can('alerts.manage');
  const canList = can('crm.manage');

  const cod = searchParams.get('cod') ?? '3464';
  const tab = (['prospeccion', 'sow', 'cross'].includes(searchParams.get('tab') ?? '')
    ? searchParams.get('tab')
    : 'prospeccion') as Tab;

  const [tierFilter, setTierFilter] = useState<string>('');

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

  useEffect(() => {
    setTierFilter('');
  }, [cod]);

  const lookupState = useAsync<{ items: EntitySummary[] }>(
    () => api.get<{ items: EntitySummary[] }>('/catalog/lookup', { codes: cod }),
    [cod],
  );
  const origin = lookupState.data?.items[0] ?? null;

  const state = useAsync<{
    opps: OpportunitiesResponse | null;
    sow: SowResponse | null;
    cross: CrossSellResponse | null;
  }>(async () => {
    const [opps, sow, cross] = await Promise.all([
      api.market<OpportunitiesResponse>(`analytics/opportunities/${encodeURIComponent(cod)}`, { limite: 50, meses: 12 }).catch(() => null),
      api.market<SowResponse>('analytics/relationships/sow', { cod_origen: cod, meses: 6, limite: 100 }).catch(() => null),
      api
        .market<CrossSellResponse>('analytics/relationships/cross-sell', { cod_origen: cod, meses: 6, limite: 50 })
        .catch(() => null),
    ]);
    return { opps, sow, cross };
  }, [cod], { keepPrevious: true });

  const data = state.data;
  const opps = data?.opps ?? null;
  const sow = data?.sow ?? null;
  const cross = data?.cross ?? null;

  const watched = useMemo(() => new Set((workspace?.watchlist ?? []).map((w) => w.cod_entidad)), [workspace]);

  const oppItems = useMemo(
    () => [...(opps?.opportunities ?? [])].sort((a, b) => b.envios_mercado - a.envios_mercado),
    [opps],
  );
  const sowItems = useMemo(
    () => [...(sow?.items ?? [])].sort((a, b) => b.share - a.share),
    [sow],
  );
  const crossItems = useMemo(
    () => [...(cross?.items ?? [])].sort((a, b) => b.oportunidad - a.oportunidad),
    [cross],
  );

  const tierCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const item of sowItems) counts[item.tier] = (counts[item.tier] ?? 0) + 1;
    return counts;
  }, [sowItems]);

  const filteredSow = tierFilter ? sowItems.filter((item) => item.tier === tierFilter) : sowItems;
  const maxOppGuides = Math.max(1, ...oppItems.map((item) => item.envios_mercado));
  const maxCross = Math.max(1, ...crossItems.map((item) => item.oportunidad));
  const exclusiveCount = sowItems.filter((item) => item.tier === 'exclusivo').length;
  const topOpportunity = crossItems[0] ?? null;

  return (
    <div className="animate-fade-up space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="label mb-1.5">Inteligencia comercial · Prospección</div>
          <h1 className="text-[24px] font-semibold tracking-[-0.01em] text-mist-50 lg:text-[27px]">Oportunidades de cartera</h1>
          <p className="mt-1 max-w-2xl text-[12.5px] leading-relaxed text-mist-500">
            Encuentra farmacias activas de la misma zona sin relación reciente, mide tu share of wallet y descubre productos
            que tus clientes ya compran y tú aún no les despachas.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="btn btn-sm" onClick={state.reload} disabled={state.loading}>
            <RefreshCw className={cn('h-3.5 w-3.5', state.loading && 'animate-spin')} /> Actualizar
          </button>
          <button type="button" className="btn btn-sm btn-primary" onClick={() => navigate(`/empresas/${encodeURIComponent(cod)}`)}>
            <Building2 className="h-3.5 w-3.5" /> Ficha de la empresa
          </button>
        </div>
      </div>

      <Panel bodyClassName="p-3.5">
        <div className="grid gap-3 lg:grid-cols-12 lg:items-center">
          <div className="lg:col-span-6">
            <div className="label mb-2">Empresa origen (droguería / proveedor)</div>
            <EntitySearchInput
              placeholder="Buscar droguería o proveedor por nombre, RIF o código…"
              onSelect={(selected) => patch({ cod: selected.cod_entidad })}
              clearOnSelect
            />
          </div>
          <div className="lg:col-span-6 lg:border-l lg:border-line lg:pl-4">
            {origin ? (
              <>
                <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
                  <Badge className="border-signal/35 bg-signal/[0.08] text-signal-bright">{origin.tipo ?? 'Sin tipo'}</Badge>
                  <Badge className="border-line-strong bg-abyss-800 text-mist-300">#{origin.cod_entidad}</Badge>
                  {(origin.estado || origin.ciudad) && (
                    <span className="inline-flex items-center gap-1 text-[11px] text-mist-500">
                      <MapPin className="h-3 w-3" /> {origin.estado}
                      {origin.ciudad ? ` · ${origin.ciudad}` : ''}
                    </span>
                  )}
                </div>
                <div className="text-[13.5px] font-semibold leading-snug text-mist-50">{origin.razon_social}</div>
                <div className="mt-1 text-[10.5px] text-mist-500">
                  Oportunidades: últimos 12 meses · Share of wallet y cross-sell: últimos 6 meses
                </div>
              </>
            ) : (
              <div className="text-[12px] text-mist-500">
                Código seleccionado: <span className="font-mono text-mist-200">#{cod}</span>
              </div>
            )}
          </div>
        </div>
      </Panel>

      {state.loading && !data ? (
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-28" />
          ))}
        </div>
      ) : state.error && !data ? (
        <ErrorBlock message={state.error} onRetry={state.reload} />
      ) : (
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          <StatCard
            label="Oportunidades en la zona"
            value={opps ? fmtInt(oppItems.length) : '—'}
            sub={opps?.origin.edo_ciudad ? `Misma zona: ${opps.origin.edo_ciudad}` : 'farmacias activas sin relación reciente'}
            icon={Crosshair}
            tone="signal"
          />
          <StatCard
            label="Clientes en cartera"
            value={sow ? fmtInt(sow.total) : '—'}
            sub={`${exclusiveCount} exclusivos (share ≥ 80%) en top ${sowItems.length}`}
            icon={Users}
            tone="violet"
          />
          <StatCard
            label="Productos cross-sell"
            value={cross ? fmtInt(cross.total) : '—'}
            sub="productos que compran tus clientes y no despachas"
            icon={Package}
            tone="amber"
          />
          <StatCard
            label="Mayor oportunidad"
            value={topOpportunity ? fmtCompact(topOpportunity.oportunidad) : '—'}
            sub={topOpportunity ? `${topOpportunity.producto.slice(0, 42)}${topOpportunity.producto.length > 42 ? '…' : ''}` : 'sin oportunidades detectadas'}
            icon={TrendingUp}
            tone="default"
          />
        </div>
      )}

      <div className="flex flex-wrap items-center gap-1 border-b border-line">
        {TABS.map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          const count = item.id === 'prospeccion' ? oppItems.length : item.id === 'sow' ? sow?.total : cross?.total;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => patch({ tab: item.id === 'prospeccion' ? null : item.id })}
              className={cn(
                '-mb-px flex items-center gap-2 border-b-2 px-3.5 py-2.5 text-[12.5px] font-medium transition-colors',
                active ? 'border-signal text-mist-50' : 'border-transparent text-mist-500 hover:text-mist-200',
              )}
            >
              <Icon className={cn('h-3.5 w-3.5', active ? 'text-signal' : 'text-mist-600')} strokeWidth={1.8} />
              {item.label}
              {count !== undefined && (
                <span className="nums rounded border border-line bg-abyss-900 px-1.5 py-0.5 font-mono text-[9.5px] text-mist-400">
                  {fmtInt(count)}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {state.error && data && (
        <div className="flex items-center gap-2 rounded-lg border border-amber/30 bg-amber/[0.06] px-3 py-2 text-[11.5px] text-amber-soft">
          <Info className="h-3.5 w-3.5" /> Algunas fuentes no respondieron: {state.error}. Se muestran los datos disponibles.
        </div>
      )}

      {tab === 'prospeccion' && (
        <Panel noPadding>
          {state.loading && !data ? (
            <LoadingBlock label="Analizando oportunidades por zona" />
          ) : oppItems.length === 0 ? (
            <EmptyState
              icon={Crosshair}
              title="Sin oportunidades detectadas en la zona"
              description="No hay farmacias activas de la misma ciudad/estado sin relación reciente con este origen. Prueba con otra empresa o revisa la cobertura de la analítica."
            />
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="table-shell">
                  <thead>
                    <tr>
                      <th className="w-10">#</th>
                      <th>Farmacia</th>
                      <th>Ubicación</th>
                      <th className="text-right">Envíos del mercado</th>
                      <th className="w-[20%]">Actividad de mercado</th>
                      <th className="text-right">Proveedores</th>
                      <th className="w-[104px] text-right">Acciones</th>
                    </tr>
                  </thead>
                  <tbody>
                    {oppItems.map((item, index) => {
                      const isWatched = watched.has(item.cod_entidad);
                      return (
                        <tr key={item.cod_entidad} className="cursor-pointer" onClick={() => navigate(`/empresas/${item.cod_entidad}`)}>
                          <td className="nums font-mono text-[10.5px] text-mist-500">{String(index + 1).padStart(2, '0')}</td>
                          <td className="max-w-[340px]">
                            <div className="line-clamp-1 text-[12.5px] font-medium text-mist-50">{item.razon_social}</div>
                            <div className="mt-0.5 font-mono text-[10px] text-mist-500">#{item.cod_entidad}</div>
                          </td>
                          <td className="whitespace-nowrap text-[11.5px] text-mist-300">{item.edo_ciudad || '—'}</td>
                          <td className="nums text-right font-mono text-[12px] text-mist-100">{fmtInt(item.envios_mercado)}</td>
                          <td>
                            <div className="flex items-center gap-2">
                              <MiniBar value={item.envios_mercado} max={maxOppGuides} color={CHART.signal} height={4} />
                              <span className="nums w-10 shrink-0 text-right font-mono text-[10px] text-mist-500">
                                {fmtShare(maxOppGuides > 0 ? item.envios_mercado / maxOppGuides : 0, 0)}
                              </span>
                            </div>
                          </td>
                          <td className="nums text-right font-mono text-[11.5px] text-mist-300">{fmtInt(item.proveedores)}</td>
                          <td onClick={(event) => event.stopPropagation()}>
                            <div className="flex items-center justify-end gap-0.5">
                              {canWatch && (
                                <button
                                  type="button"
                                  className={cn('btn btn-xs btn-ghost !px-1.5', isWatched && 'text-amber')}
                                  title={isWatched ? 'Quitar de la watchlist' : 'Añadir a la watchlist'}
                                  onClick={() => (isWatched ? void removeWatch(item.cod_entidad) : void addWatch([item.cod_entidad]))}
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
                              <button
                                type="button"
                                className="btn btn-xs btn-ghost !px-1.5"
                                title="Abrir ficha"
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
                {opps?.disclaimer ??
                  'Sin relación registrada en los últimos 12 meses; validar comercialmente antes de contactar. La ausencia de relación no prueba que la farmacia nunca haya sido cliente.'}
              </div>
            </>
          )}
        </Panel>
      )}

      {tab === 'sow' && (
        <Panel noPadding>
          <div className="flex flex-wrap items-center gap-1.5 border-b border-line px-4 py-3">
            <span className="label mr-1">Filtrar por tier</span>
            <button
              type="button"
              className={cn(
                'rounded-md border px-2 py-1 font-mono text-[10px] uppercase tracking-wider transition-colors',
                !tierFilter ? 'border-signal/45 bg-signal/10 text-signal-bright' : 'border-line bg-abyss-925 text-mist-500 hover:text-mist-200',
              )}
              onClick={() => setTierFilter('')}
            >
              Todos ({sowItems.length})
            </button>
            {SOW_TIERS.map((tier) => (
              <button
                key={tier}
                type="button"
                disabled={!tierCounts[tier]}
                onClick={() => setTierFilter(tierFilter === tier ? '' : tier)}
                className={cn(
                  'rounded-md border px-2 py-1 font-mono text-[10px] uppercase tracking-wider transition-all disabled:cursor-not-allowed disabled:opacity-40',
                  tierFilter === tier ? sowTierStyle(tier) : 'border-line bg-abyss-925 text-mist-400 hover:text-mist-100',
                )}
              >
                {tier} ({tierCounts[tier] ?? 0})
              </button>
            ))}
            <span className="ml-auto text-[10.5px] text-mist-500">
              {sow ? `${fmtInt(sow.total)} clientes en cartera · mostrando top ${sowItems.length}` : ''}
            </span>
          </div>
          {state.loading && !data ? (
            <LoadingBlock label="Calculando share of wallet" />
          ) : filteredSow.length === 0 ? (
            <EmptyState
              icon={Share2}
              title="Sin clientes para este análisis"
              description="No se observaron compras de clientes hacia esta organización en los últimos 6 meses, o no hay clientes en el tier seleccionado."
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
                      <th className="w-[18%]">Share of wallet</th>
                      <th className="text-right">Unidades mías / total</th>
                      <th className="text-right">Envíos míos / total</th>
                      <th className="text-right">Proveedores</th>
                      <th>Última</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredSow.slice(0, 60).map((item, index) => (
                      <tr key={item.cod_entidad} className="cursor-pointer" onClick={() => navigate(`/empresas/${item.cod_entidad}`)}>
                        <td className="nums font-mono text-[10.5px] text-mist-500">{String(index + 1).padStart(2, '0')}</td>
                        <td className="max-w-[300px]">
                          <div className="line-clamp-1 text-[12.5px] font-medium text-mist-50">{item.razon_social}</div>
                          <div className="mt-0.5 text-[10px] text-mist-500">
                            #{item.cod_entidad} · {item.estado}
                          </div>
                        </td>
                        <td>
                          <Badge className={sowTierStyle(item.tier)}>{item.tier}</Badge>
                        </td>
                        <td>
                          <div className="flex items-center gap-2">
                            <MiniBar
                              value={item.share}
                              max={1}
                              color={item.share >= 0.8 ? CHART.pos : item.share >= 0.5 ? CHART.signal : item.share >= 0.2 ? CHART.amber : CHART.mist}
                              height={5}
                            />
                            <span className="nums w-11 shrink-0 text-right font-mono text-[11px] text-mist-100">{fmtShare(item.share)}</span>
                          </div>
                        </td>
                        <td className="nums text-right font-mono text-[11px] text-mist-200">
                          {fmtCompact(item.unidades_mias)} <span className="text-mist-500">/ {fmtCompact(item.unidades_total)}</span>
                        </td>
                        <td className="nums text-right font-mono text-[11px] text-mist-200">
                          {fmtCompact(item.envios_mios)} <span className="text-mist-500">/ {fmtCompact(item.envios_total)}</span>
                        </td>
                        <td className="nums text-right font-mono text-[11.5px] text-mist-300">{fmtInt(item.proveedores)}</td>
                        <td className="whitespace-nowrap font-mono text-[10.5px] text-mist-400">{item.ultima ? item.ultima.slice(0, 7) : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="border-t border-line px-4 py-3 text-[10.5px] leading-relaxed text-mist-500">
                {sow?.disclaimer ??
                  'Participación calculada sobre envíos observados en el período; no equivale a ventas facturadas. Tier: exclusivo ≥ 80%, primario ≥ 50%, secundario ≥ 20%, marginal < 20%.'}
              </div>
            </>
          )}
        </Panel>
      )}

      {tab === 'cross' && (
        <Panel noPadding>
          {state.loading && !data ? (
            <LoadingBlock label="Buscando oportunidades de cross-sell" />
          ) : crossItems.length === 0 ? (
            <EmptyState
              icon={Package}
              title="Sin oportunidades de venta cruzada"
              description="No se detectaron productos que los clientes de esta organización compren a otros proveedores en los últimos 6 meses."
            />
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="table-shell">
                  <thead>
                    <tr>
                      <th className="w-10">#</th>
                      <th>Producto</th>
                      <th className="text-right">Clientes que compran</th>
                      <th className="text-right">Unidades de clientes</th>
                      <th className="text-right">Unidades mías</th>
                      <th className="text-right">Oportunidad</th>
                      <th className="w-[16%]">Potencial</th>
                    </tr>
                  </thead>
                  <tbody>
                    {crossItems.slice(0, 50).map((item, index) => (
                      <tr key={`${item.producto}-${index}`}>
                        <td className="nums font-mono text-[10.5px] text-mist-500">{String(index + 1).padStart(2, '0')}</td>
                        <td className="max-w-[380px]">
                          <div className="line-clamp-2 text-[12px] leading-snug text-mist-100">{item.producto}</div>
                        </td>
                        <td className="nums text-right font-mono text-[11.5px] text-mist-200">{fmtInt(item.clientes_compra)}</td>
                        <td className="nums text-right font-mono text-[11.5px] text-mist-300">{fmtCompact(item.unidades_clientes)}</td>
                        <td className="nums text-right font-mono text-[11.5px] text-mist-500">{fmtCompact(item.unidades_mias)}</td>
                        <td className="nums text-right font-mono text-[12px] font-semibold text-amber">{fmtCompact(item.oportunidad)}</td>
                        <td>
                          <MiniBar value={item.oportunidad} max={maxCross} color={CHART.amber} height={4} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="border-t border-line px-4 py-3 text-[10.5px] leading-relaxed text-mist-500">
                {cross?.disclaimer ??
                  'Participación y oportunidades calculadas sobre envíos observados en el período; no equivalen a ventas facturadas.'}{' '}
                {cross ? `Mostrando top ${Math.min(50, crossItems.length)} de ${fmtInt(cross.total)} productos con oportunidad.` : ''}
              </div>
            </>
          )}
        </Panel>
      )}
    </div>
  );
}
