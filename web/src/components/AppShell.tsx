import { useCallback, useEffect, useRef, useState } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import { Sidebar } from './Sidebar';
import { Topbar } from './Topbar';
import { MobileNav } from './MobileNav';
import { AssistantWidget } from './AssistantWidget';
import { TickerBar } from './TickerBar';
import { CompareTray } from './CompareTray';
import { Toasts } from './Toasts';
import { AddToListModal } from './AddToListModal';
import { CommandPalette } from './CommandPalette';
import { useAuth } from '../context/AuthContext';

const SIDEBAR_KEY = 'atlas:sidebar-collapsed';

export function AppShell() {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine));
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(SIDEBAR_KEY) === '1';
    } catch {
      return false;
    }
  });
  const location = useLocation();
  const navigate = useNavigate();
  const mainRef = useRef<HTMLElement | null>(null);
  const { can } = useAuth();

  const toggleCollapsed = useCallback(() => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(SIDEBAR_KEY, next ? '1' : '0');
      } catch {
        // almacenamiento no disponible
      }
      return next;
    });
  }, []);

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      const target = event.target;
      const typing =
        target instanceof HTMLElement &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable);
      const key = event.key.toLowerCase();

      if ((event.metaKey || event.ctrlKey) && key === 'k') {
        event.preventDefault();
        setPaletteOpen((prev) => !prev);
        return;
      }
      if (typing) return;

      if ((event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && key === 'b') {
        event.preventDefault();
        toggleCollapsed();
        return;
      }
      if (event.altKey && !event.ctrlKey && !event.metaKey && key === 'm') {
        if (can(['crm.view', 'crm.manage'])) {
          event.preventDefault();
          navigate('/crm?tab=agenda');
        }
        return;
      }
      if (event.altKey && !event.ctrlKey && !event.metaKey && key === 'n') {
        if (can('crm.manage')) {
          event.preventDefault();
          navigate('/crm?tab=agenda&nuevaActividad=1');
        }
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [can, navigate, toggleCollapsed]);

  useEffect(() => {
    setMobileOpen(false);
    mainRef.current?.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, [location.pathname, location.search]);

  useEffect(() => {
    const goOnline = () => setOnline(true);
    const goOffline = () => setOnline(false);
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
    };
  }, []);

  return (
    <div className="app-canvas flex h-full overflow-hidden">
      {mobileOpen && (
        <div
          className="dialog-overlay fixed inset-0 z-[45] backdrop-blur-sm lg:hidden"
          onClick={() => setMobileOpen(false)}
          aria-hidden="true"
        />
      )}
      <Sidebar
        mobileOpen={mobileOpen}
        onClose={() => setMobileOpen(false)}
        collapsed={collapsed}
        onToggleCollapse={toggleCollapsed}
      />
      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar onMenu={() => setMobileOpen(true)} onOpenPalette={() => setPaletteOpen(true)} />
        {!online && (
          <div role="status" className="flex shrink-0 items-center justify-center gap-2 border-b border-amber/30 bg-amber/[0.08] px-3 py-1.5 text-[11px] font-medium text-amber-200">
            <span className="h-1.5 w-1.5 rounded-full bg-amber" />
            Sin conexión · usando datos en caché del dispositivo
          </div>
        )}
        <TickerBar />
        <main ref={mainRef} className="relative flex-1 overflow-y-auto overscroll-contain">
          <div className="mx-auto w-full max-w-[1640px] px-3 pb-[calc(6.25rem+env(safe-area-inset-bottom))] pt-4 sm:px-4 sm:pb-28 sm:pt-5 lg:px-6 lg:pb-10 lg:pt-6">
            <Outlet />
          </div>
        </main>
      </div>
      <MobileNav onMore={() => setMobileOpen(true)} menuOpen={mobileOpen} />
      <AssistantWidget />
      {can('compare.view') && <CompareTray />}
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
      <AddToListModal />
      <Toasts />
    </div>
  );
}
