import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowUpRight,
  BarChart3,
  Briefcase,
  Building2,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Coins,
  ExternalLink,
  FilterX,
  LayoutGrid,
  ListChecks,
  LockKeyhole,
  Mail,
  MapPin,
  MessageCircle,
  Pencil,
  Phone,
  Plus,
  RefreshCw,
  Repeat,
  Save,
  Search,
  Sparkles,
  StickyNote,
  Sun,
  Trash2,
  TrendingUp,
  Trophy,
  Users,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import { useAsync } from '../lib/hooks';
import { useApp } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { useCredits } from '../context/CreditsContext';
import { vaultGet, vaultSet } from '../lib/offlineDb';
import {
  addDaysToKey,
  cn,
  errorMessage,
  fmtDate,
  fmtInt,
  fmtLongDate,
  fmtShortDateTime,
  fmtTime,
  fmtUsd,
  fmtUsdExact,
  localDateKey,
  parseDateKey,
  toDateTimeLocal,
} from '../lib/format';
import { PREMIUM_LABELS, PREMIUM_SHORT, costMultiplierFor, fieldCostFor, packCostFor } from '../lib/credits';
import { downloadActivityIcs, openWhatsAppWithTemplate } from '../lib/calendar';
import type {
  ActivityStatus,
  ActivityType,
  CrmActivity,
  CrmData,
  CrmDeal,
  CrmOwner,
  CrmStage,
  DealPriority,
  EntitySummary,
  PremiumField,
  RevealRequest,
  RevealResult,
} from '../lib/types';
import { EntitySearchInput } from '../components/EntitySearchInput';
import { GoalsTab } from '../components/GoalsTab';
import { CustomerTimeline } from '../components/CustomerTimeline';
import ListasPage from './Listas';
import {
  Badge,
  EmptyState,
  ErrorBlock,
  InlineStat,
  LoadingBlock,
  MiniBar,
  Panel,
  ProgressBar,
  Skeleton,
  Spinner,
  StatCard,
} from '../components/ui';

type CrmTab = 'pipeline' | 'agenda' | 'actividades' | 'rendimiento' | 'metas' | 'listas';

const TABS: Array<{ id: CrmTab; label: string; icon: typeof LayoutGrid }> = [
  { id: 'pipeline', label: 'Pipeline', icon: LayoutGrid },
  { id: 'agenda', label: 'Mi día', icon: Sun },
  { id: 'actividades', label: 'Actividades', icon: CheckCircle2 },
  { id: 'rendimiento', label: 'Rendimiento', icon: BarChart3 },
  { id: 'metas', label: 'Metas', icon: Trophy },
  { id: 'listas', label: 'Listas', icon: ListChecks },
];

const STAGE_STYLES: Record<CrmStage, string> = {
  prospeccion: 'border-line-strong bg-abyss-700 text-mist-300',
  contactado: 'border-sky-400/45 bg-sky-400/10 text-sky-300',
  calificado: 'border-violet-400/45 bg-violet-400/10 text-violet-300',
  propuesta: 'border-amber-400/45 bg-amber-400/10 text-amber-300',
  negociacion: 'border-orange-400/45 bg-orange-400/10 text-orange-300',
  ganado: 'border-emerald-400/45 bg-emerald-400/10 text-emerald-300',
  perdido: 'border-rose-400/45 bg-rose-400/10 text-rose-300',
};

const STAGE_DOT: Record<CrmStage, string> = {
  prospeccion: 'var(--chart-gray)',
  contactado: 'var(--chart-sky)',
  calificado: 'var(--chart-purple)',
  propuesta: 'var(--chart-gold)',
  negociacion: 'var(--chart-orange)',
  ganado: 'var(--chart-green)',
  perdido: 'var(--chart-red)',
};

const PRIORITY_STYLES: Record<DealPriority, string> = {
  alta: 'border-rose-400/40 bg-rose-400/10 text-rose-300',
  media: 'border-amber-400/40 bg-amber-400/10 text-amber-300',
  baja: 'border-line-strong bg-abyss-700 text-mist-400',
};

const ACTIVITY_META: Record<ActivityType, { label: string; short: string; icon: typeof MapPin; tone: string }> = {
  visita: { label: 'Visita presencial', short: 'Visita', icon: MapPin, tone: 'border-signal/35 bg-signal/10 text-signal-bright' },
  llamada: { label: 'Llamada telefónica', short: 'Llamada', icon: Phone, tone: 'border-sky-400/40 bg-sky-400/10 text-sky-300' },
  whatsapp: { label: 'WhatsApp', short: 'WhatsApp', icon: MessageCircle, tone: 'border-emerald-400/40 bg-emerald-400/10 text-emerald-300' },
  email: { label: 'Correo electrónico', short: 'Email', icon: Mail, tone: 'border-violet-400/40 bg-violet-400/10 text-violet-300' },
  seguimiento: { label: 'Seguimiento', short: 'Seguimiento', icon: Repeat, tone: 'border-amber-400/40 bg-amber-400/10 text-amber-300' },
  nota: { label: 'Nota interna', short: 'Nota', icon: StickyNote, tone: 'border-line-strong bg-abyss-700 text-mist-300' },
};

const STATUS_META: Record<ActivityStatus, { label: string; className: string }> = {
  pendiente: { label: 'Pendiente', className: 'border-sky-400/40 bg-sky-400/10 text-sky-300' },
  completada: { label: 'Completada', className: 'border-emerald-400/40 bg-emerald-400/10 text-emerald-300' },
  cancelada: { label: 'Cancelada', className: 'border-line-strong bg-abyss-700 text-mist-500' },
};

function monthKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

function isOverdue(activity: CrmActivity): boolean {
  return activity.status === 'pendiente' && Date.parse(activity.dueAt) < Date.now();
}

function nextPending(activities: CrmActivity[], dealId: string): CrmActivity | null {
  return (
    activities
      .filter((activity) => activity.dealId === dealId && activity.status === 'pendiente')
      .sort((a, b) => a.dueAt.localeCompare(b.dueAt))[0] ?? null
  );
}

function applyRevealToEntity(entity: EntitySummary, result: RevealResult): EntitySummary {
  const next: EntitySummary = { ...entity };
  for (const [field, value] of Object.entries(result.values)) {
    if (field in next) (next as unknown as Record<string, unknown>)[field] = value ?? null;
  }
  const unlocked = new Set(result.newly_unlocked);
  next.locked_fields = (entity.locked_fields ?? []).filter((field) => !unlocked.has(field as never));
  return next;
}

/* ------------------------------------------------------------------ */
/* Página principal                                                    */
/* ------------------------------------------------------------------ */

export default function CrmPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const { can, features } = useAuth();
  const { toast, refreshCrmSummary } = useApp();

  const canManage = can('crm.manage');
  const canViewAll = can('crm.view_all');
  const [quickHandled, setQuickHandled] = useState(false);

  const tabParam = searchParams.get('tab');
  const activeTab: CrmTab = TABS.some((tab) => tab.id === tabParam) ? (tabParam as CrmTab) : 'pipeline';

  const [offlineSnapshot, setOfflineSnapshot] = useState(false);
  const state = useAsync<CrmData>(
    async () => {
      try {
        const fresh = await api.get<CrmData>('/crm/data');
        await vaultSet('crm:data:v1', fresh).catch(() => undefined);
        setOfflineSnapshot(false);
        return fresh;
      } catch (error) {
        const cached = await vaultGet<CrmData>('crm:data:v1').catch(() => null);
        if (cached) {
          setOfflineSnapshot(true);
          return cached;
        }
        throw error;
      }
    },
    [],
    { keepPrevious: true },
  );
  const data = state.data;

  const [createDeal, setCreateDeal] = useState<{ initialCod?: string } | null>(null);
  const [activityModal, setActivityModal] = useState<{ activity?: CrmActivity; presetDeal?: CrmDeal; presetCod?: string } | null>(null);
  const [completeActivity, setCompleteActivity] = useState<CrmActivity | null>(null);
  const [drawerDealId, setDrawerDealId] = useState<string | null>(null);

  const setTab = (tab: CrmTab) => {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (tab === 'pipeline') next.delete('tab');
        else next.set('tab', tab);
        return next;
      },
      { replace: true },
    );
  };

  useEffect(() => {
    if (data) void refreshCrmSummary();
  }, [data, refreshCrmSummary]);

  useEffect(() => {
    const hasQuick = searchParams.get('nuevo') === '1' || searchParams.get('nuevaActividad') === '1';
    if (!hasQuick) {
      if (quickHandled) setQuickHandled(false);
      return;
    }
    if (quickHandled || !canManage) return;
    setQuickHandled(true);

    if (searchParams.get('nuevaActividad') === '1') {
      setActivityModal({});
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.delete('nuevaActividad');
          next.set('tab', 'agenda');
          return next;
        },
        { replace: true },
      );
      return;
    }

    const cod = searchParams.get('cod') ?? '';
    setCreateDeal({ initialCod: cod || undefined });
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.delete('nuevo');
        next.delete('cod');
        next.set('tab', 'pipeline');
        return next;
      },
      { replace: true },
    );
  }, [searchParams, canManage, quickHandled, setSearchParams]);

  const deals = useMemo(() => {
    const list = data?.deals ?? [];
    const order: Record<string, number> = { alta: 0, media: 1, baja: 2 };
    return list.slice().sort((a, b) => (order[a.priority] ?? 3) - (order[b.priority] ?? 3));
  }, [data]);
  const activities = data?.activities ?? [];
  const stages = data?.stages ?? [];
  const activityTypes = data?.activityTypes ?? [];
  const owners = data?.owners ?? [];
  const drawerDeal = drawerDealId ? deals.find((deal) => deal.id === drawerDealId) ?? null : null;

  const handleStageChange = async (deal: CrmDeal, stage: CrmStage) => {
    if (deal.stage === stage) return;
    try {
      await api.patch(`/crm/deals/${deal.id}`, { stage });
      await state.reload();
    } catch (error) {
      toast(errorMessage(error), 'error');
    }
  };

  if (state.loading && !data) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-72" />
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          {[0, 1, 2, 3].map((index) => (
            <Skeleton key={index} className="h-28" />
          ))}
        </div>
        <Skeleton className="h-[420px]" />
      </div>
    );
  }

  if (state.error && !data) {
    return <ErrorBlock message={state.error} onRetry={state.reload} className="mt-8" />;
  }

  return (
    <div className="animate-fade-up space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="label mb-1.5">Operación · Fuerza de ventas en campo</div>
          <h1 className="text-[24px] font-semibold tracking-[-0.01em] text-mist-50 lg:text-[27px]">CRM de ventas</h1>
          <p className="mt-1 max-w-2xl text-[12.5px] leading-relaxed text-mist-500">
            Pipeline de oportunidades, agenda de visitas y llamadas, seguimiento de actividades y rendimiento del equipo
            comercial. Diseñado para trabajar desde la calle y desde escritorio.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="chip">
            <Briefcase className="h-3 w-3 text-signal" />{' '}
            <span className="nums font-mono text-mist-200">{formatCount(deals.filter((deal) => deal.stage !== 'ganado' && deal.stage !== 'perdido'))}</span>{' '}
            oportunidades abiertas
          </span>
          <span className="chip">
            <Clock className="h-3 w-3 text-amber" />{' '}
            <span className="nums font-mono text-mist-200">{formatCount(activities.filter((activity) => activity.status === 'pendiente'))}</span>{' '}
            actividades pendientes
          </span>
          <button type="button" className="btn btn-sm" onClick={state.reload} disabled={state.loading}>
            <RefreshCw className={cn('h-3.5 w-3.5', state.loading && 'animate-spin')} /> Actualizar
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line">
        <div className="flex flex-wrap items-center gap-1">
          {TABS.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setTab(tab.id)}
                className={cn(
                  '-mb-px flex items-center gap-2 border-b-2 px-3.5 py-2.5 text-[13px] font-medium transition-colors',
                  active ? 'border-signal text-mist-50' : 'border-transparent text-mist-500 hover:text-mist-200',
                )}
              >
                <Icon className={cn('h-3.5 w-3.5', active ? 'text-signal' : 'text-mist-600')} strokeWidth={1.8} />
                {tab.label}
              </button>
            );
          })}
        </div>
        <div className="flex items-center gap-2 pb-1.5">
          {activeTab === 'pipeline' && canManage && (
            <button type="button" className="btn btn-sm btn-primary" onClick={() => setCreateDeal({})}>
              <Plus className="h-3.5 w-3.5" /> Nueva oportunidad
            </button>
          )}
          {activeTab === 'agenda' && canManage && (
            <button type="button" className="btn btn-sm btn-primary" onClick={() => setActivityModal({})}>
              <Plus className="h-3.5 w-3.5" /> Nueva actividad
            </button>
          )}
        </div>
      </div>

      {offlineSnapshot && (
        <div className="flex items-center gap-2 rounded-lg border border-amber/35 bg-amber/[0.08] px-3 py-2 text-[11.5px] text-amber-soft">
          <AlertTriangle className="h-3.5 w-3.5" /> Sin conexión: mostrando la última copia local del CRM. Las acciones de escritura requieren conexión; las visitas, prospectos{features.cartEnabled ? ' y documentos locales' : ''} se registran desde Ruta de campo{features.cartEnabled ? ' o Pedidos' : ''}.
        </div>
      )}
      {state.error && data && !offlineSnapshot && (
        <div className="flex items-center gap-2 rounded-lg border border-amber/30 bg-amber/[0.06] px-3 py-2 text-[11.5px] text-amber-soft">
          <AlertTriangle className="h-3.5 w-3.5" /> {state.error}
        </div>
      )}

      {activeTab === 'pipeline' && (
        <PipelineTab
          deals={deals}
          activities={activities}
          stages={stages}
          owners={owners}
          canManage={canManage}
          canViewAll={canViewAll}
          onNew={() => setCreateDeal({})}
          onOpenDeal={(deal) => setDrawerDealId(deal.id)}
          onStageChange={(deal, stage) => void handleStageChange(deal, stage)}
          onViewProfile={can('companies.view') ? (cod) => navigate(`/empresas/${cod}`) : undefined}
        />
      )}

      {activeTab === 'agenda' && (
        <AgendaTab
          activities={activities}
          deals={deals}
          owners={owners}
          canManage={canManage}
          canViewAll={canViewAll}
          onNew={() => setActivityModal({})}
          onEdit={(activity) => setActivityModal({ activity })}
          onComplete={(activity) => setCompleteActivity(activity)}
          onOpenDeal={(dealId) => setDrawerDealId(dealId)}
        />
      )}

      {activeTab === 'actividades' && (
        <ActivitiesTab
          activities={activities}
          deals={deals}
          owners={owners}
          canManage={canManage}
          canViewAll={canViewAll}
          onEdit={(activity) => setActivityModal({ activity })}
          onComplete={(activity) => setCompleteActivity(activity)}
          onOpenDeal={(dealId) => setDrawerDealId(dealId)}
        />
      )}

      {activeTab === 'rendimiento' && (
        <PerformanceTab
          deals={deals}
          activities={activities}
          owners={owners}
          stages={stages}
          canViewAll={canViewAll}
          currentUserId={data?.currentUserId ?? ''}
        />
      )}

      {activeTab === 'metas' && (
        <GoalsTab owners={owners} canViewAll={canViewAll} currentUserId={data?.currentUserId ?? ''} />
      )}

      {activeTab === 'listas' && <ListasPage embedded />}

      {createDeal && (
        <DealCreateModal
          initialCod={createDeal.initialCod}
          owners={owners}
          stages={stages}
          canViewAll={canViewAll}
          onClose={() => setCreateDeal(null)}
          onCreated={(deal) => {
            setCreateDeal(null);
            setDrawerDealId(deal.id);
            state.reload();
          }}
        />
      )}

      {activityModal && (
        <ActivityModal
          activity={activityModal.activity}
          presetDeal={activityModal.presetDeal}
          presetCod={activityModal.presetCod}
          deals={deals}
          owners={owners}
          canViewAll={canViewAll}
          onClose={() => setActivityModal(null)}
          onSaved={() => {
            setActivityModal(null);
            state.reload();
          }}
        />
      )}

      {completeActivity && (
        <CompleteActivityModal
          activity={completeActivity}
          onClose={() => setCompleteActivity(null)}
          onDone={() => {
            setCompleteActivity(null);
            state.reload();
          }}
        />
      )}

      {drawerDeal && (
        <DealDrawer
          deal={drawerDeal}
          activities={activities}
          owners={owners}
          canManage={canManage}
          canViewAll={canViewAll}
          onClose={() => setDrawerDealId(null)}
          onReload={state.reload}
          onNewActivity={(deal) => setActivityModal({ presetDeal: deal })}
          onEditActivity={(activity) => setActivityModal({ activity })}
          onCompleteActivity={(activity) => setCompleteActivity(activity)}
          onDeleted={() => {
            setDrawerDealId(null);
            state.reload();
          }}
        />
      )}
    </div>
  );
}

