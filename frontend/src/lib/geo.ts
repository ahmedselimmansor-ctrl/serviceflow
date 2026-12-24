import type { RequestLocation } from '../types';

const EARTH_RADIUS_KM = 6371;

export interface CoordinateLike {
  latitude: number;
  longitude: number;
}

function toRadians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

export function isValidCoordinate(lat: number, lng: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

/** Great-circle distance in kilometres; mirrors the backend's Haversine formula. */
export function haversineDistanceKm(from: CoordinateLike, to: CoordinateLike): number {
  const dLat = toRadians(to.latitude - from.latitude);
  const dLng = toRadians(to.longitude - from.longitude);
  const lat1 = toRadians(from.latitude);
  const lat2 = toRadians(to.latitude);

  const a =
    Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  const c = 2 * Math.asin(Math.sqrt(Math.min(1, Math.max(0, a))));
  return EARTH_RADIUS_KM * c;
}

export function formatDistance(km: number): string {
  if (!Number.isFinite(km)) return '—';
  if (km < 1) return `${Math.max(10, Math.round((km * 1000) / 10) * 10)} m`;
  return `${km.toFixed(km < 10 ? 2 : 1)} km`;
}

export function formatCoordinate(value: number): string {
  return value.toFixed(5);
}

export function formatCoordinates(location: Pick<RequestLocation, 'latitude' | 'longitude'>): string {
  return `${formatCoordinate(location.latitude)}, ${formatCoordinate(location.longitude)}`;
}

export function roundCoordinate(value: number, decimals = 6): number {
  return Number(value.toFixed(decimals));
}
