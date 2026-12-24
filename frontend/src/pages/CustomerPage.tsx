import { keepPreviousData, useQueries, useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import {
  BadgeCheck,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock3,
  FilePlus2,
  Inbox,
  Navigation,
  Plus,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { AppHeader } from '../components/AppHeader';
import { Button } from '../components/Button';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { CreateRequestPanel } from '../components/CreateRequestPanel';
import { EmptyState } from '../components/EmptyState';
import { NearbyProvidersCard } from '../components/NearbyProvidersCard';
import { RequestCard } from '../components/RequestCard';
import { RequestDetailDrawer } from '../components/RequestDetailDrawer';
import { StatTile } from '../components/StatTile';
import { useAuth } from '../context/AuthContext';
import { useRequestSocket } from '../hooks/useRequestSocket';
import { useCancelRequest } from '../hooks/useRequestActions';
import { api } from '../lib/api';
import { STATUS_META } from '../lib/constants';
import { firstName, greetingForNow } from '../lib/format';
import type { RequestStatus, ServiceRequest } from '../types';

type StatusFilter = 'ALL' | RequestStatus;

const STATUS_ORDER: RequestStatus[] = ['PENDING', 'ACCEPTED', 'COMPLETED', 'CANCELLED'];
const PAGE_SIZE = 8;
const DEFAULT_PICKUP = { latitude: 30.0609, longitude: 31.2197 };

const FILTERS: Array<{ value: StatusFilter; label: string }> = [
  { value: 'ALL', label: 'All' },
  ...STATUS_ORDER.map((status) => ({ value: status, label: STATUS_META[status].label })),
];

const HOW_IT_WORKS = [
  {
    icon: FilePlus2,
    title: 'Create your request',
    description:
      'Choose pickup and drop-off points. Every available provider is notified over WebSockets instantly.',
  },
  {
    icon: ShieldCheck,
    title: 'Exactly one provider wins it',
    description:
      'If several providers tap accept at the same moment, PostgreSQL locks and constraints guarantee a single assignment.',
  },
  {
    icon: BadgeCheck,
    title: 'Track it to completion',
    description:
      'Only the assigned provider can mark the job complete - you get a live notification when it happens.',
  },
];

function RequestCardSkeleton() {
  return (
    <div className="animate-pulse rounded-2xl border border-ink/[0.07] bg-white p-5" aria-hidden="true">
      <div className="flex items-center justify-between">
        <div className="flex gap-2">
          <div className="h-6 w-24 rounded-lg bg-mist" />
          <div className="h-6 w-16 rounded-full bg-mist" />
        </div>
        <div className="h-3 w-12 rounded bg-mist" />
      </div>
      <div className="mt-5 flex gap-3">
        <div className="w-3" />
        <div className="flex-1 space-y-5">
          <div className="space-y-1.5">
            <div className="h-2.5 w-12 rounded bg-mist" />
            <div className="h-4 w-2/3 rounded bg-mist" />
            <div className="h-3 w-1/2 rounded bg-mist" />
          </div>
          <div className="space-y-1.5">
            <div className="h-2.5 w-14 rounded bg-mist" />
            <div className="h-4 w-3/5 rounded bg-mist" />
            <div className="h-3 w-1/2 rounded bg-mist" />
          </div>
        </div>
      </div>
      <div className="mt-5 flex items-center justify-between border-t border-ink/[0.06] pt-4">
        <div className="h-6 w-32 rounded-full bg-mist" />
        <div className="h-6 w-20 rounded-lg bg-mist" />
      </div>
    </div>
  );
}

export function CustomerPage() {
  const { user } = useAuth();
  const socketStatus = useRequestSocket();
  const cancelMutation = useCancelRequest();

  const [pickupPoint, setPickupPoint] = useState<{ latitude: number; longitude: number } | null>(
    DEFAULT_PICKUP,
  );
  const [discoveryRadiusKm, setDiscoveryRadiusKm] = useState(10);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [page, setPage] = useState(1);
  const [selectedRequestId, setSelectedRequestId] = useState<string | null>(null);
  const [cancelTarget, setCancelTarget] = useState<ServiceRequest | null>(null);

  const handlePickupChange = useCallback((point: { latitude: number; longitude: number } | null) => {
    setPickupPoint((previous) => {
      if (previous === null && point === null) return previous;
      if (
        previous &&
        point &&
        previous.latitude === point.latitude &&
        previous.longitude === point.longitude
      ) {
        return previous;
      }
      return point;
    });
  }, []);

  const handleRadiusChange = useCallback((radius: number) => setDiscoveryRadiusKm(radius), []);

  // One tiny request per status (limit=1) gives exact totals from meta.total.
  const summaryQueries = useQueries({
    queries: STATUS_ORDER.map((status) => ({
      queryKey: ['requests', 'summary', status],
      queryFn: async () => (await api.listRequests({ status, page: 1, limit: 1 })).meta.total,
      staleTime: 10_000,
    })),
  });

  const countForStatus = (status: RequestStatus): number | undefined =>
    summaryQueries[STATUS_ORDER.indexOf(status)]?.data;

  const summaryLoadingFor = (status: RequestStatus): boolean =>
    summaryQueries[STATUS_ORDER.indexOf(status)]?.isLoading ?? true;

  const allCountsLoaded = summaryQueries.every((query) => query.data !== undefined);
  const totalRequests = allCountsLoaded
    ? summaryQueries.reduce((sum, query) => sum + (query.data ?? 0), 0)
    : undefined;

  const listParams = {
    status: statusFilter === 'ALL' ? undefined : statusFilter,
    page,
    limit: PAGE_SIZE,
  };

  const listQuery = useQuery({
    queryKey: ['requests', 'list', listParams],
    queryFn: () => api.listRequests(listParams),
    placeholderData: keepPreviousData,
  });

  // Keep the page in range if requests disappear while viewing a later page.
  useEffect(() => {
    const data = listQuery.data;
    if (!data || listQuery.isPlaceholderData) return;
    const maxPage = Math.max(1, data.meta.totalPages);
    if (page > maxPage) setPage(maxPage);
  }, [listQuery.data, listQuery.isPlaceholderData, page]);

  if (!user) return null;

  const requests = listQuery.data?.data ?? [];
  const meta = listQuery.data?.meta;
  const rangeStart = meta && meta.total > 0 ? (meta.page - 1) * meta.limit + 1 : 0;
  const rangeEnd = meta ? Math.min(meta.page * meta.limit, meta.total) : 0;

  const handleFilterChange = (filter: StatusFilter) => {
    setStatusFilter(filter);
    setPage(1);
  };

  const handleScrollToForm = () => {
    document.getElementById('new-request-heading')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  const handleConfirmCancel = () => {
    if (!cancelTarget) return;
    cancelMutation.mutate(
      { id: cancelTarget.id, reference: cancelTarget.reference },
      { onSettled: () => setCancelTarget(null) },
    );
  };

  return (
    <div className="min-h-screen bg-paper">
      <AppHeader socketStatus={socketStatus} />

      <main className="mx-auto max-w-7xl px-4 pb-14 pt-7 sm:px-6 lg:px-8">
        {/* Greeting */}
        <section className="animate-fade-up">
          <p className="eyebrow mb-1.5">
            {greetingForNow()}, {firstName(user.fullName)}
          </p>
          <div className="flex flex-col gap-2 lg:flex-row lg:items-end lg:justify-between">
            <div>
              <h1 className="text-[28px] font-extrabold leading-tight tracking-[-0.035em] text-ink sm:text-[34px]">
                Where should we take it?
              </h1>
              <p className="mt-2 max-w-2xl text-[13.5px] leading-6 text-ink-muted">
                Create a request with its pickup and drop-off points. Available providers nearby see it
                instantly, and exactly one of them takes ownership.
              </p>
            </div>
            <div className="hidden items-center gap-2 rounded-full bg-white px-3.5 py-2 text-[11.5px] font-semibold text-ink/50 shadow-sm ring-1 ring-inset ring-ink/[0.07] lg:inline-flex">
              <span className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-brand-400 opacity-70" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-brand-500" />
              </span>
              Live dispatch - new requests notify available providers
            </div>
          </div>

          <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3">
            <StatTile
              icon={Clock3}
              label="Pending"
              value={countForStatus('PENDING') ?? 0}
              loading={summaryLoadingFor('PENDING')}
              tone="amber"
            />
            <StatTile
              icon={Navigation}
              label="In progress"
              value={countForStatus('ACCEPTED') ?? 0}
              loading={summaryLoadingFor('ACCEPTED')}
              tone="sky"
            />
            <div className="col-span-2 sm:col-span-1">
              <StatTile
                icon={CheckCircle2}
                label="Completed"
                value={countForStatus('COMPLETED') ?? 0}
                loading={summaryLoadingFor('COMPLETED')}
                tone="emerald"
              />
            </div>
          </div>
        </section>

        {/* Create + discovery */}
        <div className="mt-6 grid gap-6 lg:grid-cols-12">
          <div className="lg:col-span-7">
            <CreateRequestPanel
              onPickupChange={handlePickupChange}
              onViewRequest={(requestId) => setSelectedRequestId(requestId)}
            />
          </div>

          <div className="space-y-6 lg:col-span-5">
            <NearbyProvidersCard
              pickupPoint={pickupPoint}
              radiusKm={discoveryRadiusKm}
              onRadiusChange={handleRadiusChange}
            />

            <section className="surface-card p-5 sm:p-6" aria-labelledby="how-it-works-heading">
              <p className="eyebrow mb-1">How it works</p>
              <h2
                id="how-it-works-heading"
                className="text-[17px] font-extrabold tracking-[-0.025em] text-ink"
              >
                Three steps, zero double-booking
              </h2>
              <ol className="mt-4 space-y-3.5">
                {HOW_IT_WORKS.map((step, index) => {
                  const Icon = step.icon;
                  return (
                    <li key={step.title} className="flex items-start gap-3">
                      <span className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-mist text-ink/55">
                        <Icon className="h-4 w-4" strokeWidth={2.1} />
                        <span className="absolute -right-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full bg-ink text-[9px] font-extrabold text-white">
                          {index + 1}
                        </span>
                      </span>
                      <div>
                        <p className="text-[13px] font-bold tracking-[-0.01em] text-ink">
                          {step.title}
                        </p>
                        <p className="mt-0.5 text-[12px] leading-5 text-ink/50">{step.description}</p>
                      </div>
                    </li>
                  );
                })}
              </ol>
            </section>
          </div>
        </div>

        {/* Your requests */}
        <section className="mt-9" aria-labelledby="your-requests-heading">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="eyebrow mb-1">History</p>
              <h2
                id="your-requests-heading"
                className="text-xl font-extrabold tracking-[-0.03em] text-ink sm:text-2xl"
              >
                Your requests
              </h2>
            </div>
            <p className="text-[12px] font-medium text-ink/40">
              {totalRequests !== undefined
                ? `${totalRequests} request${totalRequests === 1 ? '' : 's'} in total`
                : 'Loading totals…'}
            </p>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Filter requests by status">
            {FILTERS.map((filter) => {
              const active = statusFilter === filter.value;
              const count =
                filter.value === 'ALL'
                  ? totalRequests
                  : countForStatus(filter.value);
              return (
                <button
                  key={filter.value}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => handleFilterChange(filter.value)}
                  className={clsx(
                    'inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-[12px] font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500',
                    active
                      ? 'bg-ink text-white shadow-sm'
                      : 'bg-white text-ink/55 ring-1 ring-inset ring-ink/[0.08] hover:bg-mist/60 hover:text-ink',
                  )}
                >
                  {filter.label}
                  {count !== undefined ? (
                    <span
                      className={clsx(
                        'rounded-md px-1.5 py-0.5 font-mono text-[10px] font-bold leading-none',
                        active ? 'bg-white/15 text-white/80' : 'bg-ink/[0.06] text-ink/45',
                      )}
                    >
                      {count}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>

          <div className="mt-4">
            {listQuery.isLoading ? (
              <div className="grid gap-3.5 md:grid-cols-2">
                <RequestCardSkeleton />
                <RequestCardSkeleton />
                <RequestCardSkeleton />
                <RequestCardSkeleton />
              </div>
            ) : listQuery.isError && !listQuery.data ? (
              <div className="flex flex-col items-center rounded-3xl border border-rose-200/70 bg-rose-50/60 px-6 py-10 text-center">
                <p className="text-sm font-bold text-rose-900">Couldn&apos;t load your requests</p>
                <p className="mt-1.5 max-w-sm text-[12.5px] leading-5 text-rose-800/70">
                  {listQuery.error instanceof Error
                    ? listQuery.error.message
                    : 'Something went wrong while loading your requests.'}
                </p>
                <Button
                  variant="secondary"
                  size="sm"
                  className="mt-4"
                  onClick={() => void listQuery.refetch()}
                >
                  Try again
                </Button>
              </div>
            ) : requests.length === 0 ? (
              statusFilter === 'ALL' ? (
                <EmptyState
                  icon={Inbox}
                  title="No requests yet"
                  description="Create your first request above and watch available providers nearby get notified in real time."
                  action={
                    <Button size="sm" onClick={handleScrollToForm}>
                      <Plus className="h-3.5 w-3.5" strokeWidth={2.4} />
                      New request
                    </Button>
                  }
                />
              ) : (
                <EmptyState
                  icon={Inbox}
                  title={`No ${STATUS_META[statusFilter].label.toLowerCase()} requests`}
                  description="Nothing matches this filter right now. Try another status to see more of your requests."
                  action={
                    <Button variant="secondary" size="sm" onClick={() => handleFilterChange('ALL')}>
                      Show all requests
                    </Button>
                  }
                />
              )
            ) : (
              <>
                <div
                  className={clsx(
                    'grid gap-3.5 transition-opacity md:grid-cols-2',
                    listQuery.isFetching && listQuery.isPlaceholderData && 'opacity-60',
                  )}
                >
                  {requests.map((request) => (
                    <RequestCard
                      key={request.id}
                      request={request}
                      viewerRole="CUSTOMER"
                      onOpen={() => setSelectedRequestId(request.id)}
                      actions={
                        request.status === 'PENDING' ? (
                          <Button
                            variant="softDanger"
                            size="sm"
                            disabled={cancelMutation.isPending && cancelTarget?.id === request.id}
                            onClick={() => setCancelTarget(request)}
                          >
                            <XCircle className="h-3.5 w-3.5" strokeWidth={2.2} />
                            Cancel
                          </Button>
                        ) : null
                      }
                    />
                  ))}
                </div>

                {meta && meta.total > 0 ? (
                  <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
                    <p className="text-[12px] font-medium text-ink/45">
                      Showing <span className="font-bold text-ink/65">{rangeStart}</span>–
                      <span className="font-bold text-ink/65">{rangeEnd}</span> of{' '}
                      <span className="font-bold text-ink/65">{meta.total}</span>
                    </p>
                    {meta.totalPages > 1 ? (
                      <div className="flex items-center gap-2">
                        <Button
                          variant="secondary"
                          size="sm"
                          disabled={page <= 1 || listQuery.isFetching}
                          onClick={() => setPage((current) => Math.max(1, current - 1))}
                        >
                          <ChevronLeft className="h-3.5 w-3.5" strokeWidth={2.4} />
                          Previous
                        </Button>
                        <span className="px-1 font-mono text-[11.5px] font-semibold text-ink/50">
                          {meta.page} / {meta.totalPages}
                        </span>
                        <Button
                          variant="secondary"
                          size="sm"
                          disabled={meta.page >= meta.totalPages || listQuery.isFetching}
                          onClick={() => setPage((current) => current + 1)}
                        >
                          Next
                          <ChevronRight className="h-3.5 w-3.5" strokeWidth={2.4} />
                        </Button>
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </>
            )}
          </div>
        </section>
      </main>

      <footer className="pb-8 text-center text-[11px] text-ink/30">
        ServiceFlow demo · NestJS · PostgreSQL · Redis · Socket.IO
      </footer>

      <RequestDetailDrawer
        requestId={selectedRequestId}
        onClose={() => setSelectedRequestId(null)}
        role={user.role}
        userId={user.id}
      />

      <ConfirmDialog
        open={Boolean(cancelTarget)}
        title="Cancel this request?"
        description={
          cancelTarget
            ? `${cancelTarget.reference} will be cancelled and removed from the provider feed. This cannot be undone.`
            : ''
        }
        confirmLabel="Cancel request"
        cancelLabel="Keep request"
        tone="danger"
        loading={cancelMutation.isPending}
        onCancel={() => {
          if (!cancelMutation.isPending) setCancelTarget(null);
        }}
        onConfirm={handleConfirmCancel}
      />
    </div>
  );
}
