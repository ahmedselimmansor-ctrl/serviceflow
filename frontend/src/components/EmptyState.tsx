import clsx from 'clsx';
import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  description: string;
  action?: ReactNode;
  compact?: boolean;
  className?: string;
}

export function EmptyState({ icon: Icon, title, description, action, compact, className }: EmptyStateProps) {
  return (
    <div
      className={clsx(
        'flex flex-col items-center justify-center rounded-3xl border border-dashed border-ink/15 bg-white/60 px-6 text-center',
        compact ? 'py-8' : 'py-12',
        className,
      )}
    >
      <span className="mb-3.5 flex h-12 w-12 items-center justify-center rounded-2xl bg-mist text-ink/50">
        <Icon className="h-5 w-5" strokeWidth={1.9} />
      </span>
      <h3 className="text-sm font-extrabold tracking-[-0.01em] text-ink">{title}</h3>
      <p className="mt-1.5 max-w-sm text-[13px] leading-5 text-ink/50">{description}</p>
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}
