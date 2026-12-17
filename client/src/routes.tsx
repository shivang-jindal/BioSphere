import type { ReactNode } from 'react';
import { RouteObject, Navigate, useLocation, useRoutes } from 'react-router-dom';

import { AppShell } from './components/AppShell';
import { Spinner } from './components/ui';
import { useAuth } from './lib/auth';
import { OverviewPage } from './pages/OverviewPage';
import { CatalogPage } from './pages/CatalogPage';
import { ObservationsPage } from './pages/ObservationsPage';
import { SimulatorPage } from './pages/SimulatorPage';
import { WorkspacesPage } from './pages/WorkspacesPage';
import { AssistantPage } from './pages/AssistantPage';
import { SettingsPage } from './pages/SettingsPage';
import { SignInPage } from './pages/SignInPage';
import { NotFoundPage } from './pages/NotFoundPage';

/**
 * Only saved data needs an account. The simulator, catalogue, observations,
 * assistant and share links stay available to anonymous visitors.
 */
function RequireAuth({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="flex min-h-[40vh] items-center justify-center">
        <Spinner label="Checking your session…" />
      </div>
    );
  }
  if (!user) return <Navigate to="/sign-in" replace state={{ from: location.pathname }} />;
  return <>{children}</>;
}

export const routes: RouteObject[] = [
  { path: '/sign-in', element: <SignInPage /> },
  {
    path: '/',
    element: <AppShell />,
    children: [
      { index: true, element: <OverviewPage /> },
      { path: 'overview', element: <Navigate to="/" replace /> },
      { path: 'catalog', element: <CatalogPage /> },
      { path: 'observations', element: <ObservationsPage /> },
      { path: 'simulator', element: <SimulatorPage /> },
      {
        path: 'workspaces',
        element: (
          <RequireAuth>
            <WorkspacesPage />
          </RequireAuth>
        )
      },
      { path: 'assistant', element: <AssistantPage /> },
      { path: 'settings', element: <SettingsPage /> },
      { path: '*', element: <NotFoundPage /> }
    ]
  }
];

export function AppRouter() {
  return useRoutes(routes);
}
