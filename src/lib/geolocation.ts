export const SAFEPATH_GEOLOCATION_OPTIONS: PositionOptions = {
  enableHighAccuracy: true,
  maximumAge: 5000,
  timeout: 15000
};

export const MAX_ACCEPTABLE_GPS_ACCURACY_M = 45;

/**
 * Anti-Jump filtr: pokud má nová souřadnice přesnost horší než 45 m
 * a již máme předchozí přesnější polohu, vzorek ignorujeme.
 */
export function shouldAcceptGpsSample(
  accuracy: number | null | undefined,
  hasPreviousAccurateSample: boolean
): boolean {
  if (typeof accuracy === 'number' && !Number.isNaN(accuracy) && accuracy > MAX_ACCEPTABLE_GPS_ACCURACY_M && hasPreviousAccurateSample) {
    return false;
  }
  return true;
}
