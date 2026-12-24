import { useMutation, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { CheckCircle2, LockKeyhole, Plus, RotateCcw, Sparkles } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { useToast } from '../context/ToastContext';
import { describeRequestError } from '../hooks/useRequestActions';
import { api, ApiError } from '../lib/api';
import { formatDistance, haversineDistanceKm, isValidCoordinate } from '../lib/geo';
import { CAIRO_LOCATIONS, findMatchingPreset, findPresetById } from '../lib/locations';
import type { CreateRequestInput, ServiceRequest } from '../types';
import { Button } from './Button';
import { Field, Input, Textarea } from './Form';
import { RoutePreview } from './RoutePreview';

interface CreateRequestPanelProps {
  onCreated?: (request: ServiceRequest) => void;
  onViewRequest?: (requestId: string) => void;
  onPickupChange?: (point: { latitude: number; longitude: number } | null) => void;
}

interface FormState {
  pickupLatitude: string;
  pickupLongitude: string;
  pickupLabel: string;
  destinationLatitude: string;
  destinationLongitude: string;
  destinationLabel: string;
  notes: string;
}

type FormField = keyof FormState;
type FormErrors = Partial<Record<FormField, string>>;

const DEFAULT_FORM: FormState = {
  pickupLatitude: '30.0609',
  pickupLongitude: '31.2197',
  pickupLabel: 'Zamalek, Cairo',
  destinationLatitude: '29.9603',
  destinationLongitude: '31.2569',
  destinationLabel: 'Maadi, Cairo',
  notes: '',
};

const FORM_FIELDS: ReadonlySet<string> = new Set<FormField>([
  'pickupLatitude',
  'pickupLongitude',
  'pickupLabel',
  'destinationLatitude',
  'destinationLongitude',
  'destinationLabel',
  'notes',
]);

interface Point {
  latitude: number;
  longitude: number;
}

function parsePoint(latRaw: string, lngRaw: string): Point | null {
  if (!latRaw.trim() || !lngRaw.trim()) return null;
  const latitude = Number(latRaw);
  const longitude = Number(lngRaw);
  return isValidCoordinate(latitude, longitude) ? { latitude, longitude } : null;
}

function presetIdFor(latRaw: string, lngRaw: string): string {
  const point = parsePoint(latRaw, lngRaw);
  if (!point) return '';
  return findMatchingPreset(point.latitude, point.longitude)?.id ?? '';
}

function validateForm(form: FormState): FormErrors {
  const errors: FormErrors = {};

  const coordinateRules: Array<{
    latKey: FormField;
    lngKey: FormField;
    title: string;
    latRaw: string;
    lngRaw: string;
  }> = [
    {
      title: 'Pickup',
      latKey: 'pickupLatitude',
      lngKey: 'pickupLongitude',
      latRaw: form.pickupLatitude,
      lngRaw: form.pickupLongitude,
    },
    {
      title: 'Drop-off',
      latKey: 'destinationLatitude',
      lngKey: 'destinationLongitude',
      latRaw: form.destinationLatitude,
      lngRaw: form.destinationLongitude,
    },
  ];

  for (const rule of coordinateRules) {
    const lat = Number(rule.latRaw);
    const lng = Number(rule.lngRaw);

    if (!rule.latRaw.trim()) {
      errors[rule.latKey] = 'Latitude is required.';
    } else if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
      errors[rule.latKey] = 'Latitude must be between -90 and 90.';
    }

    if (!rule.lngRaw.trim()) {
      errors[rule.lngKey] = 'Longitude is required.';
    } else if (!Number.isFinite(lng) || lng < -180 || lng > 180) {
      errors[rule.lngKey] = 'Longitude must be between -180 and 180.';
    }
  }

  if (form.pickupLabel.trim().length > 160) {
    errors.pickupLabel = 'Keep the pickup label under 160 characters.';
  }
  if (form.destinationLabel.trim().length > 160) {
    errors.destinationLabel = 'Keep the drop-off label under 160 characters.';
  }
  if (form.notes.trim().length > 500) {
    errors.notes = 'Notes can be at most 500 characters.';
  }

  const pickup = parsePoint(form.pickupLatitude, form.pickupLongitude);
  const destination = parsePoint(form.destinationLatitude, form.destinationLongitude);
  if (
    pickup &&
    destination &&
    !errors.destinationLatitude &&
    !errors.destinationLongitude &&
    haversineDistanceKm(pickup, destination) < 0.001
  ) {
    errors.destinationLatitude = 'Drop-off must be different from the pickup location.';
  }

  return errors;
}

