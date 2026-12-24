import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowUpRight,
  Briefcase,
  Building2,
  Clock,
  Info,
  ListPlus,
  MapPin,
  Package,
  RefreshCw,
  Search,
  LockKeyhole,
  Mail,
  Phone,
  Sparkles,
  Star,
  Stethoscope,
  TrendingUp,
  TriangleAlert,
  Truck,
  Trophy,
  UserRound,
  Users,
} from 'lucide-react';
import { api } from '../lib/api';
import { useAsync, useDebounced } from '../lib/hooks';
import { useApp } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { useCredits } from '../context/CreditsContext';
import { cn, errorMessage, fmtCompact, fmtDec, fmtInt, fmtShare } from '../lib/format';
import { PREMIUM_FIELDS, PREMIUM_LABELS, costMultiplierFor, fieldCostFor, packCostFor } from '../lib/credits';
import type { EntitySummary, PremiumField, RevealRequest, VisitadorDetail, VisitadorRankingItem, VisitadorRelacion, VisitadoresRanking } from '../lib/types';
import {
  Badge,
  EmptyState,
  ErrorBlock,
  LoadingBlock,
  MiniBar,
  Pagination,
  Panel,
  Skeleton,
  Spinner,
  StatCard,
  TierBadge,
} from '../components/ui';

const PAGE_SIZE = 25;

function monthLabel(ym: string | null | undefined): string {
  if (!ym) return '—';
  const raw = ym.length === 7 ? `${ym}-01T12:00:00` : `${ym.slice(0, 10)}T12:00:00`;
  const date = new Date(raw);
  if (!Number.isFinite(date.getTime())) return ym;
  const label = new Intl.DateTimeFormat('es-VE', { month: 'short', year: 'numeric' }).format(date);
  return label.charAt(0).toUpperCase() + label.slice(1);
}

function RelationCard({ relation }: { relation: VisitadorRelacion }) {
  const navigate = useNavigate();
  return (
    <button
      type="button"
      onClick={() => navigate(`/empresas/${relation.cod_entidad}`)}
      className={cn(
        'flex w-full items-start justify-between gap-3 rounded-lg border p-3 text-left transition-colors hover:border-line-bright',
        relation.esCanal ? 'border-signal/25 bg-signal/[0.04]' : 'border-line bg-abyss-900/40',
      )}
    >
      <div className="min-w-0">
        <div className="truncate text-[12px] font-medium text-mist-100">{relation.razon_social}</div>
        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px] text-mist-500">
          <span
            className={cn(
              'rounded border px-1.5 py-0.5',
              relation.esCanal
                ? 'border-signal/35 bg-signal/10 text-signal-bright'
                : 'border-line bg-abyss-900 text-mist-400',
            )}
          >
            {relation.tipo || 'Sin tipo'}
          </span>
          <span className="font-mono">#{relation.cod_entidad}</span>
          {relation.estado && <span>· {relation.estado}</span>}
        </div>
      </div>
      <div className="shrink-0 text-right">
        <div className="nums font-mono text-[12px] font-semibold text-mist-100">{fmtInt(relation.envios)} envío(s)</div>
        <div className="nums mt-0.5 font-mono text-[10.5px] text-mist-500">{fmtCompact(relation.unidades)} und</div>
        <div className="mt-1 inline-flex items-center gap-1 text-[10px] font-medium text-signal-bright">
          Ver ficha <ArrowUpRight className="h-3 w-3" />
        </div>
      </div>
    </button>
  );
}

