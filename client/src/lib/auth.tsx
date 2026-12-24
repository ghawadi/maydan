import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { api, errCode } from './api';
import type { User } from '../../../shared/types';

interface AuthCtx {
  user: User | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (name: string, email: string, password: string) => Promise<void>;
  demo: () => Promise<void>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
}

const Ctx = createContext<AuthCtx | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  // guards against a slow initial /auth/me response overwriting a newer login
  const epoch = useRef(0);

  const refresh = useCallback(async () => {
    const e = epoch.current;
    try {
      const r = await api<{ user: User | null }>('/auth/me');
      if (epoch.current === e) setUser(r.user || null);
    } catch (err) {
      if (errCode(err) !== 'unauthorized') {
        /* ignore network hiccups */
      }
      if (epoch.current === e) setUser(null);
    } finally {
      if (epoch.current === e) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const login = useCallback(async (email: string, password: string) => {
    epoch.current++;
    const r = await api<{ user: User }>('/auth/login', { body: { email, password } });
    epoch.current++;
    setUser(r.user);
    setLoading(false);
  }, []);

  const register = useCallback(async (name: string, email: string, password: string) => {
    epoch.current++;
    const r = await api<{ user: User }>('/auth/register', { body: { name, email, password } });
    epoch.current++;
    setUser(r.user);
    setLoading(false);
  }, []);

  const demo = useCallback(async () => {
    epoch.current++;
    const r = await api<{ user: User }>('/auth/demo', { method: 'POST' });
    epoch.current++;
    setUser(r.user);
    setLoading(false);
  }, []);

  const logout = useCallback(async () => {
    epoch.current++;
    try {
      await api('/auth/logout', { method: 'POST' });
    } catch {
      /* ignore */
    }
    setUser(null);
  }, []);

  const value = useMemo<AuthCtx>(() => ({ user, loading, login, register, demo, logout, refresh }), [user, loading, login, register, demo, logout, refresh]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth(): AuthCtx {
  const c = useContext(Ctx);
  if (!c) throw new Error('useAuth outside AuthProvider');
  return c;
}
