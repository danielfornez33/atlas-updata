import { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Boxes,
  Building2,
  CalendarRange,
  CheckCircle2,
  Database,
  Download,
  FileCheck2,
  Gauge,
  Layers,
  LineChart as LineChartIcon,
  MapPin,
  Package,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Target,
  TrendingDown,
  TrendingUp,
  Truck,
  Users,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api } from '../lib/api';
import { useAsync } from '../lib/hooks';
import { useApp } from '../context/AppContext';
import { CHART } from '../lib/constants';
import { cn, fmtCompact, fmtDate, fmtDec, fmtInt, fmtShortDateTime, monthLabel, timeAgo } from '../lib/format';
import { summarizeOverview } from '../lib/market';
import type { BiInsight, BiResponse, BiScoreRow } from '../lib/types';
import { EmptyState, ErrorBlock, MiniBar, Panel, ProgressBar, Segmented, Skeleton, StatCard } from '../components/ui';

type BiTab = 'resumen' | 'mercado' | 'actores' | 'riesgo' | 'territorio' | 'datos';

const TABS: Array<{ id: BiTab; label: string; icon: typeof BarChart3 }> = [
  { id: 'resumen', label: 'Resumen ejecutivo', icon: Sparkles },
  { id: 'mercado', label: 'Mercado nacional', icon: TrendingUp },
  { id: 'actores', label: 'Actores y productos', icon: Building2 },
  { id: 'riesgo', label: 'Riesgo y competencia', icon: ShieldAlert },
  { id: 'territorio', label: 'Territorio y catálogo', icon: MapPin },
  { id: 'datos', label: 'Datos y metodología', icon: Database },
];

const TONE_STYLES: Record<BiInsight['tone'], { border: string; badge: string; icon: typeof TrendingUp }> = {
  positive: {
    border: 'border-emerald-400/30 bg-emerald-400/[0.06]',
    badge: 'border-emerald-400/40 bg-emerald-400/10 text-emerald-200',
    icon: TrendingUp,
  },
  negative: {
    border: 'border-rose-400/30 bg-rose-400/[0.06]',
    badge: 'border-rose-400/40 bg-rose-400/10 text-rose-200',
    icon: TrendingDown,
  },
  warning: {
    border: 'border-amber-400/30 bg-amber-400/[0.06]',
    badge: 'border-amber-400/40 bg-amber-400/10 text-amber-200',
    icon: AlertTriangle,
  },
  neutral: {
    border: 'border-line bg-abyss-900/45',
    badge: 'border-line-strong bg-abyss-800 text-mist-300',
    icon: Target,
  },
};

const TIER_COLORS: Record<string, string> = {
  AAA: 'var(--chart-green)',
  AA: 'var(--chart-sky)',
  A: 'var(--chart-blue)',
  BBB: 'var(--chart-purple)',
  BB: 'var(--chart-gold)',
  B: 'var(--chart-orange)',
  C: 'var(--chart-red)',
  D: 'var(--chart-gray)',
};

const STATUS_COLORS: Record<string, string> = {
  APROBADA: 'var(--status-aprobada)',
  RECIBIDA: 'var(--status-recibida)',
  Abierta: 'var(--status-abierta)',
  Anulada: 'var(--status-anulada)',
};

function signedPct(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return `${value > 0 ? '+' : ''}${value.toFixed(1)}%`;
}

function deltaTone(value: number | null | undefined): 'positive' | 'negative' | 'neutral' {
  if (value === null || value === undefined || !Number.isFinite(value)) return 'neutral';
  return value >= 0 ? 'positive' : 'negative';
}

function sharePct(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return `${value.toFixed(1)}%`;
}

function ChartTooltip({
  active,
  payload,
  label,
  unit = '',
}: {
  active?: boolean;
  payload?: Array<{ name?: string; value?: number; color?: string }>;
  label?: string;
  unit?: string;
}) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg border border-line-strong bg-abyss-900/95 px-3 py-2 text-[11px] shadow-2xl backdrop-blur">
      <div className="mb-1 font-semibold text-mist-100">{label}</div>
      {payload.map((entry) => (
        <div key={entry.name} className="flex items-center justify-between gap-4 text-mist-300">
          <span className="flex items-center gap-1.5">
            <span className="h-1.5 w-1.5 rounded-full" style={{ background: entry.color }} />
            {entry.name}
          </span>
          <span className="nums font-mono text-mist-50">
            {fmtInt(entry.value ?? 0)}
            {unit}
          </span>
        </div>
      ))}
    </div>
  );
}

