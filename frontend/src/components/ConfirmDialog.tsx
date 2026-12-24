import clsx from 'clsx';
import { AlertTriangle, CheckCircle2, HelpCircle } from 'lucide-react';
import { Button } from './Button';
import { Modal } from './Modal';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  cancelLabel?: string;
  tone?: 'danger' | 'primary' | 'success';
  loading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

const TONES = {
  danger: {
    icon: AlertTriangle,
    iconWrap: 'bg-rose-50 text-rose-600 ring-rose-600/10',
    button: 'danger' as const,
  },
  primary: {
    icon: HelpCircle,
    iconWrap: 'bg-brand-50 text-brand-600 ring-brand-600/10',
    button: 'primary' as const,
  },
  success: {
    icon: CheckCircle2,
    iconWrap: 'bg-emerald-50 text-emerald-600 ring-emerald-600/10',
    button: 'success' as const,
  },
};

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  cancelLabel = 'Keep it',
  tone = 'primary',
  loading = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const config = TONES[tone];
  const Icon = config.icon;

  return (
    <Modal open={open} onClose={loading ? () => undefined : onCancel} size="sm">
      <div className="px-6 pb-6 pt-7">
        <div
          className={clsx(
            'mb-4 flex h-12 w-12 items-center justify-center rounded-2xl ring-1',
            config.iconWrap,
          )}
        >
          <Icon className="h-6 w-6" strokeWidth={2.1} />
        </div>
        <h2 className="text-xl font-extrabold tracking-[-0.025em] text-ink">{title}</h2>
        <p className="mt-2 text-sm leading-6 text-ink-muted">{description}</p>
        <div className="mt-6 flex items-center justify-end gap-2.5">
          <Button variant="secondary" onClick={onCancel} disabled={loading}>
            {cancelLabel}
          </Button>
          <Button variant={config.button} onClick={onConfirm} loading={loading}>
            {confirmLabel}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
