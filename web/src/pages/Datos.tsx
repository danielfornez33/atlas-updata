import { useMemo } from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Database,
  FileText,
  Gauge,
  HardDrive,
  ListTree,
  RefreshCw,
  Server,
  ShieldCheck,
  Timer,
  TriangleAlert,
  Wifi,
} from 'lucide-react';
import { api } from '../lib/api';
import { useAsync } from '../lib/hooks';
import { cn, fmtCompact, fmtDate, fmtInt, fmtPct, statusLabel, timeAgo } from '../lib/format';
import type { DatosData, MetaResponse } from '../lib/types';
import {
  Badge,
  ErrorBlock,
  InlineStat,
  MiniBar,
  Panel,
  ProgressBar,
  Skeleton,
  StatCard,
} from '../components/ui';

const STATUS_COLORS: Record<string, string> = {
  APROBADA: 'var(--status-aprobada)',
  RECIBIDA: 'var(--status-recibida)',
  Abierta: 'var(--status-abierta)',
  Anulada: 'var(--status-anulada)',
};

const CAPABILITIES: Array<{ name: string; data: string; usage: string }> = [
  { name: 'Catálogo maestro', data: 'Entidades, tipo, RIF, ubicación y contacto', usage: 'Directorio, fichas 360, listas y comparador' },
  { name: 'Resumen del mercado', data: 'Volumen histórico, rango temporal, estatus y tipos', usage: 'Terminal, ticker y panel de datos' },
  { name: 'Serie mensual', data: 'Envíos, unidades y entidades activas por rol', usage: 'Terminal · evolución del mercado' },
  { name: 'Rankings y composición', data: 'Top proveedores, compradores, productos, geografía y categorías', usage: 'Terminal · líderes del mercado' },
  { name: 'Actividad por entidad', data: 'Tendencia mensual, contrapartes y señales operativas', usage: 'Ficha 360, alertas y comparador' },
  { name: 'Relaciones comerciales', data: 'Participación de cartera, riesgo de fuga y venta cruzada', usage: 'Oportunidades, ficha 360 y radar de riesgo' },
  { name: 'Proveedores y productos', data: 'Suministro por farmacia, productos recibidos y clientes atendidos', usage: 'Ficha 360 · pestañas de productos y cartera' },
  { name: 'Red comercial', data: 'Grafo de contrapartes y volumen por relación', usage: 'Mapa de red y ficha 360' },
  { name: 'Scoring y benchmark', data: 'Score de actividad, tier, percentiles y comparación con pares', usage: 'Screener, ficha 360, comparador y alertas' },
  { name: 'Concentración y resiliencia', data: 'HHI, proveedores por entidad, nodos críticos y concentración por estado', usage: 'Radar de riesgo' },
  { name: 'Alertas de producto', data: 'Variación de productos entre ventanas consecutivas', usage: 'Radar de riesgo · caídas de producto' },
  { name: 'Trazabilidad de envíos', data: 'Detalle por envío: origen, destino, productos, lotes y cantidades', usage: 'Explorador de envíos y ficha de trazabilidad' },
];

function monthsBetween(fromISO: string | undefined, toISO: string | undefined): number | null {
  if (!fromISO || !toISO) return null;
  const a = /^(\d{4})-(\d{2})/.exec(fromISO);
  const b = /^(\d{4})-(\d{2})/.exec(toISO);
  if (!a || !b) return null;
  return (Number(b[1]) - Number(a[1])) * 12 + (Number(b[2]) - Number(a[2])) + 1;
}

