import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  Boxes,
  Building2,
  CalendarRange,
  DollarSign,
  Package,
  PackageX,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  TrendingUp,
  Truck,
  Users,
  Warehouse,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api } from '../../lib/api';
import { useAsync } from '../../lib/hooks';
import { CHART } from '../../lib/constants';
import { cn, fmtCompact, fmtDate, fmtDec, fmtInt, timeAgo } from '../../lib/format';
import {
  INVENTORY_STATUS_META,
  monitorDateShort,
  monitorMonth,
  monitorMonthShort,
  monitorNum,
  monitorPct,
  monitorUsd,
  type ProductMonitorSummary,
} from '../../lib/productMonitor';
import { DemoNotice, InsightCards } from '../../components/productMonitor/Shared';
import {
  Badge,
  EmptyState,
  ErrorBlock,
  Panel,
  Segmented,
  Skeleton,
  StatCard,
} from '../../components/ui';

function usdCompact(value: number): string {
  return monitorUsd(value, 0);
}

export default function ResumenTab() {
  const [dias, setDias] = useState(90);
  const [metric, setMetric] = useState<'usd' | 'units'>('usd');
  const state = useAsync<ProductMonitorSummary>(
    () => api.get<ProductMonitorSummary>('/product-monitor/summary', { dias }),
    [dias],
    { keepPrevious: true },
  );
  const data = state.data;
  const loading = state.loading;

  if (state.loading && !data) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          {Array.from({ length: 8 }).map((_, index) => (
            <Skeleton key={index} className="h-28" />
          ))}
        </div>
        <Skeleton className="h-56" />
        <Skeleton className="h-80" />
      </div>
    );
  }
  if (state.error && !data) {
    return <ErrorBlock message={state.error} onRetry={state.reload} className="mt-6" />;
  }
  if (!data) return null;

  const kpis = data.kpis;
  const chartData = data.monthlySales.map((row) => ({ ...row, label: monitorMonthShort(row.month) }));
  const inventoryRisk = kpis.stockoutSkus + kpis.riskSkus;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="label mb-1.5">Monitor de productos · Analítica nativa sobre tu ERP y el mercado</div>
          <h2 className="text-[22px] font-semibold tracking-[-0.01em] text-mist-50">Resumen de productos</h2>
          <p className="mt-1 max-w-3xl text-[12px] leading-relaxed text-mist-500">
            Ventas, inventario, cobertura, alertas de precio y concentración del catálogo de la organización, con
            contexto de los productos de mayor movimiento en el mercado farmacéutico nacional.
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
          <button type="button" className="btn btn-sm" onClick={state.reload} disabled={loading}>
            <RefreshCw className={cn('h-3.5 w-3.5', loading && 'animate-spin')} /> Actualizar
          </button>
        </div>
      </div>

      <DemoNotice source={data.source} />

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg border border-line bg-abyss-850/40 px-3 py-2 text-[10.5px] text-mist-500">
        <span className="inline-flex items-center gap-1.5">
          <CalendarRange className="h-3.5 w-3.5 text-signal" />
          Período: {fmtDate(data.range.from)} → {fmtDate(data.range.to)} ({monitorNum(data.range.days)} días)
        </span>
        <span>Demanda promedio calculada con los últimos {data.thresholds.demandWindowDays} días</span>
        <span>Generado {timeAgo(data.generatedAt)}</span>
        <span className="ml-auto font-mono">Snapshot {data.source.version || '—'}</span>
      </div>

      {state.error && data && (
        <div className="flex items-center gap-2 rounded-lg border border-amber-400/30 bg-amber-400/[0.06] px-3 py-2 text-[11px] text-amber-200">
          <AlertTriangle className="h-3.5 w-3.5" /> No se pudo refrescar: {state.error}. Se muestran los últimos datos
          disponibles.
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard
          label="Ventas del período"
          value={usdCompact(kpis.salesUsd)}
          sub={`${fmtInt(kpis.orders)} pedido(s) · ticket promedio ${monitorUsd(kpis.avgTicketUsd)}`}
          icon={DollarSign}
          tone="signal"
        />
        <StatCard
          label="Unidades vendidas"
          value={fmtCompact(kpis.units)}
          sub={`${fmtInt(kpis.units)} unidades · ${fmtInt(kpis.soldSkus)} de ${fmtInt(kpis.activeSkus)} SKU con venta`}
          icon={Boxes}
          tone="violet"
        />
        <StatCard
          label="Clientes activos"
          value={fmtInt(kpis.activeClients)}
          sub={`Promedio diario ${monitorUsd(kpis.avgDailySalesUsd)}`}
          icon={Users}
          tone="default"
        />
        <StatCard
          label="Variación último mes"
          value={monitorPct(kpis.monthChangePct, 1, true)}
          delta={kpis.monthChangePct}
          sub="Ventas del último mes calendario vs. mes anterior"
          icon={TrendingUp}
          tone={(kpis.monthChangePct ?? 0) < 0 ? 'neg' : 'signal'}
        />
        <StatCard
          label="SKUs en quiebre o riesgo"
          value={fmtInt(inventoryRisk)}
          sub={`${fmtInt(kpis.stockoutSkus)} sin stock · ${fmtInt(kpis.riskSkus)} con cobertura ≤ ${data.thresholds.riskDays} días`}
          icon={PackageX}
          tone={inventoryRisk > 0 ? 'amber' : 'signal'}
        />
        <StatCard
          label="Valor de inventario"
          value={usdCompact(kpis.inventoryValueUsd)}
          sub={`${fmtInt(kpis.inventoryUnits)} unidades disponibles · ${fmtInt(kpis.belowMinSkus)} SKU(s) bajo mínimo`}
          icon={Warehouse}
          tone="violet"
        />
        <StatCard
          label="SKUs en exceso"
          value={fmtInt(kpis.excessSkus)}
          sub={`Cobertura ≥ ${data.thresholds.excessDays} días · ${fmtInt(kpis.noSalesSkus)} sin venta reciente`}
          icon={Package}
          tone={kpis.excessSkus > 0 ? 'amber' : 'default'}
        />
        <StatCard
          label="Venta en riesgo (7 días)"
          value={usdCompact(kpis.lostUsd7d)}
          sub={`${fmtDec(kpis.lostUnits7d, 1)} unidades estimadas · ${fmtInt(kpis.priceAlerts)} alerta(s) de precio`}
          icon={ShieldAlert}
          tone={kpis.lostUsd7d > 0 ? 'neg' : 'signal'}
        />
      </div>

      <Panel
        eyebrow="Lecturas automáticas sobre tus datos"
        title="Insights del período"
        icon={Sparkles}
      >
        <InsightCards insights={data.insights} />
      </Panel>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]">
        <Panel
          eyebrow="Serie mensual · últimos 6 meses"
          title="Evolución de ventas"
          icon={Activity}
          actions={
            <Segmented
              size="sm"
              value={metric}
              onChange={setMetric}
              options={[
                { value: 'usd', label: 'USD' },
                { value: 'units', label: 'Unidades' },
              ]}
            />
          }
        >
          {chartData.length === 0 ? (
            <EmptyState icon={Activity} title="Sin ventas registradas" description="No hay pedidos válidos en el snapshot ERP." />
          ) : (
            <div className="h-[280px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={chartData} margin={{ top: 8, right: 18, left: -4, bottom: 0 }}>
                  <defs>
                    <linearGradient id="monitorSalesArea" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor={metric === 'units' ? CHART.violet : CHART.signal} stopOpacity={0.32} />
                      <stop offset="100%" stopColor={metric === 'units' ? CHART.violet : CHART.signal} stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid stroke={CHART.grid} vertical={false} strokeDasharray="3 3" />
                  <XAxis dataKey="label" tickLine={false} axisLine={{ stroke: CHART.grid }} tickMargin={8} />
                  <YAxis
                    tickLine={false}
                    axisLine={false}
                    tickFormatter={(value: number) => (metric === 'units' ? fmtCompact(value) : `$${fmtCompact(value)}`)}
                    width={64}
                  />
                  <Tooltip
                    contentStyle={{
                      background: 'var(--surface-flyout)',
                      border: '1px solid var(--stroke-default)',
                      borderRadius: 8,
                      fontSize: 11,
                    }}
                    formatter={(value: unknown): [string, string] => [
                      metric === 'units' ? `${fmtInt(Number(value))} u` : monitorUsd(Number(value)),
                      metric === 'units' ? 'Unidades' : 'Ventas',
                    ]}
                  />
                  <Area
                    type="monotone"
                    dataKey={metric}
                    name={metric === 'units' ? 'Unidades' : 'Ventas'}
                    stroke={metric === 'units' ? CHART.violet : CHART.signal}
                    strokeWidth={2.4}
                    fill="url(#monitorSalesArea)"
                    dot={false}
                    activeDot={{ r: 4 }}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 border-t border-line pt-2.5 text-[10.5px] text-mist-500">
            <span>Datos desde el snapshot ERP de la organización</span>
            <span>Período de ventas analizado: {monitorNum(data.range.days)} días</span>
          </div>
        </Panel>

        <Panel eyebrow="Ranking del período" title="Top productos" icon={Package} noPadding>
          {data.topProducts.length === 0 ? (
            <EmptyState icon={Package} title="Sin productos vendidos" />
          ) : (
            <div className="divide-y divide-line/60">
              {data.topProducts.slice(0, 6).map((row, index) => (
                <div key={row.sku} className="flex items-center gap-2.5 px-4 py-2.5">
                  <span className="nums w-5 font-mono text-[10.5px] text-mist-500">
                    {String(index + 1).padStart(2, '0')}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[12px] font-medium text-mist-100">{row.producto}</div>
                    <div className="truncate text-[10px] text-mist-500">
                      {row.sku} · {row.laboratorio} · {fmtInt(row.unidades)} u
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <div className="nums font-mono text-[11px] text-mist-100">{monitorUsd(row.ventasUsd, 0)}</div>
                    <div className="nums font-mono text-[10px] text-mist-500">{monitorPct(row.sharePct)}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Panel>
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <Panel eyebrow="Participación por estado / plaza" title="Top canales" icon={Truck} noPadding>
          {data.topChannels.length === 0 ? (
            <EmptyState icon={Truck} title="Sin ventas por canal" />
          ) : (
            <div className="divide-y divide-line/60">
              {data.topChannels.slice(0, 6).map((row, index) => (
                <div key={row.canal} className="flex items-center gap-2.5 px-4 py-2.5">
                  <span className="nums w-5 font-mono text-[10.5px] text-mist-500">
                    {String(index + 1).padStart(2, '0')}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[12px] font-medium text-mist-100">{row.canal}</div>
                    <div className="text-[10px] text-mist-500">
                      {fmtInt(row.pedidos)} pedido(s) · {fmtInt(row.unidades)} u
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <div className="nums font-mono text-[11px] text-mist-100">{monitorUsd(row.ventasUsd, 0)}</div>
                    <div className="nums font-mono text-[10px] text-mist-500">{monitorPct(row.sharePct)}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Panel>

        <Panel eyebrow="Cartera del período" title="Top clientes" icon={Building2} noPadding>
          {data.topClients.length === 0 ? (
            <EmptyState icon={Building2} title="Sin clientes con compras" />
          ) : (
            <div className="divide-y divide-line/60">
              {data.topClients.slice(0, 6).map((row, index) => (
                <div key={row.codigo} className="flex items-center gap-2.5 px-4 py-2.5">
                  <span className="nums w-5 font-mono text-[10.5px] text-mist-500">
                    {String(index + 1).padStart(2, '0')}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[12px] font-medium text-mist-100">{row.cliente}</div>
                    <div className="truncate text-[10px] text-mist-500">
                      {row.codigo} · {row.canal} · {fmtInt(row.pedidos)} pedido(s)
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <div className="nums font-mono text-[11px] text-mist-100">{monitorUsd(row.ventasUsd, 0)}</div>
                    <div className="nums font-mono text-[10px] text-mist-500">{monitorPct(row.sharePct)}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Panel>

        <Panel eyebrow="Contexto del mercado · fuente SICM" title="Productos con más movimiento" icon={TrendingUp} noPadding>
          {!data.market ? (
            <div className="px-4 py-6 text-[11.5px] leading-relaxed text-mist-500">
              {data.marketWarning
                ? `No se pudo consultar el contexto de mercado: ${data.marketWarning}`
                : 'Sin datos de mercado disponibles en este momento.'}
            </div>
          ) : data.market.topProducts.length === 0 ? (
            <EmptyState icon={TrendingUp} title="Sin productos de mercado" />
          ) : (
            <>
              <div className="divide-y divide-line/60">
                {data.market.topProducts.slice(0, 6).map((row, index) => (
                  <div key={`${row.producto}-${index}`} className="flex items-center gap-2.5 px-4 py-2.5">
                    <span className="nums w-5 font-mono text-[10.5px] text-mist-500">
                      {String(index + 1).padStart(2, '0')}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="line-clamp-2 text-[11.5px] font-medium leading-snug text-mist-100">
                        {row.producto}
                      </div>
                      <div className="text-[10px] text-mist-500">{fmtInt(row.renglones)} renglón(es)</div>
                    </div>
                    <span className="nums shrink-0 font-mono text-[10.5px] text-mist-300">
                      {fmtCompact(row.unidades)} u
                    </span>
                  </div>
                ))}
              </div>
              <div className="border-t border-line px-4 py-2 text-[10px] text-mist-500">
                Últimos {data.market.months} meses de envíos observados en el mercado (SICM). No equivalen a ventas del
                ERP.
              </div>
            </>
          )}
        </Panel>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <Panel
          eyebrow={`Cobertura y riesgo · umbral riesgo ≤ ${data.thresholds.riskDays} días / exceso ≥ ${data.thresholds.excessDays} días`}
          title="Alertas de inventario"
          icon={AlertTriangle}
          noPadding
          actions={
            <Link to="/monitor-productos?tab=inventario" className="btn btn-xs btn-ghost">
              Ver detalle <ArrowUpRight className="h-3 w-3" />
            </Link>
          }
        >
          {data.inventoryAlerts.length === 0 ? (
            <EmptyState icon={Package} title="Sin alertas de inventario" description="Todos los SKU están en rango normal." />
          ) : (
            <div className="overflow-x-auto">
              <table className="table-shell">
                <thead>
                  <tr>
                    <th>Producto</th>
                    <th className="text-right">Disponible</th>
                    <th className="text-right">Cobertura</th>
                    <th>Estado</th>
                    <th className="text-right">Venta riesgo 7d</th>
                  </tr>
                </thead>
                <tbody>
                  {data.inventoryAlerts.map((row) => {
                    const meta = INVENTORY_STATUS_META[row.estado];
                    return (
                      <tr key={row.sku}>
                        <td>
                          <div className="max-w-[260px] truncate text-[11.5px] font-medium text-mist-100">
                            {row.producto}
                          </div>
                          <div className="text-[10px] text-mist-500">
                            {row.sku} · {row.laboratorio}
                          </div>
                        </td>
                        <td className="nums text-right font-mono text-[11px] text-mist-200">
                          {fmtInt(row.disponible)}
                        </td>
                        <td className="nums text-right font-mono text-[11px] text-mist-300">
                          {row.diasCobertura !== null ? `${fmtDec(row.diasCobertura, 1)} d` : '—'}
                        </td>
                        <td>
                          <Badge className={meta.badge}>{meta.label}</Badge>
                          {row.bajoMinimo && (
                            <div className="mt-0.5 text-[9.5px] text-amber-300">bajo mínimo ({row.stockMinimo})</div>
                          )}
                        </td>
                        <td className="nums text-right font-mono text-[11px] text-mist-200">
                          {row.ventaPerdida7dUsd > 0 ? monitorUsd(row.ventaPerdida7dUsd) : '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Panel>

        <Panel eyebrow="Control de vencimientos" title="Próximos vencimientos" icon={CalendarRange} noPadding>
          {data.expiring.length === 0 ? (
            <EmptyState icon={CalendarRange} title="Sin fechas de vencimiento registradas" />
          ) : (
            <div className="overflow-x-auto">
              <table className="table-shell">
                <thead>
                  <tr>
                    <th>Producto</th>
                    <th>Vence</th>
                    <th className="text-right">Días</th>
                    <th className="text-right">Stock</th>
                  </tr>
                </thead>
                <tbody>
                  {data.expiring.map((row) => (
                    <tr key={row.sku}>
                      <td>
                        <div className="max-w-[240px] truncate text-[11.5px] font-medium text-mist-100">
                          {row.producto}
                        </div>
                        <div className="text-[10px] text-mist-500">{row.sku}</div>
                      </td>
                      <td className="text-[11px] text-mist-300">{monitorDateShort(row.proximoVencimiento)}</td>
                      <td
                        className={cn(
                          'nums text-right font-mono text-[11px]',
                          (row.diasParaVencer ?? 999) <= 60 ? 'text-amber-300' : 'text-mist-300',
                        )}
                      >
                        {row.diasParaVencer ?? '—'}
                      </td>
                      <td className="nums text-right font-mono text-[11px] text-mist-200">{fmtInt(row.stockTotal)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      </div>

      {(data.priceAlerts.length > 0 || data.discounts.length > 0) && (
        <div className="grid gap-4 xl:grid-cols-2">
          {data.priceAlerts.length > 0 && (
            <Panel eyebrow="Cambios relevantes" title="Alertas de precio" icon={AlertTriangle} noPadding>
              <div className="divide-y divide-line/60">
                {data.priceAlerts.map((row, index) => (
                  <div key={`${row.sku}-${row.canal}-${index}`} className="flex items-center gap-3 px-4 py-2.5">
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[11.5px] font-medium text-mist-100">{row.producto}</div>
                      <div className="text-[10px] text-mist-500">
                        {row.canal} · {monitorDateShort(row.fechaAnterior)} → {monitorDateShort(row.fechaActual)}
                      </div>
                    </div>
                    <div className="shrink-0 text-right">
                      <div
                        className={cn(
                          'nums font-mono text-[11.5px] font-semibold',
                          row.direccion === 'up' ? 'text-rose-300' : 'text-emerald-300',
                        )}
                      >
                        {monitorPct(row.cambioPct, 1, true)}
                      </div>
                      <div className="nums font-mono text-[10px] text-mist-500">
                        {monitorUsd(row.precioAnterior)} → {monitorUsd(row.precioActual)}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </Panel>
          )}
          {data.discounts.length > 0 && (
            <Panel eyebrow="Descuentos sobre lista" title="Descuentos recientes" icon={DollarSign} noPadding>
              <div className="divide-y divide-line/60">
                {data.discounts.map((event, index) => (
                  <div key={`${event.orderId}-${event.sku}-${index}`} className="flex items-center gap-3 px-4 py-2.5">
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[11.5px] font-medium text-mist-100">{event.producto}</div>
                      <div className="text-[10px] text-mist-500">
                        {event.cliente} · {monitorDateShort(event.date)}
                      </div>
                    </div>
                    <div className="shrink-0 text-right">
                      <div className="nums font-mono text-[11.5px] font-semibold text-amber-200">
                        -{monitorPct(event.descuentoPct)}
                      </div>
                      <div className="nums font-mono text-[10px] text-mist-500">
                        ahorro {monitorUsd(event.ahorroUsd)}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </Panel>
          )}
        </div>
      )}
    </div>
  );
}
