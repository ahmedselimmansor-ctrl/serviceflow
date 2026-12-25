import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import {
  CalendarPlus,
  CheckCircle2,
  CircleSlash,
  Clock3,
  MapPin,
  Navigation,
  StickyNote,
  UserRound,
  XCircle,
  type LucideIcon,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  describeRequestError,
  useAcceptRequest,
  useCancelRequest,
  useCompleteRequest,
} from '../hooks/useRequestActions';
import { api, ApiError } from '../lib/api';
import { STATUS_META } from '../lib/constants';
import { formatFullDateTime } from '../lib/format';
import { formatCoordinates } from '../lib/geo';
import type { Role, ServiceRequest } from '../types';
import { Avatar } from './Avatar';
import { Button } from './Button';
import { ConfirmDialog } from './ConfirmDialog';
import { Modal } from './Modal';
import { RoutePreview } from './RoutePreview';
import { StatusBadge } from './StatusBadge';

interface RequestDetailDrawerProps {
  requestId: string | null;
  onClose: () => void;
  role: Role;
  userId: string;
}

type ConfirmAction = 'accept' | 'complete' | 'cancel';

interface TimelineEntry {
  label: string;
  at: string;
  description?: string;
  icon: LucideIcon;
  tone: 'brand' | 'sky' | 'emerald' | 'rose';
}

const TIMELINE_TONES: Record<TimelineEntry['tone'], string> = {
  brand: 'bg-brand-50 text-brand-600 ring-brand-600/15',
  sky: 'bg-sky-50 text-sky-600 ring-sky-600/15',
  emerald: 'bg-emerald-50 text-emerald-600 ring-emerald-600/15',
  rose: 'bg-rose-50 text-rose-600 ring-rose-600/15',
};

function buildTimeline(request: ServiceRequest): TimelineEntry[] {
  const entries: TimelineEntry[] = [
    {
      label: 'Request created',
      at: request.createdAt,
      description: request.customer
        ? `${request.customer.fullName} opened this request.`
        : 'Request opened.',
      icon: CalendarPlus,
      tone: 'brand',
    },
  ];

  if (request.acceptedAt) {
    entries.push({
      label: 'Accepted by provider',
      at: request.acceptedAt,
      description: request.assignedProvider
        ? `${request.assignedProvider.fullName} took ownership of this request.`
        : undefined,
      icon: CheckCircle2,
      tone: 'sky',
    });
  }
  if (request.completedAt) {
    entries.push({
      label: 'Completed',
      at: request.completedAt,
      description: 'The assigned provider marked the work as finished.',
      icon: CheckCircle2,
      tone: 'emerald',
    });
  }
  if (request.cancelledAt) {
    entries.push({
      label: 'Cancelled',
      at: request.cancelledAt,
      description: 'Cancelled by the customer before acceptance.',
      icon: XCircle,
      tone: 'rose',
    });
  }

  return entries;
}

function DetailSkeleton() {
  return (
    <div className="animate-pulse space-y-4 px-5 py-6 sm:px-6" aria-hidden="true">
      <div className="h-44 rounded-2xl bg-mist" />
      <div className="h-20 rounded-2xl bg-mist" />
      <div className="space-y-2.5">
        <div className="h-4 w-1/3 rounded bg-mist" />
        <div className="h-4 w-2/3 rounded bg-mist" />
        <div className="h-4 w-1/2 rounded bg-mist" />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="h-24 rounded-2xl bg-mist" />
        <div className="h-24 rounded-2xl bg-mist" />
      </div>
      <div className="space-y-3">
        <div className="h-10 rounded-xl bg-mist" />
        <div className="h-10 rounded-xl bg-mist" />
      </div>
    </div>
  );
}

