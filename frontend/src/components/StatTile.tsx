import clsx from 'clsx';
import type { LucideIcon } from 'lucide-react';

type StatTone = 'amber' | 'sky' | 'emerald' | 'brand' | 'stone';

const TONES: Record<StatTone, { iconWrap: string; icon: string; value: string }> = {
  amber: { iconWrap: 'bg-amber-50', icon: 'text-amber-600', value: 'text-ink' },
  sky: { iconWrap: 'bg-sky-50', icon: 'text-sky-600', value: 'text-ink' },
  emerald: { iconWrap: 'bg-emerald-50', icon: 'text-emerald-600', value: 'text-ink' },
  brand: { iconWrap: 'bg-brand-50', icon: 'text-brand-600', value: 'text-ink' },
  stone: { iconWrap: 'bg-stone-100', icon: 'text-stone-500', value: 'text-ink' },
};

interface StatTileProps {
  icon: LucideIcon;
  label: string;
  value: string | number;
  hint?: string;
  tone?: StatTone;
  loading?: boolean;
}

export function StatTile({ icon: Icon, label, value, hint, tone = 'brand', loading }: StatTileProps) {
  const colors = TONES[tone];
  return (
    <div className="flex items-center gap-3 rounded-2xl border border-ink/[0.07] bg-white/80 px-4 py-3 shadow-sm backdrop-blur">
      <span
        className={clsx(
          'flex h-10 w-10 shrink-0 items-center justify-center rounded-xl',
          colors.iconWrap,
        )}
      >
        <Icon className={clsx('h-[18px] w-[18px]', colors.icon)} strokeWidth={2.1} />
      </span>
      <div className="min-w-0">
        <p className="truncate text-[10.5px] font-bold uppercase tracking-[0.12em] text-ink/45">
          {label}
        </p>
        {loading ? (
          <span className="mt-1 block h-6 w-10 animate-pulse rounded-md bg-mist" />
        ) : (
          <p className={clsx('text-xl font-extrabold leading-tight tracking-[-0.03em]', colors.value)}>
            {value}
            {hint ? <span className="ml-1.5 text-[11px] font-semibold text-ink/40">{hint}</span> : null}
          </p>
        )}
      </div>
    </div>
  );
}
