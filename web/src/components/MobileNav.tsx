import { Link, useLocation } from 'react-router-dom';
import { Building2, LayoutDashboard, Menu, Route, Sun, type LucideIcon } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { cn } from '../lib/format';

interface MobileItem {
  to: string;
  label: string;
  icon: LucideIcon;
  badge?: number;
  alert?: boolean;
  match: (pathname: string) => boolean;
}

/** Barra inferior de navegación para teléfonos (PWA y navegador móvil). */
export function MobileNav({ onMore, menuOpen }: { onMore: () => void; menuOpen: boolean }) {
  const { can } = useAuth();
  const { crmSummary } = useApp();
  const location = useLocation();
  const pathname = location.pathname;

  const items: MobileItem[] = [];
  if (can('dashboard.view')) {
    items.push({ to: '/', label: 'Inicio', icon: LayoutDashboard, match: (path) => path === '/' });
  }
  if (can('directory.view')) {
    items.push({ to: '/empresas', label: 'Directorio', icon: Building2, match: (path) => path === '/empresas' || path.startsWith('/empresas/') });
  }
  if (can(['crm.view', 'crm.manage'])) {
    const pending = crmSummary?.pending ?? 0;
    const overdue = crmSummary?.overdue ?? 0;
    items.push({
      to: '/mi-dia',
      label: 'Mi día',
      icon: Sun,
      badge: pending > 0 ? pending : undefined,
      alert: overdue > 0,
      match: (path) => path === '/mi-dia' || path === '/crm',
    });
  }
  if (can(['field.view', 'field.manage', 'field.supervise'])) {
    items.push({ to: '/campo', label: 'Ruta', icon: Route, match: (path) => path === '/campo' });
  }

  return (
    <nav
      aria-label="Navegación móvil"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-abyss-900/95 backdrop-blur-xl lg:hidden"
      style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
    >
      <div className="mx-auto flex max-w-lg items-stretch justify-around px-1.5 pt-1.5">
        {items.map((item) => {
          const Icon = item.icon;
          const active = item.match(pathname);
          return (
            <Link
              key={item.to}
              to={item.to}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'relative flex min-h-[50px] flex-1 flex-col items-center justify-center gap-0.5 rounded-lg px-1 py-1 text-[10px] font-semibold transition-colors',
                active ? 'bg-signal/10 text-signal' : 'text-mist-500 active:bg-abyss-800 active:text-mist-100',
              )}
            >
              <span className="relative">
                <Icon className="h-[19px] w-[19px]" strokeWidth={active ? 2.1 : 1.8} />
                {item.badge !== undefined && (
                  <span
                    className={cn(
                      'nums absolute -right-2.5 -top-1.5 flex h-3.5 min-w-[14px] items-center justify-center rounded-full px-1 text-[8.5px] font-bold leading-none',
                      item.alert ? 'bg-rose-400 text-[#2b0606]' : 'bg-amber text-[#2b1b00]',
                    )}
                  >
                    {item.badge > 99 ? '99+' : item.badge}
                  </span>
                )}
              </span>
              <span className="max-w-full truncate">{item.label}</span>
            </Link>
          );
        })}
        <button
          type="button"
          onClick={onMore}
          aria-label="Abrir más opciones"
          aria-expanded={menuOpen}
          className={cn(
            'relative flex min-h-[50px] flex-1 flex-col items-center justify-center gap-0.5 rounded-lg px-1 py-1 text-[10px] font-semibold transition-colors',
            menuOpen ? 'bg-signal/10 text-signal' : 'text-mist-500 active:bg-abyss-800 active:text-mist-100',
          )}
        >
          <Menu className="h-[19px] w-[19px]" strokeWidth={menuOpen ? 2.1 : 1.8} />
          <span>Más</span>
        </button>
      </div>
    </nav>
  );
}
