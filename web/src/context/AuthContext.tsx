import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api } from '../lib/api';
import type { AuthUser, TenantFeatures } from '../lib/types';

export type LoginOutcome =
  | { requiresTwoFactor: false; user: AuthUser }
  | { requiresTwoFactor: true; challengeToken: string; name: string; email: string };

interface AuthContextValue {
  user: AuthUser | null;
  features: TenantFeatures;
  loading: boolean;
  login: (email: string, password: string) => Promise<LoginOutcome>;
  verifyTwoFactor: (challengeToken: string, code: string, recoveryCode?: string) => Promise<AuthUser>;
  logout: () => Promise<void>;
  changePassword: (currentPassword: string, newPassword: string) => Promise<void>;
  refresh: () => Promise<void>;
  can: (permission?: string | string[] | null) => boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [features, setFeatures] = useState<TenantFeatures>({ cartEnabled: false });
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      const res = await api.get<{ user: AuthUser | null; features?: TenantFeatures | null }>('/auth/me');
      setUser(res.user);
      setFeatures(res.features ?? { cartEnabled: false });
    } catch {
      setUser(null);
      setFeatures({ cartEnabled: false });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
    const onUnauthorized = () => setUser(null);
    window.addEventListener('atlas:unauthorized', onUnauthorized);
    return () => window.removeEventListener('atlas:unauthorized', onUnauthorized);
  }, [refresh]);

  const login = useCallback(async (email: string, password: string): Promise<LoginOutcome> => {
    const res = await api.post<
      | { user: AuthUser; features?: TenantFeatures; requiresTwoFactor?: false }
      | { requiresTwoFactor: true; challengeToken: string; name: string; email: string }
    >('/auth/login', { email, password });
    if (res.requiresTwoFactor) {
      return {
        requiresTwoFactor: true,
        challengeToken: res.challengeToken,
        name: res.name,
        email: res.email,
      };
    }
    setUser(res.user);
    setFeatures(res.features ?? { cartEnabled: false });
    return { requiresTwoFactor: false, user: res.user };
  }, []);

  const verifyTwoFactor = useCallback(async (challengeToken: string, code: string, recoveryCode?: string) => {
    const res = await api.post<{ user: AuthUser; features?: TenantFeatures }>('/auth/2fa/verify', { challengeToken, code, recoveryCode });
    setUser(res.user);
    setFeatures(res.features ?? { cartEnabled: false });
    return res.user;
  }, []);

  const logout = useCallback(async () => {
    try {
      await api.post('/auth/logout');
    } catch {
      // la sesión local se limpia igualmente
    } finally {
      setUser(null);
      setFeatures({ cartEnabled: false });
    }
  }, []);

  const changePassword = useCallback(async (currentPassword: string, newPassword: string) => {
    const res = await api.post<{ user: AuthUser }>('/auth/password', { currentPassword, newPassword });
    setUser(res.user);
  }, []);

  const can = useCallback(
    (permission?: string | string[] | null) => {
      if (!permission) return true;
      if (!user) return false;
      if (user.roleId === 'superadmin') return true;
      const required = Array.isArray(permission) ? permission : [permission];
      if (required.length === 0) return true;
      return required.some((key) => user.permissions.includes(key));
    },
    [user],
  );

  const value = useMemo<AuthContextValue>(
    () => ({ user, features, loading, login, verifyTwoFactor, logout, changePassword, refresh, can }),
    [user, features, loading, login, verifyTwoFactor, logout, changePassword, refresh, can],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth debe usarse dentro de AuthProvider');
  return ctx;
}