function num(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export default function DatosPage() {
  const state = useAsync<DatosData>(() => api.get<DatosData>('/datos'), []);
  const metaState = useAsync<MetaResponse>(() => api.get<MetaResponse>('/meta'), []);
  const data = state.data;
  const meta = metaState.data;

  const status = (data?.monitor?.status ?? {}) as Record<string, unknown>;
  const top = (data?.monitor ?? {}) as Record<string, unknown>;
  const pick = (key: string): unknown => status[key] ?? top[key];

  const sessions = (pick('sessions') ?? {}) as Record<string, Record<string, unknown>>;
  const checkpoints = (pick('checkpoints') ?? {}) as Record<string, { last_processed?: number; next_id?: number }>;
  const continuous = (pick('continuous') ?? {}) as { forward?: boolean; backward?: boolean; forward_target?: number; backward_floor?: number };
  const power = (pick('power') ?? {}) as { mode?: string; slots?: number; gap?: number };

  const resumen = data?.resumen ?? null;
  const analytics = data?.analyticsStatus ?? null;
  const totalMonthsRange = useMemo(() => monthsBetween(analytics?.coverage.desde, analytics?.coverage.hasta), [analytics]);
  const loadedMonths = analytics ? Number(analytics.coverage.meses) || 0 : 0;
  const coveragePct = totalMonthsRange ? Math.min(100, (loadedMonths / totalMonthsRange) * 100) : 0;

  const typeRows = useMemo(() => (resumen?.distribucion_tipos ?? []).slice(0, 14), [resumen]);
  const maxType = Math.max(1, ...typeRows.map((r) => r.n));
  const totalStatus = (resumen?.distribucion_estatus ?? []).reduce((acc, row) => acc + row.n, 0) || 1;

  const totalEnvios = num(pick('total')) ?? resumen?.envios ?? null;
  const completado = num(pick('total_completado'));
  const noEncontrada = num(pick('total_no_encontrada'));
  const errores = num(pick('total_error'));
  const enviosMin = num(pick('envios_por_minuto'));
  const forwardCoverage = num(pick('forward_coverage')) ?? num(pick('ultimo_fwd'));
  const forwardTarget = continuous.forward_target ?? null;
  const progress = totalEnvios && completado ? (completado / totalEnvios) * 100 : null;

  if (state.loading && !data) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-72" />
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-28" />
          ))}
        </div>
        <div className="grid gap-4 xl:grid-cols-3">
          <Skeleton className="h-96" />
          <Skeleton className="h-96 xl:col-span-2" />
        </div>
      </div>
    );
  }

  if (state.error && !data) {
    return <ErrorBlock message={state.error} onRetry={state.reload} className="mt-10" />;
  }

  return (
    <div className="animate-fade-up space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="label mb-1.5">Sistema · Observabilidad y gobernanza de datos</div>
          <h1 className="text-[24px] font-semibold tracking-[-0.01em] text-mist-50 lg:text-[27px]">Datos &amp; cobertura</h1>
          <p className="mt-1 max-w-2xl text-[12.5px] leading-relaxed text-mist-500">
            Estado de la fuente de datos, cobertura temporal de la analítica, operación del recolector, caché del BFF y
            advertencias metodológicas para interpretar correctamente los datos.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {data?.generatedAt && (
            <span className="hidden font-mono text-[10px] uppercase tracking-[0.12em] text-mist-600 sm:block">
              Actualizado {timeAgo(data.generatedAt)}
            </span>
          )}
          <button type="button" className="btn btn-sm" onClick={() => { state.reload(); metaState.reload(); }} disabled={state.loading}>
            <RefreshCw className={cn('h-3.5 w-3.5', state.loading && 'animate-spin')} /> Actualizar estado
          </button>
        </div>
      </div>

      {data && (
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          <StatCard label="Envíos históricos" value={resumen ? fmtInt(resumen.envios) : '—'} sub={resumen ? `desde ${fmtDate(resumen.fecha_min)}` : undefined} icon={FileText} tone="signal" />
          <StatCard label="Líneas de detalle" value={resumen ? fmtCompact(resumen.detalle) : '—'} sub="producto × lote × envío" icon={ListTree} tone="violet" />
          <StatCard label="Entidades registradas" value={resumen ? fmtInt(resumen.entidades) : '—'} sub={resumen ? `${resumen.distribucion_tipos.length} tipos distintos` : undefined} icon={Database} tone="amber" />
          <StatCard
            label="Corte de los datos"
            value={resumen ? fmtDate(resumen.fecha_max) : '—'}
            sub="fecha/hora máxima observada"
            icon={Timer}
            tone="default"
          />
        </div>
      )}

      <div className="grid gap-4 xl:grid-cols-3">
        {/* Cobertura analítica */}
        <Panel eyebrow="Analítica de mercado" title="Cobertura analítica" icon={Gauge}>
          {analytics ? (
            <div className="space-y-4">
              {!analytics.historical_complete ? (
                <div className="flex items-start gap-2 rounded-lg border border-amber/30 bg-amber/[0.07] px-3 py-2.5 text-[11.5px] leading-relaxed text-amber-soft">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <div>
                    <span className="font-medium">Histórico incompleto.</span> La analítica solo tiene {loadedMonths} meses cargados
                    dentro de un rango que abarca {totalMonthsRange ?? '—'} meses. No asumas series continuas ni compares períodos
                    sin validar la cobertura real.
                  </div>
                </div>
              ) : (
                <div className="flex items-center gap-2 rounded-lg border border-emerald-400/30 bg-emerald-400/[0.06] px-3 py-2.5 text-[11.5px] text-emerald-200">
                  <CheckCircle2 className="h-3.5 w-3.5" /> Histórico marcado como completo por la fuente.
                </div>
              )}

              <div>
                <div className="mb-2 flex items-center justify-between text-[11.5px]">
                  <span className="text-mist-400">Cobertura del rango</span>
                  <span className="nums font-mono text-mist-100">
                    {loadedMonths} / {totalMonthsRange ?? '—'} meses · {fmtPct(coveragePct)}
                  </span>
                </div>
                <ProgressBar value={coveragePct} color={analytics.historical_complete ? 'var(--chart-green)' : 'var(--chart-gold)'} />
                <div className="mt-1.5 flex items-center justify-between font-mono text-[10px] text-mist-500">
                  <span>{analytics.coverage.desde}</span>
                  <span>{analytics.coverage.hasta}</span>
                </div>
              </div>

              <dl className="grid grid-cols-2 gap-2.5">
                <InlineStat label="Meses cargados" value={loadedMonths} hint="meses distintos con agregados" />
                <InlineStat label="Estado" value={analytics.enabled ? 'Activo' : 'Inactivo'} hint="servicio de analítica" />
                <InlineStat label="Watermark" value={<span className="text-[12px]">{fmtDate(analytics.watermark, true)}</span>} hint="última actualización de agregados" />
                <InlineStat label="Último refresco" value={<span className="text-[12px]">{statusLabel(analytics.last_run?.status)}</span>} hint={analytics.last_run?.finished_at ? fmtDate(analytics.last_run.finished_at, true) : 'sin ejecuciones'} />
              </dl>

              <div className="space-y-2 rounded-lg border border-line bg-abyss-925/50 px-3 py-2.5 text-[11.5px]">
                <div className="flex items-start justify-between gap-3">
                  <span className="text-mist-500">Próxima carga histórica</span>
                  <span className="text-right font-mono text-[10.5px] text-mist-200">
                    {analytics.backfill_next ? `${analytics.backfill_next} → ${analytics.backfill_until ?? '—'}` : 'Sin pendientes'}
                  </span>
                </div>
                <div className="flex items-start justify-between gap-3">
                  <span className="text-mist-500">¿Histórico completo?</span>
                  <Badge className={analytics.historical_complete ? 'border-emerald-400/40 bg-emerald-400/10 text-emerald-300' : 'border-amber-400/40 bg-amber-400/10 text-amber-300'}>
                    {analytics.historical_complete ? 'Sí' : 'No'}
                  </Badge>
                </div>
              </div>

              <p className="text-[10.5px] leading-relaxed text-mist-500">
                <span className="text-mist-400">Nota:</span> «coverage.desde» y «coverage.hasta» son el mínimo y máximo de meses
                cargados, no garantizan continuidad. La analítica se reconstruye mes a mes; las tareas de actualización masiva
                requieren permisos de escritura que esta aplicación no utiliza.
              </p>
            </div>
          ) : (
            <p className="text-[12px] text-mist-500">No se pudo consultar el estado analítico.</p>
          )}
        </Panel>

        {/* Recolector */}
        <Panel className="xl:col-span-2" eyebrow="Servicio de actualización" title="Estado del recolector" icon={Server}>
          {!data?.monitor ? (
            <p className="text-[12px] text-mist-500">El estado del recolector no está disponible con la configuración actual (requiere permiso de lectura operativa).</p>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-2">
                <Badge
                  className={pick('running') ? 'border-emerald-400/45 bg-emerald-400/10 text-emerald-300' : 'border-line-strong bg-abyss-700 text-mist-400'}
                  dot={pick('running') ? 'var(--chart-green)' : 'var(--chart-gray)'}
                >
                  {pick('running') ? 'Recolector activo' : 'Recolector detenido'}
                </Badge>
                <Badge className="border-signal/35 bg-signal/[0.08] text-signal-bright">Modo {String(pick('mode') ?? '—')}</Badge>
                {power.mode && <Badge className="border-violet/35 bg-violet/[0.08] text-violet">Power {power.mode} · {power.slots ?? '—'} slots</Badge>}
                {(continuous.forward !== undefined || continuous.backward !== undefined) && (
                  <Badge className="border-line-strong bg-abyss-800 text-mist-300">
                    Forward {continuous.forward ? 'on' : 'off'} · Backward {continuous.backward ? 'on' : 'off'}
                  </Badge>
                )}
                <span className="ml-auto font-mono text-[10px] uppercase tracking-[0.12em] text-mist-600">
                  control de escritura no habilitado
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
                <InlineStat label="Total objetivo" value={fmtInt(totalEnvios)} hint="registros rastreados" />
                <InlineStat label="Completados" value={fmtInt(completado)} hint="registros procesados" />
                <InlineStat label="No encontrados" value={fmtInt(noEncontrada)} hint="sin resultado en la fuente" />
                <InlineStat label="Errores" value={fmtInt(errores)} hint="fallos de captura" />
              </div>

              <div>
                <div className="mb-1.5 flex items-center justify-between text-[11px]">
                  <span className="text-mist-400">Progreso histórico completado</span>
                  <span className="nums font-mono text-mist-200">{progress !== null ? fmtPct(progress, 2) : '—'}</span>
                </div>
                <ProgressBar value={progress ?? 0} color="var(--chart-blue)" />
                <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-[10px] text-mist-500">
                  <span>Ritmo: {fmtInt(enviosMin)} envíos/min</span>
                  <span>Cobertura forward: {fmtInt(forwardCoverage)} / objetivo {fmtInt(forwardTarget)}</span>
                  {power.gap !== undefined && <span>Gap: {fmtInt(power.gap)}</span>}
                </div>
              </div>

              <div className="grid gap-4 lg:grid-cols-2">
                <div>
                  <div className="label mb-2">Sesiones de recolección</div>
                  <div className="overflow-hidden rounded-lg border border-line">
                    <table className="table-shell">
                      <thead>
                        <tr>
                          <th>Dirección</th>
                          <th>Estado</th>
                          <th className="text-right">Workers</th>
                          <th className="text-right">Procesados</th>
                          <th className="text-right">Ritmo</th>
                        </tr>
                      </thead>
                      <tbody>
                        {['FORWARD', 'BACKWARD', 'HISTORICO', ...Object.keys(sessions).filter((k) => !['FORWARD', 'BACKWARD', 'HISTORICO'].includes(k))].map((key) => {
                          const session = sessions[key];
                          if (!session) return null;
                          const running = Boolean(session.running);
                          return (
                            <tr key={key}>
                              <td className="font-mono text-[11px] text-mist-200">{key}</td>
                              <td>
                                <Badge className={running ? 'border-emerald-400/40 bg-emerald-400/10 text-emerald-300' : 'border-line-strong bg-abyss-700 text-mist-400'}>
                                  {running ? 'Activa' : 'Inactiva'}
                                </Badge>
                              </td>
                              <td className="nums text-right font-mono text-[11px] text-mist-300">{num(session.workers) ?? '—'}</td>
                              <td className="nums text-right font-mono text-[11px] text-mist-100">{fmtInt(num(session.processed))}</td>
                              <td className="nums text-right font-mono text-[11px] text-mist-300">{num(session.rate) !== null ? `${num(session.rate)}/min` : '—'}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div>
                  <div className="label mb-2">Checkpoints</div>
                  <div className="overflow-hidden rounded-lg border border-line">
                    <table className="table-shell">
                      <thead>
                        <tr>
                          <th>Checkpoint</th>
                          <th className="text-right">Último procesado</th>
                          <th className="text-right">Próximo ID</th>
                        </tr>
                      </thead>
                      <tbody>
                        {Object.entries(checkpoints).map(([key, cp]) => (
                          <tr key={key}>
                            <td className="font-mono text-[11px] text-mist-200">{key}</td>
                            <td className="nums text-right font-mono text-[11px] text-mist-300">{fmtInt(cp.last_processed)}</td>
                            <td className="nums text-right font-mono text-[11px] text-mist-400">{fmtInt(cp.next_id)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <div className="mt-2.5 grid grid-cols-2 gap-2.5">
                    <div className="rounded-lg border border-line bg-abyss-925/60 px-3 py-2">
                      <div className="label !text-[9px]">Forward target</div>
                      <div className="nums mt-1 font-mono text-[13px] text-mist-100">{fmtInt(forwardTarget)}</div>
                    </div>
                    <div className="rounded-lg border border-line bg-abyss-925/60 px-3 py-2">
                      <div className="label !text-[9px]">Backward floor</div>
                      <div className="nums mt-1 font-mono text-[13px] text-mist-100">{fmtInt(continuous.backward_floor)}</div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}
        </Panel>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        {/* Distribución estatus */}
        <Panel eyebrow="Base histórica" title="Estatus de los envíos" icon={BarChart3}>
          {resumen ? (
            <div className="space-y-4">
              <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-abyss-700">
                {resumen.distribucion_estatus.map((row) => (
                  <div
                    key={row.estatus}
                    title={`${row.estatus}: ${fmtInt(row.n)}`}
                    style={{ width: `${(row.n / totalStatus) * 100}%`, background: STATUS_COLORS[row.estatus] ?? 'var(--chart-gray)' }}
                  />
                ))}
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                {resumen.distribucion_estatus.map((row) => (
                  <div key={row.estatus} className="flex items-center justify-between gap-2 rounded-lg border border-line bg-abyss-925/60 px-3 py-2.5">
                    <span className="flex items-center gap-2 text-[12px] text-mist-200">
                      <span className="h-2 w-2 rounded-full" style={{ background: STATUS_COLORS[row.estatus] ?? 'var(--chart-gray)' }} />
                      {row.estatus}
                    </span>
                    <span className="text-right">
                      <span className="nums block font-mono text-[12px] text-mist-50">{fmtInt(row.n)}</span>
                      <span className="nums block font-mono text-[10px] text-mist-500">{fmtPct((row.n / totalStatus) * 100)}</span>
                    </span>
                  </div>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-line pt-3 text-[11px] text-mist-500">
                <span>Registros de estado: <span className="nums font-mono text-mist-200">{fmtInt(resumen.registros_estado)}</span></span>
                <span>Rango: <span className="font-mono text-[10.5px] text-mist-300">{fmtDate(resumen.fecha_min)} → {fmtDate(resumen.fecha_max)}</span></span>
              </div>
            </div>
          ) : (
            <p className="text-[12px] text-mist-500">Sin resumen disponible.</p>
          )}
        </Panel>

        {/* Tipos */}
        <Panel eyebrow="Catálogo maestro" title="Tipos de entidad registrados" icon={ListTree}>
          {typeRows.length ? (
            <div className="space-y-2.5">
              {typeRows.map((row) => (
                <div key={row.tipo}>
                  <div className="mb-1 flex items-baseline justify-between gap-3">
                    <span className="truncate text-[12px] text-mist-200">{row.tipo}</span>
                    <span className="nums shrink-0 font-mono text-[10.5px] text-mist-400">
                      {fmtInt(row.n)} · {fmtPct((row.n / (resumen?.entidades ?? 1)) * 100)}
                    </span>
                  </div>
                  <MiniBar value={row.n} max={maxType} color="var(--chart-blue)" height={4} />
                </div>
              ))}
              <div className="border-t border-line pt-2.5 text-[10.5px] text-mist-500">
                Mostrando los {typeRows.length} tipos principales de {resumen?.distribucion_tipos.length ?? '—'} en el catálogo.
              </div>
            </div>
          ) : (
            <p className="text-[12px] text-mist-500">Sin distribución de tipos disponible.</p>
          )}
        </Panel>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        {/* BFF / caché */}
        <Panel eyebrow="Backend for Frontend" title="Caché, catálogo y telemetría" icon={HardDrive}>
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-2.5">
              <InlineStat label="Catálogo local" value={`${fmtInt(data?.catalog.count ?? 0)} entidades`} hint={data?.catalog.fetchedAt ? `sincronizado ${fmtDate(data.catalog.fetchedAt, true)}` : 'no sincronizado'} />
              <InlineStat label="Origen del catálogo" value={<span className="text-[13px] uppercase">{data?.catalog.source ?? '—'}</span>} hint={`TTL ${data?.catalog.ttlMinutes ?? '—'} min`} />
              <InlineStat label="Caché en memoria" value={`${fmtInt(data?.cache.entries ?? 0)} entradas`} hint={`${fmtInt(data?.cache.liveEntries ?? 0)} vigentes · ${fmtInt(data?.cache.inflight ?? 0)} en vuelo`} />
              <InlineStat label="Aciertos de caché" value={fmtPct(((data?.cache.hits ?? 0) / Math.max(1, (data?.cache.hits ?? 0) + (data?.cache.misses ?? 0))) * 100)} hint={`${fmtInt(data?.cache.hits)} hits · ${fmtInt(data?.cache.misses)} misses · ${fmtInt(data?.cache.dedup)} deduplicadas`} />
            </div>

            {data?.catalog.staleWarning && (
              <div className="flex items-start gap-2 rounded-lg border border-amber/30 bg-amber/[0.07] px-3 py-2 text-[11px] leading-relaxed text-amber-soft">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {data.catalog.staleWarning}
              </div>
            )}
            {data?.catalog.lastError && !data.catalog.staleWarning && (
              <div className="flex items-start gap-2 rounded-lg border border-rose-400/30 bg-rose-400/[0.06] px-3 py-2 text-[11px] leading-relaxed text-rose-200">
                <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" /> Último error de catálogo: {data.catalog.lastError}
              </div>
            )}

            {data && (
              <div className="grid grid-cols-2 gap-2.5 text-[11.5px]">
                <div className="rounded-lg border border-line bg-abyss-925/50 px-3 py-2.5">
                  <div className="label mb-1.5">Llamadas a la fuente de datos</div>
                  <div className="flex items-baseline justify-between">
                    <span className="text-mist-500">Peticiones</span>
                    <span className="nums font-mono text-mist-100">{fmtInt(data.upstream.upstreamRequests)}</span>
                  </div>
                  <div className="mt-1 flex items-baseline justify-between">
                    <span className="text-mist-500">Errores / reintentos</span>
                    <span className="nums font-mono text-mist-100">{fmtInt(data.upstream.upstreamErrors)} / {fmtInt(data.upstream.upstreamRetries)}</span>
                  </div>
                  <div className="mt-1 flex items-baseline justify-between">
                    <span className="text-mist-500">Latencia media</span>
                    <span className="nums font-mono text-mist-100">{fmtInt(data.upstream.avgMs)} ms</span>
                  </div>
                  {data.upstream.lastError && <div className="mt-1.5 text-[10px] text-rose-300">Último error: {data.upstream.lastError}</div>}
                </div>
                <div className="rounded-lg border border-line bg-abyss-925/50 px-3 py-2.5">
                  <div className="label mb-1.5">Configuración del BFF</div>
                  <div className="flex items-baseline justify-between">
                    <span className="text-mist-500">Clave de la fuente</span>
                    <span className={cn('font-mono text-[10.5px]', meta?.config.keyConfigured ? 'text-emerald-300' : 'text-rose-300')}>
                      {meta?.config.keyConfigured ? 'Configurada (servidor)' : 'No configurada'}
                    </span>
                  </div>
                  <div className="mt-1 flex items-baseline justify-between">
                    <span className="text-mist-500">Conexión</span>
                    <span className={cn('font-mono text-[10.5px]', data.upstream.lastError ? 'text-amber-300' : 'text-emerald-300')}>
                      {data.upstream.lastError ? 'Con incidencias' : 'Operativa'}
                    </span>
                  </div>
                  <div className="mt-1 flex items-baseline justify-between">
                    <span className="text-mist-500">Uptime BFF</span>
                    <span className="nums font-mono text-mist-100">{meta ? `${Math.floor(meta.uptimeSec / 60)} min` : '—'}</span>
                  </div>
                  <div className="mt-1 flex items-baseline justify-between">
                    <span className="text-mist-500">Versión</span>
                    <span className="font-mono text-mist-100">v{meta?.version ?? '1.0.0'}</span>
                  </div>
                </div>
              </div>
            )}

            {meta && (
              <div className="flex flex-wrap gap-1.5 border-t border-line pt-3">
                <span className="label mr-1">TTL de caché</span>
                {Object.entries(meta.config.cacheTtlMinutes).map(([key, value]) => (
                  <span key={key} className="chip font-mono text-[10px]">
                    {key}: {value} min
                  </span>
                ))}
              </div>
            )}
          </div>
        </Panel>

        {/* Gobernanza */}
        <Panel eyebrow="Seguridad y buenas prácticas" title="Gobernanza de la integración" icon={ShieldCheck}>
          <ul className="space-y-2.5 text-[11.5px] leading-relaxed text-mist-400">
            {[
              'La clave de la fuente de datos vive solo en el servidor (server/.env) y nunca se envía al navegador; el frontend consume el BFF local.',
              'Las peticiones a la fuente se cachean con TTL y deduplicación en vuelo; las respuestas del BFF usan Cache-Control: no-store.',
              'Reintentos con backoff exponencial y jitter para 429/5xx/timeouts, respetando Retry-After; sin reintentos para 400/401/403/404/422.',
              'Concurrencia limitada hacia la fuente de datos para no interferir con los procesos internos de actualización; timeouts de 30 s en consultas normales.',
              'El catálogo de entidades se sincroniza en páginas de 5.000 registros y se persiste en disco con TTL de 6 h y respaldo en caché local.',
              'El cliente solo realiza operaciones de lectura: no ejecuta actualizaciones masivas, backfills ni control de procesos.',
              'Datos sensibles (RIF, teléfonos, emails, direcciones, contactos) se muestran solo para gestión comercial interna y no deben publicarse.',
              'Límites de la fuente: 120 solicitudes/minuto de lectura por clave y offset máximo de 5.000.000; el BFF evita ráfagas desde la interfaz.',
            ].map((item) => (
              <li key={item} className="flex items-start gap-2">
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400/80" />
                <span>{item}</span>
              </li>
            ))}
          </ul>

          <div className="mt-4 rounded-lg border border-amber/25 bg-amber/[0.05] p-3.5">
            <div className="mb-2 flex items-center gap-2 text-[11.5px] font-medium text-amber-soft">
              <AlertTriangle className="h-3.5 w-3.5" /> Advertencias de interpretación
            </div>
            <ul className="list-disc space-y-1.5 pl-4 text-[11px] leading-relaxed text-mist-400">
              <li>La analítica se calcula sobre meses agregados y puede estar incompleta; revisa cobertura y «historical_complete».</li>
              <li>«Envíos», «unidades» y «participación» representan despachos observados en el mercado, no ventas al consumidor, inventario ni facturación.</li>
              <li>En rankings de producto las unidades de envío no están disponibles: el agregado mensual no conserva envíos únicos por producto.</li>
              <li>El riesgo de fuga y la cadencia son aproximados (unidad mensual), no fechas exactas de compra.</li>
              <li>Scores, tiers y señales de volumen no son calificación crediticia ni historial de pagos.</li>
              <li>La ausencia de relación en oportunidades no prueba que una farmacia nunca haya sido cliente.</li>
              <li>HHI y nodos críticos miden concentración observada, no exclusividad comercial real.</li>
            </ul>
          </div>
        </Panel>
      </div>

      <Panel eyebrow="Integración" title="Capacidades de datos activas" icon={Wifi} noPadding>
        <div className="overflow-x-auto">
          <table className="table-shell">
            <thead>
              <tr>
                <th>Conector</th>
                <th>Datos que aporta</th>
                <th>Uso en la aplicación</th>
              </tr>
            </thead>
            <tbody>
              {CAPABILITIES.map((item) => (
                <tr key={item.name}>
                  <td className="whitespace-nowrap text-[12px] font-medium text-mist-100">{item.name}</td>
                  <td className="text-[11.5px] text-mist-400">{item.data}</td>
                  <td className="text-[11.5px] text-mist-300">{item.usage}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-4 py-3 text-[10.5px] leading-relaxed text-mist-500">
          <span>
            Todos los conectores son de solo lectura y se consultan a través del BFF local con caché y validación de rutas. Las
            operaciones de escritura sobre la fuente no están expuestas en esta aplicación.
          </span>
          <span className="inline-flex items-center gap-1.5 font-mono uppercase tracking-[0.12em] text-mist-600">
            <Activity className="h-3 w-3" /> Fuente de datos v1.1
          </span>
        </div>
      </Panel>
    </div>
  );
}
