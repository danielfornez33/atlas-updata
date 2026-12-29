import { useState } from 'react';
import { AlertTriangle, ArrowDownRight, ArrowUpRight, RefreshCw, Search, TrendingDown, TrendingUp, X } from 'lucide-react';
import { api } from '../../lib/api';
import { useAsync, useDebounced } from '../../lib/hooks';
import { cn, fmtInt } from '../../lib/format';
import {
  monitorDateShort,
  monitorPct,
  monitorUsd,
  type PriceAlertsResponse,
} from '../../lib/productMonitor';
import { DemoNotice, TruncatedNotice } from '../../components/productMonitor/Shared';
import { Badge, EmptyState, ErrorBlock, Panel, Segmented, Skeleton, StatCard } from '../../components/ui';

export default function AlertasPrecioTab() {
  const [dias, setDias] = useState(90);
  const [umbral, setUmbral] = useState(10);
  const [canal, setCanal] = useState('');
  const [q, setQ] = useState('');
  const debouncedQ = useDebounced(q, 300);

  const state = useAsync<PriceAlertsResponse>(
    () =>
      api.get<PriceAlertsResponse>('/product-monitor/price-alerts', {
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
        <div className="grid grid-cols-3 gap-3">
          {[0, 1, 2].map((index) => (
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

  const hasFilters = Boolean(canal || q);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="label mb-1.5">Alertas de precio · variaciones relevantes en pedidos</div>
          <h2 className="text-[22px] font-semibold tracking-[-0.01em] text-mist-50">Alertas de precio</h2>
          <p className="mt-1 max-w-3xl text-[12px] leading-relaxed text-mist-500">
            Detecta cambios de precio realizados por producto y canal/plaza frente al precio anterior registrado en
            pedidos del ERP. El umbral define la variación mínima porcentual para generar la alerta.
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
              {[3, 5, 10, 15, 20, 30].map((value) => (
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

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <StatCard
          label="Precios subiendo"
          value={fmtInt(data.kpis.rising)}
          sub={`Cambios ≥ +${data.thresholdPct}% en el período`}
          icon={TrendingUp}
          tone={data.kpis.rising > 0 ? 'neg' : 'default'}
        />
        <StatCard
          label="Precios bajando"
          value={fmtInt(data.kpis.falling)}
          sub={`Cambios ≤ -${data.thresholdPct}% en el período`}
          icon={TrendingDown}
          tone={data.kpis.falling > 0 ? 'signal' : 'default'}
        />
        <StatCard
          label="Total de alertas"
          value={fmtInt(data.kpis.total)}
          sub={`Ventana ${monitorDateShort(data.range.from)} → ${monitorDateShort(data.range.to)}`}
          icon={AlertTriangle}
          tone={data.kpis.total > 0 ? 'amber' : 'default'}
        />
      </div>

      <Panel eyebrow="Filtros" title="Acota las alertas" icon={Search}>
        <div className="grid gap-3 md:grid-cols-3">
          <label className="block md:col-span-2">
            <span className="label mb-1.5 block !text-[10px]">Buscar producto, SKU o laboratorio</span>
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
        eyebrow={`Umbral ${data.thresholdPct}% · ${data.meta.total} alerta(s) encontrada(s)`}
        title="Cambios de precio"
        icon={AlertTriangle}
        noPadding
      >
        {state.error && (
          <div className="border-b border-amber-400/30 bg-amber-400/[0.06] px-4 py-2 text-[11px] text-amber-200">
            No se pudo refrescar: {state.error}. Se muestran los últimos datos disponibles.
          </div>
        )}
        {data.rows.length === 0 ? (
          <EmptyState
            icon={AlertTriangle}
            title="Sin cambios de precio relevantes"
            description={
              <>
                Ningún precio varió {data.thresholdPct}% o más para estos filtros en el período. Con datos de
                demostración los pedidos suelen usar el precio de lista; cuando el ERP registre variaciones por cliente o
                fecha, aparecerán aquí.
              </>
            }
          />
        ) : (
          <>
            <div className="max-h-[560px] overflow-auto">
              <table className="table-shell">
                <thead className="sticky top-0 z-10">
                  <tr>
                    <th>Producto</th>
                    <th>Canal / plaza</th>
                    <th>Fecha anterior</th>
                    <th>Fecha actual</th>
                    <th className="text-right">Precio anterior</th>
                    <th className="text-right">Precio actual</th>
                    <th className="text-right">Cambio</th>
                    <th>Dirección</th>
                    <th className="text-right">Unidades</th>
                  </tr>
                </thead>
                <tbody>
                  {data.rows.map((row, index) => (
                    <tr key={`${row.sku}-${row.canal}-${index}`}>
                      <td>
                        <div className="max-w-[280px] whitespace-normal text-[11.5px] font-medium leading-snug text-mist-100">
                          {row.producto}
                        </div>
                        <div className="text-[10px] text-mist-500">
                          <span className="font-mono">{row.sku}</span> · {row.laboratorio}
                        </div>
                      </td>
                      <td className="text-[11px] text-mist-300">{row.canal}</td>
                      <td className="font-mono text-[10.5px] text-mist-400">{monitorDateShort(row.fechaAnterior)}</td>
                      <td className="font-mono text-[10.5px] text-mist-300">{monitorDateShort(row.fechaActual)}</td>
                      <td className="nums text-right font-mono text-[11px] text-mist-300">
                        {monitorUsd(row.precioAnterior)}
                      </td>
                      <td className="nums text-right font-mono text-[11px] text-mist-100">
                        {monitorUsd(row.precioActual)}
                      </td>
                      <td
                        className={cn(
                          'nums text-right font-mono text-[11.5px] font-semibold',
                          row.direccion === 'up' ? 'text-rose-300' : 'text-emerald-300',
                        )}
                      >
                        {monitorPct(row.cambioPct, 2, true)}
                      </td>
                      <td>
                        <Badge
                          className={
                            row.direccion === 'up'
                              ? 'border-rose-400/45 bg-rose-400/10 text-rose-300'
                              : 'border-emerald-400/45 bg-emerald-400/10 text-emerald-300'
                          }
                        >
                          {row.direccion === 'up' ? (
                            <ArrowUpRight className="h-2.5 w-2.5" />
                          ) : (
                            <ArrowDownRight className="h-2.5 w-2.5" />
                          )}
                          {row.direccion === 'up' ? 'Sube' : 'Baja'}
                        </Badge>
                      </td>
                      <td className="nums text-right font-mono text-[11px] text-mist-300">{fmtInt(row.unidades)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <TruncatedNotice
              show={data.truncated}
              text={`Se muestran las primeras ${fmtInt(data.meta.limit)} alertas de ${fmtInt(data.meta.total)}. Afina los filtros para acotar la lista.`}
            />
          </>
        )}
      </Panel>
    </div>
  );
}
