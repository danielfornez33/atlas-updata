import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Banknote,
  BatteryCharging,
  CalendarDays,
  Camera,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  CreditCard,
  Download,
  Gauge,
  Image as ImageIcon,
  Loader2,
  Lock,
  Mail,
  MapPin,
  MessageCircle,
  Navigation,
  Package,
  Pencil,
  Phone,
  Plus,
  RefreshCw,
  Route,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  Users,
  Wallet,
  Wifi,
  WifiOff,
  type LucideIcon,
} from 'lucide-react';
import { api } from '../lib/api';
import { useApp } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { useCredits } from '../context/CreditsContext';
import { cn, errorMessage, fmtInt, fmtShortDateTime, timeAgo } from '../lib/format';
import { newLocalId, useFieldEngine, type FieldEngine, type PendingItem } from '../lib/fieldOffline';
import { costMultiplierFor, fieldCostFor } from '../lib/credits';
import {
  caracasToday,
  creditMeta,
  daysSinceIso,
  fmtDayLabel,
  fmtFieldBs,
  fmtFieldDate,
  fmtFieldDateTime,
  fmtFieldDuration,
  fmtFieldUsd,
  mapsUrl,
  outcomeMeta,
  shiftDay,
  waPhoneUrl,
  wazeUrl,
  zoneOfClient,
} from '../lib/fieldUi';
import type { CostTable, FieldClient, FieldProspect, FieldRoute } from '../lib/types';
import { parseCsvRecords } from '../lib/csv';
import { EmptyState, ErrorBlock, LoadingBlock, Panel, Spinner } from '../components/ui';
import { RouteMap } from '../components/field/RouteMap';
import {
  CreditModal,
  InventoryCreateModal,
  InventoryEditModal,
  PaymentModal,
  ProspectModal,
  VisitModal,
  type CreditTarget,
  type VisitTarget,
} from '../components/field/FieldModals';
import { RoutePlannerModal } from '../components/field/RoutePlannerModal';
import { SupervisionTab } from '../components/field/SupervisionTab';

type TabId = 'rutero' | 'cartera' | 'prospectos' | 'cobranza' | 'inventario' | 'supervision';
type RevealField = 'email' | 'telefonos' | 'contacto';

const TABS: Array<{ id: TabId; label: string; icon: LucideIcon; superOnly?: boolean }> = [
  { id: 'rutero', label: 'Rutero', icon: Route },
  { id: 'cartera', label: 'Cartera', icon: Users },
  { id: 'prospectos', label: 'Prospectos', icon: MapPin },
  { id: 'cobranza', label: 'Cobranza', icon: Banknote },
  { id: 'inventario', label: 'Inventario', icon: Package },
  { id: 'supervision', label: 'Supervisión', icon: Gauge, superOnly: true },
];

const KIND_LABEL: Record<PendingItem['kind'], string> = {
  route: 'Ruta',
  photo: 'Adjunto',
  prospect: 'Prospecto',
  visit: 'Visita',
  payment: 'Cobro',
  order: 'Documento local',
};

function pendingItemLabel(item: PendingItem): string {
  const payload = item.payload;
  if (item.kind === 'route') return `Ruta «${String(payload.title ?? payload.id ?? '')}»`;
  if (item.kind === 'photo') {
    const kind = String(payload.kind ?? 'evidencia');
    const approxKb = Math.round(((String(payload.dataUrl ?? '').length * 0.75) / 1024)) || 0;
    return `${kind === 'audio' ? 'Nota de voz' : kind === 'fachada' ? 'Foto de fachada' : 'Foto de evidencia'} (~${approxKb} KB)`;
  }
  if (item.kind === 'prospect') return `Prospecto «${String(payload.name ?? payload.id ?? '')}»`;
  if (item.kind === 'visit') return `Visita a ${String(payload.clientName ?? payload.id ?? '')}`;
  if (item.kind === 'order') return `Documento local de ${String(payload.clientName ?? payload.id ?? '')}`;
  return `Cobro a ${String(payload.clientName ?? payload.id ?? '')}`;
}

/* ------------------------------------------------------------------ */
/* Página principal                                                     */
/* ------------------------------------------------------------------ */

