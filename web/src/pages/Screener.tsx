import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpRight,
  Download,
  FilterX,
  GitCompareArrows,
  ListPlus,
  Search,
  SlidersHorizontal,
  Star,
} from 'lucide-react';
import { api } from '../lib/api';
import { useAsync } from '../lib/hooks';
import { useApp } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { ALL_TIERS, tierStyle, TIER_COLORS } from '../lib/constants';
import { cn, downloadCSV, errorMessage, fmtCompact, fmtDec, fmtInt, monthLabel } from '../lib/format';
import type { Role, ScoreItem, ScoresResponse } from '../lib/types';
import {
  Badge,
  EmptyState,
  ErrorBlock,
  MiniBar,
  Pagination,
  Panel,
  Segmented,
  Skeleton,
  StatCard,
  TierBadge,
} from '../components/ui';

type SortKey = 'score' | 'total_envios' | 'total_unidades' | 'contrapartes' | 'meses' | 'razon_social';

const SORTABLE: Array<{ key: SortKey; label: string; align?: 'right' }> = [
  { key: 'score', label: 'Score', align: 'right' },
  { key: 'total_envios', label: 'Envíos', align: 'right' },
  { key: 'total_unidades', label: 'Unidades', align: 'right' },
  { key: 'contrapartes', label: 'Contrapartes', align: 'right' },
  { key: 'meses', label: 'Meses', align: 'right' },
];

