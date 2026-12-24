import clsx from 'clsx';
import { X } from 'lucide-react';
import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  eyebrow?: string;
  children: ReactNode;
  size?: 'sm' | 'md' | 'lg';
  variant?: 'center' | 'drawer';
}

const CENTER_SIZES = {
  sm: 'max-w-md',
  md: 'max-w-lg',
  lg: 'max-w-2xl',
};

export function Modal({ open, onClose, title, eyebrow, children, size = 'md', variant = 'center' }: ModalProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return undefined;

    const previouslyFocused = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onCloseRef.current();
    };
    document.addEventListener('keydown', handleKeyDown);

    const focusTimer = window.setTimeout(() => closeButtonRef.current?.focus(), 40);

    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = previousOverflow;
      window.clearTimeout(focusTimer);
      previouslyFocused?.focus?.();
    };
  }, [open]);

  if (!open) return null;

  const isDrawer = variant === 'drawer';

  return createPortal(
    <div
      className={clsx(
        'fixed inset-0 z-[70] flex',
        isDrawer ? 'justify-end' : 'items-center justify-center overflow-y-auto p-4 sm:p-6',
      )}
      role="presentation"
    >
      <div
        className="fixed inset-0 animate-fade-in bg-ink/55 backdrop-blur-[3px]"
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={title ?? 'Dialog'}
        className={clsx(
          'relative flex flex-col overflow-hidden bg-white shadow-2xl',
          isDrawer
            ? 'h-full w-full max-w-xl animate-slide-in-right sm:rounded-l-[28px]'
            : clsx('my-auto max-h-[calc(100vh-2rem)] w-full animate-scale-in rounded-[28px]', CENTER_SIZES[size]),
        )}
      >
        {title || eyebrow ? (
          <div className="flex shrink-0 items-start justify-between gap-4 border-b border-ink/[0.07] px-5 pb-4 pt-5 sm:px-6 sm:pt-6">
            <div className="min-w-0">
              {eyebrow ? <p className="eyebrow mb-1">{eyebrow}</p> : null}
              {title ? <h2 className="text-lg font-extrabold tracking-[-0.025em] text-ink sm:text-xl">{title}</h2> : null}
            </div>
            <button
              ref={closeButtonRef}
              type="button"
              onClick={onClose}
              className="shrink-0 rounded-xl p-2 text-ink/45 transition hover:bg-ink/5 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
              aria-label="Close dialog"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        ) : null}
        <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
      </div>
    </div>,
    document.body,
  );
}
