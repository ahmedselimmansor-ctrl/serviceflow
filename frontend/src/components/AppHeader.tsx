import clsx from 'clsx';
import { BookOpen, LogOut } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import type { SocketStatus } from '../hooks/useRequestSocket';
import { API_DOCS_URL } from '../lib/constants';
import { firstName } from '../lib/format';
import { Avatar } from './Avatar';
import { Logo } from './Logo';

interface AppHeaderProps {
  socketStatus: SocketStatus;
}

export function AppHeader({ socketStatus }: AppHeaderProps) {
  const { user, logout } = useAuth();
  if (!user) return null;

  const statusMeta: Record<SocketStatus, { label: string; dot: string; pill: string; title: string }> = {
    connected: {
      label: 'Live',
      dot: 'bg-emerald-500',
      pill: 'bg-emerald-50 text-emerald-700 ring-emerald-600/15',
      title: 'Real-time notifications connected',
    },
    connecting: {
      label: 'Connecting',
      dot: 'animate-pulse bg-amber-500',
      pill: 'bg-amber-50 text-amber-700 ring-amber-600/15',
      title: 'Connecting to real-time notifications',
    },
    disconnected: {
      label: 'Offline',
      dot: 'bg-stone-400',
      pill: 'bg-stone-100 text-stone-600 ring-stone-500/15',
      title: 'Real-time connection unavailable — lists still refresh on actions',
    },
  };
  const status = statusMeta[socketStatus];

  const roleLabel = user.role === 'CUSTOMER' ? 'Customer' : 'Provider';

  return (
    <header className="sticky top-0 z-40 border-b border-ink/[0.07] bg-paper/85 backdrop-blur-xl">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
        <div className="flex min-w-0 items-center gap-3">
          <Logo />
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2.5">
          <span
            title={status.title}
            className={clsx(
              'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-bold ring-1 ring-inset',
              status.pill,
            )}
          >
            <span className={clsx('h-1.5 w-1.5 rounded-full', status.dot)} />
            {status.label}
          </span>

          <a
            href={API_DOCS_URL}
            target="_blank"
            rel="noreferrer"
            className="hidden items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold text-ink/60 transition hover:bg-ink/5 hover:text-ink md:inline-flex"
          >
            <BookOpen className="h-4 w-4" strokeWidth={2} />
            API docs
          </a>

          <span className="mx-1 hidden h-6 w-px bg-ink/10 md:block" aria-hidden="true" />

          <div className="flex items-center gap-2.5">
            <Avatar name={user.fullName} tone="ink" size="sm" />
            <div className="hidden text-right leading-tight sm:block">
              <p className="max-w-[150px] truncate text-[13px] font-bold text-ink">
                {firstName(user.fullName)}
              </p>
              <p className="text-[10.5px] font-semibold uppercase tracking-wide text-ink/45">
                {roleLabel}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={logout}
            title="Sign out"
            aria-label="Sign out"
            className="ml-0.5 inline-flex h-9 w-9 items-center justify-center rounded-xl text-ink/50 transition hover:bg-ink/5 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
          >
            <LogOut className="h-[18px] w-[18px]" strokeWidth={2} />
          </button>
        </div>
      </div>
    </header>
  );
}
