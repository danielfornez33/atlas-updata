import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowUpRight,
  Banknote,
  Building2,
  Clock,
  CreditCard,
  Gauge,
  Info,
  Package,
  Receipt,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  TriangleAlert,
  Users,
  Wallet,
} from 'lucide-react';
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api } from '../lib/api';
import { useAsync } from '../lib/hooks';
import { useAuth } from '../context/AuthContext';
import { CHART } from '../lib/constants';
import { cn, fmtCompact, fmtDate, fmtDec, fmtInt, fmtShare, fmtUsd, fmtUsdExact, timeAgo } from '../lib/format';
import type { GerenciaDashboard } from '../lib/types';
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

function caracasTodayKey(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Caracas', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

function shiftDayKey(day: string, delta: number): string {
  const ts = Date.parse(`${day}T00:00:00Z`);
  if (!Number.isFinite(ts)) return day;
  return new Date(ts + delta * 86_400_000).toISOString().slice(0, 10);
}

function shortDay(day: string): string {
  const date = new Date(`${day}T12:00:00`);
  if (!Number.isFinite(date.getTime())) return day;
  return new Intl.DateTimeFormat('es-VE', { day: '2-digit', month: 'short' }).format(date);
}

function usd(value: number | null | undefined): string {
  return fmtUsdExact(value ?? 0);
}

function ordersStateStyle(estado: string): string {
  const key = estado.toLowerCase();
  if (key.includes('factur') || key.includes('entreg') || key.includes('cerrad')) return 'border-emerald-400/40 bg-emerald-400/10 text-emerald-300';
  if (key.includes('despach') || key.includes('envi')) return 'border-signal/40 bg-signal/10 text-signal-bright';
  if (key.includes('pend')) return 'border-amber-400/40 bg-amber-400/10 text-amber-300';
  if (key.includes('anul') || key.includes('cancel')) return 'border-rose-400/40 bg-rose-400/10 text-rose-300';
  return 'border-line-strong bg-abyss-800 text-mist-300';
}

function severityStyle(severity: string): string {
  if (severity === 'alta') return 'border-rose-400/50 bg-rose-400/10 text-rose-300';
  if (severity === 'media') return 'border-amber-400/50 bg-amber-400/10 text-amber-300';
  return 'border-line-strong bg-abyss-800 text-mist-300';
}

function alertIcon(tipo: GerenciaDashboard['alerts'][number]['tipo']) {
  if (tipo === 'cobranza') return Wallet;
  if (tipo === 'reactivacion') return Users;
  if (tipo === 'inventario') return Package;
  return Clock;
}

function SalesTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: Array<{ payload: { label: string; date: string; ventasUsd: number; cobranzaUsd: number; pedidos: number } }>;
}) {
  if (!active || !payload?.length) return null;
  const point = payload[0].payload;
  return (
    <div className="rounded-lg border border-line-strong bg-abyss-900/95 px-3.5 py-3 text-[11.5px] shadow-2xl backdrop-blur">
      <div className="label mb-2">{point.label}</div>
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-6">
          <span className="flex items-center gap-1.5 text-mist-400">
            <span className="h-1.5 w-1.5 rounded-full" style={{ background: CHART.signal }} /> Ventas
          </span>
          <span className="nums font-mono font-semibold text-mist-50">{usd(point.ventasUsd)}</span>
        </div>
        <div className="flex items-center justify-between gap-6">
          <span className="flex items-center gap-1.5 text-mist-400">
            <span className="h-1.5 w-1.5 rounded-full" style={{ background: CHART.violet }} /> Cobranza
          </span>
          <span className="nums font-mono font-semibold text-mist-50">{usd(point.cobranzaUsd)}</span>
        </div>
        <div className="flex items-center justify-between gap-6 border-t border-line pt-1.5 text-mist-500">
          <span>Pedidos</span>
          <span className="nums font-mono text-mist-200">{fmtInt(point.pedidos)}</span>
        </div>
      </div>
    </div>
  );
}