export default function CampoPage() {
  const { can } = useAuth();
  const { toast } = useApp();
  const { reveal, wallet } = useCredits();
  const [searchParams, setSearchParams] = useSearchParams();
  const canManage = can('field.manage');
  const canSupervise = can('field.supervise');

  const engine = useFieldEngine({ enabled: true });
  const data = engine.data;

  const visibleTabs = useMemo(() => TABS.filter((tab) => !tab.superOnly || canSupervise), [canSupervise]);
  const tabParam = searchParams.get('tab');
  const activeTab: TabId = visibleTabs.some((tab) => tab.id === tabParam) ? (tabParam as TabId) : 'rutero';
  const setTab = (tab: TabId) => {
    const next = new URLSearchParams(searchParams);
    next.set('tab', tab);
    setSearchParams(next, { replace: true });
  };

  const [selectedDate, setSelectedDate] = useState(() => engine.data?.today ?? caracasToday());
  const [visitTarget, setVisitTarget] = useState<VisitTarget | null>(null);
  const [plannerOpen, setPlannerOpen] = useState(false);
  const [prospectOpen, setProspectOpen] = useState(false);
  const [paymentOpen, setPaymentOpen] = useState(false);
  const [creditModal, setCreditModal] = useState<{ target: CreditTarget | null } | null>(null);
  const [inventorySku, setInventorySku] = useState<string | null>(null);
  const [revealing, setRevealing] = useState<string | null>(null);
  const [showQueue, setShowQueue] = useState(false);

  useEffect(() => {
    if (!selectedDate) setSelectedDate(engine.data?.today ?? caracasToday());
  }, [engine.data?.today, selectedDate]);

  const handleDownload = async () => {
    if (!engine.online) {
      toast('Sin conexión. Se está usando la cartera descargada en el dispositivo.', 'error');
      return;
    }
    const fresh = await engine.download();
    if (fresh) toast('Cartera, rutas, inventario y crédito descargados para uso offline.', 'success');
    else toast(engine.error ?? 'No se pudo descargar la cartera.', 'error');
  };

  const handleSync = async () => {
    if (!engine.online) {
      toast('Sin conexión. Los cambios quedan cifrados en la cola local del dispositivo.', 'error');
      return;
    }
    if (engine.pending.length === 0) {
      await engine.refresh();
      toast('Todo está sincronizado. Cartera actualizada.', 'success');
      return;
    }
    const result = await engine.syncNow();
    if (result) {
      if (result.errors > 0) {
        toast(`${result.synced} registro(s) sincronizados; ${result.errors} con error. Revisa la cola pendiente.`, 'error');
      } else {
        toast(`${result.synced} registro(s) sincronizados correctamente.`, 'success');
      }
    } else {
      toast('No se pudo sincronizar ahora. Se reintentará automáticamente al recuperar señal.', 'error');
    }
  };

  const handleReveal = async (client: FieldClient, field: RevealField) => {
    if (!engine.online) {
      toast('Necesitas conexión para revelar datos de contacto.', 'error');
      return;
    }
    const key = `${client.cod_entidad}:${field}`;
    if (revealing) return;
    setRevealing(key);
    try {
      const result = await reveal(client.cod_entidad, field);
      toast(
        result.charged > 0
          ? `Dato revelado por ${result.charged} crédito${result.charged === 1 ? '' : 's'}. Ya queda disponible en tu cartera offline.`
          : 'Dato ya revelado anteriormente.',
        'success',
      );
      await engine.refresh();
    } catch (error) {
      toast(errorMessage(error), 'error');
    } finally {
      setRevealing(null);
    }
  };

  const photoSrc = useCallback(
    (id: string): string | null => {
      const pendingPhoto = engine.pendingPhotos.get(id);
      if (pendingPhoto) return pendingPhoto;
      if (!engine.online) return null;
      return `/api/field/photos/${encodeURIComponent(id)}`;
    },
    [engine.online, engine.pendingPhotos],
  );

  const pendingCount = engine.pending.length;
  const lastDownloadLabel = engine.lastDownloadAt ? timeAgo(new Date(engine.lastDownloadAt).toISOString()) : 'Nunca';
  const lastSyncLabel = engine.lastSyncAt ? timeAgo(engine.lastSyncAt) : 'Sin sincronizar';

  return (
    <div className="space-y-4">
      {/* Encabezado */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="label mb-1">Operación de campo · Venezuela</div>
          <h1 className="flex items-center gap-2 text-[21px] font-semibold tracking-[-0.02em] text-mist-50">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-signal/35 bg-signal/10 text-signal">
              <Route className="h-4.5 w-4.5" />
            </span>
            Ruta de campo
          </h1>
          <p className="mt-1 max-w-3xl text-[12px] leading-relaxed text-mist-500">
            Autonomía total sin internet: cartera y rutero en el dispositivo, cola cifrada de visitas, prospectos y cobranza
            multimoneda; geocercas verificadas, crédito e inventario en tiempo real.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => void handleDownload()}
            disabled={engine.downloading || !engine.online}
            title={engine.online ? 'Descargar cartera, rutas, inventario y crédito para uso offline' : 'Requiere conexión para descargar'}
          >
            {engine.downloading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
            {engine.downloading ? 'Descargando…' : 'Descargar cartera offline'}
          </button>
          <button
            type="button"
            className="btn btn-sm btn-primary"
            onClick={() => void handleSync()}
            disabled={engine.syncing || !engine.online}
            title="Sincronizar ahora la cola cifrada"
          >
            {engine.syncing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
            Sincronizar
            {pendingCount > 0 && (
              <span className="nums ml-0.5 rounded bg-black/20 px-1.5 py-0.5 text-[10px] font-semibold">
                {pendingCount}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* Barra de estado offline */}
      <div className="rounded-xl border border-line bg-abyss-850/60 p-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[11.5px]">
          <span
            className={cn(
              'inline-flex items-center gap-1.5 rounded-md border px-2 py-1 font-semibold',
              engine.online
                ? 'border-emerald-400/35 bg-emerald-400/10 text-emerald-200'
                : 'border-amber-400/40 bg-amber-400/10 text-amber-200',
            )}
          >
            {engine.online ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
            {engine.online ? 'En línea' : 'Sin conexión · trabajando offline'}
          </span>
          <span className="inline-flex items-center gap-1.5 text-mist-400">
            <Clock className="h-3.5 w-3.5" />
            Cartera: <span className="font-medium text-mist-200">{lastDownloadLabel}</span>
          </span>
          <span className="inline-flex items-center gap-1.5 text-mist-400">
            <RefreshCw className="h-3.5 w-3.5" />
            Última sincronización: <span className="font-medium text-mist-200">{lastSyncLabel}</span>
          </span>
          <span
            className={cn(
              'inline-flex items-center gap-1.5 rounded-md border px-2 py-1',
              engine.encryptionAvailable
                ? 'border-emerald-400/30 bg-emerald-400/[0.07] text-emerald-200'
                : 'border-rose-400/35 bg-rose-400/10 text-rose-200',
            )}
          >
            {engine.encryptionAvailable ? <ShieldCheck className="h-3.5 w-3.5" /> : <ShieldAlert className="h-3.5 w-3.5" />}
            {engine.encryptionAvailable ? 'Cola cifrada AES-GCM en el dispositivo' : 'Cifrado local no disponible: usa HTTPS'}
          </span>
          {engine.lowEnd && (
            <span className="inline-flex items-center gap-1.5 rounded-md border border-line bg-abyss-900/60 px-2 py-1 text-mist-400">
              <BatteryCharging className="h-3.5 w-3.5 text-amber-300" /> Ahorro de datos/batería activo
            </span>
          )}
          {engine.storageWarning && (
            <span className="inline-flex items-center gap-1.5 text-amber-200">
              <AlertTriangle className="h-3.5 w-3.5" /> Almacenamiento local limitado: mantén esta pestaña abierta.
            </span>
          )}
          {pendingCount > 0 && (
            <button
              type="button"
              onClick={() => setShowQueue((previous) => !previous)}
              className={cn(
                'ml-auto inline-flex items-center gap-1.5 rounded-md border px-2 py-1 font-medium',
                engine.failedCount > 0
                  ? 'border-rose-400/40 bg-rose-400/10 text-rose-200'
                  : 'border-amber-400/35 bg-amber-400/10 text-amber-200',
              )}
            >
              {engine.failedCount > 0 ? <AlertTriangle className="h-3.5 w-3.5" /> : <Clock className="h-3.5 w-3.5" />}
              Cola pendiente: {pendingCount} registro{pendingCount === 1 ? '' : 's'}
              {engine.failedCount > 0 ? ` · ${engine.failedCount} con error` : ''}
              {showQueue ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />}
            </button>
          )}
        </div>

        {showQueue && pendingCount > 0 && (
          <div className="mt-3 rounded-lg border border-line bg-abyss-900/60">
            <div className="flex items-center justify-between border-b border-line px-3 py-2">
              <span className="text-[11px] font-semibold text-mist-300">Cola cifrada de sincronización</span>
              <span className="text-[10.5px] text-mist-500">Se envía en lotes; los duplicados se ignoran por identificador.</span>
            </div>
            <ul className="max-h-56 divide-y divide-line/60 overflow-y-auto">
              {engine.pending.map((item) => (
                <li key={item.queueId} className="flex items-start justify-between gap-3 px-3 py-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5 text-[11.5px] text-mist-200">
                      <span className="chip !px-1.5 !py-0.5 !text-[10px]">{KIND_LABEL[item.kind]}</span>
                      <span className="truncate">{pendingItemLabel(item)}</span>
                    </div>
                    <div className="mt-0.5 text-[10.5px] text-mist-500">
                      Encolado {timeAgo(new Date(item.createdAt).toISOString())}
                      {item.attempts > 0 ? ` · ${item.attempts} intento(s)` : ''}
                    </div>
                    {item.lastError && (
                      <div className="mt-1 flex items-start gap-1 text-[10.5px] text-rose-300">
                        <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" /> {item.lastError}
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    className="btn btn-xs btn-ghost shrink-0"
                    onClick={() => {
                      if (window.confirm('¿Descartar este registro pendiente? No se enviará al servidor.')) {
                        void engine.discard(item.queueId);
                        toast('Registro pendiente descartado.', 'info');
                      }
                    }}
                  >
                    <Trash2 className="h-3 w-3" /> Descartar
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
        {!engine.online && (
          <p className="mt-2 flex items-start gap-1.5 text-[11px] leading-snug text-amber-300">
            <WifiOff className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            Estás trabajando con la copia local cifrada. Puedes registrar visitas, prospectos, fotos, cobros y rutas; todo se sincronizará
            automáticamente al detectar señal estable.
          </p>
        )}
      </div>

      {/* Pestañas */}
      <div className="flex gap-1 overflow-x-auto border-b border-line pb-px">
        {visibleTabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setTab(tab.id)}
              className={cn(
                'relative inline-flex shrink-0 items-center gap-1.5 px-3 py-2.5 text-[12.5px] font-medium transition-colors',
                active ? 'text-signal-bright' : 'text-mist-400 hover:text-mist-100',
              )}
            >
              <Icon className="h-3.5 w-3.5" strokeWidth={1.9} />
              {tab.label}
              {active && <span className="absolute inset-x-2 -bottom-px h-[2px] rounded-full bg-signal" />}
            </button>
          );
        })}
      </div>

      {/* Contenido */}
      {!engine.booted && !data && !pendingCount ? (
        <Panel>
          <LoadingBlock label="Cargando cartera local…" />
        </Panel>
      ) : !data ? (
        <Panel>
          <EmptyState
            icon={Route}
            title="Descarga tu cartera para trabajar sin conexión"
            description="Aún no hay una copia local en este dispositivo. Conéctate una vez y pulsa «Descargar cartera offline» para llevar clientes, rutas, historial, crédito e inventario. Después podrás operar sin internet."
            action={
              <button type="button" className="btn btn-sm btn-primary" onClick={() => void handleDownload()} disabled={!engine.online || engine.downloading}>
                {engine.downloading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
                Descargar cartera offline
              </button>
            }
          />
          {engine.error && (
            <div className="px-4 pb-4">
              <ErrorBlock message={engine.error} onRetry={() => void handleDownload()} />
            </div>
          )}
        </Panel>
      ) : (
        <>
          {activeTab === 'rutero' && (
            <RuteroTab
              engine={engine}
              data={data}
              canManage={canManage}
              selectedDate={selectedDate}
              onDateChange={setSelectedDate}
              onVisit={setVisitTarget}
              onPlan={() => setPlannerOpen(true)}
            />
          )}
          {activeTab === 'cartera' && (
            <CarteraTab
              engine={engine}
              data={data}
              canManage={canManage}
              canSupervise={canSupervise}
              revealing={revealing}
              creditsRemaining={wallet?.credits.remainingToday ?? null}
              costs={wallet?.costs}
              costMultipliers={wallet?.costMultipliers}
              onVisit={(client) => setVisitTarget({ type: 'client', client })}
              onReveal={(client, field) => void handleReveal(client, field)}
              onCredit={(target) => setCreditModal({ target })}
            />
          )}
          {activeTab === 'prospectos' && (
            <ProspectosTab
              engine={engine}
              data={data}
              canManage={canManage}
              photoSrc={photoSrc}
              onVisit={(prospect) => setVisitTarget({ type: 'prospect', prospect })}
              onNew={() => setProspectOpen(true)}
            />
          )}
          {activeTab === 'cobranza' && (
            <CobranzaTab
              engine={engine}
              data={data}
              canManage={canManage}
              canSupervise={canSupervise}
              onNewPayment={() => setPaymentOpen(true)}
              onCredit={(target) => setCreditModal({ target })}
            />
          )}
          {activeTab === 'inventario' && (
            <InventarioTab
              engine={engine}
              data={data}
              canSupervise={canSupervise}
              onEdit={(sku) => setInventorySku(sku)}
            />
          )}
          {activeTab === 'supervision' && canSupervise && <SupervisionTab engine={engine} photoSrc={photoSrc} />}
        </>
      )}

      {/* Modales */}
      {visitTarget && data && <VisitModal target={visitTarget} engine={engine} onClose={() => setVisitTarget(null)} />}
      {plannerOpen && data && <RoutePlannerModal engine={engine} initialDate={selectedDate} onClose={() => setPlannerOpen(false)} />}
      {prospectOpen && data && <ProspectModal engine={engine} onClose={() => setProspectOpen(false)} />}
      {paymentOpen && data && <PaymentModal engine={engine} onClose={() => setPaymentOpen(false)} />}
      {creditModal && data && <CreditModal engine={engine} fixedClient={creditModal.target} onClose={() => setCreditModal(null)} />}
      {inventorySku && data && <InventoryEditModal engine={engine} sku={inventorySku} onClose={() => setInventorySku(null)} />}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Pestaña Rutero                                                       */
/* ------------------------------------------------------------------ */

function RuteroTab({
  engine,
  data,
  canManage,
  selectedDate,
  onDateChange,
  onVisit,
  onPlan,
}: {
  engine: FieldEngine;
  data: NonNullable<FieldEngine['data']>;
  canManage: boolean;
  selectedDate: string;
  onDateChange: (date: string) => void;
  onVisit: (target: VisitTarget) => void;
  onPlan: () => void;
}) {
  const { toast } = useApp();
  const [reordering, setReordering] = useState<string | null>(null);
  const today = data.today;
  const routes = data.routes
    .filter((route) => route.date === selectedDate)
    .slice()
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const pendingRouteIds = useMemo(
    () => new Set(engine.pending.filter((item) => item.kind === 'route').map((item) => String(item.payload.id ?? ''))),
    [engine.pending],
  );
  const pendingVisitIds = useMemo(
    () => new Set(engine.pending.filter((item) => item.kind === 'visit').map((item) => String(item.payload.id ?? ''))),
    [engine.pending],
  );

  const moveStop = async (route: FieldRoute, stopId: string, direction: -1 | 1) => {
    if (!engine.online) {
      toast('Reordenar paradas requiere conexión. La ruta se mantiene tal cual offline.', 'error');
      return;
    }
    const ordered = route.stops.slice().sort((a, b) => a.order - b.order).map((stop) => stop.id);
    const index = ordered.indexOf(stopId);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= ordered.length) return;
    [ordered[index], ordered[target]] = [ordered[target], ordered[index]];
    setReordering(stopId);
    try {
      await api.patch(`/field/routes/${encodeURIComponent(route.id)}`, { order: ordered });
      toast('Orden de la ruta actualizado.', 'success');
      await engine.refresh();
    } catch (error) {
      toast(errorMessage(error), 'error');
    } finally {
      setReordering(null);
    }
  };

  const deleteRoute = async (route: FieldRoute) => {
    if (!engine.online) {
      toast('Eliminar una ruta requiere conexión.', 'error');
      return;
    }
    if (!window.confirm(`¿Eliminar la ruta «${route.title}»? Las visitas ya registradas se conservan.`)) return;
    try {
      await api.delete(`/field/routes/${encodeURIComponent(route.id)}`);
      toast('Ruta eliminada.', 'success');
      await engine.refresh();
    } catch (error) {
      toast(errorMessage(error), 'error');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3 rounded-xl border border-line bg-abyss-850/60 p-3">
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="btn btn-sm btn-ghost !px-2" onClick={() => onDateChange(shiftDay(selectedDate, -1))} aria-label="Día anterior">
            <ChevronLeft className="h-4 w-4" />
          </button>
          <div>
            <label className="label" htmlFor="ruta-date">
              Fecha del rutero
            </label>
            <div className="mt-1 flex items-center gap-2">
              <input
                id="ruta-date"
                type="date"
                className="input !w-auto"
                value={selectedDate}
                onChange={(event) => onDateChange(event.target.value || today)}
              />
              <span className="hidden text-[11.5px] capitalize text-mist-400 sm:inline">{fmtDayLabel(selectedDate)}</span>
            </div>
          </div>
          <button type="button" className="btn btn-sm btn-ghost !px-2" onClick={() => onDateChange(shiftDay(selectedDate, 1))} aria-label="Día siguiente">
            <ChevronRight className="h-4 w-4" />
          </button>
          {selectedDate !== today && (
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => onDateChange(today)}>
              Hoy
            </button>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="chip">
            <CalendarDays className="h-3.5 w-3.5" /> {routes.length} ruta{routes.length === 1 ? '' : 's'} ·{' '}
            {routes.reduce((sum, route) => sum + route.stops.length, 0)} parada(s)
          </span>
          {canManage && (
            <button type="button" className="btn btn-sm btn-primary" onClick={onPlan}>
              <Plus className="h-3.5 w-3.5" /> Planificar ruta
            </button>
          )}
        </div>
      </div>

      {routes.length === 0 ? (
        <Panel>
          <EmptyState
            icon={Route}
            title={`Sin rutero planificado para ${fmtDayLabel(selectedDate)}`}
            description={
              canManage
                ? 'Planifica la ruta automáticamente por prioridad comercial (cartera vencida, oportunidades abiertas, días sin visita) y cercanía GPS, o selecciona manualmente los clientes de tu cartera. También puedes planificar sin conexión.'
                : 'No hay rutas planificadas para esta fecha. Pide a tu supervisor que planifique tu rutero.'
            }
            action={
              canManage ? (
                <div className="flex flex-wrap justify-center gap-2">
                  <button type="button" className="btn btn-sm btn-primary" onClick={onPlan}>
                    <Sparkles className="h-3.5 w-3.5" /> Planificar ruta
                  </button>
                </div>
              ) : undefined
            }
          />
        </Panel>
      ) : (
        <div className="space-y-4">
          {routes.map((route) => {
            const stops = route.stops.slice().sort((a, b) => a.order - b.order);
            const visited = stops.filter((stop) => stop.status === 'visitado' || stop.visitId).length;
            const pct = stops.length > 0 ? Math.round((visited / stops.length) * 100) : 0;
            const pendingRoute = pendingRouteIds.has(route.id);
            return (
              <article key={route.id} className="panel overflow-hidden">
                <header className="border-b border-line bg-abyss-850/60 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-[14.5px] font-semibold tracking-[-0.01em] text-mist-50">{route.title}</h2>
                        {route.zone && <span className="chip">{route.zone}</span>}
                        {route.ownerId !== data.owner.id && <span className="chip">Planificada para {route.ownerName}</span>}
                        {pendingRoute && (
                          <span className="inline-flex items-center gap-1 rounded-md border border-amber-400/40 bg-amber-400/10 px-1.5 py-0.5 text-[10px] font-semibold text-amber-200">
                            <Clock className="h-3 w-3" /> Pendiente de sincronizar
                          </span>
                        )}
                      </div>
                      {route.notes && <p className="mt-1 text-[11.5px] leading-relaxed text-mist-400">{route.notes}</p>}
                    </div>
                    <div className="flex items-center gap-2">
                      <div className="min-w-[130px]">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="text-mist-500">Progreso</span>
                          <span className="nums font-semibold text-mist-100">
                            {visited}/{stops.length} · {pct}%
                          </span>
                        </div>
                        <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-abyss-900">
                          <div
                            className={cn('h-full rounded-full', pct === 100 ? 'bg-emerald-400' : 'bg-signal')}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                      {canManage && (
                        <button
                          type="button"
                          className="btn btn-xs btn-ghost !px-1.5 !text-mist-500 hover:!text-rose-300"
                          onClick={() => void deleteRoute(route)}
                          disabled={pendingRoute || !engine.online}
                          title={pendingRoute ? 'Sincroniza la ruta antes de eliminarla' : !engine.online ? 'Requiere conexión' : 'Eliminar ruta'}
                          aria-label="Eliminar ruta"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                </header>

                {stops.length > 0 && (
                  <div className="border-b border-line p-3">
                    <RouteMap route={route} clients={data.clients} />
                  </div>
                )}

                <ol className="divide-y divide-line/70">
                  {stops.map((stop, index) => {
                    const client = stop.cod_entidad
                      ? data.clients.find((entry) => entry.cod_entidad === stop.cod_entidad) ?? null
                      : null;
                    const visit = data.visits.find(
                      (entry) => entry.id === stop.visitId || (stop.visitId === null && entry.stopId === stop.id),
                    );
                    const visitPending = visit ? pendingVisitIds.has(visit.id) : false;
                    const lat = stop.lat ?? client?.geo?.lat ?? null;
                    const lng = stop.lng ?? client?.geo?.lng ?? null;
                    const query = [stop.name, stop.address, stop.zone, 'Venezuela'].filter(Boolean).join(', ');
                    const isPendingRoute = pendingRoute;
                    return (
                      <li key={stop.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-start">
                        <div className="flex items-start gap-3 sm:min-w-0 sm:flex-1">
                          <span
                            className={cn(
                              'nums mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-[11.5px] font-semibold',
                              stop.status === 'visitado'
                                ? 'border-emerald-400/45 bg-emerald-400/10 text-emerald-200'
                                : 'border-line-strong bg-abyss-900 text-mist-300',
                            )}
                          >
                            {stop.status === 'visitado' ? <CheckCircle2 className="h-4 w-4" /> : index + 1}
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <h3 className="text-[13px] font-semibold text-mist-50">{stop.name}</h3>
                              {stop.rif && <span className="text-[10.5px] text-mist-500">RIF {stop.rif}</span>}
                              {stop.status === 'visitado' ? (
                                <span className="rounded border border-emerald-400/35 bg-emerald-400/10 px-1.5 py-0.5 text-[10px] font-medium text-emerald-200">
                                  Visitado
                                </span>
                              ) : (
                                <span className="rounded border border-line-strong bg-abyss-900 px-1.5 py-0.5 text-[10px] font-medium text-mist-400">
                                  Pendiente
                                </span>
                              )}
                              {visit && <span className={cn('rounded border px-1.5 py-0.5 text-[10px] font-medium', outcomeMeta(visit.outcome).tone)}>{outcomeMeta(visit.outcome).label}</span>}
                              {visit && visitPending && (
                                <span className="inline-flex items-center gap-1 text-[10px] text-amber-200">
                                  <Clock className="h-3 w-3" /> Por sincronizar
                                </span>
                              )}
                            </div>
                            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11.5px] text-mist-400">
                              {stop.zone && <span>{stop.zone}</span>}
                              {stop.address && (
                                <>
                                  {stop.zone && <span className="text-mist-600">·</span>}
                                  <span className="min-w-0 break-words">{stop.address}</span>
                                </>
                              )}
                            </div>
                            {stop.notes && <p className="mt-1 text-[11px] leading-snug text-mist-500">{stop.notes}</p>}
                            {visit && (
                              <p className="mt-1 text-[11px] leading-snug text-mist-500">
                                {fmtFieldDateTime(visit.checkin.at)} · {visit.reasonLabel}
                                {visit.durationSec !== null ? ` · ${fmtFieldDuration(visit.durationSec)}` : ''}
                                {visit.geofenceAlert ? ' · Alerta de geocerca' : ''}
                              </p>
                            )}
                          </div>
                        </div>
                        <div className="flex shrink-0 flex-wrap items-center gap-1.5 sm:flex-col sm:items-stretch sm:w-[190px]">
                          {canManage && (
                            <button
                              type="button"
                              className={cn('btn btn-sm', stop.status === 'visitado' ? 'btn-ghost' : 'btn-primary')}
                              onClick={() => onVisit({ type: 'stop', route, stop })}
                            >
                              <MapPin className="h-3.5 w-3.5" />
                              {stop.status === 'visitado' ? 'Nueva visita' : 'Visitar'}
                            </button>
                          )}
                          <div className="flex gap-1.5">
                            <a
                              href={mapsUrl({ lat, lng, query })}
                              target="_blank"
                              rel="noreferrer"
                              className="btn btn-xs btn-ghost flex-1"
                              title="Abrir en Google Maps"
                            >
                              <Navigation className="h-3.5 w-3.5" /> Maps
                            </a>
                            <a
                              href={wazeUrl({ lat, lng, query })}
                              target="_blank"
                              rel="noreferrer"
                              className="btn btn-xs btn-ghost flex-1"
                              title="Abrir en Waze"
                            >
                              <Navigation className="h-3.5 w-3.5" /> Waze
                            </a>
                          </div>
                          {canManage && stops.length > 1 && (
                            <div className="flex gap-1.5">
                              <button
                                type="button"
                                className="btn btn-xs btn-ghost flex-1"
                                onClick={() => void moveStop(route, stop.id, -1)}
                                disabled={index === 0 || isPendingRoute || !engine.online || reordering !== null}
                                title={isPendingRoute ? 'Sincroniza la ruta para reordenar' : 'Subir parada'}
                              >
                                {reordering === stop.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <ArrowUp className="h-3 w-3" />}
                                Subir
                              </button>
                              <button
                                type="button"
                                className="btn btn-xs btn-ghost flex-1"
                                onClick={() => void moveStop(route, stop.id, 1)}
                                disabled={index === stops.length - 1 || isPendingRoute || !engine.online || reordering !== null}
                                title={isPendingRoute ? 'Sincroniza la ruta para reordenar' : 'Bajar parada'}
                              >
                                {reordering === stop.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <ArrowDown className="h-3 w-3" />}
                                Bajar
                              </button>
                            </div>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ol>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Pestaña Cartera                                                      */
/* ------------------------------------------------------------------ */

function CarteraTab({
  engine,
  data,
  canManage,
  canSupervise,
  revealing,
  creditsRemaining,
  costs,
  costMultipliers,
  onVisit,
  onReveal,
  onCredit,
}: {
  engine: FieldEngine;
  data: NonNullable<FieldEngine['data']>;
  canManage: boolean;
  canSupervise: boolean;
  revealing: string | null;
  creditsRemaining: number | null;
  costs?: CostTable;
  costMultipliers?: { visitadoresMedicos?: number } | null;
  onVisit: (client: FieldClient) => void;
  onReveal: (client: FieldClient, field: RevealField) => void;
  onCredit: (client: FieldClient) => void;
}) {
  const [search, setSearch] = useState('');
  const [zoneFilter, setZoneFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState<'todos' | 'sin_visita' | 'credito_riesgo' | 'con_visita'>('todos');

  const zones = useMemo(() => {
    const set = new Set<string>();
    for (const client of data.clients) {
      const zone = zoneOfClient(client);
      if (zone) set.add(zone);
    }
    return [...set].sort((a, b) => a.localeCompare(b, 'es'));
  }, [data.clients]);

  const rows = useMemo(() => {
    const query = search.trim().toLowerCase();
    return data.clients
      .map((client) => ({ client, days: daysSinceIso(client.lastVisitAt) }))
      .filter(({ client, days }) => {
        if (zoneFilter && zoneOfClient(client) !== zoneFilter) return false;
        if (statusFilter === 'sin_visita' && !(days === null || days > 21)) return false;
        if (statusFilter === 'con_visita' && !(days !== null && days <= 21)) return false;
        if (statusFilter === 'credito_riesgo' && !(client.credit.status === 'vencido' || client.credit.status === 'excedido')) return false;
        if (!query) return true;
        return `${client.razon_social} ${client.rif ?? ''} ${client.zone} ${client.address} ${client.cod_entidad} ${client.telefonos ?? ''} ${client.contacto ?? ''} ${client.email ?? ''}`
          .toLowerCase()
          .includes(query);
      })
      .sort((a, b) => {
        const aRisk = a.client.credit.status === 'vencido' || a.client.credit.status === 'excedido' ? 1 : 0;
        const bRisk = b.client.credit.status === 'vencido' || b.client.credit.status === 'excedido' ? 1 : 0;
        if (aRisk !== bRisk) return bRisk - aRisk;
        return a.client.razon_social.localeCompare(b.client.razon_social, 'es');
      });
  }, [data.clients, search, statusFilter, zoneFilter]);

  const total = data.clients.length;
  const visitedOk = data.clients.filter((client) => {
    const days = daysSinceIso(client.lastVisitAt);
    return days !== null && days <= 21;
  }).length;
  const neverVisited = total - visitedOk;
  const creditRisk = data.clients.filter((client) => client.credit.status === 'vencido' || client.credit.status === 'excedido');
  const creditRiskUsd = creditRisk.reduce((sum, client) => sum + client.credit.balanceUsd, 0);

  const contactRow = (
    client: FieldClient,
    key: RevealField,
    label: string,
    value: string | null,
    icon: ReactNode,
  ) => {
    const locked = (client.locked_fields ?? []).includes(key) && !value;
    const busy = revealing === `${client.cod_entidad}:${key}`;
    const costMultiplier = costMultiplierFor(client.tipo, costMultipliers);
    const cost = fieldCostFor(costs, key, costMultiplier);
    return (
      <div className="flex min-h-[28px] flex-wrap items-center gap-x-2 gap-y-1 text-[11.5px]">
        <span className="inline-flex w-[104px] shrink-0 items-center gap-1.5 text-mist-500">
          {icon} {label}
        </span>
        {value ? (
          <span className="flex min-w-0 flex-wrap items-center gap-1.5 text-mist-200">
            <span className="break-all">{value}</span>
            {key === 'telefonos' && (
              <>
                <a href={`tel:${value.replace(/[^\d+]/g, '')}`} className="text-signal-bright hover:underline" title="Llamar">
                  <Phone className="h-3 w-3" />
                </a>
                <a href={waPhoneUrl(value)} target="_blank" rel="noreferrer" className="text-emerald-300 hover:underline" title="WhatsApp">
                  <MessageCircle className="h-3 w-3" />
                </a>
              </>
            )}
            {key === 'email' && (
              <a href={`mailto:${value}`} className="text-signal-bright hover:underline" title="Enviar correo">
                <Mail className="h-3 w-3" />
              </a>
            )}
          </span>
        ) : locked ? (
          <button
            type="button"
            className="btn btn-xs btn-ghost !min-h-[24px] !px-1.5 !text-[10.5px]"
            onClick={() => onReveal(client, key)}
            disabled={!engine.online || revealing !== null}
            title={
              engine.online
                ? `Revelar ${label.toLowerCase()} (1 vez por cuenta)${costMultiplier > 1 ? ` · tarifa ×${costMultiplier} para visitadores médicos` : ''}`
                : 'Requiere conexión'
            }
          >
            {busy ? <Spinner className="h-3 w-3" /> : <Sparkles className="h-3 w-3 text-amber-300" />}
            <Lock className="h-3 w-3" /> Revelar · {cost} cr
          </button>
        ) : (
          <span className="text-mist-600">No registrado</span>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <CarteraStat label="Clientes en cartera" value={fmtInt(total)} icon={Users} sub="Descargados en el dispositivo" />
        <CarteraStat label="Visitados ≤ 21 días" value={fmtInt(visitedOk)} icon={CheckCircle2} tone="good" sub={`${total > 0 ? Math.round((visitedOk / total) * 100) : 0}% de la cartera`} />
        <CarteraStat label="Sin visita 21+ días" value={fmtInt(neverVisited)} icon={Clock} tone={neverVisited > 0 ? 'warn' : 'default'} sub="Incluye clientes sin visitas registradas" />
        <CarteraStat
          label="Crédito vencido / excedido"
          value={fmtFieldUsd(creditRiskUsd)}
          icon={CreditCard}
          tone={creditRisk.length > 0 ? 'bad' : 'good'}
          sub={`${creditRisk.length} cliente${creditRisk.length === 1 ? '' : 's'} en riesgo`}
        />
      </div>

      <Panel
        title="Cartera de clientes offline"
        eyebrow={`${rows.length} de ${total} clientes`}
        icon={Users}
        bodyClassName="space-y-3"
        actions={
          creditsRemaining !== null ? (
            <span className="chip" title="Créditos disponibles para revelar datos de contacto">
              <Sparkles className="h-3 w-3 text-amber-300" /> {fmtInt(creditsRemaining)} créditos
            </span>
          ) : null
        }
      >
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-[1fr_220px_220px]">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-mist-500" />
            <input
              className="input !pl-8"
              placeholder="Buscar por nombre, RIF, zona, dirección o código…"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              aria-label="Buscar cliente en cartera"
            />
          </div>
          <select className="input" value={zoneFilter} onChange={(event) => setZoneFilter(event.target.value)} aria-label="Filtrar por zona">
            <option value="">Todas las zonas</option>
            {zones.map((zone) => (
              <option key={zone} value={zone}>
                {zone}
              </option>
            ))}
          </select>
          <select
            className="input"
            value={statusFilter}
            onChange={(event) => setStatusFilter(event.target.value as typeof statusFilter)}
            aria-label="Filtrar por estado de visita o crédito"
          >
            <option value="todos">Todos los clientes</option>
            <option value="sin_visita">Sin visita 21+ días</option>
            <option value="con_visita">Visitados ≤ 21 días</option>
            <option value="credito_riesgo">Crédito vencido / excedido</option>
          </select>
        </div>

        {rows.length === 0 ? (
          <EmptyState icon={Users} title="Sin clientes que coincidan" description="Ajusta la búsqueda o los filtros. La cartera se actualiza al descargar o sincronizar." className="!py-10" />
        ) : (
          <div className="grid gap-3 lg:grid-cols-2 2xl:grid-cols-3">
            {rows.slice(0, 150).map(({ client, days }) => {
              const credit = client.credit;
              const creditActive = credit.limitUsd > 0 || credit.status !== 'sin_credito';
              const origin = client.geo ? { lat: client.geo.lat, lng: client.geo.lng } : null;
              const fullAddress = client.address || client.direccion || '';
              const query = [client.razon_social, fullAddress, client.zone, 'Venezuela'].filter(Boolean).join(', ');
              return (
                <article key={client.cod_entidad} className="flex flex-col rounded-lg border border-line bg-abyss-900/45 p-3.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="truncate text-[13px] font-semibold text-mist-50" title={client.razon_social}>
                        {client.razon_social}
                      </h3>
                      <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10.5px] text-mist-500">
                        <span>#{client.cod_entidad}</span>
                        {client.rif && <span>RIF {client.rif}</span>}
                        <span>{zoneOfClient(client)}</span>
                      </div>
                    </div>
                    <span className={cn('shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-semibold', creditMeta(credit.status).tone)}>
                      {creditMeta(credit.status).label}
                    </span>
                  </div>

                  <div className="mt-2 flex items-start gap-1.5 text-[11.5px] leading-snug text-mist-400">
                    <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-mist-500" />
                    <span className="break-words">{fullAddress || 'Sin dirección registrada'}</span>
                  </div>

                  {creditActive && (
                    <div className="mt-2.5 rounded-md border border-line bg-abyss-925/60 px-2.5 py-2">
                      <div className="grid grid-cols-3 gap-2 text-center">
                        <div>
                          <div className="nums text-[11.5px] font-semibold text-mist-100">{fmtFieldUsd(credit.limitUsd)}</div>
                          <div className="text-[9.5px] text-mist-500">Cupo</div>
                        </div>
                        <div>
                          <div className={cn('nums text-[11.5px] font-semibold', credit.status === 'vencido' || credit.status === 'excedido' ? 'text-rose-300' : 'text-mist-100')}>
                            {fmtFieldUsd(credit.balanceUsd)}
                          </div>
                          <div className="text-[9.5px] text-mist-500">Saldo</div>
                        </div>
                        <div>
                          <div className="nums text-[11.5px] font-semibold text-emerald-200">{fmtFieldUsd(credit.availableUsd)}</div>
                          <div className="text-[9.5px] text-mist-500">Disponible</div>
                        </div>
                      </div>
                      <div className="mt-1.5 flex items-center justify-between gap-2 text-[10px] text-mist-500">
                        <span>{credit.dueDate ? `Vence ${credit.dueDate}` : 'Sin fecha de vencimiento'}</span>
                        {canSupervise && (
                          <button type="button" className="btn btn-xs btn-ghost !min-h-[22px] !px-1.5 !text-[10px]" onClick={() => onCredit(client)}>
                            <CreditCard className="h-3 w-3" /> Ajustar
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  <div className="mt-2.5 space-y-1 border-t border-line/70 pt-2.5">
                    {contactRow(client, 'telefonos', 'Teléfono', client.telefonos, <Phone className="h-3 w-3" />)}
                    {contactRow(client, 'email', 'Email', client.email, <Mail className="h-3 w-3" />)}
                    {contactRow(client, 'contacto', 'Contacto', client.contacto, <Users className="h-3 w-3" />)}
                  </div>

                  <div className="mt-2.5 flex-1 rounded-md border border-line/80 bg-abyss-925/40 px-2.5 py-2">
                    {client.lastVisitAt ? (
                      <>
                        <div className="flex flex-wrap items-center gap-1.5 text-[10.5px]">
                          <span className={cn('rounded border px-1.5 py-0.5 text-[9.5px] font-semibold', outcomeMeta(client.lastOutcome).tone)}>
                            {outcomeMeta(client.lastOutcome).label}
                          </span>
                          <span className="text-mist-400">
                            {timeAgo(client.lastVisitAt)} · {fmtFieldDate(client.lastVisitAt)}
                          </span>
                          <span className="text-mist-500">· {fmtInt(client.visitCount)} visita(s)</span>
                          {client.geofenceAlerts > 0 && (
                            <span className="inline-flex items-center gap-0.5 text-rose-300">
                              <ShieldAlert className="h-3 w-3" /> {client.geofenceAlerts}
                            </span>
                          )}
                        </div>
                        {(client.lastReasonLabel || client.lastNotes) && (
                          <p className="mt-1 text-[11px] leading-snug text-mist-400">
                            {client.lastReasonLabel}
                            {client.lastReasonLabel && client.lastNotes ? ' · ' : ''}
                            {client.lastNotes}
                          </p>
                        )}
                        {client.nextStep && (
                          <p className="mt-1 text-[10.5px] leading-snug text-signal-bright">
                            <span className="font-semibold">Próximo paso:</span> {client.nextStep}
                          </p>
                        )}
                      </>
                    ) : (
                      <p className="text-[11px] text-mist-500">Sin visitas registradas. Incluye este cliente en tu rutero para comenzar el historial.</p>
                    )}
                    {client.lastPaymentAt && (
                      <p className="mt-1 text-[10.5px] text-emerald-300">
                        Último cobro: {fmtFieldUsd(client.lastPaymentUsd)} · {timeAgo(client.lastPaymentAt)}
                      </p>
                    )}
                  </div>

                  <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                    {canManage && (
                      <button type="button" className="btn btn-sm btn-primary" onClick={() => onVisit(client)}>
                        <MapPin className="h-3.5 w-3.5" /> Visitar
                      </button>
                    )}
                    <a href={mapsUrl({ lat: origin?.lat, lng: origin?.lng, query })} target="_blank" rel="noreferrer" className="btn btn-sm btn-ghost">
                      <Navigation className="h-3.5 w-3.5" /> Maps
                    </a>
                    <a href={wazeUrl({ lat: origin?.lat, lng: origin?.lng, query })} target="_blank" rel="noreferrer" className="btn btn-sm btn-ghost">
                      <Navigation className="h-3.5 w-3.5" /> Waze
                    </a>
                  </div>
                </article>
              );
            })}
          </div>
        )}
        {rows.length > 150 && (
          <p className="text-[11px] text-mist-500">Mostrando los primeros 150 clientes del filtro. Refina la búsqueda para ver el resto.</p>
        )}
      </Panel>
    </div>
  );
}

function CarteraStat({
  label,
  value,
  sub,
  icon: Icon,
  tone = 'default',
}: {
  label: string;
  value: string;
  sub?: string;
  icon: LucideIcon;
  tone?: 'default' | 'good' | 'warn' | 'bad';
}) {
  return (
    <div
      className={cn(
        'rounded-xl border bg-abyss-850/60 p-3.5',
        tone === 'bad' ? 'border-rose-400/30' : tone === 'warn' ? 'border-amber-400/30' : tone === 'good' ? 'border-emerald-400/25' : 'border-line',
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10.5px] font-semibold uppercase tracking-[0.09em] text-mist-500">{label}</span>
        <Icon
          className={cn(
            'h-3.5 w-3.5',
            tone === 'bad' ? 'text-rose-300' : tone === 'warn' ? 'text-amber-300' : tone === 'good' ? 'text-emerald-300' : 'text-signal',
          )}
        />
      </div>
      <div className="nums mt-1.5 text-[20px] font-semibold leading-none tracking-[-0.02em] text-mist-50">{value}</div>
      {sub && <div className="mt-1.5 text-[10.5px] leading-snug text-mist-500">{sub}</div>}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Pestaña Prospectos                                                   */
/* ------------------------------------------------------------------ */

function ProspectosTab({
  engine,
  data,
  canManage,
  photoSrc,
  onVisit,
  onNew,
}: {
  engine: FieldEngine;
  data: NonNullable<FieldEngine['data']>;
  canManage: boolean;
  photoSrc: (id: string) => string | null;
  onVisit: (prospect: FieldProspect) => void;
  onNew: () => void;
}) {
  const { toast } = useApp();
  const [search, setSearch] = useState('');
  const [importing, setImporting] = useState(false);
  const [failedPhotos, setFailedPhotos] = useState<Record<string, boolean>>({});
  const pendingIds = useMemo(
    () => new Set(engine.pending.filter((item) => item.kind === 'prospect').map((item) => String(item.payload.id ?? ''))),
    [engine.pending],
  );
  const importProspectsCsv = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setImporting(true);
    try {
      const records = parseCsvRecords(await file.text());
      if (!records.length) throw new Error('El archivo no contiene filas de prospectos.');
      const items = records
        .map((row) => ({
          name: row.nombre || row.name || row.razon_social || row.prospecto || '',
          rif: row.rif || row.documento || '',
          phone: row.telefono || row.phone || row.celular || '',
          address: row.direccion || row.address || '',
          zone: row.zona || row.zone || row.ciudad || '',
          lat: Number((row.lat || row.latitud || '').replace(',', '.')) || null,
          lng: Number((row.lng || row.lon || row.longitud || '').replace(',', '.')) || null,
          notes: row.notas || row.notes || '',
          id: newLocalId('prsp'),
        }))
        .filter((item) => item.name.trim().length >= 2);
      if (!items.length) throw new Error('Ninguna fila tiene una columna de nombre válida (nombre/name).');
      const response = await api.post<{ imported: number; errors: Array<{ row: number; error: string }> }>(
        '/field/prospects/import',
        { items },
      );
      toast(
        `${response.imported} prospecto(s) importado(s)${response.errors.length ? ` · ${response.errors.length} error(es)` : ''}.`,
        response.errors.length ? 'warning' : 'success',
      );
      await engine.refresh();
    } catch (error) {
      toast(errorMessage(error), 'error');
    } finally {
      setImporting(false);
    }
  };

  const prospects = data.prospects
    .slice()
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .filter((prospect) => {
      const query = search.trim().toLowerCase();
      if (!query) return true;
      return `${prospect.name} ${prospect.rif} ${prospect.phone} ${prospect.zone} ${prospect.address} ${prospect.notes}`
        .toLowerCase()
        .includes(query);
    });

  return (
    <div className="space-y-4">
      <Panel
        title="Prospectos levantados en calle"
        eyebrow={`${data.prospects.length} prospecto${data.prospects.length === 1 ? '' : 's'} en el dispositivo`}
        icon={MapPin}
        bodyClassName="space-y-3"
        actions={
          canManage ? (
            <div className="flex flex-wrap items-center gap-1.5">
              <label className={cn('btn btn-xs btn-ghost', (importing || !engine.online) && 'pointer-events-none opacity-50')} title="Importar prospectos desde CSV">
                {importing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />} Importar CSV
                <input type="file" accept=".csv,text/csv" className="hidden" disabled={importing || !engine.online} onChange={(event) => void importProspectsCsv(event)} />
              </label>
              <button type="button" className="btn btn-sm btn-primary" onClick={onNew}>
                <Camera className="h-3.5 w-3.5" /> Nuevo prospecto
              </button>
            </div>
          ) : null
        }
      >
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[220px] flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-mist-500" />
            <input
              className="input !pl-8"
              placeholder="Buscar prospecto por nombre, RIF, teléfono o zona…"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              aria-label="Buscar prospecto"
            />
          </div>
          <span className="text-[11px] text-mist-500">Se guardan sin conexión y se sincronizan automáticamente.</span>
        </div>

        {prospects.length === 0 ? (
          <EmptyState
            icon={MapPin}
            title={data.prospects.length === 0 ? 'Aún no has levantado prospectos' : 'Sin prospectos que coincidan'}
            description="Si detectas un negocio que no está en la base, créalo en segundos con nombre, RIF, teléfono, GPS y foto de fachada. Podrás visitarlo de inmediato aunque no tengas señal."
            action={
              canManage ? (
                <button type="button" className="btn btn-sm btn-primary" onClick={onNew}>
                  <Plus className="h-3.5 w-3.5" /> Registrar prospecto
                </button>
              ) : undefined
            }
            className="!py-10"
          />
        ) : (
          <div className="grid gap-3 lg:grid-cols-2 2xl:grid-cols-3">
            {prospects.map((prospect) => {
              const pending = pendingIds.has(prospect.id);
              const src = prospect.photoId ? photoSrc(prospect.photoId) : null;
              const showPhoto = src && !failedPhotos[prospect.photoId ?? ''];
              const query = [prospect.name, prospect.address, prospect.zone, 'Venezuela'].filter(Boolean).join(', ');
              return (
                <article key={prospect.id} className="flex gap-3 rounded-lg border border-line bg-abyss-900/45 p-3.5">
                  <div className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-line bg-abyss-925">
                    {showPhoto && src ? (
                      <a href={src} target="_blank" rel="noreferrer" className="block h-full w-full" title="Ver foto de fachada">
                        <img
                          src={src}
                          alt={`Fachada de ${prospect.name}`}
                          className="h-full w-full object-cover"
                          loading="lazy"
                          onError={() =>
                            setFailedPhotos((previous) => ({ ...previous, [prospect.photoId ?? '']: true }))
                          }
                        />
                      </a>
                    ) : (
                      <ImageIcon className="h-5 w-5 text-mist-600" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <h3 className="truncate text-[13px] font-semibold text-mist-50">{prospect.name}</h3>
                      <span
                        className={cn(
                          'rounded border px-1.5 py-0.5 text-[9.5px] font-semibold',
                          prospect.status === 'convertido'
                            ? 'border-emerald-400/40 bg-emerald-400/10 text-emerald-200'
                            : prospect.status === 'descartado'
                              ? 'border-line-strong bg-abyss-800 text-mist-500'
                              : 'border-signal/35 bg-signal/10 text-signal-bright',
                        )}
                      >
                        {prospect.status === 'nuevo' ? 'Nuevo' : prospect.status === 'convertido' ? 'Convertido' : 'Descartado'}
                      </span>
                      {pending && (
                        <span className="inline-flex items-center gap-1 rounded border border-amber-400/40 bg-amber-400/10 px-1.5 py-0.5 text-[9.5px] font-semibold text-amber-200">
                          <Clock className="h-3 w-3" /> Por sincronizar
                        </span>
                      )}
                    </div>
                    <div className="mt-1 space-y-0.5 text-[11px] text-mist-400">
                      {prospect.rif && <div>RIF {prospect.rif}</div>}
                      {prospect.phone && (
                        <div className="flex items-center gap-1.5">
                          <Phone className="h-3 w-3 text-mist-500" />
                          <a href={`tel:${prospect.phone.replace(/[^\d+]/g, '')}`} className="hover:text-signal-bright">
                            {prospect.phone}
                          </a>
                          <a href={waPhoneUrl(prospect.phone)} target="_blank" rel="noreferrer" className="text-emerald-300 hover:underline" title="WhatsApp">
                            <MessageCircle className="h-3 w-3" />
                          </a>
                        </div>
                      )}
                      {prospect.address && (
                        <div className="break-words">
                          {prospect.address}
                          {prospect.zone ? ` · ${prospect.zone}` : ''}
                        </div>
                      )}
                      {!prospect.address && prospect.zone && <div>{prospect.zone}</div>}
                    </div>
                    {prospect.notes && <p className="mt-1.5 line-clamp-2 text-[10.5px] leading-snug text-mist-500">{prospect.notes}</p>}
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      {canManage && (
                        <button type="button" className="btn btn-xs btn-primary" onClick={() => onVisit(prospect)}>
                          <MapPin className="h-3 w-3" /> Visitar
                        </button>
                      )}
                      <a
                        href={mapsUrl({ lat: prospect.lat, lng: prospect.lng, query })}
                        target="_blank"
                        rel="noreferrer"
                        className="btn btn-xs btn-ghost"
                      >
                        <Navigation className="h-3 w-3" /> Maps
                      </a>
                      <a
                        href={wazeUrl({ lat: prospect.lat, lng: prospect.lng, query })}
                        target="_blank"
                        rel="noreferrer"
                        className="btn btn-xs btn-ghost"
                      >
                        Waze
                      </a>
                      <span className="ml-auto text-[10px] text-mist-600">{timeAgo(prospect.createdAt)}</span>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </Panel>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Pestaña Cobranza                                                     */
/* ------------------------------------------------------------------ */

function CobranzaTab({
  engine,
  data,
  canManage,
  canSupervise,
  onNewPayment,
  onCredit,
}: {
  engine: FieldEngine;
  data: NonNullable<FieldEngine['data']>;
  canManage: boolean;
  canSupervise: boolean;
  onNewPayment: () => void;
  onCredit: (target: CreditTarget | null) => void;
}) {
  const methodLabel = (id: string) => data.paymentMethods.find((method) => method.id === id)?.label ?? id;
  const payments = data.payments;
  const paidUsd = payments.reduce((sum, payment) => sum + payment.amountUsd, 0);
  const paidVes = payments.reduce((sum, payment) => sum + payment.amountVes, 0);
  const paidEquivalent = payments.reduce((sum, payment) => sum + payment.totalUsd, 0);
  const pendingPayments = payments.filter((payment) => !payment.syncedAt);
  const creditTargets: Array<CreditTarget & { lastPaymentAt: string | null; lastPaymentUsd: number }> = data.creditAccounts
    .map((account) => {
      const client = data.clients.find((entry) => entry.cod_entidad === account.cod_entidad);
      return {
        cod_entidad: account.cod_entidad,
        razon_social: account.razon_social,
        rif: client?.rif ?? null,
        zone: client?.zone,
        credit: {
          cod_entidad: account.cod_entidad,
          limitUsd: account.limitUsd,
          balanceUsd: account.balanceUsd,
          availableUsd: account.availableUsd,
          dueDate: account.dueDate,
          status: account.status,
          notes: account.notes,
          updatedAt: account.updatedAt,
        },
        lastPaymentAt: client?.lastPaymentAt ?? null,
        lastPaymentUsd: client?.lastPaymentUsd ?? 0,
      };
    })
    .filter((target) => target.credit.limitUsd > 0 || target.credit.status !== 'sin_credito')
    .sort((a, b) => {
      const weight = (status: string) => (status === 'vencido' ? 0 : status === 'excedido' ? 1 : status === 'por_vencer' ? 2 : 3);
      return weight(a.credit.status) - weight(b.credit.status) || b.credit.balanceUsd - a.credit.balanceUsd;
    });
  const overdue = creditTargets.filter((target) => target.credit.status === 'vencido' || target.credit.status === 'excedido');

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <CarteraStat label="Cobrado equivalente USD" value={fmtFieldUsd(paidEquivalent)} icon={Banknote} tone="good" sub={`${fmtInt(payments.length)} cobro(s) en el dispositivo`} />
        <CarteraStat label="Cobrado en divisas" value={fmtFieldUsd(paidUsd)} icon={Wallet} sub="Efectivo USD / Zelle y porción USD de mixtos" />
        <CarteraStat label="Cobrado en bolívares" value={fmtFieldBs(paidVes)} icon={Banknote} sub="Convertido a USD con la tasa de cada cobro" />
        <CarteraStat
          label="Pendiente de sincronizar"
          value={fmtInt(pendingPayments.length)}
          icon={Clock}
          tone={pendingPayments.length > 0 ? 'warn' : 'default'}
          sub={`${fmtFieldUsd(pendingPayments.reduce((sum, payment) => sum + payment.totalUsd, 0))} en cola cifrada`}
        />
      </div>

      <Panel
        title="Cartera de crédito"
        eyebrow="Control estricto de cupos, saldos y vencimientos"
        icon={CreditCard}
        bodyClassName="space-y-3"
        actions={
          canSupervise ? (
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => onCredit(null)}>
              <CreditCard className="h-3.5 w-3.5" /> Asignar / ajustar cupo
            </button>
          ) : null
        }
      >
        {overdue.length > 0 && (
          <div className="flex items-start gap-2 rounded-lg border border-rose-400/35 bg-rose-400/[0.08] px-3 py-2.5 text-[11.5px] leading-relaxed text-rose-300">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" />
            <span>
              <strong>{overdue.length} cliente(s) con crédito vencido o excedido</strong> por {fmtFieldUsd(overdue.reduce((sum, target) => sum + target.credit.balanceUsd, 0))}. Prioriza la cobranza y evita nuevas ventas a crédito sin autorización.
            </span>
          </div>
        )}
        {creditTargets.length === 0 ? (
          <EmptyState
            icon={CreditCard}
            title="Sin líneas de crédito registradas"
            description="Cuando un supervisor o gerente asigne cupo y saldo a un cliente, aquí verás el control de cupo disponible, vencimientos y alertas. Los cobros pueden imputarse al saldo del cliente."
            className="!py-8"
          />
        ) : (
          <div className="grid gap-3 lg:grid-cols-2 2xl:grid-cols-3">
            {creditTargets.map((target) => {
              const credit = target.credit;
              const usage = credit.limitUsd > 0 ? Math.min(100, Math.round((credit.balanceUsd / credit.limitUsd) * 100)) : 100;
              return (
                <article key={target.cod_entidad} className="rounded-lg border border-line bg-abyss-900/45 p-3.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="truncate text-[12.5px] font-semibold text-mist-50">{target.razon_social}</h3>
                      <div className="mt-0.5 text-[10.5px] text-mist-500">
                        {target.rif ? `RIF ${target.rif}` : `Cliente #${target.cod_entidad}`}
                        {target.zone ? ` · ${target.zone}` : ''}
                      </div>
                    </div>
                    <span className={cn('shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-semibold', creditMeta(credit.status).tone)}>
                      {creditMeta(credit.status).label}
                    </span>
                  </div>
                  <div className="mt-2.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-mist-500">Saldo utilizado</span>
                      <span className="nums font-semibold text-mist-100">
                        {fmtFieldUsd(credit.balanceUsd)} / {fmtFieldUsd(credit.limitUsd)}
                      </span>
                    </div>
                    <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-abyss-900">
                      <div
                        className={cn(
                          'h-full rounded-full',
                          credit.status === 'vencido' || credit.status === 'excedido' ? 'bg-rose-400' : usage >= 75 ? 'bg-amber-400' : 'bg-emerald-400',
                        )}
                        style={{ width: `${Math.min(100, credit.limitUsd > 0 ? usage : credit.balanceUsd > 0 ? 100 : 0)}%` }}
                      />
                    </div>
                  </div>
                  <div className="mt-2 grid grid-cols-2 gap-2 text-[11px]">
                    <div className="rounded-md border border-line bg-abyss-925/50 px-2.5 py-1.5">
                      <div className="text-[9.5px] text-mist-500">Disponible</div>
                      <div className="nums font-semibold text-emerald-200">{fmtFieldUsd(credit.availableUsd)}</div>
                    </div>
                    <div className="rounded-md border border-line bg-abyss-925/50 px-2.5 py-1.5">
                      <div className="text-[9.5px] text-mist-500">Vencimiento</div>
                      <div className="nums font-semibold text-mist-100">{credit.dueDate ?? '—'}</div>
                    </div>
                  </div>
                  {credit.notes && <p className="mt-2 text-[10.5px] leading-snug text-mist-500">{credit.notes}</p>}
                  <div className="mt-2.5 flex items-center justify-between gap-2">
                    <span className="text-[10px] text-mist-500">
                      {target.lastPaymentAt ? `Último cobro ${fmtFieldUsd(target.lastPaymentUsd)} · ${timeAgo(target.lastPaymentAt)}` : 'Sin cobros registrados'}
                    </span>
                    {canSupervise && (
                      <button
                        type="button"
                        className="btn btn-xs btn-ghost"
                        onClick={() =>
                          onCredit({
                            cod_entidad: target.cod_entidad,
                            razon_social: target.razon_social,
                            rif: target.rif,
                            zone: target.zone,
                            credit: target.credit,
                          })
                        }
                      >
                        <Pencil className="h-3 w-3" /> Ajustar
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
        {!canSupervise && creditTargets.length > 0 && (
          <p className="text-[10.5px] text-mist-500">Solo un supervisor puede modificar cupos y saldos. Los cobros aplicados al crédito actualizan el saldo automáticamente.</p>
        )}
      </Panel>

      <Panel
        title="Cobros registrados"
        eyebrow="Dólares, bolívares y pagos mixtos con tasa Bs/USD"
        icon={Banknote}
        bodyClassName="space-y-3"
        actions={
          canManage ? (
            <button type="button" className="btn btn-sm btn-primary" onClick={onNewPayment}>
              <Plus className="h-3.5 w-3.5" /> Registrar cobro
            </button>
          ) : null
        }
      >
        {payments.length === 0 ? (
          <EmptyState
            icon={Banknote}
            title="Aún no hay cobros registrados"
            description="Registra cobranzas desde la visita (check-out) o de forma independiente. Se guardan cifradas en el dispositivo y se sincronizan con su tasa de cambio."
            action={
              canManage ? (
                <button type="button" className="btn btn-sm btn-primary" onClick={onNewPayment}>
                  <Plus className="h-3.5 w-3.5" /> Registrar cobro
                </button>
              ) : undefined
            }
            className="!py-8"
          />
        ) : (
          <div className="table-shell overflow-x-auto">
            <table className="w-full min-w-[860px] text-left text-[12px]">
              <thead>
                <tr>
                  <th>Fecha</th>
                  <th>Cliente</th>
                  <th>Método</th>
                  <th className="text-right">USD</th>
                  <th className="text-right">Bs</th>
                  <th className="text-right">Tasa</th>
                  <th className="text-right">Equivalente USD</th>
                  <th>Crédito</th>
                  <th>Estado</th>
                </tr>
              </thead>
              <tbody>
                {payments.slice(0, 120).map((payment) => (
                  <tr key={payment.id}>
                    <td className="whitespace-nowrap text-[11px] text-mist-400">{fmtFieldDateTime(payment.collectedAt)}</td>
                    <td>
                      <span className="block max-w-[220px] truncate font-medium text-mist-100">{payment.clientName}</span>
                      {payment.reference && <span className="block text-[10.5px] text-mist-500">Ref. {payment.reference}</span>}
                    </td>
                    <td className="text-[11.5px] text-mist-300">{methodLabel(payment.method)}</td>
                    <td className="nums text-right text-mist-300">{payment.amountUsd > 0 ? fmtFieldUsd(payment.amountUsd) : '—'}</td>
                    <td className="nums text-right text-mist-300">{payment.amountVes > 0 ? fmtFieldBs(payment.amountVes) : '—'}</td>
                    <td className="nums text-right text-mist-400">{payment.rate > 0 ? payment.rate.toFixed(2) : '—'}</td>
                    <td className="nums text-right font-semibold text-emerald-200">{fmtFieldUsd(payment.totalUsd)}</td>
                    <td>
                      {payment.appliesToCredit ? (
                        <span className="rounded border border-signal/35 bg-signal/10 px-1.5 py-0.5 text-[10px] font-medium text-signal-bright">Abonado</span>
                      ) : (
                        <span className="text-[10.5px] text-mist-600">—</span>
                      )}
                    </td>
                    <td>
                      {payment.syncedAt ? (
                        <span className="inline-flex items-center gap-1 text-[10.5px] text-emerald-200">
                          <CheckCircle2 className="h-3 w-3" /> Sincronizado
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[10.5px] text-amber-200">
                          <Clock className="h-3 w-3" /> Pendiente
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {payments.length > 120 && (
          <p className="text-[10.5px] text-mist-500">Mostrando los 120 cobros más recientes de la copia local.</p>
        )}
      </Panel>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Pestaña Inventario                                                   */
/* ------------------------------------------------------------------ */

function InventarioTab({
  engine,
  data,
  canSupervise,
  onEdit,
}: {
  engine: FieldEngine;
  data: NonNullable<FieldEngine['data']>;
  canSupervise: boolean;
  onEdit: (sku: string) => void;
}) {
  const { toast } = useApp();
  const [createOpen, setCreateOpen] = useState(false);
  const [importing, setImporting] = useState(false);
  const inventory = data.inventory;

  const importInventoryCsv = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setImporting(true);
    try {
      const records = parseCsvRecords(await file.text());
      if (!records.length) throw new Error('El archivo no contiene filas de productos.');
      const items = records
        .map((row) => ({
          sku: (row.sku || row.codigo || row.cod || '').toUpperCase(),
          name: row.nombre || row.name || row.producto || '',
          category: row.categoria || row.category || 'General',
          unit: row.unidad || row.presentacion || row.unit || 'unidad',
          barcode: row.codigo_barras || row.barcode || '',
          stock: Number(row.stock || row.existencia || 0) || 0,
          reserved: Number(row.reservado || row.reserved || 0) || 0,
          priceUsd: Number((row.precio_usd || row.precio || row.price || row.price_usd || '0').replace(',', '.')) || 0,
        }))
        .filter((item) => item.sku && item.name.trim().length >= 2);
      if (!items.length) throw new Error('Cada fila necesita sku y nombre/name.');
      const response = await api.post<{ imported: number; updated: number; errors: Array<{ row: number; error: string }> }>(
        '/field/inventory/import',
        { items },
      );
      toast(
        `Productos: ${response.imported} nuevo(s), ${response.updated} actualizado(s)${response.errors.length ? ` · ${response.errors.length} error(es)` : ''}.`,
        response.errors.length ? 'warning' : 'success',
      );
      await engine.refresh();
    } catch (error) {
      toast(errorMessage(error), 'error');
    } finally {
      setImporting(false);
    }
  };
  const lowStock = inventory.filter((item) => item.lowStock);
  const availableUnits = inventory.reduce((sum, item) => sum + item.available, 0);
  const reservedUnits = inventory.reduce((sum, item) => sum + item.reserved, 0);
  const valueUsd = inventory.reduce((sum, item) => sum + item.available * item.priceUsd, 0);
  const categories = [...new Set(inventory.map((item) => item.category))].sort((a, b) => a.localeCompare(b, 'es'));

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <CarteraStat label="Unidades disponibles" value={fmtInt(availableUnits)} icon={Package} tone="good" sub={`${fmtInt(reservedUnits)} reservadas · ${fmtInt(inventory.length)} SKU`} />
        <CarteraStat label="Valorizado (USD)" value={fmtFieldUsd(valueUsd)} icon={Banknote} sub="Valor del inventario disponible a precio de lista" />
        <CarteraStat label="Reservado" value={fmtInt(reservedUnits)} icon={Lock} sub="Comprometido con pedidos en curso" />
        <CarteraStat label="SKU con stock bajo" value={fmtInt(lowStock.length)} icon={AlertTriangle} tone={lowStock.length > 0 ? 'warn' : 'good'} sub={lowStock.length > 0 ? lowStock.map((item) => item.sku).slice(0, 4).join(', ') : 'Stock saludable'} />
      </div>

      {lowStock.length > 0 && (
        <div className="flex items-start gap-2.5 rounded-lg border border-amber-400/35 bg-amber-400/[0.08] px-3.5 py-3 text-[11.5px] leading-relaxed text-amber-300">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <strong>Alerta de inventario:</strong> {lowStock.length} producto(s) con disponibilidad baja:{' '}
            {lowStock.map((item) => `${item.name} (${fmtInt(item.available)} ${item.unit})`).join(' · ')}. Coordina reposición antes de prometer
            entregas.
          </div>
        </div>
      )}

      <Panel
        title="Inventario en tiempo real"
        eyebrow="Disponibilidad, reservas y precios de lista"
        icon={Package}
        bodyClassName="space-y-3"
        actions={
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="hidden text-[10.5px] text-mist-500 sm:inline">
              {engine.online ? 'Catálogo local de la organización' : 'Copia offline · se actualiza al recuperar señal'}
            </span>
            {canSupervise && (
              <>
                <label
                  className={cn('btn btn-xs btn-ghost', (importing || !engine.online) && 'pointer-events-none opacity-50')}
                  title="Importar productos desde CSV (sku, nombre, categoria, unidad, stock, precio_usd)"
                >
                  {importing ? <Loader2 className="h-3 w-3 animate-spin" /> : <Upload className="h-3 w-3" />} Importar CSV
                  <input type="file" accept=".csv,text/csv" className="hidden" disabled={importing || !engine.online} onChange={(event) => void importInventoryCsv(event)} />
                </label>
                <button type="button" className="btn btn-xs btn-primary" onClick={() => setCreateOpen(true)} disabled={!engine.online}>
                  <Plus className="h-3 w-3" /> Nuevo producto
                </button>
              </>
            )}
          </div>
        }
      >
        {inventory.length === 0 ? (
          <EmptyState icon={Package} title="Sin inventario disponible" description="Descarga la cartera para obtener la foto del inventario." className="!py-8" />
        ) : (
          categories.map((category) => {
            const items = inventory.filter((item) => item.category === category);
            return (
              <div key={category} className="overflow-hidden rounded-lg border border-line">
                <div className="flex items-center justify-between gap-2 border-b border-line bg-abyss-850/60 px-3 py-2">
                  <span className="text-[11.5px] font-semibold text-mist-200">{category}</span>
                  <span className="nums text-[10.5px] text-mist-500">
                    {items.length} SKU · {fmtInt(items.reduce((sum, item) => sum + item.available, 0))} disponibles
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[720px] text-left text-[12px]">
                    <thead>
                      <tr className="border-b border-line text-[10px] uppercase tracking-[0.07em] text-mist-500">
                        <th className="px-3 py-2 font-medium">SKU</th>
                        <th className="px-2 py-2 font-medium">Producto</th>
                        <th className="px-2 py-2 font-medium">Presentación</th>
                        <th className="px-2 py-2 text-right font-medium">Stock</th>
                        <th className="px-2 py-2 text-right font-medium">Reservado</th>
                        <th className="px-2 py-2 text-right font-medium">Disponible</th>
                        <th className="px-2 py-2 text-right font-medium">Precio USD</th>
                        <th className="px-2 py-2 font-medium">Actualizado</th>
                        {canSupervise && <th className="px-3 py-2 text-right font-medium">Acción</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {items.map((item) => (
                        <tr key={item.sku} className="border-b border-line/60 last:border-0">
                          <td className="nums whitespace-nowrap px-3 py-2.5 text-[11px] font-medium text-mist-300">
                            {item.sku}
                            {item.barcode && <span className="block text-[9.5px] font-normal text-mist-500">{item.barcode}</span>}
                          </td>
                          <td className="px-2 py-2.5">
                            <span className="block font-medium text-mist-100">{item.name}</span>
                            <span className="block text-[10px] text-mist-500">por {item.updatedBy}</span>
                          </td>
                          <td className="px-2 py-2.5 text-[11px] text-mist-400">{item.unit}</td>
                          <td className="nums px-2 py-2.5 text-right text-mist-300">{fmtInt(item.stock)}</td>
                          <td className="nums px-2 py-2.5 text-right text-mist-400">{fmtInt(item.reserved)}</td>
                          <td className={cn('nums px-2 py-2.5 text-right font-semibold', item.lowStock ? 'text-amber-200' : 'text-emerald-200')}>
                            {fmtInt(item.available)}
                            {item.lowStock && (
                              <span className="ml-1 inline-flex items-center gap-0.5 text-[9.5px] font-medium text-amber-300">
                                <AlertTriangle className="h-2.5 w-2.5" /> bajo
                              </span>
                            )}
                          </td>
                          <td className="nums px-2 py-2.5 text-right text-mist-200">{fmtFieldUsd(item.priceUsd)}</td>
                          <td className="whitespace-nowrap px-2 py-2.5 text-[10.5px] text-mist-500">{fmtShortDateTime(item.updatedAt)}</td>
                          {canSupervise && (
                            <td className="px-3 py-2.5 text-right">
                              <button
                                type="button"
                                className="btn btn-xs btn-ghost !px-1.5"
                                onClick={() => onEdit(item.sku)}
                                disabled={!engine.online}
                                title={engine.online ? 'Ajustar stock, reservado y precio' : 'Requiere conexión'}
                              >
                                <Pencil className="h-3 w-3" /> Ajustar
                              </button>
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            );
          })
        )}
      </Panel>
      {createOpen && <InventoryCreateModal engine={engine} onClose={() => setCreateOpen(false)} />}
    </div>
  );
}

