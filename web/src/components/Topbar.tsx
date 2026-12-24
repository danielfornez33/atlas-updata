import { useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Menu, RefreshCw, Search, Sun } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { cn, timeAgo } from '../lib/format';
import { ThemeToggle } from './ThemeToggle';
import { CreditsMenu } from './CreditsMenu';
import { UserMenu } from './UserMenu';

export function Topbar({ onMenu, onOpenPalette }: { onMenu: () => void; onOpenPalette: () => void }) {
  const { ticker, tickerError, refreshTicker, crmSummary } = useApp();
  const { can } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [refreshing, setRefreshing] = useState(false);

  const canCrm = can(['crm.view', 'crm.manage']);
  const isMiDia = location.pathname === '/crm' && new URLSearchParams(location.search).get('tab') === 'agenda';
  const pending = crmSummary?.pending ?? 0;
  const overdue = crmSummary?.overdue ?? 0;
  const miDiaTitle = crmSummary?.next
    ? `Mi día · Próxima: ${crmSummary.next.title}${crmSummary.next.empresa_nombre ? ` (${crmSummary.next.empresa_nombre})` : ''}. Atajo: Alt+M`
    : 'Mi día · Agenda de visitas y llamadas. Atajo: Alt+M';

  const isMac = typeof navigator !== 'undefined' && /mac|iphone|ipad/i.test(navigator.platform || '');
  const todayLabel = new Intl.DateTimeFormat('es-VE', { day: '2-digit', month: 'short', year: 'numeric' }).format(new Date());

  const handleRefresh = async () => {
    setRefreshing(true);
    await refreshTicker();
    setRefreshing(false);
  };

  return (
    <header className="relative z-40 flex h-14 shrink-0 items-center justify-between gap-3 border-b border-line bg-abyss-900/75 px-3 backdrop-blur-xl lg:px-6">
      <div className="flex min-w-0 flex-1 items-center gap-2.5">
        <button type="button" className="btn btn-sm btn-ghost px-2 lg:hidden" onClick={onMenu} aria-label="Abrir menú">
          <Menu className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={onOpenPalette}
          className="group flex h-8 w-full max-w-md items-center gap-2.5 rounded-[4px] border border-line-strong bg-abyss-800/80 px-3 text-left text-[12.5px] text-mist-500 transition-colors hover:border-line-bright hover:bg-abyss-800 hover:text-mist-300"
        >
          <Search className="h-3.5 w-3.5 shrink-0 text-mist-500 group-hover:text-signal" />
          <span className="flex-1 truncate">Buscar empresas, envíos, páginas…</span>
          <kbd className="hidden shrink-0 rounded-[3px] border border-line-strong bg-abyss-925 px-1.5 py-0.5 text-[10px] text-mist-500 sm:block">
            {isMac ? '⌘K' : 'Ctrl K'}
          </kbd>
        </button>
      </div>

      <div className="flex shrink-0 items-center gap-2.5">
        <div className="hidden items-center gap-2 2xl:flex">
          {ticker ? (
            <>
              <span className="live-dot h-1.5 w-1.5 rounded-full bg-pos" />
              <span className="text-[12px] text-mist-400">Fuente de datos en línea</span>
              <span className="text-mist-600">·</span>
              <span className="text-[11.5px] text-mist-500">actualizado {timeAgo(ticker.generatedAt)}</span>
            </>
          ) : (
            <>
              <span className="h-1.5 w-1.5 rounded-full bg-neg" />
              <span className="text-[12px] text-neg">{tickerError ?? 'Conectando con la fuente…'}</span>
            </>
          )}
        </div>
        {canCrm && (
          <button
            type="button"
            onClick={() => navigate('/crm?tab=agenda')}
            title={miDiaTitle}
            aria-label={`Mi día: ${pending === 0 ? 'sin tareas pendientes' : `${pending} pendientes${overdue > 0 ? `, ${overdue} atrasadas` : ''}`}`}
            aria-current={isMiDia ? 'page' : undefined}
            className={cn(
              'flex h-8 items-center gap-1.5 rounded-md border px-2 text-[11.5px] font-semibold transition-colors',
              isMiDia
                ? 'border-signal/50 bg-signal/10 text-signal-bright'
                : 'border-line bg-abyss-800/70 text-mist-100 hover:border-line-bright hover:bg-abyss-750',
            )}
          >
            <Sun className={cn('h-3.5 w-3.5', overdue > 0 ? 'text-rose-300' : 'text-amber')} />
            <span className="hidden xl:inline">Mi día</span>
            {pending > 0 && (
              <span
                className={cn(
                  'nums rounded px-1 py-0.5 text-[9.5px] font-semibold',
                  overdue > 0 ? 'bg-rose-400/15 text-rose-300' : 'bg-amber/15 text-amber-200',
                )}
              >
                {overdue > 0 ? `${overdue}!` : pending}
              </span>
            )}
          </button>
        )}
        <CreditsMenu />
        <ThemeToggle />
        <button
          type="button"
          className="btn btn-xs btn-ghost !px-1.5"
          onClick={() => void handleRefresh()}
          disabled={refreshing}
          title="Refrescar indicadores de mercado"
        >
          <RefreshCw className={cn('h-3.5 w-3.5', refreshing && 'animate-spin')} />
        </button>
        <span className="hidden h-4 w-px bg-line md:block" />
        <span className="hidden text-[11.5px] text-mist-500 xl:block">{todayLabel}</span>
        <span className="hidden h-4 w-px bg-line md:block" />
        <UserMenu />
      </div>
    </header>
  );
}
