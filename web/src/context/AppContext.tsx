import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { api } from '../lib/api';
import { errorMessage } from '../lib/format';
import { useLocalStorage } from '../lib/hooks';
import { useAuth } from './AuthContext';
import type {
  AlertRule,
  BcvRatesPayload,
  CrmSummary,
  ProspectList,
  Stage,
  TickerData,
  Workspace,
} from '../lib/types';

export type ToastKind = 'success' | 'error' | 'info' | 'warning';
export interface Toast {
  id: number;
  message: string;
  kind: ToastKind;
}

interface AddToListState {
  open: boolean;
  codes: string[];
  label?: string;
}

interface AppContextValue {
  workspace: Workspace | null;
  workspaceLoading: boolean;
  workspaceError: string | null;
  refreshWorkspace: () => Promise<void>;
  createList: (name: string, description?: string) => Promise<ProspectList | null>;
  updateList: (id: string, patch: { name?: string; description?: string }) => Promise<void>;
  deleteList: (id: string) => Promise<void>;
  addToList: (listId: string, codes: string[]) => Promise<boolean>;
  updateListItem: (listId: string, cod: string, patch: { stage?: Stage; note?: string }) => Promise<void>;
  removeListItem: (listId: string, cod: string) => Promise<void>;
  addWatch: (codes: string[]) => Promise<void>;
  removeWatch: (cod: string) => Promise<void>;
  createRule: (rule: Partial<AlertRule>) => Promise<boolean>;
  updateRule: (id: string, patch: Partial<AlertRule>) => Promise<void>;
  deleteRule: (id: string) => Promise<void>;

  ticker: TickerData | null;
  tickerError: string | null;
  refreshTicker: () => Promise<void>;

  crmSummary: CrmSummary | null;
  refreshCrmSummary: () => Promise<void>;

  bcvRates: BcvRatesPayload | null;
  bcvRatesLoading: boolean;
  bcvRatesError: string | null;
  refreshBcvRates: (force?: boolean) => Promise<void>;

  compare: string[];
  addCompare: (codes: string[]) => void;
  removeCompare: (cod: string) => void;
  clearCompare: () => void;

  toasts: Toast[];
  toast: (message: string, kind?: ToastKind) => void;
  dismissToast: (id: number) => void;