export default function InteligenciaNegocioPage() {
  const { toast } = useApp();
  const [tab, setTab] = useState<BiTab>('resumen');
  const [meses, setMeses] = useState(24);
  const [rangeMode, setRangeMode] = useState<'meses' | 'historico' | 'custom'>('meses');
  const [desde, setDesde] = useState('');
  const [hasta, setHasta] = useState('');
  const [appliedRange, setAppliedRange] = useState<{ desde: string; hasta: string } | null>(null);
  const [rangeError, setRangeError] = useState<string | null>(null);
  const [metric, setMetric] = useState<'envios' | 'unidades' | 'entidades'>('envios');

  const requestParams =
    rangeMode === 'historico'
      ? { rango: 'historico' }
      : rangeMode === 'custom' && appliedRange
        ? { desde: appliedRange.desde, hasta: appliedRange.hasta }
        : { meses };

  const state = useAsync<BiResponse>(
    () => api.get<BiResponse>('/bi/overview', requestParams),
    [rangeMode, meses, appliedRange?.desde, appliedRange?.hasta],
    { keepPrevious: true },
  );
  const data = state.data;
  const loading = state.loading;
  const error = state.error;

  const choosePreset = (value: string) => {
    setRangeError(null);
    if (value === 'historico') {
      setRangeMode('historico');
      setAppliedRange(null);
      return;
    }
    if (value === 'custom') return;
    setRangeMode('meses');
    setAppliedRange(null);
    setMeses(Number(value));
  };

  const applyCustomRange = () => {
    if (!desde || !hasta) {
      setRangeError('Selecciona fecha desde y hasta.');
      return;
    }
    if (desde > hasta) {
      setRangeError('La fecha «desde» no puede ser posterior a «hasta».');
      return;
    }
    setRangeError(null);
    setAppliedRange({ desde, hasta });
    setRangeMode('custom');
  };

  const months = useMemo(() => summarizeOverview(data?.overview?.series), [data]);
  const monthlyChanges = useMemo(
    () =>
      months.map((row, index) => {
        const before = index > 0 ? months[index - 1] : null;
        const pct = before && before.envios > 0 ? ((row.envios - before.envios) / before.envios) * 100 : null;
        return { ...row, changePct: pct };
      }),
    [months],
  );
  const seasonality = useMemo(() => {
    const sums = Array.from({ length: 12 }, () => ({ envios: 0, unidades: 0, count: 0 }));
    for (const row of months) {
      const monthIndex = Number(row.month.slice(5, 7)) - 1;
      if (monthIndex < 0 || monthIndex > 11) continue;
      sums[monthIndex].envios += row.envios;
      sums[monthIndex].unidades += row.unidades;
      sums[monthIndex].count += 1;
    }
    return sums.map((entry, index) => ({
      label: `${index + 1}M`,
      envios: entry.count ? Math.round(entry.envios / entry.count) : 0,
      unidades: entry.count ? Math.round(entry.unidades / entry.count) : 0,
    }));
  }, [months]);

  const digest = data?.digest;
  const stats = digest?.seriesStats;
  const leaders = digest?.leaders;
  const risk = digest?.risk;
  const scores = digest?.scores;
  const catalog = digest?.catalog;

  const exportSeriesCsv = () => {
    if (!monthlyChanges.length) return;
    const header = ['mes', 'envios', 'unidades', 'entidades_origen', 'entidades_destino', 'variacion_envios_pct'];
    const rows = monthlyChanges.map((row) => [
      row.month,
      row.envios,
      row.unidades,
      row.entidades_origen,
      row.entidades_destino,
      row.changePct === null ? '' : row.changePct.toFixed(2),
    ]);
    const csv = [header, ...rows]
      .map((row) => row.map((value) => `"${String(value ?? '').replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `updata-bi-mercado-${data?.range?.desde ?? `${meses}m`}-${data?.range?.hasta ?? 'actual'}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    toast('Serie mensual exportada en CSV.', 'success');
  };

  if (loading && !data) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-80" />
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          {[0, 1, 2, 3, 4, 5, 6, 7].map((index) => (
            <Skeleton key={index} className="h-28" />
          ))}
        </div>
        <Skeleton className="h-[420px]" />
      </div>
    );
  }

  if (error && !data) {
    return <ErrorBlock message={error} onRetry={state.reload} className="mt-10" />;
  }
  if (!data || !digest || !stats || !leaders || !risk || !scores) return null;

  const latest = stats.latest;
  const chartData = months.map((row) => ({ ...row, label: monthLabel(row.month) }));
  const effectiveRangeLabel = data.range
    ? `${monthLabel(data.range.desde)} → ${monthLabel(data.range.hasta)}`
    : `últimos ${data.meses} meses`;

  const renderInsights = () => {
    if (!digest.insights.length) {
      return <EmptyState icon={Sparkles} title="Sin lecturas disponibles" description="No hay datos suficientes para generar insights." />;
    }
    return (
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {digest.insights.map((insight) => {
          const tone = TONE_STYLES[insight.tone] ?? TONE_STYLES.neutral;
          const Icon = tone.icon;
          return (
            <article key={insight.id} className={cn('rounded-xl border p-3.5', tone.border)}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className={cn('inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[9.5px] font-semibold uppercase tracking-wide', tone.badge)}>
                  <Icon className="h-2.5 w-2.5" /> {insight.category}
                </span>
                {insight.value && <span className="nums font-mono text-[11px] font-semibold text-mist-100">{insight.value}</span>}
              </div>
              <div className="mt-2 text-[12.5px] font-semibold leading-snug text-mist-50">{insight.title}</div>
              <p className="mt-1 text-[11px] leading-relaxed text-mist-400">{insight.detail}</p>
            </article>
          );
        })}
      </div>
    );
  };

  return (
    <div className="animate-fade-up space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="label mb-1.5">Administrador · Mercado nacional de medicamentos</div>
          <h1 className="flex items-center gap-2 text-[24px] font-semibold tracking-[-0.01em] text-mist-50 lg:text-[27px]">
            <BarChart3 className="h-6 w-6 text-signal" /> Inteligencia de negocios
          </h1>
          <p className="mt-1 max-w-3xl text-[12.5px] leading-relaxed text-mist-500">
            Insights del mercado farmacéutico nacional y comportamiento del sector: evolución histórica, líderes,
            productos, territorio, concentración, riesgo de suministro y composición del catálogo.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Segmented
            value={rangeMode === 'historico' ? 'historico' : rangeMode === 'custom' ? 'custom' : String(meses)}
            onChange={choosePreset}
            options={[
              { value: '6', label: '6M' },
              { value: '12', label: '12M' },
              { value: '24', label: '24M' },
              { value: 'historico', label: 'Histórico' },
              ...(rangeMode === 'custom' ? [{ value: 'custom', label: 'Personalizado' }] : []),
            ]}
          />
          <button type="button" className="btn btn-sm" onClick={exportSeriesCsv} disabled={!monthlyChanges.length}>
            <Download className="h-3.5 w-3.5" /> CSV serie
          </button>
          <button type="button" className="btn btn-sm" onClick={state.reload} disabled={loading}>
            <RefreshCw className={cn('h-3.5 w-3.5', loading && 'animate-spin')} /> Actualizar
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-line bg-abyss-850/50 px-3 py-2">
        <span className="flex items-center gap-1.5 text-[11.5px] font-medium text-mist-300">
          <CalendarRange className="h-3.5 w-3.5 text-signal" /> Rango personalizado
        </span>
        <input type="date" className="input !w-auto !py-1 text-[11.5px]" value={desde} onChange={(event) => setDesde(event.target.value)} aria-label="Fecha desde" />
        <span className="text-[11px] text-mist-500">→</span>
        <input type="date" className="input !w-auto !py-1 text-[11.5px]" value={hasta} onChange={(event) => setHasta(event.target.value)} aria-label="Fecha hasta" />
        <button
          type="button"
          className="btn btn-xs"
          onClick={applyCustomRange}
          disabled={!desde || !hasta || (rangeMode === 'custom' && appliedRange?.desde === desde && appliedRange?.hasta === hasta)}
        >
          Aplicar rango
        </button>
        {rangeError && <span className="text-[11px] text-rose-300">{rangeError}</span>}
        <span className="ml-auto font-mono text-[10px] uppercase tracking-[0.1em] text-mist-500">
          {effectiveRangeLabel} · {fmtInt(stats.monthCount)} mes(es) con datos
        </span>
      </div>

      {error && data && (
        <div className="flex items-center gap-2 rounded-lg border border-amber/30 bg-amber/[0.06] px-3 py-2 text-[11.5px] text-amber-soft">
          <AlertTriangle className="h-3.5 w-3.5" /> No se pudo refrescar: {error}. Mostrando los últimos datos disponibles.
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard label="Envíos del período" value={fmtCompact(stats.totalEnvios)} sub={`${fmtInt(stats.totalEnvios)} envíos · promedio ${fmtCompact(stats.avgEnviosPerMonth)}/mes`} icon={Truck} tone="signal" />
        <StatCard label="Unidades del período" value={fmtCompact(stats.totalUnidades)} sub={`${fmtInt(stats.totalUnidades)} unidades · promedio ${fmtCompact(stats.avgUnidadesPerMonth)}/mes`} icon={Boxes} tone="violet" />
        <StatCard
          label="Variación último mes"
          value={signedPct(stats.latestChangePct)}
          delta={stats.latestChangePct}
          sub={latest && stats.prev ? `${monthLabel(latest.month)} vs ${monthLabel(stats.prev.month)} en envíos` : 'Sin mes previo comparable'}
          icon={TrendingUp}
          tone={deltaTone(stats.latestChangePct) === 'negative' ? 'neg' : 'signal'}
        />
        <StatCard
          label="Variación interanual"
          value={signedPct(stats.yoyChangePct)}
          delta={stats.yoyChangePct}
          sub={latest && stats.yoy ? `${monthLabel(latest.month)} vs ${monthLabel(stats.yoy.month)}` : 'Sin comparativa interanual'}
          icon={Activity}
          tone={deltaTone(stats.yoyChangePct) === 'negative' ? 'neg' : 'amber'}
        />
        <StatCard
          label="Entidades activas (destino)"
          value={latest ? fmtInt(latest.entidades_destino) : '—'}
          sub={latest ? `${fmtInt(latest.entidades_origen)} activas como origen · ${monthLabel(latest.month)}` : undefined}
          icon={Building2}
          tone="default"
        />
        <StatCard
          label="Momentum 3 meses"
          value={signedPct(stats.momentumPct)}
          delta={stats.momentumPct}
          sub={`Promedio reciente ${fmtCompact(stats.last3AvgEnvios)} vs ${fmtCompact(stats.prev3AvgEnvios)} envíos`}
          icon={LineChartIcon}
          tone={deltaTone(stats.momentumPct) === 'negative' ? 'neg' : 'signal'}
        />
        <StatCard
          label="Concentración top 20 proveedores"
          value={sharePct(leaders.topDrogueriasSharePct)}
          sub={`Top 20 farmacias: ${sharePct(leaders.topFarmaciasSharePct)} de unidades del período`}
          icon={Target}
          tone={(leaders.topDrogueriasSharePct ?? 0) >= 60 ? 'amber' : 'default'}
        />
        <StatCard
          label="Nodos con dependencia crítica"
          value={fmtInt(risk.resiliencia.criticalCount)}
          sub={`${fmtInt(risk.resiliencia.analyzed)} analizados · HHI promedio ${risk.resiliencia.avgHhi ?? '—'}`}
          icon={ShieldAlert}
          tone={risk.resiliencia.criticalCount > 0 ? 'amber' : 'signal'}
        />
      </div>

      <div className="flex flex-wrap items-center gap-1 border-b border-line">
        {TABS.map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={cn(
                '-mb-px flex items-center gap-2 border-b-2 px-3.5 py-2.5 text-[13px] font-medium transition-colors',
                active ? 'border-signal text-mist-50' : 'border-transparent text-mist-500 hover:text-mist-200',
              )}
            >
              <Icon className={cn('h-3.5 w-3.5', active ? 'text-signal' : 'text-mist-600')} strokeWidth={1.8} />
              {item.label}
            </button>
          );
        })}
      </div>

      {tab === 'resumen' && (
        <div className="space-y-4">
          <Panel eyebrow="Lecturas automáticas del período" title="Insights clave" icon={Sparkles}>
            {renderInsights()}
          </Panel>

          <Panel
            eyebrow={`Serie mensual · ${effectiveRangeLabel}`}
            title="Evolución del mercado nacional"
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
            {chartData.length === 0 ? (
              <EmptyState icon={Activity} title="Sin serie disponible" description="La fuente no devolvió meses para el rango seleccionado." />
            ) : (
              <div className="h-[330px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  {metric === 'entidades' ? (
                    <LineChart data={chartData} margin={{ top: 8, right: 18, left: -4, bottom: 0 }}>
                      <CartesianGrid stroke={CHART.grid} vertical={false} strokeDasharray="3 3" />
                      <XAxis dataKey="label" tickLine={false} axisLine={{ stroke: CHART.grid }} tickMargin={8} minTickGap={28} />
                      <YAxis tickLine={false} axisLine={false} tickFormatter={(v: number) => fmtCompact(v)} width={58} />
                      <Tooltip content={<ChartTooltip />} />
                      <Line type="monotone" dataKey="entidades_destino" name="Destino" stroke={CHART.signal} strokeWidth={2.4} dot={false} activeDot={{ r: 4 }} />
                      <Line type="monotone" dataKey="entidades_origen" name="Origen" stroke={CHART.amber} strokeWidth={2} dot={false} activeDot={{ r: 4 }} />
                    </LineChart>
                  ) : (
                    <AreaChart data={chartData} margin={{ top: 8, right: 18, left: -4, bottom: 0 }}>
                      <defs>
                        <linearGradient id="biMarketArea" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor={metric === 'unidades' ? CHART.violet : CHART.signal} stopOpacity={0.34} />
                          <stop offset="100%" stopColor={metric === 'unidades' ? CHART.violet : CHART.signal} stopOpacity={0.02} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid stroke={CHART.grid} vertical={false} strokeDasharray="3 3" />
                      <XAxis dataKey="label" tickLine={false} axisLine={{ stroke: CHART.grid }} tickMargin={8} minTickGap={28} />
                      <YAxis tickLine={false} axisLine={false} tickFormatter={(v: number) => fmtCompact(v)} width={58} />
                      <Tooltip content={<ChartTooltip />} />
                      <Area
                        type="monotone"
                        dataKey={metric}
                        name={metric === 'envios' ? 'Envíos' : 'Unidades'}
                        stroke={metric === 'unidades' ? CHART.violet : CHART.signal}
                        strokeWidth={2.4}
                        fill="url(#biMarketArea)"
                        dot={false}
                        activeDot={{ r: 4 }}
                      />
                    </AreaChart>
                  )}
                </ResponsiveContainer>
              </div>
            )}
            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-line pt-3 text-[10.5px] text-mist-500">
              <span>Pico: {stats.peak ? `${monthLabel(stats.peak.month)} · ${fmtInt(stats.peak.envios)} envíos` : '—'}</span>
              <span>Valle: {stats.trough ? `${monthLabel(stats.trough.month)} · ${fmtInt(stats.trough.envios)} envíos` : '—'}</span>
              <span className="ml-auto">{fmtInt(stats.monthCount)} meses con datos · el mes más reciente puede estar en curso</span>
            </div>
          </Panel>

          <div className="grid gap-4 xl:grid-cols-3">
            {[
              { title: 'Top proveedores', eyebrow: 'Ranking de origen', icon: Truck, rows: leaders.topDroguerias.slice(0, 6), mode: 'entity' as const },
              { title: 'Top compradores', eyebrow: 'Ranking de destino', icon: Building2, rows: leaders.topFarmacias.slice(0, 6), mode: 'entity' as const },
              { title: 'Top productos', eyebrow: 'Productos destacados', icon: Package, rows: leaders.topProductos.slice(0, 6), mode: 'product' as const },
            ].map((block) => {
              const Icon = block.icon;
              return (
                <Panel key={block.title} eyebrow={block.eyebrow} title={block.title} icon={Icon} noPadding>
                  <div className="divide-y divide-line/60">
                    {block.rows.map((row, index) => {
                      const entity = row as { razon_social?: string; cod_entidad?: string; producto?: string; unidades: number; envios?: number; renglones?: number; sharePct?: number };
                      return (
                        <div key={`${entity.cod_entidad ?? entity.producto}-${index}`} className="flex items-center gap-2.5 px-4 py-2.5">
                          <span className="nums w-5 font-mono text-[10.5px] text-mist-500">{String(index + 1).padStart(2, '0')}</span>
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-[12px] font-medium text-mist-100">{entity.razon_social ?? entity.producto}</div>
                            <div className="text-[10px] text-mist-500">
                              {fmtInt(entity.unidades)} unidades
                              {block.mode === 'entity' ? ` · ${fmtInt(entity.envios ?? 0)} envíos` : ` · ${fmtInt(entity.renglones ?? 0)} renglones`}
                            </div>
                          </div>
                          <span className="nums shrink-0 text-[10.5px] text-mist-300">
                            {block.mode === 'entity' ? sharePct(entity.sharePct) : `${fmtCompact(entity.unidades)} u`}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </Panel>
              );
            })}
          </div>
        </div>
      )}

      {tab === 'mercado' && (
        <div className="space-y-4">
          <div className="grid gap-4 xl:grid-cols-2">
            <Panel eyebrow="Comparativo mensual" title="Variación mes a mes de envíos" icon={BarChart3}>
              {monthlyChanges.length === 0 ? (
                <EmptyState icon={BarChart3} title="Sin datos" />
              ) : (
                <div className="h-[300px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={monthlyChanges.map((row) => ({ ...row, label: monthLabel(row.month) }))} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                      <CartesianGrid stroke={CHART.grid} vertical={false} strokeDasharray="3 3" />
                      <XAxis dataKey="label" tickLine={false} axisLine={{ stroke: CHART.grid }} tickMargin={8} minTickGap={28} />
                      <YAxis tickLine={false} axisLine={false} tickFormatter={(v: number) => `${v.toFixed(0)}%`} width={50} />
                      <Tooltip content={<ChartTooltip unit="%" />} />
                      <Bar dataKey="changePct" name="Variación" radius={[2, 2, 0, 0]}>
                        {monthlyChanges.map((row) => (
                          <Cell key={row.month} fill={(row.changePct ?? 0) >= 0 ? CHART.pos : CHART.neg} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </Panel>

            <Panel eyebrow="Estacionalidad histórica" title="Promedio mensual por mes calendario" icon={CalendarRange}>
              <div className="h-[300px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={seasonality} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                    <CartesianGrid stroke={CHART.grid} vertical={false} strokeDasharray="3 3" />
                    <XAxis dataKey="label" tickLine={false} axisLine={{ stroke: CHART.grid }} tickMargin={8} />
                    <YAxis tickLine={false} axisLine={false} tickFormatter={(v: number) => fmtCompact(v)} width={58} />
                    <Tooltip content={<ChartTooltip />} />
                    <Bar dataKey="envios" name="Envíos promedio" fill={CHART.violet} radius={[3, 3, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <p className="mt-2 text-[10.5px] text-mist-500">
                Promedio de envíos por mes calendario usando todos los meses disponibles del rango seleccionado.
              </p>
            </Panel>
          </div>

          <Panel eyebrow="Serie completa del rango" title="Detalle mensual" icon={FileCheck2} noPadding>
            <div className="max-h-[420px] overflow-auto">
              <table className="table-shell">
                <thead className="sticky top-0 z-10">
                  <tr>
                    <th>Mes</th>
                    <th className="text-right">Envíos</th>
                    <th className="text-right">Unidades</th>
                    <th className="text-right">Ent. origen</th>
                    <th className="text-right">Ent. destino</th>
                    <th className="text-right">Var. envíos</th>
                  </tr>
                </thead>
                <tbody>
                  {monthlyChanges.slice().reverse().map((row) => (
                    <tr key={row.month}>
                      <td className="whitespace-nowrap font-mono text-[11px] text-mist-300">{row.month.slice(0, 10)}</td>
                      <td className="nums text-right font-mono text-[11.5px] text-mist-100">{fmtInt(row.envios)}</td>
                      <td className="nums text-right font-mono text-[11.5px] text-mist-200">{fmtInt(row.unidades)}</td>
                      <td className="nums text-right font-mono text-[11px] text-mist-400">{fmtInt(row.entidades_origen)}</td>
                      <td className="nums text-right font-mono text-[11px] text-mist-400">{fmtInt(row.entidades_destino)}</td>
                      <td className={cn('nums text-right font-mono text-[11px]', (row.changePct ?? 0) >= 0 ? 'text-emerald-300' : 'text-rose-300')}>
                        {signedPct(row.changePct)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>

          {data.sourceSummary && (
            <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
              <StatCard label="Envíos históricos de la fuente" value={fmtCompact(data.sourceSummary.envios)} sub={fmtDate(data.sourceSummary.fecha_min)} icon={Truck} tone="signal" />
              <StatCard label="Renglones históricos" value={fmtCompact(data.sourceSummary.detalle)} sub="detalle producto × lote × envío" icon={Layers} tone="violet" />
              <StatCard label="Entidades registradas" value={fmtInt(data.sourceSummary.entidades)} sub={`${data.sourceSummary.distribucion_tipos.length} tipos`} icon={Building2} tone="amber" />
              <StatCard label="Última fecha observada" value={fmtDate(data.sourceSummary.fecha_max)} sub="corte de los datos de la fuente" icon={CheckCircle2} tone="default" />
            </div>
          )}
        </div>
      )}

      {tab === 'actores' && (
        <div className="space-y-4">
          <div className="grid gap-4 xl:grid-cols-2">
            {[
              { title: 'Droguerías y proveedores líderes', eyebrow: 'Top 20 del período', icon: Truck, rows: leaders.topDroguerias, color: CHART.signal },
              { title: 'Farmacias y destinos líderes', eyebrow: 'Top 20 del período', icon: Building2, rows: leaders.topFarmacias, color: CHART.violet },
            ].map((block) => {
              const Icon = block.icon;
              const max = Math.max(1, ...block.rows.map((item) => item.unidades));
              return (
                <Panel key={block.title} eyebrow={block.eyebrow} title={block.title} icon={Icon} noPadding>
                  <div className="max-h-[520px] overflow-auto">
                    <table className="table-shell">
                      <thead className="sticky top-0 z-10">
                        <tr>
                          <th className="w-10">#</th>
                          <th>Entidad</th>
                          <th className="text-right">Unidades</th>
                          <th className="text-right">Envíos</th>
                          <th className="w-[20%]">Participación</th>
                        </tr>
                      </thead>
                      <tbody>
                        {block.rows.map((row, index) => (
                          <tr key={`${row.cod_entidad}-${index}`}>
                            <td className="nums font-mono text-[10.5px] text-mist-500">{String(index + 1).padStart(2, '0')}</td>
                            <td>
                              <div className="text-[12px] font-medium text-mist-100">{row.razon_social}</div>
                              {row.cod_entidad && <div className="font-mono text-[10px] text-mist-500">#{row.cod_entidad}</div>}
                            </td>
                            <td className="nums text-right font-mono text-[11.5px] text-mist-100">{fmtInt(row.unidades)}</td>
                            <td className="nums text-right font-mono text-[11px] text-mist-400">{fmtInt(row.envios ?? 0)}</td>
                            <td>
                              <div className="flex items-center gap-2">
                                <MiniBar value={row.unidades} max={max} color={block.color} />
                                <span className="nums w-12 text-right font-mono text-[10.5px] text-mist-400">{sharePct(row.sharePct)}</span>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </Panel>
              );
            })}
          </div>

          <div className="grid gap-4 xl:grid-cols-2">
            <Panel eyebrow="Top 20 del período" title="Productos por unidades" icon={Package} noPadding>
              <div className="max-h-[460px] overflow-auto">
                <table className="table-shell">
                  <thead className="sticky top-0 z-10">
                    <tr>
                      <th className="w-10">#</th>
                      <th>Producto</th>
                      <th className="text-right">Unidades</th>
                      <th className="text-right">Renglones</th>
                    </tr>
                  </thead>
                  <tbody>
                    {leaders.topProductos.map((row, index) => (
                      <tr key={`${row.producto}-${index}`}>
                        <td className="nums font-mono text-[10.5px] text-mist-500">{String(index + 1).padStart(2, '0')}</td>
                        <td className="text-[12px] text-mist-100">{row.producto}</td>
                        <td className="nums text-right font-mono text-[11.5px] font-semibold text-mist-100">{fmtInt(row.unidades)}</td>
                        <td className="nums text-right font-mono text-[11px] text-mist-400">{fmtInt(row.renglones ?? 0)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Panel>

            <Panel eyebrow="Mezcla del mercado" title="Categorías por unidades" icon={Layers}>
              {leaders.categorias.length === 0 ? (
                <EmptyState icon={Layers} title="Sin categorías disponibles" />
              ) : (
                <div className="max-h-[460px] space-y-2.5 overflow-y-auto pr-1">
                  {leaders.categorias.slice(0, 15).map((row, index) => {
                    const max = Math.max(1, ...leaders.categorias.map((item) => item.unidades));
                    return (
                      <div key={`${row.categoria}-${index}`}>
                        <div className="mb-1 flex items-baseline justify-between gap-2">
                          <span className="truncate text-[11.5px] text-mist-200">{row.categoria || 'Sin categoría'}</span>
                          <span className="nums shrink-0 font-mono text-[10.5px] text-mist-400">
                            {fmtCompact(row.unidades)} u · {sharePct(row.sharePct)}
                          </span>
                        </div>
                        <MiniBar value={row.unidades} max={max} color={CHART.amber} height={4} />
                      </div>
                    );
                  })}
                </div>
              )}
            </Panel>
          </div>
        </div>
      )}

      {tab === 'riesgo' && (
        <div className="space-y-4">
          <div className="grid gap-4 xl:grid-cols-2">
            {(['ORIGEN', 'DESTINO'] as const).map((role) => {
              const summary = scores[role];
              const totalTiers = Math.max(1, summary.tierCounts.reduce((sum, row) => sum + row.count, 0));
              return (
                <Panel
                  key={role}
                  eyebrow={`Últimos 12 meses · top ${fmtInt(summary.analyzed)} de ${fmtInt(summary.total)}`}
                  title={`Distribución de scores · ${role === 'ORIGEN' ? 'Proveedores' : 'Compradores'}`}
                  icon={Gauge}
                >
                  <div className="grid gap-3 sm:grid-cols-3">
                    <div className="rounded-lg border border-line bg-abyss-900/40 px-3 py-2.5">
                      <div className="label !text-[10px]">Score promedio</div>
                      <div className="nums mt-1 text-[19px] font-semibold text-mist-50">{summary.avgScore !== null ? fmtDec(summary.avgScore, 1) : '—'}</div>
                    </div>
                    <div className="rounded-lg border border-line bg-abyss-900/40 px-3 py-2.5">
                      <div className="label !text-[10px]">Analizados</div>
                      <div className="nums mt-1 text-[19px] font-semibold text-mist-50">{fmtInt(summary.analyzed)}</div>
                    </div>
                    <div className="rounded-lg border border-line bg-abyss-900/40 px-3 py-2.5">
                      <div className="label !text-[10px]">Total universo</div>
                      <div className="nums mt-1 text-[19px] font-semibold text-mist-50">{fmtInt(summary.total)}</div>
                    </div>
                  </div>
                  <div className="mt-3 flex h-3 overflow-hidden rounded-full bg-abyss-900">
                    {summary.tierCounts.map((row) => (
                      <div
                        key={row.tier}
                        style={{ width: `${(row.count / totalTiers) * 100}%`, background: TIER_COLORS[row.tier] ?? CHART.mist }}
                        title={`${row.tier}: ${row.count}`}
                      />
                    ))}
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {summary.tierCounts.map((row) => (
                      <span key={row.tier} className="inline-flex items-center gap-1.5 rounded border border-line bg-abyss-900/50 px-2 py-0.5 text-[10.5px] text-mist-300">
                        <span className="h-2 w-2 rounded-full" style={{ background: TIER_COLORS[row.tier] ?? CHART.mist }} />
                        {row.tier}: <span className="nums font-semibold text-mist-100">{fmtInt(row.count)}</span>
                      </span>
                    ))}
                  </div>
                  <div className="mt-4 max-h-[260px] overflow-auto rounded-lg border border-line">
                    <table className="table-shell">
                      <thead className="sticky top-0 z-10">
                        <tr>
                          <th className="w-9">#</th>
                          <th>Entidad</th>
                          <th className="text-right">Score</th>
                          <th className="text-right">Tier</th>
                          <th className="text-right">Envíos</th>
                        </tr>
                      </thead>
                      <tbody>
                        {summary.top.slice(0, 12).map((row: BiScoreRow, index: number) => (
                          <tr key={`${row.cod_entidad}-${index}`}>
                            <td className="nums font-mono text-[10.5px] text-mist-500">{String(index + 1).padStart(2, '0')}</td>
                            <td>
                              <div className="text-[11.5px] font-medium text-mist-100">{row.razon_social}</div>
                              <div className="text-[10px] text-mist-500">{row.estado}</div>
                            </td>
                            <td className="nums text-right font-mono text-[11px] text-mist-100">{fmtDec(row.score, 1)}</td>
                            <td className="text-right">
                              <span className="rounded border border-line bg-abyss-800 px-1.5 py-0.5 text-[9.5px] font-semibold text-mist-300">{row.tier}</span>
                            </td>
                            <td className="nums text-right font-mono text-[11px] text-mist-300">{fmtCompact(row.total_envios)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </Panel>
              );
            })}
          </div>

          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            <StatCard label="HHI promedio" value={risk.resiliencia.avgHhi ?? '—'} sub={`${fmtInt(risk.resiliencia.analyzed)} nodos analizados`} icon={ShieldAlert} tone="amber" />
            <StatCard label="Dependencia crítica" value={fmtInt(risk.resiliencia.criticalCount)} sub="1 proveedor o HHI ≥ 0.85" icon={AlertTriangle} tone={risk.resiliencia.criticalCount > 0 ? 'neg' : 'signal'} />
            <StatCard label="Proveedores promedio" value={risk.resiliencia.avgProviders ?? '—'} sub={`Universo: ${fmtInt(risk.resiliencia.total)} nodos`} icon={Users} tone="default" />
            <StatCard label="Nodos críticos del mercado" value={fmtInt(risk.nodosCriticos.total)} sub={`Top ${risk.nodosCriticos.top.length} mostrados`} icon={Building2} tone="violet" />
          </div>

          <div className="grid gap-4 xl:grid-cols-2">
            <Panel eyebrow="Dependencia de proveedores" title="Farmacias con mayor riesgo de suministro" icon={ShieldAlert} noPadding>
              <div className="max-h-[440px] overflow-auto">
                <table className="table-shell">
                  <thead className="sticky top-0 z-10">
                    <tr>
                      <th>Entidad</th>
                      <th>Estado</th>
                      <th className="text-right">Proveedores</th>
                      <th className="text-right">HHI</th>
                      <th className="text-right">Top share</th>
                      <th className="text-right">Unidades</th>
                    </tr>
                  </thead>
                  <tbody>
                    {risk.resiliencia.topRisk.map((row, index) => (
                      <tr key={`${row.cod_entidad}-${index}`}>
                        <td>
                          <div className="text-[11.5px] font-medium text-mist-100">{row.razon_social}</div>
                          <div className="font-mono text-[10px] text-mist-500">#{row.cod_entidad}</div>
                        </td>
                        <td className="text-[11px] text-mist-400">{row.estado}</td>
                        <td className="nums text-right font-mono text-[11px] text-mist-200">{row.n_proveedores}</td>
                        <td className="nums text-right font-mono text-[11px] font-semibold text-amber-200">{row.hhi}</td>
                        <td className="nums text-right font-mono text-[11px] text-mist-300">{row.top_share}</td>
                        <td className="nums text-right font-mono text-[11px] text-mist-300">{fmtCompact(row.unidades ?? 0)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Panel>

            <Panel eyebrow={`Top ${risk.nodosCriticos.top.length} · total ${fmtInt(risk.nodosCriticos.total)}`} title="Nodos críticos por farmacias exclusivas" icon={Target} noPadding>
              <div className="max-h-[440px] overflow-auto">
                <table className="table-shell">
                  <thead className="sticky top-0 z-10">
                    <tr>
                      <th className="w-10">#</th>
                      <th>Proveedor</th>
                      <th>Estado</th>
                      <th className="text-right">Farmacias exclusivas</th>
                    </tr>
                  </thead>
                  <tbody>
                    {risk.nodosCriticos.top.map((row, index) => (
                      <tr key={`${row.cod_entidad}-${index}`}>
                        <td className="nums font-mono text-[10.5px] text-mist-500">{String(index + 1).padStart(2, '0')}</td>
                        <td>
                          <div className="text-[11.5px] font-medium text-mist-100">{row.razon_social}</div>
                          <div className="font-mono text-[10px] text-mist-500">#{row.cod_entidad}</div>
                        </td>
                        <td className="text-[11px] text-mist-400">{row.estado}</td>
                        <td className="nums text-right font-mono text-[11.5px] font-semibold text-mist-100">{fmtInt(row.farmacias_exclusivas ?? 0)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Panel>
          </div>

          <Panel eyebrow="Dependencia por estado" title="Monopolio y concentración de proveedores" icon={BarChart3} noPadding>
            {risk.monopolio.states.length === 0 ? (
              <EmptyState icon={BarChart3} title="Sin datos de monopolio" />
            ) : (
              <div className="overflow-x-auto">
                <table className="table-shell">
                  <thead>
                    <tr>
                      <th className="w-10">#</th>
                      <th>Estado</th>
                      <th className="text-right">Farmacias</th>
                      <th className="text-right">Con 1 solo proveedor</th>
                      <th className="text-right">% dependencia</th>
                      <th className="text-right">Proveedores promedio</th>
                      <th className="w-[22%]">Dependencia</th>
                    </tr>
                  </thead>
                  <tbody>
                    {risk.monopolio.states.map((row, index) => (
                      <tr key={`${row.estado}-${index}`}>
                        <td className="nums font-mono text-[10.5px] text-mist-500">{String(index + 1).padStart(2, '0')}</td>
                        <td className="text-[12px] font-medium text-mist-100">{row.estado}</td>
                        <td className="nums text-right font-mono text-[11px] text-mist-300">{fmtInt(row.farmacias)}</td>
                        <td className="nums text-right font-mono text-[11px] text-mist-200">{fmtInt(row.con_un_solo_proveedor)}</td>
                        <td className="nums text-right font-mono text-[11px] font-semibold text-amber-200">{row.singleProviderPct}%</td>
                        <td className="nums text-right font-mono text-[11px] text-mist-300">{row.proveedores_promedio}</td>
                        <td>
                          <ProgressBar value={row.singleProviderPct} color={row.singleProviderPct >= 50 ? CHART.neg : CHART.amber} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>
        </div>
      )}

      {tab === 'territorio' && (
        <div className="space-y-4">
          <div className="grid gap-4 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
            <Panel eyebrow="Distribución de unidades por estado" title="Geografía del mercado" icon={MapPin}>
              {leaders.geografia.length === 0 ? (
                <EmptyState icon={MapPin} title="Sin datos geográficos" />
              ) : (
                <div className="max-h-[520px] space-y-2.5 overflow-y-auto pr-1">
                  {leaders.geografia.map((row, index) => {
                    const max = Math.max(1, ...leaders.geografia.map((item) => item.unidades));
                    return (
                      <div key={`${row.estado}-${index}`}>
                        <div className="mb-1 flex items-baseline justify-between gap-2">
                          <span className="truncate text-[11.5px] text-mist-200">{row.estado || 'Sin estado'}</span>
                          <span className="nums shrink-0 font-mono text-[10.5px] text-mist-400">
                            {fmtCompact(row.unidades)} u · {fmtCompact(row.envios ?? 0)} envíos · {sharePct(row.sharePct)}
                          </span>
                        </div>
                        <MiniBar value={row.unidades} max={max} color={CHART.signal} height={4} />
                      </div>
                    );
                  })}
                </div>
              )}
              <div className="mt-3 flex flex-wrap gap-3 border-t border-line pt-3 text-[10.5px] text-mist-500">
                <span>HHI geográfico: <strong className="text-mist-200">{leaders.geographyHhi ?? '—'}</strong></span>
                <span>Top 20 proveedores: <strong className="text-mist-200">{sharePct(leaders.topDrogueriasSharePct)}</strong> de unidades</span>
              </div>
            </Panel>

            <Panel eyebrow="Catálogo visible" title="Cobertura y composición" icon={Database}>
              {catalog ? (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="rounded-lg border border-line bg-abyss-900/40 px-3 py-2.5">
                      <div className="label !text-[10px]">Entidades visibles</div>
                      <div className="nums mt-1 text-[18px] font-semibold text-mist-50">{fmtInt(catalog.totalEntities)}</div>
                    </div>
                    <div className="rounded-lg border border-line bg-abyss-900/40 px-3 py-2.5">
                      <div className="label !text-[10px]">Farmacias / droguerías</div>
                      <div className="nums mt-1 text-[18px] font-semibold text-mist-50">{fmtInt(catalog.pharmacyEntities)}</div>
                    </div>
                    <div className="rounded-lg border border-line bg-abyss-900/40 px-3 py-2.5">
                      <div className="label !text-[10px]">Estados / ciudades</div>
                      <div className="nums mt-1 text-[18px] font-semibold text-mist-50">{fmtInt(catalog.states)} / {fmtInt(catalog.cities)}</div>
                    </div>
                    <div className="rounded-lg border border-line bg-abyss-900/40 px-3 py-2.5">
                      <div className="label !text-[10px]">Ocultas por filtro maestro</div>
                      <div className="nums mt-1 text-[18px] font-semibold text-mist-50">{fmtInt(catalog.hiddenEntities ?? 0)}</div>
                    </div>
                  </div>
                  <div>
                    <div className="label mb-1.5 !text-[10px]">Composición por tipo</div>
                    <div className="space-y-2">
                      {catalog.topTypes.slice(0, 8).map((row) => {
                        const max = Math.max(1, ...catalog.topTypes.map((item) => item.count));
                        return (
                          <div key={row.tipo}>
                            <div className="mb-1 flex items-center justify-between gap-2 text-[11px]">
                              <span className="truncate text-mist-300">{row.tipo}</span>
                              <span className="nums font-mono text-[10px] text-mist-500">{fmtInt(row.count)}</span>
                            </div>
                            <MiniBar value={row.count} max={max} color={CHART.violet} height={4} />
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              ) : (
                <EmptyState icon={Database} title="Sin resumen de catálogo" />
              )}
            </Panel>
          </div>

          <div className="grid gap-4 xl:grid-cols-2">
            <Panel eyebrow="Catálogo visible" title="Estados con más farmacias/droguerías" icon={MapPin} noPadding>
              <div className="max-h-[360px] overflow-auto">
                <table className="table-shell">
                  <thead className="sticky top-0 z-10">
                    <tr>
                      <th className="w-10">#</th>
                      <th>Estado</th>
                      <th className="text-right">Farmacias / droguerías</th>
                      <th className="text-right">Entidades totales</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(catalog?.topStatesByPharmacies ?? []).map((row, index) => (
                      <tr key={row.estado}>
                        <td className="nums font-mono text-[10.5px] text-mist-500">{String(index + 1).padStart(2, '0')}</td>
                        <td className="text-[12px] font-medium text-mist-100">{row.estado}</td>
                        <td className="nums text-right font-mono text-[11.5px] text-mist-100">{fmtInt(row.farmacias)}</td>
                        <td className="nums text-right font-mono text-[11px] text-mist-400">{fmtInt(row.totalEntidades)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Panel>

            <Panel eyebrow="Catálogo visible" title="Ciudades con más farmacias/droguerías" icon={Building2} noPadding>
              <div className="max-h-[360px] overflow-auto">
                <table className="table-shell">
                  <thead className="sticky top-0 z-10">
                    <tr>
                      <th className="w-10">#</th>
                      <th>Ciudad</th>
                      <th>Estado</th>
                      <th className="text-right">Farmacias / droguerías</th>
                      <th className="text-right">Total entidades</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(catalog?.topCitiesByPharmacies ?? []).map((row, index) => (
                      <tr key={`${row.ciudad}-${row.estado}-${index}`}>
                        <td className="nums font-mono text-[10.5px] text-mist-500">{String(index + 1).padStart(2, '0')}</td>
                        <td className="text-[12px] font-medium text-mist-100">{row.ciudad}</td>
                        <td className="text-[11px] text-mist-400">{row.estado}</td>
                        <td className="nums text-right font-mono text-[11.5px] text-mist-100">{fmtInt(row.farmacias)}</td>
                        <td className="nums text-right font-mono text-[11px] text-mist-400">{fmtInt(row.totalEntidades)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Panel>
          </div>
        </div>
      )}

      {tab === 'datos' && (
        <div className="space-y-4">
          <div className="grid gap-4 xl:grid-cols-2">
            <Panel eyebrow="Cobertura de la fuente" title="Estado analítico" icon={Database}>
              {data.analyticsStatus ? (
                <div className="space-y-3 text-[11.5px]">
                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="rounded-lg border border-line bg-abyss-900/40 px-3 py-2.5">
                      <div className="label !text-[10px]">Cobertura</div>
                      <div className="mt-1 font-mono text-[11px] text-mist-200">
                        {fmtDate(data.analyticsStatus.coverage.desde)} → {fmtDate(data.analyticsStatus.coverage.hasta)}
                      </div>
                      <div className="mt-0.5 text-[10px] text-mist-500">{fmtInt(Number(data.analyticsStatus.coverage.meses))} meses con datos</div>
                    </div>
                    <div className="rounded-lg border border-line bg-abyss-900/40 px-3 py-2.5">
                      <div className="label !text-[10px]">Backfill histórico</div>
                      <div className={cn('mt-1 font-semibold', data.analyticsStatus.historical_complete ? 'text-emerald-300' : 'text-amber-200')}>
                        {data.analyticsStatus.historical_complete ? 'Completado' : 'Pendiente / parcial'}
                      </div>
                      <div className="mt-0.5 text-[10px] text-mist-500">
                        {data.analyticsStatus.backfill_next ? `${data.analyticsStatus.backfill_next} → ${data.analyticsStatus.backfill_until ?? '—'}` : 'Sin pendientes'}
                      </div>
                    </div>
                    <div className="rounded-lg border border-line bg-abyss-900/40 px-3 py-2.5">
                      <div className="label !text-[10px]">Watermark</div>
                      <div className="mt-1 font-mono text-[11px] text-mist-200">{fmtShortDateTime(data.analyticsStatus.watermark)}</div>
                    </div>
                    <div className="rounded-lg border border-line bg-abyss-900/40 px-3 py-2.5">
                      <div className="label !text-[10px]">Último refresco</div>
                      <div className="mt-1 text-mist-200">{data.analyticsStatus.last_run?.status ?? '—'}</div>
                      <div className="mt-0.5 text-[10px] text-mist-500">
                        {data.analyticsStatus.last_run?.finished_at ? fmtShortDateTime(data.analyticsStatus.last_run.finished_at) : 'Sin ejecuciones'}
                      </div>
                    </div>
                  </div>
                  <div className="rounded-lg border border-line bg-abyss-925/40 px-3 py-2.5 text-[10.5px] leading-relaxed text-mist-500">
                    <strong className="text-mist-300">Rango consultado:</strong> {effectiveRangeLabel} · {fmtInt(stats.monthCount)} meses con datos · generado {timeAgo(data.generatedAt)}.
                  </div>
                </div>
              ) : (
                <EmptyState icon={Database} title="Sin estado analítico" />
              )}
            </Panel>

            <Panel eyebrow="Volúmenes de la fuente" title="Resumen histórico total" icon={Layers}>
              {data.sourceSummary ? (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="rounded-lg border border-line bg-abyss-900/40 px-3 py-2.5">
                      <div className="label !text-[10px]">Envíos totales</div>
                      <div className="nums mt-1 text-[19px] font-semibold text-mist-50">{fmtInt(data.sourceSummary.envios)}</div>
                    </div>
                    <div className="rounded-lg border border-line bg-abyss-900/40 px-3 py-2.5">
                      <div className="label !text-[10px]">Renglones totales</div>
                      <div className="nums mt-1 text-[19px] font-semibold text-mist-50">{fmtInt(data.sourceSummary.detalle)}</div>
                    </div>
                    <div className="rounded-lg border border-line bg-abyss-900/40 px-3 py-2.5">
                      <div className="label !text-[10px]">Entidades</div>
                      <div className="nums mt-1 text-[19px] font-semibold text-mist-50">{fmtInt(data.sourceSummary.entidades)}</div>
                    </div>
                    <div className="rounded-lg border border-line bg-abyss-900/40 px-3 py-2.5">
                      <div className="label !text-[10px]">Fecha máxima</div>
                      <div className="mt-1 font-mono text-[11px] text-mist-200">{fmtDate(data.sourceSummary.fecha_max, true)}</div>
                    </div>
                  </div>
                  <div>
                    <div className="label mb-1.5 !text-[10px]">Distribución por estatus</div>
                    {(() => {
                      const rows = data.sourceSummary.distribucion_estatus;
                      const total = rows.reduce((sum, row) => sum + row.n, 0) || 1;
                      return (
                        <div className="space-y-2">
                          {rows.map((row) => (
                            <div key={row.estatus}>
                              <div className="mb-1 flex items-center justify-between text-[11px] text-mist-300">
                                <span>{row.estatus}</span>
                                <span className="nums font-mono text-[10.5px] text-mist-400">
                                  {fmtCompact(row.n)} · {((row.n / total) * 100).toFixed(1)}%
                                </span>
                              </div>
                              <div className="h-1.5 overflow-hidden rounded-full bg-abyss-900">
                                <div
                                  className="h-full rounded-full"
                                  style={{ width: `${(row.n / total) * 100}%`, background: STATUS_COLORS[row.estatus] ?? CHART.mist }}
                                />
                              </div>
                            </div>
                          ))}
                        </div>
                      );
                    })()}
                  </div>
                </div>
              ) : (
                <EmptyState icon={Layers} title="Sin resumen de la fuente" />
              )}
            </Panel>
          </div>

          <Panel eyebrow="Catálogo del proveedor" title="Tipos de entidad registrados" icon={Building2} noPadding>
            {data.sourceSummary ? (
              <div className="overflow-x-auto">
                <table className="table-shell">
                  <thead>
                    <tr>
                      <th className="w-10">#</th>
                      <th>Tipo de entidad</th>
                      <th className="text-right">Registros</th>
                      <th className="w-[30%]">Participación</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.sourceSummary.distribucion_tipos.slice(0, 30).map((row, index) => {
                      const total = data.sourceSummary?.distribucion_tipos.reduce((sum, item) => sum + item.n, 0) || 1;
                      const max = Math.max(1, ...data.sourceSummary!.distribucion_tipos.map((item) => item.n));
                      return (
                        <tr key={row.tipo}>
                          <td className="nums font-mono text-[10.5px] text-mist-500">{String(index + 1).padStart(2, '0')}</td>
                          <td className="text-[12px] text-mist-200">{row.tipo}</td>
                          <td className="nums text-right font-mono text-[11px] text-mist-200">{fmtInt(row.n)}</td>
                          <td>
                            <div className="flex items-center gap-2">
                              <MiniBar value={row.n} max={max} color={CHART.sky} height={4} />
                              <span className="nums w-12 text-right font-mono text-[10.5px] text-mist-500">{((row.n / total) * 100).toFixed(1)}%</span>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <EmptyState icon={Building2} title="Sin distribución de tipos" />
            )}
          </Panel>

          <div className="grid gap-4 xl:grid-cols-2">
            <Panel eyebrow="Metodología" title="Notas de interpretación" icon={AlertTriangle}>
              <ul className="space-y-2 text-[11px] leading-relaxed text-mist-500">
                <li>• Los datos representan <strong className="text-mist-300">envíos y unidades despachadas observadas</strong> en el mercado; no equivalen a ventas al consumidor, inventario ni facturación.</li>
                <li>• Las categorías, productos y líderes corresponden al rango seleccionado; los rankings de producto no exponen envíos únicos.</li>
                <li>• Los scores, tiers, resiliencia, nodos críticos y monopolio usan una ventana fija de 12 meses y muestran el top analizado por la fuente.</li>
                <li>• La sección de catálogo respeta el filtro maestro de entidades y excluye entidades gubernamentales/no comerciales configuradas por el administrador.</li>
                <li>• Este módulo es analítico y de inteligencia de mercado; no calcula comisiones ni impacto financiero.</li>
              </ul>
            </Panel>
            <Panel eyebrow="Trazabilidad" title="Origen de las métricas" icon={CheckCircle2}>
              <div className="space-y-2 text-[11px] text-mist-500">
                <div><strong className="text-mist-300">Mercado:</strong> serie mensual y detalles por rol (proveedor/comprador) de la fuente analítica.</div>
                <div><strong className="text-mist-300">Actores y productos:</strong> rankings de entidades y productos del rango seleccionado.</div>
                <div><strong className="text-mist-300">Riesgo:</strong> módulos avanzados de resiliencia, nodos críticos y monopolio de la fuente.</div>
                <div><strong className="text-mist-300">Catálogo:</strong> base maestra local de entidades con filtro maestro aplicado.</div>
                {data.details?.ORIGEN?.methodology && (
                  <div className="mt-2 rounded-lg border border-line bg-abyss-900/40 px-3 py-2 text-[10.5px]">
                    <strong className="text-mist-300">Metodología de la fuente:</strong> {String(data.details.ORIGEN.methodology).slice(0, 500)}
                  </div>
                )}
              </div>
            </Panel>
          </div>
        </div>
      )}
    </div>
  );
}