export function CreateRequestPanel({
  onCreated,
  onViewRequest,
  onPickupChange,
}: CreateRequestPanelProps) {
  const queryClient = useQueryClient();
  const { pushToast } = useToast();
  const [form, setForm] = useState<FormState>(DEFAULT_FORM);
  const [errors, setErrors] = useState<FormErrors>({});
  const [lastCreated, setLastCreated] = useState<ServiceRequest | null>(null);

  const mutation = useMutation<ServiceRequest, Error, CreateRequestInput>({
    mutationFn: (input) => api.createRequest(input),
    onSuccess: (request) => {
      setLastCreated(request);
      setForm((previous) => ({ ...previous, notes: '' }));
      pushToast({
        type: 'success',
        title: 'Request created',
        message: `${request.reference} is pending - available providers were notified.`,
      });
      onCreated?.(request);
    },
    onError: (error) => {
      if (error instanceof ApiError) {
        const fieldErrors = error.fieldErrors;
        const mapped: FormErrors = {};
        for (const [field, message] of Object.entries(fieldErrors)) {
          if (FORM_FIELDS.has(field)) mapped[field as FormField] = message;
        }
        if (Object.keys(mapped).length > 0) {
          setErrors((previous) => ({ ...previous, ...mapped }));
          pushToast({
            type: 'warning',
            title: 'Check the form',
            message: 'Some fields need your attention before the request can be created.',
          });
          return;
        }
      }
      pushToast({
        type: 'error',
        title: 'Could not create request',
        message: describeRequestError(error),
      });
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['requests'] }),
  });

  // Keep the discovery panel centered on a valid pickup location (debounced).
  useEffect(() => {
    if (!onPickupChange) return undefined;
    const timer = window.setTimeout(() => {
      const point = parsePoint(form.pickupLatitude, form.pickupLongitude);
      onPickupChange(point);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [form.pickupLatitude, form.pickupLongitude, onPickupChange]);

  const updateField = (field: FormField, value: string) => {
    setForm((previous) => ({ ...previous, [field]: value }));
    setErrors((previous) => {
      if (!(field in previous)) return previous;
      const next = { ...previous };
      delete next[field];
      return next;
    });
  };

  const applyPreset = (kind: 'pickup' | 'destination', presetId: string) => {
    const preset = findPresetById(presetId);
    if (!preset) return;
    const latKey: FormField = kind === 'pickup' ? 'pickupLatitude' : 'destinationLatitude';
    const lngKey: FormField = kind === 'pickup' ? 'pickupLongitude' : 'destinationLongitude';
    const labelKey: FormField = kind === 'pickup' ? 'pickupLabel' : 'destinationLabel';

    setForm((previous) => ({
      ...previous,
      [latKey]: preset.latitude.toFixed(4),
      [lngKey]: preset.longitude.toFixed(4),
      [labelKey]: `${preset.label}, ${preset.area}`,
    }));
    setErrors((previous) => {
      const next = { ...previous };
      delete next[latKey];
      delete next[lngKey];
      delete next[labelKey];
      return next;
    });
  };

  const handleReset = () => {
    setForm(DEFAULT_FORM);
    setErrors({});
    setLastCreated(null);
    mutation.reset();
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const validationErrors = validateForm(form);
    setErrors(validationErrors);
    if (Object.keys(validationErrors).length > 0) return;

    const input: CreateRequestInput = {
      pickupLatitude: Number(form.pickupLatitude),
      pickupLongitude: Number(form.pickupLongitude),
      destinationLatitude: Number(form.destinationLatitude),
      destinationLongitude: Number(form.destinationLongitude),
    };
    const pickupLabel = form.pickupLabel.trim();
    const destinationLabel = form.destinationLabel.trim();
    const notes = form.notes.trim();
    if (pickupLabel) input.pickupLabel = pickupLabel;
    if (destinationLabel) input.destinationLabel = destinationLabel;
    if (notes) input.notes = notes;

    setLastCreated(null);
    mutation.mutate(input);
  };

  const pickupPoint = parsePoint(form.pickupLatitude, form.pickupLongitude);
  const destinationPoint = parsePoint(form.destinationLatitude, form.destinationLongitude);
  const routeDistance =
    pickupPoint && destinationPoint ? haversineDistanceKm(pickupPoint, destinationPoint) : null;

  return (
    <section className="surface-card overflow-hidden" aria-labelledby="new-request-heading">
      <div className="px-5 pt-5 sm:px-6 sm:pt-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="eyebrow mb-1 flex items-center gap-1.5">
              <Sparkles className="h-3.5 w-3.5 text-brand-500" strokeWidth={2.2} />
              New request
            </p>
            <h2
              id="new-request-heading"
              className="text-xl font-extrabold tracking-[-0.03em] text-ink sm:text-2xl"
            >
              Where should we take it?
            </h2>
            <p className="mt-1.5 max-w-lg text-[13px] leading-5 text-ink/50">
              Set a pickup and drop-off. Every available provider gets notified instantly - the first
              one to accept wins the job.
            </p>
          </div>
          {routeDistance !== null ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-ink px-3 py-1.5 font-mono text-[11px] font-semibold text-white shadow-sm">
              ~{formatDistance(routeDistance)}
              <span className="font-sans font-medium text-white/50">direct</span>
            </span>
          ) : null}
        </div>

        <RoutePreview
          pickup={pickupPoint}
          destination={destinationPoint}
          theme="dark"
          caption="Live preview"
          className="mt-5 h-48 w-full"
        />
      </div>

      <form onSubmit={handleSubmit} noValidate className="space-y-1 px-5 pb-5 pt-5 sm:px-6 sm:pb-6">
        {/* Pickup */}
        <div className="rounded-2xl border border-ink/[0.07] bg-paper/50 p-4">
          <div className="mb-3 flex items-center gap-2">
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-brand-500 text-[10px] font-extrabold text-white ring-4 ring-brand-500/15">
              A
            </span>
            <h3 className="text-[13px] font-extrabold tracking-[-0.01em] text-ink">Pickup</h3>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Saved place" htmlFor="pickup-preset" optional>
              <select
                id="pickup-preset"
                className="field-input"
                value={presetIdFor(form.pickupLatitude, form.pickupLongitude)}
                onChange={(event) => applyPreset('pickup', event.target.value)}
              >
                <option value="">Choose a saved place…</option>
                {CAIRO_LOCATIONS.map((preset) => (
                  <option key={preset.id} value={preset.id}>
                    {preset.label} · {preset.area}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Pickup label" htmlFor="pickupLabel" error={errors.pickupLabel} optional>
              <Input
                id="pickupLabel"
                value={form.pickupLabel}
                onChange={(event) => updateField('pickupLabel', event.target.value)}
                placeholder="e.g. Zamalek, Cairo"
                maxLength={160}
                autoComplete="off"
                invalid={Boolean(errors.pickupLabel)}
              />
            </Field>
          </div>

          <div className="mt-3 grid grid-cols-2 gap-3">
            <Field label="Latitude" htmlFor="pickupLatitude" error={errors.pickupLatitude}>
              <Input
                id="pickupLatitude"
                value={form.pickupLatitude}
                onChange={(event) => updateField('pickupLatitude', event.target.value)}
                inputMode="decimal"
                placeholder="30.0609"
                className="font-mono text-[13px]"
                autoComplete="off"
                invalid={Boolean(errors.pickupLatitude)}
              />
            </Field>
            <Field label="Longitude" htmlFor="pickupLongitude" error={errors.pickupLongitude}>
              <Input
                id="pickupLongitude"
                value={form.pickupLongitude}
                onChange={(event) => updateField('pickupLongitude', event.target.value)}
                inputMode="decimal"
                placeholder="31.2197"
                className="font-mono text-[13px]"
                autoComplete="off"
                invalid={Boolean(errors.pickupLongitude)}
              />
            </Field>
          </div>
        </div>

        {/* Connector */}
        <div className="relative flex h-7 items-center justify-center" aria-hidden="true">
          <span className="absolute inset-x-5 top-1/2 border-t border-dashed border-ink/10" />
          <span className="relative rounded-full bg-white px-2.5 py-0.5 text-[9.5px] font-bold uppercase tracking-[0.18em] text-ink/35 ring-1 ring-inset ring-ink/[0.08]">
            then
          </span>
        </div>

        {/* Destination */}
        <div className="rounded-2xl border border-ink/[0.07] bg-paper/50 p-4">
          <div className="mb-3 flex items-center gap-2">
            <span className="flex h-6 w-6 items-center justify-center rounded-[9px] bg-ink text-[10px] font-extrabold text-white">
              B
            </span>
            <h3 className="text-[13px] font-extrabold tracking-[-0.01em] text-ink">Drop-off</h3>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Saved place" htmlFor="destination-preset" optional>
              <select
                id="destination-preset"
                className="field-input"
                value={presetIdFor(form.destinationLatitude, form.destinationLongitude)}
                onChange={(event) => applyPreset('destination', event.target.value)}
              >
                <option value="">Choose a saved place…</option>
                {CAIRO_LOCATIONS.map((preset) => (
                  <option key={preset.id} value={preset.id}>
                    {preset.label} · {preset.area}
                  </option>
                ))}
              </select>
            </Field>
            <Field
              label="Drop-off label"
              htmlFor="destinationLabel"
              error={errors.destinationLabel}
              optional
            >
              <Input
                id="destinationLabel"
                value={form.destinationLabel}
                onChange={(event) => updateField('destinationLabel', event.target.value)}
                placeholder="e.g. Maadi, Cairo"
                maxLength={160}
                autoComplete="off"
                invalid={Boolean(errors.destinationLabel)}
              />
            </Field>
          </div>

          <div className="mt-3 grid grid-cols-2 gap-3">
            <Field
              label="Latitude"
              htmlFor="destinationLatitude"
              error={errors.destinationLatitude}
              className={clsx(errors.destinationLatitude && 'sm:col-span-1')}
            >
              <Input
                id="destinationLatitude"
                value={form.destinationLatitude}
                onChange={(event) => updateField('destinationLatitude', event.target.value)}
                inputMode="decimal"
                placeholder="29.9603"
                className="font-mono text-[13px]"
                autoComplete="off"
                invalid={Boolean(errors.destinationLatitude)}
              />
            </Field>
            <Field label="Longitude" htmlFor="destinationLongitude" error={errors.destinationLongitude}>
              <Input
                id="destinationLongitude"
                value={form.destinationLongitude}
                onChange={(event) => updateField('destinationLongitude', event.target.value)}
                inputMode="decimal"
                placeholder="31.2569"
                className="font-mono text-[13px]"
                autoComplete="off"
                invalid={Boolean(errors.destinationLongitude)}
              />
            </Field>
          </div>
        </div>

        <div className="pt-4">
          <Field
            label="Notes for the provider"
            htmlFor="notes"
            error={errors.notes}
            hint={`${form.notes.length}/500 characters · optional details like gate access or item count`}
            optional
          >
            <Textarea
              id="notes"
              value={form.notes}
              onChange={(event) => updateField('notes', event.target.value)}
              placeholder="e.g. Two sealed boxes. Please call on arrival at the pickup gate."
              maxLength={500}
              rows={3}
              invalid={Boolean(errors.notes)}
            />
          </Field>
        </div>

        {lastCreated ? (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-emerald-50 px-4 py-3 ring-1 ring-inset ring-emerald-600/15 animate-fade-up">
            <div className="flex min-w-0 items-center gap-2.5">
              <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" strokeWidth={2.2} />
              <p className="text-[12.5px] leading-5 text-emerald-900">
                <span className="font-mono font-bold">{lastCreated.reference}</span> created - waiting
                for an available provider.
              </p>
            </div>
            {onViewRequest ? (
              <button
                type="button"
                onClick={() => onViewRequest(lastCreated.id)}
                className="rounded-lg px-2.5 py-1.5 text-[12px] font-bold text-emerald-700 underline-offset-2 transition hover:bg-emerald-100 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
              >
                View request
              </button>
            ) : null}
          </div>
        ) : null}

        <div className="mt-5 flex items-center gap-2.5">
          <Button
            variant="secondary"
            size="lg"
            onClick={handleReset}
            disabled={mutation.isPending}
            className="px-4"
            title="Reset form"
          >
            <RotateCcw className="h-4 w-4" strokeWidth={2.2} />
            <span className="hidden sm:inline">Reset</span>
          </Button>
          <Button type="submit" size="lg" loading={mutation.isPending} className="flex-1">
            {!mutation.isPending ? <Plus className="h-4 w-4" strokeWidth={2.5} /> : null}
            {mutation.isPending ? 'Creating request…' : 'Create request'}
          </Button>
        </div>

        <p className="mt-3 flex items-center justify-center gap-1.5 text-center text-[11px] text-ink/40">
          <LockKeyhole className="h-3 w-3" strokeWidth={2.2} />
          Only pending, unaccepted requests are visible to providers.
        </p>
      </form>
    </section>
  );
}
