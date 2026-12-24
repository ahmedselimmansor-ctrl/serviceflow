import { keepPreviousData, useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { MapPinned, Navigation, RefreshCw, UsersRound } from 'lucide-react';
import { api } from '../lib/api';
import { formatCoordinates, formatDistance, roundCoordinate } from '../lib/geo';
import { findMatchingPreset } from '../lib/locations';
import type { AvailableProvider } from '../types';
import { Avatar } from './Avatar';
import { EmptyState } from './EmptyState';

interface NearbyProvidersCardProps {
  pickupPoint: { latitude: number; longitude: number } | null;
  radiusKm: number;
  onRadiusChange: (radiusKm: number) => void;
}

const FALLBACK_CENTER = { latitude: 30.0444, longitude: 31.2357, label: 'Downtown Cairo' };
const RADIUS_OPTIONS = [5, 10, 25, 50];

function SkeletonRow() {
  return (
    <div className="flex animate-pulse items-center gap-3 rounded-2xl border border-ink/[0.06] bg-paper/40 px-3.5 py-3">
      <div className="h-10 w-10 rounded-full bg-mist" />
      <div className="flex-1 space-y-2">
        <div className="h-3.5 w-1/2 rounded bg-mist" />
        <div className="h-3 w-1/3 rounded bg-mist" />
      </div>
      <div className="h-6 w-16 rounded-full bg-mist" />
    </div>
  );
}

function ProviderRow({ provider, index }: { provider: AvailableProvider; index: number }) {
  return (
    <li className="flex items-center gap-3 rounded-2xl border border-ink/[0.07] bg-white px-3.5 py-3 shadow-sm transition hover:border-ink/15 hover:shadow-card">
      <Avatar name={provider.fullName} tone={index % 2 === 0 ? 'brand' : 'teal'} size="md" />
      <div className="min-w-0 flex-1">
        <p className="truncate text-[13.5px] font-bold tracking-[-0.01em] text-ink">
          {provider.fullName}
        </p>
        <p className="mt-0.5 flex items-center gap-1.5 text-[11px] font-semibold text-emerald-700">
          <span className="relative flex h-1.5 w-1.5">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-70" />
            <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-emerald-500" />
          </span>
          Available now
          <span className="font-mono text-[10px] font-medium text-ink/30">
            {provider.currentLatitude !== null && provider.currentLongitude !== null
              ? formatCoordinates({
                  latitude: provider.currentLatitude,
                  longitude: provider.currentLongitude,
                })
              : ''}
          </span>
        </p>
      </div>
      <div className="shrink-0 text-right">
        <p className="font-mono text-[13px] font-bold text-brand-700">
          {formatDistance(provider.distanceKm)}
        </p>
        <p className="text-[10px] font-semibold uppercase tracking-wide text-ink/35">away</p>
      </div>
    </li>
  );
}

export function NearbyProvidersCard({
  pickupPoint,
  radiusKm,
  onRadiusChange,
}: NearbyProvidersCardProps) {
  const center = pickupPoint
    ? {
        latitude: roundCoordinate(pickupPoint.latitude, 4),
        longitude: roundCoordinate(pickupPoint.longitude, 4),
      }
    : { latitude: FALLBACK_CENTER.latitude, longitude: FALLBACK_CENTER.longitude };

  const params = { lat: center.latitude, lng: center.longitude, radiusKm, limit: 8 };

  const query = useQuery({
    queryKey: ['providers', 'available', params],
    queryFn: () => api.discoverProviders(params),
    placeholderData: keepPreviousData,
    staleTime: 10_000,
    refetchInterval: 30_000,
  });

  const providers = query.data?.data ?? [];
  const usingFallback = !pickupPoint;

  let centerLabel: string;
  if (pickupPoint) {
    const preset = findMatchingPreset(center.latitude, center.longitude);
    centerLabel = preset ? `${preset.label}, ${preset.area}` : 'your custom pickup location';
  } else {
    centerLabel = FALLBACK_CENTER.label;
  }

  const errorMessage =
    query.error instanceof Error
      ? query.error.message
      : 'We could not load nearby providers right now.';

  return (
    <section className="surface-card p-5 sm:p-6" aria-labelledby="nearby-providers-heading">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-600 ring-1 ring-inset ring-brand-600/10">
            <MapPinned className="h-[18px] w-[18px]" strokeWidth={2.1} />
          </span>
          <div>
            <p className="eyebrow mb-0.5">Discovery</p>
            <h2
              id="nearby-providers-heading"
              className="text-[17px] font-extrabold tracking-[-0.025em] text-ink"
            >
              Available providers nearby
            </h2>
            <p className="mt-1 text-[12.5px] leading-5 text-ink/50">
              We search around your pickup point and sort by distance.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void query.refetch()}
          disabled={query.isFetching}
          title="Refresh providers"
          aria-label="Refresh nearby providers"
          className="shrink-0 rounded-xl p-2 text-ink/45 transition hover:bg-ink/5 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 disabled:opacity-50"
        >
          <RefreshCw
            className={clsx('h-4 w-4', query.isFetching && 'animate-spin')}
            strokeWidth={2.2}
          />
        </button>
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-2.5">
        <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-ink/50">
          <Navigation className="h-3.5 w-3.5 text-brand-500" strokeWidth={2.3} />
          <span className="capitalize">{centerLabel}</span>
          <span className="font-mono text-[10px] font-medium text-ink/35">
            ({center.latitude.toFixed(2)}, {center.longitude.toFixed(2)})
          </span>
        </span>

        <div className="flex items-center gap-1 rounded-xl bg-mist/70 p-1" role="group" aria-label="Search radius">
          {RADIUS_OPTIONS.map((radius) => (
            <button
              key={radius}
              type="button"
              aria-pressed={radiusKm === radius}
              onClick={() => onRadiusChange(radius)}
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
      </div>

      {usingFallback ? (
        <p className="mt-3 rounded-xl bg-amber-50 px-3 py-2 text-[11.5px] font-medium leading-5 text-amber-800 ring-1 ring-inset ring-amber-600/10">
          Showing providers around {FALLBACK_CENTER.label}. Enter valid pickup coordinates above to
          search around your own pickup point.
        </p>
      ) : null}

      <div className="mt-4">
        {query.isLoading ? (
          <div className="space-y-2.5">
            <SkeletonRow />
            <SkeletonRow />
            <SkeletonRow />
          </div>
        ) : query.isError && providers.length === 0 ? (
          <div className="rounded-2xl border border-rose-200/70 bg-rose-50/60 px-4 py-5 text-center">
            <p className="text-[13px] font-bold text-rose-800">Couldn&apos;t load providers</p>
            <p className="mt-1 text-[12px] leading-5 text-rose-700/70">{errorMessage}</p>
            <button
              type="button"
              onClick={() => void query.refetch()}
              className="mt-3 rounded-lg bg-white px-3 py-1.5 text-[12px] font-bold text-rose-700 shadow-sm ring-1 ring-inset ring-rose-600/15 transition hover:bg-rose-50"
            >
              Try again
            </button>
          </div>
        ) : providers.length === 0 ? (
          <EmptyState
            compact
            icon={UsersRound}
            title="No available providers in range"
            description={`Nobody is available within ${radiusKm} km of ${centerLabel} right now. Try a wider radius - providers appear as soon as they go available.`}
          />
        ) : (
          <ul
            className={clsx(
              'space-y-2.5 transition-opacity',
              query.isFetching && !query.isLoading && 'opacity-65',
            )}
          >
            {providers.map((provider, index) => (
              <ProviderRow key={provider.id} provider={provider} index={index} />
            ))}
          </ul>
        )}
      </div>

      <div className="mt-4 flex items-center justify-between gap-2 border-t border-ink/[0.06] pt-3 text-[10.5px] font-medium text-ink/40">
        <span>
          {query.data
            ? `${query.data.meta.count} provider${query.data.meta.count === 1 ? '' : 's'} within ${radiusKm} km`
            : `Searching within ${radiusKm} km`}
        </span>
        <span title="GET /providers/available is cached in Redis for 30 seconds and invalidated when a provider changes availability.">
          Redis-cached · refreshes every 30s
        </span>
      </div>
    </section>
  );
}
