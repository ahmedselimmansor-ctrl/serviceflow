import clsx from 'clsx';
import { initials } from '../lib/format';

interface AvatarProps {
  name: string;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  tone?: 'brand' | 'ink' | 'teal' | 'light';
  className?: string;
}

const SIZES = {
  xs: 'h-6 w-6 text-[9px]',
  sm: 'h-8 w-8 text-[11px]',
  md: 'h-10 w-10 text-xs',
  lg: 'h-12 w-12 text-sm',
};

const TONES = {
  brand: 'bg-brand-100 text-brand-800',
  ink: 'bg-ink text-white',
  teal: 'bg-teal-500/10 text-teal-600',
  light: 'bg-white/10 text-white ring-1 ring-white/15',
};

export function Avatar({ name, size = 'md', tone = 'brand', className }: AvatarProps) {
  return (
    <span
      className={clsx(
        'inline-flex shrink-0 items-center justify-center rounded-full font-extrabold tracking-wide',
        SIZES[size],
        TONES[tone],
        className,
      )}
      aria-hidden="true"
    >
      {initials(name)}
    </span>
  );
}
