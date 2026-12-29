import { useMemo, useState } from 'react';
import {
  Activity,
  BarChart3,
  Building2,
  CalendarRange,
  ChevronLeft,
  ChevronRight,
  MapPin,
  RefreshCw,
  Search,
  TrendingUp,
  X,
} from 'lucide-react';
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api } from '../../lib/api';
import { useAsync } from '../../lib/hooks';
import { CHART } from '../../lib/constants';
import { cn, fmtCompact, fmtDec, fmtInt } from '../../lib/format';
import {
  channelColor,
  monitorDateShort,
  monitorNum,
  monitorPct,
  monitorUsd,
  type DailySalesResponse,
} from '../../lib/productMonitor';
import { DemoNotice } from '../../components/productMonitor/Shared';
import { EmptyState, ErrorBlock, Panel, Segmented, Skeleton, Sparkline, StatCard } from '../../components/ui';

const TOOLTIP_STYLE = {
  background: 'var(--surface-flyout)',
  border: '1px solid var(--stroke-default)',
  borderRadius: 8,
  fontSize: 11,
};

function clientSpark(values: Array<number | null>): number[] {
  return values.map((value) => (value === null || !Number.isFinite(value) ? 0 : value));
}

export default function VentasDiariasTab() {
  const [dias, setDias] = useState(90);
  const [gran, setGran] = useState<'day' | 'week' | 'month'>('day');
  const [metrica, setMetrica] = useState<'usd' | 'unidades'>('usd');
  const [estado, setEstado] = useState('');
  const [clientQuery, setClientQuery] = useState('');
  const [showAll, setShowAll] = useState(false);

  const state = useAsync<DailySalesResponse>(
    () =>
      api.get<DailySalesResponse>('/product-monitor/daily-sales', {
        dias,
        gran,
        metrica,
        state: estado || undefined,
      }),
    [dias, gran, metrica, estado],
    { keepPrevious: true },
  );
  const data = state.data;

  const chartData = useMemo(() => {
    if (!data) return { rows: [], channels: [] as string[] };
    const channels = data.channels;
    const rows = data.periods.map((period, index) => {
      const row: Record<string, string | number | null> = { label: period.label, total: period.value };
      for (const channel of channels) {
        row[channel] = period.byChannel.find((item) => item.canal === channel)?.value ?? 0;
      }
      if (data.movingAvg7) row.movingAvg = data.movingAvg7[index]?.value ?? null;
      return row;
    });
    return { rows, channels };
  }, [data]);

  const money = (value: number | null | undefined, digits = 0) =>
    metrica === 'unidades' ? `${fmtInt(value ?? 0)} u` : monitorUsd(value, digits);

  const filteredClients = useMemo(() => {
    if (!data) return [];
    const query = clientQuery.trim().toLowerCase();
    if (!query) return data.clients.items;
    return data.clients.items.filter((client) =>
      `${client.cliente} ${client.codigo} ${client.canal} ${client.ciudad}`.toLowerCase().includes(query),
    );
  }, [data, clientQuery]);
  const visibleClients = showAll ? filteredClients : filteredClients.slice(0, 12);
  const pageCount = Math.max(1, Math.ceil(filteredClients.length / 12));

  if (state.loading && !data) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          {Array.from({ length: 4 }).map((_, index) => (
            <Skeleton key={index} className="h-28" />
          ))}
        </div>
        <Skeleton className="h-[360px]" />
      </div>
    );
  }
  if (state.error && !data) {
    return <ErrorBlock message={state.error} onRetry={state.reload} className="mt-6" />;
  }
  if (!data) return null;

  const summary = data.rangeSummary;
  const granLabel = data.granularity === 'day' ? 'día' : data.granularity === 'week' ? 'semana' : 'mes';

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="label mb-1.5">Ventas diarias · detalle por día, semana o mes</div>
          <h2 className="text-[22px] font-semibold tracking-[-0.01em] text-mist-50">Ventas diarias</h2>
          <p className="mt-1 max-w-3xl text-[12px] leading-relaxed text-mist-500">
            Serie temporal de ventas de la organización por canal/plaza, con promedio móvil de 7 días, participación por
            estado y ranking de clientes/tiendas con su comportamiento reciente.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Segmented
            value={String(dias)}
            onChange={(value) => setDias(Number(value))}
            options={[
              { value: '30', label: '30D' },
              { value: '90', label: '90D' },
              { value: '180', label: '180D' },
              { value: '365', label: '365D' },
            ]}
          />
          <button type="button" className="btn btn-sm" onClick={state.reload} disabled={state.loading}>
            <RefreshCw className={cn('h-3.5 w-3.5', state.loading && 'animate-spin')} /> Actualizar
          </button>
        </div>
      </div>

      <DemoNotice source={data.source} />

      <Panel eyebrow="Controles de la serie" title="Métrica, granularidad y canal" icon={BarChart3}>
        <div className="flex flex-wrap items-end gap-x-4 gap-y-3">
          <label className="block">
            <span className="label mb-1.5 block !text-[10px]">Métrica</span>
            <Segmented
              value={metrica}
              onChange={setMetrica}
              options={[
                { value: 'usd', label: 'USD' },
                { value: 'unidades', label: 'Unidades' },
              ]}
            />
          </label>
          <label className="block">
            <span className="label mb-1.5 block !text-[10px]">Granularidad</span>
            <Segmented
              value={gran}
              onChange={setGran}
              options={[
                { value: 'day', label: 'Día' },
                { value: 'week', label: 'Semana' },
                { value: 'month', label: 'Mes' },
              ]}
            />
          </label>
          <label className="block min-w-[220px]">
            <span className="label mb-1.5 block !text-[10px]">Estado / plaza</span>
            <select value={estado} onChange={(event) => setEstado(event.target.value)} className="input">
              <option value="">Todos los canales</option>
              {data.channels.map((channel) => (
                <option key={channel} value={channel}>
                  {channel}
                </option>
              ))}
            </select>
          </label>
          {estado && (
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => setEstado('')}>
              <X className="h-3.5 w-3.5" /> Quitar filtro
            </button>
          )}
          <div className="ml-auto text-right text-[10.5px] text-mist-500">
            <div className="inline-flex items-center gap-1.5">
              <CalendarRange className="h-3.5 w-3.5 text-signal" />
              {monitorDateShort(data.range.from)} → {monitorDateShort(data.range.to)} · {monitorNum(data.range.days)} días
            </div>
            <div>{data.periods.length} período(s) · {data.channels.length} canal(es) con datos</div>
          </div>
        </div>
      </Panel>

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard
          label="Venta total del rango"
          value={money(summary.value)}
          sub={`${fmtInt(summary.orders)} pedido(s) · ${monitorNum(summary.days)} días`}
          icon={TrendingUp}
          tone="signal"
        />
        <StatCard
          label="Promedio diario"
          value={money(summary.avgDaily)}
          sub={`Últimos 7 días: ${money(summary.last7.value)} (${monitorPct(summary.last7.changePct, 1, true)} vs 7 previos)`}
          delta={summary.last7.changePct}
          icon={Activity}
          tone={(summary.last7.changePct ?? 0) < 0 ? 'neg' : 'signal'}
        />
        <StatCard
          label={`Mejor ${granLabel}`}
          value={summary.best ? money(summary.best.value) : '—'}
          sub={summary.best ? monitorDateShort(summary.best.start) : 'Sin períodos'}
          icon={BarChart3}
          tone="violet"
        />
        <StatCard
          label="Canal líder"
          value={summary.leader ? summary.leader.canal : '—'}
          sub={summary.leader ? `${monitorPct(summary.leader.sharePct)} del total del rango` : 'Sin ventas'}
          icon={MapPin}
          tone="amber"
        />
      </div>

      <Panel
        eyebrow={`Venta por ${granLabel} y canal/plaza · ${data.metric === 'unidades' ? 'unidades' : 'USD'}`}
        title={`Serie de ventas (${data.granularity === 'day' ? 'diaria' : data.granularity === 'week' ? 'semanal' : 'mensual'})`}
        icon={BarChart3}
      >
        {chartData.rows.length === 0 ? (
          <EmptyState icon={BarChart3} title="Sin ventas en el rango" description="Prueba con otro rango o quita el filtro de estado." />
        ) : (
          <>
            <div className="h-[340px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={chartData.rows} margin={{ top: 8, right: 18, left: -4, bottom: 0 }}>
                  <CartesianGrid stroke={CHART.grid} vertical={false} strokeDasharray="3 3" />
                  <XAxis dataKey="label" tickLine={false} axisLine={{ stroke: CHART.grid }} tickMargin={8} minTickGap={24} />
                  <YAxis
                    tickLine={false}
                    axisLine={false}
                    tickFormatter={(value: number) => (metrica === 'unidades' ? fmtCompact(value) : `$${fmtCompact(value)}`)}
                    width={64}
                  />
                  <Tooltip
                    contentStyle={TOOLTIP_STYLE}
                    formatter={(value: unknown, name: unknown): [string, string] => {
                      const seriesName = String(name);
                      return [
                        money(Number(value)),
                        seriesName === 'movingAvg' ? 'Promedio móvil 7d' : seriesName === 'total' ? 'Total' : seriesName,
                      ];
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  {chartData.channels.slice(0, 8).map((channel, index) => (
                    <Bar
                      key={channel}
                      dataKey={channel}
                      name={channel}
                      stackId="sales"
                      fill={channelColor(index)}
                      radius={[0, 0, 0, 0]}
                    />
                  ))}
                  {data.movingAvg7 && (
                    <Line
                      type="monotone"
                      dataKey="movingAvg"
                      name="Promedio móvil 7d"
                      stroke={CHART.violet}
                      strokeWidth={2}
                      dot={false}
                      connectNulls
                    />
                  )}
                </ComposedChart>
              </ResponsiveContainer>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-line pt-2.5 text-[10.5px] text-mist-500">
              <span>Barras apiladas por canal/plaza</span>
              {data.movingAvg7 && <span>Línea: promedio móvil de 7 días</span>}
              <span>Los períodos sin pedidos se muestran en cero</span>
              <span className="ml-auto">Datos del snapshot ERP · {data.source.version || '—'}</span>
            </div>
          </>
        )}
      </Panel>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)]">
        <Panel eyebrow="Participación por estado / plaza" title="Ventas por estado" icon={MapPin}>
          {data.states.length === 0 ? (
            <EmptyState icon={MapPin} title="Sin ventas por estado" />
          ) : (
            <div className="space-y-2.5">
              {data.states.map((row) => (
                <button
                  key={row.state}
                  type="button"
                  onClick={() => setEstado(estado === row.state ? '' : row.state)}
                  className={cn(
                    'block w-full rounded-md px-1.5 py-1 text-left transition-colors hover:bg-abyss-750/60',
                    estado === row.state && 'bg-signal/[0.08] ring-1 ring-signal/30',
                  )}
                  title={`Filtrar por ${row.state}`}
                >
                  <div className="mb-1 flex items-baseline justify-between gap-2">
                    <span className="truncate text-[11.5px] text-mist-200">{row.state}</span>
                    <span className="nums shrink-0 font-mono text-[10.5px] text-mist-400">
                      {money(row.value)} · {monitorPct(row.sharePct)} · {fmtInt(row.clients)} cliente(s)
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-abyss-700/80">
                    <div
                      className="h-full rounded-full transition-[width] duration-500"
                      style={{ width: `${Math.max(2, row.sharePct)}%`, background: CHART.signal }}
                    />
                  </div>
                </button>
              ))}
            </div>
          )}
        </Panel>

        <Panel
          eyebrow={`${data.clients.total} cliente(s)/tienda(s) con ventas${estado ? ` · filtro: ${estado}` : ''}`}
          title="Ventas por cliente / tienda"
          icon={Building2}
          noPadding
        >
          <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
            <div className="relative min-w-[200px] flex-1">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-mist-500" />
              <input
                type="search"
                value={clientQuery}
                onChange={(event) => {
                  setClientQuery(event.target.value);
                  setShowAll(false);
                }}
                placeholder="Buscar cliente, código, estado…"
                className="input !py-1.5 !pl-8 !text-[11.5px]"
              />
            </div>
            <span className="text-[10.5px] text-mist-500">
              {filteredClients.length} resultado(s)
            </span>
          </div>
          {visibleClients.length === 0 ? (
            <EmptyState icon={Building2} title="Sin clientes para esta búsqueda" />
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="table-shell">
                  <thead>
                    <tr>
                      <th>#</th>
                      <th>Cliente / tienda</th>
                      <th>Estado</th>
                      <th className="text-right">Ventas</th>
                      <th className="text-right">Share</th>
                      <th className="text-right">Pedidos</th>
                      <th>Últimos 14 días</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleClients.map((client) => (
                      <tr key={client.codigo}>
                        <td className="nums font-mono text-[10.5px] text-mist-500">
                          {String(client.rank).padStart(2, '0')}
                        </td>
                        <td>
                          <div className="max-w-[230px] truncate text-[11.5px] font-medium text-mist-100">
                            {client.cliente}
                          </div>
                          <div className="font-mono text-[10px] text-mist-500">{client.codigo}</div>
                        </td>
                        <td className="text-[11px] text-mist-300">
                          {client.canal}
                          <div className="text-[10px] text-mist-500">{client.ciudad}</div>
                        </td>
                        <td className="nums text-right font-mono text-[11px] text-mist-100">
                          {money(client.value)}
                        </td>
                        <td className="nums text-right font-mono text-[11px] text-mist-300">
                          {monitorPct(client.sharePct)}
                        </td>
                        <td className="nums text-right font-mono text-[11px] text-mist-300">{fmtInt(client.orders)}</td>
                        <td>
                          <Sparkline
                            values={clientSpark(client.spark)}
                            color={CHART.violet}
                            width={82}
                            height={24}
                            fill={false}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-4 py-3 text-[10.5px] text-mist-500">
                <span>
                  Mostrando {visibleClients.length} de {filteredClients.length} · página{' '}
                  {showAll ? 1 : Math.min(1, pageCount)} de {showAll ? 1 : pageCount}
                </span>
                <div className="flex items-center gap-2">
                  <span className="inline-flex items-center gap-1">
                    <ChevronLeft className="h-3 w-3" /> <ChevronRight className="h-3 w-3" />
                  </span>
                  {filteredClients.length > 12 && (
                    <button type="button" className="btn btn-xs btn-ghost" onClick={() => setShowAll((prev) => !prev)}>
                      {showAll ? 'Ver menos' : 'Ver todos'}
                    </button>
                  )}
                </div>
              </div>
            </>
          )}
        </Panel>
      </div>

      <div className="rounded-lg border border-line bg-abyss-850/40 px-3 py-2 text-[10.5px] leading-relaxed text-mist-500">
        <strong className="text-mist-300">Nota metodológica:</strong> las ventas y unidades provienen de pedidos no
        anulados del snapshot ERP de la organización. La serie diaria incluye días sin pedidos en cero; el promedio móvil
        de 7 días solo aplica a granularidad diaria. El share por estado se calcula sobre el total del rango filtrado.
      </div>
    </div>
  );
}
