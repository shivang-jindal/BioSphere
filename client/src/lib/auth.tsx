/**
 * Session context.
 *
 * The server owns the session: the browser only holds an HTTP-only cookie, so
 * this provider asks `/auth/session` who the caller is instead of trusting
 * anything stored locally. A 401 is the normal signed-out state.
 */

import type { ReactNode } from 'react';
import { createContext, useCallback, useContext, useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';

import type { AuthSession, SessionUser } from '@biosphere/shared';

import { ApiError, apiGet, apiPost } from './api';

interface AuthValue {
  user: SessionUser | null;
  loading: boolean;
  refresh: () => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const session = useQuery({
    queryKey: ['auth-session'],
    queryFn: async (): Promise<AuthSession | null> => {
      try {
        return await apiGet<AuthSession>('/auth/session');
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) return null;
        throw error;
      }
    },
    retry: false,
    staleTime: 60_000
  });

  const logout = useMutation({
    mutationFn: () => apiPost('/auth/logout'),
    onSettled: () => {
      queryClient.clear();
      navigate('/', { replace: true });
    }
  });

  const signOut = useCallback(async () => {
    await logout.mutateAsync();
  }, [logout]);

  const value = useMemo<AuthValue>(
    () => ({
      user: session.data?.user ?? null,
      loading: session.isLoading,
      refresh: async () => {
        await session.refetch();
      },
      signOut
    }),
    [session, signOut]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside <AuthProvider>');
  return context;
}
