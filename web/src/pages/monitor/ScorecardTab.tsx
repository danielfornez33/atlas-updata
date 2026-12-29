import { useState } from 'react';
import {
  BarChart3,
  Building2,
  DollarSign,
  RefreshCw,
  Star,
  TrendingUp,
  Users,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api } from '../../lib/api';
import { useAsync } from '../../lib/hooks';
import { CHART } from '../../lib/constants';
import { cn, fmtDec, fmtInt } from '../../lib/format';
import {
  channelColor,
  monitorPct,
  monitorUsd,
  type ScorecardResponse,
} from '../../lib/productMonitor';
import { DemoNotice } from '../../components/productMonitor/Shared';
import { EmptyState, ErrorBlock, Panel, ProgressBar, Segmented, Skeleton, StatCard } from '../../components/ui';

const TOOLTIP_STYLE = {
  background: 'var(--surface-flyout)',
  border: '1px solid var(--stroke-default)',
  borderRadius: 8,
  fontSize: 11,
};

export default function ScorecardTab() {
  const [dias, setDias] = useState(90);
  const [canal, setCanal] = useState('');

  const state = useAsync<ScorecardResponse>(
    () =>
      api.get<ScorecardResponse>('/product-monitor/scorecard', {
        dias,
        canal: canal || undefined,
      }),
    [dias, canal],
    { keepPrevious: true },
  );
  const data = state.data;

  if (state.loading && !data) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          {Array.from({ length: 4 }).map((_, index) => (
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

  const hasGrowthData = data.rows.some((row) => row.variacionPct !== null);
  const maxShare = Math.max(1, ...data.rows.map((row) => row.sharePct));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="label mb-1.5">Scorecard de canales · desempeño por estado / plaza</div>
          <h2 className="text-[22px] font-semibold tracking-[-0.01em] text-mist-50">Scorecard de canales</h2>
          <p className="mt-1 max-w-3xl text-[12px] leading-relaxed text-mist-500">
            Compara los canales/plazas de tu cartera en participación de ventas, crecimiento frente al período anterior
            equivalente, clientes activos, ticket promedio y amplitud de surtido.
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
          <select
            value={canal}
            onChange={(event) => setCanal(event.target.value)}
            className="input !w-auto !py-1 !text-[11px]"
            aria-label="Filtrar canal"
          >
            <option value="">Todos los canales</option>
            {data.filters.canales.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </select>
          <button type="button" className="btn btn-sm" onClick={state.reload} disabled={state.loading}>
            <RefreshCw className={cn('h-3.5 w-3.5', state.loading && 'animate-spin')} /> Actualizar
          </button>
        </div>
      </div>

      <DemoNotice source={data.source} />

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg border border-line bg-abyss-850/40 px-3 py-2 text-[10.5px] text-mist-500">
        <span>Ventana: {data.meta.windowDays} días ({data.range.from} → {data.range.to})</span>
        <span>Comparativo: {data.previousRange.from} → {data.previousRange.to}</span>
        <span>{data.meta.denominator}</span>
      </div>

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard
          label="Ventas del período"
          value={monitorUsd(data.kpis.totalUsd, 0)}
          sub={`${fmtInt(data.kpis.totalOrders)} pedido(s) · ${fmtInt(data.kpis.totalUnits)} unidades`}
          icon={DollarSign}
          tone="signal"
        />
        <StatCard
          label="Clientes activos"
          value={fmtInt(data.kpis.totalClients)}
          sub={`${fmtInt(data.kpis.activeChannels)} canal(es) con ventas`}
          icon={Users}
          tone="violet"
        />
        <StatCard
          label="Canal líder"
          value={data.kpis.leader?.canal ?? '—'}
          sub={data.kpis.leader ? `${monitorPct(data.kpis.leader.sharePct)} de participación · ${monitorUsd(data.kpis.leader.ventasUsd, 0)}` : undefined}
          icon={Star}
          tone="amber"
        />
        <StatCard
          label="Ticket promedio del líder"
          value={data.kpis.leader ? monitorUsd(data.kpis.leader.ticketPromedioUsd) : '—'}
          sub={data.kpis.leader ? `${data.kpis.leader.pedidos} pedido(s) · ${data.kpis.leader.skus} SKU(s)` : undefined}
          icon={Building2}
          tone="default"
        />
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <Panel eyebrow="% de participación" title="Ventas por canal" icon={BarChart3}>
          {data.rows.length === 0 ? (
            <EmptyState icon={BarChart3} title="Sin canales con ventas" />
          ) : (
            <div className="h-[280px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={data.rows.map((row) => ({ ...row, value: row.sharePct }))}
                  layout="vertical"
                  margin={{ top: 4, right: 18, left: 8, bottom: 0 }}
                >
                  <CartesianGrid stroke={CHART.grid} horizontal={false} strokeDasharray="3 3" />
                  <XAxis type="number" tickLine={false} axisLine={false} tickFormatter={(value: number) => `${value}%`} />
                  <YAxis type="category" dataKey="canal" width={96} tickLine={false} axisLine={false} tick={{ fontSize: 10.5 }} />
                  <Tooltip contentStyle={TOOLTIP_STYLE} formatter={(value: unknown): [string, string] => [monitorPct(Number(value)), 'Participación']} />
                  <Bar dataKey="value" radius={[0, 4, 4, 0]}>
                    {data.rows.map((row, index) => (
                      <Cell key={row.canal} fill={channelColor(index)} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Panel>

        <Panel eyebrow="Variación vs período anterior" title="Crecimiento por canal" icon={TrendingUp}>
          {!hasGrowthData ? (
            <div className="flex h-[280px] flex-col items-center justify-center gap-2 rounded-lg border border-line bg-abyss-900/40 px-4 text-center">
              <TrendingUp className="h-5 w-5 text-mist-500" />
              <div className="text-[12px] font-medium text-mist-300">Sin período anterior comparable</div>
              <p className="max-w-[260px] text-[11px] leading-relaxed text-mist-500">
                El snapshot actual no tiene pedidos suficientes antes de {data.previousRange.from} para calcular
                variaciones. Con más historial del ERP esta gráfica se completará.
              </p>
            </div>
          ) : (
            <div className="h-[280px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={data.rows.filter((row) => row.variacionPct !== null).map((row) => ({ ...row, value: row.variacionPct ?? 0 }))}
                  layout="vertical"
                  margin={{ top: 4, right: 18, left: 8, bottom: 0 }}
                >
                  <CartesianGrid stroke={CHART.grid} horizontal={false} strokeDasharray="3 3" />
                  <XAxis type="number" tickLine={false} axisLine={false} tickFormatter={(value: number) => `${value}%`} />
                  <YAxis type="category" dataKey="canal" width={96} tickLine={false} axisLine={false} tick={{ fontSize: 10.5 }} />
                  <Tooltip contentStyle={TOOLTIP_STYLE} formatter={(value: unknown): [string, string] => [monitorPct(Number(value), 1, true), 'Variación']} />
                  <Bar dataKey="value" radius={[0, 4, 4, 0]}>
                    {data.rows.map((row, index) => (
                      <Cell key={row.canal} fill={(row.variacionPct ?? 0) >= 0 ? CHART.pos : CHART.neg} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Panel>

        <Panel eyebrow="Cartera atendida" title="Clientes activos por canal" icon={Users}>
          {data.rows.length === 0 ? (
            <EmptyState icon={Users} title="Sin canales" />
          ) : (
            <div className="h-[280px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={data.rows.map((row) => ({ ...row, value: row.clientes }))}
                  layout="vertical"
                  margin={{ top: 4, right: 18, left: 8, bottom: 0 }}
                >
                  <CartesianGrid stroke={CHART.grid} horizontal={false} strokeDasharray="3 3" />
                  <XAxis type="number" tickLine={false} axisLine={false} allowDecimals={false} />
                  <YAxis type="category" dataKey="canal" width={96} tickLine={false} axisLine={false} tick={{ fontSize: 10.5 }} />
                  <Tooltip contentStyle={TOOLTIP_STYLE} formatter={(value: unknown): [string, string] => [fmtInt(Number(value)), 'Clientes']} />
                  <Bar dataKey="value" radius={[0, 4, 4, 0]} fill={CHART.violet} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Panel>
      </div>

      <Panel eyebrow="Detalle por canal / plaza" title="Tabla scorecard" icon={Star} noPadding>
        {data.rows.length === 0 ? (
          <EmptyState icon={Star} title="Sin datos por canal" description="No hay pedidos válidos en la ventana seleccionada." />
        ) : (
          <div className="overflow-x-auto">
            <table className="table-shell">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Canal / plaza</th>
                  <th className="text-right">Ventas</th>
                  <th className="text-right">Unidades</th>
                  <th className="text-right">Pedidos</th>
                  <th className="text-right">Clientes</th>
                  <th className="text-right">SKUs</th>
                  <th className="text-right">Ticket prom.</th>
                  <th className="w-[18%]">Participación</th>
                  <th className="text-right">Variación</th>
                </tr>
              </thead>
              <tbody>
                {data.rows.map((row, index) => (
                  <tr key={row.canal}>
                    <td className="nums font-mono text-[10.5px] text-mist-500">
                      {String(index + 1).padStart(2, '0')}
                    </td>
                    <td className="text-[11.5px] font-medium text-mist-100">{row.canal}</td>
                    <td className="nums text-right font-mono text-[11px] text-mist-100">{monitorUsd(row.ventasUsd)}</td>
                    <td className="nums text-right font-mono text-[11px] text-mist-300">{fmtInt(row.unidades)}</td>
                    <td className="nums text-right font-mono text-[11px] text-mist-300">{fmtInt(row.pedidos)}</td>
                    <td className="nums text-right font-mono text-[11px] text-mist-300">{fmtInt(row.clientes)}</td>
                    <td className="nums text-right font-mono text-[11px] text-mist-300">{fmtInt(row.skus)}</td>
                    <td className="nums text-right font-mono text-[11px] text-mist-200">{monitorUsd(row.ticketPromedioUsd)}</td>
                    <td>
                      <div className="flex items-center gap-2">
                        <ProgressBar value={(row.sharePct / maxShare) * 100} color={channelColor(index)} className="flex-1" />
                        <span className="nums w-12 text-right font-mono text-[10.5px] text-mist-400">
                          {monitorPct(row.sharePct)}
                        </span>
                      </div>
                    </td>
                    <td
                      className={cn(
                        'nums text-right font-mono text-[11px]',
                        row.variacionPct === null
                          ? 'text-mist-600'
                          : row.variacionPct >= 0
                            ? 'text-emerald-300'
                            : 'text-rose-300',
                      )}
                    >
                      {monitorPct(row.variacionPct, 1, true)}
                      {row.variacionPct !== null && (
                        <div className="text-[9.5px] font-normal text-mist-500">
                          prev. {monitorUsd(row.ventasPeriodoAnteriorUsd, 0)}
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="border-t border-line px-4 py-2.5 text-[10.5px] text-mist-500">
          La variación se calcula contra el período inmediatamente anterior de igual duración ({data.previousRange.from} →{' '}
          {data.previousRange.to}). {fmtDec(data.rows.length, 0)} canal(es) en la tabla.
        </div>
      </Panel>
    </div>
  );
}