export default function GerenciaPage() {
  const navigate = useNavigate();
  const { can } = useAuth();
  const canIntegrations = can(['admin.integrations.view', 'admin.integrations.manage']);
  const canManageCrm = can('crm.manage');
  const canField = can(['field.view', 'field.manage']);

  const today = caracasTodayKey();
  const [to, setTo] = useState(today);
  const [from, setFrom] = useState(() => shiftDayKey(today, -29));

  const rangeValid = Boolean(from && to) && from <= to && (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000 + 1 <= 180;
  const rangeError = !from || !to ? 'Selecciona ambas fechas.' : from > to ? 'La fecha «Desde» no puede ser posterior a «Hasta».' : !rangeValid ? 'El rango máximo del tablero es de 180 días.' : null;

  const state = useAsync<GerenciaDashboard | null>(
    () => {
      if (!rangeValid) return Promise.resolve(null);
      return api.get<GerenciaDashboard>('/gerencia/dashboard', { from, to });
    },
    [from, to, rangeValid],
    { keepPrevious: true },
  );
  const data = state.data;

  const applyPreset = (days: number) => {
    const end = caracasTodayKey();
    setTo(end);
    setFrom(shiftDayKey(end, -(days - 1)));
  };

  const chartData = useMemo(
    () =>
      (data?.series ?? []).map((point) => ({
        ...point,
        label: shortDay(point.date),
      })),
    [data],
  );

  const maxAging = Math.max(1, ...(data?.aging ?? []).map((bucket) => bucket.montoUsd));
  const maxSellerSales = Math.max(1, ...(data?.sellerRows ?? []).map((row) => row.ventasUsd));
  const maxZoneSales = Math.max(1, ...(data?.zoneRows ?? []).map((row) => row.ventasUsd));
  const maxClientSales = Math.max(1, ...(data?.topClients ?? []).map((client) => client.ventasUsd));
  const maxProductRevenue = Math.max(1, ...(data?.topProducts ?? []).map((product) => product.ingresosUsd));

  const overdueRatio = data && data.kpis.carteraTotalUsd > 0 ? data.kpis.carteraVencidaUsd / data.kpis.carteraTotalUsd : 0;
  const activeRatio = data && data.kpis.farmaciasTotales > 0 ? data.kpis.farmaciasActivas / data.kpis.farmaciasTotales : 0;
  const fieldActive =
    data !== undefined &&
    data !== null &&
    (data.fieldOps.visitas > 0 || data.fieldOps.rutas > 0 || data.fieldOps.cobranzaCampoUsd > 0);
  const crmActive = data !== undefined && data !== null && (data.crmOps.oportunidadesAbiertas > 0 || data.crmOps.ganadas > 0);

  return (
    <div className="animate-fade-up space-y-4">
      {/* Encabezado */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="label mb-1.5">Dirección · Droguería</div>
          <h1 className="text-[24px] font-semibold tracking-[-0.01em] text-mist-50 lg:text-[27px]">Tablero gerencial</h1>
          <p className="mt-1 max-w-3xl text-[12.5px] leading-relaxed text-mist-500">
            Ventas, cobranza, cartera, farmacias activas e inventario de tu droguería en un solo lugar. Se alimenta del snapshot
            normalizado del ERP y se complementa con la operación de campo y el CRM de Updata.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="btn btn-sm" onClick={state.reload} disabled={state.loading}>
            <RefreshCw className={cn('h-3.5 w-3.5', state.loading && 'animate-spin')} /> Actualizar
          </button>
          <Link to="/drogueria" className="btn btn-sm">
            <Sparkles className="h-3.5 w-3.5" /> Inteligencia de farmacias
          </Link>
          {canIntegrations && (
            <Link to="/admin?tab=integrations" className="btn btn-sm btn-ghost">
              <ShieldCheck className="h-3.5 w-3.5" /> Integración ERP
            </Link>
          )}
        </div>
      </div>

      {/* Filtros de período */}
      <Panel bodyClassName="p-3.5">
        <div className="grid gap-3 lg:grid-cols-12 lg:items-end">
          <div className="lg:col-span-3">
            <label className="label" htmlFor="gerencia-from">
              Desde
            </label>
            <input
              id="gerencia-from"
              type="date"
              className="input mt-1"
              value={from}
              max={to || today}
              onChange={(event) => setFrom(event.target.value)}
            />
          </div>
          <div className="lg:col-span-3">
            <label className="label" htmlFor="gerencia-to">
              Hasta
            </label>
            <input
              id="gerencia-to"
              type="date"
              className="input mt-1"
              value={to}
              min={from || undefined}
              onChange={(event) => setTo(event.target.value)}
            />
          </div>
          <div className="lg:col-span-3">
            <div className="label mb-1">Período rápido</div>
            <div className="flex flex-wrap gap-1.5">
              {[7, 30, 90].map((days) => (
                <button key={days} type="button" className="btn btn-xs" onClick={() => applyPreset(days)}>
                  {days} días
                </button>
              ))}
            </div>
          </div>
          <div className="lg:col-span-3">
            {data ? (
              <div className="rounded-lg border border-line bg-abyss-900/50 px-3 py-2 text-[10.5px] leading-snug text-mist-500">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-mist-300">{data.integration.originName}</span>
                  <Badge
                    className={cn(
                      data.integration.source === 'demo'
                        ? 'border-amber-400/45 bg-amber-400/10 text-amber-300'
                        : 'border-emerald-400/35 bg-emerald-400/10 text-emerald-300',
                    )}
                  >
                    {data.integration.source === 'demo' ? 'Datos demo' : 'ERP conectado'}
                  </Badge>
                </div>
                <div className="mt-1">
                  {data.integration.lastSyncAt
                    ? `Snapshot ${data.integration.version} · sincronizado ${timeAgo(data.integration.lastSyncAt)}`
                    : `Snapshot ${data.integration.version} de demostración`}
                </div>
              </div>
            ) : (
              <div className="rounded-lg border border-line bg-abyss-900/50 px-3 py-2.5 text-[10.5px] text-mist-500">
                {rangeError ?? 'Selecciona el período a analizar.'}
              </div>
            )}
          </div>
        </div>
        {rangeError && (
          <div className="mt-3 flex items-start gap-2 rounded-lg border border-amber/30 bg-amber/[0.06] px-3 py-2 text-[11.5px] text-amber-soft">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {rangeError}
          </div>
        )}
        {data && (
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-line pt-3 text-[10.5px] text-mist-500">
            <span>
              Período analizado: <span className="font-medium text-mist-300">{data.range.from}</span> →{' '}
              <span className="font-medium text-mist-300">{data.range.to}</span> ({fmtInt(data.range.days)} días)
            </span>
            <span>·</span>
            <span>Datos al {data.range.today}</span>
            {state.loading && (
              <span className="inline-flex items-center gap-1.5 text-signal-bright">
                <RefreshCw className="h-3 w-3 animate-spin" /> Actualizando…
              </span>
            )}
          </div>
        )}
      </Panel>

      {state.loading && !data ? (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            {[0, 1, 2, 3, 4, 5, 6, 7].map((index) => (
              <Skeleton key={index} className="h-28" />
            ))}
          </div>
          <Skeleton className="h-72" />
        </div>
      ) : state.error && !data ? (
        <ErrorBlock message={state.error} onRetry={state.reload} />
      ) : data ? (
        <>
          {data.integration.source === 'demo' && (
            <div className="flex items-start gap-2 rounded-lg border border-amber/30 bg-amber/[0.06] px-3.5 py-2.5 text-[11.5px] leading-relaxed text-amber-soft">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span className="flex-1">
                Estás viendo un <strong>snapshot de demostración</strong> del ERP ({data.integration.lastSyncAt ? `sincronizado ${fmtDate(data.integration.lastSyncAt)}` : 'generado localmente'}). Cuando tu ERP
                envíe el primer snapshot real vía API, estos indicadores se actualizarán automáticamente. {canIntegrations && (
                  <Link to="/admin?tab=integrations" className="font-semibold underline underline-offset-2">
                    Configurar integración
                  </Link>
                )}
              </span>
            </div>
          )}

          {state.error && (
            <div className="flex items-center gap-2 rounded-lg border border-amber/30 bg-amber/[0.06] px-3 py-2 text-[11.5px] text-amber-soft">
              <Info className="h-3.5 w-3.5" /> No se pudo actualizar: {state.error}. Se muestra la última información disponible.
            </div>
          )}

          {/* KPIs */}
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            <StatCard
              label="Ventas del período"
              value={fmtUsd(data.kpis.ventasUsd)}
              sub={`${fmtInt(data.kpis.pedidos)} pedido(s) · ${fmtInt(data.kpis.unidades)} unidades`}
              icon={TrendingUp}
              tone="signal"
            />
            <StatCard
              label="Cobranza del período"
              value={fmtUsd(data.kpis.cobranzaUsd)}
              sub={`DSO aprox. ${fmtDec(data.kpis.diasPromedioCobro, 1)} días · cartera ${fmtUsd(data.kpis.carteraTotalUsd)}`}
              icon={Wallet}
              tone="violet"
            />
            <StatCard
              label="Cartera vencida"
              value={fmtUsd(data.kpis.carteraVencidaUsd)}
              sub={`${fmtInt(data.kpis.facturasVencidas)} de ${fmtInt(data.kpis.facturasAbiertas)} facturas abiertas vencidas (${fmtShare(overdueRatio)})`}
              icon={CreditCard}
              tone={data.kpis.carteraVencidaUsd > 0 ? 'neg' : 'default'}
            />
            <StatCard
              label="Farmacias activas"
              value={`${fmtInt(data.kpis.farmaciasActivas)} / ${fmtInt(data.kpis.farmaciasTotales)}`}
              sub={`${fmtShare(activeRatio)} con pedidos · ${fmtInt(data.kpis.farmaciasEnRiesgo)} en riesgo · ${fmtInt(data.kpis.clientesNuevos)} nueva(s)`}
              icon={Users}
              tone="signal"
            />
            <StatCard
              label="Ticket promedio"
              value={fmtUsdExact(data.kpis.ticketPromedioUsd)}
              sub={`${fmtInt(data.kpis.pedidos)} pedido(s) en el rango`}
              icon={Receipt}
              tone="default"
            />
            <StatCard
              label="Farmacias en riesgo"
              value={fmtInt(data.kpis.farmaciasEnRiesgo)}
              sub="Sin pedidos en los últimos 30 días o más"
              icon={TriangleAlert}
              tone={data.kpis.farmaciasEnRiesgo > 0 ? 'amber' : 'default'}
            />
            <StatCard
              label="Inventario disponible"
              value={fmtUsd(data.kpis.inventarioValorUsd)}
              sub={`${fmtInt(data.kpis.skusBajoStock)} SKU stock bajo · ${fmtInt(data.kpis.lotesPorVencer)} und por vencer`}
              icon={Package}
              tone={data.kpis.skusBajoStock > 0 || data.kpis.lotesPorVencer > 0 ? 'amber' : 'default'}
            />
            <StatCard
              label="Alertas activas"
              value={fmtInt(data.alerts.length)}
              sub={`${fmtInt(data.alerts.filter((alert) => alert.severidad === 'alta').length)} de severidad alta para atender hoy`}
              icon={AlertTriangle}
              tone={data.alerts.some((alert) => alert.severidad === 'alta') ? 'neg' : 'default'}
            />
          </div>

          {/* Serie ventas vs cobranza + pedidos por estado */}
          <Panel
            title="Ventas y cobranza del período"
            eyebrow="Evolución diaria en USD"
            icon={TrendingUp}
            actions={
              <div className="flex flex-wrap items-center gap-3 text-[10.5px] text-mist-500">
                <span className="flex items-center gap-1.5">
                  <span className="h-1.5 w-4 rounded-full" style={{ background: CHART.signal }} /> Ventas
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="h-1.5 w-4 rounded-full" style={{ background: CHART.violet }} /> Cobranza
                </span>
              </div>
            }
            bodyClassName="space-y-3"
          >
            {chartData.length === 0 ? (
              <EmptyState icon={TrendingUp} title="Sin serie de ventas" description="No hay pedidos en el rango seleccionado." className="!py-8" />
            ) : (
              <div className="h-[280px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={chartData} margin={{ top: 8, right: 16, left: -4, bottom: 0 }}>
                    <defs>
                      <linearGradient id="gerenciaVentas" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor={CHART.signal} stopOpacity={0.32} />
                        <stop offset="100%" stopColor={CHART.signal} stopOpacity={0.02} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid stroke={CHART.grid} vertical={false} strokeDasharray="3 3" />
                    <XAxis
                      dataKey="label"
                      tickLine={false}
                      axisLine={{ stroke: CHART.grid }}
                      tickMargin={8}
                      minTickGap={26}
                      tick={{ fontSize: 10.5 }}
                    />
                    <YAxis
                      tickLine={false}
                      axisLine={false}
                      tickFormatter={(value: number) => fmtCompact(value)}
                      width={62}
                      tick={{ fontSize: 10.5 }}
                    />
                    <Tooltip content={<SalesTooltip />} cursor={{ stroke: CHART.axis, strokeDasharray: '3 3' }} />
                    <Area
                      type="monotone"
                      dataKey="ventasUsd"
                      name="Ventas USD"
                      stroke={CHART.signal}
                      strokeWidth={2.3}
                      fill="url(#gerenciaVentas)"
                      dot={false}
                      activeDot={{ r: 4 }}
                    />
                    <Line
                      type="monotone"
                      dataKey="cobranzaUsd"
                      name="Cobranza USD"
                      stroke={CHART.violet}
                      strokeWidth={2}
                      dot={false}
                      activeDot={{ r: 4 }}
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            )}
            {data.ordersSummary.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 border-t border-line pt-3">
                <span className="label mr-1 !mb-0">Pedidos por estado:</span>
                {data.ordersSummary.map((row) => (
                  <span key={row.estado} className={cn('inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[10.5px] font-medium', ordersStateStyle(row.estado))}>
                    <span className="capitalize">{row.estado}</span>
                    <span className="nums font-mono">{fmtInt(row.pedidos)}</span>
                    <span className="nums opacity-80">· {fmtUsd(row.montoUsd)}</span>
                  </span>
                ))}
              </div>
            )}
          </Panel>

          {/* Aging + Alertas */}
          <div className="grid gap-4 xl:grid-cols-[0.9fr_1.1fr]">
            <Panel title="Cartera por vencimiento" eyebrow="Saldo abierto por antigüedad de vencimiento" icon={CreditCard} bodyClassName="space-y-3">
              <div className="grid grid-cols-2 gap-2">
                <div className="rounded-lg border border-line bg-abyss-900/50 px-3 py-2.5">
                  <div className="label">Cartera total</div>
                  <div className="nums mt-1 font-mono text-[19px] font-semibold text-mist-50">{usd(data.kpis.carteraTotalUsd)}</div>
                  <div className="mt-0.5 text-[10.5px] text-mist-500">{fmtInt(data.kpis.facturasAbiertas)} factura(s) abierta(s)</div>
                </div>
                <div className={cn('rounded-lg border px-3 py-2.5', overdueRatio > 0.3 ? 'border-rose-400/35 bg-rose-400/[0.07]' : 'border-line bg-abyss-900/50')}>
                  <div className="label">Vencida</div>
                  <div className={cn('nums mt-1 font-mono text-[19px] font-semibold', overdueRatio > 0.3 ? 'text-rose-300' : 'text-mist-50')}>
                    {usd(data.kpis.carteraVencidaUsd)}
                  </div>
                  <div className="mt-0.5 text-[10.5px] text-mist-500">{fmtShare(overdueRatio)} de la cartera · {fmtInt(data.kpis.facturasVencidas)} factura(s)</div>
                </div>
              </div>
              <div className="space-y-3">
                {data.aging.map((bucket) => (
                  <div key={bucket.key}>
                    <div className="flex items-center justify-between gap-2 text-[11.5px]">
                      <span className="text-mist-300">{bucket.label}</span>
                      <span className="nums font-mono text-mist-100">
                        {usd(bucket.montoUsd)} <span className="text-[10px] font-normal text-mist-500">· {fmtInt(bucket.facturas)} fact.</span>
                      </span>
                    </div>
                    <div className="mt-1.5">
                      <MiniBar
                        value={bucket.montoUsd}
                        max={maxAging}
                        color={bucket.key === 'corriente' ? CHART.pos : bucket.key === 'd1_30' ? CHART.amber : CHART.neg}
                        height={6}
                      />
                    </div>
                  </div>
                ))}
              </div>
              <p className="text-[10.5px] leading-relaxed text-mist-500">
                Antigüedad calculada al día de hoy sobre las facturas abiertas del snapshot. DSO aproximado: {fmtDec(data.kpis.diasPromedioCobro, 1)} días
                (cartera total sobre ventas promedio de los últimos 30 días).
              </p>
            </Panel>

            <Panel
              title="Alertas accionables"
              eyebrow="Prioridades de cobranza, reactivación, inventario y logística"
              icon={AlertTriangle}
              noPadding
            >
              {data.alerts.length === 0 ? (
                <EmptyState icon={ShieldCheck} title="Sin alertas críticas" description="No se detectaron carteras vencidas, farmacias inactivas ni problemas de inventario en el snapshot." className="!py-10" />
              ) : (
                <ul className="max-h-[420px] divide-y divide-line/60 overflow-y-auto">
                  {data.alerts.map((alert) => {
                    const Icon = alertIcon(alert.tipo);
                    return (
                      <li key={alert.id} className="px-4 py-3">
                        <div className="flex items-start gap-2.5">
                          <span className={cn('mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md border', severityStyle(alert.severidad))}>
                            <Icon className="h-3.5 w-3.5" />
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-[12px] font-semibold text-mist-50">{alert.titulo}</span>
                              <span className={cn('rounded border px-1.5 py-0.5 text-[9.5px] font-semibold uppercase', severityStyle(alert.severidad))}>
                                {alert.severidad}
                              </span>
                            </div>
                            <p className="mt-0.5 text-[11px] leading-snug text-mist-500">{alert.detalle}</p>
                            {(alert.codEntidad || alert.tipo === 'inventario' || alert.tipo === 'logistica') && (
                              <div className="mt-1.5 flex flex-wrap gap-1.5">
                                {alert.codEntidad && (
                                  <button type="button" className="btn btn-xs btn-ghost" onClick={() => navigate(`/empresas/${alert.codEntidad}`)}>
                                    Ver ficha <ArrowUpRight className="h-3 w-3" />
                                  </button>
                                )}
                                {alert.codEntidad && canManageCrm && (
                                  <button
                                    type="button"
                                    className="btn btn-xs btn-ghost"
                                    onClick={() => navigate(`/crm?tab=pipeline&nuevo=1&cod=${encodeURIComponent(alert.codEntidad ?? '')}`)}
                                  >
                                    Crear oportunidad
                                  </button>
                                )}
                                {alert.tipo === 'inventario' && canField && (
                                  <Link to="/campo?tab=inventario" className="btn btn-xs btn-ghost">
                                    Ver inventario <ArrowUpRight className="h-3 w-3" />
                                  </Link>
                                )}
                              </div>
                            )}
                          </div>
                          {alert.montoUsd !== undefined && alert.montoUsd > 0 && (
                            <span className="nums shrink-0 font-mono text-[12px] font-semibold text-mist-100">{fmtUsd(alert.montoUsd)}</span>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </Panel>
          </div>

          {/* Vendedores + zonas */}
          <div className="grid gap-4 xl:grid-cols-2">
            <Panel title="Rendimiento por vendedor" eyebrow="Ventas, cobranza y cartera del equipo" icon={Users} noPadding>
              {data.sellerRows.length === 0 ? (
                <EmptyState icon={Users} title="Sin vendedores en el snapshot" className="!py-8" />
              ) : (
                <div className="overflow-x-auto">
                  <table className="table-shell">
                    <thead>
                      <tr>
                        <th>Vendedor</th>
                        <th className="text-right">Ventas</th>
                        <th className="text-right">Pedidos</th>
                        <th className="text-right">Ticket prom.</th>
                        <th className="text-right">Farmacias</th>
                        <th className="text-right">Cobranza</th>
                        <th className="text-right">Cartera vencida</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.sellerRows.map((row) => (
                        <tr key={row.sellerId}>
                          <td>
                            <div className="whitespace-nowrap text-[12px] font-medium text-mist-100">{row.sellerName}</div>
                            <div className="mt-1 w-24">
                              <MiniBar value={row.ventasUsd} max={maxSellerSales} color={CHART.signal} height={3} />
                            </div>
                          </td>
                          <td className="nums text-right font-mono text-[11.5px] font-semibold text-mist-100">{fmtUsd(row.ventasUsd)}</td>
                          <td className="nums text-right font-mono text-[11.5px] text-mist-300">{fmtInt(row.pedidos)}</td>
                          <td className="nums whitespace-nowrap text-right font-mono text-[11.5px] text-mist-300">{fmtUsdExact(row.ticketPromedioUsd)}</td>
                          <td className="nums whitespace-nowrap text-right font-mono text-[11.5px] text-mist-300">
                            {fmtInt(row.farmaciasActivas)}<span className="text-mist-600">/{fmtInt(row.farmaciasAsignadas)}</span>
                          </td>
                          <td className="nums text-right font-mono text-[11.5px] text-mist-300">{fmtUsd(row.cobranzaUsd)}</td>
                          <td className={cn('nums text-right font-mono text-[11.5px] font-medium', row.carteraVencidaUsd > 0 ? 'text-rose-300' : 'text-mist-500')}>
                            {fmtUsd(row.carteraVencidaUsd)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Panel>

            <Panel title="Ventas por zona" eyebrow="Distribución geográfica del período" icon={Building2} noPadding>
              {data.zoneRows.length === 0 ? (
                <EmptyState icon={Building2} title="Sin ventas por zona" description="No hay pedidos en el rango seleccionado." className="!py-8" />
              ) : (
                <div className="max-h-[330px] overflow-y-auto">
                  <table className="table-shell">
                    <thead className="sticky top-0 bg-abyss-850/95 backdrop-blur">
                      <tr>
                        <th>Zona</th>
                        <th className="text-right">Ventas</th>
                        <th className="text-right">Pedidos</th>
                        <th className="text-right">Farmacias activas</th>
                        <th className="text-right">Cartera vencida</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.zoneRows.map((row) => (
                        <tr key={row.zona}>
                          <td>
                            <div className="text-[12px] font-medium text-mist-100">{row.zona}</div>
                            <div className="mt-1 w-28">
                              <MiniBar value={row.ventasUsd} max={maxZoneSales} color={CHART.signal} height={3} />
                            </div>
                          </td>
                          <td className="nums text-right font-mono text-[11.5px] font-semibold text-mist-100">{fmtUsd(row.ventasUsd)}</td>
                          <td className="nums text-right font-mono text-[11.5px] text-mist-300">{fmtInt(row.pedidos)}</td>
                          <td className="nums text-right font-mono text-[11.5px] text-mist-300">{fmtInt(row.farmaciasActivas)}</td>
                          <td className={cn('nums text-right font-mono text-[11.5px]', row.carteraVencidaUsd > 0 ? 'text-rose-300' : 'text-mist-500')}>
                            {fmtUsd(row.carteraVencidaUsd)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Panel>
          </div>

          {/* Top productos + top clientes */}
          <div className="grid gap-4 xl:grid-cols-2">
            <Panel title="Productos con mayores ingresos" eyebrow="Top 10 del período" icon={Package} noPadding>
              {data.topProducts.length === 0 ? (
                <EmptyState icon={Package} title="Sin productos vendidos en el rango" className="!py-8" />
              ) : (
                <ul className="divide-y divide-line/60">
                  {data.topProducts.map((product, index) => (
                    <li key={product.sku} className="flex items-start gap-3 px-4 py-2.5">
                      <span className="nums mt-0.5 w-5 shrink-0 font-mono text-[10.5px] text-mist-500">{String(index + 1).padStart(2, '0')}</span>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[12px] font-medium text-mist-100" title={product.producto}>{product.producto}</div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[10.5px] text-mist-500">
                          <span className="font-mono">{product.sku}</span>
                          <span>· {product.categoria}</span>
                          <span>· {fmtInt(product.farmacias)} farmacia(s)</span>
                          <span>· {fmtInt(product.unidades)} und</span>
                        </div>
                        <div className="mt-1 w-full max-w-[230px]">
                          <MiniBar value={product.ingresosUsd} max={maxProductRevenue} color={CHART.signal} height={3} />
                        </div>
                      </div>
                      <span className="nums shrink-0 font-mono text-[11.5px] font-semibold text-mist-100">{fmtUsd(product.ingresosUsd)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>

            <Panel title="Principales farmacias" eyebrow="Top 10 clientes por ventas del período" icon={Users} noPadding>
              {data.topClients.length === 0 ? (
                <EmptyState icon={Users} title="Sin clientes con pedidos en el rango" className="!py-8" />
              ) : (
                <ul className="divide-y divide-line/60">
                  {data.topClients.map((client, index) => (
                    <li key={client.codigo} className="flex items-start gap-3 px-4 py-2.5">
                      <span className="nums mt-0.5 w-5 shrink-0 font-mono text-[10.5px] text-mist-500">{String(index + 1).padStart(2, '0')}</span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          {client.cod_entidad ? (
                            <Link
                              to={`/empresas/${client.cod_entidad}`}
                              className="truncate text-[12px] font-medium text-mist-100 underline-offset-2 hover:text-signal-bright hover:underline"
                              title={client.nombre}
                            >
                              {client.nombre}
                            </Link>
                          ) : (
                            <span className="truncate text-[12px] font-medium text-mist-100" title={client.nombre}>{client.nombre}</span>
                          )}
                          {client.carteraVencidaUsd > 0 && (
                            <span className="shrink-0 rounded border border-rose-400/40 bg-rose-400/10 px-1.5 py-0.5 text-[9.5px] font-semibold text-rose-300">
                              Vencida {fmtUsd(client.carteraVencidaUsd)}
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[10.5px] text-mist-500">
                          <span>{client.zona}</span>
                          <span>· {client.vendedorNombre}</span>
                          <span>· {fmtInt(client.pedidos)} pedido(s)</span>
                          {client.diasSinCompra !== null && (
                            <span className={cn(client.diasSinCompra > 30 ? 'text-amber-300' : '')}>
                              · última compra hace {client.diasSinCompra} días
                            </span>
                          )}
                        </div>
                        <div className="mt-1 w-full max-w-[220px]">
                          <MiniBar value={client.ventasUsd} max={maxClientSales} color={CHART.signal} height={3} />
                        </div>
                      </div>
                      <span className="nums shrink-0 font-mono text-[11.5px] font-semibold text-mist-100">{fmtUsd(client.ventasUsd)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          </div>

          {/* Inventario + operación de campo/CRM */}
          <div className="grid gap-4 xl:grid-cols-[1.15fr_0.85fr]">
            <Panel title="Inventario y vencimientos" eyebrow="Snapshot del ERP · disponibilidad y lotes" icon={Package} noPadding>
              <div className="grid grid-cols-2 gap-2 border-b border-line p-3.5 sm:grid-cols-4">
                <div className="rounded-md border border-line bg-abyss-900/50 px-2.5 py-2">
                  <div className="text-[10px] text-mist-500">Valor disponible</div>
                  <div className="nums mt-0.5 font-mono text-[12.5px] font-semibold text-mist-100">{fmtUsd(data.inventory.valorDisponibleUsd)}</div>
                </div>
                <div className="rounded-md border border-line bg-abyss-900/50 px-2.5 py-2">
                  <div className="text-[10px] text-mist-500">SKU monitoreados</div>
                  <div className="nums mt-0.5 font-mono text-[12.5px] font-semibold text-mist-100">{fmtInt(data.inventory.items.length)}</div>
                </div>
                <div className={cn('rounded-md border px-2.5 py-2', data.inventory.stockBajo > 0 ? 'border-amber-400/35 bg-amber-400/[0.07]' : 'border-line bg-abyss-900/50')}>
                  <div className="text-[10px] text-mist-500">Stock bajo</div>
                  <div className={cn('nums mt-0.5 font-mono text-[12.5px] font-semibold', data.inventory.stockBajo > 0 ? 'text-amber-300' : 'text-mist-100')}>
                    {fmtInt(data.inventory.stockBajo)} SKU
                  </div>
                </div>
                <div className={cn('rounded-md border px-2.5 py-2', data.inventory.lotesPorVencer > 0 ? 'border-rose-400/35 bg-rose-400/[0.07]' : 'border-line bg-abyss-900/50')}>
                  <div className="text-[10px] text-mist-500">Por vencer ≤ 60d</div>
                  <div className={cn('nums mt-0.5 font-mono text-[12.5px] font-semibold', data.inventory.lotesPorVencer > 0 ? 'text-rose-300' : 'text-mist-100')}>
                    {fmtInt(data.inventory.cantidadPorVencer)} und
                  </div>
                </div>
              </div>
              {data.inventory.items.length === 0 ? (
                <EmptyState icon={Package} title="Sin inventario en el snapshot" description="Envía el arreglo inventario desde tu ERP para ver disponibilidad y vencimientos." className="!py-8" />
              ) : (
                <div className="max-h-[280px] overflow-y-auto">
                  <table className="table-shell">
                    <thead className="sticky top-0 bg-abyss-850/95 backdrop-blur">
                      <tr>
                        <th>Producto</th>
                        <th className="text-right">Disponible</th>
                        <th className="text-right">Mínimo</th>
                        <th>Vencimiento</th>
                        <th className="text-right">Valor</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.inventory.items.slice(0, 12).map((item) => {
                        const expiring = item.diasParaVencer !== null && item.diasParaVencer <= 60;
                        return (
                          <tr key={item.sku}>
                            <td className="max-w-[240px]">
                              <div className="truncate text-[12px] font-medium text-mist-100" title={item.producto}>{item.producto}</div>
                              <div className="mt-0.5 text-[10px] text-mist-500">
                                <span className="font-mono">{item.sku}</span> · {item.laboratorio || item.categoria} · {fmtInt(item.lotes)} lote(s)
                              </div>
                            </td>
                            <td className={cn('nums text-right font-mono text-[11.5px] font-semibold', item.stockBajo ? 'text-amber-300' : 'text-mist-100')}>
                              {fmtInt(item.disponible)}
                              {item.stockBajo && <span className="ml-1 text-[9.5px] font-normal">bajo</span>}
                            </td>
                            <td className="nums text-right font-mono text-[11px] text-mist-500">{fmtInt(item.minimo)}</td>
                            <td className="whitespace-nowrap text-[11px]">
                              {item.proximoVencimiento ? (
                                <span className={cn(expiring ? 'font-medium text-rose-300' : 'text-mist-400')}>
                                  {item.proximoVencimiento}
                                  {item.diasParaVencer !== null && <span className="ml-1 text-[10px] text-mist-500">({item.diasParaVencer}d)</span>}
                                </span>
                              ) : (
                                <span className="text-mist-600">—</span>
                              )}
                            </td>
                            <td className="nums text-right font-mono text-[11px] text-mist-300">{fmtUsd(item.valorUsd)}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
              {canField && (
                <div className="border-t border-line px-4 py-2.5 text-right">
                  <Link to="/campo?tab=inventario" className="btn btn-xs btn-ghost">
                    Abrir inventario en Ruta de campo <ArrowUpRight className="h-3 w-3" />
                  </Link>
                </div>
              )}
            </Panel>

            <Panel title="Operación de campo y CRM" eyebrow="Actividad registrada en Updata en el período" icon={Gauge} bodyClassName="space-y-3">
              <div className="grid grid-cols-2 gap-2">
                <div className="rounded-lg border border-line bg-abyss-900/50 px-3 py-2.5">
                  <div className="label">Visitas de campo</div>
                  <div className="nums mt-1 font-mono text-[19px] font-semibold text-mist-50">{fmtInt(data.fieldOps.visitas)}</div>
                  <div className="mt-0.5 text-[10.5px] text-mist-500">
                    {fmtInt(data.fieldOps.efectivas)} efectivas · {fmtInt(data.fieldOps.sinGestion)} sin gestión
                  </div>
                </div>
                <div className="rounded-lg border border-line bg-abyss-900/50 px-3 py-2.5">
                  <div className="label">Cumplimiento de ruta</div>
                  <div className="nums mt-1 font-mono text-[19px] font-semibold text-mist-50">{fmtDec(data.fieldOps.cumplimientoRutaPct, 1)}%</div>
                  <div className="mt-0.5 text-[10.5px] text-mist-500">
                    {fmtInt(data.fieldOps.paradasVisitadas)}/{fmtInt(data.fieldOps.paradasPlanificadas)} paradas · {fmtInt(data.fieldOps.rutas)} ruta(s)
                  </div>
                </div>
                <div className="rounded-lg border border-line bg-abyss-900/50 px-3 py-2.5">
                  <div className="label">Cobranza en campo</div>
                  <div className="nums mt-1 font-mono text-[19px] font-semibold text-mist-50">{fmtUsd(data.fieldOps.cobranzaCampoUsd)}</div>
                  <div className="mt-0.5 text-[10.5px] text-mist-500">
                    {fmtInt(data.fieldOps.alertasGeocerca)} alerta(s) de geocerca
                  </div>
                </div>
                <div className="rounded-lg border border-line bg-abyss-900/50 px-3 py-2.5">
                  <div className="label">Oportunidades CRM abiertas</div>
                  <div className="nums mt-1 font-mono text-[19px] font-semibold text-mist-50">{fmtInt(data.crmOps.oportunidadesAbiertas)}</div>
                  <div className="mt-0.5 text-[10.5px] text-mist-500">
                    Pipeline {fmtUsd(data.crmOps.pipelineUsd)} USD{data.crmOps.pipelineVes > 0 ? ` · ${fmtUsd(data.crmOps.pipelineVes)} VES` : ''} · {fmtInt(data.crmOps.ganadas)} ganada(s)
                  </div>
                </div>
              </div>
              {!fieldActive && !crmActive && (
                <p className="flex items-start gap-1.5 rounded-lg border border-line bg-abyss-925/50 px-3 py-2.5 text-[11px] leading-relaxed text-mist-500">
                  <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  Aún no hay visitas, rutas, cobros de campo ni oportunidades CRM en este período. Cuando tu equipo use Ruta de campo y CRM,
                  verás aquí el aporte operativo combinado con los datos del ERP.
                </p>
              )}
              <div className="flex flex-wrap gap-1.5">
                {canField && (
                  <Link to="/campo" className="btn btn-xs btn-ghost">
                    Ir a Ruta de campo <ArrowUpRight className="h-3 w-3" />
                  </Link>
                )}
                {can('crm.view') && (
                  <Link to="/crm" className="btn btn-xs btn-ghost">
                    Ir al CRM <ArrowUpRight className="h-3 w-3" />
                  </Link>
                )}
                {canField && (
                  <Link to="/campo?tab=supervision" className="btn btn-xs btn-ghost">
                    Supervisión de rutas <ArrowUpRight className="h-3 w-3" />
                  </Link>
                )}
              </div>
            </Panel>
          </div>

          <p className="flex items-start gap-1.5 text-[10.5px] leading-relaxed text-mist-500">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            Los indicadores de ventas, cartera e inventario provienen del snapshot normalizado del ERP ({data.integration.source === 'demo' ? 'datos demo' : `versión ${data.integration.version}`}
            {data.integration.lastSyncAt ? `, sincronizado ${fmtDate(data.integration.lastSyncAt, true)}` : ''}). Las cifras de mercado son señales de actividad observada y
            pueden estar incompletas; complementan, no sustituyen, la contabilidad de la droguería.
          </p>
        </>
      ) : (
        <Panel>
          <EmptyState
            icon={TrendingUp}
            title="Selecciona un período válido"
            description={rangeError ?? 'Ajusta las fechas para consultar el tablero gerencial.'}
          />
        </Panel>
      )}
    </div>
  );
}
