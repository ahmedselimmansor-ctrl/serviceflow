import { haversineDistanceKm } from './geo';

export interface LocationPreset {
  id: string;
  label: string;
  area: string;
  latitude: number;
  longitude: number;
}

/** A handful of well-known Cairo/Giza points used for quick-fill in the demo UI. */
export const CAIRO_LOCATIONS: LocationPreset[] = [
  { id: 'zamalek', label: 'Zamalek', area: 'Cairo', latitude: 30.0609, longitude: 31.2197 },
  { id: 'downtown', label: 'Downtown Cairo', area: 'Tahrir', latitude: 30.0444, longitude: 31.2357 },
  { id: 'garden-city', label: 'Garden City', area: 'Cairo', latitude: 30.035, longitude: 31.229 },
  { id: 'maadi', label: 'Maadi', area: 'Cairo', latitude: 29.9603, longitude: 31.2569 },
  { id: 'heliopolis', label: 'Heliopolis', area: 'Cairo', latitude: 30.0876, longitude: 31.3295 },
  { id: 'nasr-city', label: 'Nasr City', area: 'Cairo', latitude: 30.0511, longitude: 31.3656 },
  { id: 'abbassia', label: 'Abbassia', area: 'Cairo', latitude: 30.07, longitude: 31.28 },
  { id: 'shubra', label: 'Shubra', area: 'Cairo', latitude: 30.105, longitude: 31.24 },
  { id: 'mokattam', label: 'Mokattam', area: 'Cairo', latitude: 29.983, longitude: 31.287 },
  { id: 'manial', label: 'Manial', area: 'Cairo', latitude: 30.02, longitude: 31.23 },
  { id: 'dokki', label: 'Dokki', area: 'Giza', latitude: 30.038, longitude: 31.212 },
  { id: 'mohandessin', label: 'Mohandessin', area: 'Giza', latitude: 30.0561, longitude: 31.1995 },
  { id: 'haram', label: 'Haram', area: 'Giza', latitude: 29.99, longitude: 31.17 },
  { id: 'pyramids', label: 'Giza Pyramids', area: 'Giza', latitude: 29.9792, longitude: 31.1342 },
  { id: 'new-cairo', label: 'New Cairo', area: '90th Street', latitude: 30.0086, longitude: 31.4913 },
];

export function findPresetById(id: string): LocationPreset | undefined {
  return CAIRO_LOCATIONS.find((preset) => preset.id === id);
}

export function findMatchingPreset(latitude: number, longitude: number): LocationPreset | undefined {
  return CAIRO_LOCATIONS.find(
    (preset) =>
      Math.abs(preset.latitude - latitude) < 1e-6 && Math.abs(preset.longitude - longitude) < 1e-6,
  );
}

/** Closest saved place to a coordinate, useful for friendly location labels. */
export function findNearestPreset(
  latitude: number,
  longitude: number,
): { preset: LocationPreset; distanceKm: number } {
  let best = CAIRO_LOCATIONS[0];
  let bestDistance = Number.POSITIVE_INFINITY;

  for (const preset of CAIRO_LOCATIONS) {
    const distanceKm = haversineDistanceKm(
      { latitude, longitude },
      { latitude: preset.latitude, longitude: preset.longitude },
    );
    if (distanceKm < bestDistance) {
      best = preset;
      bestDistance = distanceKm;
    }
  }

  return { preset: best, distanceKm: bestDistance };
}
