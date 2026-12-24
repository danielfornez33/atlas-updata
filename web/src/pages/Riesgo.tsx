import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowUpRight,
  BarChart3,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FilterX,
  Info,
  Package,
  RefreshCw,
  Search,
  ShieldAlert,
  Siren,
  TrendingDown,
  Users,
  X,
} from 'lucide-react';
import {
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  ZAxis,
} from 'recharts';
import { api } from '../lib/api';
import { useAsync } from '../lib/hooks';
import { CHART, churnLabel, churnStyle } from '../lib/constants';
import { cn, fmtCompact, fmtDec, fmtInt, fmtPct, fmtPctSigned, monthLabel } from '../lib/format';
import type {
  ChurnResponse,
  EntitySummary,
  MonopolioResponse,
  NodosCriticosResponse,
  ProductDeclinesResponse,
  ResilienciaResponse,
  Role,
} from '../lib/types';
import { EntitySearchInput } from '../components/EntitySearchInput';
import {
  Badge,
  EmptyState,
  ErrorBlock,
  LoadingBlock,
  MiniBar,
  Pagination,
  Panel,
  Segmented,
  Skeleton,
  StatCard,
} from '../components/ui';

type Tab = 'resiliencia' | 'nodos' | 'monopolio' | 'churn' | 'caidas';

const TABS: Array<{ id: Tab; label: string; icon: typeof ShieldAlert }> = [
  { id: 'resiliencia', label: 'Resiliencia de suministro', icon: ShieldAlert },
  { id: 'nodos', label: 'Nodos críticos', icon: Siren },
  { id: 'monopolio', label: 'Monopolio por estado', icon: BarChart3 },
  { id: 'churn', label: 'Churn de cartera', icon: TrendingDown },
  { id: 'caidas', label: 'Caídas de producto', icon: Package },
];

/* ------------------------------------------------------------------ */
/* Resiliencia                                                         */
/* ------------------------------------------------------------------ */

function resilienciaColor(item: { n_proveedores: number; hhi: number }): string {
  if (item.n_proveedores <= 1 || item.hhi >= 0.85) return CHART.neg;
  if (item.hhi >= 0.6) return CHART.amber;
  return CHART.signal;
}