  addToListState: AddToListState;
  openAddToList: (codes: string[], label?: string) => void;
  closeAddToList: () => void;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [workspaceLoading, setWorkspaceLoading] = useState(true);
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);
  const [ticker, setTicker] = useState<TickerData | null>(null);
  const [tickerError, setTickerError] = useState<string | null>(null);
  const [crmSummary, setCrmSummary] = useState<CrmSummary | null>(null);
  const [bcvRates, setBcvRates] = useState<BcvRatesPayload | null>(null);
  const [bcvRatesLoading, setBcvRatesLoading] = useState(true);
  const [bcvRatesError, setBcvRatesError] = useState<string | null>(null);
  const { can } = useAuth();
  const canCrm = can(['crm.view', 'crm.manage']);
  const [compare, setCompare] = useLocalStorage<string[]>('atlas:compare', []);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [addToListState, setAddToListState] = useState<AddToListState>({ open: false, codes: [] });
  const toastId = useRef(0);

  const dismissToast = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const toast = useCallback(
    (message: string, kind: ToastKind = 'info') => {
      const id = ++toastId.current;
      setToasts((prev) => [...prev.slice(-4), { id, message, kind }]);
      window.setTimeout(() => dismissToast(id), 4500);
    },
    [dismissToast],
  );

  const refreshWorkspace = useCallback(async () => {
    try {
      const ws = await api.get<Workspace>('/workspace');
      setWorkspace(ws);
      setWorkspaceError(null);
    } catch (error) {
      setWorkspaceError(errorMessage(error));
    } finally {
      setWorkspaceLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshWorkspace();
  }, [refreshWorkspace]);

  const refreshTicker = useCallback(async () => {
    try {
      const data = await api.get<TickerData>('/ticker');
      setTicker(data);
      setTickerError(null);
    } catch (error) {
      setTickerError(errorMessage(error));
    }
  }, []);

  useEffect(() => {
    refreshTicker();
    const timer = window.setInterval(refreshTicker, 180_000);
    return () => window.clearInterval(timer);
  }, [refreshTicker]);

  const refreshBcvRates = useCallback(async (force = false) => {
    setBcvRatesLoading(true);
    try {
      const data = await api.get<BcvRatesPayload>('/rates/bcv', force ? { refresh: '1' } : undefined);
      setBcvRates(data);
      setBcvRatesError(null);
    } catch (error) {
      setBcvRatesError(errorMessage(error));
    } finally {
      setBcvRatesLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshBcvRates();
    const timer = window.setInterval(() => void refreshBcvRates(), 15 * 60_000);
    return () => window.clearInterval(timer);
  }, [refreshBcvRates]);

  const refreshCrmSummary = useCallback(async () => {
    if (!canCrm) {
      setCrmSummary(null);
      return;
    }
    try {
      setCrmSummary(await api.get<CrmSummary>('/crm/summary'));
    } catch {
      // el resumen es auxiliar de navegación; no bloquea la UI
    }
  }, [canCrm]);

  useEffect(() => {
    void refreshCrmSummary();
    if (!canCrm) return;
    const timer = window.setInterval(() => void refreshCrmSummary(), 45_000);
    return () => window.clearInterval(timer);
  }, [refreshCrmSummary, canCrm]);

  const run = useCallback(
    async (fn: () => Promise<Workspace>, successMessage?: string): Promise<Workspace | null> => {
      try {
        const next = await fn();
        setWorkspace(next);
        setWorkspaceError(null);
        if (successMessage) toast(successMessage, 'success');
        return next;
      } catch (error) {
        toast(errorMessage(error), 'error');
        return null;
      }
    },
    [toast],
  );

  const createList = useCallback(
    async (name: string, description?: string) => {
      try {
        const next = await api.post<Workspace>('/lists', { name, description });
        setWorkspace(next);
        toast(`Lista «${name}» creada`, 'success');
        return next.lists[next.lists.length - 1] ?? null;
      } catch (error) {
        toast(errorMessage(error), 'error');
        return null;
      }
    },
    [toast],
  );

  const updateList = useCallback(
    async (id: string, patch: { name?: string; description?: string }) => {
      await run(() => api.patch<Workspace>(`/lists/${id}`, patch), 'Lista actualizada');
    },
    [run],
  );

  const deleteList = useCallback(
    async (id: string) => {
      await run(() => api.delete<Workspace>(`/lists/${id}`), 'Lista eliminada');
    },
    [run],
  );

  const addToList = useCallback(
    async (listId: string, codes: string[]) => {
      const res = await run(() => api.post<Workspace>(`/lists/${listId}/items`, { codes }));
      return Boolean(res);
    },
    [run],
  );

  const updateListItem = useCallback(
    async (listId: string, cod: string, patch: { stage?: Stage; note?: string }) => {
      await run(() => api.patch<Workspace>(`/lists/${listId}/items/${encodeURIComponent(cod)}`, patch), 'Ítem actualizado');
    },
    [run],
  );

  const removeListItem = useCallback(
    async (listId: string, cod: string) => {
      await run(() => api.delete<Workspace>(`/lists/${listId}/items/${encodeURIComponent(cod)}`), 'Empresa quitada de la lista');
    },
    [run],
  );

  const addWatch = useCallback(
    async (codes: string[]) => {
      try {
        const next = await api.post<Workspace>('/watchlist', { codes });
        setWorkspace(next);
        const singular = codes.length === 1;
        toast(singular ? 'Empresa añadida a la watchlist' : `${codes.length} empresas añadidas a la watchlist`, 'success');
      } catch (error) {
        toast(errorMessage(error), 'error');
      }
    },
    [toast],
  );

  const removeWatch = useCallback(
    async (cod: string) => {
      await run(() => api.delete<Workspace>(`/watchlist/${encodeURIComponent(cod)}`), 'Empresa quitada de la watchlist');
    },
    [run],
  );

  const createRule = useCallback(
    async (rule: Partial<AlertRule>) => {
      const res = await run(() => api.post<Workspace>('/rules', rule), 'Regla de alerta creada');
      return Boolean(res);
    },
    [run],
  );

  const updateRule = useCallback(
    async (id: string, patch: Partial<AlertRule>) => {
      await run(() => api.patch<Workspace>(`/rules/${id}`, patch));
    },
    [run],
  );

  const deleteRule = useCallback(
    async (id: string) => {
      await run(() => api.delete<Workspace>(`/rules/${id}`), 'Regla eliminada');
    },
    [run],
  );

  const addCompare = useCallback(
    (codes: string[]) => {
      setCompare((prev) => {
        const next = [...prev];
        for (const code of codes) {
          if (next.includes(code)) continue;
          if (next.length >= 4) {
            toast('Puedes comparar hasta 4 empresas a la vez', 'warning');
            break;
          }
          next.push(code);
        }
        return next;
      });
    },
    [setCompare, toast],
  );

  const removeCompare = useCallback(
    (cod: string) => {
      setCompare((prev) => prev.filter((c) => c !== cod));
    },
    [setCompare],
  );

  const clearCompare = useCallback(() => setCompare([]), [setCompare]);

  const openAddToList = useCallback((codes: string[], label?: string) => {
    if (!codes.length) return;
    setAddToListState({ open: true, codes, label });
  }, []);

  const closeAddToList = useCallback(() => {
    setAddToListState({ open: false, codes: [] });
  }, []);

  const value = useMemo<AppContextValue>(
    () => ({
      workspace,
      workspaceLoading,
      workspaceError,
      refreshWorkspace,
      createList,
      updateList,
      deleteList,
      addToList,
      updateListItem,
      removeListItem,
      addWatch,
      removeWatch,
      createRule,
      updateRule,
      deleteRule,
      ticker,
      tickerError,
      refreshTicker,
      crmSummary,
      refreshCrmSummary,
      bcvRates,
      bcvRatesLoading,
      bcvRatesError,
      refreshBcvRates,
      compare,
      addCompare,
      removeCompare,
      clearCompare,
      toasts,
      toast,
      dismissToast,
      addToListState,
      openAddToList,
      closeAddToList,
    }),
    [
      workspace,
      workspaceLoading,
      workspaceError,
      refreshWorkspace,
      createList,
      updateList,
      deleteList,
      addToList,
      updateListItem,
      removeListItem,
      addWatch,
      removeWatch,
      createRule,
      updateRule,
      deleteRule,
      ticker,
      tickerError,
      refreshTicker,
      crmSummary,
      refreshCrmSummary,
      bcvRates,
      bcvRatesLoading,
      bcvRatesError,
      refreshBcvRates,
      compare,
      addCompare,
      removeCompare,
      clearCompare,
      toasts,
      toast,
      dismissToast,
      addToListState,
      openAddToList,
      closeAddToList,
    ],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp debe usarse dentro de AppProvider');
  return ctx;
}
