import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import type { AuthSession, UserProfile, UserRole } from '../shared/types';
import { apiFetch, setAuthTokens, setUnauthorizedHandler } from '../services/apiClient';

interface AuthContextValue {
  user: UserProfile | null;
  isAuthenticated: boolean;
  login: (username: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  hasRole: (...roles: UserRole[]) => boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [refreshTok, setRefreshTok] = useState<string | null>(null);

  const clearSession = useCallback(() => {
    setAuthTokens(null, null);
    setRefreshTok(null);
    setUser(null);
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(clearSession);
  }, [clearSession]);

  const login = useCallback(async (username: string, password: string) => {
    const session = await apiFetch<AuthSession>(
      '/api/v1/auth/login',
      {
        method: 'POST',
        body: JSON.stringify({ username, password }),
      },
      false,
    );
    setAuthTokens(session.accessToken, session.refreshToken);
    setRefreshTok(session.refreshToken);
    setUser(session.user);
  }, []);

  const logout = useCallback(async () => {
    try {
      await apiFetch('/api/v1/auth/logout', {
        method: 'POST',
        body: JSON.stringify({ refreshToken: refreshTok }),
      });
    } catch {
      // تجاهل أخطاء الخروج
    } finally {
      clearSession();
    }
  }, [refreshTok, clearSession]);

  const hasRole = useCallback(
    (...roles: UserRole[]) => {
      if (!user) return false;
      return roles.includes(user.role);
    },
    [user],
  );

  return (
    <AuthContext.Provider value={{ user, isAuthenticated: Boolean(user), login, logout, hasRole }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