export function RequestDetailDrawer({ requestId, onClose, role, userId }: RequestDetailDrawerProps) {
  const [confirm, setConfirm] = useState<ConfirmAction | null>(null);

  const detailQuery = useQuery({
    queryKey: ['requests', 'detail', requestId],
    queryFn: () => api.getRequest(requestId as string),
    enabled: Boolean(requestId),
    retry: (failureCount, error) => {
      if (error instanceof ApiError && error.status >= 400 && error.status < 500) return false;
      return failureCount < 1;
    },
  });

  const accept = useAcceptRequest();
  const complete = useCompleteRequest();
  const cancel = useCancelRequest();

  // Reset dialogs and stale error flags whenever the drawer switches requests/closes.
  useEffect(() => {
    setConfirm(null);
    accept.reset();
    complete.reset();
    cancel.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestId]);

  const request = detailQuery.data;
  const error = detailQuery.error;

  const canCancel =
    role === 'CUSTOMER' && request?.status === 'PENDING' && request.customerId === userId;
  const canAccept =
    role === 'PROVIDER' && request?.status === 'PENDING' && request.assignedProviderId === null;
  const canComplete =
    role === 'PROVIDER' && request?.status === 'ACCEPTED' && request.assignedProviderId === userId;
  const hasActions = canCancel || canAccept || canComplete;

  const pickupLabel = request?.pickup.label?.trim() || 'Custom pickup';
  const destinationLabel = request?.destination.label?.trim() || 'Custom drop-off';
  const timeline = request ? buildTimeline(request) : [];

  const accessError =
    error instanceof ApiError && (error.status === 403 || error.status === 404);
  const errorMessage = error ? describeRequestError(error) : null;

  return (
    <>
      <Modal
        open={Boolean(requestId)}
        onClose={onClose}
        variant="drawer"
        eyebrow="Service request"
        title={request ? request.reference : detailQuery.isLoading ? 'Loading request…' : 'Request unavailable'}
      >
        {detailQuery.isLoading ? <DetailSkeleton /> : null}

        {!detailQuery.isLoading && error ? (
          <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
            <span className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-rose-50 text-rose-600 ring-1 ring-inset ring-rose-600/10">
              {accessError ? <CircleSlash className="h-6 w-6" /> : <XCircle className="h-6 w-6" />}
            </span>
            <h3 className="text-base font-extrabold tracking-[-0.02em] text-ink">
              {accessError
                ? error instanceof ApiError && error.status === 404
                  ? 'This request no longer exists'
                  : 'This request is no longer available to you'
                : 'We could not load this request'}
            </h3>
            <p className="mt-1.5 max-w-xs text-[13px] leading-5 text-ink/50">
              {accessError
                ? 'It may have been accepted by another provider or removed. The latest lists have been refreshed.'
                : errorMessage}
            </p>
            <div className="mt-5 flex items-center gap-2">
              {!accessError ? (
                <Button variant="secondary" size="sm" onClick={() => void detailQuery.refetch()}>
                  Try again
                </Button>
              ) : null}
              <Button variant="dark" size="sm" onClick={onClose}>
                Close
              </Button>
            </div>
          </div>
        ) : null}

        {request ? (
          <>
            <div className="space-y-6 px-5 py-5 sm:px-6">
              <RoutePreview
                pickup={request.pickup}
                destination={request.destination}
                theme="dark"
                caption="Route preview"
                className="h-44 w-full"
              />

              <div className="flex items-start justify-between gap-3 rounded-2xl bg-paper px-4 py-3.5">
                <div className="min-w-0">
                  <StatusBadge status={request.status} />
                  <p className="mt-2 text-[12.5px] leading-5 text-ink/55">
                    {STATUS_META[request.status].description}
                  </p>
                </div>
                <span
                  className="shrink-0 rounded-full bg-white px-2 py-1 font-mono text-[10px] font-bold text-ink/45 ring-1 ring-inset ring-ink/[0.07]"
                  title="Optimistic-locking version - increments on every state change"
                >
                  v{request.version}
                </span>
              </div>

              {/* Route */}
              <section aria-label="Route">
                <h3 className="eyebrow mb-3">Route</h3>
                <div className="rounded-2xl border border-ink/[0.07] bg-white p-4">
                  <div className="flex gap-3">
                    <div className="flex w-4 shrink-0 flex-col items-center pt-1" aria-hidden="true">
                      <span className="flex h-6 w-6 items-center justify-center rounded-full bg-brand-50 text-brand-600 ring-1 ring-inset ring-brand-600/15">
                        <MapPin className="h-3.5 w-3.5" strokeWidth={2.3} />
                      </span>
                      <span className="my-1 w-px flex-1 border-l-2 border-dashed border-ink/15" />
                      <span className="flex h-6 w-6 items-center justify-center rounded-full bg-ink text-white">
                        <Navigation className="h-3 w-3" strokeWidth={2.3} />
                      </span>
                    </div>
                    <div className="min-w-0 flex-1 space-y-4">
                      <div>
                        <p className="eyebrow mb-0.5">Pickup</p>
                        <p className="text-sm font-bold tracking-[-0.01em] text-ink">{pickupLabel}</p>
                        <p className="mt-0.5 font-mono text-[11px] text-ink/45">
                          {formatCoordinates(request.pickup)}
                        </p>
                      </div>
                      <div>
                        <p className="eyebrow mb-0.5">Drop-off</p>
                        <p className="text-sm font-bold tracking-[-0.01em] text-ink">
                          {destinationLabel}
                        </p>
                        <p className="mt-0.5 font-mono text-[11px] text-ink/45">
                          {formatCoordinates(request.destination)}
                        </p>
                      </div>
                    </div>
                  </div>
                </div>
              </section>

              {/* Notes */}
              {request.notes ? (
                <section aria-label="Notes">
                  <h3 className="eyebrow mb-3">Notes for the provider</h3>
                  <div className="flex gap-2.5 rounded-2xl border border-ink/[0.07] bg-white p-4">
                    <StickyNote className="mt-0.5 h-4 w-4 shrink-0 text-ink/35" strokeWidth={2} />
                    <p className="text-[13px] leading-6 text-ink/70">{request.notes}</p>
                  </div>
                </section>
              ) : null}

              {/* People */}
              <section aria-label="People">
                <h3 className="eyebrow mb-3">People</h3>
                <div className="grid gap-3 sm:grid-cols-2">
                  {request.customer ? (
                    <div className="flex items-center gap-3 rounded-2xl border border-ink/[0.07] bg-white p-3.5">
                      <Avatar name={request.customer.fullName} tone="brand" size="md" />
                      <div className="min-w-0">
                        <p className="eyebrow">Customer</p>
                        <p className="truncate text-[13px] font-bold text-ink">
                          {request.customer.fullName}
                        </p>
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-center gap-3 rounded-2xl border border-dashed border-ink/15 bg-paper/60 p-3.5">
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-mist text-ink/40">
                        <UserRound className="h-[18px] w-[18px]" strokeWidth={2} />
                      </span>
                      <div className="min-w-0">
                        <p className="eyebrow">Customer</p>
                        <p className="truncate text-[13px] font-bold text-ink/60">
                          Shared after acceptance
                        </p>
                      </div>
                    </div>
                  )}
                  {request.assignedProvider ? (
                    <div className="flex items-center gap-3 rounded-2xl border border-ink/[0.07] bg-white p-3.5">
                      <Avatar name={request.assignedProvider.fullName} tone="teal" size="md" />
                      <div className="min-w-0">
                        <p className="eyebrow">Assigned provider</p>
                        <p className="truncate text-[13px] font-bold text-ink">
                          {request.assignedProvider.fullName}
                        </p>
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-center gap-3 rounded-2xl border border-dashed border-ink/15 bg-paper/60 p-3.5">
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-mist text-ink/40">
                        <UserRound className="h-[18px] w-[18px]" strokeWidth={2} />
                      </span>
                      <div className="min-w-0">
                        <p className="eyebrow">Provider</p>
                        <p className="truncate text-[13px] font-bold text-ink/60">Not assigned yet</p>
                      </div>
                    </div>
                  )}
                </div>
              </section>

              {/* Timeline */}
              <section aria-label="Timeline">
                <h3 className="eyebrow mb-3">Timeline</h3>
                <ol className="space-y-3">
                  {timeline.map((entry) => {
                    const Icon = entry.icon;
                    return (
                      <li key={entry.label} className="flex gap-3">
                        <span
                          className={clsx(
                            'flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ring-1 ring-inset',
                            TIMELINE_TONES[entry.tone],
                          )}
                        >
                          <Icon className="h-4 w-4" strokeWidth={2.1} />
                        </span>
                        <div className="min-w-0 flex-1 pt-0.5">
                          <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                            <p className="text-[13px] font-bold text-ink">{entry.label}</p>
                            <p className="font-mono text-[10.5px] text-ink/40">
                              {formatFullDateTime(entry.at)}
                            </p>
                          </div>
                          {entry.description ? (
                            <p className="mt-0.5 text-[12px] leading-5 text-ink/50">
                              {entry.description}
                            </p>
                          ) : null}
                        </div>
                      </li>
                    );
                  })}
                </ol>
              </section>

              <div className="flex items-center gap-2 text-[11px] text-ink/35">
                <Clock3 className="h-3.5 w-3.5" strokeWidth={2} />
                Last updated {formatFullDateTime(request.updatedAt)}
              </div>
            </div>

            <div className="sticky bottom-0 border-t border-ink/[0.07] bg-white/95 px-5 py-4 backdrop-blur sm:px-6">
              {hasActions ? (
                <div className="flex flex-col-reverse gap-2.5 sm:flex-row sm:items-center sm:justify-end">
                  {canCancel ? (
                    <Button
                      variant="softDanger"
                      onClick={() => setConfirm('cancel')}
                      className="sm:min-w-[150px]"
                    >
                      <XCircle className="h-4 w-4" strokeWidth={2.2} />
                      Cancel request
                    </Button>
                  ) : null}
                  {canAccept ? (
                    <Button
                      onClick={() => setConfirm('accept')}
                      className="sm:min-w-[170px]"
                    >
                      <CheckCircle2 className="h-4 w-4" strokeWidth={2.2} />
                      Accept request
                    </Button>
                  ) : null}
                  {canComplete ? (
                    <Button
                      variant="success"
                      onClick={() => setConfirm('complete')}
                      className="sm:min-w-[170px]"
                    >
                      <CheckCircle2 className="h-4 w-4" strokeWidth={2.2} />
                      Mark as completed
                    </Button>
                  ) : null}
                </div>
              ) : (
                <p className="text-center text-[12px] font-medium text-ink/45">
                  {request.status === 'PENDING' && role === 'CUSTOMER'
                    ? 'Waiting for an available provider to accept.'
                    : request.status === 'COMPLETED'
                      ? 'This request is completed - no further actions are available.'
                      : request.status === 'CANCELLED'
                        ? 'This request was cancelled - no further actions are available.'
                        : 'No actions are available for you on this request.'}
                </p>
              )}
            </div>
          </>
        ) : null}
      </Modal>

      {request ? (
        <>
          <ConfirmDialog
            open={confirm === 'accept'}
            title="Accept this request?"
            description={`You'll be assigned as the provider for ${request.reference} (${pickupLabel} → ${destinationLabel}). Only one provider can win a request, and you can hold one active request at a time.`}
            confirmLabel="Accept request"
            cancelLabel="Not now"
            tone="primary"
            loading={accept.isPending}
            onCancel={() => setConfirm(null)}
            onConfirm={() =>
              accept.mutate(
                { id: request.id, reference: request.reference },
                { onSettled: () => setConfirm(null) },
              )
            }
          />
          <ConfirmDialog
            open={confirm === 'complete'}
            title="Complete this request?"
            description={`Mark ${request.reference} as completed? ${request.customer?.fullName ?? 'The customer'} will be notified right away and this action cannot be undone.`}
            confirmLabel="Yes, mark completed"
            cancelLabel="Not yet"
            tone="success"
            loading={complete.isPending}
            onCancel={() => setConfirm(null)}
            onConfirm={() =>
              complete.mutate(
                { id: request.id, reference: request.reference },
                { onSettled: () => setConfirm(null) },
              )
            }
          />
          <ConfirmDialog
            open={confirm === 'cancel'}
            title="Cancel this request?"
            description={`${request.reference} will be cancelled and removed from the provider feed. This cannot be undone.`}
            confirmLabel="Cancel request"
            cancelLabel="Keep request"
            tone="danger"
            loading={cancel.isPending}
            onCancel={() => setConfirm(null)}
            onConfirm={() =>
              cancel.mutate(
                { id: request.id, reference: request.reference },
                { onSettled: () => setConfirm(null) },
              )
            }
          />
        </>
      ) : null}
    </>
  );
}
