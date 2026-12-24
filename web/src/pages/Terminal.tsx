import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  Boxes,
  Building2,
  CalendarClock,
  Compass,
  Database,
  FileCheck2,
  Layers,
  MapPin,
  Package,
  RefreshCw,
  ShieldAlert,
  TrendingUp,
  Truck,
} from 'lucide-react';
import { Area, AreaChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { api } from '../lib/api';
import { useAsync } from '../lib/hooks';
import { CHART } from '../lib/constants';
import { cn, fmtCompact, fmtDate, fmtDec, fmtInt, fmtPct, fmtShare, monthLabel, statusLabel, timeAgo } from '../lib/format';
import { summarizeOverview, type MonthSummary } from '../lib/market';
import type { TerminalData } from '../lib/types';
import {
  Badge,
  Delta,
  EmptyState,
  ErrorBlock,
  LoadingBlock,
  MiniBar,
  Panel,
  Segmented,
  Skeleton,
  StatCard,
} from '../components/ui';

type ChartMetric = 'envios' | 'unidades' | 'entidades';
type RankingTab = 'droguerias' | 'farmacias' | 'productos';

const STATUS_COLORS: Record<string, string> = {
  APROBADA: 'var(--status-aprobada)',
  RECIBIDA: 'var(--status-recibida)',
  Abierta: 'var(--status-abierta)',
  Anulada: 'var(--status-anulada)',
};

function MarketTooltip({ active, payload, metric }: { active?: boolean; payload?: Array<{ payload: MonthSummary }>; metric: ChartMetric }) {
  if (!active || !payload?.length) return null;
  const point = payload[0].payload;
  return (
    <div className="rounded-lg border border-line-strong bg-abyss-900/95 px-3.5 py-3 text-[11.5px] shadow-2xl backdrop-blur">
      <div className="label mb-2">{monthLabel(point.month)}</div>
      <div className="space-y-1.5">
        {metric === 'entidades' ? (
          <>
            <div className="flex items-center justify-between gap-6">
              <span className="flex items-center gap-1.5 text-mist-400">
                <span className="h-1.5 w-1.5 rounded-full" style={{ background: CHART.signal }} /> Destino
              </span>
              <span className="nums font-mono text-mist-50">{fmtInt(point.entidades_destino)}</span>
            </div>
            <div className="flex items-center justify-between gap-6">
              <span className="flex items-center gap-1.5 text-mist-400">
                <span className="h-1.5 w-1.5 rounded-full" style={{ background: CHART.amber }} /> Origen
              </span>
              <span className="nums font-mono text-mist-50">{fmtInt(point.entidades_origen)}</span>
            </div>
          </>
        ) : (
          <>
            <div className="flex items-center justify-between gap-6">
              <span className="text-mist-400">{metric === 'envios' ? 'Envíos' : 'Unidades'}</span>
              <span className="nums font-mono text-mist-50">{fmtInt(metric === 'envios' ? point.envios : point.unidades)}</span>
            </div>
            <div className="flex items-center justify-between gap-6">
              <span className="text-mist-400">{metric === 'envios' ? 'Unidades' : 'Envíos'}</span>
              <span className="nums font-mono text-mist-300">
                {metric === 'envios' ? fmtCompact(point.unidades) : fmtInt(point.envios)}
              </span>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export default function TerminalPage() {
  const [meses, setMeses] = useState(6);
  const [metric, setMetric] = useState<ChartMetric>('envios');
  const [rankTab, setRankTab] = useState<RankingTab>('droguerias');
  const navigate = useNavigate();

  const { data, loading, error, reload } = useAsync<TerminalData>(
    () => api.get<TerminalData>('/terminal', { meses }),
    [meses],
    { keepPrevious: true },
  );

  const months = useMemo(() => summarizeOverview(data?.overview?.series), [data]);
  const latest = months[months.length - 1] ?? null;
  const prev = months[months.length - 2] ?? null;
  const change = (curr?: number, before?: number) =>
    curr !== undefined && before !== undefined && before > 0 ? ((curr - before) / before) * 100 : null;

  const details = data?.details?.ORIGEN ?? null;
  const geo = data?.details?.DESTINO?.geografia ?? [];
  const categorias = details?.categorias ?? [];
  const resumen = data?.resumen ?? null;
  const status = data?.analyticsStatus ?? null;

  if (loading && !data) {
    return (
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <Skeleton className="h-8 w-72" />
          <Skeleton className="h-8 w-48" />
        </div>
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-28" />
          ))}
        </div>
        <div className="grid gap-4 xl:grid-cols-3">
          <Skeleton className="h-96 xl:col-span-2" />
          <Skeleton className="h-96" />
        </div>
        <div className="grid gap-4 xl:grid-cols-3">
          <Skeleton className="h-96 xl:col-span-2" />
          <Skeleton className="h-96" />
        </div>
      </div>
    );
  }

  if (error && !data) {
    return <ErrorBlock message={error} onRetry={reload} className="mt-10" />;
  }

  const chartData = months.map((m) => ({ ...m }));
  const topStatus = resumen?.distribucion_estatus ?? [];
  const totalStatus = topStatus.reduce((acc, row) => acc + row.n, 0) || 1;

  const rankingRows = (() => {
    if (!details) return [];
    if (rankTab === 'droguerias') {
      return details.top_droguerias.slice(0, 10).map((row) => ({
        key: row.cod_entidad,
        name: row.razon_social,
        primary: row.unidades,
        secondary: row.envios,
        code: row.cod_entidad,
        clickable: true,
      }));
    }
    if (rankTab === 'farmacias') {
      return details.top_farmacias.slice(0, 10).map((row) => ({
        key: row.cod_entidad,
        name: row.razon_social,
        primary: row.unidades,
        secondary: row.envios,
        code: row.cod_entidad,
        clickable: true,
      }));
    }
    return details.top_productos.slice(0, 10).map((row, index) => ({
      key: `${index}-${row.producto}`,
      name: row.producto,
      primary: row.unidades,
      secondary: row.renglones,
      code: null,
      clickable: false,
    }));
  })();
  const maxRanking = Math.max(1, ...rankingRows.map((r) => r.primary));

  return (
    <div className="animate-fade-up space-y-4">
      {/* Encabezado */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="label mb-1.5">Mercado · Envíos y trazabilidad</div>
          <h1 className="text-[24px] font-semibold tracking-[-0.01em] text-mist-50 lg:text-[27px]">Terminal de mercado</h1>
          <p className="mt-1 max-w-2xl text-[12.5px] leading-relaxed text-mist-500">
            Panorama de despachos observados entre droguerías, farmacias y demás entidades de la cadena de
            suministro farmacéutico.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {status && (
            <Badge
              className={
                status.historical_complete
                  ? 'border-emerald-400/40 bg-emerald-400/10 text-emerald-300'
                  : 'border-amber-400/40 bg-amber-400/10 text-amber-300'
              }
              dot={status.historical_complete ? 'var(--chart-green)' : 'var(--chart-gold)'}
            >
              {status.historical_complete ? 'Histórico completo' : `Cobertura parcial · ${Number(status.coverage.meses)} meses`}
            </Badge>
          )}
          <Segmented
            value={String(meses)}
            onChange={(value) => setMeses(Number(value))}
            options={[
              { value: '3', label: '3M' },
              { value: '6', label: '6M' },
              { value: '12', label: '12M' },
              { value: '24', label: '24M' },
            ]}
          />
          <button type="button" className="btn btn-sm" onClick={reload} disabled={loading}>
            <RefreshCw className={cn('h-3.5 w-3.5', loading && 'animate-spin')} /> Actualizar
          </button>
        </div>
      </div>

      {error && data && (
        <div className="flex items-center gap-2 rounded-lg border border-amber/30 bg-amber/[0.06] px-3 py-2 text-[11.5px] text-amber-soft">
          <AlertTriangle className="h-3.5 w-3.5" /> No se pudo refrescar: {error}. Mostrando los últimos datos disponibles.
        </div>
      )}

      {/* KPIs */}
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard
          label={`Envíos · ${latest ? monthLabel(latest.month) : 'último mes'}`}
          value={latest ? fmtInt(latest.envios) : '—'}
          delta={latest && prev ? change(latest.envios, prev.envios) : null}
          sub="vs. mes anterior · mes en curso"
          icon={FileCheck2}
          tone="signal"
        />
        <StatCard
          label="Unidades despachadas"
          value={latest ? fmtCompact(latest.unidades) : '—'}
          delta={latest && prev ? change(latest.unidades, prev.unidades) : null}
          sub={latest ? `${fmtInt(latest.unidades)} unidades` : undefined}
          icon={Boxes}
          tone="violet"
        />
        <StatCard
          label="Entidades activas (destino)"
          value={latest ? fmtInt(latest.entidades_destino) : '—'}
          delta={latest && prev ? change(latest.entidades_destino, prev.entidades_destino) : null}
          sub={latest ? `${fmtInt(latest.entidades_origen)} activas como origen` : undefined}
          icon={Building2}
          tone="amber"
        />
        <StatCard
          label="Cobertura analítica"
          value={status ? `${Number(status.coverage.meses)} meses` : '—'}
          sub={
            status ? (
              <span className={status.historical_complete ? '' : 'text-amber-soft'}>
                {monthLabel(status.coverage.desde)} → {monthLabel(status.coverage.hasta)}
                {status.historical_complete ? '' : ' · histórico parcial'}
              </span>
            ) : undefined
          }
          icon={Database}
          tone={status && !status.historical_complete ? 'amber' : 'signal'}
        />
      </div>

      {/* Evolución + cobertura */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <Panel
          className="xl:col-span-2"
          eyebrow="Serie mensual agregada"
          title="Evolución del mercado"
          icon={TrendingUp}
          actions={
            <Segmented
              size="sm"
              value={metric}
              onChange={setMetric}
              options={[
                { value: 'envios', label: 'Envíos' },
                { value: 'unidades', label: 'Unidades' },
                { value: 'entidades', label: 'Entidades' },
              ]}
            />
          }
        >
          {months.length === 0 ? (
            <EmptyState
              icon={Activity}
              title="Sin serie analítica disponible"
              description="La API no devolvió meses para el período solicitado. Revisa la cobertura en Datos & cobertura."
            />
          ) : (
            <div className="h-[290px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                {metric === 'entidades' ? (
                  <LineChart data={chartData} margin={{ top: 8, right: 18, left: -4, bottom: 0 }}>
                    <CartesianGrid stroke={CHART.grid} vertical={false} strokeDasharray="3 3" />
                    <XAxis dataKey="label" tickLine={false} axisLine={{ stroke: CHART.grid }} tickMargin={8} />
                    <YAxis tickLine={false} axisLine={false} tickFormatter={(v: number) => fmtCompact(v)} width={58} />
                    <Tooltip content={<MarketTooltip metric={metric} />} cursor={{ stroke: CHART.axis, strokeDasharray: '3 3' }} />
                    <Line type="monotone" dataKey="entidades_destino" name="Destino" stroke={CHART.signal} strokeWidth={2.4} dot={{ r: 3, fill: CHART.signal, strokeWidth: 0 }} activeDot={{ r: 5 }} />
                    <Line type="monotone" dataKey="entidades_origen" name="Origen" stroke={CHART.amber} strokeWidth={2} dot={{ r: 2.5, fill: CHART.amber, strokeWidth: 0 }} activeDot={{ r: 4 }} />
                  </LineChart>
                ) : (
                  <AreaChart data={chartData} margin={{ top: 8, right: 18, left: -4, bottom: 0 }}>
                    <defs>
                      <linearGradient id="marketArea" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor={metric === 'unidades' ? CHART.violet : CHART.signal} stopOpacity={0.34} />
                        <stop offset="100%" stopColor={metric === 'unidades' ? CHART.violet : CHART.signal} stopOpacity={0.02} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid stroke={CHART.grid} vertical={false} strokeDasharray="3 3" />
                    <XAxis dataKey="label" tickLine={false} axisLine={{ stroke: CHART.grid }} tickMargin={8} />
                    <YAxis tickLine={false} axisLine={false} tickFormatter={(v: number) => fmtCompact(v)} width={58} />
                    <Tooltip content={<MarketTooltip metric={metric} />} cursor={{ stroke: CHART.axis, strokeDasharray: '3 3' }} />
                    <Area
                      type="monotone"
                      dataKey={metric}
                      stroke={metric === 'unidades' ? CHART.violet : CHART.signal}
                      strokeWidth={2.4}
                      fill="url(#marketArea)"
                      dot={{ r: 3, fill: metric === 'unidades' ? CHART.violet : CHART.signal, strokeWidth: 0 }}
                      activeDot={{ r: 5 }}
                    />
                  </AreaChart>
                )}
              </ResponsiveContainer>
            </div>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1.5 border-t border-line pt-3 text-[11px] text-mist-500">
            {metric === 'entidades' && (
              <>
                <span className="flex items-center gap-1.5">
                  <span className="h-1.5 w-4 rounded-full" style={{ background: CHART.signal }} /> Entidades activas como destino
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="h-1.5 w-4 rounded-full" style={{ background: CHART.amber }} /> Entidades activas como origen
                </span>
              </>
            )}
            <span className="ml-auto font-mono text-[10px] uppercase tracking-[0.12em]">
              {months.length} mes(es) con datos · el mes más reciente puede estar en curso
            </span>
          </div>
        </Panel>

        <Panel eyebrow="Analítica de mercado" title="Cobertura y frescura" icon={CalendarClock}>
          {status ? (
            <div className="space-y-3.5">
              {!status.historical_complete && (
                <div className="flex items-start gap-2 rounded-lg border border-amber/30 bg-amber/[0.07] px-3 py-2.5 text-[11.5px] leading-relaxed text-amber-soft">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <div>
                    <span className="font-medium">Cobertura parcial.</span> Hay {Number(status.coverage.meses)} meses cargados
                    entre {monthLabel(status.coverage.desde)} y {monthLabel(status.coverage.hasta)}. No asumas una serie
                    continua ni compares períodos sin validar la cobertura.
                  </div>
                </div>
              )}
              <div className="grid grid-cols-2 gap-2.5">
                <div className="rounded-lg border border-line bg-abyss-925/60 px-3 py-2.5">
                  <div className="label mb-1">Meses cargados</div>
                  <div className="nums font-mono text-[20px] font-semibold text-mist-50">{Number(status.coverage.meses)}</div>
                </div>
                <div className="rounded-lg border border-line bg-abyss-925/60 px-3 py-2.5">
                  <div className="label mb-1">Estado</div>
                  <div className="mt-1">
                    <Badge className={status.enabled ? 'border-emerald-400/40 bg-emerald-400/10 text-emerald-300' : 'border-rose-400/40 bg-rose-400/10 text-rose-300'}>
                      {status.enabled ? 'Activo' : 'Deshabilitado'}
                    </Badge>
                  </div>
                </div>
              </div>
              <dl className="space-y-2.5 text-[12px]">
                <div className="flex items-start justify-between gap-3">
                  <dt className="text-mist-500">Watermark</dt>
                  <dd className="nums text-right font-mono text-[11px] text-mist-200">{fmtDate(status.watermark, true)}</dd>
                </div>
                <div className="flex items-start justify-between gap-3">
                  <dt className="text-mist-500">Último refresco</dt>
                  <dd className="text-right">
                    <span className="block font-mono text-[11px] text-mist-200">
                      {statusLabel(status.last_run?.status)}
                      {status.last_run?.months_refreshed !== undefined ? ` · ${status.last_run.months_refreshed} mes(es)` : ''}
                    </span>
                    <span className="mt-0.5 block text-[10.5px] text-mist-500">
                      {status.last_run?.finished_at ? fmtDate(status.last_run.finished_at, true) : '—'}
                    </span>
                  </dd>
                </div>
                <div className="flex items-start justify-between gap-3">
                  <dt className="text-mist-500">Próximo backfill</dt>
                  <dd className="text-right font-mono text-[11px] text-mist-200">
                    {status.backfill_next ? `${monthLabel(status.backfill_next)} → ${monthLabel(status.backfill_until)}` : 'Al día'}
                  </dd>
                </div>
              </dl>
              <div className="flex items-start gap-2 rounded-lg border border-line bg-abyss-925/50 px-3 py-2.5 text-[11px] leading-relaxed text-mist-500">
                <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-mist-500" />
                <span>
                  Los agregados analíticos son reconstruibles y pueden estar incompletos. Revisa{' '}
                  <button type="button" className="text-signal underline-offset-2 hover:underline" onClick={() => navigate('/datos')}>
                    Datos &amp; cobertura
                  </button>{' '}
                  antes de decisiones comerciales.
                </span>
              </div>
            </div>
          ) : (
            <LoadingBlock label="Consultando estado" />
          )}
        </Panel>
      </div>

      {/* Rankings + geografía */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <Panel
          className="xl:col-span-2"
          eyebrow={`Top 10 · últimos ${meses} meses`}
          title="Líderes del mercado"
          icon={Layers}
          noPadding
          actions={
            <Segmented
              size="sm"
              value={rankTab}
              onChange={setRankTab}
              options={[
                { value: 'droguerias', label: 'Droguerías' },
                { value: 'farmacias', label: 'Farmacias' },
                { value: 'productos', label: 'Productos' },
              ]}
            />
          }
        >
          {rankingRows.length === 0 ? (
            <EmptyState icon={Layers} title="Sin rankings disponibles" description="La API no devolvió el desglose para el período." />
          ) : (
            <div className="overflow-x-auto">
              <table className="table-shell">
                <thead>
                  <tr>
                    <th className="w-10">#</th>
                    <th>{rankTab === 'productos' ? 'Producto' : 'Entidad'}</th>
                    <th className="text-right">Unidades</th>
                    <th className="text-right">{rankTab === 'productos' ? 'Renglones' : 'Envíos'}</th>
                    <th className="w-[22%]">Participación</th>
                  </tr>
                </thead>
                <tbody>
                  {rankingRows.map((row, index) => (
                    <tr
                      key={row.key}
                      className={row.clickable ? 'cursor-pointer' : undefined}
                      onClick={() => {
                        if (row.clickable && row.code) navigate(`/empresas/${row.code}`);
                      }}
                    >
                      <td className="nums font-mono text-[11px] text-mist-500">{String(index + 1).padStart(2, '0')}</td>
                      <td className="max-w-[360px]">
                        <div className="flex items-center gap-2">
                          <span className="line-clamp-2 text-[12.5px] font-medium leading-snug text-mist-100">{row.name}</span>
                          {row.clickable && <ArrowUpRight className="h-3 w-3 shrink-0 text-mist-600" />}
                        </div>
                        {row.code && <div className="mt-0.5 font-mono text-[10px] text-mist-500">#{row.code}</div>}
                      </td>
                      <td className="nums text-right font-mono text-[12px] text-mist-100">{fmtCompact(row.primary)}</td>
                      <td className="nums text-right font-mono text-[11.5px] text-mist-400">{fmtCompact(row.secondary)}</td>
                      <td>
                        <div className="flex items-center gap-2.5">
                          <MiniBar value={row.primary} max={maxRanking} color={rankTab === 'productos' ? CHART.amber : CHART.signal} />
                          <span className="nums w-12 text-right font-mono text-[10.5px] text-mist-500">
                            {fmtShare(row.primary / maxRanking, 0)}
                          </span>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-4 py-3 text-[11px] text-mist-500">
            <span>
              {rankTab === 'productos'
                ? 'Los rankings de producto no exponen envíos únicos; se muestran unidades y renglones.'
                : 'Haz clic en una entidad para abrir su ficha 360.'}
            </span>
            <div className="flex items-center gap-2">
              <button type="button" className="btn btn-xs btn-ghost" onClick={() => navigate('/screener')}>
                Abrir screener <ArrowUpRight className="h-3 w-3" />
              </button>
              <button type="button" className="btn btn-xs btn-ghost" onClick={() => navigate('/empresas')}>
                Directorio <ArrowUpRight className="h-3 w-3" />
              </button>
            </div>
          </div>
        </Panel>

        <Panel eyebrow="Distribución por estado" title="Geografía del destino" icon={MapPin} actions={<Compass className="h-3.5 w-3.5 text-mist-600" />}>
          {geo.length === 0 ? (
            <EmptyState icon={MapPin} title="Sin datos geográficos" />
          ) : (
            <div className="space-y-2.5">
              {geo.slice(0, 9).map((row) => {
                const max = geo[0]?.unidades || 1;
                return (
                  <div key={row.estado}>
                    <div className="mb-1 flex items-baseline justify-between gap-2">
                      <span className="truncate text-[12px] text-mist-200">{row.estado || 'Sin estado'}</span>
                      <span className="nums shrink-0 font-mono text-[10.5px] text-mist-400">
                        {fmtCompact(row.unidades)} u · {fmtCompact(row.envios)} g
                      </span>
                    </div>
                    <MiniBar value={row.unidades} max={max} color={CHART.sky} height={4} />
                  </div>
                );
              })}
              <div className="border-t border-line pt-2.5 text-[10.5px] text-mist-500">
                {geo.length} estados reportados · participación por unidades despachadas
              </div>
            </div>
          )}
        </Panel>
      </div>

      {/* Estatus + categorías + nota */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Panel eyebrow="Base histórica" title="Distribución de estatus de envíos" icon={FileCheck2}>
          {!resumen ? (
            <EmptyState title="Sin resumen disponible" />
          ) : (
            <div className="space-y-4">
              <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-abyss-700">
                {topStatus.map((row) => (
                  <div
                    key={row.estatus}
                    title={`${row.estatus}: ${fmtInt(row.n)}`}
                    style={{ width: `${(row.n / totalStatus) * 100}%`, background: STATUS_COLORS[row.estatus] ?? 'var(--chart-gray)' }}
                  />
                ))}
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                {topStatus.map((row) => {
                  const share = row.n / totalStatus;
                  return (
                    <div key={row.estatus} className="rounded-lg border border-line bg-abyss-925/60 px-3 py-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-2 text-[12px] text-mist-200">
                          <span className="h-2 w-2 rounded-full" style={{ background: STATUS_COLORS[row.estatus] ?? 'var(--chart-gray)' }} />
                          {row.estatus}
                        </span>
                        <span className="nums font-mono text-[11px] text-mist-400">{fmtPct(share * 100)}</span>
                      </div>
                      <div className="nums mt-1.5 font-mono text-[16px] font-semibold text-mist-50">{fmtInt(row.n)}</div>
                    </div>
                  );
                })}
              </div>
              <div className="flex flex-wrap items-center gap-x-5 gap-y-1 border-t border-line pt-3 text-[11px] text-mist-500">
                <span>
                  Total envíos: <span className="nums font-mono text-mist-200">{fmtInt(resumen.envios)}</span>
                </span>
                <span>
                  Renglones de detalle: <span className="nums font-mono text-mist-200">{fmtInt(resumen.detalle)}</span>
                </span>
                <span>
                  Rango: <span className="font-mono text-[10.5px] text-mist-300">{fmtDate(resumen.fecha_min)} → {fmtDate(resumen.fecha_max)}</span>
                </span>
              </div>
            </div>
          )}
        </Panel>

        <Panel eyebrow="Mezcla por tipo de entidad" title="Categorías del mercado" icon={Truck}>
          {categorias.length === 0 ? (
            <EmptyState icon={Package} title="Sin categorías disponibles" />
          ) : (
            <div className="space-y-2.5">
              {categorias.slice(0, 8).map((row, index) => {
                const max = categorias[0]?.unidades || 1;
                const color = [CHART.signal, CHART.sky, CHART.violet, CHART.amber, CHART.pos, CHART.orange, CHART.neg, CHART.mist][index];

                return (
                  <div key={row.categoria}>
                    <div className="mb-1 flex items-baseline justify-between gap-3">
                      <span className="truncate text-[12px] text-mist-200">{row.categoria}</span>
                      <span className="nums shrink-0 font-mono text-[10.5px] text-mist-400">
                        {fmtCompact(row.unidades)} u · {fmtCompact(row.envios)} g
                      </span>
                    </div>
                    <MiniBar value={row.unidades} max={max} color={color} height={4} />
                  </div>
                );
              })}
              <div className="border-t border-line pt-2.5 text-[10.5px] text-mist-500">
                {categorias.length} categorías · {fmtDec(categorias.length, 0)} tipos distintos en el catálogo
              </div>
            </div>
          )}
        </Panel>
      </div>

      <div className="flex flex-wrap items-start gap-x-6 gap-y-2 rounded-lg border border-line bg-abyss-925/40 px-4 py-3 text-[11px] leading-relaxed text-mist-500">
        <span className="flex items-center gap-1.5 font-mono uppercase tracking-[0.14em] text-mist-400">
          <AlertTriangle className="h-3.5 w-3.5 text-amber" /> Nota metodológica
        </span>
        <span className="max-w-4xl">
          «Envíos», «unidades» y «participación» representan despachos observados en el mercado; no equivalen a ventas al
          consumidor, inventario ni facturación real. Los meses del agregado analítico pueden ser parciales. Scores y tiers
          miden actividad observada, no riesgo crediticio.{' '}
          {data?.generatedAt && <span className="text-mist-600">Generado {timeAgo(data.generatedAt)}.</span>}
        </span>
      </div>
    </div>
  );
}
