import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowUpRight,
  Building2,
  ChevronDown,
  Download,
  FilterX,
  GitCompareArrows,
  ListPlus,
  LockKeyhole,
  MapPin,
  RefreshCw,
  Search,
  Star,
  Users,
} from 'lucide-react';
import { api } from '../lib/api';
import { useAsync, useDebounced } from '../lib/hooks';
import { useApp } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { useCredits } from '../context/CreditsContext';
import { cn, downloadCSV, errorMessage, fmtCompact, fmtDate, fmtInt } from '../lib/format';
import { PREMIUM_LABELS, costMultiplierFor, packCostFor } from '../lib/credits';
import type { CatalogFacets, CatalogSearchResult, EntitySummary, RevealResult } from '../lib/types';
import {
  Badge,
  EmptyState,
  ErrorBlock,
  Pagination,
  Panel,
  Skeleton,
  Spinner,
} from '../components/ui';

type SortOption = 'name' | 'name_desc' | 'cod';

export default function DirectorioPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const { workspace, addWatch, removeWatch, addCompare, removeCompare, compare, openAddToList, toast } = useApp();
  const { can } = useAuth();
  const { wallet, reveal } = useCredits();
  const [revealingCode, setRevealingCode] = useState<string | null>(null);
  const canExport = can('directory.export');
  const canContacts = can('contacts.view');
  const canList = can('crm.manage');
  const canWatch = can('alerts.manage');
  const canCompare = can('compare.view');
  const canBulk = canList || canWatch || canCompare;

  const qParam = searchParams.get('q') ?? '';
  const tipo = searchParams.get('tipo') ?? '';
  const estado = searchParams.get('estado') ?? '';
  const page = Math.max(1, Number(searchParams.get('page')) || 1);
  const sort = (searchParams.get('sort') as SortOption) || 'name';

  const [qInput, setQInput] = useState(qParam);
  const [pageSize, setPageSize] = useState(25);
  const [selected, setSelected] = useState<Record<string, EntitySummary>>({});
  const debouncedQ = useDebounced(qInput, 350);

  // Sincroniza cambios externos del parámetro q (p. ej. desde el command palette)
  useEffect(() => {
    setQInput((prev) => (prev === qParam ? prev : qParam));
  }, [qParam]);

  const patchParams = (patch: Record<string, string | null>) => {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        for (const [key, value] of Object.entries(patch)) {
          if (value === null || value === '') next.delete(key);
          else next.set(key, value);
        }
        return next;
      },
      { replace: true },
    );
  };

  useEffect(() => {
    if (debouncedQ === qParam) return;
    patchParams({ q: debouncedQ || null, page: null });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debouncedQ]);

  const facetsState = useAsync<CatalogFacets>(() => api.get<CatalogFacets>('/catalog/facets', { segmento: 'comercial' }), []);
  const searchState = useAsync<CatalogSearchResult>(
    () =>
      api.get<CatalogSearchResult>('/catalog/entities', {
        q: qParam,
        tipo: tipo || undefined,
        estado: estado || undefined,
        segmento: 'comercial',
        page,
        pageSize,
        sort,
      }),
    [qParam, tipo, estado, page, pageSize, sort],
    { keepPrevious: true },
  );

  const data = searchState.data;
  const facets = facetsState.data;
  const watchedCodes = useMemo(() => new Set((workspace?.watchlist ?? []).map((w) => w.cod_entidad)), [workspace]);
  const compareSet = useMemo(() => new Set(compare), [compare]);
  const selectedCodes = Object.keys(selected);
  const hasFilters = Boolean(qParam || tipo || estado);

  const toggleSelected = (entity: EntitySummary) => {
    setSelected((prev) => {
      const next = { ...prev };
      if (next[entity.cod_entidad]) delete next[entity.cod_entidad];
      else next[entity.cod_entidad] = entity;
      return next;
    });
  };

  const togglePageSelection = () => {
    if (!data) return;
    const allSelected = data.items.length > 0 && data.items.every((item) => selected[item.cod_entidad]);
    setSelected((prev) => {
      const next = { ...prev };
      for (const item of data.items) {
        if (allSelected) delete next[item.cod_entidad];
        else next[item.cod_entidad] = item;
      }
      return next;
    });
  };

  const handleWatch = async (entity: EntitySummary) => {
    if (watchedCodes.has(entity.cod_entidad)) await removeWatch(entity.cod_entidad);
    else await addWatch([entity.cod_entidad]);
  };

  const handleBulkWatch = async () => {
    await addWatch(selectedCodes);
    setSelected({});
  };

  const handleBulkCompare = () => {
    addCompare(selectedCodes);
    setSelected({});
  };

  const handleExport = async () => {
    if (!data?.items.length) return;
    const rows = data.items.slice(0, 100);
    try {
      const guard = await api.post<{ traceId: string }>('/security/export', { scope: 'directory', rows: rows.length });
      downloadCSV(
        `updata-directorio-pagina-${data.page}.csv`,
        ['cod_entidad', 'razon_social', 'rif', 'tipo', 'estado', 'ciudad', 'direccion', 'contacto', 'email', 'telefonos'],
        rows.map((e) => [
          e.cod_entidad,
          e.razon_social,
          e.rif ?? '',
          e.tipo ?? '',
          e.estado,
          e.ciudad,
          e.direccion ?? '',
          e.contacto ?? '',
          e.email ?? '',
          e.telefonos ?? '',
        ]),
        guard.traceId,
      );
      toast(`Exportadas ${rows.length} empresas · trazabilidad ${guard.traceId}`, 'success');
    } catch (error) {
      toast(errorMessage(error), 'error');
    }
  };

  const handleRevealContact = async (entity: EntitySummary) => {
    setRevealingCode(entity.cod_entidad);
    try {
      const result = await reveal(entity.cod_entidad, 'pack');
      searchState.setData((prev) =>
        prev
          ? {
              ...prev,
              items: prev.items.map((item) =>
                item.cod_entidad === entity.cod_entidad ? applyReveal(item, result) : item,
              ),
            }
          : prev,
      );
      toast(
        result.charged > 0
          ? `Datos revelados · −${result.charged} crédito(s)`
          : 'Los datos ya estaban desbloqueados en tu cuenta',
        'success',
      );
    } catch (error) {
      toast(errorMessage(error), 'error');
    } finally {
      setRevealingCode(null);
    }
  };

  const clearFilters = () => {
    setQInput('');
    setSearchParams(new URLSearchParams(), { replace: true });
  };

  const allPageSelected = Boolean(data?.items.length) && data!.items.every((item) => selected[item.cod_entidad]);

  return (
    <div className="animate-fade-up space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="label mb-1.5">Inteligencia · Catálogo maestro</div>
          <h1 className="text-[24px] font-semibold tracking-[-0.01em] text-mist-50 lg:text-[27px]">Directorio de empresas</h1>
          <p className="mt-1 max-w-2xl text-[12.5px] leading-relaxed text-mist-500">
            Explora el universo comercial: farmacias, droguerías, clínicas, consultorios populares, casas naturistas,
            boticas, almacenes, distribuidores, operadores logísticos y demás actores autorizados. Busca por nombre, RIF o
            código, revisa si la entidad está activa y enriquece cada cuenta con analítica de actividad.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {facets && (
            <span className="chip">
              <Users className="h-3 w-3 text-signal" />
              <span className="nums font-mono text-mist-200">{fmtInt(facets.total)}</span> empresas indexadas
            </span>
          )}
          {canExport && (
            <button type="button" className="btn btn-sm" onClick={() => void handleExport()} disabled={!data?.items.length}>
              <Download className="h-3.5 w-3.5" /> Exportar página
            </button>
          )}
        </div>
      </div>

      <Panel bodyClassName="p-3.5">
        <div className="grid gap-2.5 lg:grid-cols-12">
          <div className="relative lg:col-span-5">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-mist-500" />
            <input
              className="input !pl-9"
              placeholder="Buscar por razón social, RIF o código de entidad…"
              value={qInput}
              onChange={(event) => setQInput(event.target.value)}
              aria-label="Buscar empresas"
            />
          </div>
          <div className="relative lg:col-span-3">
            <select
              className="input"
              value={tipo}
              onChange={(event) => patchParams({ tipo: event.target.value || null, page: null })}
              aria-label="Filtrar por tipo de entidad"
            >
              <option value="">Todos los tipos ({facets?.tipos.length ?? '—'})</option>
              {facets?.tipos.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.value} ({fmtInt(item.count)})
                </option>
              ))}
            </select>
          </div>
          <div className="relative lg:col-span-2">
            <select
              className="input"
              value={estado}
              onChange={(event) => patchParams({ estado: event.target.value || null, page: null })}
              aria-label="Filtrar por estado"
            >
              <option value="">Todos los estados</option>
              {facets?.estados.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.value} ({fmtInt(item.count)})
                </option>
              ))}
            </select>
          </div>
          <div className="relative lg:col-span-2">
            <select
              className="input"
              value={sort}
              onChange={(event) => patchParams({ sort: event.target.value === 'name' ? null : event.target.value, page: null })}
              aria-label="Ordenar resultados"
            >
              <option value="name">Nombre A–Z</option>
              <option value="name_desc">Nombre Z–A</option>
              <option value="cod">Código de entidad</option>
            </select>
          </div>
        </div>

        <div className="mt-2.5 flex flex-wrap items-center gap-2 text-[11.5px] text-mist-500">
          <span>
            {searchState.loading ? (
              <span className="inline-flex items-center gap-1.5">
                <Spinner className="h-3 w-3" /> Buscando…
              </span>
            ) : data ? (
              <>
                <span className="nums font-mono text-mist-200">{fmtInt(data.total)}</span> empresas
                {hasFilters ? ' coinciden con los filtros' : ' en el catálogo'}
                <span className="ml-2 text-mist-600">· {data.tookMs} ms</span>
              </>
            ) : (
              '—'
            )}
          </span>
          {hasFilters && (
            <button type="button" className="btn btn-xs btn-ghost" onClick={clearFilters}>
              <FilterX className="h-3 w-3" /> Limpiar filtros
            </button>
          )}
          {facets?.staleWarning && (
            <span className="ml-auto text-amber-soft">Catálogo en caché local: {facets.staleWarning}</span>
          )}
          {facets && !facets.staleWarning && (
            <span className="ml-auto font-mono text-[10px] uppercase tracking-[0.12em] text-mist-600">
              Catálogo sincronizado {fmtDate(facets.fetchedAt, true)}
            </span>
          )}
        </div>
      </Panel>

      {/* Barra de acciones masivas */}
      {selectedCodes.length > 0 && (
        <div className="animate-fade-up sticky top-0 z-20 flex flex-wrap items-center gap-2.5 rounded-lg border border-signal/35 bg-abyss-850/95 px-3.5 py-2.5 shadow-[var(--shadow-flyout)] backdrop-blur">
          <span className="text-[12.5px] text-mist-100">
            <span className="nums font-mono text-signal-bright">{selectedCodes.length}</span> seleccionada(s)
          </span>
          <span className="h-4 w-px bg-line-strong" />
          {canList && (
            <button type="button" className="btn btn-xs" onClick={() => openAddToList(selectedCodes)}>
              <ListPlus className="h-3.5 w-3.5" /> Añadir a lista
            </button>
          )}
          {canWatch && (
            <button type="button" className="btn btn-xs" onClick={() => void handleBulkWatch()}>
              <Star className="h-3.5 w-3.5" /> Watchlist
            </button>
          )}
          {canCompare && (
            <button type="button" className="btn btn-xs" onClick={handleBulkCompare}>
              <GitCompareArrows className="h-3.5 w-3.5" /> Comparar
            </button>
          )}
          <button type="button" className="btn btn-xs btn-ghost ml-auto" onClick={() => setSelected({})}>
            Limpiar selección
          </button>
        </div>
      )}

      <Panel noPadding>
        {searchState.error && !data ? (
          <ErrorBlock message={searchState.error} onRetry={searchState.reload} className="m-4" />
        ) : searchState.loading && !data ? (
          <div className="space-y-2 p-4">
            {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
              <Skeleton key={i} className="h-12" />
            ))}
          </div>
        ) : !data || data.items.length === 0 ? (
          <EmptyState
            icon={Building2}
            title="No encontramos empresas con esos criterios"
            description="Prueba con otro término de búsqueda, quita filtros o revisa la ortografía del nombre o RIF."
            action={
              hasFilters ? (
                <button type="button" className="btn btn-sm" onClick={clearFilters}>
                  <FilterX className="h-3.5 w-3.5" /> Limpiar filtros
                </button>
              ) : undefined
            }
          />
        ) : (
          <>
            <div className={cn('overflow-x-auto transition-opacity', searchState.loading && 'opacity-60')}>
              <table className="table-shell">
                <thead>
                  <tr>
                    <th className="w-9 !px-3">
                      {canBulk && (
                        <input
                          type="checkbox"
                          aria-label="Seleccionar página"
                          className="h-3.5 w-3.5 cursor-pointer"
                          checked={allPageSelected}
                          onChange={togglePageSelection}
                        />
                      )}
                    </th>
                    <th>Empresa</th>
                    <th className="hidden lg:table-cell">Ubicación</th>
                    <th className="hidden xl:table-cell">Contacto</th>
                    <th className="hidden 2xl:table-cell">Teléfono</th>
                    <th className="w-[148px] text-right">Acciones</th>
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((entity) => {
                    const isSelected = Boolean(selected[entity.cod_entidad]);
                    const isWatched = watchedCodes.has(entity.cod_entidad);
                    const inCompare = compareSet.has(entity.cod_entidad);
                    const costMultiplier = costMultiplierFor(entity.tipo, wallet?.costMultipliers);
                    return (
                      <tr
                        key={entity.cod_entidad}
                        className={cn('cursor-pointer', isSelected && 'bg-signal/[0.045]')}
                        onClick={() => navigate(`/empresas/${entity.cod_entidad}`)}
                      >
                        <td className="!px-3" onClick={(event) => event.stopPropagation()}>
                          {canBulk && (
                            <input
                              type="checkbox"
                              aria-label={`Seleccionar ${entity.razon_social}`}
                              className="h-3.5 w-3.5 cursor-pointer"
                              checked={isSelected}
                              onChange={() => toggleSelected(entity)}
                            />
                          )}
                        </td>
                        <td className="max-w-[380px]">
                          <div className="flex items-start gap-2.5">
                            <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-line bg-abyss-925">
                              <Building2 className="h-3.5 w-3.5 text-signal/80" strokeWidth={1.8} />
                            </span>
                            <div className="min-w-0">
                              <div className="truncate text-[12.5px] font-medium text-mist-50">{entity.razon_social}</div>
                              <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1">
                                <span className="font-mono text-[10px] text-mist-500">#{entity.cod_entidad}</span>
                                {entity.rif && <span className="font-mono text-[10px] text-mist-500">· {entity.rif}</span>}
                                {entity.tipo && (
                                  <span className="rounded border border-line bg-abyss-900 px-1.5 py-0.5 text-[9.5px] text-mist-400">
                                    {entity.tipo}
                                  </span>
                                )}
                                {costMultiplier > 1 && (
                                  <span
                                    className="rounded border border-amber-400/40 bg-amber-400/10 px-1.5 py-0.5 text-[9.5px] font-medium text-amber-300"
                                    title={`Los datos de contacto de visitadores médicos cuestan ×${costMultiplier} créditos`}
                                  >
                                    Datos ×{costMultiplier}
                                  </span>
                                )}
                                {entity.activa_recepcion === true && (
                                  <span
                                    className="inline-flex items-center gap-1 rounded border border-emerald-400/40 bg-emerald-400/10 px-1.5 py-0.5 text-[9.5px] font-medium text-emerald-300"
                                    title={`Activa: recibió envíos en los últimos ${entity.actividad_regla_dias ?? 45} días${
                                      entity.ultima_recepcion ? ` (último mes con recepción: ${entity.ultima_recepcion})` : ''
                                    }`}
                                  >
                                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" /> Activa
                                  </span>
                                )}
                                {entity.activa_recepcion === false && (
                                  <span
                                    className="inline-flex items-center gap-1 rounded border border-rose-400/35 bg-rose-400/10 px-1.5 py-0.5 text-[9.5px] font-medium text-rose-300"
                                    title={
                                      entity.ultima_recepcion
                                        ? `Inactiva: sin recepción en los últimos ${entity.actividad_regla_dias ?? 45} días (última recepción: ${entity.ultima_recepcion})`
                                        : `Inactiva: sin recepción de envíos en los últimos ${entity.actividad_regla_dias ?? 45} días`
                                    }
                                  >
                                    <span className="h-1.5 w-1.5 rounded-full bg-rose-400" /> Inactiva
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="hidden lg:table-cell">
                          {entity.estado || entity.ciudad ? (
                            <div className="flex items-start gap-1.5">
                              <MapPin className="mt-0.5 h-3 w-3 shrink-0 text-mist-600" />
                              <div>
                                <div className="text-[12px] text-mist-200">{entity.estado || '—'}</div>
                                {entity.ciudad && <div className="text-[10.5px] text-mist-500">{entity.ciudad}</div>}
                              </div>
                            </div>
                          ) : (
                            <span className="text-mist-600">—</span>
                          )}
                        </td>
                        <td className="hidden max-w-[240px] xl:table-cell" onClick={(event) => event.stopPropagation()}>
                          {!canContacts ? (
                            <span className="inline-flex items-center gap-1.5 text-[11px] text-mist-500">
                              <LockKeyhole className="h-3 w-3" /> Restringido
                            </span>
                          ) : (
                            (() => {
                              const locked = entity.locked_fields ?? [];
                              const hasUnlocked = Boolean(entity.contacto || entity.email);
                              if (!hasUnlocked && locked.length === 0) {
                                return <span className="text-mist-600">Sin contacto</span>;
                              }
                              return (
                                <div className="space-y-1">
                                  {entity.contacto && <div className="truncate text-[12px] text-mist-200">{entity.contacto}</div>}
                                  {entity.email && <div className="truncate text-[10.5px] text-mist-500">{entity.email}</div>}
                                  {locked.length > 0 && (
                                    <button
                                      type="button"
                                      className="btn btn-xs !min-h-[22px] !px-2 text-[10.5px]"
                                      disabled={revealingCode === entity.cod_entidad}
                                      title={`Revelar: ${locked
                                        .map((field) => PREMIUM_LABELS[field as keyof typeof PREMIUM_LABELS] ?? field)
                                        .join(', ')}${costMultiplier > 1 ? ` · tarifa ×${costMultiplier} para visitadores médicos` : ''}`}
                                      onClick={() => void handleRevealContact(entity)}
                                    >
                                      {revealingCode === entity.cod_entidad ? (
                                        <Spinner className="h-3 w-3" />
                                      ) : (
                                        <LockKeyhole className="h-3 w-3" />
                                      )}
                                      Revelar · {packCostFor(wallet?.costs, locked, costMultiplier)} créd.
                                    </button>
                                  )}
                                </div>
                              );
                            })()
                          )}
                        </td>
                        <td className="nums hidden font-mono text-[11px] text-mist-400 2xl:table-cell">
                          {!canContacts
                            ? 'Restringido'
                            : entity.telefonos
                              ? entity.telefonos.split(' ').slice(0, 2).join(' ')
                              : entity.locked_fields?.includes('telefonos')
                                ? 'Oculto · revelar'
                                : '—'}
                        </td>
                        <td onClick={(event) => event.stopPropagation()}>
                          <div className="flex items-center justify-end gap-0.5">
                            {canWatch && (
                              <button
                                type="button"
                                className={cn('btn btn-xs btn-ghost !px-1.5', isWatched && 'text-amber')}
                                title={isWatched ? 'Quitar de la watchlist' : 'Añadir a la watchlist'}
                                onClick={() => void handleWatch(entity)}
                              >
                                <Star className={cn('h-3.5 w-3.5', isWatched && 'fill-amber')} />
                              </button>
                            )}
                            {canCompare && (
                              <button
                                type="button"
                                className={cn('btn btn-xs btn-ghost !px-1.5', inCompare && 'text-signal-bright')}
                                title={inCompare ? 'Quitar del comparador' : 'Añadir al comparador'}
                                onClick={() => {
                                  if (inCompare) removeCompare(entity.cod_entidad);
                                  else addCompare([entity.cod_entidad]);
                                }}
                              >
                                <GitCompareArrows className="h-3.5 w-3.5" />
                              </button>
                            )}
                            {canList && (
                              <button
                                type="button"
                                className="btn btn-xs btn-ghost !px-1.5"
                                title="Añadir a una lista"
                                onClick={() => openAddToList([entity.cod_entidad], entity.razon_social)}
                              >
                                <ListPlus className="h-3.5 w-3.5" />
                              </button>
                            )}
                            <button
                              type="button"
                              className="btn btn-xs btn-ghost !px-1.5"
                              title="Abrir ficha 360"
                              onClick={() => navigate(`/empresas/${entity.cod_entidad}`)}
                            >
                              <ArrowUpRight className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-4 py-2 text-[11px] text-mist-500">
              <span>
                Selecciona filas para añadir a listas, watchlist o comparador ·{' '}
                <span className="nums font-mono text-mist-400">{fmtCompact(data.total)}</span> resultados totales
              </span>
              <label className="flex items-center gap-2">
                Filas por página
                <select
                  className="rounded-md border border-line bg-abyss-925 px-2 py-1 font-mono text-[11px] text-mist-200 outline-none focus:border-signal/50"
                  value={pageSize}
                  onChange={(event) => {
                    setPageSize(Number(event.target.value));
                    patchParams({ page: null });
                  }}
                >
                  <option value={25}>25</option>
                  <option value={50}>50</option>
                  <option value={100}>100</option>
                </select>
              </label>
            </div>
            <Pagination page={data.page} pages={data.pages} total={data.total} pageSize={data.pageSize} onPage={(p) => patchParams({ page: p <= 1 ? null : String(p) })} />
          </>
        )}
      </Panel>

      {searchState.error && data && (
        <div className="flex items-center gap-2 rounded-lg border border-amber/30 bg-amber/[0.06] px-3 py-2 text-[11.5px] text-amber-soft">
          <RefreshCw className="h-3.5 w-3.5" /> Error al actualizar: {searchState.error}
        </div>
      )}

      <div className="flex items-start gap-2 px-1 text-[11px] leading-relaxed text-mist-500">
        <ChevronDown className="mt-0.5 h-3 w-3 shrink-0 text-mist-600" />
        <span>
          <strong className="font-medium text-mist-400">Actividad:</strong> una entidad se marca <span className="text-emerald-300">Activa</span> si
          recibió envíos en los últimos 45 días y <span className="text-rose-300">Inactiva</span> si no recibe nada en ese período
          (calculado sobre el último mes de recepción observado).{' '}
          {canContacts
            ? 'Los datos de contacto premium (teléfono, email, dirección y persona de contacto) se revelan con créditos y quedan desbloqueados en tu cuenta. Los visitadores médicos tienen tarifa ×2. Úsalos solo para gestión comercial interna y conforme a la normativa de protección de datos.'
            : 'Tu rol no incluye el permiso «Ver datos de contacto»: los email, teléfonos y contactos se muestran restringidos. Solicítalo a un administrador si lo necesitas para tu gestión.'}
        </span>
      </div>
    </div>
  );
}


function applyReveal(entity: EntitySummary, result: RevealResult): EntitySummary {
  const next: EntitySummary = { ...entity };
  for (const [field, value] of Object.entries(result.values)) {
    if (field in next) (next as unknown as Record<string, unknown>)[field] = value ?? null;
  }
  const unlocked = new Set(result.newly_unlocked);
  next.locked_fields = (entity.locked_fields ?? []).filter((field) => !unlocked.has(field as never));
  return next;
}
