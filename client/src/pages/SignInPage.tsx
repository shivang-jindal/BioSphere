import { useEffect } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Leaf } from 'lucide-react';

import { PRODUCT } from '@biosphere/shared';

import { GoogleSignInButton } from '../components/GoogleSignInButton';
import { useAuth } from '../lib/auth';

/**
 * The only way into saved data. The simulator itself is public, so this page
 * always offers a way back to it.
 */
export function SignInPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { user, loading, refresh } = useAuth();
  const from = (location.state as { from?: string } | null)?.from ?? '/';

  useEffect(() => {
    if (!loading && user) navigate(from, { replace: true });
  }, [loading, user, from, navigate]);

  return (
    <div className="flex min-h-screen items-center justify-center px-4 py-10">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-500">
            <Leaf className="h-5 w-5 text-ink-on-accent" />
          </div>
          <div>
            <p className="text-base font-semibold tracking-tight text-ink">{PRODUCT.name}</p>
            <p className="font-mono text-3xs uppercase tracking-[0.16em] text-ink-faint">{PRODUCT.engineLabel}</p>
          </div>
        </div>

        <div className="rounded-xl border border-line bg-surface p-5">
          <h1 className="text-lg">Sign in to {PRODUCT.name}</h1>
          <p className="mt-1 text-[13px] text-ink-muted">
            Google is the only sign-in method. There is no password to create, remember or reset.
          </p>
          <GoogleSignInButton
            onSignedIn={async () => {
              await refresh();
              navigate(from, { replace: true });
            }}
          />
        </div>

        <p className="mt-4 text-center text-[13px] text-ink-muted">
          <Link to="/" className="text-brand-200 underline decoration-brand-400/40 underline-offset-2 hover:text-brand-100">
            Continue without signing in
          </Link>{' '}
          to explore the simulator.
        </p>
        <p className="mt-6 text-center text-xs text-ink-faint">
          Saved field plans are tied to your Google account.
        </p>
      </div>
    </div>
  );
}
