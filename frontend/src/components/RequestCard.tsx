import clsx from 'clsx';
import { ArrowUpRight, Navigation, UserRound } from 'lucide-react';
import type { ReactNode } from 'react';
import { timeAgo } from '../lib/format';
import { formatCoordinates, formatDistance } from '../lib/geo';
import type { ServiceRequest } from '../types';
import { Avatar } from './Avatar';
import { StatusBadge } from './StatusBadge';

interface RequestCardProps {
  request: ServiceRequest;
  /** CUSTOMER cards highlight the assigned provider; PROVIDER cards highlight the customer. */
  viewerRole: 'CUSTOMER' | 'PROVIDER';
  onOpen?: () => void;
  actions?: ReactNode;
  compact?: boolean;
  className?: string;
}

export function RequestCard({
  request,
  viewerRole,
  onOpen,
  actions,
  compact = false,
  className,
}: RequestCardProps) {
  const pickupLabel = request.pickup.label?.trim() || 'Custom pickup';
  const destinationLabel = request.destination.label?.trim() || 'Custom drop-off';
  const party =
    viewerRole === 'CUSTOMER'
      ? request.assignedProvider
        ? { label: 'Provider', name: request.assignedProvider.fullName }
        : null
      : request.customer
        ? { label: 'Customer', name: request.customer.fullName }
        : null;

  const content = (
    <>
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="rounded-lg bg-ink/[0.055] px-2 py-1 font-mono text-[11px] font-bold tracking-[-0.01em] text-ink/70">
            {request.reference}
          </span>
          <StatusBadge status={request.status} size="sm" />
        </div>
        <span className="shrink-0 text-[11px] font-semibold text-ink/40" title={request.createdAt}>
          {timeAgo(request.createdAt)}
        </span>
      </div>

      <div className="mt-4 flex gap-3">
        {/* Route rail */}
        <div className="flex w-3 shrink-0 flex-col items-center pt-1.5" aria-hidden="true">
          <span className="h-2.5 w-2.5 rounded-full bg-brand-500 ring-4 ring-brand-500/15" />
          <span className="my-0.5 w-px flex-1 border-l-2 border-dashed border-ink/15" />
          <span className="h-2.5 w-2.5 rounded-[3px] rotate-45 bg-ink" />
        </div>

        <div className="min-w-0 flex-1 space-y-3">
          <div className="min-w-0">
            <p className="eyebrow mb-0.5">Pickup</p>
            <p className="truncate text-[14px] font-bold leading-5 tracking-[-0.01em] text-ink">
              {pickupLabel}
            </p>
            {!compact ? (
              <p className="mt-0.5 font-mono text-[10.5px] text-ink/40">
                {formatCoordinates(request.pickup)}
              </p>
            ) : null}
          </div>
          <div className="min-w-0">
            <p className="eyebrow mb-0.5">Drop-off</p>
            <p className="truncate text-[14px] font-bold leading-5 tracking-[-0.01em] text-ink">
              {destinationLabel}
            </p>
            {!compact ? (
              <p className="mt-0.5 font-mono text-[10.5px] text-ink/40">
                {formatCoordinates(request.destination)}
              </p>
            ) : null}
          </div>
        </div>
      </div>

      {!compact && request.notes ? (
        <p className="mt-3.5 line-clamp-2 rounded-xl bg-paper px-3 py-2 text-[12.5px] leading-5 text-ink/60">
          {request.notes}
        </p>
      ) : null}

      {request.pickupDistanceKm !== undefined ? (
        <div className="mt-3.5 inline-flex items-center gap-1.5 rounded-full bg-brand-50 px-2.5 py-1 text-[11px] font-bold text-brand-700 ring-1 ring-inset ring-brand-600/10">
          <Navigation className="h-3 w-3" strokeWidth={2.4} />
          {formatDistance(request.pickupDistanceKm)} from you
        </div>
      ) : null}
    </>
  );

  return (
    <article
      className={clsx(
        'group rounded-2xl border border-ink/[0.07] bg-white p-4 shadow-sm transition duration-200 hover:border-ink/15 hover:shadow-card sm:p-5',
        className,
      )}
    >
      {onOpen ? (
        <button
          type="button"
          onClick={onOpen}
          className="-m-1 block w-[calc(100%+0.5rem)] rounded-xl p-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
          aria-label={`View request ${request.reference}`}
        >
          {content}
        </button>
      ) : (
        <div>{content}</div>
      )}

      <div className="mt-4 flex flex-wrap items-center justify-between gap-2.5 border-t border-ink/[0.06] pt-3.5">
        <div className="flex min-w-0 items-center gap-2">
          {party ? (
            <>
              {viewerRole === 'CUSTOMER' ? (
                <Avatar name={party.name} size="xs" tone="teal" />
              ) : (
                <Avatar name={party.name} size="xs" tone="brand" />
              )}
              <span className="truncate text-[12px] font-semibold text-ink/65">
                <span className="font-medium text-ink/40">{party.label}:</span> {party.name}
              </span>
            </>
          ) : (
            <>
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-mist text-ink/45">
                <UserRound className="h-3 w-3" strokeWidth={2.2} />
              </span>
              <span className="text-[12px] font-medium text-ink/45">
                {viewerRole === 'PROVIDER'
                  ? 'Customer details shared after acceptance'
                  : 'Waiting for a provider'}
              </span>
            </>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-2" onClick={(event) => event.stopPropagation()}>
          {actions}
          {onOpen ? (
            <button
              type="button"
              onClick={onOpen}
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-[11.5px] font-bold text-ink/55 transition hover:bg-ink/5 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
            >
              Details
              <ArrowUpRight className="h-3.5 w-3.5" strokeWidth={2.2} />
            </button>
          ) : null}
        </div>
      </div>
    </article>
  );
}