function ResilienciaTab({ navigate }: { navigate: (to: string) => void }) {
  const [meses, setMeses] = useState(12);
  const [search, setSearch] = useState('');
  const [showAll, setShowAll] = useState(false);
  const state = useAsync<ResilienciaResponse>(
    () => api.market<ResilienciaResponse>('analytics/advanced/resiliencia', { meses, limite: 200 }),
    [meses],
  );
  const data = state.data;
  const items = data?.items ?? [];

  const metrics = useMemo(() => {
    const critical = items.filter((i) => i.n_proveedores <= 1).length;
    const avgHhi = items.length ? items.reduce((a, i) => a + i.hhi, 0) / items.length : 0;
    const avgProv = items.length ? items.reduce((a, i) => a + i.n_proveedores, 0) / items.length : 0;
    const withVolume = items.filter((i) => i.unidades > 0);
    const weightedHhi = withVolume.length ? withVolume.reduce((a, i) => a + i.hhi, 0) / withVolume.length : 0;
    return { critical, avgHhi, avgProv, weightedHhi };
  }, [items]);

  const chartData = useMemo(
    () =>
      items.map((item) => ({
        x: Math.min(item.n_proveedores, 10),
        y: item.hhi,
        z: Math.sqrt(Math.max(1, Math.min(item.unidades, 9_000_000))),
        item,
      })),
    [items],
  );

  const sortedCritical = useMemo(
    () => [...items].sort((a, b) => b.hhi - a.hhi || a.n_proveedores - b.n_proveedores || b.unidades - a.unidades),
    [items],
  );

  const filtered = useMemo(() => {
    const tokens = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!tokens.length) return sortedCritical;
    return sortedCritical.filter((item) => {
      const hay = `${item.razon_social} ${item.cod_entidad} ${item.estado}`.toLowerCase();
      return tokens.every((t) => hay.includes(t));
    });
  }, [sortedCritical, search]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-[11.5px] text-mist-500">
          <span>Ventana de análisis:</span>
          <Segmented
            size="sm"
            value={String(meses)}
            onChange={(value) => setMeses(Number(value))}
            options={[
              { value: '6', label: '6 meses' },
              { value: '12', label: '12 meses' },
              { value: '24', label: '24 meses' },
            ]}
          />
        </div>
        <button type="button" className="btn btn-sm" onClick={state.reload} disabled={state.loading}>
          <RefreshCw className={cn('h-3.5 w-3.5', state.loading && 'animate-spin')} /> Actualizar
        </button>
      </div>

      {state.loading && !data ? (
        <LoadingBlock label="Calculando resiliencia de suministro" />
      ) : state.error && !data ? (
        <ErrorBlock message={state.error} onRetry={state.reload} />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            <StatCard label="Entidades analizadas" value={data ? fmtInt(data.total) : '—'} sub={`top ${items.length} por volumen en ${meses} meses`} icon={Users} tone="signal" />
            <StatCard label="Monoproveedor (muestra)" value={fmtInt(metrics.critical)} sub={`${fmtPct(items.length ? (metrics.critical / items.length) * 100 : 0)} de la muestra cargada`} icon={Siren} tone="neg" />
            <StatCard label="HHI promedio" value={fmtDec(metrics.avgHhi, 2)} sub="0 = diversificado · 1 = un solo proveedor" icon={ShieldAlert} tone="amber" />
            <StatCard label="Proveedores promedio" value={fmtDec(metrics.avgProv, 1)} sub="por entidad en la muestra" icon={BarChart3} tone="violet" />
          </div>

          <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
            <Panel eyebrow="Dispersión de concentración" title="Mapa HHI vs. número de proveedores" icon={ShieldAlert}>
              <div className="h-[330px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <ScatterChart margin={{ top: 10, right: 16, left: -6, bottom: 4 }}>
                    <CartesianGrid stroke={CHART.grid} strokeDasharray="3 3" />
                    <XAxis
                      type="number"
                      dataKey="x"
                      name="Proveedores"
                      domain={[0, 10]}
                      ticks={[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]}
                      tickFormatter={(v: number) => (v >= 10 ? '10+' : String(v))}
                      tickLine={false}
                      axisLine={{ stroke: CHART.grid }}
                      label={{ value: 'N.º de proveedores observados', position: 'insideBottom', offset: -2, style: { fill: 'var(--chart-axis)', fontSize: 10, fontFamily: 'inherit' } }}
                    />
                    <YAxis
                      type="number"
                      dataKey="y"
                      name="HHI"
                      domain={[0, 1]}
                      ticks={[0, 0.2, 0.4, 0.6, 0.8, 1]}
                      tickFormatter={(v: number) => v.toFixed(1)}
                      tickLine={false}
                      axisLine={false}
                      width={38}
                    />
                    <ZAxis type="number" dataKey="z" range={[26, 190]} />
                    <Tooltip
                      cursor={{ strokeDasharray: '3 3', stroke: CHART.axis }}
                      content={(props) => {
                        const { active, payload } = props as unknown as {
                          active?: boolean;
                          payload?: Array<{ payload: (typeof chartData)[number] }>;
                        };
                        if (!active || !payload?.length) return null;
                        const item = payload[0].payload.item;
                        return (
                          <div className="max-w-[280px] rounded-lg border border-line-strong bg-abyss-900/95 px-3 py-2.5 text-[11.5px] shadow-2xl backdrop-blur">
                            <div className="font-medium leading-snug text-mist-50">{item.razon_social}</div>
                            <div className="mt-0.5 text-[10px] text-mist-500">
                              #{item.cod_entidad} · {item.estado}
                            </div>
                            <div className="mt-2 grid grid-cols-3 gap-3 border-t border-line pt-2">
                              <div>
                                <div className="label !text-[8px]">Proveedores</div>
                                <div className="nums mt-1 font-mono text-[12px] text-mist-50">{item.n_proveedores}</div>
                              </div>
                              <div>
                                <div className="label !text-[8px]">HHI</div>
                                <div className="nums mt-1 font-mono text-[12px] text-mist-50">{fmtDec(item.hhi, 2)}</div>
                              </div>
                              <div>
                                <div className="label !text-[8px]">Unidades</div>
                                <div className="nums mt-1 font-mono text-[12px] text-mist-50">{fmtCompact(item.unidades)}</div>
                              </div>
                            </div>
                          </div>
                        );
                      }}
                    />
                    <Scatter data={chartData} isAnimationActive={false}>
                      {chartData.map((entry, index) => {
                        const color = resilienciaColor(entry.item);
                        return <Cell key={entry.item.cod_entidad || index} fill={color} fillOpacity={0.62} stroke={color} strokeWidth={1} />;
                      })}
                    </Scatter>
                  </ScatterChart>
                </ResponsiveContainer>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1.5 border-t border-line pt-3 text-[11px] text-mist-500">
                <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full" style={{ background: CHART.neg }} /> Crítico: 1 proveedor o HHI ≥ 0.85</span>
                <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full" style={{ background: CHART.amber }} /> Concentrado: HHI ≥ 0.60</span>
                <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full" style={{ background: CHART.signal }} /> Diversificado</span>
                <span className="ml-auto font-mono text-[10px] uppercase tracking-[0.12em] text-mist-600">X &gt; 10 se agrupa en 10+ · tamaño = unidades</span>
              </div>
            </Panel>

            <Panel eyebrow="Mayor dependencia" title="Cuentas más concentradas" icon={Siren} bodyClassName="p-2">
              {sortedCritical.length === 0 ? (
                <EmptyState title="Sin datos" />
              ) : (
                <div className="space-y-0.5">
                  {sortedCritical.slice(0, 9).map((item, index) => (
                    <button
                      key={item.cod_entidad}
                      type="button"
                      onClick={() => navigate(`/empresas/${item.cod_entidad}`)}
                      className="group flex w-full items-start gap-2.5 rounded-lg px-2 py-2 text-left transition-colors hover:bg-abyss-750"
                    >
                      <span className="nums mt-1 w-5 shrink-0 font-mono text-[10px] text-mist-600">{String(index + 1).padStart(2, '0')}</span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-start justify-between gap-2">
                          <span className="line-clamp-2 text-[12px] font-medium leading-snug text-mist-100 group-hover:text-signal-bright">{item.razon_social}</span>
                          <ArrowUpRight className="mt-0.5 h-3 w-3 shrink-0 text-mist-600 group-hover:text-signal" />
                        </span>
                        <span className="mt-1 flex items-center justify-between text-[10px] text-mist-500">
                          <span>{item.estado} · {item.n_proveedores} proveedor(es)</span>
                          <span className="font-mono">HHI {fmtDec(item.hhi, 2)}</span>
                        </span>
                        <MiniBar value={item.hhi} max={1} color={resilienciaColor(item)} height={3} className="mt-1.5" />
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </Panel>
          </div>

          <Panel
            eyebrow={`Detalle · top ${items.length} entidades`}
            title="Tabla de resiliencia"
            icon={BarChart3}
            noPadding
            actions={
              <div className="relative w-56 max-w-full">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-mist-500" />
                <input
                  className="input !py-1.5 !pl-8 text-[12px]"
                  placeholder="Filtrar entidad o estado…"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  aria-label="Filtrar tabla de resiliencia"
                />
              </div>
            }
          >
            {filtered.length === 0 ? (
              <EmptyState icon={Search} title="Sin coincidencias" description="Prueba con otro nombre o estado." />
            ) : (
              <div className="overflow-x-auto">
                <table className="table-shell">
                  <thead>
                    <tr>
                      <th className="w-10">#</th>
                      <th>Entidad</th>
                      <th>Estado</th>
                      <th className="text-right">Proveedores</th>
                      <th className="w-[20%]">HHI</th>
                      <th className="w-[18%]">Top share</th>
                      <th className="text-right">Unidades</th>
                      <th>Riesgo</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.slice(0, showAll ? 200 : 15).map((item, index) => {
                      const color = resilienciaColor(item);
                      return (
                        <tr key={item.cod_entidad} className="cursor-pointer" onClick={() => navigate(`/empresas/${item.cod_entidad}`)}>
                          <td className="nums font-mono text-[10.5px] text-mist-500">{String(index + 1).padStart(2, '0')}</td>
                          <td className="max-w-[320px]">
                            <div className="line-clamp-1 text-[12px] font-medium text-mist-100">{item.razon_social}</div>
                            <div className="mt-0.5 font-mono text-[10px] text-mist-500">#{item.cod_entidad}</div>
                          </td>
                          <td className="whitespace-nowrap text-[11.5px] text-mist-300">{item.estado}</td>
                          <td className="nums text-right font-mono text-[11.5px] text-mist-100">{item.n_proveedores}</td>
                          <td>
                            <div className="flex items-center gap-2">
                              <MiniBar value={item.hhi} max={1} color={color} height={4} />
                              <span className="nums w-9 shrink-0 text-right font-mono text-[10.5px] text-mist-300">{fmtDec(item.hhi, 2)}</span>
                            </div>
                          </td>
                          <td>
                            <div className="flex items-center gap-2">
                              <MiniBar value={item.top_share} max={1} color={CHART.amber} height={4} />
                              <span className="nums w-10 shrink-0 text-right font-mono text-[10.5px] text-mist-300">{fmtPct(item.top_share * 100, 0)}</span>
                            </div>
                          </td>
                          <td className="nums text-right font-mono text-[11.5px] text-mist-200">{fmtCompact(item.unidades)}</td>
                          <td>
                            <Badge
                              className={
                                item.n_proveedores <= 1 || item.hhi >= 0.85
                                  ? 'border-rose-400/45 bg-rose-400/10 text-rose-300'
                                  : item.hhi >= 0.6
                                    ? 'border-amber-400/45 bg-amber-400/10 text-amber-300'
                                    : 'border-emerald-400/40 bg-emerald-400/10 text-emerald-300'
                              }
                            >
                              {item.n_proveedores <= 1 || item.hhi >= 0.85 ? 'Crítico' : item.hhi >= 0.6 ? 'Concentrado' : 'Diversificado'}
                            </Badge>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                {filtered.length > 15 && (
                  <div className="border-t border-line p-3 text-center">
                    <button type="button" className="btn btn-sm" onClick={() => setShowAll((v) => !v)}>
                      {showAll ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                      {showAll ? 'Mostrar menos' : `Mostrar más (${filtered.length - 15})`}
                    </button>
                  </div>
                )}
              </div>
            )}
            <div className="border-t border-line px-4 py-3 text-[10.5px] leading-relaxed text-mist-500">
              {data?.methodology ?? 'HHI y número de proveedores calculados sobre relaciones observadas en el mercado; miden concentración observada, no exclusividad comercial real.'}
            </div>
          </Panel>
        </>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Nodos críticos                                                      */
/* ------------------------------------------------------------------ */

function NodosTab({ navigate }: { navigate: (to: string) => void }) {
  const [showAll, setShowAll] = useState(false);
  const state = useAsync<NodosCriticosResponse>(
    () => api.market<NodosCriticosResponse>('analytics/advanced/nodos-criticos', { limite: 100 }),
    [],
  );
  const data = state.data;
  const items = data?.items ?? [];
  const top = items[0] ?? null;
  const sumTop = items.reduce((acc, item) => acc + item.farmacias_exclusivas, 0);
  const maxVal = Math.max(1, ...items.map((i) => i.farmacias_exclusivas));

  if (state.loading && !data) return <LoadingBlock label="Identificando nodos críticos" />;
  if (state.error && !data) return <ErrorBlock message={state.error} onRetry={state.reload} />;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard label="Proveedores con nodos críticos" value={data ? fmtInt(data.total) : '—'} sub="entidades con farmacias exclusivas" icon={Siren} tone="neg" />
        <StatCard label="Farmacias exclusivas (top 100)" value={fmtInt(sumTop)} sub="dependen de un solo proveedor observado" icon={Users} tone="amber" />
        <StatCard label="Mayor nodo" value={top ? fmtInt(top.farmacias_exclusivas) : '—'} sub={top ? `${top.razon_social} · ${top.estado}` : '—'} icon={ShieldAlert} tone="signal" />
        <StatCard label="Promedio por nodo" value={items.length ? fmtDec(sumTop / items.length, 0) : '—'} sub="farmacias exclusivas por proveedor" icon={BarChart3} tone="default" />
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
        <Panel eyebrow="Farmacias con un único proveedor observado" title="Nodos críticos de la red" icon={Siren} noPadding>
          {items.length === 0 ? (
            <EmptyState icon={Siren} title="Sin nodos críticos" description="No se detectaron proveedores con farmacias exclusivas en el período." />
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="table-shell">
                  <thead>
                    <tr>
                      <th className="w-10">#</th>
                      <th>Proveedor</th>
                      <th>Estado</th>
                      <th className="text-right">Farmacias exclusivas</th>
                      <th className="w-[24%]">Peso en la red</th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.slice(0, showAll ? 100 : 15).map((item, index) => (
                      <tr key={item.cod_entidad} className="cursor-pointer" onClick={() => navigate(`/empresas/${item.cod_entidad}`)}>
                        <td className="nums font-mono text-[10.5px] text-mist-500">{String(index + 1).padStart(2, '0')}</td>
                        <td className="max-w-[360px]">
                          <div className="line-clamp-1 text-[12px] font-medium text-mist-100">{item.razon_social}</div>
                          <div className="mt-0.5 font-mono text-[10px] text-mist-500">#{item.cod_entidad}</div>
                        </td>
                        <td className="whitespace-nowrap text-[11.5px] text-mist-300">{item.estado}</td>
                        <td className="nums text-right font-mono text-[12px] font-semibold text-mist-50">{fmtInt(item.farmacias_exclusivas)}</td>
                        <td>
                          <MiniBar value={item.farmacias_exclusivas} max={maxVal} color={index < 3 ? CHART.neg : CHART.amber} height={5} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {items.length > 15 && (
                  <div className="border-t border-line p-3 text-center">
                    <button type="button" className="btn btn-sm" onClick={() => setShowAll((v) => !v)}>
                      {showAll ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                      {showAll ? 'Mostrar menos' : `Mostrar los ${items.length} proveedores`}
                    </button>
                  </div>
                )}
              </div>
            </>
          )}
        </Panel>

        <div className="space-y-4">
          <Panel eyebrow="Top 5" title="Concentración extrema" icon={Siren} bodyClassName="p-3">
            <div className="space-y-2">
              {items.slice(0, 5).map((item, index) => (
                <button
                  key={item.cod_entidad}
                  type="button"
                  onClick={() => navigate(`/empresas/${item.cod_entidad}`)}
                  className="group flex w-full items-center gap-3 rounded-lg border border-line bg-abyss-925/60 px-3 py-2.5 text-left transition-colors hover:border-line-strong hover:bg-abyss-800"
                >
                  <span className="nums flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-rose-400/30 bg-rose-400/10 font-mono text-[11px] font-semibold text-rose-300">
                    {index + 1}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="line-clamp-1 text-[12px] font-medium text-mist-100">{item.razon_social}</span>
                    <span className="text-[10px] text-mist-500">{item.estado} · #{item.cod_entidad}</span>
                  </span>
                  <span className="nums shrink-0 font-mono text-[13px] font-semibold text-amber">{fmtInt(item.farmacias_exclusivas)}</span>
                </button>
              ))}
            </div>
          </Panel>

          <div className="flex items-start gap-2.5 rounded-lg border border-line bg-abyss-925/50 p-4 text-[11.5px] leading-relaxed text-mist-400">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber" />
            <div>
              <div className="mb-1 font-medium text-mist-100">¿Cómo leer este análisis?</div>
              Un nodo crítico es un proveedor del que dependen farmacias que no registran compras a otros proveedores en el
              período. Sirve para priorizar cuentas estratégicas y evaluar riesgo de desabastecimiento, pero no prueba
              exclusividad comercial real: puede haber relaciones no observadas en el mercado.
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Monopolio                                                           */
/* ------------------------------------------------------------------ */

function MonopolioTab({ navigate }: { navigate: (to: string) => void }) {
  const state = useAsync<MonopolioResponse>(
    () => api.market<MonopolioResponse>('analytics/advanced/monopolio', { limite: 100 }),
    [],
  );
  const data = state.data;
  const items = useMemo(
    () =>
      [...(data?.items ?? [])]
        .map((item) => ({
          ...item,
          pctSingle: item.farmacias > 0 ? item.con_un_solo_proveedor / item.farmacias : 0,
        }))
        .sort((a, b) => b.pctSingle - a.pctSingle || b.farmacias - a.farmacias),
    [data],
  );

  if (state.loading && !data) return <LoadingBlock label="Resumiendo concentración por estado" />;
  if (state.error && !data) return <ErrorBlock message={state.error} onRetry={state.reload} />;

  const totalFarmacias = items.reduce((acc, item) => acc + item.farmacias, 0);
  const totalSingle = items.reduce((acc, item) => acc + item.con_un_solo_proveedor, 0);
  const weightedProviders = totalFarmacias > 0 ? items.reduce((acc, item) => acc + item.proveedores_promedio * item.farmacias, 0) / totalFarmacias : 0;
  const maxPct = Math.max(0.01, ...items.map((i) => i.pctSingle));

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard label="Estados analizados" value={data ? fmtInt(data.total) : '—'} sub="cobertura geográfica del análisis" icon={BarChart3} tone="signal" />
        <StatCard label="Farmacias en el análisis" value={fmtInt(totalFarmacias)} sub="con actividad observada como destino" icon={Users} tone="violet" />
        <StatCard label="Con un solo proveedor" value={fmtInt(totalSingle)} sub={`${fmtPct(totalFarmacias ? (totalSingle / totalFarmacias) * 100 : 0)} del total`} icon={Siren} tone="neg" />
        <StatCard label="Proveedores promedio" value={fmtDec(weightedProviders, 1)} sub="ponderado por farmacias del estado" icon={ShieldAlert} tone="amber" />
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <Panel eyebrow="Ranking por dependencia" title="Estados con mayor monoproveedor" icon={BarChart3}>
          {items.length === 0 ? (
            <EmptyState title="Sin datos por estado" />
          ) : (
            <div className="space-y-3">
              {items.slice(0, 12).map((item, index) => (
                <div key={item.estado}>
                  <div className="mb-1 flex items-baseline justify-between gap-3">
                    <span className="flex items-center gap-2 text-[12px] text-mist-200">
                      <span className="nums w-4 font-mono text-[10px] text-mist-600">{index + 1}</span>
                      {item.estado}
                    </span>
                    <span className="nums font-mono text-[10.5px] text-mist-400">
                      {fmtInt(item.con_un_solo_proveedor)} / {fmtInt(item.farmacias)} · {fmtPct(item.pctSingle * 100)}
                    </span>
                  </div>
                  <MiniBar value={item.pctSingle} max={maxPct} color={item.pctSingle >= 0.3 ? CHART.neg : item.pctSingle >= 0.18 ? CHART.amber : CHART.signal} height={5} />
                </div>
              ))}
            </div>
          )}
          <div className="mt-4 border-t border-line pt-3 text-[10.5px] leading-relaxed text-mist-500">
            Porcentaje de farmacias del estado que solo registraron un proveedor en el período analizado.
          </div>
        </Panel>

        <Panel eyebrow="Detalle por estado" title="Tabla de concentración" icon={BarChart3} noPadding>
          <div className="max-h-[520px] overflow-auto">
            <table className="table-shell">
              <thead>
                <tr>
                  <th className="w-10">#</th>
                  <th>Estado</th>
                  <th className="text-right">Farmacias</th>
                  <th className="text-right">Un solo proveedor</th>
                  <th className="w-[22%]">% monoproveedor</th>
                  <th className="text-right">Proveedores prom.</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item, index) => (
                  <tr key={item.estado}>
                    <td className="nums font-mono text-[10.5px] text-mist-500">{String(index + 1).padStart(2, '0')}</td>
                    <td className="whitespace-nowrap text-[12px] font-medium text-mist-100">{item.estado}</td>
                    <td className="nums text-right font-mono text-[11.5px] text-mist-300">{fmtInt(item.farmacias)}</td>
                    <td className="nums text-right font-mono text-[11.5px] text-mist-200">{fmtInt(item.con_un_solo_proveedor)}</td>
                    <td>
                      <div className="flex items-center gap-2">
                        <MiniBar value={item.pctSingle} max={1} color={item.pctSingle >= 0.3 ? CHART.neg : item.pctSingle >= 0.18 ? CHART.amber : CHART.signal} height={4} />
                        <span className="nums w-11 shrink-0 text-right font-mono text-[10.5px] text-mist-300">{fmtPct(item.pctSingle * 100)}</span>
                      </div>
                    </td>
                    <td className="nums text-right font-mono text-[11.5px] text-mist-300">{fmtDec(item.proveedores_promedio, 1)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="border-t border-line px-4 py-3 text-[10.5px] leading-relaxed text-mist-500">
            {data?.methodology ?? 'HHI y número de proveedores calculados sobre relaciones observadas en el mercado; no equivalen a exclusividad comercial real.'}
          </div>
        </Panel>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Churn                                                               */
/* ------------------------------------------------------------------ */

function ChurnTab({
  navigate,
  initialCod,
  onCodChange,
}: {
  navigate: (to: string) => void;
  initialCod: string;
  onCodChange: (cod: string) => void;
}) {
  const [cod, setCod] = useState(initialCod);
  const [meses, setMeses] = useState(6);
  const [riskFilter, setRiskFilter] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const pageSize = 25;

  useEffect(() => {
    setPage(1);
  }, [cod, meses, riskFilter, search]);

  const lookup = useAsync<{ items: EntitySummary[] }>(
    () => api.get<{ items: EntitySummary[] }>('/catalog/lookup', { codes: cod }),
    [cod],
  );
  const origin = lookup.data?.items[0] ?? null;

  const state = useAsync<ChurnResponse>(
    () => api.market<ChurnResponse>('analytics/relationships/churn', { cod_origen: cod, meses, limite: 200 }),
    [cod, meses],
    { keepPrevious: true },
  );
  const data = state.data;
  const items = data?.items ?? [];

  const riskCounts = useMemo(() => {
    const counts: Record<string, number> = { alto: 0, medio: 0, bajo: 0 };
    for (const item of items) counts[item.riesgo] = (counts[item.riesgo] ?? 0) + 1;
    return counts;
  }, [items]);

  const filtered = useMemo(() => {
    const tokens = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const rank: Record<string, number> = { alto: 0, medio: 1, bajo: 2 };
    return items
      .filter((item) => {
        if (riskFilter && item.riesgo !== riskFilter) return false;
        if (!tokens.length) return true;
        const hay = `${item.razon_social} ${item.cod_entidad} ${item.estado}`.toLowerCase();
        return tokens.every((t) => hay.includes(t));
      })
      .sort((a, b) => (rank[a.riesgo] ?? 9) - (rank[b.riesgo] ?? 9) || b.dias_sin_compra - a.dias_sin_compra);
  }, [items, riskFilter, search]);

  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, pages);
  const pageRows = filtered.slice((safePage - 1) * pageSize, safePage * pageSize);

  const handleSelect = (entity: EntitySummary) => {
    setCod(entity.cod_entidad);
    onCodChange(entity.cod_entidad);
  };

  return (
    <div className="space-y-4">
      <Panel bodyClassName="p-3.5">
        <div className="grid gap-3 lg:grid-cols-12 lg:items-end">
          <div className="lg:col-span-6">
            <div className="label mb-2">Proveedor / droguería (origen de la cartera)</div>
            <EntitySearchInput placeholder="Buscar proveedor por nombre, RIF o código…" onSelect={handleSelect} clearOnSelect />
          </div>
          <div className="lg:col-span-3">
            <div className="label mb-2">Ventana</div>
            <select className="input" value={meses} onChange={(e) => setMeses(Number(e.target.value))} aria-label="Ventana de meses">
              <option value={6}>Últimos 6 meses</option>
              <option value={12}>Últimos 12 meses</option>
              <option value={24}>Últimos 24 meses</option>
            </select>
          </div>
          <div className="lg:col-span-3">
            {origin ? (
              <button type="button" className="btn btn-sm w-full" onClick={() => navigate(`/empresas/${origin.cod_entidad}`)}>
                <ArrowUpRight className="h-3.5 w-3.5" /> {origin.razon_social.slice(0, 34)}{origin.razon_social.length > 34 ? '…' : ''}
              </button>
            ) : (
              <div className="text-[11.5px] text-mist-500">Origen: <span className="font-mono text-mist-200">#{cod}</span></div>
            )}
          </div>
        </div>
      </Panel>

      {state.loading && !data ? (
        <LoadingBlock label="Calculando riesgo de fuga de la cartera" />
      ) : state.error && !data ? (
        <ErrorBlock message={state.error} onRetry={state.reload} />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            <StatCard label="Clientes en cartera" value={data ? fmtInt(data.total) : '—'} sub={`últimos ${meses} meses`} icon={Users} tone="signal" />
            <StatCard label="Riesgo alto" value={fmtInt(riskCounts.alto ?? 0)} sub={`de ${items.length} clientes analizados (top 200)`} icon={Siren} tone="neg" />
            <StatCard label="Riesgo medio" value={fmtInt(riskCounts.medio ?? 0)} sub="caída moderada o cadencia irregular" icon={ShieldAlert} tone="amber" />
            <StatCard label="Riesgo bajo" value={fmtInt(riskCounts.bajo ?? 0)} sub="actividad estable en el período" icon={CheckCircle2} tone="signal" />
          </div>

          <Panel
            eyebrow="Riesgo de fuga estimado"
            title="Clientes con mayor riesgo"
            icon={TrendingDown}
            noPadding
            actions={
              <div className="flex flex-wrap items-center gap-1.5">
                {['', 'alto', 'medio', 'bajo'].map((risk) => (
                  <button
                    key={risk || 'todos'}
                    type="button"
                    onClick={() => setRiskFilter(risk)}
                    className={cn(
                      'rounded-md border px-2 py-1 font-mono text-[10px] uppercase tracking-wider transition-colors',
                      riskFilter === risk
                        ? 'border-signal/45 bg-signal/10 text-signal-bright'
                        : 'border-line bg-abyss-925 text-mist-500 hover:text-mist-200',
                    )}
                  >
                    {risk ? `${churnLabel(risk)} (${riskCounts[risk] ?? 0})` : `Todos (${items.length})`}
                  </button>
                ))}
              </div>
            }
          >
            <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-2.5">
              <div className="relative w-64 max-w-full">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-mist-500" />
                <input
                  className="input !py-1.5 !pl-8 text-[12px]"
                  placeholder="Buscar cliente, código o estado…"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  aria-label="Filtrar clientes"
                />
              </div>
              {(search || riskFilter) && (
                <button
                  type="button"
                  className="btn btn-xs btn-ghost"
                  onClick={() => {
                    setSearch('');
                    setRiskFilter('');
                  }}
                >
                  <FilterX className="h-3 w-3" /> Limpiar
                </button>
              )}
              <span className="ml-auto text-[10.5px] text-mist-500">
                {data ? `${fmtInt(filtered.length)} clientes coinciden · total cartera ${fmtInt(data.total)}` : ''}
              </span>
            </div>

            {filtered.length === 0 ? (
              <EmptyState icon={TrendingDown} title="Sin clientes en esta vista" description="Prueba con otro filtro de riesgo o busca otro proveedor." />
            ) : (
              <>
                <div className="overflow-x-auto">
                  <table className="table-shell">
                    <thead>
                      <tr>
                        <th className="w-10">#</th>
                        <th>Cliente</th>
                        <th>Riesgo</th>
                        <th className="text-right">Unid. reciente</th>
                        <th className="text-right">Unid. previa</th>
                        <th className="text-right">Variación</th>
                        <th className="text-right">Días sin compra</th>
                        <th className="text-right">Envíos</th>
                        <th>Última</th>
                      </tr>
                    </thead>
                    <tbody>
                      {pageRows.map((item, index) => (
                        <tr key={item.cod_entidad} className="cursor-pointer" onClick={() => navigate(`/empresas/${item.cod_entidad}`)}>
                          <td className="nums font-mono text-[10.5px] text-mist-500">{String((safePage - 1) * pageSize + index + 1).padStart(2, '0')}</td>
                          <td className="max-w-[320px]">
                            <div className="line-clamp-1 text-[12px] font-medium text-mist-100">{item.razon_social}</div>
                            <div className="mt-0.5 text-[10px] text-mist-500">#{item.cod_entidad} · {item.estado}</div>
                          </td>
                          <td>
                            <Badge className={churnStyle(item.riesgo)}>{churnLabel(item.riesgo)}</Badge>
                          </td>
                          <td className="nums text-right font-mono text-[11.5px] text-mist-100">{fmtCompact(item.unidades_reciente)}</td>
                          <td className="nums text-right font-mono text-[11.5px] text-mist-400">{fmtCompact(item.unidades_previa)}</td>
                          <td className="nums text-right font-mono text-[11.5px] text-neg">{fmtPctSigned(item.variacion * 100, 0)}</td>
                          <td className="nums text-right font-mono text-[11.5px] text-mist-200">{fmtInt(item.dias_sin_compra)}</td>
                          <td className="nums text-right font-mono text-[11.5px] text-mist-300">{fmtInt(item.envios_total)}</td>
                          <td className="whitespace-nowrap font-mono text-[10.5px] text-mist-400">{monthLabel(item.ultima)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <Pagination page={safePage} pages={pages} total={filtered.length} pageSize={pageSize} onPage={setPage} />
              </>
            )}
            <div className="border-t border-line px-4 py-3 text-[10.5px] leading-relaxed text-mist-500">
              {data?.disclaimer ??
                'Cadencia estimada con agregados mensuales; no representa fechas exactas de compra. El riesgo se calcula por caída de actividad y meses sin compra.'}
            </div>
          </Panel>
        </>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Caídas de producto                                                  */
/* ------------------------------------------------------------------ */

function CaidasTab({ navigate, initialCod }: { navigate: (to: string) => void; initialCod: string }) {
  const [codes, setCodes] = useState<string[]>(initialCod ? [initialCod] : []);
  const [role, setRole] = useState<Role>('ORIGEN');
  const [ventana, setVentana] = useState(3);
  const [onlyDeclines, setOnlyDeclines] = useState(false);
  const [search, setSearch] = useState('');

  const state = useAsync<ProductDeclinesResponse | null>(async () => {
    if (!codes.length) return null;
    return api.market<ProductDeclinesResponse>('analytics/product-declines', {
      cod_entidades: codes,
      rol: role,
      ventana_meses: ventana,
    });
  }, [codes.join(','), role, ventana]);

  const data = state.data;
  const items = data?.items ?? [];
  const declines = useMemo(() => items.filter((i) => typeof i.variacion === 'number' && i.variacion < 0), [items]);
  const newOnes = useMemo(() => items.filter((i) => i.variacion === null), [items]);
  const worst = useMemo(() => {
    const list = declines.slice().sort((a, b) => (a.variacion ?? 0) - (b.variacion ?? 0));
    return list[0] ?? null;
  }, [declines]);

  const visible = useMemo(() => {
    const tokens = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return items
      .filter((item) => {
        if (onlyDeclines && !(typeof item.variacion === 'number' && item.variacion < 0)) return false;
        if (!tokens.length) return true;
        return tokens.every((t) => item.producto.toLowerCase().includes(t));
      })
      .sort((a, b) => {
        const av = a.variacion === null ? Number.POSITIVE_INFINITY : a.variacion;
        const bv = b.variacion === null ? Number.POSITIVE_INFINITY : b.variacion;
        return av - bv || b.unidades_reciente - a.unidades_reciente;
      });
  }, [items, onlyDeclines, search]);

  const addCode = (cod: string) => {
    setCodes((prev) => (prev.includes(cod) || prev.length >= 100 ? prev : [...prev, cod]));
  };

  return (
    <div className="space-y-4">
      <Panel bodyClassName="p-3.5">
        <div className="grid gap-3 lg:grid-cols-12">
          <div className="lg:col-span-5">
            <div className="label mb-2">Añadir droguería / proveedor</div>
            <EntitySearchInput
              placeholder="Buscar entidad para añadir a la consulta…"
              onSelect={(entity) => addCode(entity.cod_entidad)}
              clearOnSelect
              excludeCodes={codes}
            />
          </div>
          <div className="lg:col-span-3">
            <div className="label mb-2">Rol analizado</div>
            <Segmented
              className="w-full"
              value={role}
              onChange={setRole}
              options={[
                { value: 'ORIGEN', label: 'Origen' },
                { value: 'DESTINO', label: 'Destino' },
              ]}
            />
          </div>
          <div className="lg:col-span-2">
            <div className="label mb-2">Ventana</div>
            <select className="input" value={ventana} onChange={(e) => setVentana(Number(e.target.value))} aria-label="Ventana en meses">
              <option value={1}>1 mes</option>
              <option value={2}>2 meses</option>
              <option value={3}>3 meses</option>
              <option value={6}>6 meses</option>
              <option value={12}>12 meses</option>
            </select>
          </div>
          <div className="flex items-end lg:col-span-2">
            <button type="button" className="btn w-full" onClick={state.reload} disabled={state.loading || !codes.length}>
              <RefreshCw className={cn('h-3.5 w-3.5', state.loading && 'animate-spin')} /> Analizar
            </button>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-line pt-3">
          <span className="label mr-1">Códigos ({codes.length})</span>
          {codes.length === 0 && <span className="text-[11.5px] text-mist-500">Añade al menos una entidad para comparar ventanas.</span>}
          {codes.map((code) => (
            <span key={code} className="inline-flex items-center gap-1.5 rounded-md border border-line-strong bg-abyss-900 px-2 py-1 font-mono text-[10.5px] text-mist-300">
              #{code}
              <button
                type="button"
                className="text-mist-500 hover:text-rose-300"
                onClick={() => setCodes((prev) => prev.filter((c) => c !== code))}
                aria-label={`Quitar ${code}`}
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>
      </Panel>

      {!codes.length ? (
        <EmptyState
          icon={Package}
          title="Selecciona una o varias entidades"
          description="La API compara dos ventanas consecutivas de meses completos (excluyendo el mes actual) y detecta productos cuya demanda observada cae. Añade códigos de entidad arriba para comenzar."
          className="panel !py-16"
        />
      ) : state.loading && !data ? (
        <LoadingBlock label="Comparando ventanas de productos" />
      ) : state.error && !data ? (
        <ErrorBlock message={state.error} onRetry={state.reload} />
      ) : !data ? (
        <EmptyState icon={Package} title="Sin respuesta de la API" />
      ) : (
        <>
          {data.complete ? (
            <div className="flex w-full items-start gap-2.5 rounded-lg border border-emerald-400/30 bg-emerald-400/[0.06] px-4 py-3 text-[12px] leading-relaxed text-emerald-200">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              <div>
                <span className="font-medium">Cobertura completa en ambos períodos.</span> Los resultados son aptos para generar
                alertas de caída de producto.
              </div>
            </div>
          ) : (
            <div className="flex w-full items-start gap-2.5 rounded-lg border border-amber/35 bg-amber/[0.07] px-4 py-3 text-[12px] leading-relaxed text-amber-soft">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <div>
                <span className="font-medium">Cobertura incompleta.</span> Falta cobertura en alguno de los dos períodos
                comparados; no generes alertas concluyentes con estos resultados. Revisa la cobertura analítica en{' '}
                <button type="button" className="underline underline-offset-2" onClick={() => navigate('/datos')}>
                  Datos &amp; cobertura
                </button>
                .
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            <StatCard label="Productos en la ventana" value={fmtInt(items.length)} sub={data.coverage?.meses ? `${data.coverage.meses} meses de cobertura` : 'según cobertura disponible'} icon={Package} tone="signal" />
            <StatCard label="Productos en caída" value={fmtInt(declines.length)} sub="variación negativa entre ventanas" icon={TrendingDown} tone="neg" />
            <StatCard label="Nuevos / sin base" value={fmtInt(newOnes.length)} sub="sin unidades en la ventana previa" icon={Info} tone="amber" />
            <StatCard
              label="Mayor caída"
              value={worst && worst.variacion !== null ? fmtPctSigned(worst.variacion * 100, 0) : '—'}
              sub={worst ? worst.producto : 'sin caídas registradas'}
              icon={Siren}
              tone="default"
            />
          </div>

          <Panel
            eyebrow="Comparación de ventanas consecutivas"
            title="Caídas de productos"
            icon={TrendingDown}
            noPadding
            actions={
              <div className="flex flex-wrap items-center gap-2">
                <label className="flex cursor-pointer items-center gap-2 text-[11.5px] text-mist-300">
                  <input
                    type="checkbox"
                    className="h-3.5 w-3.5 accent-teal-400"
                    checked={onlyDeclines}
                    onChange={(event) => setOnlyDeclines(event.target.checked)}
                  />
                  Solo caídas
                </label>
                <div className="relative w-52">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-mist-500" />
                  <input
                    className="input !py-1.5 !pl-8 text-[12px]"
                    placeholder="Filtrar producto…"
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    aria-label="Filtrar productos"
                  />
                </div>
              </div>
            }
          >
            {visible.length === 0 ? (
              <EmptyState
                icon={Package}
                title={onlyDeclines ? 'Sin caídas detectadas' : 'Sin productos para mostrar'}
                description="Prueba desactivando «Solo caídas», ampliando la ventana o revisando la cobertura de los períodos."
              />
            ) : (
              <div className="max-h-[560px] overflow-auto">
                <table className="table-shell">
                  <thead>
                    <tr>
                      <th className="w-10">#</th>
                      <th>Producto</th>
                      <th className="text-right">Unid. previa</th>
                      <th className="text-right">Unid. reciente</th>
                      <th className="text-right">Variación</th>
                      <th className="w-[18%]">Lectura</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visible.map((item, index) => {
                      const v = item.variacion;
                      return (
                        <tr key={`${item.producto}-${index}`}>
                          <td className="nums font-mono text-[10.5px] text-mist-500">{String(index + 1).padStart(2, '0')}</td>
                          <td className="max-w-[420px]">
                            <div className="line-clamp-2 text-[12px] leading-snug text-mist-100">{item.producto}</div>
                          </td>
                          <td className="nums text-right font-mono text-[11.5px] text-mist-400">{fmtCompact(item.unidades_previa)}</td>
                          <td className="nums text-right font-mono text-[11.5px] text-mist-100">{fmtCompact(item.unidades_reciente)}</td>
                          <td className="nums text-right font-mono text-[12px] font-semibold">
                            {v === null ? (
                              <span className="text-[10.5px] font-normal text-mist-500">Sin base</span>
                            ) : (
                              <span className={v < 0 ? 'text-neg' : v > 0 ? 'text-pos' : 'text-mist-300'}>{fmtPctSigned(v * 100, 0)}</span>
                            )}
                          </td>
                          <td>
                            {v === null ? (
                              <Badge className="border-line-strong bg-abyss-700 text-mist-400">Nuevo en ventana</Badge>
                            ) : v < 0 ? (
                              <Badge className="border-rose-400/40 bg-rose-400/10 text-rose-300">
                                {v <= -0.5 ? 'Caída fuerte' : 'Caída'}
                              </Badge>
                            ) : (
                              <Badge className="border-emerald-400/35 bg-emerald-400/10 text-emerald-300">Crecimiento</Badge>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            <div className="border-t border-line px-4 py-3 text-[10.5px] leading-relaxed text-mist-500">
              {data.methodology ??
                'Compara dos ventanas consecutivas de meses completos excluyendo el mes actual. Volumen = despachos del mercado, no ventas al consumidor. Si la cobertura es incompleta no deben generarse alertas.'}
              {data.coverage?.envios_recientes !== undefined ? ` Envíos recientes considerados: ${fmtInt(data.coverage.envios_recientes)}.` : ''}
            </div>
          </Panel>
        </>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Página                                                              */
/* ------------------------------------------------------------------ */

export default function RiesgoPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const tab = (['resiliencia', 'nodos', 'monopolio', 'churn', 'caidas'].includes(searchParams.get('tab') ?? '')
    ? searchParams.get('tab')
    : 'resiliencia') as Tab;
  const cod = searchParams.get('cod') ?? '3464';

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

  return (
    <div className="animate-fade-up space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="label mb-1.5">Inteligencia · Riesgo comercial y de suministro</div>
          <h1 className="text-[24px] font-semibold tracking-[-0.01em] text-mist-50 lg:text-[27px]">Radar de riesgo</h1>
          <p className="mt-1 max-w-2xl text-[12.5px] leading-relaxed text-mist-500">
            Detecta dependencias críticas de suministro, estados con mayor concentración de proveedores, clientes en riesgo
            de fuga y productos cuya demanda observada está cayendo.
          </p>
        </div>
        <Badge className="border-amber/40 bg-amber/[0.08] text-amber-soft" dot="var(--chart-gold)">
          Señales de actividad observada · no calificación crediticia
        </Badge>
      </div>

      <div className="flex flex-wrap items-center gap-1 border-b border-line">
        {TABS.map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => patch({ tab: item.id === 'resiliencia' ? null : item.id })}
              className={cn(
                '-mb-px flex items-center gap-2 border-b-2 px-3.5 py-2.5 text-[12.5px] font-medium transition-colors',
                active ? 'border-signal text-mist-50' : 'border-transparent text-mist-500 hover:text-mist-200',
              )}
            >
              <Icon className={cn('h-3.5 w-3.5', active ? 'text-signal' : 'text-mist-600')} strokeWidth={1.8} />
              {item.label}
            </button>
          );
        })}
      </div>

      {tab === 'resiliencia' && <ResilienciaTab navigate={navigate} />}
      {tab === 'nodos' && <NodosTab navigate={navigate} />}
      {tab === 'monopolio' && <MonopolioTab navigate={navigate} />}
      {tab === 'churn' && <ChurnTab navigate={navigate} initialCod={cod} onCodChange={(value) => patch({ cod: value })} />}
      {tab === 'caidas' && <CaidasTab navigate={navigate} initialCod={cod} />}
    </div>
  );
}
