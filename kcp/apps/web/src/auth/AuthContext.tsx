import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { ApiError, api, resetCsrf } from '../lib/api';
import type { OrgSummary, User } from '../lib/types';
import { LoadingBlock } from '../components/ui';

interface AuthValue {
  user: User | null;
  organizations: OrgSummary[];
  loading: boolean;
  refresh: () => Promise<void>;
  login: (email: string, password: string) => Promise<OrgSummary[]>;
  register: (name: string, email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [organizations, setOrganizations] = useState<OrgSummary[]>([]);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      const data = await api.get<{ user: User; organizations: OrgSummary[] }>('/auth/me');
      setUser(data.user);
      setOrganizations(data.organizations);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setUser(null);
        setOrganizations([]);
      } else {
        throw err;
      }
    }
  }, []);

  useEffect(() => {
    refresh().catch(() => undefined).finally(() => setLoading(false));
  }, [refresh]);

  const value = useMemo<AuthValue>(
    () => ({
      user, organizations, loading, refresh,
      login: async (email, password) => {
        const data = await api.post<{ user: User; organizations: OrgSummary[] }>('/auth/login', { email, password });
        resetCsrf();
        setUser(data.user);
        setOrganizations(data.organizations);
        return data.organizations;
      },
      register: async (name, email, password) => {
        const data = await api.post<{ user: User }>('/auth/register', { name, email, password });
        resetCsrf();
        setUser(data.user);
        setOrganizations([]);
      },
      logout: async () => {
        await api.post('/auth/logout').catch(() => undefined);
        resetCsrf();
        setUser(null);
        setOrganizations([]);
      },
    }),
    [user, organizations, loading, refresh],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth doit être utilisé dans AuthProvider');
  return ctx;
}

export function RequireAuth({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <LoadingBlock label="Vérification de la session…" />;
  if (!user) return <Navigate to={`/connexion?redirect=${encodeURIComponent(location.pathname + location.search)}`} replace />;
  return <>{children}</>;
}
