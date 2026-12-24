import clsx from 'clsx';
import { STATUS_META } from '../lib/constants';
import type { RequestStatus } from '../types';

export function StatusBadge({
  status,
  className,
  size = 'md',
}: {
  status: RequestStatus;
  className?: string;
  size?: 'sm' | 'md';
}) {
  const meta = STATUS_META[status];
  return (
    <span
      className={clsx(
        'inline-flex items-center gap-1.5 rounded-full font-bold ring-1 ring-inset',
        size === 'sm' ? 'px-2 py-0.5 text-[10px]' : 'px-2.5 py-1 text-[11px]',
        meta.badgeClass,
        className,
      )}
    >
      <span className={clsx('h-1.5 w-1.5 rounded-full', meta.dotClass)} />
      {meta.label}
    </span>
  );
}
