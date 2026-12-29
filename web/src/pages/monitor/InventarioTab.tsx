import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Boxes,
  CalendarRange,
  Package,
  PackageX,
  RefreshCw,
  Search,
  Warehouse,
  X,
} from 'lucide-react';
import { api } from '../../lib/api';
import { useAsync, useDebounced } from '../../lib/hooks';
import { cn, fmtDec, fmtInt } from '../../lib/format';
import {
  INVENTORY_STATUS_META,
  monitorDateShort,
  monitorNum,
  monitorUsd,
  type InventoryAlertsResponse,
  type InventoryStatus,
} from '../../lib/productMonitor';
import { DemoNotice } from '../../components/productMonitor/Shared';
import { Badge, EmptyState, ErrorBlock, Panel, Segmented, Skeleton, StatCard } from '../../components/ui';

const STATUS_ORDER: Record<InventoryStatus, number> = {
  out_of_stock: 0,
  risk: 1,
  excess: 2,
  no_sales: 3,
  normal: 4,
};

const STATUS_OPTIONS: Array<{ value: string; label: string }> = [
  { value: '', label: 'Todos' },
  { value: 'out_of_stock', label: 'Sin stock' },
  { value: 'risk', label: 'Riesgo' },
  { value: 'excess', label: 'Exceso' },
  { value: 'no_sales', label: 'Sin venta' },
  { value: 'normal', label: 'Normal' },
];

