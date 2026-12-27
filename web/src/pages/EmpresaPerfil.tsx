import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  ArrowUpRight,
  BarChart3,
  Boxes,
  Briefcase,
  Building2,
  CalendarClock,
  Crosshair,
  ExternalLink,
  GitCompareArrows,
  Layers,
  ListPlus,
  LockKeyhole,
  Mail,
  MapPin,
  Network,
  Package,
  Phone,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Star,
  TrendingUp,
  Truck,
  User,
  Users,
  Waypoints,
} from 'lucide-react';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { api } from '../lib/api';
import { useAsync } from '../lib/hooks';
import { useApp } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { useCredits } from '../context/CreditsContext';
import { CustomerTimeline } from '../components/CustomerTimeline';
import { CHART, churnLabel, churnStyle, sowTierStyle } from '../lib/constants';
import { costMultiplierFor, fieldCostFor, packCostFor } from '../lib/credits';
import {
  cn,
  errorMessage,
  factorLabel,
  fmtCompact,
  fmtDate,
  fmtDec,
  fmtInt,
  fmtPctSigned,
  fmtShare,
  monthLabel,
  signalLabel,
} from '../lib/format';
import type {
  ChurnResponse,
  CrossSellResponse,
  EntityAnalytics,
  EntitySummary,
  GrafoResponse,
  IntelData,
  ProductsResponse,
  Role,
  PremiumField,
  RevealRequest,
  RevealResult,
  ScoreItem,
  SowResponse,
  SupplierPharmaciesResponse,
  SupplyResponse,
} from '../lib/types';
import {
  Badge,
  CopyButton,
  EmptyState,
  ErrorBlock,
  InlineStat,
  KeyValue,
  LoadingBlock,
  MiniBar,
  Panel,
  RoleBadge,
  ScoreGauge,
  Segmented,
  Skeleton,
  Spinner,
  StatCard,
  TierBadge,
} from '../components/ui';
import { NetworkGraph } from '../components/NetworkGraph';

type Tab = 'resumen' | 'red' | 'productos' | 'cartera';

const TABS: Array<{ id: Tab; label: string; icon: typeof Activity }> = [
  { id: 'resumen', label: 'Resumen 360', icon: Activity },
  { id: 'red', label: 'Mapa de red', icon: Waypoints },
  { id: 'productos', label: 'Productos', icon: Package },
  { id: 'cartera', label: 'Cartera y riesgo', icon: Briefcase },
];

function scoreColor(value: number): string {
  if (value >= 65) return CHART.signal;
  if (value >= 35) return CHART.amber;
  return CHART.neg;
}

/* ------------------------------------------------------------------ */
/* Tendencia mensual                                                   */
/* ------------------------------------------------------------------ */

