import { createContext, useContext, useState, ReactNode, useCallback } from 'react';
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';

interface Toast {
  id: string;
  type: 'success' | 'error' | 'warning' | 'info';
  title: string;
  message?: string;
  duration?: number;
  action?: { label: string; onClick: () => void };
}

interface ToastContextValue {
  toasts: Toast[];
  addToast: (toast: Omit<Toast, 'id'>) => string;
  removeToast: (id: string) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

const TONES: Record<Toast['type'], { box: string; icon: ReactNode }> = {
  success: { box: 'border-emerald-400/40 text-emerald-200', icon: <CheckCircle2 className="h-4 w-4" /> },
  error: { box: 'border-rose-400/40 text-rose-200', icon: <XCircle className="h-4 w-4" /> },
  warning: { box: 'border-amber-400/40 text-amber-200', icon: <AlertTriangle className="h-4 w-4" /> },
  info: { box: 'border-sky-400/40 text-sky-200', icon: <Info className="h-4 w-4" /> }
};

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);

  const addToast = useCallback((toast: Omit<Toast, 'id'>) => {
    const id = crypto.randomUUID();
    const newToast = { ...toast, id };
    setToasts((prev) => [...prev, newToast]);
    if (toast.duration !== 0) {
      setTimeout(() => removeToast(id), toast.duration ?? 5000);
    }
    return id;
  }, []);

  const removeToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  return (
    <ToastContext.Provider value={{ toasts, addToast, removeToast }}>
      {children}
      <div
        className="pointer-events-none fixed inset-x-4 bottom-4 z-50 flex flex-col gap-2 sm:left-auto sm:right-4 sm:w-full sm:max-w-sm"
        aria-live="polite"
      >
        {toasts.map((toast) => (
          <div
            key={toast.id}
            role={toast.type === 'error' ? 'alert' : 'status'}
            className={`pointer-events-auto flex animate-slide-in items-start gap-3 rounded-xl border bg-surface-raised px-4 py-3 shadow-[var(--shadow-pop)] ${TONES[toast.type].box}`}
          >
            <span className="mt-0.5 shrink-0" aria-hidden="true">
              {TONES[toast.type].icon}
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold">{toast.title}</p>
              {toast.message && <p className="mt-0.5 break-words text-xs text-ink-muted">{toast.message}</p>}
              {toast.action ? (
                <button type="button" onClick={toast.action.onClick} className="btn mt-2 text-xs">
                  {toast.action.label}
                </button>
              ) : null}
            </div>
            <button
              type="button"
              onClick={() => removeToast(toast.id)}
              className="shrink-0 rounded p-1 opacity-60 transition-opacity hover:opacity-100"
              aria-label={`Dismiss ${toast.title}`}
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const context = useContext(ToastContext);
  if (!context) throw new Error('useToast must be used within a ToastProvider');
  return context;
}
