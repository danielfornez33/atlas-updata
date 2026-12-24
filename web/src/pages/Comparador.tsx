import { useMemo, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowUpRight,
  Building2,
  GitCompareArrows,
  Info,
  ListPlus,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import { useAsync } from '../lib/hooks';
import { useApp } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { CHART, TIER_COLORS, tierStyle } from '../lib/constants';
import {
  cn,
  fmtCompact,
  fmtDec,
  fmtInt,
  fmtPctSigned,
  monthLabel,
  signalLabel,
} from '../lib/format';
import type { EntityMetrics, IntelData, Role } from '../lib/types';
import { EntitySearchInput } from '../components/EntitySearchInput';
import {
  Badge,
  EmptyState,
  ErrorBlock,
  LoadingBlock,
  MiniBar,
  ScoreGauge,
  Skeleton,
  Sparkline,
  TierBadge,
} from '../components/ui';

function roleScore(intel: IntelData, role: Role) {
  return intel.scores[role];
}

function roleBenchmark(intel: IntelData, role: Role) {
  return intel.benchmarks[role];
}

function roleTrend(intel: IntelData, role: Role) {
  const rows = (intel.analytics?.trend ?? [])
    .filter((row) => row.rol === role)
    .slice()
    .sort((a, b) => a.month.localeCompare(b.month));
  return rows;
}

function GridRow({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <>
      <div className="sticky left-0 z-10 border-b border-line bg-abyss-850/95 px-4 py-3.5 backdrop-blur">
        <div className="label !text-[9.5px]">{label}</div>
        {hint && <div className="mt-1 text-[10px] leading-snug text-mist-600">{hint}</div>}
      </div>
      {children}
    </>
  );
}

function Cell({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('border-b border-l border-line px-4 py-3.5', className)}>{children}</div>;
}

export default function ComparadorPage() {
  const navigate = useNavigate();
  const { compare, addCompare, removeCompare, clearCompare, workspace, addWatch, removeWatch, openAddToList } = useApp();
  const { can } = useAuth();
  const canWatch = can('alerts.manage');
  const canList = can('crm.manage');
  const canCompanies = can('companies.view');
  const canOpps = can('opportunities.view');
  const codesKey = compare.join(',');

  const state = useAsync<{ meses: number; items: IntelData[] }>(
    () => api.get<{ meses: number; items: IntelData[] }>('/entities/compare', { codes: codesKey, meses: 12 }),
    [codesKey],
    { keepPrevious: true },
  );

  const items = useMemo(() => {
    const raw = state.data?.items ?? [];
    const byCode = new Map(raw.map((item) => [item.cod_entidad, item]));
    return compare.map((code) => byCode.get(code)).filter((x): x is IntelData => Boolean(x));
  }, [state.data, compare]);

  const watched = useMemo(() => new Set((workspace?.watchlist ?? []).map((w) => w.cod_entidad)), [workspace]);

  const hasOrigenScore = items.some((item) => roleScore(item, 'ORIGEN')?.score);
  const hasDestinoScore = items.some((item) => roleScore(item, 'DESTINO')?.score);
  const hasOrigenTrend = items.some((item) => roleTrend(item, 'ORIGEN').length > 0);
  const hasDestinoTrend = items.some((item) => roleTrend(item, 'DESTINO').length > 0);

  const leaders = useMemo(() => {
    const pick = (role: Role) => {
      let best: { intel: IntelData; score: number; tier: string } | null = null;
      for (const item of items) {
        const score = roleScore(item, role);
        if (score && score.score > 0 && (!best || score.score > best.score)) {
          best = { intel: item, score: score.score, tier: score.tier };
        }
      }
      return best;
    };
    return { ORIGEN: pick('ORIGEN'), DESTINO: pick('DESTINO') };
  }, [items]);

  const nameOf = (intel: IntelData) =>
    intel.entity?.razon_social ?? intel.analytics?.entity.razon_social ?? `Entidad #${intel.cod_entidad}`;
  const estadoOf = (intel: IntelData) => intel.entity?.estado ?? intel.analytics?.entity.estado ?? null;
  const ciudadOf = (intel: IntelData) => intel.entity?.ciudad ?? null;

  const gridCols = `210px repeat(${Math.max(items.length, 1)}, minmax(250px, 1fr))`;

  return (
    <div className="animate-fade-up space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="label mb-1.5">Inteligencia · Benchmark lado a lado</div>
          <h1 className="text-[24px] font-semibold tracking-[-0.01em] text-mist-50 lg:text-[27px]">Comparador de empresas</h1>
          <p className="mt-1 max-w-2xl text-[12.5px] leading-relaxed text-mist-500">
            Contrasta hasta 4 empresas en actividad como proveedor y comprador, score, tier, ranking frente a sus pares,
            evolución mensual y señales operativas de los últimos 12 meses.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {compare.length > 0 && (
            <button type="button" className="btn btn-sm" onClick={clearCompare}>
              <Trash2 className="h-3.5 w-3.5" /> Limpiar comparador
            </button>
          )}
        </div>
      </div>

      <div className="panel p-3.5">
        <div className="grid gap-3 lg:grid-cols-12 lg:items-center">
          <div className="lg:col-span-7">
            <div className="label mb-2">Añadir empresa al comparador ({compare.length}/4)</div>
            <EntitySearchInput
              placeholder={compare.length >= 4 ? 'Máximo 4 empresas: quita una para añadir otra…' : 'Buscar empresa por nombre, RIF o código…'}
              onSelect={(entity) => addCompare([entity.cod_entidad])}
              clearOnSelect
              excludeCodes={compare}
            />
          </div>
          <div className="lg:col-span-5">
            {compare.length === 0 ? (
              <p className="text-[11.5px] leading-relaxed text-mist-500">
                Busca empresas arriba o usa el icono del comparador en el directorio, screener, ficha 360 u oportunidades. El
                comparador también está disponible como bandeja flotante en todas las vistas.
              </p>
            ) : (
              <div className="flex flex-wrap gap-1.5 lg:justify-end">
                {compare.map((code) => (
                  <span key={code} className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-abyss-925 px-2.5 py-1.5 font-mono text-[10.5px] text-mist-300">
                    #{code}
                    <button type="button" className="text-mist-500 hover:text-rose-300" onClick={() => removeCompare(code)} aria-label={`Quitar ${code}`}>
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {compare.length === 0 ? (
        <EmptyState
          icon={GitCompareArrows}
          title="Aún no hay empresas en el comparador"
          description="Añade al menos dos empresas para contrastar su actividad, scoring y señales. Puedes agregarlas desde el buscador de arriba o desde cualquier listado del producto."
          className="panel !py-20"
        />
      ) : state.loading && !state.data ? (
        <div className="panel space-y-3 p-5">
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-64 w-full" />
          <Skeleton className="h-48 w-full" />
        </div>
      ) : state.error && !state.data ? (
        <ErrorBlock message={state.error} onRetry={state.reload} />
      ) : items.length === 0 ? (
        <LoadingBlock label="Preparando comparación" />
      ) : (
        <>
          {(leaders.ORIGEN || leaders.DESTINO) && (
            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-line bg-abyss-925/40 px-4 py-3 text-[11.5px] text-mist-400">
              <Info className="h-3.5 w-3.5 shrink-0 text-signal" />
              <span className="label mr-1">Lectura rápida</span>
              {leaders.ORIGEN && (
                <span className="chip">
                  Mayor score proveedor: <span className="font-medium text-mist-100">{nameOf(leaders.ORIGEN.intel)}</span>
                  <span className="font-mono text-signal-bright">{leaders.ORIGEN.score}</span>
                  <TierBadge tier={leaders.ORIGEN.tier} />
                </span>
              )}
              {leaders.DESTINO && (
                <span className="chip">
                  Mayor score comprador: <span className="font-medium text-mist-100">{nameOf(leaders.DESTINO.intel)}</span>
                  <span className="font-mono text-signal-bright">{leaders.DESTINO.score}</span>
                  <TierBadge tier={leaders.DESTINO.tier} />
                </span>
              )}
              <span className="ml-auto font-mono text-[10px] uppercase tracking-[0.12em] text-mist-600">Últimos 12 meses</span>
            </div>
          )}

          <div className="panel overflow-hidden">
            <div className="overflow-x-auto">
              <div className={cn('grid', state.loading && 'opacity-60')} style={{ gridTemplateColumns: gridCols }}>
                {/* Cabecera */}
                <div className="sticky left-0 z-10 border-b border-line bg-abyss-850/95 px-4 py-4 backdrop-blur">
                  <div className="label mb-1.5">Comparación</div>
                  <div className="text-[12.5px] font-semibold text-mist-100">{items.length} empresa(s)</div>
                  <div className="mt-1 text-[10.5px] leading-snug text-mist-500">
                    Los datos se calculan al vuelo con la analítica de mercado en caché (10 min).
                  </div>
                </div>
                {items.map((intel) => {
                  const name = nameOf(intel);
                  const isWatched = watched.has(intel.cod_entidad);
                  const tipo = intel.entity?.tipo ?? intel.analytics?.entity.tipo ?? null;
                  return (
                    <div key={intel.cod_entidad} className="border-b border-l border-line bg-abyss-800/40 px-4 py-4">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex min-w-0 items-start gap-2.5">
                          <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-signal/25 bg-signal/[0.08]">
                            <Building2 className="h-4 w-4 text-signal" />
                          </span>
                          <div className="min-w-0">
                            {canCompanies ? (
                              <button
                                type="button"
                                onClick={() => navigate(`/empresas/${intel.cod_entidad}`)}
                                className="line-clamp-2 text-left text-[13px] font-semibold leading-snug text-mist-50 hover:text-signal-bright"
                              >
                                {name}
                              </button>
                            ) : (
                              <div className="line-clamp-2 text-[13px] font-semibold leading-snug text-mist-50">{name}</div>
                            )}
                            <div className="mt-1 flex flex-wrap items-center gap-1.5">
                              <span className="font-mono text-[10px] text-mist-500">#{intel.cod_entidad}</span>
                              {tipo && <Badge className="border-line-strong bg-abyss-800 text-mist-300">{tipo}</Badge>}
                            </div>
                          </div>
                        </div>
                        <button
                          type="button"
                          className="btn btn-xs btn-ghost !px-1.5 hover:text-rose-300"
                          title="Quitar del comparador"
                          onClick={() => removeCompare(intel.cod_entidad)}
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <div className="mt-3 flex flex-wrap items-center gap-1.5">
                        {canWatch && (
                          <button
                            type="button"
                            className={cn('btn btn-xs', isWatched && 'btn-amber')}
                            onClick={() => (isWatched ? void removeWatch(intel.cod_entidad) : void addWatch([intel.cod_entidad]))}
                          >
                            <Star className={cn('h-3 w-3', isWatched && 'fill-amber')} /> {isWatched ? 'Vigilando' : 'Vigilar'}
                          </button>
                        )}
                        {canList && (
                          <button type="button" className="btn btn-xs" onClick={() => openAddToList([intel.cod_entidad], name)}>
                            <ListPlus className="h-3 w-3" /> Lista
                          </button>
                        )}
                        {canCompanies && (
                          <button type="button" className="btn btn-xs" onClick={() => navigate(`/empresas/${intel.cod_entidad}`)}>
                            Ficha 360 <ArrowUpRight className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}

                {/* Identidad */}
                <GridRow label="Tipo de entidad">
                  {items.map((intel) => (
                    <Cell key={intel.cod_entidad}>
                      <span className="text-[12px] text-mist-200">{intel.entity?.tipo ?? intel.analytics?.entity.tipo ?? '—'}</span>
                    </Cell>
                  ))}
                </GridRow>
                <GridRow label="Ubicación">
                  {items.map((intel) => (
                    <Cell key={intel.cod_entidad}>
                      <span className="text-[12px] text-mist-200">
                        {estadoOf(intel) ?? '—'}
                        {ciudadOf(intel) ? <span className="text-mist-500"> · {ciudadOf(intel)}</span> : null}
                      </span>
                    </Cell>
                  ))}
                </GridRow>
                <GridRow label="RIF">
                  {items.map((intel) => (
                    <Cell key={intel.cod_entidad}>
                      <span className="font-mono text-[11.5px] text-mist-300">{intel.entity?.rif ?? intel.analytics?.entity.rif ?? '—'}</span>
                    </Cell>
                  ))}
                </GridRow>

                {/* Score ORIGEN */}
                {hasOrigenScore && (
                  <>
                    <GridRow label="Score como proveedor" hint="Rol ORIGEN · actividad de mercado">
                      {items.map((intel) => {
                        const score = roleScore(intel, 'ORIGEN');
                        const bench = roleBenchmark(intel, 'ORIGEN');
                        const active = score && score.score > 0;
                        return (
                          <Cell key={intel.cod_entidad}>
                            {active ? (
                              <div className="flex items-center gap-3">
                                <ScoreGauge score={score.score} tier={score.tier} label="ORIGEN" size={78} />
                                <div className="min-w-0">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <TierBadge tier={score.tier} />
                                    <span className="font-mono text-[10px] text-mist-500">P{fmtDec(score.percentil, 1)}</span>
                                  </div>
                                  {bench && bench.ranking.de > 0 && (
                                    <div className="mt-1.5 text-[10.5px] leading-snug text-mist-400">
                                      Puesto <span className="font-mono text-mist-100">#{bench.ranking.posicion}</span> de{' '}
                                      <span className="font-mono text-mist-100">{bench.ranking.de}</span> peers
                                      <span className="block text-mist-500">{bench.peer_group.criterio.split(';')[0]}</span>
                                    </div>
                                  )}
                                </div>
                              </div>
                            ) : (
                              <span className="text-[11.5px] text-mist-600">Sin actividad como proveedor</span>
                            )}
                          </Cell>
                        );
                      })}
                    </GridRow>
                    <GridRow label="Volumen como proveedor" hint="Envíos, unidades y contrapartes">
                      {items.map((intel) => {
                        const score = roleScore(intel, 'ORIGEN');
                        const active = score && score.score > 0;
                        return (
                          <Cell key={intel.cod_entidad}>
                            {active ? (
                              <div className="space-y-2">
                                <div className="flex items-baseline justify-between gap-2">
                                  <span className="text-[10.5px] text-mist-500">Envíos</span>
                                  <span className="nums font-mono text-[12px] text-mist-50">{fmtInt(score.total_envios)}</span>
                                </div>
                                <div className="flex items-baseline justify-between gap-2">
                                  <span className="text-[10.5px] text-mist-500">Unidades</span>
                                  <span className="nums font-mono text-[12px] text-mist-50">{fmtCompact(score.total_unidades)}</span>
                                </div>
                                <div className="flex items-baseline justify-between gap-2">
                                  <span className="text-[10.5px] text-mist-500">Contrapartes</span>
                                  <span className="nums font-mono text-[12px] text-mist-50">{fmtInt(score.contrapartes)}</span>
                                </div>
                                <div className="flex items-baseline justify-between gap-2">
                                  <span className="text-[10.5px] text-mist-500">Meses activos</span>
                                  <span className="nums font-mono text-[12px] text-mist-50">{score.meses} / 12</span>
                                </div>
                              </div>
                            ) : (
                              <span className="text-[11.5px] text-mist-600">—</span>
                            )}
                          </Cell>
                        );
                      })}
                    </GridRow>
                  </>
                )}

                {/* Score DESTINO */}
                {hasDestinoScore && (
                  <>
                    <GridRow label="Score como comprador" hint="Rol DESTINO · actividad de mercado">
                      {items.map((intel) => {
                        const score = roleScore(intel, 'DESTINO');
                        const bench = roleBenchmark(intel, 'DESTINO');
                        const active = score && score.score > 0;
                        return (
                          <Cell key={intel.cod_entidad}>
                            {active ? (
                              <div className="flex items-center gap-3">
                                <ScoreGauge score={score.score} tier={score.tier} label="DESTINO" size={78} />
                                <div className="min-w-0">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <TierBadge tier={score.tier} />
                                    <span className="font-mono text-[10px] text-mist-500">P{fmtDec(score.percentil, 1)}</span>
                                  </div>
                                  {bench && bench.ranking.de > 0 && (
                                    <div className="mt-1.5 text-[10.5px] leading-snug text-mist-400">
                                      Puesto <span className="font-mono text-mist-100">#{bench.ranking.posicion}</span> de{' '}
                                      <span className="font-mono text-mist-100">{bench.ranking.de}</span> peers
                                    </div>
                                  )}
                                </div>
                              </div>
                            ) : (
                              <span className="text-[11.5px] text-mist-600">Sin actividad como comprador</span>
                            )}
                          </Cell>
                        );
                      })}
                    </GridRow>
                    <GridRow label="Volumen como comprador" hint="Envíos, unidades y contrapartes">
                      {items.map((intel) => {
                        const score = roleScore(intel, 'DESTINO');
                        const active = score && score.score > 0;
                        return (
                          <Cell key={intel.cod_entidad}>
                            {active ? (
                              <div className="space-y-2">
                                <div className="flex items-baseline justify-between gap-2">
                                  <span className="text-[10.5px] text-mist-500">Envíos</span>
                                  <span className="nums font-mono text-[12px] text-mist-50">{fmtInt(score.total_envios)}</span>
                                </div>
                                <div className="flex items-baseline justify-between gap-2">
                                  <span className="text-[10.5px] text-mist-500">Unidades</span>
                                  <span className="nums font-mono text-[12px] text-mist-50">{fmtCompact(score.total_unidades)}</span>
                                </div>
                                <div className="flex items-baseline justify-between gap-2">
                                  <span className="text-[10.5px] text-mist-500">Contrapartes</span>
                                  <span className="nums font-mono text-[12px] text-mist-50">{fmtInt(score.contrapartes)}</span>
                                </div>
                                <div className="flex items-baseline justify-between gap-2">
                                  <span className="text-[10.5px] text-mist-500">Meses activos</span>
                                  <span className="nums font-mono text-[12px] text-mist-50">{score.meses} / 12</span>
                                </div>
                              </div>
                            ) : (
                              <span className="text-[11.5px] text-mist-600">—</span>
                            )}
                          </Cell>
                        );
                      })}
                    </GridRow>
                  </>
                )}

                {/* Componentes */}
                {hasOrigenScore && (
                  <GridRow label="Componentes del score" hint="ORIGEN · 0 a 100">
                    {items.map((intel) => {
                      const comps = roleScore(intel, 'ORIGEN')?.componentes;
                      return (
                        <Cell key={intel.cod_entidad}>
                          {comps ? (
                            <div className="space-y-2">
                              {(
                                [
                                  ['volumen', 'Volumen'],
                                  ['frecuencia', 'Frecuencia'],
                                  ['diversificacion', 'Diversificación'],
                                  ['antiguedad', 'Antigüedad'],
                                  ['estabilidad', 'Estabilidad'],
                                  ['crecimiento', 'Crecimiento'],
                                ] as Array<[keyof typeof comps, string]>
                              ).map(([key, label]) => (
                                <div key={key}>
                                  <div className="mb-1 flex items-center justify-between gap-2 text-[10.5px]">
                                    <span className="text-mist-400">{label}</span>
                                    <span className="nums font-mono text-mist-300">{fmtDec(comps[key], 1)}</span>
                                  </div>
                                  <MiniBar value={comps[key]} max={100} color={comps[key] >= 65 ? CHART.signal : comps[key] >= 35 ? CHART.amber : CHART.neg} height={3} />
                                </div>
                              ))}
                            </div>
                          ) : (
                            <span className="text-[11.5px] text-mist-600">Sin score como proveedor</span>
                          )}
                        </Cell>
                      );
                    })}
                  </GridRow>
                )}

                {/* Tendencias */}
                {hasOrigenTrend && (
                  <GridRow label="Tendencia envíos (proveedor)" hint="Serie mensual · últimos 12 meses">
                    {items.map((intel) => {
                      const rows = roleTrend(intel, 'ORIGEN');
                      const values = rows.map((r) => r.envios);
                      const latest = rows[rows.length - 1];
                      const prev = rows[rows.length - 2];
                      const delta = latest && prev && prev.envios > 0 ? ((latest.envios - prev.envios) / prev.envios) * 100 : null;
                      return (
                        <Cell key={intel.cod_entidad}>
                          {rows.length ? (
                            <div>
                              <div className="flex items-end justify-between gap-3">
                                <Sparkline values={values} color={CHART.signal} width={130} height={38} />
                                <div className="text-right">
                                  <div className="nums font-mono text-[13px] font-semibold text-mist-50">{fmtInt(latest?.envios ?? 0)}</div>
                                  <div className={cn('nums font-mono text-[10px]', delta !== null && delta < 0 ? 'text-neg' : delta !== null && delta > 0 ? 'text-pos' : 'text-mist-500')}>
                                    {fmtPctSigned(delta)}
                                  </div>
                                </div>
                              </div>
                              <div className="mt-2 flex items-center justify-between font-mono text-[9.5px] text-mist-500">
                                <span>{monthLabel(rows[0]?.month)}</span>
                                <span>{rows.length} mes(es)</span>
                                <span>{monthLabel(latest?.month)}</span>
                              </div>
                            </div>
                          ) : (
                            <span className="text-[11.5px] text-mist-600">Sin serie como proveedor</span>
                          )}
                        </Cell>
                      );
                    })}
                  </GridRow>
                )}

                {hasDestinoTrend && (
                  <GridRow label="Tendencia unidades (comprador)" hint="Serie mensual · últimos 12 meses">
                    {items.map((intel) => {
                      const rows = roleTrend(intel, 'DESTINO');
                      const values = rows.map((r) => r.unidades);
                      const latest = rows[rows.length - 1];
                      const prev = rows[rows.length - 2];
                      const delta = latest && prev && prev.unidades > 0 ? ((latest.unidades - prev.unidades) / prev.unidades) * 100 : null;
                      return (
                        <Cell key={intel.cod_entidad}>
                          {rows.length ? (
                            <div>
                              <div className="flex items-end justify-between gap-3">
                                <Sparkline values={values} color={CHART.violet} width={130} height={38} />
                                <div className="text-right">
                                  <div className="nums font-mono text-[13px] font-semibold text-mist-50">{fmtCompact(latest?.unidades ?? 0)}</div>
                                  <div className={cn('nums font-mono text-[10px]', delta !== null && delta < 0 ? 'text-neg' : delta !== null && delta > 0 ? 'text-pos' : 'text-mist-500')}>
                                    {fmtPctSigned(delta)}
                                  </div>
                                </div>
                              </div>
                              <div className="mt-2 flex items-center justify-between font-mono text-[9.5px] text-mist-500">
                                <span>{monthLabel(rows[0]?.month)}</span>
                                <span>{rows.length} mes(es)</span>
                                <span>{monthLabel(latest?.month)}</span>
                              </div>
                            </div>
                          ) : (
                            <span className="text-[11.5px] text-mist-600">Sin serie como comprador</span>
                          )}
                        </Cell>
                      );
                    })}
                  </GridRow>
                )}

                {/* Señales */}
                <GridRow label="Señales operativas" hint="Últimos 12 meses · rol destino">
                  {items.map((intel) => {
                    const signals = intel.analytics?.signals;
                    return (
                      <Cell key={intel.cod_entidad}>
                        {signals ? (
                          <div className="space-y-1.5 text-[11.5px]">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-mist-500">Meses con actividad</span>
                              <span className="nums font-mono text-mist-100">{signals.meses_con_actividad} / 12</span>
                            </div>
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-mist-500">Compras promedio / máx.</span>
                              <span className="nums font-mono text-mist-100">
                                {fmtDec(signals.compras_promedio, 1)} / {fmtInt(signals.compras_maximas)}
                              </span>
                            </div>
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-mist-500">Proveedores promedio</span>
                              <span className="nums font-mono text-mist-100">{fmtDec(signals.proveedores_promedio, 1)}</span>
                            </div>
                            <div className="flex items-center justify-between gap-2 pt-1">
                              <span className="text-mist-500">Señal de volumen</span>
                              <Badge
                                className={
                                  signals.senal_volumen.includes('alerta')
                                    ? 'border-amber/45 bg-amber/10 text-amber'
                                    : 'border-emerald-400/40 bg-emerald-400/10 text-emerald-300'
                                }
                              >
                                {signalLabel(signals.senal_volumen)}
                              </Badge>
                            </div>
                          </div>
                        ) : (
                          <span className="text-[11.5px] text-mist-600">Sin señales disponibles</span>
                        )}
                      </Cell>
                    );
                  })}
                </GridRow>

                {/* Benchmarks comparativos */}
                <GridRow label="Benchmark vs. pares" hint="Percentil por factor (ORIGEN)">
                  {items.map((intel) => {
                    const comps = roleBenchmark(intel, 'ORIGEN')?.comparativos ?? [];
                    const active = comps.some((c) => c.factor);
                    return (
                      <Cell key={intel.cod_entidad}>
                        {comps.length ? (
                          <div className="space-y-2">
                            {comps.map((comp) => (
                              <div key={comp.factor}>
                                <div className="mb-1 flex items-center justify-between gap-2 text-[10.5px]">
                                  <span className="text-mist-400">
                                    {comp.factor === 'total_envios' ? 'Envíos' : comp.factor === 'total_unidades' ? 'Unidades' : comp.factor === 'contrapartes' ? 'Contrapartes' : comp.factor}
                                  </span>
                                  <span className="nums font-mono text-mist-300">
                                    P{fmtDec(comp.percentil, 0)} · {fmtCompact(comp.valor)}
                                  </span>
                                </div>
                                <MiniBar value={comp.percentil} max={100} color={comp.percentil >= 75 ? CHART.pos : comp.percentil >= 40 ? CHART.signal : CHART.amber} height={3} />
                              </div>
                            ))}
                          </div>
                        ) : (
                          <span className="text-[11.5px] text-mist-600">{active ? '—' : 'Sin benchmark como proveedor'}</span>
                        )}
                      </Cell>
                    );
                  })}
                </GridRow>

                {/* Acciones */}
                <GridRow label="Siguiente paso">
                  {items.map((intel) => (
                    <Cell key={intel.cod_entidad} className="!border-b-0">
                      <div className="flex flex-wrap gap-1.5">
                        {canCompanies && (
                          <button type="button" className="btn btn-xs btn-primary" onClick={() => navigate(`/empresas/${intel.cod_entidad}`)}>
                            Abrir ficha 360 <ArrowUpRight className="h-3 w-3" />
                          </button>
                        )}
                        {canOpps && (
                          <button type="button" className="btn btn-xs" onClick={() => navigate(`/oportunidades?cod=${encodeURIComponent(intel.cod_entidad)}`)}>
                            Oportunidades
                          </button>
                        )}
                      </div>
                    </Cell>
                  ))}
                </GridRow>
              </div>
            </div>
          </div>

          <div className="flex items-start gap-2 px-1 text-[10.5px] leading-relaxed text-mist-500">
            <Info className="mt-0.5 h-3 w-3 shrink-0 text-mist-600" />
            <span>
              Los scores, tiers y comparativos miden actividad observada en el mercado durante los últimos 12 meses; no son una
              calificación crediticia ni un historial de pagos. «Envíos» y «unidades» representan despachos observados, no ventas
              al consumidor. La cobertura analítica es parcial: contrasta siempre los períodos.
            </span>
          </div>
        </>
      )}
    </div>
  );
}
