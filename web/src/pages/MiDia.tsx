import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowUpRight,
  Banknote,
  Briefcase,
  CalendarClock,
  CheckCircle2,
  Clock,
  Compass,
  MapPin,
  RefreshCw,
  Route,
  ShoppingCart,
  Sun,
  Target,
  Users,
  WifiOff,
} from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { errorMessage, fmtInt, fmtLongDate, fmtShortDateTime, fmtUsd } from '../lib/format';
import { VAULT_KEYS, vaultGet, vaultSet } from '../lib/offlineDb';
import type { SellerTodayResponse } from '../lib/types';
import { Panel, ProgressBar, StatCard } from '../components/ui';

export default function MiDiaPage() {
  const { features } = useAuth();
  const [data, setData] = useState<SellerTodayResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [offline, setOffline] = useState(typeof navigator !== 'undefined' ? !navigator.onLine : false);
  const [fromCache, setFromCache] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await api.get<SellerTodayResponse>('/seller/today');
      setData(response);
      setError(null);
      setFromCache(false);
      await vaultSet(VAULT_KEYS.sellerToday, response).catch(() => undefined);
    } catch (err) {
      const cached = await vaultGet<SellerTodayResponse>(VAULT_KEYS.sellerToday).catch(() => null);
      if (cached) {
        setData(cached);
        setFromCache(true);
        setError(null);
      } else {
        setError(errorMessage(err));
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void (async () => {
      const cached = await vaultGet<SellerTodayResponse>(VAULT_KEYS.sellerToday).catch(() => null);
      if (cached) setData(cached);
    })();
    void load();
  }, [load]);

  useEffect(() => {
    const online = () => setOffline(false);
    const offlineHandler = () => setOffline(true);
    window.addEventListener('online', online);
    window.addEventListener('offline', offlineHandler);
    return () => {
      window.removeEventListener('online', online);
      window.removeEventListener('offline', offlineHandler);
    };
  }, []);

  const ticket = data?.goal;
  const progress = ticket?.progressPct ?? null;

  return (
    <div className="mx-auto max-w-[1300px] space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="label">Panel personal del vendedor</div>
          <h1 className="mt-0.5 flex items-center gap-2 text-[22px] font-semibold text-mist-50">
            <Sun className="h-5 w-5 text-amber" /> Mi día
            {data?.seller?.name ? <span className="text-[14px] font-normal text-mist-400">· {data.seller.name}</span> : null}
          </h1>
          <p className="mt-1 text-[12px] text-mist-400">
            {data?.today ? `${fmtLongDate(new Date(`${data.today}T12:00:00`))} · ` : ''}
            Tu agenda, cartera priorizada, ruta y metas en un solo lugar.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {(offline || fromCache) && (
            <span className="inline-flex items-center gap-1.5 rounded-md border border-amber-400/35 bg-amber-400/10 px-2.5 py-1.5 text-[11px] font-medium text-amber-200">
              <WifiOff className="h-3.5 w-3.5" /> {offline ? 'Sin conexión · última copia local' : 'Mostrando última copia local'}
            </span>
          )}
          <button type="button" className="btn btn-sm" onClick={() => void load()} disabled={loading}>
            <RefreshCw className={loading ? 'h-3.5 w-3.5 animate-spin' : 'h-3.5 w-3.5'} /> Actualizar
          </button>
        </div>
      </div>

      {error && !data && (
        <div className="rounded-xl border border-rose-400/35 bg-rose-400/10 p-4 text-[12px] text-rose-200">
          {error}{' '}
          <button type="button" className="btn btn-xs ml-2" onClick={() => void load()}>Reintentar</button>
        </div>
      )}

      {!data && loading ? (
        <div className="panel flex items-center gap-2 p-6 text-[12px] text-mist-400">
          <RefreshCw className="h-4 w-4 animate-spin" /> Preparando tu día…
        </div>
      ) : data ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              label="Agenda pendiente"
              value={fmtInt(data.activities.pending)}
              sub={`${fmtInt(data.activities.overdue)} atrasada(s) · ${fmtInt(data.activities.today)} para hoy`}
              icon={CalendarClock}
              tone={data.activities.overdue > 0 ? 'neg' : 'signal'}
            />
            <StatCard
              label="Ruta de hoy"
              value={data.route ? `${fmtInt(data.route.visitedStops)} / ${fmtInt(data.route.totalStops)}` : 'Sin ruta'}
              sub={data.route ? data.route.title : 'Planifica tus visitas en Ruta de campo'}
              icon={Route}
              tone="default"
            />
            <StatCard
              label="Clientes en riesgo"
              value={fmtInt(data.clients.atRisk)}
              sub={`de ${fmtInt(data.clients.total)} en tu cartera local`}
              icon={Users}
              tone={data.clients.atRisk > 0 ? 'amber' : 'default'}
            />
            <StatCard
              label="Cumplimiento de meta"
              value={progress === null ? 'Sin meta' : `${progress}%`}
              sub={ticket ? `${ticket.baseLabel} · ${fmtUsd(ticket.salesActualUsd)} de ${fmtUsd(ticket.salesTargetUsd)}` : 'Tu gerente puede asignarla en CRM → Metas'}
              icon={Target}
              tone={progress !== null && progress >= 100 ? 'signal' : 'amber'}
            />
          </div>

          <div className="grid gap-4 xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
            <div className="space-y-4">
              <Panel title="Prioridades de hoy" eyebrow="Paradas pendientes y clientes que requieren atención">
                {data.suggestions.length ? (
                  <ol className="space-y-1.5">
                    {data.suggestions.map((item, index) => (
                      <li key={`${item.kind}-${item.cod_entidad}`} className="flex items-start gap-2.5 rounded-lg border border-line bg-abyss-900/40 px-3 py-2">
                        <span className="nums mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-line-strong bg-abyss-900 text-[10px] font-semibold text-mist-300">
                          {index + 1}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-[12px] font-medium text-mist-100">{item.name}</div>
                          <div className="text-[10.5px] text-mist-500">{item.zone || 'Sin zona'} · {item.reason}</div>
                        </div>
                        <Link to={`/empresas/${encodeURIComponent(item.cod_entidad)}`} className="btn btn-xs btn-ghost shrink-0">
                          Ficha <ArrowUpRight className="h-3 w-3" />
                        </Link>
                      </li>
                    ))}
                  </ol>
                ) : (
                  <p className="rounded-lg border border-dashed border-line px-3 py-4 text-center text-[11.5px] text-mist-500">
                    No hay clientes prioritarios ni paradas pendientes para hoy.
                  </p>
                )}
              </Panel>

              <Panel
                title="Mi agenda"
                eyebrow="Actividades pendientes y próximas"
                actions={
                  <Link to="/crm?tab=agenda" className="btn btn-xs btn-ghost">
                    Abrir agenda <ArrowUpRight className="h-3 w-3" />
                  </Link>
                }
              >
                {data.activities.upcoming.length ? (
                  <ul className="space-y-1.5">
                    {data.activities.upcoming.map((activity) => (
                      <li key={activity.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-abyss-900/40 px-3 py-2">
                        <div className="min-w-0">
                          <div className="truncate text-[12px] font-medium text-mist-100">{activity.title}</div>
                          <div className="text-[10.5px] text-mist-500">
                            {activity.empresa?.razon_social ?? `Entidad #${activity.cod_entidad}`} · {activity.type}
                          </div>
                        </div>
                        <span className="nums shrink-0 rounded border border-line bg-abyss-900 px-2 py-0.5 text-[10px] text-mist-400">
                          {fmtShortDateTime(activity.dueAt)}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="rounded-lg border border-dashed border-line px-3 py-4 text-center text-[11.5px] text-mist-500">
                    Sin actividades pendientes en tu agenda.
                  </p>
                )}
              </Panel>
            </div>

            <div className="space-y-4">
              <Panel title="Mi meta" eyebrow={ticket?.period ? `Período ${ticket.period}` : 'Sin meta asignada'}>
                {ticket ? (
                  <div className="space-y-3">
                    <div className="flex items-end justify-between gap-2">
                      <div>
                        <div className="text-[10px] uppercase tracking-wide text-mist-500">Ventas locales del período</div>
                        <div className="nums text-[20px] font-semibold text-mist-50">{fmtUsd(ticket.salesActualUsd)}</div>
                      </div>
                      <div className="text-right text-[11px] text-mist-400">
                        Meta {fmtUsd(ticket.salesTargetUsd)}
                        <div className="text-[10px] text-mist-500">Base: {ticket.baseLabel}</div>
                      </div>
                    </div>
                    <ProgressBar value={progress ?? 0} color={progress !== null && progress >= 100 ? 'var(--chart-green)' : undefined} />
                    <div className="grid grid-cols-2 gap-2 text-[11px]">
                      <div className="rounded-lg border border-line bg-abyss-900/40 px-2.5 py-2">
                        <div className="text-mist-500">Comisión estimada</div>
                        <div className="nums mt-0.5 font-semibold text-emerald-300">{fmtUsd(ticket.commissionEstimateUsd)}</div>
                        <div className="text-[10px] text-mist-500">{ticket.commissionPct}% sobre ventas</div>
                      </div>
                      <div className="rounded-lg border border-line bg-abyss-900/40 px-2.5 py-2">
                        <div className="text-mist-500">Cobranza propia</div>
                        <div className="nums mt-0.5 font-semibold text-mist-100">{fmtUsd(ticket.collectionActualUsd)}</div>
                        <div className="text-[10px] text-mist-500">
                          {ticket.collectionTargetUsd > 0 ? `Meta ${fmtUsd(ticket.collectionTargetUsd)}` : 'Sin meta de cobranza'}
                        </div>
                      </div>
                    </div>
                  </div>
                ) : (
                  <p className="rounded-lg border border-dashed border-line px-3 py-4 text-center text-[11.5px] text-mist-500">
                    Aún no tienes una meta asignada para este período.
                  </p>
                )}
              </Panel>

              <Panel
                title="Mi ruta de hoy"
                actions={
                  <Link to="/campo" className="btn btn-xs btn-ghost">
                    Ir a campo <ArrowUpRight className="h-3 w-3" />
                  </Link>
                }
              >
                {data.route ? (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2 text-[12px]">
                      <span className="font-medium text-mist-100">{data.route.title}</span>
                      <span className="nums text-[11px] text-mist-400">
                        {data.route.visitedStops}/{data.route.totalStops} visitadas
                      </span>
                    </div>
                    <ProgressBar value={data.route.totalStops ? (data.route.visitedStops / data.route.totalStops) * 100 : 0} />
                    {data.route.pendingStops.length > 0 ? (
                      <ul className="space-y-1">
                        {data.route.pendingStops.map((stop, index) => (
                          <li key={stop.id} className="flex items-center justify-between gap-2 rounded border border-line/70 bg-abyss-900/35 px-2.5 py-1.5 text-[11px]">
                            <span className="truncate text-mist-300">
                              {index + 1}. {stop.name}
                            </span>
                            <span className="shrink-0 text-[10px] text-mist-500">{stop.zone}</span>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-[11px] text-emerald-300">Ruta completada.</p>
                    )}
                  </div>
                ) : (
                  <p className="rounded-lg border border-dashed border-line px-3 py-4 text-center text-[11.5px] text-mist-500">
                    No tienes ruta programada para hoy.
                  </p>
                )}
              </Panel>

              {features.cartEnabled && data.orders && (
                <Panel
                  title="Mis documentos locales"
                  eyebrow="Cotizaciones y pedidos guardados en el dispositivo"
                  actions={
                    <Link to="/pedidos" className="btn btn-xs btn-ghost">
                      Abrir <ArrowUpRight className="h-3 w-3" />
                    </Link>
                  }
                >
                  <div className="grid grid-cols-2 gap-2 text-[11px]">
                    <div className="rounded-lg border border-line bg-abyss-900/40 px-2.5 py-2">
                      <div className="text-mist-500">Cotizaciones abiertas</div>
                      <div className="nums mt-0.5 text-[16px] font-semibold text-amber-200">{fmtInt(data.orders.quotesOpen)}</div>
                    </div>
                    <div className="rounded-lg border border-line bg-abyss-900/40 px-2.5 py-2">
                      <div className="text-mist-500">Pedidos abiertos</div>
                      <div className="nums mt-0.5 text-[16px] font-semibold text-signal-bright">{fmtInt(data.orders.ordersOpen)}</div>
                    </div>
                  </div>
                  {data.orders.recent.length > 0 && (
                    <ul className="mt-2 space-y-1">
                      {data.orders.recent.slice(0, 4).map((doc) => (
                        <li key={doc.id} className="flex items-center justify-between gap-2 text-[11px]">
                          <span className="truncate text-mist-300">{doc.number} · {doc.clientName}</span>
                          <span className="nums shrink-0 text-mist-400">{fmtUsd(doc.totalUsd)}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </Panel>
              )}

              <Panel title="Mi mes local" eyebrow="Resumen propio del mes actual">
                <div className="grid grid-cols-2 gap-2 text-[11px]">
                  <div className="rounded-lg border border-line bg-abyss-900/40 px-2.5 py-2">
                    <div className="flex items-center gap-1.5 text-mist-500"><MapPin className="h-3 w-3" /> Visitas</div>
                    <div className="nums mt-0.5 text-[15px] font-semibold text-mist-100">{fmtInt(data.month.visits)}</div>
                    <div className="text-[10px] text-mist-500">{fmtInt(data.month.effectiveVisits)} efectivas</div>
                  </div>
                  <div className="rounded-lg border border-line bg-abyss-900/40 px-2.5 py-2">
                    <div className="flex items-center gap-1.5 text-mist-500"><Banknote className="h-3 w-3" /> Cobranza</div>
                    <div className="nums mt-0.5 text-[15px] font-semibold text-mist-100">{fmtUsd(data.month.paymentsUsd)}</div>
                    <div className="text-[10px] text-mist-500">{fmtInt(data.month.paymentsCount)} cobro(s)</div>
                  </div>
                  <div className="rounded-lg border border-line bg-abyss-900/40 px-2.5 py-2">
                    <div className="flex items-center gap-1.5 text-mist-500"><Briefcase className="h-3 w-3" /> Pipeline</div>
                    <div className="nums mt-0.5 text-[15px] font-semibold text-mist-100">{fmtUsd(data.month.pipelineOpenUsd)}</div>
                    <div className="text-[10px] text-mist-500">{fmtInt(data.month.openDeals)} oportunidad(es)</div>
                  </div>
                  <div className="rounded-lg border border-line bg-abyss-900/40 px-2.5 py-2">
                    <div className="flex items-center gap-1.5 text-mist-500"><CheckCircle2 className="h-3 w-3" /> Efectividad</div>
                    <div className="nums mt-0.5 text-[15px] font-semibold text-mist-100">
                      {data.month.visits > 0 ? `${Math.round((data.month.effectiveVisits / data.month.visits) * 100)}%` : '—'}
                    </div>
                    <div className="text-[10px] text-mist-500">visitas efectivas</div>
                  </div>
                </div>
              </Panel>

              <Panel title="Clientes en riesgo" eyebrow="Sin visita reciente o con crédito por vencer/vencido">
                {data.clients.risk.length ? (
                  <ul className="space-y-1.5">
                    {data.clients.risk.slice(0, 6).map((client) => (
                      <li key={client.cod_entidad} className="rounded-lg border border-line bg-abyss-900/40 px-3 py-2">
                        <div className="flex items-center justify-between gap-2">
                          <Link to={`/empresas/${encodeURIComponent(client.cod_entidad)}`} className="truncate text-[11.5px] font-medium text-mist-100 hover:text-signal">
                            {client.razon_social}
                          </Link>
                          <span className="shrink-0 text-[10px] text-mist-500">{client.zone}</span>
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px] text-mist-500">
                          <AlertTriangle className="h-3 w-3 text-amber" />
                          {client.reason}
                        </div>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="rounded-lg border border-dashed border-line px-3 py-4 text-center text-[11.5px] text-mist-500">
                    Sin clientes en riesgo en tu cartera local.
                  </p>
                )}
              </Panel>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <Link to="/crm?tab=agenda" className="btn btn-sm"><CalendarClock className="h-3.5 w-3.5" /> Agenda CRM</Link>
            <Link to="/campo" className="btn btn-sm"><Compass className="h-3.5 w-3.5" /> Ruta de campo</Link>
            <Link to="/crm?tab=pipeline" className="btn btn-sm"><Briefcase className="h-3.5 w-3.5" /> Pipeline</Link>
            {features.cartEnabled && <Link to="/pedidos" className="btn btn-sm"><ShoppingCart className="h-3.5 w-3.5" /> Pedidos y cotizaciones</Link>}
            <Link to="/empresas" className="btn btn-sm"><Users className="h-3.5 w-3.5" /> Directorio</Link>
          </div>
        </>
      ) : null}
    </div>
  );
}