export default function ScreenerPage() {
  const navigate = useNavigate();
  const { workspace, addWatch, removeWatch, addCompare, removeCompare, compare, openAddToList, toast } = useApp();
  const { can } = useAuth();
  const canExport = can('screener.export');
  const canWatch = can('alerts.manage');
  const canList = can('crm.manage');
  const canCompare = can('compare.view');

  const [role, setRole] = useState<Role>('ORIGEN');
  const [meses, setMeses] = useState(12);
  const [search, setSearch] = useState('');
  const [tierFilter, setTierFilter] = useState<Set<string>>(new Set());
  const [estadoFilter, setEstadoFilter] = useState('');
  const [minScore, setMinScore] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('score');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  const state = useAsync<ScoresResponse>(
    () => api.market<ScoresResponse>('analytics/advanced/scores', { rol: role, meses, limite: 500 }),
    [role, meses],
    { keepPrevious: true },
  );
  const data = state.data;

  useEffect(() => {
    setPage(1);
  }, [role, meses, search, tierFilter, estadoFilter, minScore, sortKey, sortDir, pageSize]);

  const estados = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of data?.items ?? []) counts.set(item.estado || 'Sin estado', (counts.get(item.estado || 'Sin estado') ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1]);
  }, [data]);

  const tierCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const item of data?.items ?? []) counts[item.tier] = (counts[item.tier] ?? 0) + 1;
    return counts;
  }, [data]);

  const filtered = useMemo(() => {
    const tokens = search
      .trim()
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .split(/\s+/)
      .filter(Boolean);
    const min = Number(minScore);
    const list = (data?.items ?? []).filter((item) => {
      if (tierFilter.size && !tierFilter.has(item.tier)) return false;
      if (estadoFilter && (item.estado || 'Sin estado') !== estadoFilter) return false;
      if (minScore !== '' && Number.isFinite(min) && item.score < min) return false;
      if (tokens.length) {
        const hay = `${item.razon_social} ${item.cod_entidad} ${item.estado}`
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '');
        if (!tokens.every((token) => hay.includes(token))) return false;
      }
      return true;
    });
    const dir = sortDir === 'asc' ? 1 : -1;
    return list.sort((a, b) => {
      if (sortKey === 'razon_social') return a.razon_social.localeCompare(b.razon_social, 'es') * dir;
      const av = a[sortKey] ?? 0;
      const bv = b[sortKey] ?? 0;
      if (av === bv) return b.total_unidades - a.total_unidades;
      return (Number(av) - Number(bv)) * dir;
    });
  }, [data, search, tierFilter, estadoFilter, minScore, sortKey, sortDir]);

  useEffect(() => {
    setPage(1);
  }, [search, tierFilter, estadoFilter, minScore]);

  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, pages);
  const pageRows = filtered.slice((safePage - 1) * pageSize, safePage * pageSize);
  const watched = useMemo(() => new Set((workspace?.watchlist ?? []).map((w) => w.cod_entidad)), [workspace]);
  const compareSet = useMemo(() => new Set(compare), [compare]);

  const avgScore = filtered.length ? filtered.reduce((acc, i) => acc + i.score, 0) / filtered.length : 0;
  const topItem = filtered[0] ?? null;
  const hasFilters = Boolean(search || tierFilter.size || estadoFilter || minScore !== '');

  const clearFilters = () => {
    setSearch('');
    setTierFilter(new Set());
    setEstadoFilter('');
    setMinScore('');
  };

  const toggleTier = (tier: string) => {
    setTierFilter((prev) => {
      const next = new Set(prev);
      if (next.has(tier)) next.delete(tier);
      else next.add(tier);
      return next;
    });
  };

  const handleSort = (key: SortKey) => {
    if (sortKey === key) setSortDir((prev) => (prev === 'desc' ? 'asc' : 'desc'));
    else {
      setSortKey(key);
      setSortDir(key === 'razon_social' ? 'asc' : 'desc');
    }
  };

  const handleExport = async () => {
    const rows = filtered.slice(0, 200);
    if (!rows.length) return;
    try {
      const guard = await api.post<{ traceId: string }>('/security/export', { scope: 'screener', rows: rows.length });
      downloadCSV(
        `updata-screener-${role.toLowerCase()}-${meses}m.csv`,
        ['posicion', 'cod_entidad', 'razon_social', 'estado', 'tier', 'score', 'percentil', 'total_envios', 'total_unidades', 'contrapartes', 'meses', 'primera', 'ultima'],
        rows.map((item, index) => [
          index + 1,
          item.cod_entidad,
          item.razon_social,
          item.estado,
          item.tier,
          item.score,
          item.percentil,
          item.total_envios,
          item.total_unidades,
          item.contrapartes,
          item.meses,
          item.primera,
          item.ultima,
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
          <div className="label mb-1.5">Mercado · Scoring objetivo</div>
          <h1 className="text-[24px] font-semibold tracking-[-0.01em] text-mist-50 lg:text-[27px]">Screener de actividad</h1>
          <p className="mt-1 max-w-2xl text-[12.5px] leading-relaxed text-mist-500">
            Ranking objetivo de entidades según su actividad observada en el mercado. Filtra por tier, estado, score y ordena
            por volumen, frecuencia o contrapartes.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Segmented
            value={role}
            onChange={(value) => setRole(value)}
            options={[
              { value: 'ORIGEN', label: 'Proveedores (origen)' },
              { value: 'DESTINO', label: 'Compradores (destino)' },
            ]}
          />
          <select className="input !w-auto !py-1.5 text-[12px]" value={meses} onChange={(e) => setMeses(Number(e.target.value))} aria-label="Ventana de meses">
            <option value={6}>6 meses</option>
            <option value={12}>12 meses</option>
            <option value={24}>24 meses</option>
          </select>
          {canExport && (
            <button type="button" className="btn btn-sm" onClick={() => void handleExport()} disabled={!filtered.length} title="Máximo 200 filas por exportación">
              <Download className="h-3.5 w-3.5" /> Exportar CSV
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard
          label="Universo analizado"
          value={data ? fmtInt(data.total) : '—'}
          sub={data && data.total > data.items.length ? `analizando top ${fmtInt(data.items.length)} con mayor score` : 'entidades con actividad en el período'}
          icon={SlidersHorizontal}
          tone="signal"
        />
        <StatCard label="Coincidencias con filtros" value={data ? fmtInt(filtered.length) : '—'} sub="filas tras aplicar filtros" icon={Search} tone="violet" />
        <StatCard label="Score medio" value={filtered.length ? fmtDec(avgScore, 1) : '—'} sub="de 0 a 100 puntos" icon={Star} tone="amber" />
        <StatCard
          label="Líder del filtro"
          value={topItem ? topItem.score : '—'}
          sub={topItem ? `${topItem.razon_social.slice(0, 46)}${topItem.razon_social.length > 46 ? '…' : ''}` : 'sin resultados'}
          icon={ArrowUpRight}
          tone="default"
        />
      </div>

      <Panel bodyClassName="p-3.5">
        <div className="grid gap-2.5 lg:grid-cols-12">
          <div className="relative lg:col-span-4">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-mist-500" />
            <input
              className="input !pl-9"
              placeholder="Filtrar por nombre, código o estado…"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              aria-label="Filtrar resultados del screener"
            />
          </div>
          <div className="lg:col-span-3">
            <select className="input" value={estadoFilter} onChange={(event) => setEstadoFilter(event.target.value)} aria-label="Filtrar por estado">
              <option value="">Todos los estados ({estados.length})</option>
              {estados.map(([estado, count]) => (
                <option key={estado} value={estado}>
                  {estado} ({count})
                </option>
              ))}
            </select>
          </div>
          <div className="lg:col-span-2">
            <input
              className="input"
              type="number"
              min={0}
              max={100}
              placeholder="Score mínimo"
              value={minScore}
              onChange={(event) => setMinScore(event.target.value)}
              aria-label="Score mínimo"
            />
          </div>
          <div className="flex items-center justify-between gap-2 lg:col-span-3">
            <select
              className="input"
              value={sortKey}
              onChange={(event) => setSortKey(event.target.value as SortKey)}
              aria-label="Ordenar por"
            >
              <option value="score">Ordenar: Score</option>
              <option value="total_envios">Ordenar: Envíos</option>
              <option value="total_unidades">Ordenar: Unidades</option>
              <option value="contrapartes">Ordenar: Contrapartes</option>
              <option value="meses">Ordenar: Meses activos</option>
              <option value="razon_social">Ordenar: Nombre</option>
            </select>
            <button
              type="button"
              className="btn btn-sm btn-ghost !px-2"
              onClick={() => setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'))}
              title={sortDir === 'desc' ? 'Descendente' : 'Ascendente'}
            >
              {sortDir === 'desc' ? <ArrowDown className="h-4 w-4" /> : <ArrowUp className="h-4 w-4" />}
            </button>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          <span className="label mr-1">Tier</span>
          <button
            type="button"
            className={cn(
              'rounded-md border px-2 py-1 font-mono text-[10px] uppercase tracking-wider transition-colors',
              tierFilter.size === 0 ? 'border-signal/45 bg-signal/10 text-signal-bright' : 'border-line bg-abyss-925 text-mist-500 hover:text-mist-200',
            )}
            onClick={() => setTierFilter(new Set())}
          >
            Todos ({data?.items.length ?? 0})
          </button>
          {ALL_TIERS.map((tier) => {
            const count = tierCounts[tier] ?? 0;
            const active = tierFilter.has(tier);
            return (
              <button
                key={tier}
                type="button"
                disabled={count === 0 && !active}
                onClick={() => toggleTier(tier)}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-md border px-2 py-1 font-mono text-[10px] uppercase tracking-wider transition-all',
                  active
                    ? tierStyle(tier)
                    : count === 0
                      ? 'cursor-not-allowed border-line bg-abyss-925/40 text-mist-600 opacity-50'
                      : 'border-line bg-abyss-925 text-mist-400 hover:border-line-strong hover:text-mist-100',
                )}
              >
                <span className="h-1.5 w-1.5 rounded-full" style={{ background: TIER_COLORS[tier] }} />
                {tier} <span className="nums opacity-70">{count}</span>
              </button>
            );
          })}
          {hasFilters && (
            <button type="button" className="btn btn-xs btn-ghost ml-auto" onClick={clearFilters}>
              <FilterX className="h-3 w-3" /> Limpiar filtros
            </button>
          )}
        </div>
      </Panel>

      <Panel noPadding>
        {state.error && !data ? (
          <ErrorBlock message={state.error} onRetry={state.reload} className="m-4" />
        ) : state.loading && !data ? (
          <div className="space-y-2 p-4">
            {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
              <Skeleton key={i} className="h-11" />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={SlidersHorizontal}
            title="Ninguna empresa coincide con los filtros"
            description="Ajusta el score mínimo, quita algún tier o limpia el buscador para ampliar los resultados."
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
            <div className={cn('overflow-x-auto transition-opacity', state.loading && 'opacity-60')}>
              <table className="table-shell min-w-[1040px]">
                <thead>
                  <tr>
                    <th className="w-10">#</th>
                    <th>
                      <button type="button" className="inline-flex items-center gap-1 hover:text-mist-200" onClick={() => handleSort('razon_social')}>
                        Empresa {sortKey === 'razon_social' && (sortDir === 'desc' ? <ArrowDown className="h-3 w-3" /> : <ArrowUp className="h-3 w-3" />)}
                      </button>
                    </th>
                    <th>Tier</th>
                    {SORTABLE.slice(0, 1).map((col) => (
                      <th key={col.key} className="text-right">
                        <button type="button" className="ml-auto inline-flex items-center gap-1 hover:text-mist-200" onClick={() => handleSort(col.key)}>
                          Score {sortKey === col.key && (sortDir === 'desc' ? <ArrowDown className="h-3 w-3" /> : <ArrowUp className="h-3 w-3" />)}
                        </button>
                      </th>
                    ))}
                    {SORTABLE.slice(1).map((col) => (
                      <th key={col.key} className="hidden text-right md:table-cell">
                        <button type="button" className="ml-auto inline-flex items-center gap-1 hover:text-mist-200" onClick={() => handleSort(col.key)}>
                          {col.label} {sortKey === col.key && (sortDir === 'desc' ? <ArrowDown className="h-3 w-3" /> : <ArrowUp className="h-3 w-3" />)}
                        </button>
                      </th>
                    ))}
                    <th className="hidden text-right lg:table-cell">Última</th>
                    <th className="w-[112px] text-right">Acciones</th>
                  </tr>
                </thead>
                <tbody>
                  {pageRows.map((item, index) => {
                    const globalIndex = (safePage - 1) * pageSize + index;
                    const isWatched = watched.has(item.cod_entidad);
                    const inCompare = compareSet.has(item.cod_entidad);
                    return (
                      <tr key={`${item.cod_entidad}-${item.rol}`} className="cursor-pointer" onClick={() => navigate(`/empresas/${item.cod_entidad}`)}>
                        <td className="nums font-mono text-[10.5px] text-mist-500">{String(globalIndex + 1).padStart(3, '0')}</td>
                        <td className="max-w-[340px]">
                          <div className="line-clamp-1 text-[12.5px] font-medium text-mist-50">{item.razon_social}</div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[10px] text-mist-500">
                            <span className="font-mono">#{item.cod_entidad}</span>
                            <span>{item.estado}</span>
                          </div>
                        </td>
                        <td>
                          <TierBadge tier={item.tier} />
                        </td>
                        <td className="text-right">
                          <div className="flex items-center justify-end gap-2">
                            <div className="hidden w-16 sm:block">
                              <MiniBar value={item.score} max={100} color={TIER_COLORS[item.tier] ?? 'var(--chart-blue)'} height={4} />
                            </div>
                            <span className="nums w-7 text-right font-mono text-[12.5px] font-semibold text-mist-50">{item.score}</span>
                          </div>
                          <div className="nums mt-0.5 font-mono text-[9.5px] text-mist-600">P{fmtDec(item.percentil, 0)}</div>
                        </td>
                        <td className="nums hidden text-right font-mono text-[11.5px] text-mist-200 md:table-cell">{fmtInt(item.total_envios)}</td>
                        <td className="nums hidden text-right font-mono text-[11.5px] text-mist-200 md:table-cell">{fmtCompact(item.total_unidades)}</td>
                        <td className="nums hidden text-right font-mono text-[11.5px] text-mist-300 md:table-cell">{fmtInt(item.contrapartes)}</td>
                        <td className="nums hidden text-right font-mono text-[11.5px] text-mist-300 md:table-cell">{item.meses}</td>
                        <td className="hidden text-right font-mono text-[10.5px] text-mist-500 lg:table-cell">{monthLabel(item.ultima)}</td>
                        <td onClick={(event) => event.stopPropagation()}>
                          <div className="flex items-center justify-end gap-0.5">
                            {canWatch && (
                              <button
                                type="button"
                                className={cn('btn btn-xs btn-ghost !px-1.5', isWatched && 'text-amber')}
                                title={isWatched ? 'Quitar de la watchlist' : 'Añadir a la watchlist'}
                                onClick={() => (isWatched ? void removeWatch(item.cod_entidad) : void addWatch([item.cod_entidad]))}
                              >
                                <Star className={cn('h-3.5 w-3.5', isWatched && 'fill-amber')} />
                              </button>
                            )}
                            {canCompare && (
                              <button
                                type="button"
                                className={cn('btn btn-xs btn-ghost !px-1.5', inCompare && 'text-signal-bright')}
                                title={inCompare ? 'Quitar del comparador' : 'Añadir al comparador'}
                                onClick={() => (inCompare ? removeCompare(item.cod_entidad) : addCompare([item.cod_entidad]))}
                              >
                                <GitCompareArrows className="h-3.5 w-3.5" />
                              </button>
                            )}
                            {canList && (
                              <button
                                type="button"
                                className="btn btn-xs btn-ghost !px-1.5"
                                title="Añadir a una lista"
                                onClick={() => openAddToList([item.cod_entidad], item.razon_social)}
                              >
                                <ListPlus className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-4 py-2 text-[11px] text-mist-500">
              <span className="flex items-center gap-2">
                <Badge className="border-line-strong bg-abyss-700 text-mist-300">{role === 'ORIGEN' ? 'Origen' : 'Destino'}</Badge>
                {data && data.total > data.items.length
                  ? `Top ${fmtInt(data.items.length)} de ${fmtInt(data.total)} entidades (límite de 500 por consulta).`
                  : 'Ranking completo del período.'}
              </span>
              <label className="flex items-center gap-2">
                Filas
                <select
                  className="rounded-md border border-line bg-abyss-925 px-2 py-1 font-mono text-[11px] text-mist-200 outline-none"
                  value={pageSize}
                  onChange={(event) => setPageSize(Number(event.target.value))}
                >
                  <option value={25}>25</option>
                  <option value={50}>50</option>
                  <option value={100}>100</option>
                </select>
              </label>
            </div>
            <Pagination page={safePage} pages={pages} total={filtered.length} pageSize={pageSize} onPage={setPage} />
          </>
        )}
      </Panel>

      <div className="flex items-start gap-2 px-1 text-[10.5px] leading-relaxed text-mist-500">
        <SlidersHorizontal className="mt-0.5 h-3 w-3 shrink-0 text-mist-600" />
        <span>
          {state.data?.methodology ??
            'Score = actividad mensual observada en el mercado (volumen, frecuencia, diversificación, antigüedad, estabilidad y crecimiento). No es una calificación crediticia ni un historial de pagos.'}
        </span>
      </div>
    </div>
  );
}