function TrendSection({ analytics, role }: { analytics: EntityAnalytics | null; role: Role }) {
  const [metric, setMetric] = useState<'envios' | 'unidades'>('envios');
  const rows = useMemo(() => {
    if (!analytics) return [];
    return analytics.trend
      .filter((row) => row.rol === role)
      .slice()
      .sort((a, b) => a.month.localeCompare(b.month))
      .map((row) => ({
        ...row,
        label: monthLabel(row.month),
      }));
  }, [analytics, role]);

  if (!rows.length) {
    return (
      <EmptyState
        icon={TrendingUp}
        title={`Sin actividad observada como ${role === 'ORIGEN' ? 'proveedor' : 'comprador'}`}
        description="No hay serie mensual para este rol en los últimos 12 meses. Cambia el rol para ver la actividad del otro lado."
      />
    );
  }

  const total = rows.reduce((acc, row) => acc + (metric === 'envios' ? row.envios : row.unidades), 0);

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-[11.5px] text-mist-500">
          <RoleBadge role={role} />
          <span>
            Total período: <span className="nums font-mono text-mist-200">{metric === 'envios' ? fmtInt(total) : fmtCompact(total)}</span>{' '}
            {metric === 'envios' ? 'envíos' : 'unidades'}
          </span>
        </div>
        <Segmented
          size="sm"
          value={metric}
          onChange={setMetric}
          options={[
            { value: 'envios', label: 'Envíos' },
            { value: 'unidades', label: 'Unidades' },
          ]}
        />
      </div>
      <div className="h-[250px] w-full">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={rows} margin={{ top: 8, right: 10, left: -4, bottom: 0 }}>
            <defs>
              <linearGradient id="entityTrend" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={metric === 'unidades' ? CHART.violet : CHART.signal} stopOpacity={0.32} />
                <stop offset="100%" stopColor={metric === 'unidades' ? CHART.violet : CHART.signal} stopOpacity={0.02} />
              </linearGradient>
            </defs>
            <CartesianGrid stroke={CHART.grid} vertical={false} strokeDasharray="3 3" />
            <XAxis dataKey="label" tickLine={false} axisLine={{ stroke: CHART.grid }} tickMargin={8} />
            <YAxis tickLine={false} axisLine={false} tickFormatter={(v: number) => fmtCompact(v)} width={58} />
            <Tooltip
              cursor={{ stroke: CHART.axis, strokeDasharray: '3 3' }}
              content={(props) => {
                const { active, payload } = props as unknown as {
                  active?: boolean;
                  payload?: Array<{ payload: (typeof rows)[number] }>;
                };
                if (!active || !payload?.length) return null;
                const point = payload[0].payload;
                return (
                  <div className="rounded-lg border border-line-strong bg-abyss-900/95 px-3.5 py-2.5 text-[11.5px] shadow-2xl backdrop-blur">
                    <div className="label mb-1.5">{monthLabel(point.month)}</div>
                    <div className="flex items-center justify-between gap-6">
                      <span className="text-mist-400">Envíos</span>
                      <span className="nums font-mono text-mist-50">{fmtInt(point.envios)}</span>
                    </div>
                    <div className="mt-1 flex items-center justify-between gap-6">
                      <span className="text-mist-400">Unidades</span>
                      <span className="nums font-mono text-mist-50">{fmtInt(point.unidades)}</span>
                    </div>
                    <div className="mt-1 flex items-center justify-between gap-6">
                      <span className="text-mist-400">Contrapartes</span>
                      <span className="nums font-mono text-mist-50">{fmtInt(point.contrapartes)}</span>
                    </div>
                  </div>
                );
              }}
            />
            <Area
              type="monotone"
              dataKey={metric}
              stroke={metric === 'unidades' ? CHART.violet : CHART.signal}
              strokeWidth={2.4}
              fill="url(#entityTrend)"
              dot={{ r: 3, fill: metric === 'unidades' ? CHART.violet : CHART.signal, strokeWidth: 0 }}
              activeDot={{ r: 5 }}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
      <div className="mt-2 border-t border-line pt-2.5 text-[10.5px] text-mist-500">
        {rows.length} mes(es) con actividad en los últimos 12 meses · el último mes puede estar en curso.
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Score + benchmark                                                   */
/* ------------------------------------------------------------------ */

function ScoreSection({
  role,
  setRole,
  score,
  benchmark,
  estado,
}: {
  role: Role;
  setRole: (role: Role) => void;
  score: ScoreItem | null;
  benchmark: IntelData['benchmarks']['ORIGEN'];
  estado: string | null;
}) {
  const activeScore = score && score.score > 0 ? score : null;
  const activeBench = benchmark && benchmark.entidad.score > 0 ? benchmark : null;
  const comps = activeScore?.componentes;

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-[11.5px] text-mist-500">
          <span>Rol analizado:</span>
          <Segmented
            size="sm"
            value={role}
            onChange={setRole}
            options={[
              { value: 'ORIGEN', label: 'Proveedor (origen)' },
              { value: 'DESTINO', label: 'Comprador (destino)' },
            ]}
          />
        </div>
        {activeScore && <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-mist-600">Últimos 12 meses</span>}
      </div>

      {!activeScore && !activeBench ? (
        <EmptyState
          icon={BarChart3}
          title={`Sin actividad observada como ${role === 'ORIGEN' ? 'proveedor' : 'comprador'}`}
          description={`Esta empresa no registra envíos como ${role === 'ORIGEN' ? 'origen' : 'destino'} en los últimos 12 meses, por lo que no tiene score en ese rol. Prueba con el otro rol.`}
        />
      ) : (
        <div className="space-y-5">
          <div className="flex flex-col gap-5 md:flex-row md:items-center">
            <div className="flex items-center gap-4">
              <ScoreGauge
                score={activeScore?.score ?? activeBench?.entidad.score ?? 0}
                tier={activeScore?.tier ?? activeBench?.entidad.tier}
                label="SCORE"
                size={118}
              />
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <TierBadge tier={activeScore?.tier ?? activeBench?.entidad.tier} />
                  <Badge className="border-line-strong bg-abyss-700 text-mist-300">
                    Tier {activeScore?.tier ?? activeBench?.entidad.tier}
                  </Badge>
                </div>
                <p className="mt-2 max-w-xs text-[11.5px] leading-relaxed text-mist-500">
                  Score de actividad del mercado. No es una calificación crediticia ni un historial de pagos.
                </p>
                <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11.5px] text-mist-400">
                  {activeScore && (
                    <span>
                      Percentil global: <span className="nums font-mono text-mist-100">{fmtDec(activeScore.percentil, 1)}</span>
                    </span>
                  )}
                  {activeBench && activeBench.ranking.de > 0 && (
                    <span>
                      Ranking peers: <span className="nums font-mono text-mist-100">#{activeBench.ranking.posicion}</span> de{' '}
                      <span className="nums font-mono text-mist-100">{activeBench.ranking.de}</span>
                    </span>
                  )}
                </div>
                {activeBench && (
                  <div className="mt-2 text-[11px] text-mist-500">
                    Grupo comparable: {activeBench.peer_group.criterio} · {estado || activeBench.entidad.estado}
                  </div>
                )}
              </div>
            </div>

            {comps && (
              <div className="grid flex-1 grid-cols-1 gap-x-6 gap-y-2.5 sm:grid-cols-2">
                {(
                  [
                    ['volumen', 'Volumen'],
                    ['frecuencia', 'Frecuencia'],
                    ['diversificacion', 'Diversificación'],
                    ['antiguedad', 'Antigüedad'],
                    ['estabilidad', 'Estabilidad'],
                    ['crecimiento', 'Crecimiento'],
                  ] as Array<[keyof typeof comps, string]>
                ).map(([key, label]) => (
                  <div key={key}>
                    <div className="mb-1 flex items-center justify-between gap-2">
                      <span className="text-[11.5px] text-mist-300">{label}</span>
                      <span className="nums font-mono text-[10.5px] text-mist-400">{fmtDec(comps[key], 1)}</span>
                    </div>
                    <MiniBar value={comps[key]} max={100} color={scoreColor(comps[key])} height={5} />
                  </div>
                ))}
              </div>
            )}
          </div>

          {activeBench && activeBench.comparativos.length > 0 && (
            <div>
              <div className="label mb-2.5">Benchmark frente a su grupo comparable</div>
              <div className="grid gap-3 md:grid-cols-3">
                {activeBench.comparativos.map((comp) => (
                  <div key={comp.factor} className="rounded-lg border border-line bg-abyss-925/60 p-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[12px] font-medium text-mist-200">{factorLabel(comp.factor)}</span>
                      <span className="nums rounded-md border border-line bg-abyss-900 px-1.5 py-0.5 font-mono text-[10px] text-signal-bright">
                        P{fmtDec(comp.percentil, 0)}
                      </span>
                    </div>
                    <div className="nums mt-2 font-mono text-[19px] font-semibold leading-none text-mist-50">
                      {fmtCompact(comp.valor)}
                    </div>
                    <MiniBar value={comp.percentil} max={100} color={CHART.signal} height={4} className="mt-2.5" />
                    <div className="mt-2.5 grid grid-cols-3 gap-2 border-t border-line pt-2 text-[10px] text-mist-500">
                      <div>
                        <div className="label !text-[8.5px]">Mediana</div>
                        <div className="nums mt-0.5 font-mono text-[10.5px] text-mist-300">{fmtCompact(comp.mediana)}</div>
                      </div>
                      <div>
                        <div className="label !text-[8.5px]">P75</div>
                        <div className="nums mt-0.5 font-mono text-[10.5px] text-mist-300">{fmtCompact(comp.p75)}</div>
                      </div>
                      <div>
                        <div className="label !text-[8.5px]">Máx.</div>
                        <div className="nums mt-0.5 font-mono text-[10.5px] text-mist-300">{fmtCompact(comp.max)}</div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Tab: Red                                                            */
/* ------------------------------------------------------------------ */

function NetworkTab({ cod, role, setRole }: { cod: string; role: Role; setRole: (role: Role) => void }) {
  const navigate = useNavigate();
  const state = useAsync<GrafoResponse>(
    () => api.market<GrafoResponse>('analytics/advanced/grafo', { cod_entidad: cod, rol: role, meses: 12, limite: 60 }),
    [cod, role],
  );
  const items = [...(state.data?.contrapartes ?? [])].sort((a, b) => b.unidades - a.unidades || b.envios - a.envios);
  const maxUnits = Math.max(1, ...items.map((i) => i.unidades));

  return (
    <Panel
      eyebrow="Grafo de relaciones comerciales"
      title="Red de contrapartes"
      icon={Waypoints}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <Segmented
            size="sm"
            value={role}
            onChange={setRole}
            options={[
              { value: 'ORIGEN', label: 'Como proveedor' },
              { value: 'DESTINO', label: 'Como comprador' },
            ]}
          />
          <button
            type="button"
            className="btn btn-xs"
            onClick={() => navigate(`/red?cod=${encodeURIComponent(cod)}&rol=${role}`)}
          >
            <ExternalLink className="h-3 w-3" /> Abrir mapa
          </button>
        </div>
      }
      bodyClassName="p-4"
    >
      {state.loading && !state.data ? (
        <LoadingBlock label="Calculando grafo de relaciones" />
      ) : state.error ? (
        <ErrorBlock message={state.error} onRetry={state.reload} />
      ) : items.length === 0 ? (
        <EmptyState
          icon={Network}
          title="Sin contrapartes en este rol"
          description="No se observaron relaciones comerciales para esta entidad en los últimos 12 meses con el rol seleccionado."
        />
      ) : (
        <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
          <NetworkGraph
            centro={cod}
            centroNombre={state.data?.centro === cod ? 'Esta empresa' : cod}
            role={role}
            counterparties={items}
            height={540}
            onSelect={(code) => navigate(`/empresas/${code}`)}
          />
          <div className="flex max-h-[540px] flex-col overflow-hidden rounded-lg border border-line bg-abyss-925/50">
            <div className="flex items-center justify-between border-b border-line px-3.5 py-2.5">
              <span className="label label-bright">Contrapartes por volumen</span>
              <span className="nums font-mono text-[10px] text-mist-500">{fmtInt(state.data?.contrapartes.length ?? 0)}</span>
            </div>
            <div className="flex-1 space-y-1 overflow-y-auto p-1.5">
              {items.slice(0, 25).map((item, index) => (
                <button
                  key={`${item.cod_contraparte}-${index}`}
                  type="button"
                  onClick={() => navigate(`/empresas/${item.cod_contraparte}`)}
                  className="group block w-full rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-abyss-800"
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="line-clamp-1 text-[12px] font-medium text-mist-100 group-hover:text-signal-bright">
                      {item.razon_social}
                    </span>
                    <ArrowUpRight className="mt-0.5 h-3 w-3 shrink-0 text-mist-600 group-hover:text-signal" />
                  </div>
                  <div className="mt-0.5 flex items-center justify-between gap-2 text-[10.5px] text-mist-500">
                    <span className="truncate">
                      {item.tipo} · {item.estado}
                    </span>
                    <span className="nums shrink-0 font-mono">
                      {fmtCompact(item.unidades)} u · {fmtCompact(item.envios)} g
                    </span>
                  </div>
                  <MiniBar value={item.unidades} max={maxUnits} color={CHART.signal} height={3} className="mt-1.5" />
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </Panel>
  );
}

/* ------------------------------------------------------------------ */
/* Tab: Productos                                                      */
/* ------------------------------------------------------------------ */

function ProductsTab({ cod }: { cod: string }) {
  const navigate = useNavigate();
  const state = useAsync<{
    supply: SupplyResponse | null;
    pharmacyProducts: ProductsResponse | null;
    clients: SupplierPharmaciesResponse | null;
  }>(async () => {
    const [supply, pharmacyProducts, clients] = await Promise.all([
      api.market<SupplyResponse>('analytics/pharmacy/supply', { cod_destino: cod, meses: 12, limite: 10 }).catch(() => null),
      api.market<ProductsResponse>(`analytics/pharmacy/${encodeURIComponent(cod)}/products`, { meses: 12, limite: 10 }).catch(() => null),
      api
        .market<SupplierPharmaciesResponse>(`analytics/supplier/${encodeURIComponent(cod)}/pharmacies`, {
          meses: 12,
          limite: 20,
          top_productos: 4,
        })
        .catch(() => null),
    ]);
    return { supply, pharmacyProducts, clients };
  }, [cod]);

  if (state.loading && !state.data) return <LoadingBlock label="Cargando productos y contrapartes" />;
  if (state.error && !state.data) return <ErrorBlock message={state.error} onRetry={state.reload} />;

  const supply = state.data?.supply;
  const products = state.data?.pharmacyProducts;
  const clients = state.data?.clients;
  const supplyItems = supply?.items ?? [];
  const productItems = products?.items ?? [];
  const clientItems = clients?.items ?? [];
  const maxSupply = Math.max(1, ...supplyItems.map((i) => i.unidades));
  const maxProduct = Math.max(1, ...productItems.map((i) => i.unidades));

  if (!supplyItems.length && !productItems.length && !clientItems.length) {
    return (
      <EmptyState
        icon={Package}
        title="Sin movimientos de productos observados"
        description="No se encontraron compras (como farmacia) ni despachos a clientes (como proveedor) en los últimos 12 meses para esta entidad."
      />
    );
  }

  return (
    <div className="space-y-4">
      <div className="grid gap-4 xl:grid-cols-2">
        <Panel eyebrow="Compras observadas como destino" title="Proveedores de la farmacia" icon={Truck} noPadding>
          {supplyItems.length === 0 ? (
            <EmptyState icon={Truck} title="Sin proveedores observados" description="Sin compras registradas en 12 meses." className="!py-8" />
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="table-shell">
                  <thead>
                    <tr>
                      <th>Proveedor</th>
                      <th className="text-right">Unidades</th>
                      <th className="text-right">Envíos</th>
                      <th className="w-[24%]">Participación</th>
                      <th>Última</th>
                    </tr>
                  </thead>
                  <tbody>
                    {supplyItems.map((item) => (
                      <tr key={item.cod_entidad} className="cursor-pointer" onClick={() => navigate(`/empresas/${item.cod_entidad}`)}>
                        <td className="max-w-[260px]">
                          <div className="line-clamp-1 text-[12px] font-medium text-mist-100">{item.razon_social}</div>
                          <div className="mt-0.5 flex items-center gap-1.5 text-[10px] text-mist-500">
                            <span className="font-mono">#{item.cod_entidad}</span> · {item.tipo}
                          </div>
                        </td>
                        <td className="nums text-right font-mono text-[11.5px] text-mist-100">{fmtCompact(item.unidades)}</td>
                        <td className="nums text-right font-mono text-[11.5px] text-mist-400">{fmtInt(item.envios)}</td>
                        <td>
                          <div className="flex items-center gap-2">
                            <MiniBar value={item.unidades} max={maxSupply} color={CHART.amber} height={4} />
                            <span className="nums w-12 shrink-0 text-right font-mono text-[10.5px] text-mist-400">{fmtShare(item.share)}</span>
                          </div>
                        </td>
                        <td className="whitespace-nowrap font-mono text-[10.5px] text-mist-400">{monthLabel(item.ultima)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="border-t border-line px-4 py-2.5 text-[10.5px] text-mist-500">
                {supply?.total ?? supplyItems.length} proveedores · participación según unidades del mercado observadas.
              </div>
            </>
          )}
        </Panel>

        <Panel eyebrow="Top productos recibidos" title="Mezcla de compras" icon={Package} noPadding>
          {productItems.length === 0 ? (
            <EmptyState icon={Package} title="Sin productos recibidos" description="Sin compras registradas en 12 meses." className="!py-8" />
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="table-shell">
                  <thead>
                    <tr>
                      <th className="w-8">#</th>
                      <th>Producto</th>
                      <th className="text-right">Unidades</th>
                      <th className="text-right">Renglones</th>
                      <th className="w-[20%]">Volumen</th>
                    </tr>
                  </thead>
                  <tbody>
                    {productItems.map((item, index) => (
                      <tr key={`${item.producto}-${index}`}>
                        <td className="nums font-mono text-[10.5px] text-mist-500">{String(index + 1).padStart(2, '0')}</td>
                        <td className="max-w-[300px]">
                          <div className="line-clamp-2 text-[12px] leading-snug text-mist-100">{item.producto}</div>
                        </td>
                        <td className="nums text-right font-mono text-[11.5px] text-mist-100">{fmtCompact(item.unidades)}</td>
                        <td className="nums text-right font-mono text-[11.5px] text-mist-400">{fmtInt(item.renglones)}</td>
                        <td>
                          <MiniBar value={item.unidades} max={maxProduct} color={CHART.signal} height={4} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="border-t border-line px-4 py-2.5 text-[10.5px] text-mist-500">
                {products?.total ?? productItems.length} productos distintos · envíos únicos por producto no disponibles en el agregado.
              </div>
            </>
          )}
        </Panel>
      </div>

      <Panel eyebrow="Despachos como origen" title="Clientes atendidos como proveedor" icon={Users} noPadding>
        {clientItems.length === 0 ? (
          <EmptyState
            icon={Users}
            title="Sin clientes observados como proveedor"
            description="Esta entidad no registra despachos como origen en los últimos 12 meses."
            className="!py-8"
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="table-shell">
                <thead>
                  <tr>
                    <th>Cliente</th>
                    <th>Ubicación</th>
                    <th className="text-right">Envíos</th>
                    <th className="text-right">Unidades</th>
                    <th>Top productos</th>
                  </tr>
                </thead>
                <tbody>
                  {clientItems.map((item) => (
                    <tr key={item.cod_entidad} className="cursor-pointer" onClick={() => navigate(`/empresas/${item.cod_entidad}`)}>
                      <td className="max-w-[300px]">
                        <div className="line-clamp-1 text-[12px] font-medium text-mist-100">{item.razon_social}</div>
                        <div className="mt-0.5 font-mono text-[10px] text-mist-500">#{item.cod_entidad} · {item.tipo}</div>
                      </td>
                      <td className="whitespace-nowrap text-[11.5px] text-mist-400">{item.estado}</td>
                      <td className="nums text-right font-mono text-[11.5px] text-mist-200">{fmtCompact(item.envios)}</td>
                      <td className="nums text-right font-mono text-[11.5px] text-mist-100">{fmtCompact(item.unidades)}</td>
                      <td>
                        <div className="flex flex-wrap gap-1">
                          {item.top_productos.map((p) => (
                            <span
                              key={p.producto}
                              title={`${p.producto} · ${fmtInt(p.unidades)} u`}
                              className="max-w-[170px] truncate rounded border border-line bg-abyss-900 px-1.5 py-0.5 text-[10px] text-mist-400"
                            >
                              {p.producto}
                            </span>
                          ))}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="border-t border-line px-4 py-2.5 text-[10.5px] text-mist-500">
              {clients?.total ?? clientItems.length} clientes observados · top {clients?.items[0]?.top_productos.length ?? 4} productos por cliente.
            </div>
          </>
        )}
      </Panel>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Tab: Cartera y riesgo (origen)                                      */
/* ------------------------------------------------------------------ */

function PortfolioTab({ cod }: { cod: string }) {
  const navigate = useNavigate();
  const state = useAsync<{
    sow: SowResponse | null;
    churn: ChurnResponse | null;
    crossSell: CrossSellResponse | null;
  }>(async () => {
    const query = { cod_origen: cod, meses: 6, limite: 20 };
    const [sow, churn, crossSell] = await Promise.all([
      api.market<SowResponse>('analytics/relationships/sow', query).catch(() => null),
      api.market<ChurnResponse>('analytics/relationships/churn', query).catch(() => null),
      api.market<CrossSellResponse>('analytics/relationships/cross-sell', query).catch(() => null),
    ]);
    return { sow, churn, crossSell };
  }, [cod]);

  if (state.loading && !state.data) return <LoadingBlock label="Analizando cartera, churn y cross-sell" />;
  if (state.error && !state.data) return <ErrorBlock message={state.error} onRetry={state.reload} />;

  const sow = state.data?.sow;
  const churn = state.data?.churn;
  const crossSell = state.data?.crossSell;
  const sowItems = sow?.items ?? [];
  const churnItems = churn?.items ?? [];
  const crossItems = crossSell?.items ?? [];
  const highRisk = churnItems.filter((i) => i.riesgo === 'alto').length;

  if (!sow && !churn && !crossSell) {
    return (
      <EmptyState
        icon={Briefcase}
        title="Sin analítica de cartera"
        description="No se pudo calcular la cartera de esta entidad como proveedor en los últimos 6 meses."
      />
    );
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard label="Clientes en cartera" value={fmtInt(sow?.total ?? 0)} sub="con compras observadas (6 meses)" icon={Users} tone="signal" />
        <StatCard
          label="Riesgo alto (muestra)"
          value={`${highRisk}/${churnItems.length || 0}`}
          sub={`clientes en riesgo alto · ${fmtInt(churn?.total ?? 0)} en cartera`}
          icon={ShieldAlert}
          tone="neg"
        />
        <StatCard label="Oportunidades cross-sell" value={fmtInt(crossSell?.total ?? 0)} sub="productos que compran tus clientes" icon={Package} tone="amber" />
        <StatCard
          label="Clientes exclusivos"
          value={fmtInt(sowItems.filter((i) => i.tier === 'exclusivo').length)}
          sub="share ≥ 80% (top 20 mostrados)"
          icon={Star}
          tone="violet"
        />
      </div>

      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn btn-sm btn-primary" onClick={() => navigate(`/oportunidades?cod=${encodeURIComponent(cod)}`)}>
          <Crosshair className="h-3.5 w-3.5" /> Abrir oportunidades completas
        </button>
        <button type="button" className="btn btn-sm" onClick={() => navigate(`/riesgo?tab=churn&cod=${encodeURIComponent(cod)}`)}>
          <ShieldAlert className="h-3.5 w-3.5" /> Ver churn en radar de riesgo
        </button>
        <button type="button" className="btn btn-sm" onClick={state.reload} disabled={state.loading}>
          <RefreshCw className={cn('h-3.5 w-3.5', state.loading && 'animate-spin')} /> Recalcular
        </button>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <Panel eyebrow="Share of wallet" title="Clientes por participación" icon={Briefcase} noPadding>
          {sowItems.length === 0 ? (
            <EmptyState title="Sin clientes en cartera" className="!py-8" />
          ) : (
            <div className="overflow-x-auto">
              <table className="table-shell">
                <thead>
                  <tr>
                    <th>Cliente</th>
                    <th>Tier</th>
                    <th className="w-[22%]">Share</th>
                    <th className="text-right">Unidades mías / total</th>
                    <th>Última</th>
                  </tr>
                </thead>
                <tbody>
                  {sowItems.slice(0, 10).map((item) => (
                    <tr key={item.cod_entidad} className="cursor-pointer" onClick={() => navigate(`/empresas/${item.cod_entidad}`)}>
                      <td className="max-w-[220px]">
                        <div className="line-clamp-1 text-[12px] font-medium text-mist-100">{item.razon_social}</div>
                        <div className="mt-0.5 text-[10px] text-mist-500">
                          #{item.cod_entidad} · {item.estado} · {item.proveedores} prov.
                        </div>
                      </td>
                      <td>
                        <Badge className={sowTierStyle(item.tier)}>{item.tier}</Badge>
                      </td>
                      <td>
                        <div className="flex items-center gap-2">
                          <MiniBar value={item.share} max={1} color={item.share >= 0.8 ? CHART.pos : item.share >= 0.5 ? CHART.signal : CHART.amber} height={4} />
                          <span className="nums w-10 shrink-0 text-right font-mono text-[10.5px] text-mist-300">{fmtShare(item.share, 0)}</span>
                        </div>
                      </td>
                      <td className="nums text-right font-mono text-[10.5px] text-mist-300">
                        {fmtCompact(item.unidades_mias)} / {fmtCompact(item.unidades_total)}
                      </td>
                      <td className="whitespace-nowrap font-mono text-[10.5px] text-mist-400">{monthLabel(item.ultima)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {sow?.disclaimer && <div className="border-t border-line px-4 py-2.5 text-[10.5px] leading-relaxed text-mist-500">{sow.disclaimer}</div>}
        </Panel>

        <Panel eyebrow="Riesgo de fuga" title="Churn de clientes" icon={ShieldAlert} noPadding>
          {churnItems.length === 0 ? (
            <EmptyState title="Sin clientes en riesgo" className="!py-8" />
          ) : (
            <div className="overflow-x-auto">
              <table className="table-shell">
                <thead>
                  <tr>
                    <th>Cliente</th>
                    <th>Riesgo</th>
                    <th className="text-right">Variación</th>
                    <th className="text-right">Días sin compra</th>
                    <th>Última</th>
                  </tr>
                </thead>
                <tbody>
                  {[...churnItems]
                    .sort((a, b) => ['alto', 'medio', 'bajo'].indexOf(a.riesgo) - ['alto', 'medio', 'bajo'].indexOf(b.riesgo) || b.dias_sin_compra - a.dias_sin_compra)
                    .slice(0, 10)
                    .map((item) => (
                      <tr key={item.cod_entidad} className="cursor-pointer" onClick={() => navigate(`/empresas/${item.cod_entidad}`)}>
                        <td className="max-w-[230px]">
                          <div className="line-clamp-1 text-[12px] font-medium text-mist-100">{item.razon_social}</div>
                          <div className="mt-0.5 text-[10px] text-mist-500">
                            #{item.cod_entidad} · {item.estado} · {fmtInt(item.envios_total)} envíos
                          </div>
                        </td>
                        <td>
                          <Badge className={churnStyle(item.riesgo)}>{churnLabel(item.riesgo)}</Badge>
                        </td>
                        <td className="nums text-right font-mono text-[11px] text-neg">{fmtPctSigned(item.variacion * 100, 0)}</td>
                        <td className="nums text-right font-mono text-[11px] text-mist-200">{fmtInt(item.dias_sin_compra)}</td>
                        <td className="whitespace-nowrap font-mono text-[10.5px] text-mist-400">{monthLabel(item.ultima)}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          )}
          {churn?.disclaimer && <div className="border-t border-line px-4 py-2.5 text-[10.5px] leading-relaxed text-mist-500">{churn.disclaimer}</div>}
        </Panel>
      </div>

      <Panel eyebrow="Oportunidades de venta cruzada" title="Cross-sell" icon={Package} noPadding>
        {crossItems.length === 0 ? (
          <EmptyState title="Sin oportunidades de cross-sell" className="!py-8" />
        ) : (
          <div className="overflow-x-auto">
            <table className="table-shell">
              <thead>
                <tr>
                  <th className="w-8">#</th>
                  <th>Producto</th>
                  <th className="text-right">Clientes que compran</th>
                  <th className="text-right">Unidades clientes</th>
                  <th className="text-right">Unidades mías</th>
                  <th className="text-right">Oportunidad</th>
                </tr>
              </thead>
              <tbody>
                {crossItems.slice(0, 12).map((item, index) => (
                  <tr key={`${item.producto}-${index}`}>
                    <td className="nums font-mono text-[10.5px] text-mist-500">{String(index + 1).padStart(2, '0')}</td>
                    <td className="max-w-[380px]">
                      <div className="line-clamp-2 text-[12px] leading-snug text-mist-100">{item.producto}</div>
                    </td>
                    <td className="nums text-right font-mono text-[11.5px] text-mist-200">{fmtInt(item.clientes_compra)}</td>
                    <td className="nums text-right font-mono text-[11.5px] text-mist-300">{fmtCompact(item.unidades_clientes)}</td>
                    <td className="nums text-right font-mono text-[11.5px] text-mist-500">{fmtCompact(item.unidades_mias)}</td>
                    <td className="nums text-right font-mono text-[12px] font-semibold text-amber">{fmtCompact(item.oportunidad)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-4 py-2.5 text-[10.5px] text-mist-500">
          <span>{crossSell?.disclaimer ?? 'Oportunidad calculada sobre productos comprados por clientes de la organización en el período.'}</span>
          {crossSell && (
            <button type="button" className="btn btn-xs btn-ghost" onClick={() => navigate(`/oportunidades?cod=${encodeURIComponent(cod)}`)}>
              Ver todas <ArrowUpRight className="h-3 w-3" />
            </button>
          )}
        </div>
      </Panel>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Página                                                              */
/* ------------------------------------------------------------------ */

export default function EmpresaPerfilPage() {
  const { cod = '' } = useParams<{ cod: string }>();
  const navigate = useNavigate();
  const {
    workspace,
    addWatch,
    removeWatch,
    addCompare,
    removeCompare,
    compare,
    openAddToList,
    toast,
  } = useApp();
  const { can } = useAuth();
  const { wallet, reveal } = useCredits();
  const canList = can('crm.manage');
  const canWatch = can('alerts.manage');
  const canCompare = can('compare.view');
  const canNetwork = can('network.view');
  const canOpps = can('opportunities.view');
  const canContacts = can('contacts.view');
  const canCrm = can('crm.manage');
  const canCrmView = can(['crm.view', 'crm.manage']);
  const restrictedContacts = !canContacts;
  const visibleTabs = TABS.filter((item) => item.id !== 'cartera' || canOpps);
  const [revealingField, setRevealingField] = useState<string | null>(null);

  const handleReveal = async (request: RevealRequest) => {
    setRevealingField(request);
    try {
      const result = await reveal(cod, request);
      state.setData((prev) => (prev ? applyRevealToIntel(prev, result) : prev));
      toast(
        result.charged > 0
          ? `Datos revelados · −${result.charged} crédito(s)`
          : 'Los datos ya estaban desbloqueados en tu cuenta',
        'success',
      );
    } catch (error) {
      toast(errorMessage(error), 'error');
    } finally {
      setRevealingField(null);
    }
  };

  const [tab, setTab] = useState<Tab>('resumen');
  const [role, setRole] = useState<Role>('ORIGEN');
  const autoRole = useRef(false);

  const state = useAsync<IntelData>(
    () => api.get<IntelData>(`/entities/${encodeURIComponent(cod)}/intel`, { meses: 12 }),
    [cod],
  );
  const intel = state.data;
  const analytics = intel?.analytics ?? null;
  const entity: EntitySummary | null = intel?.entity ?? analytics?.entity ?? null;
  const score = intel?.scores[role] ?? null;
  const benchmark = intel?.benchmarks[role] ?? null;

  useEffect(() => {
    setTab('resumen');
    setRole('ORIGEN');
    autoRole.current = false;
  }, [cod]);

  useEffect(() => {
    if (!intel || autoRole.current) return;
    autoRole.current = true;
    const o = intel.scores.ORIGEN;
    const d = intel.scores.DESTINO;
    if ((!o || o.score === 0) && d && d.score > 0) setRole('DESTINO');
  }, [intel]);

  const isWatched = Boolean(workspace?.watchlist.some((w) => w.cod_entidad === cod));
  const inCompare = compare.includes(cod);

  if (state.loading && !intel) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-6 w-28" />
        <Skeleton className="h-24 w-full" />
        <div className="grid gap-4 xl:grid-cols-3">
          <div className="space-y-4 xl:col-span-2">
            <Skeleton className="h-80" />
            <Skeleton className="h-72" />
          </div>
          <div className="space-y-4">
            <Skeleton className="h-72" />
            <Skeleton className="h-56" />
          </div>
        </div>
      </div>
    );
  }

  if (state.error && !intel) {
    return (
      <div className="space-y-4">
        <BackButton onClick={() => navigate(-1)} />
        <ErrorBlock message={state.error} onRetry={state.reload} className="mt-6" />
      </div>
    );
  }

  const known = Boolean(entity || analytics || intel?.scores.ORIGEN || intel?.scores.DESTINO);
  if (!known) {
    return (
      <div className="space-y-4">
        <BackButton onClick={() => navigate(-1)} />
        <EmptyState
          icon={Building2}
          title={`No encontramos la empresa #${cod}`}
          description="El código de entidad no existe en el catálogo ni tiene actividad analítica. Verifica el código o busca por nombre en el directorio."
          action={
            <button type="button" className="btn btn-sm btn-primary" onClick={() => navigate('/empresas')}>
              Ir al directorio
            </button>
          }
          className="panel mt-6 !py-16"
        />
      </div>
    );
  }

  const nombre = entity?.razon_social ?? analytics?.entity.razon_social ?? `Entidad #${cod}`;
  const estado = entity?.estado ?? analytics?.entity.estado ?? null;
  const ciudad = entity?.ciudad ?? analytics?.entity.ciudad ?? null;
  const tipo = entity?.tipo ?? analytics?.entity.tipo ?? null;
  const rif = entity?.rif ?? analytics?.entity.rif ?? null;
  const direccion = entity?.direccion ?? analytics?.entity.direccion ?? null;
  const edoCiudad = entity?.edo_ciudad ?? analytics?.entity.edo_ciudad ?? null;
  const contacto = entity?.contacto ?? analytics?.entity.contacto ?? null;
  const email = entity?.email ?? analytics?.entity.email ?? null;
  const telefonos = entity?.telefonos ?? analytics?.entity.telefonos ?? null;
  const signals = analytics?.signals ?? null;
  const lockedFields = entity?.locked_fields ?? analytics?.entity.locked_fields ?? [];
  const costMultiplier = costMultiplierFor(tipo, wallet?.costMultipliers);
  const packCost = packCostFor(wallet?.costs, lockedFields, costMultiplier);
  const tierForHeader = intel?.scores.ORIGEN?.score && intel.scores.ORIGEN.score > 0 ? intel.scores.ORIGEN.tier : intel?.scores.DESTINO?.tier ?? null;

  return (
    <div className="animate-fade-up space-y-4">
      <BackButton onClick={() => navigate(-1)} />

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          <div className="mb-2 flex flex-wrap items-center gap-1.5">
            {tipo && <Badge className="border-signal/30 bg-signal/[0.07] text-signal-bright">{tipo}</Badge>}
            {tierForHeader && <TierBadge tier={tierForHeader} />}
            {(estado || ciudad) && (
              <Badge className="border-line-strong bg-abyss-800 text-mist-300">
                <MapPin className="h-3 w-3" /> {estado}
                {ciudad ? ` · ${ciudad}` : ''}
              </Badge>
            )}
            <span className="chip font-mono text-[10px]">Código #{cod}</span>
          </div>
          <h1 className="max-w-5xl text-[22px] font-semibold leading-tight tracking-[-0.01em] text-mist-50 lg:text-[26px]">
            {nombre}
          </h1>
          <p className="mt-1.5 max-w-3xl text-[12px] leading-relaxed text-mist-500">
            {rif ? <span className="font-mono text-mist-400">RIF {rif}</span> : null}
            {edoCiudad ? ` · ${edoCiudad}` : ''}
            {direccion && !lockedFields.includes('direccion') ? ` · ${direccion}` : ''}
            {lockedFields.includes('direccion') ? ' · Dirección protegida' : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canCrm && (
            <button type="button" className="btn btn-sm btn-primary" onClick={() => navigate(`/crm?nuevo=1&cod=${encodeURIComponent(cod)}`)}>
              <Briefcase className="h-3.5 w-3.5" /> Añadir a CRM
            </button>
          )}
          {canList && (
            <button type="button" className={cn('btn btn-sm', canCrm ? '' : 'btn-primary')} onClick={() => openAddToList([cod], nombre)}>
              <ListPlus className="h-3.5 w-3.5" /> Añadir a lista
            </button>
          )}
          {canWatch && (
            <button
              type="button"
              className={cn('btn btn-sm', isWatched && 'btn-amber')}
              onClick={() => (isWatched ? void removeWatch(cod) : void addWatch([cod]))}
              title={isWatched ? 'Quitar de la watchlist' : 'Vigilar esta empresa'}
            >
              <Star className={cn('h-3.5 w-3.5', isWatched && 'fill-amber')} /> {isWatched ? 'Vigilando' : 'Vigilar'}
            </button>
          )}
          {canCompare && (
            <button
              type="button"
              className={cn('btn btn-sm', inCompare && 'border-signal/50 text-signal-bright')}
              onClick={() => (inCompare ? removeCompare(cod) : addCompare([cod]))}
              title="Añadir al comparador"
            >
              <GitCompareArrows className="h-3.5 w-3.5" /> {inCompare ? 'En comparador' : 'Comparar'}
            </button>
          )}
          {canNetwork && (
            <button type="button" className="btn btn-sm" onClick={() => navigate(`/red?cod=${encodeURIComponent(cod)}&rol=${role}`)}>
              <Waypoints className="h-3.5 w-3.5" /> Red
            </button>
          )}
          {canOpps && (
            <button type="button" className="btn btn-sm" onClick={() => navigate(`/oportunidades?cod=${encodeURIComponent(cod)}`)}>
              <Crosshair className="h-3.5 w-3.5" /> Oportunidades
            </button>
          )}
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap items-center gap-1 border-b border-line">
        {visibleTabs.map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={cn(
                '-mb-px flex items-center gap-2 border-b-2 px-3.5 py-2.5 text-[12.5px] font-medium transition-colors',
                active
                  ? 'border-signal text-mist-50'
                  : 'border-transparent text-mist-500 hover:text-mist-200',
              )}
            >
              <Icon className={cn('h-3.5 w-3.5', active ? 'text-signal' : 'text-mist-600')} strokeWidth={1.8} />
              {item.label}
            </button>
          );
        })}
        <span className="ml-auto hidden items-center gap-1.5 pb-2 font-mono text-[10px] uppercase tracking-[0.12em] text-mist-600 md:flex">
          <CalendarClock className="h-3 w-3" /> Analítica últimos 12 meses
        </span>
      </div>

      {tab === 'resumen' && (
        <div className="grid gap-4 xl:grid-cols-3">
          <div className="space-y-4 xl:col-span-2">
            <Panel eyebrow="Scoring de actividad de mercado" title="Score y benchmark" icon={BarChart3}>
              <ScoreSection role={role} setRole={setRole} score={score} benchmark={benchmark} estado={estado} />
            </Panel>

            <Panel eyebrow="Serie mensual" title="Tendencia de actividad" icon={TrendingUp}>
              <TrendSection analytics={analytics} role={role} />
            </Panel>
          </div>

          <div className="space-y-4">
            <Panel eyebrow="Datos maestros" title="Ficha de la empresa" icon={Building2}>
              <div className="space-y-3.5">
                <div className="grid grid-cols-2 gap-3">
                  <KeyValue label="RIF">
                    <span className="flex items-center gap-1 font-mono text-[12px]">
                      {rif || 'No registrado'}
                      {rif && <CopyButton text={rif} label="Copiar RIF" />}
                    </span>
                  </KeyValue>
                  <KeyValue label="Código de entidad">
                    <span className="flex items-center gap-1 font-mono text-[12px]">
                      #{cod}
                      <CopyButton text={cod} label="Copiar código" />
                    </span>
                  </KeyValue>
                </div>
                <KeyValue label="Tipo de entidad">{tipo || 'No registrado'}</KeyValue>
                <KeyValue label="Ubicación">
                  <span className="flex items-start gap-1.5">
                    <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-mist-600" />
                    <span>
                      {estado || '—'}
                      {ciudad ? ` · ${ciudad}` : ''}
                      {edoCiudad && edoCiudad !== `${estado}/${ciudad}` ? (
                        <span className="block font-mono text-[10.5px] text-mist-500">{edoCiudad}</span>
                      ) : null}
                    </span>
                  </span>
                </KeyValue>
                {canContacts && lockedFields.length > 0 && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-signal/25 bg-signal/[0.05] px-3 py-2.5">
                    <div className="min-w-0">
                      <div className="text-[11.5px] font-semibold text-mist-100">
                        {lockedFields.length} dato(s) de contacto premium bloqueado(s)
                      </div>
                      <div className="mt-0.5 text-[10.5px] leading-snug text-mist-500">
                        Se desbloquean una sola vez y quedan disponibles en tu cuenta.
                        {costMultiplier > 1 && (
                          <span className="mt-0.5 block font-medium text-amber-300">
                            Tarifa ×{costMultiplier} por ser visitador médico.
                          </span>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn btn-xs btn-primary"
                      disabled={revealingField !== null}
                      onClick={() => void handleReveal('pack')}
                    >
                      {revealingField === 'pack' ? <Spinner className="h-3 w-3 text-white" /> : <Sparkles className="h-3 w-3" />}
                      Revelar ficha · {packCost} créd.
                    </button>
                  </div>
                )}
                <KeyValue label="Dirección">
                  <PremiumValue
                    field="direccion"
                    restricted={restrictedContacts}
                    locked={lockedFields.includes('direccion')}
                    value={direccion}
                    cost={fieldCostFor(wallet?.costs, 'direccion', costMultiplier)}
                    revealing={revealingField === 'direccion'}
                    disabled={revealingField !== null}
                    onReveal={() => void handleReveal('direccion')}
                  />
                </KeyValue>
                <div className="grid grid-cols-2 gap-3">
                  <KeyValue label="Contacto">
                    <span className="flex items-start gap-1.5">
                      <User className="mt-0.5 h-3.5 w-3.5 shrink-0 text-mist-600" />
                      <PremiumValue
                        field="contacto"
                        restricted={restrictedContacts}
                        locked={lockedFields.includes('contacto')}
                        value={contacto}
                        cost={fieldCostFor(wallet?.costs, 'contacto', costMultiplier)}
                        revealing={revealingField === 'contacto'}
                        disabled={revealingField !== null}
                        onReveal={() => void handleReveal('contacto')}
                      />
                    </span>
                  </KeyValue>
                  <KeyValue label="Teléfonos">
                    <span className="flex items-start gap-1.5">
                      <Phone className="mt-0.5 h-3.5 w-3.5 shrink-0 text-mist-600" />
                      <PremiumValue
                        field="telefonos"
                        restricted={restrictedContacts}
                        locked={lockedFields.includes('telefonos')}
                        value={telefonos}
                        cost={fieldCostFor(wallet?.costs, 'telefonos', costMultiplier)}
                        revealing={revealingField === 'telefonos'}
                        disabled={revealingField !== null}
                        onReveal={() => void handleReveal('telefonos')}
                        mono
                      />
                    </span>
                  </KeyValue>
                </div>
                <KeyValue label="Email">
                  <span className="flex items-start gap-1.5">
                    <Mail className="mt-0.5 h-3.5 w-3.5 shrink-0 text-mist-600" />
                    <PremiumValue
                      field="email"
                      restricted={restrictedContacts}
                      locked={lockedFields.includes('email')}
                      value={email}
                      cost={fieldCostFor(wallet?.costs, 'email', costMultiplier)}
                      revealing={revealingField === 'email'}
                      disabled={revealingField !== null}
                      onReveal={() => void handleReveal('email')}
                      render={(value) => (
                        <a href={`mailto:${value}`} className="break-all text-signal hover:underline">
                          {value}
                        </a>
                      )}
                    />
                  </span>
                </KeyValue>
              </div>
              <div className="mt-4 flex items-start gap-2 rounded-lg border border-line bg-abyss-925/50 px-3 py-2 text-[10.5px] leading-relaxed text-mist-500">
                <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0 text-amber" />
                {restrictedContacts
                  ? 'Los datos de contacto están restringidos para tu rol. Solicita el permiso «Ver datos de contacto» a un administrador.'
                  : 'Los datos de contacto premium se revelan con créditos y quedan desbloqueados en tu cuenta. Úsalos solo para gestión comercial interna y conforme a la normativa de protección de datos.'}
              </div>
            </Panel>

            <Panel eyebrow="Últimos 12 meses · rol destino" title="Señales operativas" icon={Activity}>
              {signals ? (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-2.5">
                    <InlineStat label="Compras promedio" value={fmtDec(signals.compras_promedio, 1)} hint="envíos por mes" />
                    <InlineStat label="Compras máximas" value={fmtInt(signals.compras_maximas)} hint="envíos en un mes" />
                    <InlineStat label="Proveedores prom." value={fmtDec(signals.proveedores_promedio, 1)} hint="contrapartes por mes" />
                    <InlineStat label="Meses con actividad" value={`${signals.meses_con_actividad} / 12`} hint="últimos 12 meses" />
                  </div>
                  <div className="flex items-center justify-between gap-2 rounded-lg border border-line bg-abyss-925/60 px-3 py-2.5">
                    <span className="text-[11.5px] text-mist-400">Señal de volumen</span>
                    <Badge
                      className={
                        signals.senal_volumen.includes('alerta')
                          ? 'border-amber/45 bg-amber/10 text-amber'
                          : 'border-emerald-400/40 bg-emerald-400/10 text-emerald-300'
                      }
                    >
                      {signalLabel(signals.senal_volumen)}
                    </Badge>
                  </div>
                  <p className="text-[10.5px] leading-relaxed text-mist-500">
                    Las señales usan solo el rol DESTINO y los últimos 12 meses. «Compras» significa envíos recibidos como
                    destino, no facturación real ni historial de pagos.
                  </p>
                </div>
              ) : (
                <EmptyState icon={Activity} title="Sin señales disponibles" description="No hay analítica mensual para esta entidad." className="!py-6" />
              )}
            </Panel>
          </div>
        </div>
      )}

      {tab === 'red' && <NetworkTab cod={cod} role={role} setRole={setRole} />}
      {tab === 'productos' && <ProductsTab cod={cod} />}
      {tab === 'cartera' && canOpps && <PortfolioTab cod={cod} />}

      {canCrmView && (
        <Panel eyebrow="Actividad comercial y seguimiento" title="Historial 360 del cliente" icon={CalendarClock}>
          <CustomerTimeline cod={cod} />
        </Panel>
      )}

      <div className="flex flex-wrap items-start gap-x-5 gap-y-1 rounded-lg border border-line bg-abyss-925/40 px-4 py-3 text-[10.5px] leading-relaxed text-mist-500">
        <span className="flex items-center gap-1.5 font-mono uppercase tracking-[0.14em] text-mist-400">
          <AlertTriangle className="h-3.5 w-3.5 text-amber" /> Interpretación
        </span>
        <span className="max-w-4xl">
          Unidades, envíos y participación corresponden a despachos observados en el mercado; no equivalen a ventas al consumidor,
          inventario ni facturación. Scores, tiers y señales miden actividad observada y no son calificación crediticia.
        </span>
      </div>
    </div>
  );
}

function BackButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" className="btn btn-xs btn-ghost -ml-1.5 text-mist-400" onClick={onClick}>
      <ArrowLeft className="h-3.5 w-3.5" /> Volver
    </button>
  );
}


function PremiumValue({
  restricted,
  locked,
  value,
  cost,
  revealing,
  disabled,
  onReveal,
  mono,
  render,
}: {
  field: PremiumField;
  restricted: boolean;
  locked: boolean;
  value: string | null | undefined;
  cost: number;
  revealing: boolean;
  disabled: boolean;
  onReveal: () => void;
  mono?: boolean;
  render?: (value: string) => ReactNode;
}) {
  if (restricted) return <span className="text-mist-500">Restringido</span>;
  if (locked) {
    return (
      <span className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1 text-[11px] text-mist-500">
          <LockKeyhole className="h-3 w-3" /> Dato premium bloqueado
        </span>
        <button type="button" className="btn btn-xs !min-h-[24px] !px-2 text-[10.5px]" disabled={disabled} onClick={onReveal}>
          {revealing ? <Spinner className="h-3 w-3" /> : <Sparkles className="h-3 w-3" />}
          Revelar · {cost} créd.
        </button>
      </span>
    );
  }
  if (!value) return <span>No registrado</span>;
  if (render) return <>{render(value)}</>;
  return <span className={mono ? 'break-all font-mono text-[11px]' : undefined}>{value}</span>;
}

function applyRevealToIntel(intel: IntelData, result: RevealResult): IntelData {
  const unlocked = new Set<string>(result.newly_unlocked);
  const patchEntity = (entity: EntitySummary | null | undefined): EntitySummary | null | undefined => {
    if (!entity) return entity;
    const next = { ...entity } as unknown as Record<string, unknown>;
    for (const [field, value] of Object.entries(result.values)) {
      if (field in next) next[field] = value ?? null;
    }
    next.locked_fields = (entity.locked_fields ?? []).filter((field) => !unlocked.has(field));
    return next as unknown as EntitySummary;
  };
  return {
    ...intel,
    entity: patchEntity(intel.entity) ?? null,
    analytics: intel.analytics
      ? { ...intel.analytics, entity: (patchEntity(intel.analytics.entity) ?? intel.analytics.entity) as EntitySummary }
      : intel.analytics,
  };
}
