import { keepPreviousData, useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import {
  Briefcase,
  Check,
  CheckCircle2,
  Inbox,
  Info,
  MapPin,
  Radar,
  RefreshCw,
  Sparkles,
  UserRound,
} from 'lucide-react';
import { useCallback, useState } from 'react';
import { AppHeader } from '../components/AppHeader';
import { Avatar } from '../components/Avatar';
import { Button } from '../components/Button';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { EmptyState } from '../components/EmptyState';
import { ProviderStatusPanel } from '../components/ProviderStatusPanel';
import { RequestCard } from '../components/RequestCard';
import { RequestDetailDrawer } from '../components/RequestDetailDrawer';
import { RoutePreview } from '../components/RoutePreview';
import { StatTile } from '../components/StatTile';
import { useAuth } from '../context/AuthContext';
import { useRequestSocket } from '../hooks/useRequestSocket';
import { useAcceptRequest, useCompleteRequest } from '../hooks/useRequestActions';
import { api } from '../lib/api';
import { formatCoordinates, roundCoordinate } from '../lib/geo';
import { firstName, greetingForNow, timeAgo } from '../lib/format';
import { findMatchingPreset, findNearestPreset } from '../lib/locations';
import type { ServiceRequest } from '../types';

type JobTab = 'nearby' | 'mine';
type MineFilter = 'ALL' | 'ACCEPTED' | 'COMPLETED';

const RADIUS_OPTIONS = [5, 10, 25, 50];
const MINE_FILTERS: Array<{ value: MineFilter; label: string }> = [
  { value: 'ALL', label: 'All jobs' },
  { value: 'ACCEPTED', label: 'Accepted' },
  { value: 'COMPLETED', label: 'Completed' },
];

function describeCenter(latitude: number, longitude: number): string {
  const exact = findMatchingPreset(latitude, longitude);
  if (exact) return `${exact.label}, ${exact.area}`;
  const nearest = findNearestPreset(latitude, longitude);
  return nearest.distanceKm <= 3
    ? `near ${nearest.preset.label}, ${nearest.preset.area}`
    : 'your custom location';
}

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

export function ProviderPage() {
  const { user } = useAuth();
  const socketStatus = useRequestSocket();
  const acceptMutation = useAcceptRequest();
  const completeMutation = useCompleteRequest();

  const [locationEditorOpen, setLocationEditorOpen] = useState(false);
  const [jobTab, setJobTab] = useState<JobTab>('nearby');
  const [radiusKm, setRadiusKm] = useState(25);
  const [mineFilter, setMineFilter] = useState<MineFilter>('ALL');
  const [selectedRequestId, setSelectedRequestId] = useState<string | null>(null);
  const [completeTarget, setCompleteTarget] = useState<ServiceRequest | null>(null);

  const hasLocation =
    user?.currentLatitude !== null &&
    user?.currentLatitude !== undefined &&
    user?.currentLongitude !== null &&
    user?.currentLongitude !== undefined;

  const centerLatitude = hasLocation ? roundCoordinate(user.currentLatitude as number, 4) : 0;
  const centerLongitude = hasLocation ? roundCoordinate(user.currentLongitude as number, 4) : 0;
  const centerLabel = hasLocation
    ? describeCenter(centerLatitude, centerLongitude)
    : null;

  const nearbyParams = hasLocation
    ? { lat: centerLatitude, lng: centerLongitude, radiusKm, limit: 20 }
    : null;

  const nearbyQuery = useQuery({
    queryKey: ['requests', 'nearby', nearbyParams],
    queryFn: () => api.discoverRequests(nearbyParams as NonNullable<typeof nearbyParams>),
    enabled: Boolean(nearbyParams),
    placeholderData: keepPreviousData,
    staleTime: 10_000,
    refetchInterval: 30_000,
  });

  const mineQuery = useQuery({
    queryKey: ['requests', 'list', { scope: 'assigned', page: 1, limit: 100 }],
    queryFn: () => api.listRequests({ scope: 'assigned', page: 1, limit: 100 }),
  });

  const mineRequests = mineQuery.data?.data ?? [];
  const activeJob = mineRequests.find((request) => request.status === 'ACCEPTED') ?? null;
  const nearbyRequests = nearbyQuery.data?.data ?? [];

  const completedCount = mineRequests.filter((request) => request.status === 'COMPLETED').length;
  const acceptedCount = mineRequests.filter((request) => request.status === 'ACCEPTED').length;
  const filteredMine =
    mineFilter === 'ALL'
      ? mineRequests
      : mineRequests.filter((request) => request.status === mineFilter);

  const handleRadiusChange = useCallback((radius: number) => setRadiusKm(radius), []);

  if (!user) return null;

  const isAvailable = user.availability === 'AVAILABLE';
  const canAcceptNow = isAvailable && !activeJob;

  const acceptDisabledReason = !isAvailable
    ? "You're off duty - switch to Available to accept requests."
    : activeJob
      ? 'Complete your active request before accepting another.'
      : undefined;

  const handleAccept = (request: ServiceRequest) => {
    if (acceptMutation.isPending || !canAcceptNow) return;
    acceptMutation.mutate({ id: request.id, reference: request.reference });
  };

  const handleConfirmComplete = () => {
    if (!completeTarget) return;
    completeMutation.mutate(
      { id: completeTarget.id, reference: completeTarget.reference },
      { onSettled: () => setCompleteTarget(null) },
    );
  };

  const nearbyErrorMessage =
    nearbyQuery.error instanceof Error
      ? nearbyQuery.error.message
      : 'We could not load nearby requests right now.';

  const mineErrorMessage =
    mineQuery.error instanceof Error
      ? mineQuery.error.message
      : 'We could not load your jobs right now.';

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
                Stay available.{' '}
                <span className="text-ink/30">Jobs find you.</span>
              </h1>
              <p className="mt-2 max-w-2xl text-[13.5px] leading-6 text-ink-muted">
                Toggle your availability, keep your work location fresh, and accept nearby requests.
                You can hold one active request at a time - make it count.
              </p>
            </div>
            <div className="hidden items-center gap-2 rounded-full bg-white px-3.5 py-2 text-[11.5px] font-semibold text-ink/50 shadow-sm ring-1 ring-inset ring-ink/[0.07] lg:inline-flex">
              <Sparkles className="h-3.5 w-3.5 text-brand-500" strokeWidth={2.2} />
              One active request per provider - enforced by the database
            </div>
          </div>

          <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3">
            <StatTile
              icon={Briefcase}
              label="Active job"
              value={mineQuery.isLoading ? 0 : activeJob ? 1 : 0}
              hint={activeJob ? 'in progress' : undefined}
              loading={mineQuery.isLoading}
              tone="sky"
            />
            <StatTile
              icon={Radar}
              label="Nearby pending"
              value={hasLocation ? (nearbyQuery.data?.meta.count ?? 0) : '-'}
              loading={hasLocation && nearbyQuery.isLoading}
              tone="amber"
            />
            <div className="col-span-2 sm:col-span-1">
              <StatTile
                icon={CheckCircle2}
                label="Completed"
                value={completedCount}
                loading={mineQuery.isLoading}
                tone="emerald"
              />
            </div>
          </div>
        </section>

        {/* Status + active job */}
        <div className="mt-6 grid gap-6 lg:grid-cols-12">
          <div className="lg:col-span-7">
            <ProviderStatusPanel
              locationEditorOpen={locationEditorOpen}
              onLocationEditorOpenChange={setLocationEditorOpen}
            />
          </div>

          <div className="lg:col-span-5">
            {activeJob ? (
              <section
                className="flex h-full flex-col overflow-hidden rounded-3xl border border-ink/[0.07] bg-white p-5 shadow-card sm:p-6"
                aria-labelledby="active-job-heading"
              >
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="eyebrow mb-0.5">Active job</p>
                    <h2
                      id="active-job-heading"
                      className="text-[17px] font-extrabold tracking-[-0.025em] text-ink"
                    >
                      In progress
                    </h2>
                  </div>
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-sky-50 px-2.5 py-1 text-[11px] font-bold text-sky-800 ring-1 ring-inset ring-sky-600/20">
                    <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-sky-500" />
                    Accepted {timeAgo(activeJob.acceptedAt ?? activeJob.updatedAt)}
                  </span>
                </div>

                <RoutePreview
                  pickup={activeJob.pickup}
                  destination={activeJob.destination}
                  theme="dark"
                  caption={activeJob.reference}
                  className="mt-4 h-36 w-full"
                />

                <div className="mt-4 flex items-start gap-3">
                  <Avatar name={activeJob.customer?.fullName ?? 'Customer'} tone="brand" size="md" />
                  <div className="min-w-0 flex-1">
                    <p className="eyebrow">Customer</p>
                    <p className="truncate text-[13.5px] font-bold tracking-[-0.01em] text-ink">
                      {activeJob.customer?.fullName ?? 'Assigned customer'}
                    </p>
                  </div>
                  <span className="shrink-0 font-mono text-[10.5px] font-semibold text-ink/35">
                    {activeJob.reference}
                  </span>
                </div>

                <div className="mt-4 flex-1 space-y-2.5 rounded-2xl bg-paper px-3.5 py-3">
                  <div className="flex items-start gap-2.5">
                    <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-brand-500 ring-4 ring-brand-500/15" />
                    <div className="min-w-0">
                      <p className="text-[12.5px] font-bold leading-5 text-ink">
                        {activeJob.pickup.label?.trim() || 'Custom pickup'}
                      </p>
                      <p className="font-mono text-[10px] text-ink/40">
                        {formatCoordinates(activeJob.pickup)}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-start gap-2.5">
                    <span className="mt-1.5 h-2 w-2 shrink-0 rotate-45 rounded-[2px] bg-ink" />
                    <div className="min-w-0">
                      <p className="text-[12.5px] font-bold leading-5 text-ink">
                        {activeJob.destination.label?.trim() || 'Custom drop-off'}
                      </p>
                      <p className="font-mono text-[10px] text-ink/40">
                        {formatCoordinates(activeJob.destination)}
                      </p>
                    </div>
                  </div>
                  {activeJob.notes ? (
                    <p className="border-t border-ink/[0.06] pt-2.5 text-[12px] leading-5 text-ink/55">
                      {activeJob.notes}
                    </p>
                  ) : null}
                </div>

                <div className="mt-4 flex items-center gap-2.5">
                  <Button
                    variant="success"
                    onClick={() => setCompleteTarget(activeJob)}
                    disabled={completeMutation.isPending}
                    className="flex-1"
                  >
                    <Check className="h-4 w-4" strokeWidth={2.6} />
                    Complete job
                  </Button>
                  <Button
                    variant="secondary"
                    onClick={() => setSelectedRequestId(activeJob.id)}
                  >
                    Details
                  </Button>
                </div>
              </section>
            ) : (
              <section
                className="flex h-full min-h-[280px] flex-col items-center justify-center rounded-3xl border border-dashed border-ink/15 bg-white/60 p-6 text-center"
                aria-labelledby="active-job-heading"
              >
                {mineQuery.isLoading ? (
                  <div className="w-full animate-pulse space-y-3" aria-hidden="true">
                    <div className="mx-auto h-12 w-12 rounded-2xl bg-mist" />
                    <div className="mx-auto h-4 w-40 rounded bg-mist" />
                    <div className="mx-auto h-3 w-56 rounded bg-mist" />
                    <div className="mx-auto h-10 w-36 rounded-xl bg-mist" />
                  </div>
                ) : (
                  <>
                    <span className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-mist text-ink/45">
                      <Briefcase className="h-5 w-5" strokeWidth={1.9} />
                    </span>
                    <p className="eyebrow mb-1">Active job</p>
                    <h2
                      id="active-job-heading"
                      className="text-[17px] font-extrabold tracking-[-0.025em] text-ink"
                    >
                      No active job right now
                    </h2>
                    <p className="mt-1.5 max-w-xs text-[12.5px] leading-5 text-ink/50">
                      Accept a pending request from the feed below. Once accepted, it lives here
                      until you mark it complete.
                    </p>
                    <div className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1.5 text-[11px] font-semibold text-ink/45 shadow-sm ring-1 ring-inset ring-ink/[0.07]">
                      <span className="relative flex h-1.5 w-1.5">
                        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-70" />
                        <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-emerald-500" />
                      </span>
                      New requests appear here in real time
                    </div>
                  </>
                )}
              </section>
            )}
          </div>
        </div>

        {/* Request feed */}
        <section className="mt-9" aria-labelledby="request-feed-heading">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="eyebrow mb-1">Work queue</p>
              <h2
                id="request-feed-heading"
                className="text-xl font-extrabold tracking-[-0.03em] text-ink sm:text-2xl"
              >
                Request feed
              </h2>
            </div>

            <div className="flex items-center gap-1 rounded-xl bg-mist/70 p-1" role="tablist" aria-label="Request feed sections">
              <button
                type="button"
                role="tab"
                aria-selected={jobTab === 'nearby'}
                onClick={() => setJobTab('nearby')}
                className={clsx(
                  'inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-[12px] font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500',
                  jobTab === 'nearby'
                    ? 'bg-white text-ink shadow-sm ring-1 ring-ink/[0.06]'
                    : 'text-ink/50 hover:text-ink',
                )}
              >
                <Radar className="h-3.5 w-3.5" strokeWidth={2.2} />
                Nearby requests
                {nearbyQuery.data ? (
                  <span className="rounded-md bg-brand-50 px-1.5 py-0.5 font-mono text-[10px] font-bold leading-none text-brand-700">
                    {nearbyQuery.data.meta.count}
                  </span>
                ) : null}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={jobTab === 'mine'}
                onClick={() => setJobTab('mine')}
                className={clsx(
                  'inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-[12px] font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500',
                  jobTab === 'mine'
                    ? 'bg-white text-ink shadow-sm ring-1 ring-ink/[0.06]'
                    : 'text-ink/50 hover:text-ink',
                )}
              >
                <Briefcase className="h-3.5 w-3.5" strokeWidth={2.2} />
                My jobs
                {mineQuery.data ? (
                  <span className="rounded-md bg-ink/[0.06] px-1.5 py-0.5 font-mono text-[10px] font-bold leading-none text-ink/50">
                    {mineRequests.length}
                  </span>
                ) : null}
              </button>
            </div>
          </div>

          {jobTab === 'nearby' ? (
            <div className="mt-4">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="inline-flex items-center gap-1.5 text-[11.5px] font-bold text-ink/50">
                    <MapPin className="h-3.5 w-3.5 text-brand-500" strokeWidth={2.3} />
                    {hasLocation ? (
                      <>
                        <span className="capitalize">Around {centerLabel}</span>
                        <span className="hidden font-mono text-[10px] font-medium text-ink/35 sm:inline">
                          ({centerLatitude.toFixed(2)}, {centerLongitude.toFixed(2)})
                        </span>
                      </>
                    ) : (
                      'No work location set'
                    )}
                  </span>

                  {hasLocation ? (
                    <div
                      className="flex items-center gap-1 rounded-xl bg-mist/70 p-1"
                      role="group"
                      aria-label="Search radius"
                    >
                      {RADIUS_OPTIONS.map((radius) => (
                        <button
                          key={radius}
                          type="button"
                          aria-pressed={radiusKm === radius}
                          onClick={() => handleRadiusChange(radius)}
                          className={clsx(
                            'rounded-lg px-2.5 py-1 text-[11px] font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500',
                            radiusKm === radius
                              ? 'bg-white text-ink shadow-sm ring-1 ring-ink/[0.06]'
                              : 'text-ink/45 hover:text-ink',
                          )}
                        >
                          {radius} km
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>

                {hasLocation ? (
                  <div className="flex items-center gap-2">
                    {nearbyQuery.data ? (
                      <span className="text-[11.5px] font-medium text-ink/40">
                        {nearbyQuery.data.meta.count} pending nearby
                      </span>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => void nearbyQuery.refetch()}
                      disabled={nearbyQuery.isFetching}
                      title="Refresh nearby requests"
                      aria-label="Refresh nearby requests"
                      className="rounded-xl p-2 text-ink/45 transition hover:bg-ink/5 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 disabled:opacity-50"
                    >
                      <RefreshCw
                        className={clsx('h-4 w-4', nearbyQuery.isFetching && 'animate-spin')}
                        strokeWidth={2.2}
                      />
                    </button>
                  </div>
                ) : null}
              </div>

              {!hasLocation ? (
                <EmptyState
                  icon={MapPin}
                  title="Set your work location"
                  description="Add a location so we can rank pending pickups by distance from you, and so customers searching nearby can discover you."
                  action={
                    <Button size="sm" onClick={() => setLocationEditorOpen(true)}>
                      <MapPin className="h-3.5 w-3.5" strokeWidth={2.3} />
                      Set location
                    </Button>
                  }
                />
              ) : nearbyQuery.isLoading ? (
                <div className="grid gap-3.5 md:grid-cols-2">
                  <RequestCardSkeleton />
                  <RequestCardSkeleton />
                </div>
              ) : nearbyQuery.isError && nearbyRequests.length === 0 ? (
                <div className="flex flex-col items-center rounded-3xl border border-rose-200/70 bg-rose-50/60 px-6 py-10 text-center">
                  <p className="text-sm font-bold text-rose-900">Couldn&apos;t load nearby requests</p>
                  <p className="mt-1.5 max-w-sm text-[12.5px] leading-5 text-rose-800/70">
                    {nearbyErrorMessage}
                  </p>
                  <Button
                    variant="secondary"
                    size="sm"
                    className="mt-4"
                    onClick={() => void nearbyQuery.refetch()}
                  >
                    Try again
                  </Button>
                </div>
              ) : nearbyRequests.length === 0 ? (
                <EmptyState
                  icon={Radar}
                  title="No pending pickups nearby"
                  description={`Nothing is waiting within ${radiusKm} km of ${centerLabel} right now. Widen the radius or check back - new requests appear here the moment they're created.`}
                />
              ) : (
                <>
                  {!canAcceptNow ? (
                    <div className="mb-3.5 flex items-start gap-2.5 rounded-2xl bg-amber-50 px-4 py-3 text-[12.5px] leading-5 text-amber-900 ring-1 ring-inset ring-amber-600/15">
                      <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" strokeWidth={2.2} />
                      <span>
                        {!isAvailable
                          ? "You're off duty, so accepting is disabled. Switch your availability to Available above to claim a request."
                          : 'You already have an active request. Complete it before accepting another - only one active job is allowed at a time.'}
                      </span>
                    </div>
                  ) : null}

                  <div
                    className={clsx(
                      'grid gap-3.5 transition-opacity md:grid-cols-2',
                      nearbyQuery.isFetching && nearbyQuery.isPlaceholderData && 'opacity-60',
                    )}
                  >
                    {nearbyRequests.map((request) => {
                      const isAcceptingThis =
                        acceptMutation.isPending && acceptMutation.variables?.id === request.id;
                      return (
                        <RequestCard
                          key={request.id}
                          request={request}
                          viewerRole="PROVIDER"
                          onOpen={() => setSelectedRequestId(request.id)}
                          actions={
                            <Button
                              size="sm"
                              loading={isAcceptingThis}
                              disabled={!canAcceptNow || (acceptMutation.isPending && !isAcceptingThis)}
                              title={acceptDisabledReason}
                              onClick={() => handleAccept(request)}
                            >
                              {!isAcceptingThis ? (
                                <Check className="h-3.5 w-3.5" strokeWidth={2.6} />
                              ) : null}
                              Accept
                            </Button>
                          }
                        />
                      );
                    })}
                  </div>
                </>
              )}

              <p className="mt-4 flex items-center gap-1.5 text-[11px] text-ink/35">
                <Info className="h-3.5 w-3.5 shrink-0" strokeWidth={2} />
                Only pending, unassigned requests appear here. Distances are measured from your saved
                work location - if two providers tap Accept, exactly one wins.
              </p>
            </div>
          ) : (
            <div className="mt-4">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter my jobs">
                  {MINE_FILTERS.map((filter) => {
                    const active = mineFilter === filter.value;
                    const count =
                      filter.value === 'ALL'
                        ? mineRequests.length
                        : filter.value === 'ACCEPTED'
                          ? acceptedCount
                          : completedCount;
                    return (
                      <button
                        key={filter.value}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setMineFilter(filter.value)}
                        className={clsx(
                          'inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-[12px] font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500',
                          active
                            ? 'bg-ink text-white shadow-sm'
                            : 'bg-white text-ink/55 ring-1 ring-inset ring-ink/[0.08] hover:bg-mist/60 hover:text-ink',
                        )}
                      >
                        {filter.label}
                        {!mineQuery.isLoading ? (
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
                <button
                  type="button"
                  onClick={() => void mineQuery.refetch()}
                  disabled={mineQuery.isFetching}
                  title="Refresh my jobs"
                  aria-label="Refresh my jobs"
                  className="rounded-xl p-2 text-ink/45 transition hover:bg-ink/5 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 disabled:opacity-50"
                >
                  <RefreshCw
                    className={clsx('h-4 w-4', mineQuery.isFetching && 'animate-spin')}
                    strokeWidth={2.2}
                  />
                </button>
              </div>

              {mineQuery.isLoading ? (
                <div className="grid gap-3.5 md:grid-cols-2">
                  <RequestCardSkeleton />
                  <RequestCardSkeleton />
                </div>
              ) : mineQuery.isError && !mineQuery.data ? (
                <div className="flex flex-col items-center rounded-3xl border border-rose-200/70 bg-rose-50/60 px-6 py-10 text-center">
                  <p className="text-sm font-bold text-rose-900">Couldn&apos;t load your jobs</p>
                  <p className="mt-1.5 max-w-sm text-[12.5px] leading-5 text-rose-800/70">
                    {mineErrorMessage}
                  </p>
                  <Button
                    variant="secondary"
                    size="sm"
                    className="mt-4"
                    onClick={() => void mineQuery.refetch()}
                  >
                    Try again
                  </Button>
                </div>
              ) : filteredMine.length === 0 ? (
                mineFilter === 'ALL' ? (
                  <EmptyState
                    icon={Inbox}
                    title="No jobs yet"
                    description="Accept a pending request from the Nearby tab and it will show up here for completion and history."
                    action={
                      <Button
                        size="sm"
                        onClick={() => {
                          setMineFilter('ALL');
                          setJobTab('nearby');
                        }}
                      >
                        <Radar className="h-3.5 w-3.5" strokeWidth={2.3} />
                        Browse nearby requests
                      </Button>
                    }
                  />
                ) : (
                  <EmptyState
                    icon={Inbox}
                    title={`No ${mineFilter === 'ACCEPTED' ? 'accepted' : 'completed'} jobs`}
                    description="Nothing matches this filter right now. Switch the filter to see your other jobs."
                    action={
                      <Button variant="secondary" size="sm" onClick={() => setMineFilter('ALL')}>
                        Show all jobs
                      </Button>
                    }
                  />
                )
              ) : (
                <div className="grid gap-3.5 md:grid-cols-2">
                  {filteredMine.map((request) => (
                    <RequestCard
                      key={request.id}
                      request={request}
                      viewerRole="PROVIDER"
                      onOpen={() => setSelectedRequestId(request.id)}
                      actions={
                        request.status === 'ACCEPTED' ? (
                          <Button
                            variant="success"
                            size="sm"
                            disabled={completeMutation.isPending}
                            onClick={() => setCompleteTarget(request)}
                          >
                            <Check className="h-3.5 w-3.5" strokeWidth={2.6} />
                            Complete
                          </Button>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 px-2 py-1 text-[11px] font-semibold text-ink/35">
                            <UserRound className="h-3 w-3" strokeWidth={2.2} />
                            Closed
                          </span>
                        )
                      }
                    />
                  ))}
                </div>
              )}
            </div>
          )}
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
        open={Boolean(completeTarget)}
        title="Complete this request?"
        description={
          completeTarget
            ? `Mark ${completeTarget.reference} as completed? ${completeTarget.customer?.fullName ?? 'The customer'} will be notified right away and this action cannot be undone.`
            : ''
        }
        confirmLabel="Yes, mark completed"
        cancelLabel="Not yet"
        tone="success"
        loading={completeMutation.isPending}
        onCancel={() => {
          if (!completeMutation.isPending) setCompleteTarget(null);
        }}
        onConfirm={handleConfirmComplete}
      />
    </div>
  );
}