function formatCount(rows: unknown[]): string {
  return fmtInt(rows.length);
}

/* ------------------------------------------------------------------ */
/* Pipeline (Kanban)                                                   */
/* ------------------------------------------------------------------ */

function PipelineTab({
  deals,
  activities,
  stages,
  owners,
  canManage,
  canViewAll,
  onNew,
  onOpenDeal,
  onStageChange,
  onViewProfile,
}: {
  deals: CrmDeal[];
  activities: CrmActivity[];
  stages: CrmData['stages'];
  owners: CrmOwner[];
  canManage: boolean;
  canViewAll: boolean;
  onNew: () => void;
  onOpenDeal: (deal: CrmDeal) => void;
  onStageChange: (deal: CrmDeal, stage: CrmStage) => void;
  onViewProfile?: (cod: string) => void;
}) {
  const [search, setSearch] = useState('');
  const [ownerFilter, setOwnerFilter] = useState('all');
  const [priorityFilter, setPriorityFilter] = useState<'all' | DealPriority>('all');
  const [dragId, setDragId] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState<CrmStage | null>(null);

  const filtered = useMemo(() => {
    const tokens = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return deals.filter((deal) => {
      if (ownerFilter !== 'all' && deal.ownerId !== ownerFilter) return false;
      if (priorityFilter !== 'all' && deal.priority !== priorityFilter) return false;
      if (tokens.length) {
        const hay = `${deal.title} ${deal.empresa.razon_social} ${deal.ownerName} ${deal.products}`.toLowerCase();
        if (!tokens.every((token) => hay.includes(token))) return false;
      }
      return true;
    });
  }, [deals, search, ownerFilter, priorityFilter]);

  const openDeals = filtered.filter((deal) => deal.stage !== 'ganado' && deal.stage !== 'perdido');
  const pipelineValue = openDeals.reduce((acc, deal) => acc + deal.amount, 0);
  const weightedValue = openDeals.reduce((acc, deal) => acc + (deal.amount * deal.probability) / 100, 0);
  const currentMonth = monthKey(new Date());
  const wonThisMonth = filtered.filter((deal) => deal.stage === 'ganado' && deal.wonAt && monthKey(new Date(deal.wonAt)) === currentMonth);
  const wonValue = wonThisMonth.reduce((acc, deal) => acc + deal.amount, 0);
  const hasFilters = Boolean(search.trim() || ownerFilter !== 'all' || priorityFilter !== 'all');

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard label="Pipeline abierto" value={fmtUsd(pipelineValue)} sub={`${openDeals.length} oportunidad(es) activas`} icon={Briefcase} tone="signal" />
        <StatCard label="Pronóstico ponderado" value={fmtUsd(weightedValue)} sub="monto × probabilidad de cierre" icon={TrendingUp} tone="violet" />
        <StatCard label="Ganado este mes" value={fmtUsd(wonValue)} sub={`${wonThisMonth.length} oportunidad(es) ganadas`} icon={Trophy} tone="amber" />
        <StatCard label="Ticket promedio abierto" value={openDeals.length ? fmtUsd(pipelineValue / openDeals.length) : '$0'} sub="valor promedio del pipeline activo" icon={Coins} tone="default" />
      </div>

      <Panel bodyClassName="p-3.5">
        <div className="grid gap-2.5 lg:grid-cols-12">
          <div className="relative lg:col-span-5">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-mist-500" />
            <input
              className="input !pl-9"
              placeholder="Filtrar por empresa, oportunidad o responsable…"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              aria-label="Filtrar oportunidades"
            />
          </div>
          {canViewAll && (
            <div className="lg:col-span-3">
              <select className="input" value={ownerFilter} onChange={(event) => setOwnerFilter(event.target.value)} aria-label="Filtrar por responsable">
                <option value="all">Todos los responsables</option>
                {owners.map((owner) => (
                  <option key={owner.id} value={owner.id}>
                    {owner.name}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className={cn(canViewAll ? 'lg:col-span-2' : 'lg:col-span-4')}>
            <select
              className="input"
              value={priorityFilter}
              onChange={(event) => setPriorityFilter(event.target.value as 'all' | DealPriority)}
              aria-label="Filtrar por prioridad"
            >
              <option value="all">Todas las prioridades</option>
              <option value="alta">Prioridad alta</option>
              <option value="media">Prioridad media</option>
              <option value="baja">Prioridad baja</option>
            </select>
          </div>
          <div className={cn('flex items-center justify-end gap-2', canViewAll ? 'lg:col-span-2' : 'lg:col-span-4')}>
            {hasFilters && (
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={() => {
                  setSearch('');
                  setOwnerFilter('all');
                  setPriorityFilter('all');
                }}
              >
                <FilterX className="h-3.5 w-3.5" /> Limpiar
              </button>
            )}
            <span className="nums whitespace-nowrap text-[11px] text-mist-500">{filtered.length} oportunidad(es)</span>
          </div>
        </div>
      </Panel>

      {deals.length === 0 ? (
        <Panel>
          <EmptyState
            icon={Briefcase}
            title="Aún no hay oportunidades en el pipeline"
            description={
              canManage
                ? 'Crea tu primera oportunidad, asígnala a un vendedor y programa la primera visita o llamada. También puedes crearla desde la ficha 360 de una empresa.'
                : 'Cuando el equipo cree oportunidades aparecerán aquí organizadas por etapa.'
            }
            action={
              canManage ? (
                <button type="button" className="btn btn-sm btn-primary" onClick={onNew}>
                  <Plus className="h-3.5 w-3.5" /> Nueva oportunidad
                </button>
              ) : undefined
            }
          />
        </Panel>
      ) : (
        <div className="flex gap-3 overflow-x-auto pb-2">
          {stages.map((stage) => {
            const stageDeals = filtered.filter((deal) => deal.stage === stage.id);
            const stageValue = stageDeals.reduce((acc, deal) => acc + deal.amount, 0);
            const isDropTarget = dragOver === stage.id;
            return (
              <div
                key={stage.id}
                className={cn(
                  'flex w-[272px] shrink-0 flex-col rounded-lg border bg-abyss-925/50 transition-colors',
                  isDropTarget ? 'border-signal/60 bg-signal/[0.04]' : 'border-line',
                )}
                onDragOver={(event) => {
                  if (!canManage) return;
                  event.preventDefault();
                  setDragOver(stage.id);
                }}
                onDragLeave={() => setDragOver((prev) => (prev === stage.id ? null : prev))}
                onDrop={(event) => {
                  if (!canManage) return;
                  event.preventDefault();
                  const id = event.dataTransfer.getData('text/plain') || dragId;
                  const deal = deals.find((item) => item.id === id);
                  setDragOver(null);
                  setDragId(null);
                  if (deal && deal.stage !== stage.id) onStageChange(deal, stage.id);
                }}
              >
                <div className="flex items-center justify-between gap-2 border-b border-line px-3 py-2.5">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: STAGE_DOT[stage.id] }} />
                    <span className="truncate text-[12.5px] font-semibold text-mist-100">{stage.label}</span>
                    <span className="nums rounded border border-line bg-abyss-900 px-1.5 py-0.5 font-mono text-[10px] text-mist-400">
                      {stageDeals.length}
                    </span>
                  </div>
                  <span className="nums shrink-0 font-mono text-[10.5px] text-mist-500">{fmtUsd(stageValue)}</span>
                </div>
                <div className="max-h-[560px] min-h-[150px] flex-1 space-y-2 overflow-y-auto p-2">
                  {stageDeals.length === 0 && (
                    <div className="flex h-[110px] items-center justify-center rounded-lg border border-dashed border-line px-3 text-center text-[11px] leading-snug text-mist-600">
                      {canManage ? 'Arrastra una oportunidad aquí' : 'Sin oportunidades en esta etapa'}
                    </div>
                  )}
                  {stageDeals.map((deal) => {
                    const pending = nextPending(activities, deal.id);
                    const overdue = pending ? isOverdue(pending) : false;
                    return (
                      <div
                        key={deal.id}
                        draggable={canManage}
                        onDragStart={(event) => {
                          event.dataTransfer.setData('text/plain', deal.id);
                          event.dataTransfer.effectAllowed = 'move';
                          setDragId(deal.id);
                        }}
                        onDragEnd={() => {
                          setDragId(null);
                          setDragOver(null);
                        }}
                        onClick={() => onOpenDeal(deal)}
                        className={cn(
                          'group cursor-pointer rounded-lg border border-line bg-abyss-800 p-3 shadow-[var(--shadow-card)] transition-all hover:border-line-bright hover:shadow-[var(--shadow-flyout)]',
                          dragId === deal.id && 'opacity-50',
                        )}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="line-clamp-2 text-[12.5px] font-semibold leading-snug text-mist-50 group-hover:text-signal-bright">
                              {deal.empresa.razon_social}
                            </div>
                            {deal.title && deal.title !== deal.empresa.razon_social && (
                              <div className="mt-0.5 line-clamp-1 text-[11px] text-mist-500">{deal.title}</div>
                            )}
                          </div>
                          <Badge className={PRIORITY_STYLES[deal.priority]}>{deal.priority}</Badge>
                        </div>
                        <div className="mt-2.5 flex items-end justify-between gap-2">
                          <span className="nums font-mono text-[15px] font-semibold text-mist-50">{fmtUsd(deal.amount)}</span>
                          <span className="nums font-mono text-[10.5px] text-mist-500">{deal.probability}% cierre</span>
                        </div>
                        <div className="mt-2 flex items-center justify-between gap-2 text-[10.5px] text-mist-500">
                          <span className="truncate">{deal.ownerName}</span>
                          {deal.expectedCloseDate && (
                            <span className="nums shrink-0 font-mono">cierre {fmtDate(deal.expectedCloseDate)}</span>
                          )}
                        </div>
                        {pending && (
                          <div
                            className={cn(
                              'mt-2 flex items-center gap-1.5 rounded-md border px-2 py-1 text-[10.5px]',
                              overdue
                                ? 'border-rose-400/30 bg-rose-400/[0.07] text-rose-300'
                                : 'border-line bg-abyss-925/60 text-mist-400',
                            )}
                          >
                            <Clock className="h-3 w-3 shrink-0" />
                            <span className="truncate">
                              {pending.type === 'visita' ? 'Visita' : pending.type === 'llamada' ? 'Llamada' : pending.title}
                            </span>
                            <span className="nums ml-auto shrink-0 font-mono">{fmtShortDateTime(pending.dueAt)}</span>
                          </div>
                        )}
                        {onViewProfile && (
                          <div className="mt-2 flex justify-end">
                            <button
                              type="button"
                              className="btn btn-xs btn-ghost !px-1.5 text-[10.5px]"
                              onClick={(event) => {
                                event.stopPropagation();
                                onViewProfile(deal.cod_entidad);
                              }}
                              title="Abrir ficha 360 de la empresa"
                            >
                              Ficha <ArrowUpRight className="h-3 w-3" />
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {deals.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-[10.5px] text-mist-500">
          <span>{canManage ? 'Arrastra las tarjetas entre columnas para cambiar la etapa o haz clic para abrir el detalle.' : 'Haz clic en una tarjeta para ver el detalle de la oportunidad.'}</span>
          <span className="font-mono uppercase tracking-[0.12em] text-mist-600">Embudo comercial</span>
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Agenda / Mi día                                                     */
/* ------------------------------------------------------------------ */

function AgendaTab({
  activities,
  deals,
  owners,
  canManage,
  canViewAll,
  onNew,
  onEdit,
  onComplete,
  onOpenDeal,
}: {
  activities: CrmActivity[];
  deals: CrmDeal[];
  owners: CrmOwner[];
  canManage: boolean;
  canViewAll: boolean;
  onNew: () => void;
  onEdit: (activity: CrmActivity) => void;
  onComplete: (activity: CrmActivity) => void;
  onOpenDeal: (dealId: string) => void;
}) {
  const today = localDateKey(new Date());
  const [selectedDate, setSelectedDate] = useState(today);
  const [ownerFilter, setOwnerFilter] = useState('all');

  const scoped = useMemo(
    () => activities.filter((activity) => ownerFilter === 'all' || activity.ownerId === ownerFilter),
    [activities, ownerFilter],
  );

  const agendaDay = scoped
    .filter((activity) => localDateKey(new Date(activity.dueAt)) === selectedDate)
    .sort((a, b) => a.dueAt.localeCompare(b.dueAt));
  const overdue = scoped
    .filter((activity) => isOverdue(activity) && localDateKey(new Date(activity.dueAt)) < selectedDate)
    .sort((a, b) => a.dueAt.localeCompare(b.dueAt));
  const upcoming = scoped
    .filter((activity) => {
      if (activity.status !== 'pendiente') return false;
      const key = localDateKey(new Date(activity.dueAt));
      return key > selectedDate && key <= addDaysToKey(selectedDate, 7);
    })
    .sort((a, b) => a.dueAt.localeCompare(b.dueAt));
  const later = scoped
    .filter((activity) => {
      if (activity.status !== 'pendiente') return false;
      return localDateKey(new Date(activity.dueAt)) > addDaysToKey(selectedDate, 7);
    })
    .sort((a, b) => a.dueAt.localeCompare(b.dueAt));

  const todayActivities = scoped.filter((activity) => localDateKey(new Date(activity.dueAt)) === today && activity.status !== 'cancelada');
  const visitsToday = todayActivities.filter((activity) => activity.type === 'visita').length;
  const completedToday = todayActivities.filter((activity) => activity.status === 'completada').length;
  const pendingOverdue = scoped.filter((activity) => isOverdue(activity)).length;
  const selected = parseDateKey(selectedDate);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <div className="label mb-1">Mi día · Agenda de campo</div>
          <p className="text-[12px] leading-relaxed text-mist-500">
            Tus visitas, llamadas y seguimientos del día. Atajo <kbd className="rounded border border-line-strong bg-abyss-900 px-1 font-mono text-[10px]">Alt+M</kbd>{' '}
            para volver aquí y <kbd className="rounded border border-line-strong bg-abyss-900 px-1 font-mono text-[10px]">Alt+N</kbd> para programar una actividad.
          </p>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard label="Visitas hoy" value={visitsToday} sub="actividades de tipo visita" icon={MapPin} tone="signal" />
        <StatCard label="Actividades de hoy" value={todayActivities.length} sub={`${completedToday} completadas`} icon={CalendarDays} tone="violet" />
        <StatCard label="Atrasadas" value={pendingOverdue} sub="pendientes con fecha vencida" icon={AlertTriangle} tone={pendingOverdue > 0 ? 'neg' : 'default'} />
        <StatCard label="Completadas hoy" value={completedToday} sub="visitas, llamadas y seguimientos" icon={CheckCircle2} tone="amber" />
      </div>

      <Panel bodyClassName="p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className="btn btn-sm !px-2" onClick={() => setSelectedDate(addDaysToKey(selectedDate, -1))} aria-label="Día anterior">
              <ChevronLeft className="h-4 w-4" />
            </button>
            <div className="min-w-[190px] text-center">
              <div className="text-[13px] font-semibold capitalize text-mist-50">{fmtLongDate(selected)}</div>
              <div className="text-[10.5px] text-mist-500">{selectedDate === today ? 'Hoy' : selectedDate}</div>
            </div>
            <button type="button" className="btn btn-sm !px-2" onClick={() => setSelectedDate(addDaysToKey(selectedDate, 1))} aria-label="Día siguiente">
              <ChevronRight className="h-4 w-4" />
            </button>
            <input
              type="date"
              className="input !w-auto !py-1.5 text-[12px]"
              value={selectedDate}
              onChange={(event) => event.target.value && setSelectedDate(event.target.value)}
              aria-label="Seleccionar fecha"
            />
            {selectedDate !== today && (
              <button type="button" className="btn btn-sm btn-primary" onClick={() => setSelectedDate(today)}>
                <Sun className="h-3.5 w-3.5" /> Hoy
              </button>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {canViewAll && (
              <select className="input !w-auto !py-1.5 text-[12px]" value={ownerFilter} onChange={(event) => setOwnerFilter(event.target.value)} aria-label="Filtrar por responsable">
                <option value="all">Todo el equipo</option>
                {owners.map((owner) => (
                  <option key={owner.id} value={owner.id}>
                    {owner.name}
                  </option>
                ))}
              </select>
            )}
            {canManage && (
              <button type="button" className="btn btn-sm btn-primary" onClick={onNew}>
                <Plus className="h-3.5 w-3.5" /> Nueva actividad
              </button>
            )}
          </div>
        </div>
      </Panel>

      {scoped.length === 0 ? (
        <Panel>
          <EmptyState
            icon={CalendarDays}
            title="Tu agenda está vacía"
            description={
              canManage
                ? 'Programa tu primera visita, llamada o seguimiento. Puedes asociarlo a una oportunidad del pipeline o a una empresa del directorio.'
                : 'Cuando el equipo programe actividades aparecerán en esta agenda.'
            }
            action={
              canManage ? (
                <button type="button" className="btn btn-sm btn-primary" onClick={onNew}>
                  <Plus className="h-3.5 w-3.5" /> Programar actividad
                </button>
              ) : undefined
            }
          />
        </Panel>
      ) : (
        <div className="space-y-4">
          {overdue.length > 0 && (
            <Panel eyebrow="Requieren atención" title={`Actividades atrasadas (${overdue.length})`} icon={AlertTriangle}>
              <div className="space-y-2">
                {overdue.map((activity) => (
                  <AgendaActivityCard
                    key={activity.id}
                    activity={activity}
                    deals={deals}
                    showDate
                    overdue
                    canManage={canManage}
                    onEdit={onEdit}
                    onComplete={onComplete}
                    onOpenDeal={onOpenDeal}
                  />
                ))}
              </div>
            </Panel>
          )}

          <Panel eyebrow="Agenda del día" title={`${fmtLongDate(selected)} · ${agendaDay.length} actividad(es)`} icon={CalendarDays}>
            {agendaDay.length === 0 ? (
              <EmptyState
                icon={CalendarDays}
                title="Sin actividades para este día"
                description="Selecciona otro día, agrega una nueva actividad o revisa las actividades atrasadas y próximas."
                className="!py-8"
              />
            ) : (
              <div className="space-y-2">
                {agendaDay.map((activity) => (
                  <AgendaActivityCard
                    key={activity.id}
                    activity={activity}
                    deals={deals}
                    canManage={canManage}
                    onEdit={onEdit}
                    onComplete={onComplete}
                    onOpenDeal={onOpenDeal}
                  />
                ))}
              </div>
            )}
          </Panel>

          {upcoming.length > 0 && (
            <Panel eyebrow="Próximos 7 días" title={`Próximas actividades (${upcoming.length})`} icon={Clock}>
              <div className="space-y-2">
                {upcoming.map((activity) => (
                  <AgendaActivityCard
                    key={activity.id}
                    activity={activity}
                    deals={deals}
                    showDate
                    canManage={canManage}
                    onEdit={onEdit}
                    onComplete={onComplete}
                    onOpenDeal={onOpenDeal}
                  />
                ))}
              </div>
            </Panel>
          )}

          {later.length > 0 && (
            <Panel eyebrow="Más adelante" title={`Actividades futuras (${later.length})`} icon={CalendarDays}>
              <div className="space-y-2">
                {later.map((activity) => (
                  <AgendaActivityCard
                    key={activity.id}
                    activity={activity}
                    deals={deals}
                    showDate
                    canManage={canManage}
                    onEdit={onEdit}
                    onComplete={onComplete}
                    onOpenDeal={onOpenDeal}
                  />
                ))}
              </div>
            </Panel>
          )}
        </div>
      )}
    </div>
  );
}

function AgendaActivityCard({
  activity,
  deals,
  showDate,
  overdue,
  canManage,
  onEdit,
  onComplete,
  onOpenDeal,
}: {
  activity: CrmActivity;
  deals: CrmDeal[];
  showDate?: boolean;
  overdue?: boolean;
  canManage: boolean;
  onEdit: (activity: CrmActivity) => void;
  onComplete: (activity: CrmActivity) => void;
  onOpenDeal: (dealId: string) => void;
}) {
  const meta = ACTIVITY_META[activity.type] ?? ACTIVITY_META.visita;
  const Icon = meta.icon;
  const status = STATUS_META[activity.status] ?? STATUS_META.pendiente;
  const deal = activity.dealId ? deals.find((item) => item.id === activity.dealId) : null;
  const isLate = overdue ?? isOverdue(activity);
  const isCancelled = activity.status === 'cancelada';

  return (
    <div
      className={cn(
        'rounded-lg border border-line bg-abyss-925/50 p-3 transition-colors',
        isLate && 'border-rose-400/30 bg-rose-400/[0.035]',
        isCancelled && 'opacity-60',
      )}
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
        <div className="flex shrink-0 items-center gap-3 sm:w-[92px] sm:flex-col sm:items-start sm:gap-1">
          <span className={cn('nums font-mono text-[15px] font-semibold', isLate ? 'text-rose-300' : 'text-mist-50')}>
            {showDate ? fmtShortDateTime(activity.dueAt) : fmtTime(activity.dueAt)}
          </span>
          <span className={cn('inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-semibold', meta.tone)}>
            <Icon className="h-2.5 w-2.5" /> {meta.short}
          </span>
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[12.5px] font-semibold leading-snug text-mist-50">{activity.title}</span>
            <Badge className={status.className}>{status.label}</Badge>
            {isLate && <Badge className="border-rose-400/45 bg-rose-400/10 text-rose-300">Atrasada</Badge>}
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-mist-400">
            <span className="inline-flex items-center gap-1">
              <Building2 className="h-3 w-3 text-mist-600" /> {activity.empresa.razon_social}
            </span>
            <span className="text-mist-600">·</span>
            <span className="inline-flex items-center gap-1">
              <Users className="h-3 w-3 text-mist-600" /> {activity.ownerName}
            </span>
            {deal && (
              <>
                <span className="text-mist-600">·</span>
                <span className="text-signal">{deal.title}</span>
              </>
            )}
          </div>
          {activity.notes && <p className="mt-1.5 line-clamp-2 text-[11.5px] leading-relaxed text-mist-500">{activity.notes}</p>}
          {activity.status === 'completada' && activity.outcome && (
            <div className="mt-2 rounded-md border border-emerald-400/25 bg-emerald-400/[0.05] px-2.5 py-1.5 text-[11.5px] leading-snug text-mist-300">
              <span className="font-semibold text-emerald-300">Resultado:</span> {activity.outcome}
            </div>
          )}
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-1.5 sm:flex-col sm:items-stretch">
          {canManage && activity.status === 'pendiente' && (
            <button type="button" className="btn btn-xs btn-primary" onClick={() => onComplete(activity)}>
              <Check className="h-3 w-3" /> Completar
            </button>
          )}
          {deal && (
            <button type="button" className="btn btn-xs" onClick={() => onOpenDeal(deal.id)}>
              <Briefcase className="h-3 w-3" /> Oportunidad
            </button>
          )}
          {canManage && (
            <button type="button" className="btn btn-xs btn-ghost" onClick={() => onEdit(activity)} title="Editar actividad">
              <Pencil className="h-3 w-3" /> Editar
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Actividades (historial)                                             */
/* ------------------------------------------------------------------ */

function ActivitiesTab({
  activities,
  deals,
  owners,
  canManage,
  canViewAll,
  onEdit,
  onComplete,
  onOpenDeal,
}: {
  activities: CrmActivity[];
  deals: CrmDeal[];
  owners: CrmOwner[];
  canManage: boolean;
  canViewAll: boolean;
  onEdit: (activity: CrmActivity) => void;
  onComplete: (activity: CrmActivity) => void;
  onOpenDeal: (dealId: string) => void;
}) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | ActivityStatus>('all');
  const [typeFilter, setTypeFilter] = useState<'all' | ActivityType>('all');
  const [ownerFilter, setOwnerFilter] = useState('all');

  const filtered = useMemo(() => {
    const tokens = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return activities
      .filter((activity) => {
        if (statusFilter !== 'all' && activity.status !== statusFilter) return false;
        if (typeFilter !== 'all' && activity.type !== typeFilter) return false;
        if (ownerFilter !== 'all' && activity.ownerId !== ownerFilter) return false;
        if (tokens.length) {
          const hay = `${activity.title} ${activity.empresa.razon_social} ${activity.ownerName} ${activity.notes} ${activity.outcome}`.toLowerCase();
          if (!tokens.every((token) => hay.includes(token))) return false;
        }
        return true;
      })
      .sort((a, b) => b.dueAt.localeCompare(a.dueAt));
  }, [activities, search, statusFilter, typeFilter, ownerFilter]);

  return (
    <div className="space-y-4">
      <Panel bodyClassName="p-3.5">
        <div className="grid gap-2.5 lg:grid-cols-12">
          <div className="relative lg:col-span-4">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-mist-500" />
            <input
              className="input !pl-9"
              placeholder="Buscar actividad, empresa o resultado…"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              aria-label="Buscar actividades"
            />
          </div>
          <div className="lg:col-span-2">
            <select className="input" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value as 'all' | ActivityStatus)} aria-label="Estado">
              <option value="all">Todos los estados</option>
              <option value="pendiente">Pendientes</option>
              <option value="completada">Completadas</option>
              <option value="cancelada">Canceladas</option>
            </select>
          </div>
          <div className="lg:col-span-2">
            <select className="input" value={typeFilter} onChange={(event) => setTypeFilter(event.target.value as 'all' | ActivityType)} aria-label="Tipo">
              <option value="all">Todos los tipos</option>
              {(Object.keys(ACTIVITY_META) as ActivityType[]).map((type) => (
                <option key={type} value={type}>
                  {ACTIVITY_META[type].short}
                </option>
              ))}
            </select>
          </div>
          {canViewAll && (
            <div className="lg:col-span-2">
              <select className="input" value={ownerFilter} onChange={(event) => setOwnerFilter(event.target.value)} aria-label="Responsable">
                <option value="all">Todo el equipo</option>
                {owners.map((owner) => (
                  <option key={owner.id} value={owner.id}>
                    {owner.name}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className={cn('flex items-center justify-end lg:col-span-2')}>
            <span className="nums whitespace-nowrap text-[11px] text-mist-500">{filtered.length} actividad(es)</span>
          </div>
        </div>
      </Panel>

      <Panel noPadding>
        {filtered.length === 0 ? (
          <EmptyState
            icon={CheckCircle2}
            title="Sin actividades para estos filtros"
            description="Ajusta el estado, tipo o búsqueda; o programa una nueva actividad desde la pestaña Agenda."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="table-shell">
              <thead>
                <tr>
                  <th className="w-[150px]">Fecha / hora</th>
                  <th>Actividad</th>
                  <th className="hidden lg:table-cell">Empresa</th>
                  <th className="hidden md:table-cell">Responsable</th>
                  <th>Estado</th>
                  <th className="hidden xl:table-cell">Resultado</th>
                  <th className="w-[124px] text-right">Acciones</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((activity) => {
                  const meta = ACTIVITY_META[activity.type] ?? ACTIVITY_META.visita;
                  const Icon = meta.icon;
                  const status = STATUS_META[activity.status] ?? STATUS_META.pendiente;
                  const late = isOverdue(activity);
                  return (
                    <tr key={activity.id}>
                      <td className="whitespace-nowrap">
                        <div className={cn('nums font-mono text-[11.5px]', late ? 'text-rose-300' : 'text-mist-200')}>
                          {fmtShortDateTime(activity.dueAt)}
                        </div>
                        {late && <div className="text-[10px] font-medium text-rose-300">Atrasada</div>}
                      </td>
                      <td className="max-w-[320px]">
                        <div className="flex items-start gap-2">
                          <span className={cn('mt-0.5 inline-flex shrink-0 items-center gap-1 rounded border px-1.5 py-0.5 text-[9.5px] font-semibold', meta.tone)}>
                            <Icon className="h-2.5 w-2.5" /> {meta.short}
                          </span>
                          <div className="min-w-0">
                            <div className="line-clamp-1 text-[12.5px] font-medium text-mist-50">{activity.title}</div>
                            {activity.notes && <div className="mt-0.5 line-clamp-1 text-[10.5px] text-mist-500">{activity.notes}</div>}
                          </div>
                        </div>
                      </td>
                      <td className="hidden max-w-[220px] lg:table-cell">
                        <div className="line-clamp-1 text-[12px] text-mist-200">{activity.empresa.razon_social}</div>
                        {activity.dealId && (
                          <button
                            type="button"
                            className="mt-0.5 inline-flex items-center gap-1 text-[10.5px] text-signal hover:underline"
                            onClick={() => onOpenDeal(activity.dealId as string)}
                          >
                            Ver oportunidad <ArrowUpRight className="h-2.5 w-2.5" />
                          </button>
                        )}
                      </td>
                      <td className="hidden whitespace-nowrap text-[11.5px] text-mist-300 md:table-cell">{activity.ownerName}</td>
                      <td>
                        <Badge className={status.className}>{status.label}</Badge>
                      </td>
                      <td className="hidden max-w-[220px] text-[11px] leading-snug text-mist-400 xl:table-cell">
                        {activity.outcome ? <span className="line-clamp-2">{activity.outcome}</span> : <span className="text-mist-600">—</span>}
                      </td>
                      <td>
                        <div className="flex items-center justify-end gap-0.5">
                          {canManage && activity.status === 'pendiente' && (
                            <button type="button" className="btn btn-xs btn-ghost !px-1.5 text-pos" title="Completar actividad" onClick={() => onComplete(activity)}>
                              <Check className="h-3.5 w-3.5" />
                            </button>
                          )}
                          {canManage && (
                            <button type="button" className="btn btn-xs btn-ghost !px-1.5" title="Editar actividad" onClick={() => onEdit(activity)}>
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                          )}
                          {activity.dealId && (
                            <button type="button" className="btn btn-xs btn-ghost !px-1.5" title="Abrir oportunidad" onClick={() => onOpenDeal(activity.dealId as string)}>
                              <Briefcase className="h-3.5 w-3.5" />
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
        )}
      </Panel>
      {deals.length === 0 && activities.length === 0 && null}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Rendimiento                                                         */
/* ------------------------------------------------------------------ */

function PerformanceTab({
  deals,
  activities,
  owners,
  stages,
  canViewAll,
  currentUserId,
}: {
  deals: CrmDeal[];
  activities: CrmActivity[];
  owners: CrmOwner[];
  stages: CrmData['stages'];
  canViewAll: boolean;
  currentUserId: string;
}) {
  const now = new Date();
  const currentMonth = monthKey(now);
  const openStages = stages.filter((stage) => stage.open);
  const stageById = new Map(stages.map((stage) => [stage.id, stage]));

  const openDeals = deals.filter((deal) => deal.stage !== 'ganado' && deal.stage !== 'perdido');
  const wonDeals = deals.filter((deal) => deal.stage === 'ganado');
  const lostDeals = deals.filter((deal) => deal.stage === 'perdido');
  const closed = wonDeals.length + lostDeals.length;
  const conversion = closed > 0 ? (wonDeals.length / closed) * 100 : 0;
  const pipelineValue = openDeals.reduce((acc, deal) => acc + deal.amount, 0);
  const wonValue = wonDeals.reduce((acc, deal) => acc + deal.amount, 0);
  const avgTicket = wonDeals.length ? wonValue / wonDeals.length : 0;
  const completedActivities = activities.filter((activity) => activity.status === 'completada');
  const monthCompleted = completedActivities.filter(
    (activity) => activity.completedAt && monthKey(new Date(activity.completedAt)) === currentMonth,
  );
  const visitsMonth = monthCompleted.filter((activity) => activity.type === 'visita').length;
  const pending = activities.filter((activity) => activity.status === 'pendiente').length;
  const overdue = activities.filter((activity) => isOverdue(activity)).length;

  const rankingOwnerIds = canViewAll ? owners.map((owner) => owner.id) : [currentUserId];
  const ranking = rankingOwnerIds
    .map((ownerId) => {
      const owner = owners.find((item) => item.id === ownerId);
      const ownerDeals = deals.filter((deal) => deal.ownerId === ownerId);
      const ownerOpen = ownerDeals.filter((deal) => deal.stage !== 'ganado' && deal.stage !== 'perdido');
      const ownerWon = ownerDeals.filter((deal) => deal.stage === 'ganado');
      const ownerLost = ownerDeals.filter((deal) => deal.stage === 'perdido');
      const ownerWonMonth = ownerWon.filter((deal) => deal.wonAt && monthKey(new Date(deal.wonAt)) === currentMonth);
      const ownerActivities = activities.filter((activity) => activity.ownerId === ownerId);
      const ownerCompletedMonth = ownerActivities.filter(
        (activity) => activity.status === 'completada' && activity.completedAt && monthKey(new Date(activity.completedAt)) === currentMonth,
      );
      const closedOwner = ownerWon.length + ownerLost.length;
      return {
        ownerId,
        name: owner?.name ?? 'Usuario',
        roleName: owner?.roleName ?? '',
        openCount: ownerOpen.length,
        pipeline: ownerOpen.reduce((acc, deal) => acc + deal.amount, 0),
        wonMonth: ownerWonMonth.reduce((acc, deal) => acc + deal.amount, 0),
        wonCount: ownerWon.length,
        completedMonth: ownerCompletedMonth.length,
        pending: ownerActivities.filter((activity) => activity.status === 'pendiente').length,
        conversion: closedOwner > 0 ? (ownerWon.length / closedOwner) * 100 : 0,
      };
    })
    .sort((a, b) => b.wonMonth - a.wonMonth || b.pipeline - a.pipeline || b.completedMonth - a.completedMonth);

  const maxStageCount = Math.max(1, ...openStages.map((stage) => deals.filter((deal) => deal.stage === stage.id).length));
  const activityTypes = Object.keys(ACTIVITY_META) as ActivityType[];
  const maxTypeCount = Math.max(1, ...activityTypes.map((type) => activities.filter((activity) => activity.type === type).length));

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard label="Pipeline abierto" value={fmtUsd(pipelineValue)} sub={`${openDeals.length} oportunidad(es) activas`} icon={Briefcase} tone="signal" />
        <StatCard label="Ventas ganadas" value={fmtUsd(wonValue)} sub={`${wonDeals.length} ganada(s) · ${lostDeals.length} perdida(s)`} icon={Trophy} tone="amber" />
        <StatCard label="Tasa de conversión" value={`${conversion.toFixed(0)}%`} sub="ganadas sobre cerradas" icon={TrendingUp} tone="violet" />
        <StatCard label="Ticket promedio" value={fmtUsd(avgTicket)} sub="valor promedio de oportunidades ganadas" icon={Coins} tone="default" />
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <Panel className="xl:col-span-2" eyebrow="Embudo comercial" title="Oportunidades por etapa" icon={BarChart3}>
          <div className="space-y-3">
            {openStages.map((stage) => {
              const stageDeals = deals.filter((deal) => deal.stage === stage.id);
              const value = stageDeals.reduce((acc, deal) => acc + deal.amount, 0);
              return (
                <div key={stage.id}>
                  <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-2">
                    <span className="flex items-center gap-2 text-[12.5px] text-mist-200">
                      <span className="h-2 w-2 rounded-full" style={{ background: STAGE_DOT[stage.id] }} />
                      {stage.label}
                      <span className="nums font-mono text-[10.5px] text-mist-500">
                        {stageDeals.length} · {stage.probability}% prob.
                      </span>
                    </span>
                    <span className="nums font-mono text-[11.5px] text-mist-100">{fmtUsd(value)}</span>
                  </div>
                  <MiniBar value={stageDeals.length} max={maxStageCount} color={STAGE_DOT[stage.id]} height={6} />
                </div>
              );
            })}
            <div className="grid grid-cols-2 gap-2.5 border-t border-line pt-3">
              <div className="rounded-lg border border-emerald-400/25 bg-emerald-400/[0.05] px-3 py-2.5">
                <div className="flex items-center justify-between text-[11.5px] text-mist-400">
                  <span className="flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full" style={{ background: STAGE_DOT.ganado }} /> Ganado
                  </span>
                  <span className="nums font-mono text-mist-100">{wonDeals.length}</span>
                </div>
                <div className="nums mt-1 font-mono text-[15px] font-semibold text-mist-50">{fmtUsd(wonValue)}</div>
              </div>
              <div className="rounded-lg border border-rose-400/25 bg-rose-400/[0.05] px-3 py-2.5">
                <div className="flex items-center justify-between text-[11.5px] text-mist-400">
                  <span className="flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full" style={{ background: STAGE_DOT.perdido }} /> Perdido
                  </span>
                  <span className="nums font-mono text-mist-100">{lostDeals.length}</span>
                </div>
                <div className="nums mt-1 font-mono text-[15px] font-semibold text-mist-50">
                  {fmtUsd(lostDeals.reduce((acc, deal) => acc + deal.amount, 0))}
                </div>
              </div>
            </div>
          </div>
        </Panel>

        <div className="space-y-4">
          <Panel eyebrow="Actividad comercial" title="Esfuerzo del equipo" icon={CheckCircle2}>
            <div className="grid grid-cols-2 gap-2.5">
              <InlineStat label="Completadas este mes" value={monthCompleted.length} hint="visitas, llamadas, mensajes…" />
              <InlineStat label="Visitas este mes" value={visitsMonth} hint="actividades presenciales" />
              <InlineStat label="Pendientes" value={pending} hint="tareas por completar" />
              <InlineStat label="Atrasadas" value={overdue} hint="pendientes vencidas" />
            </div>
            <div className="mt-3 space-y-2 border-t border-line pt-3">
              {activityTypes.map((type) => {
                const meta = ACTIVITY_META[type];
                const count = activities.filter((activity) => activity.type === type).length;
                return (
                  <div key={type}>
                    <div className="mb-1 flex items-center justify-between text-[11px] text-mist-400">
                      <span>{meta.short}</span>
                      <span className="nums font-mono text-mist-300">{count}</span>
                    </div>
                    <MiniBar value={count} max={maxTypeCount} color="var(--chart-blue)" height={4} />
                  </div>
                );
              })}
            </div>
          </Panel>
        </div>
      </div>

      <Panel
        eyebrow={canViewAll ? 'Equipo comercial' : 'Mi desempeño'}
        title="Ranking y carga de trabajo"
        icon={Trophy}
        noPadding
      >
        <div className="overflow-x-auto">
          <table className="table-shell">
            <thead>
              <tr>
                <th className="w-10">#</th>
                <th>Responsable</th>
                <th className="text-right">Abiertas</th>
                <th className="text-right">Pipeline abierto</th>
                <th className="text-right">Ganado este mes</th>
                <th className="text-right">Cerradas ganadas</th>
                <th className="text-right">Actividades mes</th>
                <th className="text-right">Pendientes</th>
                <th className="text-right">Conversión</th>
              </tr>
            </thead>
            <tbody>
              {ranking.map((row, index) => (
                <tr key={row.ownerId}>
                  <td className="nums font-mono text-[10.5px] text-mist-500">{String(index + 1).padStart(2, '0')}</td>
                  <td>
                    <div className="text-[12.5px] font-medium text-mist-50">{row.name}</div>
                    <div className="text-[10.5px] text-mist-500">{row.roleName}</div>
                  </td>
                  <td className="nums text-right font-mono text-[11.5px] text-mist-200">{row.openCount}</td>
                  <td className="nums text-right font-mono text-[11.5px] text-mist-100">{fmtUsd(row.pipeline)}</td>
                  <td className="nums text-right font-mono text-[11.5px] font-semibold text-amber">{fmtUsd(row.wonMonth)}</td>
                  <td className="nums text-right font-mono text-[11.5px] text-mist-200">{row.wonCount}</td>
                  <td className="nums text-right font-mono text-[11.5px] text-mist-200">{row.completedMonth}</td>
                  <td className="nums text-right font-mono text-[11.5px] text-mist-200">{row.pending}</td>
                  <td className="nums text-right font-mono text-[11.5px] text-mist-200">{row.conversion.toFixed(0)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="border-t border-line px-4 py-3 text-[10.5px] leading-relaxed text-mist-500">
          Las métricas se calculan sobre las oportunidades y actividades visibles para tu rol. Los importes son valores
          estimados del pipeline en USD, no facturación real.
        </div>
      </Panel>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Drawer de detalle de oportunidad                                    */
/* ------------------------------------------------------------------ */

function DealDrawer({
  deal,
  activities,
  owners,
  canManage,
  canViewAll,
  onClose,
  onReload,
  onNewActivity,
  onEditActivity,
  onCompleteActivity,
  onDeleted,
}: {
  deal: CrmDeal;
  activities: CrmActivity[];
  owners: CrmOwner[];
  canManage: boolean;
  canViewAll: boolean;
  onClose: () => void;
  onReload: () => void;
  onNewActivity: (deal: CrmDeal) => void;
  onEditActivity: (activity: CrmActivity) => void;
  onCompleteActivity: (activity: CrmActivity) => void;
  onDeleted: () => void;
}) {
  const navigate = useNavigate();
  const { can } = useAuth();
  const { toast } = useApp();
  const { wallet, reveal } = useCredits();
  const canContacts = can('contacts.view');
  const canCompanies = can('companies.view');

  const [entity, setEntity] = useState<EntitySummary | null>(null);
  const [contactLoading, setContactLoading] = useState(true);
  const [revealing, setRevealing] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [form, setForm] = useState({
    title: deal.title,
    stage: deal.stage,
    amount: String(deal.amount ?? 0),
    probability: String(deal.probability ?? 0),
    priority: deal.priority,
    expectedCloseDate: deal.expectedCloseDate ?? '',
    ownerId: deal.ownerId,
    products: deal.products,
    notes: deal.notes,
    lostReason: deal.lostReason ?? '',
  });

  useEffect(() => {
    setForm({
      title: deal.title,
      stage: deal.stage,
      amount: String(deal.amount ?? 0),
      probability: String(deal.probability ?? 0),
      priority: deal.priority,
      expectedCloseDate: deal.expectedCloseDate ?? '',
      ownerId: deal.ownerId,
      products: deal.products,
      notes: deal.notes,
      lostReason: deal.lostReason ?? '',
    });
    setError(null);
    setConfirmDelete(false);
  }, [deal.id, deal.updatedAt]);

  useEffect(() => {
    let cancelled = false;
    setContactLoading(true);
    api
      .get<{ items: EntitySummary[] }>('/catalog/lookup', { codes: deal.cod_entidad })
      .then((res) => {
        if (cancelled) return;
        setEntity(res.items[0] ?? null);
        setContactLoading(false);
      })
      .catch(() => {
        if (cancelled) return;
        setEntity(null);
        setContactLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [deal.cod_entidad]);

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [onClose]);

  const lockedFields = entity?.locked_fields ?? [];
  const costMultiplier = costMultiplierFor(entity?.tipo ?? deal.empresa.tipo, wallet?.costMultipliers);
  const dealActivities = activities
    .filter((activity) => activity.dealId === deal.id)
    .slice()
    .sort((a, b) => a.dueAt.localeCompare(b.dueAt));

  const handleReveal = async (request: RevealRequest) => {
    setRevealing(request);
    try {
      const result = await reveal(deal.cod_entidad, request);
      setEntity((prev) => (prev ? applyRevealToEntity(prev, result) : prev));
      toast(
        result.charged > 0
          ? `Datos revelados · −${result.charged} crédito(s)`
          : 'Los datos ya estaban desbloqueados en tu cuenta',
        'success',
      );
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setRevealing(null);
    }
  };

  const handleSave = async (event: FormEvent) => {
    event.preventDefault();
    if (!canManage) return;
    setError(null);
    setSaving(true);
    try {
      await api.patch(`/crm/deals/${deal.id}`, {
        title: form.title,
        stage: form.stage,
        amount: Number(form.amount) || 0,
        probability: Number(form.probability) || 0,
        priority: form.priority,
        expectedCloseDate: form.expectedCloseDate || null,
        ownerId: canViewAll ? form.ownerId : undefined,
        products: form.products,
        notes: form.notes,
        lostReason: form.stage === 'perdido' ? form.lostReason : undefined,
      });
      toast('Oportunidad actualizada', 'success');
      onReload();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    try {
      await api.delete(`/crm/deals/${deal.id}`);
      toast('Oportunidad eliminada', 'success');
      onDeleted();
    } catch (err) {
      toast(errorMessage(err), 'error');
    }
  };

  const phoneRaw = entity?.telefonos ?? '';
  const firstPhone = phoneRaw.split(/[\s,;/]+/).find(Boolean) ?? '';
  const phoneDigits = firstPhone.replace(/[^\d+]/g, '');

  return (
    <div
      className="dialog-overlay fixed inset-0 z-[70] flex justify-end backdrop-blur-sm"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div role="dialog" aria-modal="true" aria-label={`Oportunidad ${deal.title}`} className="animate-fade-up flex h-full w-full max-w-2xl flex-col border-l border-line-strong bg-abyss-850/98 shadow-[var(--shadow-flyout)] backdrop-blur-xl">
        <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
          <div className="min-w-0">
            <div className="label mb-1">Oportunidad · {deal.empresa.razon_social}</div>
            <h2 className="text-[18px] font-semibold leading-snug tracking-[-0.01em] text-mist-50">{deal.title}</h2>
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              <Badge className={STAGE_STYLES[deal.stage]} dot={STAGE_DOT[deal.stage]}>
                {deal.stage}
              </Badge>
              <Badge className={PRIORITY_STYLES[deal.priority]}>Prioridad {deal.priority}</Badge>
              <span className="nums font-mono text-[10.5px] text-mist-500">#{deal.cod_entidad}</span>
            </div>
          </div>
          <button type="button" className="btn btn-xs btn-ghost !px-1.5" onClick={onClose} aria-label="Cerrar detalle">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-4">
          {/* Contacto de la empresa */}
          <div className="rounded-lg border border-line bg-abyss-925/50 p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <Building2 className="h-4 w-4 shrink-0 text-signal" />
                  <span className="text-[13.5px] font-semibold text-mist-50">{entity?.razon_social ?? deal.empresa.razon_social}</span>
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-mist-500">
                  {entity?.tipo && <span>{entity.tipo}</span>}
                  {costMultiplier > 1 && (
                    <span className="rounded border border-amber-400/40 bg-amber-400/10 px-1.5 py-0.5 text-[10px] font-medium text-amber-300">
                      Datos ×{costMultiplier}
                    </span>
                  )}
                  {(entity?.estado || entity?.ciudad) && (
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="h-3 w-3" /> {entity?.estado}
                      {entity?.ciudad ? ` · ${entity.ciudad}` : ''}
                    </span>
                  )}
                  {entity?.rif && <span className="font-mono">RIF {entity.rif}</span>}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {canCompanies && (
                  <button type="button" className="btn btn-xs" onClick={() => navigate(`/empresas/${deal.cod_entidad}`)}>
                    Ficha 360 <ArrowUpRight className="h-3 w-3" />
                  </button>
                )}
                {canContacts && lockedFields.length > 0 && (
                  <button
                    type="button"
                    className="btn btn-xs btn-primary"
                    disabled={revealing !== null}
                    onClick={() => void handleReveal('pack')}
                  >
                    {revealing === 'pack' ? <Spinner className="h-3 w-3 text-white" /> : <Sparkles className="h-3 w-3" />}
                    Revelar ficha · {packCostFor(wallet?.costs, lockedFields, costMultiplier)} créd.
                  </button>
                )}
              </div>
            </div>

            <div className="mt-3 grid gap-2.5 sm:grid-cols-2">
              {(
                [
                  ['telefonos', 'Teléfono'] as [PremiumField, string],
                  ['email', 'Correo electrónico'] as [PremiumField, string],
                  ['contacto', 'Persona de contacto'] as [PremiumField, string],
                  ['direccion', 'Dirección'] as [PremiumField, string],
                ]
              ).map(([field, label]) => {
                const value = (entity?.[field] as string | null | undefined) ?? null;
                const locked = lockedFields.includes(field);
                return (
                  <div key={field} className="rounded-md border border-line bg-abyss-900/50 px-3 py-2.5">
                    <div className="label !text-[10px]">{label}</div>
                    {contactLoading ? (
                      <Skeleton className="mt-1.5 h-4 w-28" />
                    ) : !canContacts ? (
                      <div className="mt-1 flex items-center gap-1.5 text-[11.5px] text-mist-500">
                        <LockKeyhole className="h-3 w-3" /> Restringido
                      </div>
                    ) : locked ? (
                      <div className="mt-1.5 flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center gap-1 text-[11px] text-mist-500">
                          <LockKeyhole className="h-3 w-3" /> Bloqueado
                        </span>
                        <button
                          type="button"
                          className="btn btn-xs !min-h-[24px] !px-2 text-[10.5px]"
                          disabled={revealing !== null}
                          onClick={() => void handleReveal(field)}
                        >
                          {revealing === field ? <Spinner className="h-3 w-3" /> : <Sparkles className="h-3 w-3" />}
                          Revelar · {fieldCostFor(wallet?.costs, field, costMultiplier)} créd.
                        </button>
                      </div>
                    ) : value ? (
                      <div className="mt-1 text-[12px] leading-snug text-mist-100">
                        {field === 'telefonos' ? (
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-[11.5px]">{value}</span>
                            {firstPhone && (
                              <>
                                <a href={`tel:${firstPhone.replace(/\s+/g, '')}`} className="btn btn-xs !min-h-[22px] !px-2 text-[10.5px]">
                                  <Phone className="h-3 w-3" /> Llamar
                                </a>
                                {phoneDigits.length >= 8 && (
                                  <a
                                    href={`https://wa.me/${phoneDigits.replace(/^\+/, '').replace(/^0/, '58')}`}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="btn btn-xs !min-h-[22px] !px-2 text-[10.5px]"
                                  >
                                    <MessageCircle className="h-3 w-3" /> WhatsApp
                                  </a>
                                )}
                              </>
                            )}
                          </div>
                        ) : field === 'email' ? (
                          <a href={`mailto:${value}`} className="break-all text-signal hover:underline">
                            {value}
                          </a>
                        ) : (
                          value
                        )}
                      </div>
                    ) : (
                      <div className="mt-1 text-[11.5px] text-mist-600">Sin dato disponible</div>
                    )}
                  </div>
                );
              })}
            </div>
            {canContacts && phoneDigits.length >= 8 && (
              <div className="mt-3 flex flex-wrap items-center gap-1.5 rounded-md border border-line bg-abyss-900/40 px-2.5 py-2">
                <span className="text-[10px] font-semibold uppercase tracking-wide text-mist-500">Plantillas WhatsApp:</span>
                <button
                  type="button"
                  className="btn btn-xs btn-ghost !min-h-[22px] !px-2 text-[10.5px]"
                  onClick={() =>
                    openWhatsAppWithTemplate(
                      firstPhone,
                      `Hola, le escribe ${deal.ownerName}. ¿Cómo está? Le escribo para dar seguimiento a «${deal.title}». ¿Tiene unos minutos para conversar?`,
                    )
                  }
                >
                  Seguimiento
                </button>
                <button
                  type="button"
                  className="btn btn-xs btn-ghost !min-h-[22px] !px-2 text-[10.5px]"
                  onClick={() =>
                    openWhatsAppWithTemplate(
                      firstPhone,
                      `Hola, le escribe ${deal.ownerName}. Queremos coordinar una visita para conversar sobre «${deal.title}» y revisar sus necesidades de reposición. ¿Qué día y hora le resultan convenientes?`,
                    )
                  }
                >
                  Coordinar visita
                </button>
                <button
                  type="button"
                  className="btn btn-xs btn-ghost !min-h-[22px] !px-2 text-[10.5px]"
                  onClick={() =>
                    openWhatsAppWithTemplate(
                      firstPhone,
                      `Hola, le escribe ${deal.ownerName}. Le comparto el resumen de «${deal.title}»${deal.products ? `: ${deal.products}` : ''}. Quedo atento a sus comentarios.`,
                    )
                  }
                >
                  Resumen
                </button>
              </div>
            )}
            {!canContacts && (
              <p className="mt-2 text-[10.5px] leading-relaxed text-mist-500">
                Tu rol no incluye «Ver datos de contacto»; los campos premium permanecen restringidos.
              </p>
            )}
          </div>

          {/* Formulario de oportunidad */}
          <form onSubmit={(event) => void handleSave(event)} className="rounded-lg border border-line bg-abyss-925/40 p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Pencil className="h-3.5 w-3.5 text-signal" />
                <span className="text-[13px] font-semibold text-mist-50">Datos de la oportunidad</span>
              </div>
              {!canManage && <Badge className="border-line-strong bg-abyss-700 text-mist-400">Solo lectura</Badge>}
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className="label mb-1.5 block" htmlFor="deal-title">Título</label>
                <input id="deal-title" className="input" value={form.title} disabled={!canManage} onChange={(e) => setForm({ ...form, title: e.target.value })} />
              </div>
              <div>
                <label className="label mb-1.5 block" htmlFor="deal-stage">Etapa</label>
                <select
                  id="deal-stage"
                  className="input"
                  value={form.stage}
                  disabled={!canManage}
                  onChange={(e) => {
                    const stage = e.target.value as CrmStage;
                    const stageProb: Record<CrmStage, number> = {
                      prospeccion: 10,
                      contactado: 25,
                      calificado: 45,
                      propuesta: 65,
                      negociacion: 80,
                      ganado: 100,
                      perdido: 0,
                    };
                    setForm({ ...form, stage, probability: String(stageProb[stage] ?? form.probability) });
                  }}
                >
                  {(Object.keys(STAGE_STYLES) as CrmStage[]).map((stage) => (
                    <option key={stage} value={stage}>
                      {stage.charAt(0).toUpperCase() + stage.slice(1)}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="label mb-1.5 block" htmlFor="deal-owner">Responsable</label>
                <select
                  id="deal-owner"
                  className="input"
                  value={form.ownerId}
                  disabled={!canManage || !canViewAll}
                  onChange={(e) => setForm({ ...form, ownerId: e.target.value })}
                >
                  {owners.map((owner) => (
                    <option key={owner.id} value={owner.id}>
                      {owner.name} · {owner.roleName}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="label mb-1.5 block" htmlFor="deal-amount">Monto estimado (USD)</label>
                <input
                  id="deal-amount"
                  type="number"
                  min={0}
                  step={1}
                  className="input"
                  value={form.amount}
                  disabled={!canManage}
                  onChange={(e) => setForm({ ...form, amount: e.target.value })}
                />
              </div>
              <div>
                <label className="label mb-1.5 block" htmlFor="deal-prob">Probabilidad (%)</label>
                <input
                  id="deal-prob"
                  type="number"
                  min={0}
                  max={100}
                  className="input"
                  value={form.probability}
                  disabled={!canManage}
                  onChange={(e) => setForm({ ...form, probability: e.target.value })}
                />
              </div>
              <div>
                <label className="label mb-1.5 block" htmlFor="deal-priority">Prioridad</label>
                <select
                  id="deal-priority"
                  className="input"
                  value={form.priority}
                  disabled={!canManage}
                  onChange={(e) => setForm({ ...form, priority: e.target.value as DealPriority })}
                >
                  <option value="alta">Alta</option>
                  <option value="media">Media</option>
                  <option value="baja">Baja</option>
                </select>
              </div>
              <div>
                <label className="label mb-1.5 block" htmlFor="deal-close">Cierre esperado</label>
                <input
                  id="deal-close"
                  type="date"
                  className="input"
                  value={form.expectedCloseDate}
                  disabled={!canManage}
                  onChange={(e) => setForm({ ...form, expectedCloseDate: e.target.value })}
                />
              </div>
              <div className="sm:col-span-2">
                <label className="label mb-1.5 block" htmlFor="deal-products">Productos o líneas de interés</label>
                <input
                  id="deal-products"
                  className="input"
                  placeholder="Ej.: línea cardiovascular, antibióticos…"
                  value={form.products}
                  disabled={!canManage}
                  onChange={(e) => setForm({ ...form, products: e.target.value })}
                />
              </div>
              {form.stage === 'perdido' && (
                <div className="sm:col-span-2">
                  <label className="label mb-1.5 block" htmlFor="deal-lost">Motivo de pérdida</label>
                  <input
                    id="deal-lost"
                    className="input"
                    value={form.lostReason}
                    disabled={!canManage}
                    onChange={(e) => setForm({ ...form, lostReason: e.target.value })}
                    placeholder="Precio, competencia, sin presupuesto…"
                  />
                </div>
              )}
              <div className="sm:col-span-2">
                <label className="label mb-1.5 block" htmlFor="deal-notes">Notas</label>
                <textarea
                  id="deal-notes"
                  className="input min-h-[84px] resize-y"
                  value={form.notes}
                  disabled={!canManage}
                  onChange={(e) => setForm({ ...form, notes: e.target.value })}
                  placeholder="Contexto, objeciones, próximos pasos…"
                />
              </div>
            </div>

            {error && (
              <div role="alert" className="mt-3 rounded-md border border-rose-400/35 bg-rose-400/[0.08] px-3 py-2 text-[12px] text-rose-300">
                {error}
              </div>
            )}

            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
              <div>
                {canManage &&
                  (confirmDelete ? (
                    <span className="flex items-center gap-1.5 text-[11.5px] text-rose-300">
                      ¿Eliminar oportunidad y sus actividades?
                      <button type="button" className="btn btn-xs btn-ghost" onClick={() => setConfirmDelete(false)}>
                        Cancelar
                      </button>
                      <button type="button" className="btn btn-xs btn-danger" onClick={() => void handleDelete()}>
                        Eliminar
                      </button>
                    </span>
                  ) : (
                    <button type="button" className="btn btn-xs btn-danger" onClick={() => setConfirmDelete(true)}>
                      <Trash2 className="h-3 w-3" /> Eliminar
                    </button>
                  ))}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="nums text-[10.5px] text-mist-500">
                  Creada {fmtDate(deal.createdAt)} · actualizada {fmtDate(deal.updatedAt)}
                </span>
                {canManage && (
                  <button type="submit" className="btn btn-sm btn-primary" disabled={saving}>
                    {saving ? <Spinner className="h-3.5 w-3.5 text-white" /> : <Save className="h-3.5 w-3.5" />} Guardar cambios
                  </button>
                )}
              </div>
            </div>
          </form>

          {/* Actividades de la oportunidad */}
          <div className="rounded-lg border border-line bg-abyss-925/40 p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <CalendarDays className="h-3.5 w-3.5 text-signal" />
                <span className="text-[13px] font-semibold text-mist-50">Actividades de la oportunidad</span>
                <span className="nums rounded border border-line bg-abyss-900 px-1.5 py-0.5 font-mono text-[10px] text-mist-400">
                  {dealActivities.length}
                </span>
              </div>
              {canManage && (
                <button type="button" className="btn btn-xs btn-primary" onClick={() => onNewActivity(deal)}>
                  <Plus className="h-3 w-3" /> Programar actividad
                </button>
              )}
            </div>
            {dealActivities.length === 0 ? (
              <div className="rounded-md border border-dashed border-line px-3 py-5 text-center text-[11.5px] text-mist-500">
                Sin actividades asociadas. Programa una visita o llamada para dar seguimiento a esta oportunidad.
              </div>
            ) : (
              <div className="space-y-1.5">
                {dealActivities.map((activity) => {
                  const meta = ACTIVITY_META[activity.type] ?? ACTIVITY_META.visita;
                  const Icon = meta.icon;
                  const status = STATUS_META[activity.status] ?? STATUS_META.pendiente;
                  const late = isOverdue(activity);
                  return (
                    <div key={activity.id} className="flex flex-wrap items-center gap-2 rounded-md border border-line bg-abyss-900/40 px-2.5 py-2">
                      <span className={cn('inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[9.5px] font-semibold', meta.tone)}>
                        <Icon className="h-2.5 w-2.5" /> {meta.short}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[12px] font-medium text-mist-100">{activity.title}</div>
                        <div className={cn('nums mt-0.5 font-mono text-[10.5px]', late ? 'text-rose-300' : 'text-mist-500')}>
                          {fmtShortDateTime(activity.dueAt)} · {activity.ownerName}
                        </div>
                      </div>
                      <Badge className={status.className}>{status.label}</Badge>
                      {canManage && activity.status === 'pendiente' && (
                        <button type="button" className="btn btn-xs btn-ghost !px-1.5 text-pos" title="Completar" onClick={() => onCompleteActivity(activity)}>
                          <Check className="h-3.5 w-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn btn-xs btn-ghost !px-1.5"
                        title="Añadir a calendario (.ics)"
                        onClick={() =>
                          downloadActivityIcs({
                            id: activity.id,
                            title: activity.title,
                            notes: [activity.notes, activity.outcome].filter(Boolean).join(' · '),
                            dueAt: activity.dueAt,
                            companyName: deal.empresa.razon_social,
                            ownerName: activity.ownerName,
                          })
                        }
                      >
                        <CalendarDays className="h-3.5 w-3.5" />
                      </button>
                      {canManage && (
                        <button type="button" className="btn btn-xs btn-ghost !px-1.5" title="Editar" onClick={() => onEditActivity(activity)}>
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Historial unificado del cliente */}
          <div className="rounded-lg border border-line bg-abyss-925/40 p-4">
            <div className="mb-3 flex items-center gap-2">
              <Clock className="h-3.5 w-3.5 text-signal" />
              <span className="text-[13px] font-semibold text-mist-50">Historial 360 del cliente</span>
            </div>
            <CustomerTimeline cod={deal.cod_entidad} compact />
          </div>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Modal: nueva oportunidad                                            */
/* ------------------------------------------------------------------ */

function DealCreateModal({
  initialCod,
  owners,
  stages,
  canViewAll,
  onClose,
  onCreated,
}: {
  initialCod?: string;
  owners: CrmOwner[];
  stages: CrmData['stages'];
  canViewAll: boolean;
  onClose: () => void;
  onCreated: (deal: CrmDeal) => void;
}) {
  const { user } = useAuth();
  const { toast } = useApp();
  const [entity, setEntity] = useState<EntitySummary | null>(null);
  const [loadingEntity, setLoadingEntity] = useState(Boolean(initialCod));
  const [title, setTitle] = useState('');
  const [stage, setStage] = useState<CrmStage>('prospeccion');
  const [amount, setAmount] = useState('');
  const [probability, setProbability] = useState('10');
  const [priority, setPriority] = useState<DealPriority>('media');
  const [expectedCloseDate, setExpectedCloseDate] = useState('');
  const [ownerId, setOwnerId] = useState(user?.id ?? '');
  const [products, setProducts] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!initialCod) return;
    let cancelled = false;
    setLoadingEntity(true);
    api
      .get<{ items: EntitySummary[] }>('/catalog/lookup', { codes: initialCod })
      .then((res) => {
        if (cancelled) return;
        const found = res.items[0] ?? null;
        setEntity(found);
        if (found) setTitle(found.razon_social);
        setLoadingEntity(false);
      })
      .catch(() => {
        if (!cancelled) setLoadingEntity(false);
      });
    return () => {
      cancelled = true;
    };
  }, [initialCod]);

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [onClose]);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    if (!entity) {
      setError('Selecciona una empresa del catálogo.');
      return;
    }
    setSaving(true);
    try {
      const res = await api.post<{ deal: CrmDeal }>('/crm/deals', {
        cod_entidad: entity.cod_entidad,
        title: title.trim() || entity.razon_social,
        stage,
        amount: Number(amount) || 0,
        probability: Number(probability) || 0,
        priority,
        expectedCloseDate: expectedCloseDate || null,
        ownerId: canViewAll ? ownerId || undefined : undefined,
        products,
        notes,
      });
      toast('Oportunidad creada', 'success');
      onCreated(res.deal);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="dialog-overlay fixed inset-0 z-[85] flex items-start justify-center overflow-y-auto px-4 py-[6vh] backdrop-blur-sm"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div role="dialog" aria-modal="true" aria-label="Nueva oportunidad" className="animate-modal-in panel w-full max-w-2xl overflow-hidden">
        <div className="panel-header">
          <div className="flex items-center gap-3">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-signal/10 text-signal">
              <Briefcase className="h-4 w-4" />
            </span>
            <div>
              <div className="text-[11.5px] font-semibold text-signal">Pipeline comercial</div>
              <h2 className="mt-0.5 text-[14.5px] font-semibold text-mist-50">Nueva oportunidad</h2>
            </div>
          </div>
          <button type="button" className="btn btn-xs btn-ghost !px-1.5" onClick={onClose} aria-label="Cerrar">
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={(event) => void handleSubmit(event)}>
          <div className="max-h-[68vh] space-y-4 overflow-y-auto p-4">
            <div>
              <div className="label mb-1.5">Empresa</div>
              {entity ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-abyss-925/60 px-3 py-2.5">
                  <div className="min-w-0">
                    <div className="truncate text-[12.5px] font-medium text-mist-50">{entity.razon_social}</div>
                    <div className="mt-0.5 text-[10.5px] text-mist-500">
                      #{entity.cod_entidad} · {entity.tipo ?? 'Sin tipo'} · {entity.estado}
                      {entity.ciudad ? ` / ${entity.ciudad}` : ''}
                    </div>
                  </div>
                  <button type="button" className="btn btn-xs btn-ghost" onClick={() => setEntity(null)}>
                    Cambiar
                  </button>
                </div>
              ) : loadingEntity ? (
                <Skeleton className="h-10 w-full" />
              ) : (
                <EntitySearchInput
                  placeholder="Buscar empresa por nombre, RIF o código…"
                  onSelect={(selected) => {
                    setEntity(selected);
                    setTitle(selected.razon_social);
                  }}
                  clearOnSelect
                />
              )}
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className="label mb-1.5 block" htmlFor="new-deal-title">Título de la oportunidad</label>
                <input
                  id="new-deal-title"
                  className="input"
                  placeholder="Ej.: Licitación línea cardiovascular Q1"
                  value={title}
                  onChange={(event) => setTitle(event.target.value)}
                />
              </div>
              <div>
                <label className="label mb-1.5 block" htmlFor="new-deal-stage">Etapa</label>
                <select
                  id="new-deal-stage"
                  className="input"
                  value={stage}
                  onChange={(event) => {
                    const next = event.target.value as CrmStage;
                    setStage(next);
                    const def = stages.find((item) => item.id === next);
                    if (def) setProbability(String(def.probability));
                  }}
                >
                  {stages.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="label mb-1.5 block" htmlFor="new-deal-owner">Responsable</label>
                <select
                  id="new-deal-owner"
                  className="input"
                  value={ownerId}
                  disabled={!canViewAll}
                  onChange={(event) => setOwnerId(event.target.value)}
                >
                  {owners.map((owner) => (
                    <option key={owner.id} value={owner.id}>
                      {owner.name} · {owner.roleName}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="label mb-1.5 block" htmlFor="new-deal-amount">Monto estimado (USD)</label>
                <input
                  id="new-deal-amount"
                  type="number"
                  min={0}
                  step={1}
                  className="input"
                  placeholder="0"
                  value={amount}
                  onChange={(event) => setAmount(event.target.value)}
                />
              </div>
              <div>
                <label className="label mb-1.5 block" htmlFor="new-deal-prob">Probabilidad (%)</label>
                <input
                  id="new-deal-prob"
                  type="number"
                  min={0}
                  max={100}
                  className="input"
                  value={probability}
                  onChange={(event) => setProbability(event.target.value)}
                />
              </div>
              <div>
                <label className="label mb-1.5 block" htmlFor="new-deal-priority">Prioridad</label>
                <select
                  id="new-deal-priority"
                  className="input"
                  value={priority}
                  onChange={(event) => setPriority(event.target.value as DealPriority)}
                >
                  <option value="alta">Alta</option>
                  <option value="media">Media</option>
                  <option value="baja">Baja</option>
                </select>
              </div>
              <div>
                <label className="label mb-1.5 block" htmlFor="new-deal-close">Cierre esperado</label>
                <input
                  id="new-deal-close"
                  type="date"
                  className="input"
                  value={expectedCloseDate}
                  onChange={(event) => setExpectedCloseDate(event.target.value)}
                />
              </div>
              <div className="sm:col-span-2">
                <label className="label mb-1.5 block" htmlFor="new-deal-products">Productos o líneas de interés</label>
                <input
                  id="new-deal-products"
                  className="input"
                  placeholder="Ej.: antibióticos, línea pediátrica…"
                  value={products}
                  onChange={(event) => setProducts(event.target.value)}
                />
              </div>
              <div className="sm:col-span-2">
                <label className="label mb-1.5 block" htmlFor="new-deal-notes">Notas iniciales</label>
                <textarea
                  id="new-deal-notes"
                  className="input min-h-[80px] resize-y"
                  value={notes}
                  onChange={(event) => setNotes(event.target.value)}
                  placeholder="Contexto de la cuenta, necesidades detectadas…"
                />
              </div>
            </div>

            {error && (
              <div role="alert" className="rounded-md border border-rose-400/35 bg-rose-400/[0.08] px-3 py-2 text-[12px] text-rose-300">
                {error}
              </div>
            )}
          </div>
          <div className="flex items-center justify-end gap-2 border-t border-line bg-abyss-925/40 px-4 py-3">
            <button type="button" className="btn btn-sm" onClick={onClose}>
              Cancelar
            </button>
            <button type="submit" className="btn btn-sm btn-primary" disabled={saving || !entity}>
              {saving ? <Spinner className="h-3.5 w-3.5 text-white" /> : <Plus className="h-3.5 w-3.5" />} Crear oportunidad
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Modal: actividad (crear / editar)                                   */
/* ------------------------------------------------------------------ */

function ActivityModal({
  activity,
  presetDeal,
  presetCod,
  deals,
  owners,
  canViewAll,
  onClose,
  onSaved,
}: {
  activity?: CrmActivity;
  presetDeal?: CrmDeal;
  presetCod?: string;
  deals: CrmDeal[];
  owners: CrmOwner[];
  canViewAll: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { user } = useAuth();
  const { toast } = useApp();
  const isEdit = Boolean(activity);
  const initialDealId = activity?.dealId ?? presetDeal?.id ?? '';
  const [dealId, setDealId] = useState(initialDealId);
  const [entity, setEntity] = useState<EntitySummary | null>(null);
  const [loadingEntity, setLoadingEntity] = useState(Boolean(presetCod && !presetDeal && !activity));
  const [type, setType] = useState<ActivityType>(activity?.type ?? 'visita');
  const [title, setTitle] = useState(activity?.title ?? '');
  const [dueAt, setDueAt] = useState(toDateTimeLocal(activity?.dueAt, new Date(Date.now() + 60 * 60 * 1000)));
  const [notes, setNotes] = useState(activity?.notes ?? '');
  const [status, setStatus] = useState<ActivityStatus>(activity?.status ?? 'pendiente');
  const [outcome, setOutcome] = useState(activity?.outcome ?? '');
  const [ownerId, setOwnerId] = useState(activity?.ownerId ?? user?.id ?? '');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (!presetCod || presetDeal || activity) return;
    let cancelled = false;
    api
      .get<{ items: EntitySummary[] }>('/catalog/lookup', { codes: presetCod })
      .then((res) => {
        if (cancelled) return;
        setEntity(res.items[0] ?? null);
        setLoadingEntity(false);
      })
      .catch(() => {
        if (!cancelled) setLoadingEntity(false);
      });
    return () => {
      cancelled = true;
    };
  }, [presetCod, presetDeal, activity]);

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [onClose]);

  const selectedDeal = dealId ? deals.find((deal) => deal.id === dealId) ?? null : null;
  const companyName = activity?.empresa.razon_social ?? presetDeal?.empresa.razon_social ?? selectedDeal?.empresa.razon_social ?? entity?.razon_social ?? null;
  const noContext = !activity && !presetDeal && !selectedDeal && !entity;
  const sortedDeals = [...deals].sort((a, b) => a.empresa.razon_social.localeCompare(b.empresa.razon_social, 'es'));

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    if (!activity && noContext) {
      setError('Selecciona una empresa o una oportunidad para la actividad.');
      return;
    }
    if (!dueAt || !Number.isFinite(Date.parse(dueAt))) {
      setError('Indica una fecha y hora válidas.');
      return;
    }
    setSaving(true);
    try {
      const payload: Record<string, unknown> = {
        type,
        title: title.trim(),
        dueAt: new Date(dueAt).toISOString(),
        notes: notes.trim(),
        outcome: outcome.trim(),
        status,
        ownerId: canViewAll ? ownerId || undefined : undefined,
      };
      if (!isEdit) {
        payload.dealId = selectedDeal ? selectedDeal.id : presetDeal ? presetDeal.id : null;
        payload.cod_entidad = selectedDeal?.cod_entidad ?? presetDeal?.cod_entidad ?? entity?.cod_entidad;
      }
      if (activity) {
        await api.patch(`/crm/activities/${activity.id}`, payload);
        toast('Actividad actualizada', 'success');
      } else {
        await api.post('/crm/activities', payload);
        toast('Actividad programada', 'success');
      }
      onSaved();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!activity) return;
    try {
      await api.delete(`/crm/activities/${activity.id}`);
      toast('Actividad eliminada', 'success');
      onSaved();
    } catch (err) {
      toast(errorMessage(err), 'error');
    }
  };

  return (
    <div
      className="dialog-overlay fixed inset-0 z-[85] flex items-start justify-center overflow-y-auto px-4 py-[6vh] backdrop-blur-sm"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div role="dialog" aria-modal="true" aria-label={isEdit ? 'Editar actividad' : 'Nueva actividad'} className="animate-modal-in panel w-full max-w-xl overflow-hidden">
        <div className="panel-header">
          <div className="flex items-center gap-3">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-signal/10 text-signal">
              <CalendarDays className="h-4 w-4" />
            </span>
            <div>
              <div className="text-[11.5px] font-semibold text-signal">Agenda comercial</div>
              <h2 className="mt-0.5 text-[14.5px] font-semibold text-mist-50">{isEdit ? 'Editar actividad' : 'Nueva actividad'}</h2>
            </div>
          </div>
          <button type="button" className="btn btn-xs btn-ghost !px-1.5" onClick={onClose} aria-label="Cerrar">
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={(event) => void handleSubmit(event)}>
          <div className="max-h-[68vh] space-y-4 overflow-y-auto p-4">
            {isEdit || presetDeal ? (
              <div className="rounded-lg border border-line bg-abyss-925/60 px-3 py-2.5">
                <div className="label !text-[10px]">Empresa / oportunidad</div>
                <div className="mt-0.5 text-[12.5px] font-medium text-mist-50">{companyName}</div>
                {(presetDeal || (activity && deals.find((deal) => deal.id === activity.dealId))) && (
                  <div className="mt-0.5 text-[11px] text-mist-500">
                    {presetDeal?.title ?? deals.find((deal) => deal.id === activity?.dealId)?.title}
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-3">
                <div>
                  <label className="label mb-1.5 block" htmlFor="activity-deal">Oportunidad (opcional)</label>
                  <select
                    id="activity-deal"
                    className="input"
                    value={dealId}
                    onChange={(event) => {
                      setDealId(event.target.value);
                      if (event.target.value) setEntity(null);
                    }}
                  >
                    <option value="">Sin oportunidad · vincular solo a empresa</option>
                    {sortedDeals.map((deal) => (
                      <option key={deal.id} value={deal.id}>
                        {deal.empresa.razon_social} — {deal.title}
                      </option>
                    ))}
                  </select>
                </div>
                {!dealId && (
                  <div>
                    <div className="label mb-1.5">Empresa</div>
                    {entity ? (
                      <div className="flex items-center justify-between gap-2 rounded-lg border border-line bg-abyss-925/60 px-3 py-2">
                        <div className="min-w-0">
                          <div className="truncate text-[12.5px] font-medium text-mist-50">{entity.razon_social}</div>
                          <div className="text-[10.5px] text-mist-500">#{entity.cod_entidad} · {entity.estado}</div>
                        </div>
                        <button type="button" className="btn btn-xs btn-ghost" onClick={() => setEntity(null)}>
                          Cambiar
                        </button>
                      </div>
                    ) : loadingEntity ? (
                      <Skeleton className="h-9 w-full" />
                    ) : (
                      <EntitySearchInput
                        placeholder="Buscar empresa por nombre, RIF o código…"
                        onSelect={(selected) => setEntity(selected)}
                        clearOnSelect
                      />
                    )}
                  </div>
                )}
              </div>
            )}

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="label mb-1.5 block" htmlFor="activity-type">Tipo de actividad</label>
                <select id="activity-type" className="input" value={type} onChange={(event) => setType(event.target.value as ActivityType)}>
                  {(Object.keys(ACTIVITY_META) as ActivityType[]).map((item) => (
                    <option key={item} value={item}>
                      {ACTIVITY_META[item].label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="label mb-1.5 block" htmlFor="activity-due">Fecha y hora</label>
                <input
                  id="activity-due"
                  type="datetime-local"
                  className="input"
                  value={dueAt}
                  onChange={(event) => setDueAt(event.target.value)}
                />
              </div>
              <div className="sm:col-span-2">
                <label className="label mb-1.5 block" htmlFor="activity-title">Título (opcional)</label>
                <input
                  id="activity-title"
                  className="input"
                  placeholder={`Ej.: ${ACTIVITY_META[type].short} de seguimiento`}
                  value={title}
                  onChange={(event) => setTitle(event.target.value)}
                />
              </div>
              {canViewAll && (
                <div>
                  <label className="label mb-1.5 block" htmlFor="activity-owner">Responsable</label>
                  <select id="activity-owner" className="input" value={ownerId} onChange={(event) => setOwnerId(event.target.value)}>
                    {owners.map((owner) => (
                      <option key={owner.id} value={owner.id}>
                        {owner.name} · {owner.roleName}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              {isEdit && (
                <div className={canViewAll ? '' : 'sm:col-span-2'}>
                  <label className="label mb-1.5 block" htmlFor="activity-status">Estado</label>
                  <select id="activity-status" className="input" value={status} onChange={(event) => setStatus(event.target.value as ActivityStatus)}>
                    <option value="pendiente">Pendiente</option>
                    <option value="completada">Completada</option>
                    <option value="cancelada">Cancelada</option>
                  </select>
                </div>
              )}
              <div className="sm:col-span-2">
                <label className="label mb-1.5 block" htmlFor="activity-notes">Notas</label>
                <textarea
                  id="activity-notes"
                  className="input min-h-[76px] resize-y"
                  value={notes}
                  onChange={(event) => setNotes(event.target.value)}
                  placeholder="Objetivo de la visita, temas a tratar, direcciones…"
                />
              </div>
              {(isEdit || status === 'completada') && (
                <div className="sm:col-span-2">
                  <label className="label mb-1.5 block" htmlFor="activity-outcome">Resultado / conclusión</label>
                  <textarea
                    id="activity-outcome"
                    className="input min-h-[70px] resize-y"
                    value={outcome}
                    onChange={(event) => setOutcome(event.target.value)}
                    placeholder="Qué se logró, próximos pasos, pedido comprometido…"
                  />
                </div>
              )}
            </div>

            {error && (
              <div role="alert" className="rounded-md border border-rose-400/35 bg-rose-400/[0.08] px-3 py-2 text-[12px] text-rose-300">
                {error}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line bg-abyss-925/40 px-4 py-3">
            <div>
              {isEdit &&
                (confirmDelete ? (
                  <span className="flex items-center gap-1.5 text-[11.5px] text-rose-300">
                    ¿Eliminar actividad?
                    <button type="button" className="btn btn-xs btn-ghost" onClick={() => setConfirmDelete(false)}>
                      No
                    </button>
                    <button type="button" className="btn btn-xs btn-danger" onClick={() => void handleDelete()}>
                      Sí
                    </button>
                  </span>
                ) : (
                  <button type="button" className="btn btn-xs btn-danger" onClick={() => setConfirmDelete(true)}>
                    <Trash2 className="h-3 w-3" /> Eliminar
                  </button>
                ))}
            </div>
            <div className="flex items-center gap-2">
              <button type="button" className="btn btn-sm" onClick={onClose}>
                Cancelar
              </button>
              <button type="submit" className="btn btn-sm btn-primary" disabled={saving}>
                {saving ? <Spinner className="h-3.5 w-3.5 text-white" /> : isEdit ? <Save className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
                {isEdit ? 'Guardar cambios' : 'Programar actividad'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Modal: completar actividad                                          */
/* ------------------------------------------------------------------ */

function CompleteActivityModal({
  activity,
  onClose,
  onDone,
}: {
  activity: CrmActivity;
  onClose: () => void;
  onDone: () => void;
}) {
  const { toast } = useApp();
  const [outcome, setOutcome] = useState(activity.outcome ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [onClose]);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await api.patch(`/crm/activities/${activity.id}`, { status: 'completada', outcome: outcome.trim() });
      toast('Actividad completada', 'success');
      onDone();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="dialog-overlay fixed inset-0 z-[90] flex items-start justify-center overflow-y-auto px-4 py-[12vh] backdrop-blur-sm"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div role="dialog" aria-modal="true" aria-label="Completar actividad" className="animate-modal-in panel w-full max-w-md overflow-hidden">
        <div className="panel-header">
          <div className="flex items-center gap-3">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-400/10 text-emerald-300">
              <CheckCircle2 className="h-4 w-4" />
            </span>
            <div>
              <div className="text-[11.5px] font-semibold text-pos">Cierre de actividad</div>
              <h2 className="mt-0.5 text-[14px] font-semibold text-mist-50">Marcar como completada</h2>
            </div>
          </div>
          <button type="button" className="btn btn-xs btn-ghost !px-1.5" onClick={onClose} aria-label="Cerrar">
            <X className="h-4 w-4" />
          </button>
        </div>
        <form onSubmit={(event) => void handleSubmit(event)} className="space-y-3.5 p-4">
          <div className="rounded-lg border border-line bg-abyss-925/60 px-3 py-2.5">
            <div className="text-[12.5px] font-medium text-mist-50">{activity.title}</div>
            <div className="mt-0.5 text-[11px] text-mist-500">
              {activity.empresa.razon_social} · {fmtShortDateTime(activity.dueAt)}
            </div>
          </div>
          <div>
            <label className="label mb-1.5 block" htmlFor="complete-outcome">Resultado de la actividad</label>
            <textarea
              id="complete-outcome"
              className="input min-h-[96px] resize-y"
              placeholder="Ej.: Se presentó portafolio, cliente solicita cotización de 3 productos…"
              value={outcome}
              onChange={(event) => setOutcome(event.target.value)}
              autoFocus
            />
          </div>
          {error && (
            <div role="alert" className="rounded-md border border-rose-400/35 bg-rose-400/[0.08] px-3 py-2 text-[12px] text-rose-300">
              {error}
            </div>
          )}
          <div className="flex items-center justify-end gap-2 border-t border-line pt-3.5">
            <button type="button" className="btn btn-sm" onClick={onClose}>
              Cancelar
            </button>
            <button type="submit" className="btn btn-sm btn-primary" disabled={saving}>
              {saving ? <Spinner className="h-3.5 w-3.5 text-white" /> : <Check className="h-3.5 w-3.5" />} Completar actividad
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
