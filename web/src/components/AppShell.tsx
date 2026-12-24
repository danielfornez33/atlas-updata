import { useCallback, useEffect, useRef, useState } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import { Sidebar } from './Sidebar';
import { Topbar } from './Topbar';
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
  }, [location.pathname]);

  return (
    <div className="app-canvas flex h-full overflow-hidden">
      {mobileOpen && (
        <div
          className="dialog-overlay fixed inset-0 z-40 backdrop-blur-sm lg:hidden"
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
        <TickerBar />
        <main ref={mainRef} className="relative flex-1 overflow-y-auto">
          <div className="mx-auto w-full max-w-[1640px] px-4 pb-28 pt-5 lg:px-6 lg:pt-6">
            <Outlet />
          </div>
        </main>
      </div>
      {can('compare.view') && <CompareTray />}
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
      <AddToListModal />
      <Toasts />
    </div>
  );
}