export default function InventarioTab() {
  const [dias, setDias] = useState(90);
  const [q, setQ] = useState('');
  const debouncedQ = useDebounced(q, 300);
  const [estado, setEstado] = useState('');
  const [categoria, setCategoria] = useState('');
  const [laboratorio, setLaboratorio] = useState('');

  const state = useAsync<InventoryAlertsResponse>(
    () =>
      api.get<InventoryAlertsResponse>('/product-monitor/inventory', {
        dias,
        q: debouncedQ.trim() || undefined,
        estado: estado || undefined,
        categoria: categoria || undefined,
        laboratorio: laboratorio || undefined,
      }),
    [dias, debouncedQ, estado, categoria, laboratorio],
    { keepPrevious: true },
  );
  const data = state.data;

  const rows = useMemo(() => {
    if (!data) return [];
    return data.rows.slice().sort((a, b) => {
      const statusDiff = STATUS_ORDER[a.estado] - STATUS_ORDER[b.estado];
      if (statusDiff !== 0) return statusDiff;
      return b.ventaPerdida7dUsd - a.ventaPerdida7dUsd || b.valorInventarioUsd - a.valorInventarioUsd;
    });
  }, [data]);

  const clearFilters = () => {
    setQ('');
    setEstado('');
    setCategoria('');
    setLaboratorio('');
  };
  const hasFilters = Boolean(q || estado || categoria || laboratorio);

  if (state.loading && !data) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          {Array.from({ length: 8 }).map((_, index) => (
            <Skeleton key={index} className="h-28" />
          ))}
        </div>
        <Skeleton className="h-96" />
      </div>
    );
  }
  if (state.error && !data) {
    return <ErrorBlock message={state.error} onRetry={state.reload} className="mt-6" />;
  }
  if (!data) return null;

  const summary = data.summary;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="label mb-1.5">Alertas de inventario y cobertura</div>
          <h2 className="text-[22px] font-semibold tracking-[-0.01em] text-mist-50">Inventario y cobertura</h2>
          <p className="mt-1 max-w-3xl text-[12px] leading-relaxed text-mist-500">
            Estado de existencias, cobertura en días según la demanda de los últimos {data.thresholds.demandWindowDays}{' '}
            días y estimación de venta en riesgo a {data.thresholds.riskDays} días. Los umbrales de riesgo (≤{' '}
            {data.thresholds.riskDays} días) y exceso (≥ {data.thresholds.excessDays} días) se aplican sobre la venta
            media diaria.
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

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard
          label="Sin stock hoy"
          value={fmtInt(summary.outOfStock)}
          sub="Existencias disponibles en 0"
          icon={PackageX}
          tone={summary.outOfStock > 0 ? 'neg' : 'signal'}
        />
        <StatCard
          label={`Riesgo (≤ ${data.thresholds.riskDays} días)`}
          value={fmtInt(summary.risk)}
          sub={`${fmtInt(summary.belowMin)} SKU(s) bajo mínimo configurado`}
          icon={AlertTriangle}
          tone={summary.risk > 0 ? 'amber' : 'default'}
        />
        <StatCard
          label={`Exceso (≥ ${data.thresholds.excessDays} días)`}
          value={fmtInt(summary.excess)}
          sub={`${fmtInt(summary.excessUnits)} unidades inmovilizadas`}
          icon={Boxes}
          tone={summary.excess > 0 ? 'amber' : 'default'}
        />
        <StatCard
          label="Venta en riesgo (7 días)"
          value={monitorUsd(summary.lostUsd7d, 0)}
          sub={`${fmtDec(summary.lostUnits7d, 1)} unidades estimadas`}
          icon={Warehouse}
          tone={summary.lostUsd7d > 0 ? 'neg' : 'signal'}
        />
        <StatCard
          label="Valor de inventario"
          value={monitorUsd(summary.inventoryValueUsd, 0)}
          sub={`${fmtInt(summary.inventoryUnits)} unidades disponibles`}
          icon={Warehouse}
          tone="violet"
        />
        <StatCard
          label="SKUs en catálogo"
          value={fmtInt(summary.totalSkus)}
          sub={`${fmtInt(summary.normal)} en rango normal`}
          icon={Package}
          tone="default"
        />
        <StatCard
          label="Sin venta reciente"
          value={fmtInt(summary.noSales)}
          sub={`Sin demanda en ${data.thresholds.demandWindowDays} días`}
          icon={CalendarRange}
          tone={summary.noSales > 0 ? 'amber' : 'default'}
        />
        <StatCard
          label="Cobertura promedio"
          value={(() => {
            const withDemand = data.rows.filter((row) => row.diasCobertura !== null);
            if (!withDemand.length) return '—';
            const avg = withDemand.reduce((sum, row) => sum + (row.diasCobertura ?? 0), 0) / withDemand.length;
            return `${fmtDec(avg, 1)} d`;
          })()}
          sub={`${data.rows.filter((row) => row.diasCobertura !== null).length} SKU(s) con demanda`}
          icon={Boxes}
          tone="default"
        />
      </div>

      <Panel eyebrow="Filtros" title="Acota las alertas de inventario" icon={Search}>
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          <label className="block">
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
            <span className="label mb-1.5 block !text-[10px]">Estado</span>
            <select value={estado} onChange={(event) => setEstado(event.target.value)} className="input">
              {STATUS_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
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
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {hasFilters && (
            <button type="button" className="btn btn-xs btn-ghost" onClick={clearFilters}>
              <X className="h-3 w-3" /> Limpiar filtros
            </button>
          )}
          <span className="text-[10.5px] text-mist-500">
            {fmtInt(rows.length)} de {fmtInt(data.rows.length)} SKU(s) visibles · ordenados por severidad y venta en
            riesgo
          </span>
        </div>
      </Panel>

      <Panel eyebrow={`Período ${data.range.from} → ${data.range.to}`} title="Detalle por SKU" icon={PackageX} noPadding>
        {state.error && (
          <div className="border-b border-amber-400/30 bg-amber-400/[0.06] px-4 py-2 text-[11px] text-amber-200">
            No se pudo refrescar: {state.error}. Se muestran los últimos datos disponibles.
          </div>
        )}
        {rows.length === 0 ? (
          <EmptyState
            icon={Package}
            title="Sin resultados con estos filtros"
            description="Ajusta la búsqueda o limpia los filtros para ver todo el inventario."
          />
        ) : (
          <div className="max-h-[620px] overflow-auto">
            <table className="table-shell">
              <thead className="sticky top-0 z-10">
                <tr>
                  <th>Producto</th>
                  <th className="text-right">Disponible</th>
                  <th className="text-right">Venta media</th>
                  <th className="text-right">Cobertura</th>
                  <th>Estado</th>
                  <th>Próximo vencimiento</th>
                  <th className="text-right">Valor inventario</th>
                  <th className="text-right">Venta en riesgo 7d</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const meta = INVENTORY_STATUS_META[row.estado];
                  return (
                    <tr key={row.sku}>
                      <td>
                        <div className="max-w-[280px] whitespace-normal text-[11.5px] font-medium leading-snug text-mist-100">
                          {row.producto}
                        </div>
                        <div className="mt-0.5 text-[10px] text-mist-500">
                          <span className="font-mono">{row.sku}</span> · {row.laboratorio} · {row.categoria}
                        </div>
                        <div className="text-[10px] text-mist-600">
                          {row.lotes} lote(s) · mínimo {monitorNum(row.stockMinimo)} · reservado {monitorNum(row.reservado)}
                          {row.bajoMinimo ? ' · bajo mínimo' : ''}
                        </div>
                      </td>
                      <td className="nums text-right font-mono text-[11.5px] text-mist-100">
                        {monitorNum(row.disponible)}
                        <div className="text-[10px] font-normal text-mist-500">de {monitorNum(row.stockTotal)}</div>
                      </td>
                      <td className="nums text-right font-mono text-[11px] text-mist-300">
                        {fmtDec(row.unidadVentaMedia, 2)} u/día
                      </td>
                      <td
                        className={cn(
                          'nums text-right font-mono text-[11.5px]',
                          row.estado === 'excess' ? 'text-sky-300' : meta.tone,
                        )}
                      >
                        {row.diasCobertura !== null ? `${fmtDec(row.diasCobertura, 1)} d` : '—'}
                        <div className="text-[10px] font-normal text-mist-500">
                          {monitorUsd(row.precioLista)}
                        </div>
                      </td>
                      <td>
                        <Badge className={meta.badge}>{meta.label}</Badge>
                        {row.confianzaBaja && (
                          <div className="mt-1 text-[9.5px] text-amber-300">baja confianza (pocas ventas)</div>
                        )}
                      </td>
                      <td className="text-[11px] text-mist-300">
                        {row.proximoVencimiento ? (
                          <>
                            {monitorDateShort(row.proximoVencimiento)}
                            <div
                              className={cn(
                                'text-[10px]',
                                (row.diasParaVencer ?? 999) <= 60 ? 'text-amber-300' : 'text-mist-500',
                              )}
                            >
                              {row.diasParaVencer !== null ? `${row.diasParaVencer} días` : '—'}
                            </div>
                          </>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="nums text-right font-mono text-[11px] text-mist-200">
                        {monitorUsd(row.valorInventarioUsd)}
                        {row.margenPct !== null && (
                          <div className="text-[10px] font-normal text-mist-500">margen {fmtDec(row.margenPct, 1)}%</div>
                        )}
                      </td>
                      <td
                        className={cn(
                          'nums text-right font-mono text-[11px]',
                          row.ventaPerdida7dUsd > 0 ? 'text-rose-300' : 'text-mist-500',
                        )}
                      >
                        {row.ventaPerdida7dUsd > 0 ? monitorUsd(row.ventaPerdida7dUsd) : '—'}
                        {row.ventaPerdida7dUnidades > 0 && (
                          <div className="text-[10px] font-normal text-mist-500">
                            {fmtDec(row.ventaPerdida7dUnidades, 1)} u
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
}
