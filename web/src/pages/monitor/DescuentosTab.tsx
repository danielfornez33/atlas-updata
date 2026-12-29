import { useState } from 'react';
import { BadgePercent, DollarSign, RefreshCw, Search, X } from 'lucide-react';
import { api } from '../../lib/api';
import { useAsync, useDebounced } from '../../lib/hooks';
import { cn, fmtInt } from '../../lib/format';
import {
  monitorDateShort,
  monitorPct,
  monitorUsd,
  type DiscountsResponse,
} from '../../lib/productMonitor';
import { DemoNotice, TruncatedNotice } from '../../components/productMonitor/Shared';
import { EmptyState, ErrorBlock, Panel, Segmented, Skeleton, StatCard } from '../../components/ui';

export default function DescuentosTab() {
  const [dias, setDias] = useState(90);
  const [umbral, setUmbral] = useState(10);
  const [canal, setCanal] = useState('');
  const [q, setQ] = useState('');
  const debouncedQ = useDebounced(q, 300);

  const state = useAsync<DiscountsResponse>(
    () =>
      api.get<DiscountsResponse>('/product-monitor/discounts', {
        dias,
        umbral,
        canal: canal || undefined,
        q: debouncedQ.trim() || undefined,
      }),
    [dias, umbral, canal, debouncedQ],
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

  const summary = data.summary;
  const hasFilters = Boolean(canal || q);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="label mb-1.5">Descuentos · precio realizado por debajo del precio de lista</div>
          <h2 className="text-[22px] font-semibold tracking-[-0.01em] text-mist-50">Descuentos</h2>
          <p className="mt-1 max-w-3xl text-[12px] leading-relaxed text-mist-500">
            Identifica líneas de pedido cuyo precio unitario quedó por debajo del precio de lista del producto en al
            menos el umbral seleccionado, con el ahorro otorgado y el detalle por cliente y canal.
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
          <label className="flex items-center gap-1.5 text-[11px] text-mist-500">
            Umbral
            <select
              value={String(umbral)}
              onChange={(event) => setUmbral(Number(event.target.value))}
              className="input !w-auto !py-1 !text-[11px]"
            >
              {[1, 5, 10, 15, 20].map((value) => (
                <option key={value} value={value}>
                  {value}%
                </option>
              ))}
            </select>
          </label>
          <button type="button" className="btn btn-sm" onClick={state.reload} disabled={state.loading}>
            <RefreshCw className={cn('h-3.5 w-3.5', state.loading && 'animate-spin')} /> Actualizar
          </button>
        </div>
      </div>

      <DemoNotice source={data.source} />

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard
          label="Líneas con descuento"
          value={fmtInt(summary.events)}
          sub={`Umbral ≥ ${summary.thresholdPct}% bajo precio de lista`}
          icon={BadgePercent}
          tone={summary.events > 0 ? 'amber' : 'default'}
        />
        <StatCard
          label="Descuento promedio"
          value={monitorPct(summary.avgDiscountPct, 1)}
          sub={`${fmtInt(summary.skusAffected)} SKU(s) afectado(s)`}
          icon={BadgePercent}
          tone="violet"
        />
        <StatCard
          label="Unidades con descuento"
          value={fmtInt(summary.discountedUnits)}
          sub={`${monitorPct(summary.discountedUnitsPct, 1)} de las unidades del período`}
          icon={DollarSign}
          tone="default"
        />
        <StatCard
          label="Ahorro otorgado"
          value={monitorUsd(summary.savingsUsd, 0)}
          sub="Diferencia frente al precio de lista"
          icon={DollarSign}
          tone={summary.savingsUsd > 0 ? 'neg' : 'signal'}
        />
      </div>

      <Panel eyebrow="Filtros" title="Acota los descuentos" icon={Search}>
        <div className="grid gap-3 md:grid-cols-3">
          <label className="block md:col-span-2">
            <span className="label mb-1.5 block !text-[10px]">Buscar producto, SKU o cliente</span>
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-mist-500" />
              <input
                type="search"
                value={q}
                onChange={(event) => setQ(event.target.value)}
                placeholder="Buscar…"
                className="input !pl-8"
              />
            </div>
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
        </div>
        {hasFilters && (
          <div className="mt-3">
            <button
              type="button"
              className="btn btn-xs btn-ghost"
              onClick={() => {
                setCanal('');
                setQ('');
              }}
            >
              <X className="h-3 w-3" /> Limpiar filtros
            </button>
          </div>
        )}
      </Panel>

      <Panel
        eyebrow={`${data.meta.total} línea(s) de pedido con descuento ≥ ${summary.thresholdPct}%`}
        title="Detalle de descuentos"
        icon={BadgePercent}
        noPadding
      >
        {state.error && (
          <div className="border-b border-amber-400/30 bg-amber-400/[0.06] px-4 py-2 text-[11px] text-amber-200">
            No se pudo refrescar: {state.error}. Se muestran los últimos datos disponibles.
          </div>
        )}
        {data.events.length === 0 ? (
          <EmptyState
            icon={BadgePercent}
            title="Sin descuentos sobre el precio de lista"
            description={
              <>
                Ninguna línea de pedido quedó al menos {summary.thresholdPct}% por debajo del precio de lista del producto
                en el período. Con datos de demostración los pedidos usan exactamente el precio de lista; cuando el ERP
                registre negociaciones o promociones aparecerán aquí.
              </>
            }
          />
        ) : (
          <>
            <div className="max-h-[560px] overflow-auto">
              <table className="table-shell">
                <thead className="sticky top-0 z-10">
                  <tr>
                    <th>Pedido</th>
                    <th>Fecha</th>
                    <th>Producto</th>
                    <th>Cliente</th>
                    <th>Canal</th>
                    <th className="text-right">Unidades</th>
                    <th className="text-right">Precio lista</th>
                    <th className="text-right">Precio unit.</th>
                    <th className="text-right">Descuento</th>
                    <th className="text-right">Ahorro</th>
                  </tr>
                </thead>
                <tbody>
                  {data.events.map((event, index) => (
                    <tr key={`${event.orderId}-${event.sku}-${index}`}>
                      <td className="font-mono text-[10.5px] text-mist-400">{event.orderId}</td>
                      <td className="font-mono text-[10.5px] text-mist-300">{monitorDateShort(event.date)}</td>
                      <td>
                        <div className="max-w-[240px] whitespace-normal text-[11.5px] font-medium leading-snug text-mist-100">
                          {event.producto}
                        </div>
                        <div className="text-[10px] text-mist-500">
                          {event.sku} · {event.laboratorio}
                        </div>
                      </td>
                      <td className="text-[11px] text-mist-300">{event.cliente}</td>
                      <td className="text-[11px] text-mist-300">{event.canal}</td>
                      <td className="nums text-right font-mono text-[11px] text-mist-300">{fmtInt(event.unidades)}</td>
                      <td className="nums text-right font-mono text-[11px] text-mist-300">
                        {monitorUsd(event.precioLista)}
                      </td>
                      <td className="nums text-right font-mono text-[11px] text-mist-100">
                        {monitorUsd(event.precioUnitario)}
                      </td>
                      <td className="nums text-right font-mono text-[11.5px] font-semibold text-amber-200">
                        -{monitorPct(event.descuentoPct, 2)}
                      </td>
                      <td className="nums text-right font-mono text-[11px] text-mist-100">
                        {monitorUsd(event.ahorroUsd)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <TruncatedNotice
              show={data.truncated}
              text={`Se muestran los primeros ${fmtInt(data.meta.limit)} registros de ${fmtInt(data.meta.total)}. Afina los filtros para acotar la lista.`}
            />
          </>
        )}
      </Panel>
    </div>
  );
}
