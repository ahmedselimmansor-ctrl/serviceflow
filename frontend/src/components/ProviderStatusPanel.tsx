import { useMutation, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { Info, LocateFixed, MapPin, Pencil } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { describeRequestError } from '../hooks/useRequestActions';
import { api, ApiError } from '../lib/api';
import { formatCoordinates, isValidCoordinate } from '../lib/geo';
import {
  CAIRO_LOCATIONS,
  findMatchingPreset,
  findNearestPreset,
  findPresetById,
} from '../lib/locations';
import type { AvailabilityStatus, ProviderProfile } from '../types';
import { Button } from './Button';
import { Field, Input } from './Form';
import { Modal } from './Modal';

interface ProviderStatusPanelProps {
  locationEditorOpen: boolean;
  onLocationEditorOpenChange: (open: boolean) => void;
}

interface LocationErrors {
  latitude?: string;
  longitude?: string;
}

interface LocationInput {
  latitude: number;
  longitude: number;
}

function presetIdFor(latRaw: string, lngRaw: string): string {
  if (!latRaw.trim() || !lngRaw.trim()) return '';
  const latitude = Number(latRaw);
  const longitude = Number(lngRaw);
  if (!isValidCoordinate(latitude, longitude)) return '';
  return findMatchingPreset(latitude, longitude)?.id ?? '';
}

export function ProviderStatusPanel({
  locationEditorOpen,
  onLocationEditorOpenChange,
}: ProviderStatusPanelProps) {
  const { user, refreshUser } = useAuth();
  const queryClient = useQueryClient();
  const { pushToast } = useToast();

  const [latInput, setLatInput] = useState('');
  const [lngInput, setLngInput] = useState('');
  const [locationErrors, setLocationErrors] = useState<LocationErrors>({});
  const [locating, setLocating] = useState(false);

  const availabilityMutation = useMutation<ProviderProfile, Error, AvailabilityStatus>({
    mutationFn: (availability) => api.updateAvailability({ availability }),
    onSuccess: async (profile) => {
      await refreshUser();
      await queryClient.invalidateQueries({ queryKey: ['providers', 'available'] });
      const available = profile.availability === 'AVAILABLE';
      pushToast({
        type: available ? 'success' : 'info',
        title: available ? "You're now available" : "You're now off duty",
        message: available
          ? 'Customers can discover you and pending requests can be accepted.'
          : 'You are hidden from discovery and cannot accept new requests. Active jobs stay yours.',
      });
    },
    onError: (error) => {
      pushToast({
        type: 'error',
        title: 'Could not update availability',
        message: describeRequestError(error),
      });
    },
  });

  const locationMutation = useMutation<ProviderProfile, Error, LocationInput>({
    mutationFn: (coordinates) =>
      api.updateAvailability({
        availability: user?.availability ?? 'UNAVAILABLE',
        latitude: coordinates.latitude,
        longitude: coordinates.longitude,
      }),
    onSuccess: async (profile) => {
      await refreshUser();
      await queryClient.invalidateQueries({ queryKey: ['providers', 'available'] });
      await queryClient.invalidateQueries({ queryKey: ['requests', 'nearby'] });
      onLocationEditorOpenChange(false);
      pushToast({
        type: 'success',
        title: 'Location updated',
        message:
          profile.currentLatitude !== null && profile.currentLongitude !== null
            ? `Your work location is now ${profile.currentLatitude.toFixed(4)}, ${profile.currentLongitude.toFixed(4)}.`
            : 'Your location was saved.',
      });
    },
    onError: (error) => {
      if (error instanceof ApiError) {
        const fieldErrors = error.fieldErrors;
        const mapped: LocationErrors = {};
        if (fieldErrors.latitude) mapped.latitude = fieldErrors.latitude;
        if (fieldErrors.longitude) mapped.longitude = fieldErrors.longitude;
        if (Object.keys(mapped).length > 0) {
          setLocationErrors(mapped);
          return;
        }
      }
      pushToast({
        type: 'error',
        title: 'Could not update location',
        message: describeRequestError(error),
      });
    },
  });

  // Hydrate the editor from the provider's saved coordinates each time it opens.
  useEffect(() => {
    if (!locationEditorOpen) return;
    setLatInput(user?.currentLatitude !== null && user?.currentLatitude !== undefined ? String(user.currentLatitude) : '');
    setLngInput(
      user?.currentLongitude !== null && user?.currentLongitude !== undefined
        ? String(user.currentLongitude)
        : '',
    );
    setLocationErrors({});
    setLocating(false);
    locationMutation.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [locationEditorOpen]);

  if (!user) return null;

  const isAvailable = user.availability === 'AVAILABLE';
  const hasLocation = user.currentLatitude !== null && user.currentLongitude !== null;

  let locationTitle = 'No location set';
  if (hasLocation) {
    const latitude = user.currentLatitude as number;
    const longitude = user.currentLongitude as number;
    const exact = findMatchingPreset(latitude, longitude);
    if (exact) {
      locationTitle = `${exact.label}, ${exact.area}`;
    } else {
      const nearest = findNearestPreset(latitude, longitude);
      locationTitle =
        nearest.distanceKm <= 3
          ? `Near ${nearest.preset.label}, ${nearest.preset.area}`
          : 'Custom location';
    }
  }

  const clearError = (field: keyof LocationErrors) => {
    setLocationErrors((previous) => {
      if (!(field in previous)) return previous;
      const next = { ...previous };
      delete next[field];
      return next;
    });
  };

  const applyPreset = (presetId: string) => {
    const preset = findPresetById(presetId);
    if (!preset) return;
    setLatInput(preset.latitude.toFixed(4));
    setLngInput(preset.longitude.toFixed(4));
    setLocationErrors({});
  };

  const useDeviceLocation = () => {
    if (!('geolocation' in navigator)) {
      pushToast({
        type: 'warning',
        title: 'Location unavailable',
        message: 'This browser does not support geolocation. Pick a saved place or enter coordinates.',
      });
      return;
    }

    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setLatInput(position.coords.latitude.toFixed(5));
        setLngInput(position.coords.longitude.toFixed(5));
        setLocationErrors({});
        setLocating(false);
      },
      (geoError) => {
        setLocating(false);
        const message =
          geoError.code === geoError.PERMISSION_DENIED
            ? 'Location permission was denied. Allow access or enter coordinates manually.'
            : geoError.code === geoError.TIMEOUT
              ? 'Finding your location took too long. Try again or enter coordinates manually.'
              : 'Your device location is not available right now. Pick a saved place instead.';
        pushToast({ type: 'warning', title: "Couldn't detect location", message });
      },
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 60_000 },
    );
  };

  const handleSaveLocation = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const errors: LocationErrors = {};
    const latitude = Number(latInput);
    const longitude = Number(lngInput);

    if (!latInput.trim()) {
      errors.latitude = 'Latitude is required.';
    } else if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90) {
      errors.latitude = 'Latitude must be between -90 and 90.';
    }

    if (!lngInput.trim()) {
      errors.longitude = 'Longitude is required.';
    } else if (!Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
      errors.longitude = 'Longitude must be between -180 and 180.';
    }

    setLocationErrors(errors);
    if (Object.keys(errors).length > 0) return;

    locationMutation.mutate({ latitude, longitude });
  };

  const toggleAvailability = () => {
    if (availabilityMutation.isPending) return;
    availabilityMutation.mutate(isAvailable ? 'UNAVAILABLE' : 'AVAILABLE');
  };

  return (
    <>
      <section
        className="relative isolate overflow-hidden rounded-3xl bg-ink p-5 text-white shadow-lift sm:p-6"
        aria-labelledby="provider-status-heading"
      >
        {/* Ambient decoration */}
        <div
          className="pointer-events-none absolute -right-16 -top-24 h-64 w-64 rounded-full bg-brand-500/25 blur-3xl"
          aria-hidden="true"
        />
        <div
          className="pointer-events-none absolute -bottom-24 -left-10 h-56 w-56 rounded-full bg-teal-500/10 blur-3xl"
          aria-hidden="true"
        />
        <svg
          className="pointer-events-none absolute right-6 top-8 hidden h-24 w-56 opacity-[0.14] sm:block"
          viewBox="0 0 224 96"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="M4 80 C 50 80, 44 22, 96 26 S 150 78, 200 16"
            stroke="white"
            strokeWidth="2"
            strokeDasharray="2 8"
            strokeLinecap="round"
          />
          <circle cx="4" cy="80" r="5" fill="#F97316" />
          <circle cx="200" cy="16" r="5" fill="white" />
        </svg>

        <div className="relative flex flex-wrap items-start justify-between gap-5">
          <div className="min-w-0">
            <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-white/40">
              Your availability
            </p>
            <div className="mt-2.5 flex items-center gap-3">
              <span className="relative flex h-3 w-3" aria-hidden="true">
                {isAvailable ? (
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-70" />
                ) : null}
                <span
                  className={clsx(
                    'relative inline-flex h-3 w-3 rounded-full',
                    isAvailable ? 'bg-emerald-400' : 'bg-white/30',
                  )}
                />
              </span>
              <h2
                id="provider-status-heading"
                className="text-2xl font-extrabold tracking-[-0.03em] sm:text-[28px]"
              >
                {isAvailable ? "You're available" : "You're off duty"}
              </h2>
            </div>
            <p className="mt-2 max-w-md text-[13px] leading-5 text-white/55">
              {isAvailable
                ? 'Pending requests can be accepted, and customers searching nearby can discover you.'
                : 'You are hidden from discovery and cannot accept new requests. Any active job stays assigned to you.'}
            </p>
          </div>

          <div className="flex flex-col items-end gap-1.5">
            <button
              type="button"
              role="switch"
              aria-checked={isAvailable}
              aria-label="Available for work"
              disabled={availabilityMutation.isPending}
              onClick={toggleAvailability}
              className={clsx(
                'relative inline-flex h-8 w-[58px] shrink-0 items-center rounded-full p-1 transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 focus-visible:ring-offset-2 focus-visible:ring-offset-ink disabled:opacity-60',
                isAvailable ? 'bg-emerald-500' : 'bg-white/15',
              )}
            >
              <span
                className={clsx(
                  'inline-flex h-6 w-6 items-center justify-center rounded-full bg-white shadow-md transition-transform duration-200',
                  isAvailable ? 'translate-x-[26px]' : 'translate-x-0',
                )}
              >
                {availabilityMutation.isPending ? (
                  <span className="h-3 w-3 animate-spin rounded-full border-2 border-ink/20 border-t-ink" />
                ) : (
                  <span
                    className={clsx(
                      'h-2 w-2 rounded-full transition-colors',
                      isAvailable ? 'bg-emerald-500' : 'bg-ink/25',
                    )}
                  />
                )}
              </span>
            </button>
            <span className="text-[10px] font-bold uppercase tracking-[0.14em] text-white/40">
              {availabilityMutation.isPending
                ? 'Saving…'
                : isAvailable
                  ? 'Available for work'
                  : 'Off duty'}
            </span>
          </div>
        </div>

        <div className="relative mt-5 flex flex-wrap items-center justify-between gap-4 border-t border-white/10 pt-5">
          <div className="flex min-w-0 items-start gap-3">
            <span
              className={clsx(
                'flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ring-1 ring-inset',
                hasLocation
                  ? 'bg-white/10 text-white ring-white/10'
                  : 'bg-amber-400/15 text-amber-300 ring-amber-300/20',
              )}
            >
              <MapPin className="h-[18px] w-[18px]" strokeWidth={2.1} />
            </span>
            <div className="min-w-0">
              <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-white/40">
                Work location
              </p>
              <p className="mt-0.5 truncate text-[14px] font-bold tracking-[-0.01em] text-white">
                {locationTitle}
              </p>
              <p className="mt-0.5 font-mono text-[10.5px] text-white/40">
                {hasLocation
                  ? formatCoordinates({
                      latitude: user.currentLatitude as number,
                      longitude: user.currentLongitude as number,
                    })
                  : 'Set a location to discover nearby jobs and appear in search.'}
              </p>
            </div>
          </div>

          <Button
            variant="secondary"
            size="sm"
            onClick={() => onLocationEditorOpenChange(true)}
            className="bg-white/95 hover:bg-white"
          >
            {hasLocation ? (
              <Pencil className="h-3.5 w-3.5" strokeWidth={2.3} />
            ) : (
              <MapPin className="h-3.5 w-3.5" strokeWidth={2.3} />
            )}
            {hasLocation ? 'Update location' : 'Add location'}
          </Button>
        </div>

        <p className="relative mt-4 flex items-start gap-2 text-[11px] leading-4 text-white/40">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={2} />
          One active request at a time. Going off duty never drops a job you have already accepted.
        </p>
      </section>

      <Modal
        open={locationEditorOpen}
        onClose={() => {
          if (!locationMutation.isPending) onLocationEditorOpenChange(false);
        }}
        size="sm"
        eyebrow="Work location"
        title={hasLocation ? 'Update your location' : 'Add your location'}
      >
        <form onSubmit={handleSaveLocation} noValidate className="space-y-4 px-5 py-5 sm:px-6 sm:py-6">
          <p className="text-[13px] leading-5 text-ink/55">
            Customers searching nearby use this point to discover you, and your feed ranks pending
            pickups by distance from it.
          </p>

          <div className="flex items-center justify-between gap-2 rounded-2xl bg-paper px-3.5 py-3 ring-1 ring-inset ring-ink/[0.06]">
            <div className="min-w-0">
              <p className="text-[12px] font-bold text-ink">Use your device</p>
              <p className="text-[11px] leading-4 text-ink/45">
                Requires location permission in this browser.
              </p>
            </div>
            <Button
              variant="secondary"
              size="sm"
              onClick={useDeviceLocation}
              loading={locating}
              disabled={locating}
            >
              {!locating ? <LocateFixed className="h-3.5 w-3.5" strokeWidth={2.2} /> : null}
              {locating ? 'Locating…' : 'Locate me'}
            </Button>
          </div>

          <Field label="Saved place" htmlFor="provider-location-preset" optional>
            <select
              id="provider-location-preset"
              className="field-input"
              value={presetIdFor(latInput, lngInput)}
              onChange={(event) => applyPreset(event.target.value)}
            >
              <option value="">Choose a saved place…</option>
              {CAIRO_LOCATIONS.map((preset) => (
                <option key={preset.id} value={preset.id}>
                  {preset.label} · {preset.area}
                </option>
              ))}
            </select>
          </Field>

          <div className="grid grid-cols-2 gap-3">
            <Field label="Latitude" htmlFor="provider-latitude" error={locationErrors.latitude}>
              <Input
                id="provider-latitude"
                value={latInput}
                onChange={(event) => {
                  setLatInput(event.target.value);
                  clearError('latitude');
                }}
                inputMode="decimal"
                placeholder="30.0444"
                className="font-mono text-[13px]"
                autoComplete="off"
                invalid={Boolean(locationErrors.latitude)}
              />
            </Field>
            <Field label="Longitude" htmlFor="provider-longitude" error={locationErrors.longitude}>
              <Input
                id="provider-longitude"
                value={lngInput}
                onChange={(event) => {
                  setLngInput(event.target.value);
                  clearError('longitude');
                }}
                inputMode="decimal"
                placeholder="31.2357"
                className="font-mono text-[13px]"
                autoComplete="off"
                invalid={Boolean(locationErrors.longitude)}
              />
            </Field>
          </div>

          {hasLocation ? (
            <p className="text-[11px] leading-4 text-ink/40">
              Current saved point:{' '}
              <span className="font-mono">
                {formatCoordinates({
                  latitude: user.currentLatitude as number,
                  longitude: user.currentLongitude as number,
                })}
              </span>
            </p>
          ) : null}

          <div className="flex items-center justify-end gap-2.5 pt-1">
            <Button
              variant="secondary"
              onClick={() => onLocationEditorOpenChange(false)}
              disabled={locationMutation.isPending}
            >
              Cancel
            </Button>
            <Button type="submit" loading={locationMutation.isPending}>
              {locationMutation.isPending ? 'Saving…' : 'Save location'}
            </Button>
          </div>
        </form>
      </Modal>
    </>
  );
}
