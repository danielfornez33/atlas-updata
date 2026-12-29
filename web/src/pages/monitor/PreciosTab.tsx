import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  DollarSign,
  Package,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Store,
  X,
} from 'lucide-react';
import { api } from '../../lib/api';
import { useAsync, useDebounced } from '../../lib/hooks';
import { cn, fmtDec, fmtInt } from '../../lib/format';
import {
  monitorNum,
  monitorPct,
  monitorUsd,
  type PriceComparisonResponse,
} from '../../lib/productMonitor';
import { DemoNotice } from '../../components/productMonitor/Shared';
import { EmptyState, ErrorBlock, Panel, Segmented, Skeleton, StatCard } from '../../components/ui';

const COLUMNS_PREFIX = 'precio:';

export default function PreciosTab() {
  const [dias, setDias] = useState(90);
  const [q, setQ] = useState('');
  const debouncedQ = useDebounced(q, 300);
  const [categoria, setCategoria] = useState('');
  const [laboratorio, setLaboratorio] = useState('');
  const [canal, setCanal] = useState('');
  const [sort, setSort] = useState('ventas');
  const [dir, setDir] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);

  const params = useMemo(
    () => ({
      dias,
      q: debouncedQ.trim() || undefined,
      categoria: categoria || undefined,
      laboratorio: laboratorio || undefined,
      canal: canal || undefined,
      sort,
      dir,
      page,
      limit,
    }),
    [dias, debouncedQ, categoria, laboratorio, canal, sort, dir, page, limit],
  );

  const state = useAsync<PriceComparisonResponse>(
    () => api.get<PriceComparisonResponse>('/product-monitor/prices', params),
    [params],
    { keepPrevious: true },
  );
  const data = state.data;

  const setFilter = (setter: (value: string) => void, value: string) => {
    setter(value);
    setPage(1);
  };

  const toggleSort = (nextSort: string) => {
    if (sort === nextSort) {
      setDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSort(nextSort);
      setDir(nextSort.startsWith(COLUMNS_PREFIX) ? 'asc' : 'desc');
    }
    setPage(1);
  };

  const clearFilters = () => {
    setQ('');
    setCategoria('');
    setLaboratorio('');
    setCanal('');
    setPage(1);
  };

  const hasFilters = Boolean(q || categoria || laboratorio || canal);

  const sortHeader = (label: string, key: string, align: 'left' | 'right' = 'left') => {
    const active = sort === key;
    const Icon = active ? (dir === 'asc' ? ArrowUp : ArrowDown) : ArrowUpDown;
    return (
      <button
        type="button"
        onClick={() => toggleSort(key)}
        className={cn(
          'inline-flex items-center gap-1 whitespace-nowrap text-[11px] font-semibold uppercase tracking-[0.04em] transition-colors',
          active ? 'text-mist-50' : 'text-mist-400 hover:text-mist-100',
          align === 'right' && 'justify-end',
        )}
        title={`Ordenar por ${label}`}
      >
        {label}
        <Icon className={cn('h-3 w-3', active ? 'opacity-100' : 'opacity-40')} />
      </button>
    );
  };

  if (state.loading && !data) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-24" />
        <Skeleton className="h-96" />
      </div>
    );
  }
  if (state.error && !data) {
    return <ErrorBlock message={state.error} onRetry={state.reload} className="mt-6" />;
  }
  if (!data) return null;

  const channelColumns = data.providerColumns;
  const gridCols = 7 + channelColumns.length;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="label mb-1.5">Comparador de precios · canales/plazas de tu cartera</div>
          <h2 className="text-[22px] font-semibold tracking-[-0.01em] text-mist-50">Comparador de precios</h2>
          <p className="mt-1 max-w-3xl text-[12px] leading-relaxed text-mist-500">
            Precio promedio realizado por producto en cada estado/plaza a partir de los pedidos válidos del ERP. Permite
            detectar dispersión entre canales, productos sin rotación y oportunidades de precio.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Segmented
            value={String(dias)}
            onChange={(value) => {
              setDias(Number(value));
              setPage(1);
            }}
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
          label="Productos en catálogo"
          value={fmtInt(data.kpis.products)}
          sub={`${fmtInt(data.kpis.soldProducts)} con venta en el período`}
          icon={Package}
          tone="signal"
        />
        <StatCard
          label="Canales con venta"
          value={fmtInt(data.kpis.activeChannels)}
          sub={`${fmtInt(data.channels.length)} plazas/estados en cartera`}
          icon={Store}
          tone="violet"
        />
        <StatCard
          label="Alertas de precio"
          value={fmtInt(data.kpis.priceAlerts)}
          sub="Cambios ≥ umbral configurado (10%)"
          icon={AlertTriangle}
          tone={data.kpis.priceAlerts > 0 ? 'amber' : 'default'}
        />
        <StatCard
          label="Productos sin stock"
          value={fmtInt(data.kpis.stockoutProducts)}
          sub="Existencias disponibles iguales a 0"
          icon={DollarSign}
          tone={data.kpis.stockoutProducts > 0 ? 'neg' : 'default'}
        />
      </div>

      <Panel eyebrow="Filtros" title="Acota el comparador" icon={SlidersHorizontal}>
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-5">
          <label className="block xl:col-span-2">
            <span className="label mb-1.5 block !text-[10px]">Buscar producto, SKU o laboratorio</span>
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-mist-500" />
              <input
                type="search"
                value={q}
                onChange={(event) => {
                  setQ(event.target.value);
                  setPage(1);
                }}
                placeholder="Ej. Omeprazol, MED-005, Genfar…"
                className="input !pl-8"
              />
            </div>
          </label>
          <label className="block">
            <span className="label mb-1.5 block !text-[10px]">Categoría</span>
            <select value={categoria} onChange={(event) => setFilter(setCategoria, event.target.value)} className="input">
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
            <select value={laboratorio} onChange={(event) => setFilter(setLaboratorio, event.target.value)} className="input">
              <option value="">Todos</option>
              {data.filters.laboratorios.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="label mb-1.5 block !text-[10px]">Canal / plaza</span>
            <select value={canal} onChange={(event) => setFilter(setCanal, event.target.value)} className="input">
              <option value="">Todos (columnas por plaza)</option>
              {data.filters.canales.map((item) => (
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
            Mostrando {fmtInt(data.meta.total)} producto(s) · columnas: {channelColumns.map((column) => column.label).join(' · ') || '—'}
          </span>
          <div className="ml-auto flex items-center gap-2">
            <span className="text-[10.5px] text-mist-500">Filas por página</span>
            <select
              value={String(limit)}
              onChange={(event) => {
                setLimit(Number(event.target.value));
                setPage(1);
              }}
              className="input !w-auto !py-1 !text-[11px]"
            >
              <option value="10">10</option>
              <option value="25">25</option>
              <option value="50">50</option>
            </select>
          </div>
        </div>
      </Panel>

      <Panel
        eyebrow={`Período ${data.range.from} → ${data.range.to} · precios promedio ponderados por unidades`}
        title="Matriz de precios por producto y canal"
        icon={DollarSign}
        noPadding
      >
        {state.error && (
          <div className="border-b border-amber-400/30 bg-amber-400/[0.06] px-4 py-2 text-[11px] text-amber-200">
            No se pudo refrescar: {state.error}. Se muestran los últimos datos disponibles.
          </div>
        )}
        {data.rows.length === 0 ? (
          <EmptyState
            icon={Package}
            title="Sin productos para estos filtros"
            description="Prueba con otros filtros o amplía el rango de fechas."
          />
        ) : (
          <>
            <div className="max-h-[560px] overflow-auto">
              <table className="table-shell">
                <thead className="sticky top-0 z-10">
                  <tr>
                    <th>{sortHeader('Producto', 'producto')}</th>
                    <th>{sortHeader('Categoría', 'categoria')}</th>
                    <th>{sortHeader('Laboratorio', 'laboratorio')}</th>
                    <th className="text-right">{sortHeader('Lista', 'precio_lista', 'right')}</th>
                    <th className="text-right">{sortHeader('Promedio', 'precio_promedio', 'right')}</th>
                    {channelColumns.map((column) => (
                      <th key={column.key} className="text-right">
                        {sortHeader(column.label, `${COLUMNS_PREFIX}${column.key}`, 'right')}
                      </th>
                    ))}
                    <th className="text-right">{sortHeader('Dispersión', 'dispersion', 'right')}</th>
                    <th className="text-right">{sortHeader('Unidades', 'unidades', 'right')}</th>
                    <th className="text-right">{sortHeader('Ventas', 'ventas', 'right')}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.rows.map((row) => (
                    <tr key={row.sku}>
                      <td>
                        <div className="max-w-[260px] whitespace-normal text-[11.5px] font-medium leading-snug text-mist-100">
                          {row.producto}
                        </div>
                        <div className="mt-0.5 flex items-center gap-2 text-[10px] text-mist-500">
                          <span className="font-mono">{row.sku}</span>
                          <span>{row.presentacion}</span>
                        </div>
                      </td>
                      <td className="text-[11px] text-mist-300">{row.categoria}</td>
                      <td className="text-[11px] text-mist-300">{row.laboratorio}</td>
                      <td className="nums text-right font-mono text-[11px] text-mist-300">
                        {monitorUsd(row.precioLista)}
                      </td>
                      <td className="nums text-right font-mono text-[11px] text-mist-100">
                        {row.precioPromedio !== null ? monitorUsd(row.precioPromedio) : '—'}
                      </td>
                      {channelColumns.map((column) => {
                        const price = row.prices[column.key];
                        if (price === null || price === undefined) {
                          return (
                            <td key={column.key} className="nums text-right font-mono text-[11px] text-mist-600">
                              —
                            </td>
                          );
                        }
                        const cheapest = row.cheapestChannels.includes(column.key);
                        const priciest = row.priciestChannels.includes(column.key);
                        return (
                          <td
                            key={column.key}
                            className={cn(
                              'nums text-right font-mono text-[11px]',
                              cheapest && 'font-semibold text-emerald-300',
                              priciest && !cheapest && 'font-semibold text-rose-300',
                              !cheapest && !priciest && 'text-mist-300',
                            )}
                          >
                            {monitorUsd(price)}
                            {cheapest && (
                              <span className="ml-1 text-[9px] uppercase tracking-wide text-emerald-400/70">mín</span>
                            )}
                            {priciest && !cheapest && (
                              <span className="ml-1 text-[9px] uppercase tracking-wide text-rose-400/70">máx</span>
                            )}
                          </td>
                        );
                      })}
                      <td className="nums text-right font-mono text-[11px] text-mist-300">
                        {row.dispersionPct !== null ? monitorPct(row.dispersionPct) : '—'}
                      </td>
                      <td className="nums text-right font-mono text-[11px] text-mist-200">{fmtInt(row.unidades)}</td>
                      <td className="nums text-right font-mono text-[11px] text-mist-100">
                        {monitorUsd(row.ventasUsd, 0)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-4 py-3 text-[11px] text-mist-500">
              <span>
                <span className="nums font-mono text-mist-300">{fmtInt(data.meta.total)}</span> resultados · página{' '}
                <span className="nums font-mono text-mist-200">{data.meta.page}</span> de{' '}
                <span className="nums font-mono text-mist-200">{data.meta.pages}</span>
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  className="btn btn-xs"
                  disabled={data.meta.page <= 1}
                  onClick={() => setPage((prev) => Math.max(1, prev - 1))}
                >
                  Anterior
                </button>
                <span className="px-1 text-[10.5px] text-mist-500">
                  {fmtDec(data.range.days, 0)} días · precios en USD
                </span>
                <button
                  type="button"
                  className="btn btn-xs"
                  disabled={!data.meta.hasMore}
                  onClick={() => setPage((prev) => prev + 1)}
                >
                  Siguiente
                </button>
              </div>
            </div>
          </>
        )}
      </Panel>
    </div>
  );
}
