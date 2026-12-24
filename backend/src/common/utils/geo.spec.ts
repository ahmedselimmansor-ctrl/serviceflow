import { haversineDistanceKm, isValidLatitude, isValidLongitude, roundDistanceKm } from './geo';

describe('geo utilities', () => {
  it('returns zero for identical points', () => {
    expect(haversineDistanceKm({ latitude: 30.0444, longitude: 31.2357 }, { latitude: 30.0444, longitude: 31.2357 })).toBe(0);
  });

  it('computes a realistic distance between Cairo landmarks', () => {
    // Tahrir Square -> Cairo International Airport is roughly 18-19 km as the crow flies.
    const distance = haversineDistanceKm(
      { latitude: 30.0444, longitude: 31.2357 },
      { latitude: 30.1219, longitude: 31.4056 },
    );
    expect(distance).toBeGreaterThan(17);
    expect(distance).toBeLessThan(21);
  });

  it('is symmetric and rounds to two decimals', () => {
    const a = { latitude: 30.06, longitude: 31.22 };
    const b = { latitude: 29.96, longitude: 31.26 };
    expect(roundDistanceKm(haversineDistanceKm(a, b))).toBe(roundDistanceKm(haversineDistanceKm(b, a)));
    expect(haversineDistanceKm(a, b)).toBeCloseTo(11.77, 1);
  });

  it('validates coordinate ranges', () => {
    expect(isValidLatitude(90)).toBe(true);
    expect(isValidLatitude(90.001)).toBe(false);
    expect(isValidLatitude(Number.NaN)).toBe(false);
    expect(isValidLongitude(-180)).toBe(true);
    expect(isValidLongitude(180.1)).toBe(false);
  });
});
