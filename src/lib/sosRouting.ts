import { SafeHavenPOI } from '../data/safe-havens-poi';
import { fetchOSRMRoute } from './routing';
import { SafetyFeature } from './opendata';

export interface ActiveSosRouteState {
  haven: SafeHavenPOI;
  distanceMeters: number;
  durationMinutes: number;
  coordinates: [number, number][];
  isCalculating: boolean;
}

/**
 * Spočítá nejkratší pěší únikovou trasu z výchozí polohy k nejbližšímu Safe Havenu.
 */
export async function computeEmergencySosRoute(params: {
  originLat: number;
  originLng: number;
  haven: SafeHavenPOI;
  safetyNodes?: SafetyFeature[];
  timeOfDay?: number;
  signal?: AbortSignal;
}): Promise<{
  coordinates: [number, number][];
  distanceMeters: number;
  durationMinutes: number;
}> {
  const { originLat, originLng, haven, safetyNodes = [], timeOfDay = new Date().getHours(), signal } = params;

  try {
    const res = await fetchOSRMRoute(
      originLat,
      originLng,
      haven.coords[0],
      haven.coords[1],
      safetyNodes,
      timeOfDay,
      ['parent'],
      'parent',
      signal
    );

    const best = res.fastestRoute || res.routeA;
    const coords = Array.isArray(best?.geometry) && best.geometry.length >= 2
      ? best.geometry
      : ([[originLat, originLng], [haven.coords[0], haven.coords[1]]] as [number, number][]);

    const distM = Math.max(
      10,
      Math.round(best?.totalDistance || (best?.distance ? best.distance * 1000 : 120))
    );
    const durMin = Math.max(1, best?.duration || Math.ceil(distM / 78));

    return {
      coordinates: coords,
      distanceMeters: distM,
      durationMinutes: durMin
    };
  } catch (err: any) {
    if (err?.name === 'AbortError' || signal?.aborted) {
      throw err;
    }
    // Nouzová záchytná přímka při výpadku routing serveru, aby SOS nikdy nenechalo dítě bez směru
    const latDiff = (haven.coords[0] - originLat) * 111320;
    const lngDiff = (haven.coords[1] - originLng) * 111320 * Math.cos((originLat * Math.PI) / 180);
    const directMeters = Math.max(10, Math.round(Math.hypot(latDiff, lngDiff)));
    return {
      coordinates: [
        [originLat, originLng],
        [haven.coords[0], haven.coords[1]]
      ],
      distanceMeters: directMeters,
      durationMinutes: Math.max(1, Math.ceil(directMeters / 75))
    };
  }
}
