import { useMemo, useState } from 'react';
import {
  Activity,
  BarChart3,
  Boxes,
  Building2,
  DollarSign,
  RefreshCw,
  TrendingUp,
  Users,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api } from '../../lib/api';
import { useAsync } from '../../lib/hooks';
import { CHART } from '../../lib/constants';
import { cn, fmtCompact, fmtInt } from '../../lib/format';
import {
  channelColor,
  monitorMonth,
  monitorMonthShort,
  monitorNum,
  monitorPct,
  monitorUsd,
  type SalesMonitorResponse,
} from '../../lib/productMonitor';
import { DemoNotice } from '../../components/productMonitor/Shared';
import { Badge, EmptyState, ErrorBlock, Panel, ProgressBar, Segmented, Skeleton, StatCard } from '../../components/ui';

const TOOLTIP_STYLE = {
  background: 'var(--surface-flyout)',
  border: '1px solid var(--stroke-default)',
  borderRadius: 8,
  fontSize: 11,
};

export default function VentasTab() {
  const [meses, setMeses] = useState(6);
  const [metrica, setMetrica] = useState<'usd' | 'unidades'>('usd');
  const [canal, setCanal] = useState('');
  const [categoria, setCategoria] = useState('');
  const [laboratorio, setLaboratorio] = useState('');

  const state = useAsync<SalesMonitorResponse>(
    () =>
      api.get<SalesMonitorResponse>('/product-monitor/sales', {
        meses,
        metrica,
        canal: canal || undefined,
        categoria: categoria || undefined,
        laboratorio: laboratorio || undefined,
      }),
    [meses, metrica, canal, categoria, laboratorio],
    { keepPrevious: true },
  );
  const data = state.data;

  const seriesData = useMemo(
    () =>
      (data?.totalSeries ?? []).map((row) => ({
        ...row,
        label: monitorMonthShort(row.month),
        value: metrica === 'unidades' ? row.units : row.usd,
      })),
    [data, metrica],
  );

  const channelMonthData = useMemo(() => {
    if (!data) return [];
    return data.months.map((month, index) => {
      const row: Record<string, string | number | null> = { month, label: monitorMonthShort(month) };
      for (const channel of data.byMonthByChannel) {
        const point = channel.points[index];
        row[channel.canal] = point ? (metrica === 'unidades' ? point.units : point.usd) : 0;
      }
      return row;
    });
  }, [data, metrica]);

  const channelNames = data?.byMonthByChannel.map((channel) => channel.canal) ?? [];

  const clearFilters = () => {
    setCanal('');
    setCategoria('');
    setLaboratorio('');
  };
  const hasFilters = Boolean(canal || categoria || laboratorio);

  if (state.loading && !data) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          {Array.from({ length: 8 }).map((_, index) => (
            <Skeleton key={index} className="h-28" />
          ))}
        </div>
        <Skeleton className="h-80" />
      </div>
    );
  }
  if (state.error && !data) {
    return <ErrorBlock message={state.error} onRetry={state.reload} className="mt-6" />;
  }
  if (!data) return null;

  const money = (value: number | null | undefined) =>
    metrica === 'unidades' ? `${fmtInt(value ?? 0)} u` : monitorUsd(value);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="label mb-1.5">Monitor de ventas · desempeño mensual de tu operación</div>
          <h2 className="text-[22px] font-semibold tracking-[-0.01em] text-mist-50">Monitor de ventas</h2>
          <p className="mt-1 max-w-3xl text-[12px] leading-relaxed text-mist-500">
            Ventas por mes, laboratorio, producto, categoría y canal/plaza a partir de los pedidos válidos del ERP.
            Incluye comparativo contra el período anterior de igual longitud cuando hay datos disponibles.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Segmented
            value={String(meses)}
            onChange={(value) => setMeses(Number(value))}
            options={[
              { value: '3', label: '3M' },
              { value: '6', label: '6M' },
              { value: '12', label: '12M' },
            ]}
          />
          <button type="button" className="btn btn-sm" onClick={state.reload} disabled={state.loading}>
            <RefreshCw className={cn('h-3.5 w-3.5', state.loading && 'animate-spin')} /> Actualizar
          </button>
        </div>
      </div>

      <DemoNotice source={data.source} />

      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-line bg-abyss-850/40 px-3 py-2 text-[10.5px] text-mist-500">
        <span className="inline-flex items-center gap-1.5">
          <Activity className="h-3.5 w-3.5 text-signal" />
          {data.meta.label}: {monitorMonth(data.months[0])} → {monitorMonth(data.months[data.months.length - 1])}
        </span>
        <span>Cobertura de inventario: {data.meta.coverage.withStock} de {data.meta.coverage.total} SKU con stock</span>
        <span>{data.meta.denominator}</span>
      </div>

      <Panel eyebrow="Filtros de ventas" title="Canal, categoría y laboratorio" icon={BarChart3}>
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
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
            <span className="label mb-1.5 block !text-[10px]">Canal / plaza</span>
            <select value={canal} onChange={(event) => setCanal(event.target.value)} className="input">
              <option value="">Todos</option>
              {data.filters.canales.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="label mb-1.5 block !text-[10px]">Categoría</span>
            <select value={categoria} onChange={(event) => setCategoria(event.target.value)} className="input">
              <option value="">Todas</option>
              {data.filters.categorias.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="label mb-1.5 block !text-[10px]">Laboratorio</span>
            <select value={laboratorio} onChange={(event) => setLaboratorio(event.target.value)} className="input">
              <option value="">Todos</option>
              {data.filters.laboratorios.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </label>
        </div>
        {hasFilters && (
          <div className="mt-3">
            <button type="button" className="btn btn-xs btn-ghost" onClick={clearFilters}>
              Limpiar filtros
            </button>
          </div>
        )}
      </Panel>

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard
          label="Ventas del período"
          value={monitorUsd(data.kpis.totalUsd, 0)}
          sub={`${fmtInt(data.kpis.orders)} pedido(s) · ${fmtInt(data.kpis.activeClients)} cliente(s)`}
          icon={DollarSign}
          tone="signal"
        />
        <StatCard
          label="Unidades vendidas"
          value={fmtCompact(data.kpis.totalUnits)}
          sub={`${fmtInt(data.kpis.totalUnits)} unidades · ${fmtInt(data.kpis.activeSkus)} SKU(s)`}
          icon={Boxes}
          tone="violet"
        />
        <StatCard
          label="Variación vs período anterior"
          value={monitorPct(data.kpis.variationUsdPct, 1, true)}
          delta={data.kpis.variationUsdPct}
          sub={`Previo: ${monitorUsd(data.kpis.previousUsd, 0)} · ${monitorPct(data.kpis.variationUnitsPct, 1, true)} unidades`}
          icon={TrendingUp}
          tone={(data.kpis.variationUsdPct ?? 0) < 0 ? 'neg' : 'signal'}
        />
        <StatCard
          label="Ticket promedio"
          value={monitorUsd(data.kpis.avgTicketUsd)}
          sub={`${fmtInt(data.kpis.activeSkus)} SKU con venta · ${data.months.length} mes(es)`}
          icon={Users}
          tone="amber"
        />
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <Panel
          eyebrow={`${metrica === 'unidades' ? 'Unidades' : 'Ventas USD'} por mes`}
          title="Evolución mensual"
          icon={TrendingUp}
        >
          <div className="h-[300px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={seriesData} margin={{ top: 8, right: 18, left: -4, bottom: 0 }}>
                <defs>
                  <linearGradient id="salesMonitorArea" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={CHART.signal} stopOpacity={0.32} />
                    <stop offset="100%" stopColor={CHART.signal} stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid stroke={CHART.grid} vertical={false} strokeDasharray="3 3" />
                <XAxis dataKey="label" tickLine={false} axisLine={{ stroke: CHART.grid }} tickMargin={8} />
                <YAxis
                  tickLine={false}
                  axisLine={false}
                  tickFormatter={(value: number) => (metrica === 'unidades' ? fmtCompact(value) : `$${fmtCompact(value)}`)}
                  width={64}
                />
                <Tooltip
                  contentStyle={TOOLTIP_STYLE}
                  formatter={(value: unknown): [string, string] => [money(Number(value)), metrica === 'unidades' ? 'Unidades' : 'Ventas']}
                />
                <Area
                  type="monotone"
                  dataKey="value"
                  stroke={CHART.signal}
                  strokeWidth={2.4}
                  fill="url(#salesMonitorArea)"
                  dot={{ r: 2.5 }}
                  activeDot={{ r: 4 }}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </Panel>

        <Panel
          eyebrow={`Participación por canal (${metrica === 'unidades' ? 'unidades' : 'USD'})`}
          title="Mezcla por canal / plaza"
          icon={Building2}
          noPadding
        >
          {data.shareByChannel.length === 0 ? (
            <EmptyState icon={Building2} title="Sin ventas por canal" />
          ) : (
            <div className="max-h-[300px] space-y-2.5 overflow-y-auto px-4 py-3">
              {data.shareByChannel.map((row, index) => (
                <div key={row.canal}>
                  <div className="mb-1 flex items-baseline justify-between gap-2">
                    <span className="truncate text-[11.5px] text-mist-200">{row.canal}</span>
                    <span className="nums shrink-0 font-mono text-[10.5px] text-mist-400">
                      {money(metrica === 'unidades' ? row.units : row.usd)} · {monitorPct(row.sharePct)}
                    </span>
                  </div>
                  <ProgressBar
                    value={row.sharePct}
                    color={channelColor(index)}
                  />
                </div>
              ))}
            </div>
          )}
        </Panel>
      </div>

      <Panel
        eyebrow="Participación mensual por canal / plaza"
        title="Tendencia por canal"
        icon={Activity}
      >
        {channelMonthData.length === 0 || channelNames.length === 0 ? (
          <EmptyState icon={Activity} title="Sin datos por canal" />
        ) : (
          <div className="h-[300px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={channelMonthData} margin={{ top: 8, right: 18, left: -4, bottom: 0 }}>
                <CartesianGrid stroke={CHART.grid} vertical={false} strokeDasharray="3 3" />
                <XAxis dataKey="label" tickLine={false} axisLine={{ stroke: CHART.grid }} tickMargin={8} />
                <YAxis
                  tickLine={false}
                  axisLine={false}
                  tickFormatter={(value: number) => (metrica === 'unidades' ? fmtCompact(value) : `$${fmtCompact(value)}`)}
                  width={64}
                />
                <Tooltip
                  contentStyle={TOOLTIP_STYLE}
                  formatter={(value: unknown, name: unknown): [string, string] => [money(Number(value)), String(name)]}
                />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                {channelNames.slice(0, 8).map((name, index) => (
                  <Line
                    key={name}
                    type="monotone"
                    dataKey={name}
                    name={name}
                    stroke={channelColor(index)}
                    strokeWidth={2}
                    dot={false}
                    connectNulls
                  />
                ))}
              </LineChart>
            </ResponsiveContainer>
          </div>
        )}
      </Panel>

      <div className="grid gap-4 xl:grid-cols-2">
        <Panel eyebrow="Top 8 por ventas" title="Productos líderes" icon={Boxes} noPadding>
          {data.topProducts.length === 0 ? (
            <EmptyState icon={Boxes} title="Sin productos vendidos" />
          ) : (
            <div className="overflow-x-auto">
              <table className="table-shell">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Producto</th>
                    <th className="text-right">Unidades</th>
                    <th className="text-right">Ventas</th>
                    <th className="text-right">Share</th>
                    <th className="text-right">Var.</th>
                  </tr>
                </thead>
                <tbody>
                  {data.topProducts.map((row, index) => (
                    <tr key={row.sku}>
                      <td className="nums font-mono text-[10.5px] text-mist-500">
                        {String(index + 1).padStart(2, '0')}
                      </td>
                      <td>
                        <div className="max-w-[260px] whitespace-normal text-[11.5px] font-medium leading-snug text-mist-100">
                          {row.producto}
                        </div>
                        <div className="text-[10px] text-mist-500">
                          {row.sku} · {row.laboratorio} · {row.categoria}
                        </div>
                      </td>
                      <td className="nums text-right font-mono text-[11px] text-mist-300">{fmtInt(row.units)}</td>
                      <td className="nums text-right font-mono text-[11px] text-mist-100">{monitorUsd(row.usd, 0)}</td>
                      <td className="nums text-right font-mono text-[11px] text-mist-300">{monitorPct(row.sharePct)}</td>
                      <td
                        className={cn(
                          'nums text-right font-mono text-[11px]',
                          (row.deltaPct ?? 0) > 0 ? 'text-emerald-300' : (row.deltaPct ?? 0) < 0 ? 'text-rose-300' : 'text-mist-500',
                        )}
                      >
                        {monitorPct(row.deltaPct, 1, true)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>

        <Panel eyebrow="Top 8 por ventas" title="Laboratorios líderes" icon={Building2} noPadding>
          {data.topLaboratories.length === 0 ? (
            <EmptyState icon={Building2} title="Sin laboratorios" />
          ) : (
            <div className="overflow-x-auto">
              <table className="table-shell">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Laboratorio</th>
                    <th className="text-right">Unidades</th>
                    <th className="text-right">Ventas</th>
                    <th className="text-right">Share</th>
                    <th className="text-right">Var.</th>
                  </tr>
                </thead>
                <tbody>
                  {data.topLaboratories.map((row, index) => (
                    <tr key={row.laboratorio}>
                      <td className="nums font-mono text-[10.5px] text-mist-500">
                        {String(index + 1).padStart(2, '0')}
                      </td>
                      <td className="text-[11.5px] font-medium text-mist-100">{row.laboratorio}</td>
                      <td className="nums text-right font-mono text-[11px] text-mist-300">{fmtInt(row.units)}</td>
                      <td className="nums text-right font-mono text-[11px] text-mist-100">{monitorUsd(row.usd, 0)}</td>
                      <td className="nums text-right font-mono text-[11px] text-mist-300">{monitorPct(row.sharePct)}</td>
                      <td
                        className={cn(
                          'nums text-right font-mono text-[11px]',
                          (row.deltaPct ?? 0) > 0 ? 'text-emerald-300' : (row.deltaPct ?? 0) < 0 ? 'text-rose-300' : 'text-mist-500',
                        )}
                      >
                        {monitorPct(row.deltaPct, 1, true)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <Panel eyebrow="Mezcla por categoría" title="Ventas por categoría" icon={BarChart3}>
          {data.byCategory.length === 0 ? (
            <EmptyState icon={BarChart3} title="Sin categorías" />
          ) : (
            <div className="h-[300px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={data.byCategory.slice(0, 8).map((row) => ({
                    ...row,
                    value: metrica === 'unidades' ? row.units : row.usd,
                  }))}
                  layout="vertical"
                  margin={{ top: 4, right: 16, left: 8, bottom: 0 }}
                >
                  <CartesianGrid stroke={CHART.grid} horizontal={false} strokeDasharray="3 3" />
                  <XAxis
                    type="number"
                    tickLine={false}
                    axisLine={false}
                    tickFormatter={(value: number) => (metrica === 'unidades' ? fmtCompact(value) : `$${fmtCompact(value)}`)}
                  />
                  <YAxis
                    type="category"
                    dataKey="categoria"
                    width={120}
                    tickLine={false}
                    axisLine={false}
                    tick={{ fontSize: 10.5 }}
                  />
                  <Tooltip contentStyle={TOOLTIP_STYLE} formatter={(value: unknown): [string, string] => [money(Number(value)), 'Ventas']} />
                  <Bar dataKey="value" radius={[0, 4, 4, 0]}>
                    {data.byCategory.slice(0, 8).map((row, index) => (
                      <Cell key={row.categoria} fill={channelColor(index)} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Panel>

        <Panel eyebrow="Presentaciones" title="Ventas por presentación" icon={Boxes} noPadding>
          {data.byPresentation.length === 0 ? (
            <EmptyState icon={Boxes} title="Sin presentaciones" />
          ) : (
            <div className="max-h-[300px] overflow-auto">
              <table className="table-shell">
                <thead className="sticky top-0 z-10">
                  <tr>
                    <th>Presentación</th>
                    <th className="text-right">Unidades</th>
                    <th className="text-right">Ventas</th>
                    <th className="text-right">Share</th>
                  </tr>
                </thead>
                <tbody>
                  {data.byPresentation.map((row) => (
                    <tr key={row.presentacion}>
                      <td className="text-[11.5px] text-mist-200">{row.presentacion}</td>
                      <td className="nums text-right font-mono text-[11px] text-mist-300">{fmtInt(row.units)}</td>
                      <td className="nums text-right font-mono text-[11px] text-mist-100">{monitorUsd(row.usd, 0)}</td>
                      <td className="nums text-right font-mono text-[11px] text-mist-300">{monitorPct(row.sharePct)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      </div>
    </div>
  );
}
