import clsx from 'clsx';

interface LogoProps {
  variant?: 'dark' | 'light';
  compact?: boolean;
  className?: string;
}

export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 40 40" fill="none" aria-hidden="true" className={className}>
      <rect width="40" height="40" rx="12" fill="#F97316" />
      <path
        d="M11.5 27C12.3 20.2 17.5 21.5 21.2 17.2C23.8 14.2 26.2 13 29 13"
        stroke="white"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeDasharray="0.5 6.2"
      />
      <circle cx="11.5" cy="27" r="4" fill="#171C23" stroke="white" strokeWidth="2" />
      <circle cx="28.5" cy="13" r="4" fill="white" />
      <circle cx="28.5" cy="13" r="1.5" fill="#F97316" />
    </svg>
  );
}

export function Logo({ variant = 'dark', compact = false, className }: LogoProps) {
  return (
    <span className={clsx('inline-flex items-center gap-2.5', className)}>
      <LogoMark className="h-9 w-9 shrink-0 drop-shadow-sm" />
      {!compact ? (
        <span
          className={clsx(
            'text-[19px] font-extrabold leading-none tracking-[-0.035em]',
            variant === 'light' ? 'text-white' : 'text-ink',
          )}
        >
          Service
          <span className={variant === 'light' ? 'text-brand-400' : 'text-brand-600'}>Flow</span>
        </span>
      ) : null}
    </span>
  );
}