export default function VisitadoresPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const { workspace, addWatch, removeWatch, openAddToList, toast } = useApp();
  const { can } = useAuth();
  const { wallet, reveal } = useCredits();
  const canContacts = can('contacts.view');
  const [revealingField, setRevealingField] = useState<string | null>(null);
  const canWatch = can('alerts.manage');
  const canList = can('crm.manage');
  const canCrm = can('crm.manage');

  const codParam = searchParams.get('cod') ?? '';
  const [query, setQuery] = useState('');
  const debouncedQuery = useDebounced(query, 250);
  const [activityFilter, setActivityFilter] = useState<'todos' | 'activos' | 'inactivos'>('todos');
  const [page, setPage] = useState(1);
  const detailRef = useRef<HTMLDivElement | null>(null);

  const rankingState = useAsync<VisitadoresRanking>(() => api.get<VisitadoresRanking>('/visitadores/ranking'), []);
  const ranking = rankingState.data;

  // Selecciona automáticamente al líder del ranking si no hay código en la URL.
  useEffect(() => {
    if (!ranking || codParam) return;
    const first = ranking.items.find((item) => item.activo) ?? ranking.items[0];
    if (!first) return;
    const next = new URLSearchParams(searchParams);
    next.set('cod', first.cod_entidad);
    setSearchParams(next, { replace: true });
  }, [codParam, ranking, searchParams, setSearchParams]);

  const selectedCode = codParam;
  const selectedItem = useMemo(
    () => ranking?.items.find((item) => item.cod_entidad === selectedCode) ?? null,
    [ranking, selectedCode],
  );

  const detailState = useAsync<VisitadorDetail | null>(
    () => (selectedCode ? api.get<VisitadorDetail>(`/visitadores/${encodeURIComponent(selectedCode)}`) : Promise.resolve(null)),
    [selectedCode],
    { keepPrevious: true },
  );
  const activeDetail =
    detailState.data && detailState.data.visitador.cod_entidad === selectedCode ? detailState.data : null;

  const selectVisitador = (code: string) => {
    const next = new URLSearchParams(searchParams);
    next.set('cod', code);
    setSearchParams(next, { replace: true });
    if (typeof window !== 'undefined' && window.innerWidth < 1280) {
      window.setTimeout(() => detailRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 80);
    }
  };

  useEffect(() => {
    setPage(1);
  }, [debouncedQuery, activityFilter]);

  const items = ranking?.items ?? [];
  const totalVisitadores = ranking?.summary.totalVisitadores ?? 0;
  const conActividad = ranking?.summary.conActividad ?? 0;
  const topActive = items.find((item) => item.activo) ?? null;

  const filtered = useMemo(() => {
    const q = debouncedQuery.trim().toLowerCase();
    return items.filter((item) => {
      if (activityFilter === 'activos' && !item.activo) return false;
      if (activityFilter === 'inactivos' && item.activo) return false;
      if (!q) return true;
      return `${item.razon_social} ${item.cod_entidad} ${item.estado} ${item.ciudad} ${item.tier ?? ''}`.toLowerCase().includes(q);
    });
  }, [activityFilter, debouncedQuery, items]);

  const totalFiltered = filtered.length;
  const pages = Math.max(1, Math.ceil(totalFiltered / PAGE_SIZE));
  const currentPage = Math.min(page, pages);
  const pageItems = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);
  const maxEnvios = Math.max(1, ...items.filter((item) => item.activo).map((item) => item.envios));

  const watched = useMemo(
    () => new Set((workspace?.watchlist ?? []).map((item) => item.cod_entidad)),
    [workspace],
  );
  const selectedSummary: EntitySummary | null = selectedItem
    ? ({
        cod_entidad: selectedItem.cod_entidad,
        razon_social: selectedItem.razon_social,
        tipo: 'Visitadores Medicos',
        estado: selectedItem.estado,
        ciudad: selectedItem.ciudad,
      } as EntitySummary)
    : null;

  const toggleWatch = async (code: string) => {
    try {
      if (watched.has(code)) await removeWatch(code);
      else await addWatch([code]);
    } catch (error) {
      toast(error instanceof Error ? error.message : 'No se pudo actualizar la watchlist', 'error');
    }
  };

  const reloadAll = () => {
    rankingState.reload();
    if (selectedCode) detailState.reload();
  };

  const handleRevealVisitador = async (code: string, request: RevealRequest) => {
    setRevealingField(request);
    try {
      const result = await reveal(code, request);
      toast(
        result.charged > 0
          ? `Datos revelados · −${result.charged} crédito(s) (tarifa ×${result.costMultiplier ?? 2} de visitador médico)`
          : 'Los datos ya estaban desbloqueados en tu cuenta',
        'success',
      );
      detailState.reload();
    } catch (error) {
      toast(errorMessage(error), 'error');
    } finally {
      setRevealingField(null);
    }
  };

  return (
    <div className="animate-fade-up space-y-4">
      {/* Encabezado */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="label mb-1.5">Inteligencia comercial · Red médica</div>
          <h1 className="flex items-center gap-2 text-[24px] font-semibold tracking-[-0.01em] text-mist-50 lg:text-[27px]">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-signal/35 bg-signal/10 text-signal">
              <Stethoscope className="h-4.5 w-4.5" />
            </span>
            Visitadores médicos
          </h1>
          <p className="mt-1 max-w-3xl text-[12.5px] leading-relaxed text-mist-500">
            Explora la red de visitadores médicos del país, consulta con qué droguerías y distribuidores han trabajado según la
            actividad observada y revisa su posición en el ranking frente a todos los visitadores del catálogo.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="btn btn-sm" onClick={reloadAll} disabled={rankingState.loading}>
            <RefreshCw className={cn('h-3.5 w-3.5', rankingState.loading && 'animate-spin')} /> Actualizar
          </button>
        </div>
      </div>

      {rankingState.loading && !ranking ? (
        <Panel>
          <LoadingBlock label="Calculando ranking de visitadores médicos…" />
          <p className="px-4 pb-4 text-center text-[11.5px] leading-relaxed text-mist-500">
            Estamos consultando la actividad de los visitadores médicos del catálogo en el mercado. La primera consulta puede
            tardar unos segundos; después queda en caché.
          </p>
        </Panel>
      ) : rankingState.error && !ranking ? (
        <ErrorBlock message={rankingState.error} onRetry={rankingState.reload} />
      ) : ranking ? (
        <>
          {rankingState.error && (
            <div className="flex items-center gap-2 rounded-lg border border-amber/30 bg-amber/[0.06] px-3 py-2 text-[11.5px] text-amber-soft">
              <Info className="h-3.5 w-3.5" /> No se pudo actualizar: {rankingState.error}. Se muestra el ranking disponible.
            </div>
          )}
          {ranking.summary.warnings.length > 0 && (
            <div className="flex items-start gap-2 rounded-lg border border-amber/30 bg-amber/[0.06] px-3 py-2 text-[11.5px] text-amber-soft">
              <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {ranking.summary.warnings.join(' ')}
            </div>
          )}

          {/* KPIs */}
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            <StatCard
              label="Visitadores médicos"
              value={fmtInt(ranking.summary.totalVisitadores)}
              sub={`${fmtInt(ranking.summary.conActividad)} con actividad observada · ${fmtInt(ranking.summary.sinActividad)} sin recepción`}
              icon={Users}
              tone="signal"
            />
            <StatCard
              label="Cobertura de actividad"
              value={fmtShare(totalVisitadores > 0 ? conActividad / totalVisitadores : 0)}
              sub={`Con actividad como destino en los últimos ${ranking.summary.ventanaMeses} meses`}
              icon={TrendingUp}
              tone="default"
            />
            <StatCard
              label="Envíos observados"
              value={fmtInt(ranking.summary.totalEnvios)}
              sub={`${fmtCompact(ranking.summary.totalUnidades)} unidades · promedio ${fmtDec(ranking.summary.promedioEnviosActivos, 1)} envíos/activo`}
              icon={Truck}
              tone="default"
            />
            <StatCard
              label="Líder del ranking"
              value="#1"
              sub={topActive ? `${topActive.razon_social} · ${fmtInt(topActive.envios)} envíos` : 'Sin actividad registrada'}
              icon={Trophy}
              tone="amber"
            />
          </div>

          <div className="grid gap-4 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,0.7fr)] xl:items-start">
            {/* Ranking */}
            <Panel noPadding>
              <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
                <div className="relative min-w-[210px] flex-1 sm:max-w-xs">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-mist-500" />
                  <input
                    className="input !pl-8"
                    placeholder="Buscar visitador por nombre, código o estado…"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    aria-label="Buscar visitador médico"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      { value: 'todos', label: `Todos (${fmtInt(items.length)})` },
                      { value: 'activos', label: `Con actividad (${fmtInt(ranking.summary.conActividad)})` },
                      { value: 'inactivos', label: `Sin actividad (${fmtInt(ranking.summary.sinActividad)})` },
                    ] as Array<{ value: typeof activityFilter; label: string }>
                  ).map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      onClick={() => setActivityFilter(option.value)}
                      className={cn(
                        'rounded-md border px-2 py-1 font-mono text-[10px] uppercase tracking-wider transition-colors',
                        activityFilter === option.value
                          ? 'border-signal/45 bg-signal/10 text-signal-bright'
                          : 'border-line bg-abyss-925 text-mist-400 hover:text-mist-100',
                      )}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
                <span className="ml-auto text-[10.5px] text-mist-500">
                  {fmtInt(totalFiltered)} resultado(s) · página {currentPage} de {pages}
                </span>
              </div>

              {filtered.length === 0 ? (
                <EmptyState
                  icon={UserRound}
                  title="Sin visitadores que coincidan"
                  description="Ajusta la búsqueda o el filtro de actividad. El ranking incluye a todos los visitadores médicos del catálogo."
                  className="!py-10"
                />
              ) : (
                <>
                  <div className="overflow-x-auto">
                    <table className="table-shell">
                      <thead>
                        <tr>
                          <th className="w-16">Puesto</th>
                          <th>Visitador médico</th>
                          <th className="hidden lg:table-cell">Tier</th>
                          <th className="text-right">Envíos</th>
                          <th className="hidden text-right sm:table-cell">Unidades</th>
                          <th className="hidden text-right md:table-cell">Contrapartes</th>
                          <th className="hidden lg:table-cell">Última act.</th>
                        </tr>
                      </thead>
                      <tbody>
                        {pageItems.map((item) => {
                          const selected = selectedCode === item.cod_entidad;
                          return (
                            <tr
                              key={item.cod_entidad}
                              className={cn('cursor-pointer', selected && 'bg-signal/[0.07]')}
                              onClick={() => selectVisitador(item.cod_entidad)}
                            >
                              <td>
                                {item.activo && item.posicion ? (
                                  <span
                                    className={cn(
                                      'nums inline-flex min-w-[38px] items-center justify-center rounded-md border px-1.5 py-0.5 font-mono text-[11px] font-semibold',
                                      item.posicion === 1
                                        ? 'border-amber-400/45 bg-amber-400/10 text-amber-300'
                                        : item.posicion <= 10
                                          ? 'border-signal/40 bg-signal/10 text-signal-bright'
                                          : 'border-line-strong bg-abyss-900 text-mist-300',
                                    )}
                                  >
                                    #{item.posicion}
                                  </span>
                                ) : (
                                  <span className="text-[10px] text-mist-600">—</span>
                                )}
                              </td>
                              <td className="max-w-[290px]">
                                <div className="flex items-center gap-1.5">
                                  <span className={cn('truncate text-[12.5px] font-medium', item.activo ? 'text-mist-50' : 'text-mist-400')}>
                                    {item.razon_social}
                                  </span>
                                  {!item.activo && (
                                    <span className="shrink-0 rounded border border-line-strong bg-abyss-900 px-1.5 py-0.5 text-[9.5px] text-mist-500">
                                      Sin actividad
                                    </span>
                                  )}
                                </div>
                                <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[10px] text-mist-500">
                                  <span className="font-mono">#{item.cod_entidad}</span>
                                  {item.estado && <span>· {item.estado}</span>}
                                  {item.ciudad && <span>· {item.ciudad}</span>}
                                </div>
                              </td>
                              <td className="hidden lg:table-cell">
                                {item.activo ? (
                                  <div className="flex items-center gap-1.5">
                                    <TierBadge tier={item.tier} />
                                    <span className="nums font-mono text-[10.5px] text-mist-400">{item.score ?? '—'}</span>
                                  </div>
                                ) : (
                                  <span className="text-mist-600">—</span>
                                )}
                              </td>
                              <td className="text-right">
                                <div className="flex items-center justify-end gap-2">
                                  {item.activo && (
                                    <div className="hidden w-14 sm:block">
                                      <MiniBar value={item.envios} max={maxEnvios} color="var(--chart-blue)" height={3} />
                                    </div>
                                  )}
                                  <span className={cn('nums font-mono text-[11.5px]', item.activo ? 'font-semibold text-mist-100' : 'text-mist-600')}>
                                    {fmtInt(item.envios)}
                                  </span>
                                </div>
                              </td>
                              <td className="nums hidden text-right font-mono text-[11px] text-mist-300 sm:table-cell">{fmtCompact(item.unidades)}</td>
                              <td className="nums hidden text-right font-mono text-[11px] text-mist-300 md:table-cell">{fmtInt(item.contrapartes)}</td>
                              <td className="hidden whitespace-nowrap text-[10.5px] text-mist-400 lg:table-cell">{monthLabel(item.ultima)}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-4 py-2 text-[10.5px] text-mist-500">
                    <span>
                      Ranking por envíos recibidos como destino en los últimos {ranking.summary.ventanaMeses} meses (desempate por unidades y
                      score). Los visitadores sin recepción aparecen al final sin puesto.
                    </span>
                    <span className="nums font-mono text-mist-400">{fmtInt(totalFiltered)} visitador(es)</span>
                  </div>
                  <Pagination
                    page={currentPage}
                    pages={pages}
                    total={totalFiltered}
                    pageSize={PAGE_SIZE}
                    onPage={(next) => {
                      setPage(next);
                      if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                  />
                </>
              )}
            </Panel>

            {/* Detalle del visitador seleccionado */}
            <div ref={detailRef} className="space-y-3 xl:sticky xl:top-0">
              {!selectedCode || !selectedItem ? (
                <Panel>
                  <EmptyState
                    icon={UserRound}
                    title="Selecciona un visitador"
                    description="Elige una fila del ranking para ver su posición, actividad y relación comercial con droguerías y distribuidores."
                    className="!py-10"
                  />
                </Panel>
              ) : (
                <>
                  <Panel
                    title={selectedItem.razon_social}
                    eyebrow={`Visitador médico · #${selectedItem.cod_entidad}`}
                    icon={Stethoscope}
                    actions={
                      <button
                        type="button"
                        className="btn btn-xs btn-ghost"
                        onClick={() => navigate(`/empresas/${selectedItem.cod_entidad}`)}
                        title="Abrir ficha 360"
                      >
                        <ArrowUpRight className="h-3.5 w-3.5" /> Ficha
                      </button>
                    }
                    bodyClassName="space-y-3"
                  >
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-mist-500">
                      {selectedItem.estado && (
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="h-3 w-3" /> {selectedItem.estado}
                          {selectedItem.ciudad ? ` · ${selectedItem.ciudad}` : ''}
                        </span>
                      )}
                      {activeDetail?.visitador.rif && <span>· RIF {activeDetail.visitador.rif}</span>}
                      {!selectedItem.activo && (
                        <span className="rounded border border-line-strong bg-abyss-900 px-1.5 py-0.5 text-[10px] text-mist-500">
                          Sin actividad en {ranking.summary.ventanaMeses} meses
                        </span>
                      )}
                    </div>

                    {selectedItem.activo && selectedItem.posicion ? (
                      <div className="flex items-center gap-3 rounded-lg border border-signal/30 bg-signal/[0.06] p-3.5">
                        <div className="shrink-0 text-center">
                          <div className="nums font-mono text-[28px] font-semibold leading-none text-signal-bright">
                            #{selectedItem.posicion}
                          </div>
                          <div className="mt-1 text-[9.5px] uppercase tracking-[0.1em] text-mist-500">Puesto</div>
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="text-[12px] font-semibold text-mist-100">
                            De {fmtInt(ranking.summary.totalVisitadores)} visitadores médicos
                          </div>
                          <div className="mt-0.5 text-[11px] text-mist-500">
                            Top {fmtDec(selectedItem.topPct ?? 0, 2)}% del ranking · {fmtInt(ranking.summary.conActividad)} con actividad
                            observada.
                          </div>
                          <div className="mt-2 flex flex-wrap items-center gap-1.5">
                            <TierBadge tier={selectedItem.tier} />
                            <span className="chip !px-1.5 !py-0.5 !text-[10px]">Score {selectedItem.score ?? '—'}</span>
                            <span className="chip !px-1.5 !py-0.5 !text-[10px]">{selectedItem.meses} mes(es) activo(s)</span>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-start gap-2 rounded-lg border border-line bg-abyss-925/50 p-3 text-[11.5px] leading-relaxed text-mist-500">
                        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        Sin recepción de envíos registrada como destino en los últimos {ranking.summary.ventanaMeses} meses. No tiene puesto en el
                        ranking de actividad, pero puedes consultar su ficha y añadirlo a tu watchlist o CRM.
                      </div>
                    )}

                    <div className="grid grid-cols-3 gap-2">
                      <div className="rounded-md border border-line bg-abyss-900/50 px-2.5 py-2">
                        <div className="text-[9.5px] uppercase tracking-[0.08em] text-mist-500">Envíos</div>
                        <div className="nums mt-0.5 font-mono text-[14px] font-semibold text-mist-100">{fmtInt(selectedItem.envios)}</div>
                      </div>
                      <div className="rounded-md border border-line bg-abyss-900/50 px-2.5 py-2">
                        <div className="text-[9.5px] uppercase tracking-[0.08em] text-mist-500">Unidades</div>
                        <div className="nums mt-0.5 font-mono text-[14px] font-semibold text-mist-100">{fmtCompact(selectedItem.unidades)}</div>
                      </div>
                      <div className="rounded-md border border-line bg-abyss-900/50 px-2.5 py-2">
                        <div className="text-[9.5px] uppercase tracking-[0.08em] text-mist-500">Contrapartes</div>
                        <div className="nums mt-0.5 font-mono text-[14px] font-semibold text-mist-100">{fmtInt(selectedItem.contrapartes)}</div>
                      </div>
                      <div className="rounded-md border border-line bg-abyss-900/50 px-2.5 py-2">
                        <div className="text-[9.5px] uppercase tracking-[0.08em] text-mist-500">Última act.</div>
                        <div className="nums mt-0.5 font-mono text-[12px] font-semibold text-mist-100">{monthLabel(selectedItem.ultima)}</div>
                      </div>
                      <div className="rounded-md border border-line bg-abyss-900/50 px-2.5 py-2">
                        <div className="text-[9.5px] uppercase tracking-[0.08em] text-mist-500">Primera act.</div>
                        <div className="nums mt-0.5 font-mono text-[12px] font-semibold text-mist-100">{monthLabel(selectedItem.primera)}</div>
                      </div>
                      <div className="rounded-md border border-line bg-abyss-900/50 px-2.5 py-2">
                        <div className="text-[9.5px] uppercase tracking-[0.08em] text-mist-500">Ventana</div>
                        <div className="nums mt-0.5 font-mono text-[12px] font-semibold text-mist-100">{ranking.summary.ventanaMeses} meses</div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {canWatch && selectedSummary && (
                        <button
                          type="button"
                          className={cn('btn btn-xs btn-ghost', watched.has(selectedItem.cod_entidad) && 'text-amber')}
                          onClick={() => void toggleWatch(selectedItem.cod_entidad)}
                        >
                          <Star className={cn('h-3.5 w-3.5', watched.has(selectedItem.cod_entidad) && 'fill-amber')} />
                          {watched.has(selectedItem.cod_entidad) ? 'En watchlist' : 'Watchlist'}
                        </button>
                      )}
                      {canList && (
                        <button
                          type="button"
                          className="btn btn-xs btn-ghost"
                          onClick={() => openAddToList([selectedItem.cod_entidad], selectedItem.razon_social)}
                        >
                          <ListPlus className="h-3.5 w-3.5" /> Añadir a lista
                        </button>
                      )}
                      {canCrm && (
                        <button
                          type="button"
                          className="btn btn-xs btn-ghost"
                          onClick={() => navigate(`/crm?tab=pipeline&nuevo=1&cod=${encodeURIComponent(selectedItem.cod_entidad)}`)}
                        >
                          <Briefcase className="h-3.5 w-3.5" /> Crear oportunidad
                        </button>
                      )}
                    </div>
                  </Panel>

                  {/* Datos de contacto (tarifa ×2 para visitadores médicos) */}
                  {activeDetail && (
                    <Panel
                      title="Datos de contacto"
                      eyebrow="Tarifa ×2 para visitadores médicos"
                      icon={Phone}
                      bodyClassName="space-y-2.5"
                    >
                      {!canContacts ? (
                        <p className="flex items-start gap-1.5 rounded-lg border border-line bg-abyss-925/50 px-3 py-2.5 text-[11.5px] leading-relaxed text-mist-500">
                          <LockKeyhole className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                          Los datos de contacto están restringidos para tu rol. Solicita el permiso «Ver datos de contacto» a un
                          administrador.
                        </p>
                      ) : (
                        (() => {
                          const lockedFields = activeDetail.visitador.locked_fields ?? [];
                          const multiplier = costMultiplierFor('Visitadores Medicos', wallet?.costMultipliers);
                          const packCost = packCostFor(wallet?.costs, lockedFields, multiplier);
                          const fieldValue = (field: PremiumField): string | null => {
                            const raw = activeDetail.visitador[field];
                            return typeof raw === 'string' && raw.trim() ? raw : null;
                          };
                          return (
                            <>
                              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-400/30 bg-amber-400/[0.07] px-3 py-2">
                                <div className="min-w-0">
                                  <div className="text-[11.5px] font-semibold text-mist-100">
                                    {lockedFields.length > 0 ? `${lockedFields.length} dato(s) bloqueado(s)` : 'Datos desbloqueados'}
                                    <span className="ml-2 rounded border border-amber-400/40 bg-amber-400/10 px-1.5 py-0.5 text-[10px] font-medium text-amber-300">
                                      ×{multiplier} crédito(s)
                                    </span>
                                  </div>
                                  <div className="mt-0.5 text-[10.5px] leading-snug text-mist-500">
                                    Se cobran una sola vez por cuenta; los datos de visitadores médicos tienen tarifa doble.
                                  </div>
                                </div>
                                {lockedFields.length > 0 && (
                                  <button
                                    type="button"
                                    className="btn btn-xs btn-primary"
                                    disabled={revealingField !== null}
                                    onClick={() => void handleRevealVisitador(activeDetail.visitador.cod_entidad, 'pack')}
                                  >
                                    {revealingField === 'pack' ? <Spinner className="h-3 w-3 !text-[#062004]" /> : <Sparkles className="h-3 w-3" />}
                                    Revelar ficha · {packCost} créd.
                                  </button>
                                )}
                              </div>
                              <div className="grid gap-2 sm:grid-cols-2">
                                {PREMIUM_FIELDS.map((field) => {
                                  const value = fieldValue(field);
                                  const locked = lockedFields.includes(field);
                                  const icon =
                                    field === 'email' ? <Mail className="h-3.5 w-3.5" /> : field === 'telefonos' ? <Phone className="h-3.5 w-3.5" /> : field === 'direccion' ? <MapPin className="h-3.5 w-3.5" /> : <UserRound className="h-3.5 w-3.5" />;
                                  const cost = fieldCostFor(wallet?.costs, field, multiplier);
                                  return (
                                    <div key={field} className="rounded-md border border-line bg-abyss-900/50 px-3 py-2.5">
                                      <div className="label !text-[10px]">{PREMIUM_LABELS[field]}</div>
                                      {value && !locked ? (
                                        <div className="mt-1 break-words text-[11.5px] leading-snug text-mist-100">
                                          {field === 'telefonos' && (
                                            <span className="mr-1.5 inline-flex gap-1 align-middle">
                                              <a href={`tel:${value.replace(/[^\d+]/g, '')}`} className="btn btn-xs !min-h-[22px] !px-1.5" title="Llamar">
                                                <Phone className="h-3 w-3" />
                                              </a>
                                            </span>
                                          )}
                                          <span className={field === 'telefonos' ? 'font-mono text-[11px]' : ''}>{value}</span>
                                        </div>
                                      ) : locked ? (
                                        <button
                                          type="button"
                                          className="btn btn-xs mt-1.5 !min-h-[24px] !px-2 text-[10.5px]"
                                          disabled={revealingField !== null}
                                          onClick={() => void handleRevealVisitador(activeDetail.visitador.cod_entidad, field)}
                                        >
                                          {revealingField === field ? <Spinner className="h-3 w-3" /> : <LockKeyhole className="h-3 w-3" />}
                                          Revelar · {cost} créd.
                                        </button>
                                      ) : (
                                        <div className="mt-1 text-[11px] text-mist-600">No registrado</div>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                            </>
                          );
                        })()
                      )}
                    </Panel>
                  )}

                  {/* Relación comercial */}
                  <Panel
                    title="Relación comercial"
                    eyebrow="Contrapartes con las que ha trabajado como destino"
                    icon={Building2}
                    bodyClassName="space-y-3"
                  >
                    {detailState.loading && !activeDetail ? (
                      <div className="space-y-2">
                        {[0, 1, 2].map((index) => (
                          <Skeleton key={index} className="h-16" />
                        ))}
                      </div>
                    ) : detailState.error && !activeDetail ? (
                      <ErrorBlock message={detailState.error} onRetry={detailState.reload} />
                    ) : !activeDetail ? (
                      <div className="flex items-center gap-2 text-[11.5px] text-mist-500">
                        <Spinner className="h-3.5 w-3.5" /> Cargando relación comercial…
                      </div>
                    ) : (
                      <>
                        {detailState.error && (
                          <div className="flex items-start gap-2 rounded-md border border-amber/30 bg-amber/[0.06] px-2.5 py-2 text-[11px] text-amber-soft">
                            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {detailState.error}
                          </div>
                        )}
                        {activeDetail.warnings.length > 0 && (
                          <div className="flex items-start gap-2 rounded-md border border-amber/30 bg-amber/[0.06] px-2.5 py-2 text-[11px] text-amber-soft">
                            <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {activeDetail.warnings.join(' ')}
                          </div>
                        )}

                        <div>
                          <div className="mb-2 flex items-center justify-between gap-2">
                            <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-mist-400">
                              <Truck className="h-3.5 w-3.5 text-signal" /> Droguerías y canal de distribución
                            </span>
                            <span className="nums rounded border border-line bg-abyss-900 px-1.5 py-0.5 font-mono text-[10px] text-mist-400">
                              {fmtInt(activeDetail.relacionesCanal.length)}
                            </span>
                          </div>
                          {activeDetail.relacionesCanal.length > 0 ? (
                            <div className="space-y-2">
                              {activeDetail.relacionesCanal.map((relation) => (
                                <RelationCard key={relation.cod_entidad} relation={relation} />
                              ))}
                            </div>
                          ) : (
                            <p className="rounded-lg border border-line bg-abyss-925/40 px-3 py-2.5 text-[11.5px] leading-relaxed text-mist-500">
                              {selectedItem.activo
                                ? 'No se observan envíos directos desde droguerías, distribuidores u operadores logísticos en los últimos 12 meses. Puede haber trabajado con laboratorios o casas de representación (ver abajo).'
                                : 'Sin relación comercial registrada por no tener actividad como destino en el período.'}
                            </p>
                          )}
                        </div>

                        {activeDetail.relacionesOtras.length > 0 && (
                          <div>
                            <div className="mb-2 flex items-center justify-between gap-2">
                              <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-mist-400">
                                <Package className="h-3.5 w-3.5 text-violet" /> Laboratorios y otros
                              </span>
                              <span className="nums rounded border border-line bg-abyss-900 px-1.5 py-0.5 font-mono text-[10px] text-mist-400">
                                {fmtInt(activeDetail.relacionesOtras.length)}
                              </span>
                            </div>
                            <div className="space-y-2">
                              {activeDetail.relacionesOtras.map((relation) => (
                                <RelationCard key={relation.cod_entidad} relation={relation} />
                              ))}
                            </div>
                          </div>
                        )}

                        {activeDetail.relaciones.length === 0 && selectedItem.activo && (
                          <p className="text-[11px] leading-relaxed text-mist-500">
                            No se encontraron contrapartes en la actividad observada. Puede deberse a que la relación es reciente o a que la
                            fuente no reporta detalle para este visitador.
                          </p>
                        )}

                        <p className="flex items-start gap-1.5 border-t border-line pt-2.5 text-[10.5px] leading-relaxed text-mist-500">
                          <Info className="mt-0.5 h-3 w-3 shrink-0" />
                          La relación comercial se calcula con los envíos observados hacia el visitador como destino en los últimos{' '}
                          {ranking.summary.ventanaMeses} meses y puede estar incompleta. No equivale a una relación laboral vigente;
                          valida antes de contactar.
                        </p>
                      </>
                    )}
                  </Panel>
                </>
              )}
            </div>
          </div>

          <p className="flex items-start gap-1.5 text-[10.5px] leading-relaxed text-mist-500">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            Ranking construido sobre la actividad registrada como destino en los últimos {ranking.summary.ventanaMeses} meses para los{' '}
            {fmtInt(ranking.summary.totalVisitadores)} visitadores médicos del catálogo. Las posiciones se ordenan por envíos, luego por
            unidades y score; los visitadores sin recepción observada se listan al final sin puesto.
          </p>
        </>
      ) : null}
    </div>
  );
}
