import { Link, NavLink, useLocation } from 'react-router-dom';
import {
  Briefcase,
  Landmark,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  RefreshCw,
  Sun,
  X,
} from 'lucide-react';
import { NAV_GROUPS } from '../lib/constants';
import { useApp } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { cn } from '../lib/format';
import { UpdataLogo } from './UpdataLogo';
import { PwaInstallButton } from './PwaInstall';
import { ThemeToggle } from './ThemeToggle';

export function Sidebar({
  mobileOpen,
  onClose,
  collapsed,
  onToggleCollapse,
}: {
  mobileOpen: boolean;
  onClose: () => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
}) {
  const { workspace, crmSummary, bcvRates, bcvRatesLoading, bcvRatesError, refreshBcvRates, toast } = useApp();
  const { can } = useAuth();
  const location = useLocation();

  const canCrm = can(['crm.view', 'crm.manage']);
  const canManageCrm = can('crm.manage');
  const isMiDia = location.pathname === '/crm' && new URLSearchParams(location.search).get('tab') === 'agenda';

  const visibleGroups = NAV_GROUPS.map((group) => ({
    ...group,
    items: group.items.filter((item) => can(item.permission)),
  })).filter((group) => group.items.length > 0);

  const badgeFor = (key?: 'watchlist' | 'alerts' | 'lists' | 'crm'): number => {
    if (key === 'lists') return workspace?.lists.length ?? 0;
    if (key === 'watchlist') return workspace?.watchlist.length ?? 0;
    if (key === 'crm') return crmSummary?.pending ?? 0;
    return 0;
  };

  const pending = crmSummary?.pending ?? 0;
  const overdue = crmSummary?.overdue ?? 0;
  const todayCount = crmSummary?.today ?? 0;
  const miDiaSubtitle = !crmSummary
    ? 'Agenda de visitas y llamadas'
    : pending === 0
      ? 'Sin tareas pendientes'
      : `${pending} pendiente${pending === 1 ? '' : 's'}${overdue > 0 ? ` · ${overdue} atrasada${overdue === 1 ? '' : 's'}` : todayCount > 0 ? ` · ${todayCount} para hoy` : ''}`;
  const miDiaTitle = crmSummary?.next
    ? `Mi día · Próxima: ${crmSummary.next.title}${crmSummary.next.empresa_nombre ? ` (${crmSummary.next.empresa_nombre})` : ''}. Atajo: Alt+M`
    : 'Mi día · Agenda de visitas y llamadas. Atajo: Alt+M';

  const usdRate = bcvRates?.usd?.value ?? null;
  const eurRate = bcvRates?.eur?.value ?? null;
  const formatRate = (value: number | null) =>
    value !== null && Number.isFinite(value)
      ? new Intl.NumberFormat('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value)
      : '—';
  const rateDateLabel = (() => {
    if (!bcvRates?.updatedAt) return null;
    const date = new Date(bcvRates.updatedAt);
    if (!Number.isFinite(date.getTime())) return bcvRates.updatedAt;
    return new Intl.DateTimeFormat('es-VE', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'America/Caracas' }).format(date);
  })();
  const ratesTooltip = `Dólar BCV: Bs. ${formatRate(usdRate)} · Euro BCV: Bs. ${formatRate(eurRate)}`;

  return (
    <aside
      id="primary-sidebar"
      aria-label="Navegación principal"
      className={cn(
        'fixed inset-y-0 left-0 z-50 flex shrink-0 flex-col border-r border-line bg-abyss-900/95 pt-[env(safe-area-inset-top)] backdrop-blur-xl transition-[width,transform] duration-200 lg:static lg:translate-x-0 lg:bg-abyss-900/80 lg:pt-0',
        collapsed ? 'w-[282px] max-w-[86vw] lg:w-[72px]' : 'w-[282px] max-w-[86vw] lg:w-[240px]',
        mobileOpen ? 'translate-x-0' : '-translate-x-full',
      )}
    >
      <button
        type="button"
        onClick={onToggleCollapse}
        title={collapsed ? 'Expandir menú lateral (Ctrl+B)' : 'Colapsar menú lateral (Ctrl+B)'}
        aria-label={collapsed ? 'Expandir menú lateral' : 'Colapsar menú lateral'}
        aria-controls="primary-sidebar"
        aria-expanded={!collapsed}
        className="absolute -right-3 top-[22px] z-10 hidden h-7 w-7 items-center justify-center rounded-full border border-line-strong bg-abyss-800 text-mist-500 shadow-[var(--shadow-card)] transition-colors hover:border-line-bright hover:bg-abyss-750 hover:text-mist-100 lg:flex"
      >
        {collapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
      </button>

      <div className={cn('flex items-center gap-2.5 px-4 pb-2.5 pt-4', collapsed && 'lg:justify-center lg:px-0')}>
        <Link to="/" className="flex min-w-0 items-center gap-2.5" onClick={onClose} title="Updata · Ir al inicio">
          <UpdataLogo collapsed={collapsed} size="sm" markSrc="/updata-sidebar-icon.png" />
        </Link>
        <button type="button" className="btn btn-sm btn-ghost ml-auto !px-2.5 lg:hidden" onClick={onClose} aria-label="Cerrar menú">
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Acceso rápido: Mi día */}
      {canCrm && (
        <div className={cn('px-2.5 pb-2 pt-1', collapsed && 'lg:px-2')}>
          <Link
            to="/crm?tab=agenda"
            onClick={onClose}
            title={miDiaTitle}
            aria-current={isMiDia ? 'page' : undefined}
            aria-label={`Mi día: ${miDiaSubtitle}`}
            className={cn(
              'group relative flex items-center gap-2.5 rounded-lg border p-2.5 transition-all',
              collapsed && 'lg:justify-center lg:p-2',
              isMiDia
                ? 'border-signal/50 bg-signal/10 shadow-[var(--shadow-card)]'
                : 'border-line bg-abyss-800/70 hover:border-line-strong hover:bg-abyss-750',
            )}
          >
            <span
              className={cn(
                'relative flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors',
                overdue > 0 ? 'bg-rose-400/10 text-rose-300' : isMiDia ? 'bg-signal/15 text-signal' : 'bg-amber/10 text-amber',
              )}
            >
              <Sun className="h-4 w-4" strokeWidth={1.9} />
              {pending > 0 && (
                <span
                  className={cn(
                    'absolute -right-1 -top-1 hidden h-2 w-2 rounded-full lg:block',
                    overdue > 0 ? 'bg-neg' : 'bg-amber',
                  )}
                />
              )}
            </span>
            <span className={cn('min-w-0 flex-1', collapsed && 'lg:hidden')}>
              <span className="flex items-center gap-1.5">
                <span className="text-[12.5px] font-semibold text-mist-50">Mi día</span>
                <kbd className="ml-auto rounded-[3px] border border-line-strong bg-abyss-925 px-1 py-0.5 text-[9px] text-mist-500">Alt+M</kbd>
              </span>
              <span className={cn('mt-0.5 block truncate text-[10.5px]', overdue > 0 ? 'text-rose-300' : 'text-mist-500')}>
                {miDiaSubtitle}
              </span>
            </span>
            {collapsed && pending > 0 && (
              <span
                className={cn(
                  'nums hidden shrink-0 rounded-md border px-1.5 py-0.5 text-[10px] font-semibold lg:absolute lg:-right-1 lg:-top-1 lg:inline lg:border-0 lg:bg-transparent lg:p-0 lg:text-[9px]',
                  overdue > 0 ? 'text-rose-300' : 'text-amber-300',
                )}
              >
                {overdue > 0 ? `${overdue}!` : pending}
              </span>
            )}
          </Link>

          {canManageCrm && (
            <>
              <div className={cn('mt-1.5 flex gap-1.5', collapsed && 'lg:hidden')}>
                <Link
                  to="/crm?tab=agenda&nuevaActividad=1"
                  onClick={onClose}
                  className="btn btn-xs flex-1 !justify-center"
                  title="Programar nueva actividad (Alt+N)"
                >
                  <Plus className="h-3 w-3" /> Actividad
                </Link>
                <Link
                  to="/crm?tab=pipeline&nuevo=1"
                  onClick={onClose}
                  className="btn btn-xs flex-1 !justify-center"
                  title="Crear nueva oportunidad"
                >
                  <Briefcase className="h-3 w-3" /> Oportunidad
                </Link>
              </div>
              {collapsed && (
                <div className="mt-1.5 hidden flex-col items-center gap-1.5 lg:flex">
                  <Link
                    to="/crm?tab=agenda&nuevaActividad=1"
                    onClick={onClose}
                    title="Programar nueva actividad (Alt+N)"
                    className="flex h-7 w-7 items-center justify-center rounded-md border border-line bg-abyss-800/70 text-mist-400 transition-colors hover:border-line-strong hover:text-signal"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </Link>
                  <Link
                    to="/crm?tab=pipeline&nuevo=1"
                    onClick={onClose}
                    title="Crear nueva oportunidad"
                    className="flex h-7 w-7 items-center justify-center rounded-md border border-line bg-abyss-800/70 text-mist-400 transition-colors hover:border-line-strong hover:text-signal"
                  >
                    <Briefcase className="h-3.5 w-3.5" />
                  </Link>
                </div>
              )}
            </>
          )}
        </div>
      )}

      <nav aria-label="Secciones" className={cn('flex-1 overflow-y-auto pb-2 pt-1', collapsed ? 'px-2.5 lg:px-2' : 'px-2.5')}>
        {visibleGroups.map((group) => (
          <div key={group.title} className={cn('mb-3 last:mb-0', collapsed && 'lg:mb-2')}>
            <div className={cn('label px-2.5 pb-1 pt-1.5 !text-[11px] !font-semibold text-mist-500', collapsed && 'lg:hidden')}>
              {group.title}
            </div>
            <div className="space-y-0.5">
              {group.items.map((item) => {
                const Icon = item.icon;
                const count = badgeFor(item.badgeKey);
                const alertBadge = item.badgeKey === 'crm' ? overdue > 0 : false;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.to === '/'}
                    onClick={onClose}
                    title={collapsed ? item.label : undefined}
                    className={({ isActive }) =>
                      cn(
                        'group relative flex items-center gap-2.5 rounded-md px-2.5 py-2.5 text-[13px] font-medium transition-colors lg:py-2',
                        collapsed && 'lg:justify-center lg:px-0',
                        isActive
                          ? 'bg-signal/10 text-mist-50'
                          : 'text-mist-400 hover:bg-abyss-750/80 hover:text-mist-100',
                      )
                    }
                  >
                    {({ isActive }) => (
                      <>
                        {isActive && <span className="absolute inset-y-1.5 left-0 w-[3px] rounded-full bg-signal" />}
                        <Icon
                          className={cn('h-4 w-4 shrink-0 transition-colors', isActive ? 'text-signal' : 'text-mist-500 group-hover:text-mist-300')}
                          strokeWidth={1.8}
                        />
                        <span className={cn('flex-1 truncate', collapsed && 'lg:hidden')}>{item.label}</span>
                        {count > 0 && (
                          <span
                            className={cn(
                              'nums rounded-[4px] border px-1.5 py-0.5 text-[10.5px] font-medium',
                              alertBadge
                                ? 'border-rose-400/40 bg-rose-400/10 text-rose-300'
                                : 'border-line bg-abyss-800 text-mist-400',
                              collapsed && 'lg:absolute lg:right-0.5 lg:top-0.5 lg:border-0 lg:bg-transparent lg:p-0 lg:text-[9px] lg:text-signal',
                            )}
                          >
                            {item.badgeKey === 'crm' && overdue > 0 ? `${overdue}!` : count}
                          </span>
                        )}
                      </>
                    )}
                  </NavLink>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      <div className="border-t border-line p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] lg:pb-3">
        <div className="mb-2.5 flex items-center justify-between gap-2 lg:hidden">
          <span className="text-[11px] font-medium text-mist-500">Tema de la interfaz</span>
          <ThemeToggle />
        </div>
        <PwaInstallButton onNotice={toast} />
        <div className={cn('mt-2.5 rounded-lg border border-line bg-abyss-800/70 p-3', collapsed && 'lg:hidden')}>
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-[11.5px] font-semibold text-mist-400">
              <Landmark className="h-3.5 w-3.5 text-signal" />
              Tasas BCV
            </span>
            <button
              type="button"
              onClick={() => void refreshBcvRates(true)}
              disabled={bcvRatesLoading}
              title="Actualizar tasas oficiales BCV"
              aria-label="Actualizar tasas BCV"
              className="flex h-5 w-5 items-center justify-center rounded text-mist-500 transition-colors hover:bg-abyss-750 hover:text-mist-100 disabled:opacity-50"
            >
              <RefreshCw className={cn('h-3 w-3', bcvRatesLoading && 'animate-spin')} />
            </button>
          </div>
          {bcvRates && (usdRate !== null || eurRate !== null) ? (
            <div className="mt-2.5 space-y-1.5 text-[11.5px]">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-mist-400">
                  <span className="flex h-4 w-4 items-center justify-center rounded border border-signal/35 bg-signal/10 text-[9px] font-bold text-signal-bright">$</span>
                  Dólar BCV
                </span>
                <span className="nums font-semibold text-mist-100">Bs. {formatRate(usdRate)}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-mist-400">
                  <span className="flex h-4 w-4 items-center justify-center rounded border border-violet/35 bg-violet/10 text-[9px] font-bold text-violet">€</span>
                  Euro BCV
                </span>
                <span className="nums font-semibold text-mist-100">Bs. {formatRate(eurRate)}</span>
              </div>
            </div>
          ) : (
            <p className="mt-2 text-[11px] leading-snug text-mist-500">
              {bcvRatesLoading ? 'Consultando tasas oficiales…' : bcvRatesError ?? 'Tasas BCV no disponibles.'}
            </p>
          )}
          <div className="mt-2 border-t border-line pt-1.5 text-[10px] leading-snug text-mist-500">
            {bcvRates && (usdRate !== null || eurRate !== null)
              ? `${bcvRates.stale ? 'Última tasa disponible' : 'Tasa oficial BCV'}${rateDateLabel ? ` · ${rateDateLabel}` : ''}`
              : 'Fuente oficial del Banco Central de Venezuela'}
          </div>
        </div>

        {collapsed && (
          <div className="hidden flex-col items-center gap-1.5 py-1 lg:flex">
            <span
              title={ratesTooltip}
              className="flex h-7 w-7 items-center justify-center rounded-md border border-line bg-abyss-800/70 text-signal"
            >
              <Landmark className="h-3.5 w-3.5" />
            </span>
            <span className="text-[9.5px] text-mist-600">v1.1</span>
          </div>
        )}

        <div className={cn('mt-2.5 flex items-center justify-between px-1 text-[10.5px] text-mist-600', collapsed && 'lg:hidden')}>
          <span>v1.1.0</span>
          <span>Datos protegidos</span>
        </div>
      </div>
    </aside>
  );
}
