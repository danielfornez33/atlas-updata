import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api } from '../lib/api';
import { errorMessage } from '../lib/format';
import type { RevealRequest, RevealResult, WalletSummary } from '../lib/types';

interface CreditsContextValue {
  wallet: WalletSummary | null;
  loading: boolean;
  error: string | null;
  reload: () => Promise<void>;
  reveal: (codEntidad: string, field: RevealRequest) => Promise<RevealResult>;
}

const CreditsContext = createContext<CreditsContextValue | null>(null);

export function CreditsProvider({ children }: { children: ReactNode }) {
  const [wallet, setWallet] = useState<WalletSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    try {
      const data = await api.get<WalletSummary>('/credits/me');
      setWallet(data);
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const reveal = useCallback(async (codEntidad: string, field: RevealRequest) => {
    const result = await api.post<RevealResult>('/credits/reveal', { cod_entidad: codEntidad, field });
    setWallet(result.wallet);
    return result;
  }, []);

  const value = useMemo<CreditsContextValue>(
    () => ({ wallet, loading, error, reload, reveal }),
    [wallet, loading, error, reload, reveal],
  );

  return <CreditsContext.Provider value={value}>{children}</CreditsContext.Provider>;
}

export function useCredits(): CreditsContextValue {
  const ctx = useContext(CreditsContext);
  if (!ctx) throw new Error('useCredits debe usarse dentro de CreditsProvider');
  return ctx;
}
