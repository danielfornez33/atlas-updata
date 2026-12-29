import { useMemo, useState } from 'react';
import { Activity, LineChart as LineChartIcon, RefreshCw, X } from 'lucide-react';
import {
  CartesianGrid,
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
import { cn, fmtInt } from '../../lib/format';
import {
  channelColor,
  monitorDateShort,
  monitorMonthShort,
  monitorPct,
  monitorUsd,
  type PriceHistoryResponse,
} from '../../lib/productMonitor';
import { DemoNotice } from '../../components/productMonitor/Shared';
import { EmptyState, ErrorBlock, Panel, Segmented, Skeleton, StatCard } from '../../components/ui';

export default function HistoricoTab() {
  const [dias, setDias] = useState(90);
  const [sku, setSku] = useState('');
  const [canal, setCanal] = useState('');

  const state = useAsync<PriceHistoryResponse>(
    () =>
      api.get<PriceHistoryResponse>('/product-monitor/history', {
        dias,
        sku: sku || undefined,
        canal: canal || undefined,
      }),
    [dias, sku, canal],
    { keepPrevious: true },
  );
  const data = state.data;
  const selectedSku = sku || data?.products[0]?.sku || '';
  const selectedProduct = data?.products.find((product) => product.sku === selectedSku) ?? data?.products[0] ?? null;

  const chartData = useMemo(() => {
    if (!data) return [];
    const productName = (productSku: string) =>
      data.products.find((product) => product.sku === productSku)?.producto ?? productSku;
    return data.dates.map((date, index) => {
      const row: Record<string, string | number | null> = { date, label: monitorDateShort(date) };
      for (const series of data.price) {
        const name = data.products.length > 1 ? `${productName(series.sku)} · ${series.channel}` : series.channel;
        row[name] = series.values[index] ?? null;
      }
      return row;
    });
  }, [data]);

  const unitsData = useMemo(() => {
    if (!data) return [];
    const productName = (productSku: string) =>
      data.products.find((product) => product.sku === productSku)?.producto ?? productSku;
    return data.dates.map((date, index) => {
      const row: Record<string, string | number | null> = { date, label: monitorDateShort(date) };
      for (const series of data.units) {
        const name = data.products.length > 1 ? `${productName(series.sku)} · ${series.channel}` : series.channel;
        row[name] = series.values[index] ?? null;
      }
      return row;
    });
  }, [data]);

  if (state.loading && !data) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-24" />
        <Skeleton className="h-80" />
        <Skeleton className="h-64" />
      </div>
    );
  }
  if (state.error && !data) {
    return <ErrorBlock message={state.error} onRetry={state.reload} className="mt-6" />;
  }
  if (!data) return null;

  const seriesNames = data.price.map((series) => {
    const name = data.products.length > 1
      ? `${data.products.find((product) => product.sku === series.sku)?.producto ?? series.sku} · ${series.channel}`
      : series.channel;
    return { name, channel: series.channel, sku: series.sku };
  });
  const lastNonEmptyPrice = (() => {
    for (let index = data.price.length - 1; index >= 0; index -= 1) {
      const series = data.price[index];
      const value = [...series.values].reverse().find((item) => item !== null);
      if (value !== null && value !== undefined) return value;
    }
    return null;
  })();

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="label mb-1.5">Histórico de precios · evolución por producto y canal</div>
          <h2 className="text-[22px] font-semibold tracking-[-0.01em] text-mist-50">Histórico de precios</h2>
          <p className="mt-1 max-w-3xl text-[12px] leading-relaxed text-mist-500">
            Precio promedio realizado y unidades por fecha en los pedidos del ERP. Permite revisar la trayectoria de un
            producto frente al precio de lista y comparar plazas.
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

      <Panel eyebrow="Selección de producto y canal" title="Consultar histórico" icon={Activity}>
        <div className="grid gap-3 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_auto]">
          <label className="block">
            <span className="label mb-1.5 block !text-[10px]">Producto</span>
            <select
              value={selectedSku}
              onChange={(event) => setSku(event.target.value)}
              className="input"
            >
              {data.skuOptions.map((option) => (
                <option key={option.sku} value={option.sku}>
                  {option.producto} ({option.sku})
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="label mb-1.5 block !text-[10px]">Canal / plaza</span>
            <select value={canal} onChange={(event) => setCanal(event.target.value)} className="input">
              <option value="">Todos los canales con datos</option>
              {data.channels.map((channel) => (
                <option key={channel} value={channel}>
                  {channel}
                </option>
              ))}
            </select>
          </label>
          <div className="flex items-end">
            {(sku || canal) && (
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={() => {
                  setSku('');
                  setCanal('');
                }}
              >
                <X className="h-3.5 w-3.5" /> Limpiar
              </button>
            )}
          </div>
        </div>
      </Panel>

      {data.products.length === 0 || data.dates.length === 0 ? (
        <Panel title="Sin datos históricos" icon={LineChartIcon}>
          <EmptyState
            icon={LineChartIcon}
            title="No hay pedidos para este producto en el período"
            description="Prueba con otro producto, otro canal o amplía el rango de fechas."
          />
        </Panel>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            <StatCard
              label="Producto seleccionado"
              value={<span className="text-[14px]">{selectedProduct?.producto ?? '—'}</span>}
              sub={selectedProduct ? `${selectedProduct.sku} · ${selectedProduct.laboratorio}` : undefined}
              icon={Activity}
              tone="signal"
            />
            <StatCard
              label="Precio de lista"
              value={monitorUsd(selectedProduct?.precioLista ?? null)}
              sub={selectedProduct?.categoria ?? ''}
              icon={LineChartIcon}
              tone="violet"
            />
            <StatCard
              label="Último precio realizado"
              value={monitorUsd(lastNonEmptyPrice)}
              sub={lastNonEmptyPrice !== null && selectedProduct && selectedProduct.precioLista > 0
                ? `${monitorPct(((lastNonEmptyPrice - selectedProduct.precioLista) / selectedProduct.precioLista) * 100, 1, true)} vs. lista`
                : 'Sin base de comparación'}
              icon={Activity}
              tone="amber"
            />
            <StatCard
              label="Fechas con movimiento"
              value={fmtInt(data.dates.length)}
              sub={`${data.channels.length} canal(es) con datos · ${data.meta.days} días analizados`}
              icon={LineChartIcon}
              tone="default"
            />
          </div>

          <Panel
            eyebrow={`${selectedProduct?.producto ?? ''} · ${data.channels.join(' / ') || 'sin canales'}`}
            title="Precio promedio por canal"
            icon={LineChartIcon}
          >
            <div className="h-[320px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={chartData} margin={{ top: 8, right: 18, left: -4, bottom: 0 }}>
                  <CartesianGrid stroke={CHART.grid} vertical={false} strokeDasharray="3 3" />
                  <XAxis dataKey="label" tickLine={false} axisLine={{ stroke: CHART.grid }} tickMargin={8} minTickGap={24} />
                  <YAxis
                    tickLine={false}
                    axisLine={false}
                    tickFormatter={(value: number) => monitorUsd(value)}
                    width={70}
                  />
                  <Tooltip
                    contentStyle={{
                      background: 'var(--surface-flyout)',
                      border: '1px solid var(--stroke-default)',
                      borderRadius: 8,
                      fontSize: 11,
                    }}
                    formatter={(value: unknown) => (value === null || value === undefined ? '—' : monitorUsd(Number(value)))}
                  />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  {seriesNames.map((series, index) => (
                    <Line
                      key={`${series.name}-${index}`}
                      type="monotone"
                      dataKey={series.name}
                      name={series.name}
                      stroke={channelColor(index)}
                      strokeWidth={2}
                      dot={data.dates.length <= 45 ? { r: 2 } : false}
                      activeDot={{ r: 4 }}
                      connectNulls
                    />
                  ))}
                </LineChart>
              </ResponsiveContainer>
            </div>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {seriesNames.map((series, index) => (
                <span
                  key={`${series.name}-legend`}
                  className="inline-flex items-center gap-1.5 rounded-full border border-line bg-abyss-900/40 px-2 py-0.5 text-[10.5px] text-mist-300"
                >
                  <span className="h-2 w-2 rounded-full" style={{ background: channelColor(index) }} />
                  {series.channel}
                </span>
              ))}
            </div>
          </Panel>

          <Panel eyebrow="Volumen vendido" title="Unidades por fecha y canal" icon={Activity}>
            <div className="h-[260px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={unitsData} margin={{ top: 8, right: 18, left: -4, bottom: 0 }}>
                  <CartesianGrid stroke={CHART.grid} vertical={false} strokeDasharray="3 3" />
                  <XAxis dataKey="label" tickLine={false} axisLine={{ stroke: CHART.grid }} tickMargin={8} minTickGap={24} />
                  <YAxis tickLine={false} axisLine={false} tickFormatter={(value: number) => fmtInt(value)} width={50} />
                  <Tooltip
                    contentStyle={{
                      background: 'var(--surface-flyout)',
                      border: '1px solid var(--stroke-default)',
                      borderRadius: 8,
                      fontSize: 11,
                    }}
                    formatter={(value: unknown) => (value === null || value === undefined ? '—' : `${fmtInt(Number(value))} u`)}
                  />
                  {seriesNames.map((series, index) => (
                    <Line
                      key={`units-${series.name}-${index}`}
                      type="monotone"
                      dataKey={series.name}
                      name={series.name}
                      stroke={channelColor(index)}
                      strokeWidth={2}
                      dot={false}
                      connectNulls
                    />
                  ))}
                </LineChart>
              </ResponsiveContainer>
            </div>
          </Panel>
        </>
      )}
    </div>
  );
}
