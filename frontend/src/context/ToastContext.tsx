import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';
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
import clsx from 'clsx';

export type ToastType = 'success' | 'error' | 'info' | 'warning';

export interface ToastInput {
  type?: ToastType;
  title: string;
  message?: string;
  duration?: number;
}

interface ToastItem extends Required<Omit<ToastInput, 'message'>> {
  id: number;
  message?: string;
}

interface ToastContextValue {
  pushToast: (toast: ToastInput) => void;
  dismissToast: (id: number) => void;
}

const ToastContext = createContext<ToastContextValue | undefined>(undefined);

const TOAST_STYLES: Record<
  ToastType,
  { icon: typeof CheckCircle2; iconWrap: string; iconColor: string; accent: string }
> = {
  success: {
    icon: CheckCircle2,
    iconWrap: 'bg-emerald-50',
    iconColor: 'text-emerald-600',
    accent: 'before:bg-emerald-500',
  },
  error: {
    icon: XCircle,
    iconWrap: 'bg-rose-50',
    iconColor: 'text-rose-600',
    accent: 'before:bg-rose-500',
  },
  warning: {
    icon: AlertTriangle,
    iconWrap: 'bg-amber-50',
    iconColor: 'text-amber-600',
    accent: 'before:bg-amber-500',
  },
  info: {
    icon: Info,
    iconWrap: 'bg-sky-50',
    iconColor: 'text-sky-600',
    accent: 'before:bg-sky-500',
  },
};

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const idRef = useRef(0);
  const timersRef = useRef(new Map<number, ReturnType<typeof setTimeout>>());

  const dismissToast = useCallback((id: number) => {
    const timer = timersRef.current.get(id);
    if (timer) {
      clearTimeout(timer);
      timersRef.current.delete(id);
    }
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);

  const pushToast = useCallback(
    (input: ToastInput) => {
      idRef.current += 1;
      const id = idRef.current;
      const item: ToastItem = {
        id,
        type: input.type ?? 'info',
        title: input.title,
        message: input.message,
        duration: input.duration ?? (input.type === 'error' ? 6500 : 4500),
      };
      setToasts((current) => [...current.slice(-3), item]);
      timersRef.current.set(
        id,
        setTimeout(() => dismissToast(id), item.duration),
      );
    },
    [dismissToast],
  );

  useEffect(
    () => () => {
      for (const timer of timersRef.current.values()) clearTimeout(timer);
      timersRef.current.clear();
    },
    [],
  );

  const value = useMemo(() => ({ pushToast, dismissToast }), [pushToast, dismissToast]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        aria-live="polite"
        aria-atomic="false"
        className="pointer-events-none fixed right-4 top-20 z-[90] flex w-[calc(100vw-2rem)] max-w-sm flex-col gap-2.5"
      >
        {toasts.map((toast) => {
          const style = TOAST_STYLES[toast.type];
          const Icon = style.icon;
          return (
            <div
              key={toast.id}
              role="status"
              className={clsx(
                'pointer-events-auto relative flex items-start gap-3 overflow-hidden rounded-2xl bg-white p-4 pr-10 shadow-lift ring-1 ring-ink/10 animate-toast-in',
                'before:absolute before:inset-y-0 before:left-0 before:w-1',
                style.accent,
              )}
            >
              <span
                className={clsx(
                  'mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl',
                  style.iconWrap,
                )}
              >
                <Icon className={clsx('h-5 w-5', style.iconColor)} strokeWidth={2.2} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-bold leading-5 text-ink">{toast.title}</p>
                {toast.message ? (
                  <p className="mt-1 text-[13px] leading-5 text-ink-muted">{toast.message}</p>
                ) : null}
              </div>
              <button
                type="button"
                onClick={() => dismissToast(toast.id)}
                className="absolute right-2.5 top-2.5 rounded-lg p-1.5 text-ink/40 transition hover:bg-ink/5 hover:text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
                aria-label="Dismiss notification"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const context = useContext(ToastContext);
  if (!context) {
    throw new Error('useToast must be used within a ToastProvider.');
  }
  return context;
}
