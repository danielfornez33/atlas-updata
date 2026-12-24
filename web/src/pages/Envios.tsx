import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  CalendarDays,
  Download,
  FileText,
  Hash,
  MapPin,
  Package,
  RefreshCw,
  Search,
  Truck,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import { useAsync } from '../lib/hooks';
import { useApp } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { guideStatusStyle } from '../lib/constants';
import { addDaysISO, cn, downloadCSV, errorMessage, fmtDate, fmtInt } from '../lib/format';
import type { EnvioListResponse, GuideDetail } from '../lib/types';
import {
  Badge,
  EmptyState,
  ErrorBlock,
  LoadingBlock,
  Panel,
  Skeleton,
} from '../components/ui';

const STATUS_OPTIONS = ['APROBADA', 'RECIBIDA', 'Abierta', 'Anulada'];

export default function EnviosPage() {
  const { ticker, toast } = useApp();
  const { can } = useAuth();
  const canExport = can('shipments.export');
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const nroParam = searchParams.get('nro') ?? '';
  const [nroInput, setNroInput] = useState(nroParam);
  const [desde, setDesde] = useState('');
  const [hasta, setHasta] = useState('');
  const [estatus, setEstatus] = useState('');
  const [limite, setLimite] = useState(50);
  const [offset, setOffset] = useState(0);
  const [datesReady, setDatesReady] = useState(false);

  const patch = (values: Record<string, string | null>) => {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        for (const [key, value] of Object.entries(values)) {
          if (value === null || value === '') next.delete(key);
          else next.set(key, value);
        }
        return next;
      },
      { replace: true },
    );
  };

  useEffect(() => {
    setNroInput(nroParam);
  }, [nroParam]);

  // Rango inicial: últimos 3 días con datos disponibles según el corte de la API
  useEffect(() => {
    if (datesReady) return;
    const maxDate = ticker?.resumen.fecha_max ? ticker.resumen.fecha_max.slice(0, 10) : new Date().toISOString().slice(0, 10);
    setHasta(maxDate);
    setDesde(addDaysISO(maxDate, -3));
    setDatesReady(true);
  }, [ticker, datesReady]);

  useEffect(() => {
    setOffset(0);
  }, [desde, hasta, estatus, limite]);

  const listState = useAsync<EnvioListResponse>(
    () => api.get<EnvioListResponse>('/envios', { desde, hasta, estatus: estatus || undefined, limite, offset }),
    [desde, hasta, estatus, limite, offset, datesReady],
  );
  const list = listState.data;

  const detailState = useAsync<GuideDetail | null>(
    () => (nroParam ? api.get<GuideDetail>(`/envios/${encodeURIComponent(nroParam)}`) : Promise.resolve(null)),
    [nroParam],
  );
  const detail = detailState.data;

  const submitSearch = () => {
    const clean = nroInput.trim();
    if (!clean) return;
    if (!/^\d+$/.test(clean)) {
      patch({ nro: null });
      return;
    }
    patch({ nro: clean });
  };

  const handleExport = async () => {
    if (!list?.items.length) return;
    const rows = list.items.slice(0, 200);
    try {
      const guard = await api.post<{ traceId: string }>('/security/export', { scope: 'shipments', rows: rows.length });
      downloadCSV(
        `updata-envios-${desde}_${hasta}.csv`,
        ['nro_envio', 'estatus', 'fecha_emision', 'fecha_vencimiento', 'cod_origen', 'origen', 'cod_destino', 'destino', 'bultos', 'renglones', 'unidades', 'documentos'],
        rows.map((g) => [
          g.nro_envio,
          g.estatus,
          g.fecha_emision,
          g.fecha_vencimiento,
          g.cod_origen,
          g.origen_nombre ?? '',
          g.cod_destino,
          g.destino_nombre ?? '',
          g.bultos,
          g.renglones,
          g.unidades,
          g.documentos,
        ]),
        guard.traceId,
      );
      toast(`Exportadas ${rows.length} filas · trazabilidad ${guard.traceId}`, 'success');
    } catch (error) {
      toast(errorMessage(error), 'error');
    }
  };

  return (
    <div className="animate-fade-up space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="label mb-1.5">Operación · Trazabilidad</div>
          <h1 className="text-[24px] font-semibold tracking-[-0.01em] text-mist-50 lg:text-[27px]">Explorador de envíos</h1>
          <p className="mt-1 max-w-2xl text-[12.5px] leading-relaxed text-mist-500">
            Consulta el detalle completo de un envío por número o explora los envíos emitidos en un rango de fechas. El
            explorador solo muestra flujos entre actores comerciales autorizados: farmacias, droguerías, clínicas, consultorios
            populares, casas naturistas, boticas, almacenes, distribuidores, operadores logísticos y similares.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="chip">
            <Hash className="h-3 w-3 text-signal" />
            <span className="nums font-mono text-mist-200">{ticker ? fmtInt(ticker.resumen.envios) : '—'}</span> envíos históricos
          </span>
          {canExport && (
            <button type="button" className="btn btn-sm" onClick={() => void handleExport()} disabled={!list?.items.length} title="Máximo 200 filas por exportación">
              <Download className="h-3.5 w-3.5" /> Exportar página
            </button>
          )}
        </div>
      </div>

      <Panel bodyClassName="p-3.5">
        <div className="grid gap-3 lg:grid-cols-12 lg:items-end">
          <div className="lg:col-span-4">
            <div className="label mb-2">Buscar envío por número</div>
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Hash className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-mist-500" />
                <input
                  className="input !pl-8 font-mono"
                  placeholder="Ej.: 44985796"
                  value={nroInput}
                  inputMode="numeric"
                  onChange={(event) => setNroInput(event.target.value.replace(/[^\d]/g, ''))}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') submitSearch();
                  }}
                  aria-label="Número de envío"
                />
              </div>
              <button type="button" className="btn btn-primary" onClick={submitSearch} disabled={!nroInput.trim()}>
                <Search className="h-3.5 w-3.5" /> Ver envío
              </button>
            </div>
          </div>
          <div className="lg:col-span-2">
            <div className="label mb-2">Desde</div>
            <div className="relative">
              <CalendarDays className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-mist-500" />
              <input type="date" className="input !pl-8 font-mono text-[11.5px]" value={desde} onChange={(event) => setDesde(event.target.value)} aria-label="Fecha desde" />
            </div>
          </div>
          <div className="lg:col-span-2">
            <div className="label mb-2">Hasta</div>
            <div className="relative">
              <CalendarDays className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-mist-500" />
              <input type="date" className="input !pl-8 font-mono text-[11.5px]" value={hasta} onChange={(event) => setHasta(event.target.value)} aria-label="Fecha hasta" />
            </div>
          </div>
          <div className="lg:col-span-2">
            <div className="label mb-2">Estatus</div>
            <select className="input" value={estatus} onChange={(event) => setEstatus(event.target.value)} aria-label="Filtrar por estatus">
              <option value="">Todos</option>
              {STATUS_OPTIONS.map((status) => (
                <option key={status} value={status}>
                  {status}
                </option>
              ))}
            </select>
          </div>
          <div className="lg:col-span-2">
            <div className="label mb-2">Filas por página</div>
            <select className="input" value={limite} onChange={(event) => setLimite(Number(event.target.value))} aria-label="Filas por página">
              <option value={25}>25</option>
              <option value={50}>50</option>
              <option value={100}>100</option>
            </select>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-line pt-3 text-[11px] text-mist-500">
          <span>
            Rango consultado: <span className="font-mono text-mist-300">{desde || '—'} → {hasta || '—'}</span>
            {estatus ? ` · estatus ${estatus}` : ' · todos los estatus'}
          </span>
          {list && (
            <span className="ml-auto font-mono text-[10px] uppercase tracking-[0.12em] text-mist-600">
              {list.count} envío(s) en esta página · offset {fmtInt(list.offset)}
            </span>
          )}
        </div>
      </Panel>

      <div className={cn('grid gap-4', nroParam ? 'xl:grid-cols-[minmax(0,1fr)_440px]' : '')}>
        <Panel className="order-2 xl:order-1" noPadding eyebrow="Explorador por rango de fechas" title="Envíos emitidos" icon={FileText}>
          {listState.loading && !list ? (
            <div className="space-y-2 p-4">
              {[0, 1, 2, 3, 4, 5, 6].map((i) => (
                <Skeleton key={i} className="h-11" />
              ))}
            </div>
          ) : listState.error && !list ? (
            <ErrorBlock message={listState.error} onRetry={listState.reload} className="m-4" />
          ) : !list || list.items.length === 0 ? (
            <EmptyState
              icon={FileText}
              title="Sin envíos en el rango consultado"
              description="Ajusta las fechas, cambia el estatus o recuerda que el rango disponible depende del corte de datos de la API."
            />
          ) : (
            <>
              <div className={cn('overflow-x-auto transition-opacity', listState.loading && 'opacity-60')}>
                <table className="table-shell">
                  <thead>
                    <tr>
                      <th>Envío</th>
                      <th>Emisión</th>
                      <th>Estatus</th>
                      <th className="hidden lg:table-cell">Origen</th>
                      <th className="hidden lg:table-cell">Destino</th>
                      <th className="text-right">Unidades</th>
                      <th className="hidden text-right sm:table-cell">Renglones</th>
                      <th className="hidden text-right sm:table-cell">Bultos</th>
                    </tr>
                  </thead>
                  <tbody>
                    {list.items.map((guide) => {
                      const selected = nroParam === String(guide.nro_envio);
                      return (
                        <tr
                          key={guide.nro_envio}
                          className={cn('cursor-pointer', selected && 'bg-signal/[0.07]')}
                          onClick={() => patch({ nro: String(guide.nro_envio) })}
                        >
                          <td>
                            <div className="flex items-center gap-2">
                              <span className={cn('nums font-mono text-[11.5px] font-medium', selected ? 'text-signal-bright' : 'text-mist-100')}>
                                #{guide.nro_envio}
                              </span>
                              {selected && <span className="h-1.5 w-1.5 rounded-full bg-signal" />}
                            </div>
                          </td>
                          <td className="whitespace-nowrap font-mono text-[10.5px] text-mist-400">{fmtDate(guide.fecha_emision, true)}</td>
                          <td>
                            <Badge className={guideStatusStyle(guide.estatus)}>{guide.estatus}</Badge>
                          </td>
                          <td className="hidden max-w-[200px] lg:table-cell">
                            <div className="truncate text-[11.5px] text-mist-200">{guide.origen_nombre ?? '—'}</div>
                            <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[9.5px] text-mist-500">
                              <span className="font-mono">#{guide.cod_origen}</span>
                              {guide.origen_tipo && <span className="rounded border border-line bg-abyss-900 px-1 py-0.5">{guide.origen_tipo}</span>}
                            </div>
                          </td>
                          <td className="hidden max-w-[200px] lg:table-cell">
                            <div className="truncate text-[11.5px] text-mist-200">{guide.destino_nombre ?? '—'}</div>
                            <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[9.5px] text-mist-500">
                              <span className="font-mono">#{guide.cod_destino}</span>
                              {guide.destino_tipo && <span className="rounded border border-line bg-abyss-900 px-1 py-0.5">{guide.destino_tipo}</span>}
                            </div>
                          </td>
                          <td className="nums text-right font-mono text-[11.5px] text-mist-100">{fmtInt(guide.unidades)}</td>
                          <td className="nums hidden text-right font-mono text-[11px] text-mist-400 sm:table-cell">{fmtInt(guide.renglones)}</td>
                          <td className="nums hidden text-right font-mono text-[11px] text-mist-400 sm:table-cell">{fmtInt(guide.bultos)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <div className="flex items-center justify-between gap-3 border-t border-line px-4 py-3">
                <span className="text-[11px] text-mist-500">
                  Página desde el envío n.º <span className="nums font-mono text-mist-300">{list.items[0]?.nro_envio}</span>
                </span>
                <div className="flex items-center gap-1.5">
                  <button type="button" className="btn btn-xs" disabled={offset === 0 || listState.loading} onClick={() => setOffset(Math.max(0, offset - limite))}>
                    <ArrowLeft className="h-3.5 w-3.5" /> Anteriores
                  </button>
                  <button type="button" className="btn btn-xs" disabled={!list.hasMore || listState.loading} onClick={() => setOffset(offset + limite)}>
                    Siguientes <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </>
          )}
          {listState.error && list && (
            <div className="border-t border-line px-4 py-2 text-[11px] text-amber-soft">Error al actualizar: {listState.error}</div>
          )}
        </Panel>

        {nroParam && (
          <div className="order-1 xl:order-2">
            <Panel
              className="xl:sticky xl:top-0"
              eyebrow="Ficha de trazabilidad"
              title={`Envío #${nroParam}`}
              icon={Package}
              actions={
                <button type="button" className="btn btn-xs btn-ghost" onClick={() => patch({ nro: null })} title="Cerrar detalle">
                  <X className="h-4 w-4" />
                </button>
              }
            >
              {detailState.loading && !detail ? (
                <LoadingBlock label="Cargando detalle del envío" />
              ) : detailState.error && !detail ? (
                <EmptyState
                  icon={FileText}
                  title="Envío no encontrada"
                  description={`No existe un envío con el número ${nroParam} o no está disponible en la analítica. Verifica el número e inténtalo de nuevo.`}
                />
              ) : !detail ? (
                <EmptyState icon={FileText} title="Sin detalle" />
              ) : (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge className={guideStatusStyle(detail.envio.estatus)}>{detail.envio.estatus}</Badge>
                    <span className="font-mono text-[10.5px] text-mist-500">
                      Emitida {fmtDate(detail.envio.fecha_emision, true)}
                    </span>
                  </div>

                  <div className="grid grid-cols-3 gap-2.5">
                    <div className="rounded-lg border border-line bg-abyss-925/60 px-3 py-2.5">
                      <div className="label mb-1">Unidades</div>
                      <div className="nums font-mono text-[17px] font-semibold text-mist-50">{fmtInt(detail.envio.unidades)}</div>
                    </div>
                    <div className="rounded-lg border border-line bg-abyss-925/60 px-3 py-2.5">
                      <div className="label mb-1">Renglones</div>
                      <div className="nums font-mono text-[17px] font-semibold text-mist-50">{fmtInt(detail.envio.renglones)}</div>
                    </div>
                    <div className="rounded-lg border border-line bg-abyss-925/60 px-3 py-2.5">
                      <div className="label mb-1">Bultos</div>
                      <div className="nums font-mono text-[17px] font-semibold text-mist-50">{fmtInt(detail.envio.bultos)}</div>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5 text-[11.5px]">
                    <div className="rounded-lg border border-line bg-abyss-925/50 px-3 py-2.5">
                      <div className="label mb-1">Vencimiento</div>
                      <div className="font-mono text-[11px] text-mist-200">{fmtDate(detail.envio.fecha_vencimiento, true)}</div>
                    </div>
                    <div className="rounded-lg border border-line bg-abyss-925/50 px-3 py-2.5">
                      <div className="label mb-1">Códigos</div>
                      <div className="font-mono text-[11px] text-mist-200">
                        {detail.envio.cod_origen} → {detail.envio.cod_destino}
                      </div>
                    </div>
                  </div>

                  <div className="rounded-lg border border-line bg-abyss-925/50 px-3 py-2.5">
                    <div className="label mb-1">Documentos / referencia</div>
                    <div className="break-words font-mono text-[10.5px] leading-relaxed text-mist-300">
                      {detail.envio.documentos || 'Sin documentos registrados'}
                    </div>
                  </div>

                  {/* Origen y destino */}
                  <div className="space-y-2">
                    {[
                      { label: 'Origen (proveedor)', entity: detail.origen, icon: Truck, color: 'text-amber' },
                      { label: 'Destino (comprador)', entity: detail.destino, icon: MapPin, color: 'text-signal' },
                    ].map(({ label, entity, icon: Icon, color }) => (
                      <button
                        key={label}
                        type="button"
                        onClick={() => navigate(`/empresas/${entity.cod_entidad}`)}
                        className="group flex w-full items-start gap-3 rounded-lg border border-line bg-abyss-925/60 p-3 text-left transition-colors hover:border-line-strong hover:bg-abyss-800"
                      >
                        <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-line bg-abyss-900">
                          <Icon className={cn('h-4 w-4', color)} strokeWidth={1.8} />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="label block !text-[9px]">{label}</span>
                          <span className="mt-1 block text-[12.5px] font-medium leading-snug text-mist-100 group-hover:text-signal-bright">
                            {entity.razon_social}
                          </span>
                          <span className="mt-0.5 block text-[10.5px] text-mist-500">
                            #{entity.cod_entidad} · {entity.tipo ?? 'Sin tipo'}
                            {entity.estado || entity.ciudad ? ` · ${entity.estado}${entity.ciudad ? ` / ${entity.ciudad}` : ''}` : ''}
                          </span>
                          {entity.rif && <span className="mt-0.5 block font-mono text-[10px] text-mist-500">RIF {entity.rif}</span>}
                        </span>
                        <ArrowUpRight className="mt-1 h-3.5 w-3.5 shrink-0 text-mist-600 group-hover:text-signal" />
                      </button>
                    ))}
                  </div>

                  {/* Productos */}
                  <div>
                    <div className="mb-2 flex items-center justify-between">
                      <div className="label label-bright">Productos ({detail.productos.length})</div>
                      <span className="font-mono text-[9.5px] uppercase tracking-wider text-mist-600">Lote · cantidad</span>
                    </div>
                    <div className="max-h-[300px] overflow-auto rounded-lg border border-line">
                      <table className="table-shell">
                        <thead>
                          <tr>
                            <th>Producto</th>
                            <th>Lote</th>
                            <th className="text-right">Cant.</th>
                          </tr>
                        </thead>
                        <tbody>
                          {detail.productos.map((product, index) => (
                            <tr key={`${product.producto}-${product.lote}-${index}`}>
                              <td className="max-w-[220px]">
                                <div className="line-clamp-2 text-[11.5px] leading-snug text-mist-100">{product.producto}</div>
                              </td>
                              <td className="whitespace-nowrap font-mono text-[10px] text-mist-400">{product.lote || '—'}</td>
                              <td className="nums text-right font-mono text-[11.5px] text-mist-100">{fmtInt(product.cantidad)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}
            </Panel>
          </div>
        )}
      </div>

      <div className="flex items-start gap-2 px-1 text-[10.5px] leading-relaxed text-mist-500">
        <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0 text-amber" />
        <span>
          Envíos ordenados por emisión descendente. Los datos de detalle (producto, lote, cantidad) provienen de la analítica de mercado y
          representan movimientos observados; no constituyen inventario ni facturación. Esta vista usa el BFF local: la clave
          de la API nunca se expone en el navegador.
        </span>
      </div>
    </div>
  );
}
