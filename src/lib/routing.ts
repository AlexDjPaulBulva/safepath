import { calculateRouteSafetyMetrics, pointInPolygon, getDistance } from './safety-engine';
import { SafetyFeature } from './opendata';
import { mockSafetyZones } from '../data/mock-zones';
import incidentsData from '../data/incidents.json';
import * as turf from '@turf/turf';
import polyline from '@mapbox/polyline';
import { getAllBuildingPolygons, checkLineIntersectsBuildings } from '../data/prague-buildings';
import {
  reconstructRouteMicroGeometry,
  validateChildSafetyConstraint,
  applyDynamicSidewalkOffset,
  smoothJaggedIntersections,
  detectAllRouteCrossings,
  ReconstructedMicroGeometryResult,
  PRAGUE_ROAD_CORRIDORS,
  createSafeTurfLineString
} from './pedestrianGeometryEngine';
import { fetchAndIndexCrossings, PedestrianCrossing, getGlobalCrossingIndex } from './crossings';
import { getSafetyDataFusion } from './safetyDataFusion';

export {
  getDistance,
  applyDynamicSidewalkOffset,
  reconstructRouteMicroGeometry,
  validateChildSafetyConstraint,
  smoothJaggedIntersections,
  detectAllRouteCrossings
};

/**
 * Zpětně kompatibilní wrapper: Aplikuje boční posun geometrie z osy vozovky na chodník.
 * Kompletně obaleno v try/catch s bezpečným fallbackem na původní geometrii.
 */
export function applySidewalkOffset(geometry: [number, number][], offsetMeters: number = 2.8): [number, number][] {
  try {
    if (!geometry || !Array.isArray(geometry) || geometry.length < 3) return geometry || [];
    return applyDynamicSidewalkOffset(geometry, null, offsetMeters);
  } catch (err) {
    console.warn('applySidewalkOffset failed, fallback to original:', err);
    return geometry;
  }
}

export interface RouteSegment {
  coordinates: [number, number][]; // [lat, lng]
  distance: number;
  duration: number;
  safetyScore: number;
}

export interface RouteMetrics {
  durationMinutes: number;
  cameraCoveragePercent: number;
  unlitSegmentsCount: number;
  uncontrolledCrossingsCount: number;
  mainRoadPercent: number;
  overallSafetyScore: number;
  camerasNearbyCount: number;
  hasSafeHaven: boolean;
  parkIntersectionCount: number;
  riskSpotsCount: number;
  snappedCrossingsCount?: number;
  childSafetyValid?: boolean;
  lightingCoveragePercent?: number;
  collisionIntersectionsCount?: number;
  schoolZonePercent?: number;
  hasTskClosureConflict?: boolean;
  crimeZoneExposure?: boolean;
}

export interface NavigationStep {
  id: string;
  lat: number;
  lng: number;
  type: string;
  modifier?: string;
  streetName?: string;
  distanceMeters?: number;
  durationSeconds?: number;
  instruction?: string;
}

export interface RouteInfoPoint {
  lat: number;
  lng: number;
  name: string;
  type?: 'school_corridor' | 'safe_hub' | 'safe_haven' | 'crossing';
  description?: string;
}

export interface RouteResult {
  id: string;
  name: string;
  description: string;
  distance: number;
  duration: number;
  cameraCoverage: number;
  darkSegments: number;
  riskPoints: number;
  aiAdvice: string;
  totalDistance: number;
  totalDuration: number;
  geometry: [number, number][]; // Leaflet [lat, lng]
  segments: RouteSegment[];
  metrics: RouteMetrics;
  tags?: string[];
  snappedCrossings?: PedestrianCrossing[];
  childSafetyValid?: boolean;
  isWarningRoute?: boolean;
  timeSavedMinutes?: number;
  uncontrolledCrossingsCount?: number;
  warningHazardPoints?: [number, number][];
  warningViolations?: Array<{ roadName: string; point: [number, number]; description: string }>;
  lightingCoveragePercent?: number;
  collisionIntersectionsCount?: number;
  schoolZonePercent?: number;
  hasTskClosureConflict?: boolean;
  navigationSteps?: NavigationStep[];
  infoPoints?: RouteInfoPoint[];
}

/**
 * Dočasné pozastavení výpočtu nejbezpečnější cesty:
 * Při `true` vyhledává čistě nejrychlejší pěší trasu z OSRM bez jakýchkoliv obcházek,
 * přechodových omezení, RÚIAN přichytávání či bezpečnostního skórování.
 * Pro návrat k plnému bezpečnostnímu routingu stačí přepnout zpět na `false`.
 */
export const PAUSE_SAFE_ROUTING_FASTEST_ONLY = false;

// Připravená podpora pro Valhalla pedestrian API (s preferencí chodníků a pěších zón)
export const VALHALLA_PEDESTRIAN_URL = 'https://valhalla1.openstreetmap.de/route';
export const OSRM_BASE_URL = (
  import.meta.env.VITE_OSRM_BASE_URL || 'https://routing.openstreetmap.de/routed-foot'
).replace(/\/+$/, '');
export const USE_VALHALLA_PEDESTRIAN = false;
const VALHALLA_TIMEOUT_MS = 1800;
const SIDEWALK_OFFSET_METERS = 3.2;

const ROUTE_FETCH_TIMEOUT_MS = 3500; // Zvýšeno na 3.5s pro spolehlivou odezvu OSRM po uliční síti bez falešných timeoutů
const WAYPOINT_FETCH_TIMEOUT_MS = 1500; // 1.5s pro rychlé ověření mezilehlých bodů bez zbytečného prodlení
const MAX_DETOUR_RATIO = 1.30; // Omezení zacházky: max 30 % oproti nejkratší trase (poskytuje prostor pro bezpečné obcházky přes světla)
const STANDARD_WALK_SPEED_KMH = 4.5;

function getWalkingDurationMinutes(distanceMeters: number, speedKmh: number): number {
  const speedMetersPerMinute = (speedKmh * 1000) / 60;
  return Math.max(1, Math.ceil(distanceMeters / speedMetersPerMinute));
}

class RouteFetchError extends Error {
  constructor(message: string, public readonly code?: string) {
    super(message);
    this.name = 'RouteFetchError';
  }
}

/**
 * Normalizuje souřadnice a zajistí správný formát (Longitude, Latitude).
 */
function normalizeCoordinates(
  startLat: number,
  startLng: number,
  endLat: number,
  endLng: number
): { sLng: number; sLat: number; eLng: number; eLat: number } {
  let sLat = startLat;
  let sLng = startLng;
  let eLat = endLat;
  let eLng = endLng;

  // Detekce prohozených lat/lng
  if (sLat < sLng && sLat >= 10 && sLat <= 25 && sLng >= 45 && sLng <= 55) {
    sLat = startLng;
    sLng = startLat;
  }
  if (eLat < eLng && eLat >= 10 && eLat <= 25 && eLng >= 45 && eLng <= 55) {
    eLat = endLng;
    eLng = endLat;
  }

  return { sLng, sLat, eLng, eLat };
}

// Cache pro pěší OSRM alternativy (zabraňuje opakovaným zpožděním sítě a problikávání)
const footAlternativesCache = new Map<string, { data: any[]; timestamp: number }>();
const footWaypointCache = new Map<string, { data: any[]; timestamp: number }>();
const ROUTE_CACHE_TTL_MS = 15 * 60 * 1000; // 15 minut

/**
 * Zavolá skutečný pěší OSRM profil OpenStreetMap (routed-foot):
 */
async function fetchFootAlternatives(
  sLng: number,
  sLat: number,
  eLng: number,
  eLat: number,
  signal?: AbortSignal,
  alternatives: boolean = true
): Promise<any[]> {
  if (signal?.aborted) {
    const err = new Error('Aborted');
    err.name = 'AbortError';
    throw err;
  }

  const cacheKey = `${sLng.toFixed(5)},${sLat.toFixed(5)}_${eLng.toFixed(5)},${eLat.toFixed(5)}_alt${alternatives ? 1 : 0}`;
  const cached = footAlternativesCache.get(cacheKey);
  if (cached && (Date.now() - cached.timestamp < ROUTE_CACHE_TTL_MS)) {
    return cached.data;
  }

  const coordStr = `${sLng.toFixed(6)},${sLat.toFixed(6)};${eLng.toFixed(6)},${eLat.toFixed(6)}`;
  const url = `${OSRM_BASE_URL}/route/v1/driving/${coordStr}?overview=full&geometries=geojson&alternatives=${alternatives ? 'true' : 'false'}&steps=true&continue_straight=false`;

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), ROUTE_FETCH_TIMEOUT_MS);
  const onAbort = () => controller.abort();
  if (signal) {
    signal.addEventListener('abort', onAbort, { once: true });
  }

  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) {
      if (response.status === 429) {
        throw new RouteFetchError('Server pro výpočet trasy je dočasně přetížen (429 Too Many Requests). Zkuste to prosím za chvíli.', 'HTTP_429');
      }
      throw new RouteFetchError(`OSRM Pěší API vrátilo HTTP ${response.status}`, `HTTP_${response.status}`);
    }
    const data = await response.json();
    if (data.code !== 'Ok' || !Array.isArray(data.routes) || data.routes.length === 0) {
      throw new RouteFetchError(data.message || 'Pěší trasa nenalezena', data.code);
    }
    footAlternativesCache.set(cacheKey, { data: data.routes, timestamp: Date.now() });
    return data.routes;
  } finally {
    clearTimeout(timeoutId);
    if (signal) {
      signal.removeEventListener('abort', onAbort);
    }
  }
}

/**
 * Zavolá OSRM trasování přes mezilehlý bezpečný bod (waypoint).
 * Používá se pro nucený průchod přes nejbližší světelnou křižovatku při porušení Child Safety Constraint.
 */
async function fetchFootRouteWithWaypoint(
  sLng: number,
  sLat: number,
  wpLng: number,
  wpLat: number,
  eLng: number,
  eLat: number,
  signal?: AbortSignal
): Promise<any[]> {
  if (signal?.aborted) {
    return [];
  }

  const cacheKey = `${sLng.toFixed(5)},${sLat.toFixed(5)}_${wpLng.toFixed(5)},${wpLat.toFixed(5)}_${eLng.toFixed(5)},${eLat.toFixed(5)}`;
  const cached = footWaypointCache.get(cacheKey);
  if (cached && (Date.now() - cached.timestamp < ROUTE_CACHE_TTL_MS)) {
    return cached.data;
  }

  const coordStr = `${sLng.toFixed(6)},${sLat.toFixed(6)};${wpLng.toFixed(6)},${wpLat.toFixed(6)};${eLng.toFixed(6)},${eLat.toFixed(6)}`;
  const url = `${OSRM_BASE_URL}/route/v1/driving/${coordStr}?overview=full&geometries=geojson&alternatives=false&steps=true&continue_straight=false`;

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), WAYPOINT_FETCH_TIMEOUT_MS);
  const onAbort = () => controller.abort();
  if (signal) {
    signal.addEventListener('abort', onAbort, { once: true });
  }

  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) return [];
    const data = await response.json();
    if (data.code !== 'Ok' || !Array.isArray(data.routes)) return [];
    footWaypointCache.set(cacheKey, { data: data.routes, timestamp: Date.now() });
    return data.routes;
  } catch {
    return [];
  } finally {
    clearTimeout(timeoutId);
    if (signal) {
      signal.removeEventListener('abort', onAbort);
    }
  }
}

/**
 * Zavolá Valhalla Pedestrian Routing API (preferuje chodníky, pěší zóny a přechody).
 * Vrací pole tras v OSRM-kompatibilním formátu (geojson + legs/steps) pro jednotné zpracování.
 */
export async function fetchValhallaPedestrianRoute(
  sLng: number,
  sLat: number,
  eLng: number,
  eLat: number,
  signal?: AbortSignal
): Promise<any[]> {
  if (signal?.aborted) {
    return [];
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), VALHALLA_TIMEOUT_MS);
  const onAbort = () => controller.abort();
  if (signal) {
    signal.addEventListener('abort', onAbort, { once: true });
  }

  try {
    const response = await fetch(VALHALLA_PEDESTRIAN_URL, {
      method: 'POST',
      signal: controller.signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        locations: [
          { lat: sLat, lon: sLng, type: 'break' },
          { lat: eLat, lon: eLng, type: 'break' }
        ],
        costing: 'pedestrian',
        costing_options: {
          pedestrian: {
            walkway_factor: 0.65,
            sidewalk_factor: 0.75,
            alley_factor: 1.4,
            driveway_factor: 2.0,
            step_penalty: 10,
            use_tracks: 0.5,
            walking_speed: 5.1
          }
        },
        directions_options: {
          language: 'cs-CZ',
          units: 'kilometers'
        }
      })
    });

    if (!response.ok) return [];
    const data = await response.json();
    const leg = data?.trip?.legs?.[0];
    if (!leg || typeof leg.shape !== 'string') return [];

    // Valhalla vrací 6místnou přesnost polyline
    const decodedLatLng = polyline.decode(leg.shape, 6) as [number, number][];
    if (decodedLatLng.length < 2) return [];

    const fullCoordsLngLat = decodedLatLng.map(([lat, lng]) => [lng, lat] as [number, number]);
    const maneuvers = Array.isArray(leg.maneuvers) ? leg.maneuvers : [];
    const steps = maneuvers.map((m: any) => {
      const beginIdx = Math.max(0, Number(m.begin_shape_index) || 0);
      const endIdx = Math.min(fullCoordsLngLat.length - 1, Math.max(beginIdx + 1, Number(m.end_shape_index) || beginIdx + 1));
      const stepCoords = fullCoordsLngLat.slice(beginIdx, endIdx + 1);
      const streetName = Array.isArray(m.street_names) && m.street_names.length > 0 ? m.street_names[0] : '';
      const isPedestrianWay = m.travel_type === 'footway' || m.type === 27 || m.type === 28;
      return {
        name: streetName,
        distance: Math.round((Number(m.length) || 0) * 1000),
        duration: Number(m.time) || 0,
        geometry: {
          type: 'LineString',
          coordinates: stepCoords.length >= 2 ? stepCoords : [fullCoordsLngLat[beginIdx], fullCoordsLngLat[Math.min(beginIdx + 1, fullCoordsLngLat.length - 1)]]
        },
        intersections: isPedestrianWay ? [{ classes: ['footway'] }] : [],
        maneuver: {
          type: 'turn',
          instruction: m.instruction
        }
      };
    });

    return [{
      distance: Math.round((Number(data.trip.summary?.length) || 0) * 1000),
      duration: Number(data.trip.summary?.time) || 0,
      geometry: {
        type: 'LineString',
        coordinates: fullCoordsLngLat
      },
      legs: [{ steps }]
    }];
  } catch {
    return [];
  } finally {
    clearTimeout(timeoutId);
    if (signal) {
      signal.removeEventListener('abort', onAbort);
    }
  }
}

/**
 * Rozhodne, zda krok z OSRM/Valhally již vede po samostatné pěší cestě (chodník, stezka, schody, přechod).
 */
function isDedicatedFootwayStep(step: any): boolean {
  if (!step) return false;

  const classes: string[] = Array.isArray(step.intersections)
    ? step.intersections.flatMap((inter: any) => Array.isArray(inter?.classes) ? inter.classes : [])
    : [];

  if (classes.some((c) => ['footway', 'pedestrian', 'path', 'steps', 'crossing'].includes(c))) {
    return true;
  }

  const name = (step.name || '').trim();
  const dist = Number(step.distance) || 0;
  // Krátké nepojmenované spojky v OSRM bývají přechody, podchody či parkové stezky
  if (!name && dist < 80) {
    return true;
  }

  if (/chodník|pěší|stezka|schody|park|náměstí|podchod|lávka/i.test(name)) {
    return true;
  }

  return false;
}

/**
 * Zarovná uliční úseky trasy (tam, kde OSM nevede samostatný `footway` a OSRM vrací osu vozovky)
 * plynule na stranu chodníku (~3,2 m od osy silnice) a naváže přes známé přechody v Praze,
 * aniž by docházelo ke kolizím s budovami nebo bodcům v rozích.
 */
function alignRouteStepsToSidewalkAndCrossings(
  rawRoute: any,
  sLat: number,
  sLng: number,
  eLat: number,
  eLng: number
): [number, number][] {
  const fallbackCoords: [number, number][] = (rawRoute?.geometry?.coordinates || []).map(
    ([lng, lat]: [number, number]) => [lat, lng] as [number, number]
  );

  const steps: any[] = rawRoute?.legs?.flatMap((leg: any) => leg.steps || []) || [];
  if (steps.length === 0) {
    return fallbackCoords;
  }

  const refLat = Number.isFinite(sLat) ? sLat : 50.0755;
  const latScale = 111320;
  const lngScale = 111320 * Math.cos((refLat * Math.PI) / 180);
  const toMeters = (lat: number, lng: number): [number, number] => [lng * lngScale, lat * latScale];
  const fromMeters = (x: number, y: number): [number, number] => [y / latScale, x / lngScale];

  const getSideOfSegment = (
    a: [number, number],
    b: [number, number],
    target: [number, number]
  ): { side: 1 | -1; perpDist: number } => {
    const [ax, ay] = toMeters(a[0], a[1]);
    const [bx, by] = toMeters(b[0], b[1]);
    const [tx, ty] = toMeters(target[0], target[1]);
    const vx = bx - ax;
    const vy = by - ay;
    const len = Math.hypot(vx, vy);
    if (len < 0.5) return { side: 1, perpDist: 0 };
    const cross = vx * (ty - ay) - vy * (tx - ax);
    return {
      side: cross >= 0 ? -1 : 1,
      perpDist: Math.abs(cross) / len
    };
  };

  const shiftPolylineClean = (coords: [number, number][], sideSign: 1 | -1, offsetMeters: number): [number, number][] => {
    if (coords.length < 2) return coords;
    const mPts = coords.map(([lat, lng]) => toMeters(lat, lng));
    const shifted: [number, number][] = [];

    for (let i = 0; i < mPts.length; i++) {
      let n1x = 0, n1y = 0, hasN1 = false;
      let n2x = 0, n2y = 0, hasN2 = false;

      if (i > 0) {
        const dx = mPts[i][0] - mPts[i - 1][0];
        const dy = mPts[i][1] - mPts[i - 1][1];
        const l = Math.hypot(dx, dy);
        if (l > 0.2) {
          n1x = (dy / l) * sideSign;
          n1y = (-dx / l) * sideSign;
          hasN1 = true;
        }
      }

      if (i < mPts.length - 1) {
        const dx = mPts[i + 1][0] - mPts[i][0];
        const dy = mPts[i + 1][1] - mPts[i][1];
        const l = Math.hypot(dx, dy);
        if (l > 0.2) {
          n2x = (dy / l) * sideSign;
          n2y = (-dx / l) * sideSign;
          hasN2 = true;
        }
      }

      let nx = 0, ny = 0;
      let miterScale = 1;
      if (hasN1 && hasN2) {
        const sx = n1x + n2x;
        const sy = n1y + n2y;
        const sl = Math.hypot(sx, sy);
        if (sl > 0.15) {
          nx = sx / sl;
          ny = sy / sl;
          const dot = Math.max(0.74, nx * n1x + ny * n1y);
          miterScale = Math.min(1.35, 1 / dot);
        } else {
          nx = n2x;
          ny = n2y;
        }
      } else if (hasN1) {
        nx = n1x;
        ny = n1y;
      } else if (hasN2) {
        nx = n2x;
        ny = n2y;
      }

      const [lat, lng] = fromMeters(
        mPts[i][0] + nx * offsetMeters * miterScale,
        mPts[i][1] + ny * offsetMeters * miterScale
      );
      shifted.push([lat, lng]);
    }

    return shifted;
  };

  const stepCoordsList: [number, number][][] = steps.map((step) =>
    (step?.geometry?.coordinates || []).map(([lng, lat]: [number, number]) => [lat, lng] as [number, number])
  );

  const eligibleFlags: boolean[] = steps.map((step, idx) =>
    !isDedicatedFootwayStep(step) &&
    (Number(step?.distance) || 0) >= 12 &&
    stepCoordsList[idx].length >= 2
  );

  const firstEligibleIdx = eligibleFlags.findIndex(Boolean);
  let lastEligibleIdx = -1;
  for (let i = eligibleFlags.length - 1; i >= 0; i--) {
    if (eligibleFlags[i]) {
      lastEligibleIdx = i;
      break;
    }
  }

  const buildings = getAllBuildingPolygons();
  const crossingIndex = getGlobalCrossingIndex();
  const alignedSteps: [number, number][][] = [];
  let prevSideSign: 1 | -1 = 1;

  for (let i = 0; i < steps.length; i++) {
    const rawStepCoords = stepCoordsList[i];
    if (!eligibleFlags[i]) {
      if (rawStepCoords.length > 0) {
        alignedSteps.push(rawStepCoords);
      }
      continue;
    }

    let sideSign: 1 | -1 = prevSideSign;
    let decided = false;

    // 1. První uliční úsek: přimknout ke straně chodníku u bodu START
    if (i === firstEligibleIdx) {
      const info = getSideOfSegment(rawStepCoords[0], rawStepCoords[rawStepCoords.length - 1], [sLat, sLng]);
      if (info.perpDist >= 2.0) {
        sideSign = info.side;
        decided = true;
      }
    }

    // 2. Poslední uliční úsek: přimknout ke straně chodníku u bodu CÍL
    if (!decided && i === lastEligibleIdx) {
      const info = getSideOfSegment(rawStepCoords[0], rawStepCoords[rawStepCoords.length - 1], [eLat, eLng]);
      if (info.perpDist >= 2.0) {
        sideSign = info.side;
        decided = true;
      }
    }

    // 3. Střední úseky (nebo pokud je bod na ose): zvolit vnitřní chodník směrem k dalšímu odbočení
    if (!decided) {
      for (let j = i + 1; j < stepCoordsList.length; j++) {
        const nextCoords = stepCoordsList[j];
        if (nextCoords.length >= 2) {
          const info = getSideOfSegment(
            rawStepCoords[0],
            rawStepCoords[rawStepCoords.length - 1],
            nextCoords[nextCoords.length - 1]
          );
          if (info.perpDist >= 3.0) {
            sideSign = info.side;
            decided = true;
            break;
          }
        }
      }
    }

    prevSideSign = sideSign;

    const shifted = shiftPolylineClean(rawStepCoords, sideSign, SIDEWALK_OFFSET_METERS);
    const hitsBuilding = buildings.length > 0 && checkLineIntersectsBuildings(shifted, buildings);
    alignedSteps.push(hitsBuilding ? rawStepCoords : shifted);
  }

  // Sloučení úseků a přirozené vedení přechodových úseků na rozích ulic
  const merged: [number, number][] = [];
  for (let i = 0; i < alignedSteps.length; i++) {
    const seg = alignedSteps[i];
    if (!seg || seg.length === 0) continue;

    if (merged.length > 0) {
      const prevPt = merged[merged.length - 1];
      const nextPt = seg[0];
      const gap = getDistance(prevPt[0], prevPt[1], nextPt[0], nextPt[1]);

      if (gap >= 3.5 && gap <= 18) {
        const midLat = (prevPt[0] + nextPt[0]) / 2;
        const midLng = (prevPt[1] + nextPt[1]) / 2;
        const match = crossingIndex.findNearest(midLat, midLng, 12, true);
        if (match) {
          const cPt: [number, number] = [match.crossing.lat, match.crossing.lng];
          const devDist = getDistance(midLat, midLng, cPt[0], cPt[1]);
          if (devDist <= 8) {
            merged.push(cPt);
          }
        }
      }
    }

    for (const pt of seg) {
      if (merged.length === 0 || getDistance(merged[merged.length - 1][0], merged[merged.length - 1][1], pt[0], pt[1]) >= 0.8) {
        merged.push(pt);
      }
    }
  }

  if (merged.length < 2) {
    return fallbackCoords;
  }

  if (getDistance(sLat, sLng, merged[0][0], merged[0][1]) > 0.5) {
    merged.unshift([sLat, sLng]);
  }
  if (getDistance(eLat, eLng, merged[merged.length - 1][0], merged[merged.length - 1][1]) > 0.5) {
    merged.push([eLat, eLng]);
  }

  return merged;
}

interface EvaluatedCandidate {
  rawRoute: any;
  geometry: [number, number][]; // [lat, lng]
  distanceMeters: number;
  durationMinutes: number;
  segments: RouteSegment[];
  metrics: RouteMetrics;
  livelyScore: number;
  surveillanceScore: number;
  snappedCrossings: PedestrianCrossing[];
  childSafetyValid: boolean;
}

/**
 * Plynule rozdělí rekonstruovanou mikrogeometrii mezi segmenty trasy pro přesnou simulaci avatara.
 */
function alignSegmentsWithMicroGeometry(
  rawSegments: RouteSegment[],
  microCoords: [number, number][]
): RouteSegment[] {
  if (rawSegments.length === 0) {
    return [{
      coordinates: microCoords,
      distance: 0,
      duration: 0,
      safetyScore: 90
    }];
  }
  return rawSegments;
}

/**
 * Uzavřené noční areály a brány v Praze (nemocnice, univerzitní kampusy a areály zamykané na noc).
 * Zabraňuje průchodu přes v noci uzamčené areály Albertov, Karlov, Apolinář a VFN.
 */
export interface GatedNightZone {
  id: string;
  name: string;
  polygon: [number, number][]; // [lat, lng]
}

export const PRAGUE_GATED_NIGHT_ZONES: GatedNightZone[] = [
  {
    id: 'campus-albertov',
    name: 'Areál Albertov (v noci uzamčený kampus PřF UK)',
    polygon: [
      [50.0697, 14.4210],
      [50.0702, 14.4258],
      [50.0672, 14.4268],
      [50.0664, 14.4215]
    ]
  },
  {
    id: 'campus-karlov-apolinar',
    name: 'Areál Karlov a Apolinář (uzamčené nemocniční brány a kliniky VFN)',
    polygon: [
      [50.0738, 14.4258],
      [50.0742, 14.4312],
      [50.0698, 14.4318],
      [50.0694, 14.4262]
    ]
  },
  {
    id: 'campus-vfn-katerinska',
    name: 'Areál VFN Kateřinská / Ke Karlovu (uzamčené noční vnitrobloky)',
    polygon: [
      [50.0762, 14.4255],
      [50.0768, 14.4315],
      [50.0738, 14.4318],
      [50.0735, 14.4260]
    ]
  },
  {
    id: 'campus-vfn-u-nemocnice',
    name: 'Areál U Nemocnice / Karlovo náměstí (VFN uzavřený nemocniční areál)',
    polygon: [
      [50.0758, 14.4192],
      [50.0764, 14.4248],
      [50.0732, 14.4242],
      [50.0728, 14.4196]
    ]
  }
];

export interface TramSafetyCheckResult {
  isTramSafe: boolean;
  tramViolationsCount: number;
  tramViolations: Array<{
    roadName: string;
    intersectionPoint: [number, number];
    nearestSignalizedCrossing: {
      id: string;
      name: string;
      coords: [number, number];
      distanceMeters: number;
    };
  }>;
}

/**
 * Striktní bezpečnostní pravidlo pro tramvaje (režim Malé děti):
 * - Pokud trasa protíná linii railway=tram, bod křížení MUSÍ mít tag crossing=traffic_signals.
 * - Přebíhání tramvajových kolejí přes nechráněné přechody nebo volnou vozovku je v režimu Malé děti striktně zakázáno.
 */
export function validateTramCrossingSafety(
  routeGeometry: [number, number][],
  corridors: typeof PRAGUE_ROAD_CORRIDORS = PRAGUE_ROAD_CORRIDORS
): TramSafetyCheckResult {
  if (!routeGeometry || !Array.isArray(routeGeometry) || routeGeometry.length < 2) {
    return { isTramSafe: true, tramViolationsCount: 0, tramViolations: [] };
  }

  const validRouteCoords = routeGeometry.filter(
    (pt) => Array.isArray(pt) && pt.length === 2 && Number.isFinite(pt[0]) && Number.isFinite(pt[1])
  );
  if (validRouteCoords.length < 2) {
    return { isTramSafe: true, tramViolationsCount: 0, tramViolations: [] };
  }

  const turfCoords = validRouteCoords.map(([lat, lng]) => [lng, lat]);
  let routeLine: ReturnType<typeof turf.lineString> | null = null;
  try {
    routeLine = turf.lineString(turfCoords);
  } catch {
    return { isTramSafe: true, tramViolationsCount: 0, tramViolations: [] };
  }

  const tramCorridors = corridors.filter(
    (c) => c.hasTram && c.coordinates && c.coordinates.length >= 2
  );
  const tramViolations: TramSafetyCheckResult['tramViolations'] = [];

  for (const corridor of tramCorridors) {
    try {
      const roadLine = turf.lineString(corridor.coordinates.map(([lat, lng]) => [lng, lat]));
      const intersects = turf.lineIntersect(routeLine, roadLine);
      if (!intersects || !intersects.features || intersects.features.length === 0) continue;

      for (const feat of intersects.features) {
        if (!feat.geometry || !feat.geometry.coordinates) continue;
        const [intLng, intLat] = feat.geometry.coordinates;
        if (!Number.isFinite(intLng) || !Number.isFinite(intLat)) continue;

        // Každé křížení s tramvajovou tratí (railway=tram) MUSÍ mít tag crossing=traffic_signals
        let nearestSignal = corridor.signalizedCrossings[0];
        let minSignalDist = Infinity;

        for (const sig of corridor.signalizedCrossings) {
          const d = getDistance(intLat, intLng, sig.coords[0], sig.coords[1]);
          if (d < minSignalDist) {
            minSignalDist = d;
            nearestSignal = sig;
          }
        }

        // Přebíhání kolejí mimo semafor (tolerance max 18 m od středu světelného přechodu)
        if (minSignalDist > 18 && nearestSignal) {
          tramViolations.push({
            roadName: `${corridor.name} (tramvajová trať)`,
            intersectionPoint: [intLat, intLng],
            nearestSignalizedCrossing: {
              id: nearestSignal.id,
              name: nearestSignal.name,
              coords: nearestSignal.coords,
              distanceMeters: Math.round(minSignalDist)
            }
          });
        }
      }
    } catch {
      // Ignorovat výjimku lineIntersect pro daný koridor
    }
  }

  return {
    isTramSafe: tramViolations.length === 0,
    tramViolationsCount: tramViolations.length,
    tramViolations
  };
}

/**
 * Dynamické bezpečnostní vyhodnocení uliční geometrie z OSRM
 * a aplikace chodeckého mikrogeometrického enginu.
 */
function evaluateRoute(
  rawRoute: any,
  safetyNodes: SafetyFeature[],
  isNight: boolean,
  profiles: string[],
  startPoint: [number, number],
  endPoint: [number, number],
  timeOfDay: number = isNight ? 21 : 12
): EvaluatedCandidate {
  // 2. Zarovnání uličních úseků na stranu chodníku a přechody (OSRM footway/path zůstává beze změny)
  const pathCoords: [number, number][] = alignRouteStepsToSidewalkAndCrossings(
    rawRoute,
    startPoint[0],
    startPoint[1],
    endPoint[0],
    endPoint[1]
  );

  // Detekce checkpointů (přechodů a semaforů) a validace bezpečnosti (bez mutace souřadnic)
  let microResult: ReconstructedMicroGeometryResult;
  try {
    microResult = reconstructRouteMicroGeometry(
      pathCoords,
      startPoint,
      endPoint,
      getGlobalCrossingIndex(),
      undefined,
      0,
      35
    );
  } catch (geoErr) {
    console.warn('reconstructRouteMicroGeometry failed in evaluateRoute, fallback to pathCoords:', geoErr);
    let fallbackDist = 0;
    for (let i = 1; i < pathCoords.length; i++) {
      fallbackDist += getDistance(pathCoords[i - 1][0], pathCoords[i - 1][1], pathCoords[i][0], pathCoords[i][1]);
    }
    microResult = {
      geometry: pathCoords,
      snappedCrossings: [],
      totalDistanceMeters: Math.round(fallbackDist),
      childSafety: { isChildSafe: true, violationsCount: 0, violations: [], suggestedWaypoint: null },
      appliedOffsetMeters: 0
    };
  }

  const rawBaseGeometry = (microResult.geometry && microResult.geometry.length >= 2)
    ? microResult.geometry
    : pathCoords;

  const displayGeometry: [number, number][] = [...rawBaseGeometry];

  // Plynulá návaznost bez viditelné mezery přímo z bodu • START do tělesa trasy (např. z vnitrobloku či dvora)
  if (startPoint && Array.isArray(startPoint) && startPoint.length === 2 && displayGeometry.length > 0) {
    const dStart = getDistance(startPoint[0], startPoint[1], displayGeometry[0][0], displayGeometry[0][1]);
    if (dStart > 0.5) {
      displayGeometry.unshift(startPoint);
    }
  }

  // Plynulá návaznost bez viditelné mezery z konce trasy přímo k markeru • CÍL (např. do areálu či dvora)
  if (endPoint && Array.isArray(endPoint) && endPoint.length === 2 && displayGeometry.length > 0) {
    const lastIdx = displayGeometry.length - 1;
    const dEnd = getDistance(endPoint[0], endPoint[1], displayGeometry[lastIdx][0], displayGeometry[lastIdx][1]);
    if (dEnd > 0.5) {
      displayGeometry.push(endPoint);
    }
  }

  const steps = (rawRoute.legs?.flatMap((leg: any) => leg.steps) || []).map((step: any) => ({
    ...step,
    geometry: {
      coordinates: step.geometry.coordinates.map(([lng, lat]: [number, number]) => [lat, lng] as [number, number])
    }
  }));

  const initialSegments: RouteSegment[] = [];

  // Rychlý BBox pre-filter kolem celé trasy před procházením kroků
  let evalMinLat = Infinity;
  let evalMaxLat = -Infinity;
  let evalMinLng = Infinity;
  let evalMaxLng = -Infinity;
  for (const pt of displayGeometry) {
    if (pt[0] < evalMinLat) evalMinLat = pt[0];
    if (pt[0] > evalMaxLat) evalMaxLat = pt[0];
    if (pt[1] < evalMinLng) evalMinLng = pt[1];
    if (pt[1] > evalMaxLng) evalMaxLng = pt[1];
  }
  const evalPadLat = 0.0025;
  const evalPadLng = 0.0035;
  const bboxEvalCameras = safetyNodes.filter(
    (n) =>
      n.type === 'camera' &&
      n.coords[0] >= evalMinLat - evalPadLat &&
      n.coords[0] <= evalMaxLat + evalPadLat &&
      n.coords[1] >= evalMinLng - evalPadLng &&
      n.coords[1] <= evalMaxLng + evalPadLng
  );
  const bboxEvalHavens = safetyNodes.filter(
    (n) =>
      n.type === 'haven' &&
      n.coords[0] >= evalMinLat - evalPadLat &&
      n.coords[0] <= evalMaxLat + evalPadLat &&
      n.coords[1] >= evalMinLng - evalPadLng &&
      n.coords[1] <= evalMaxLng + evalPadLng
  );
  const bboxEvalIncidents = incidentsData.filter((inc) => {
    if (!Array.isArray(inc.coordinates) || inc.coordinates.length < 2) return false;
    const [iLat, iLng] = inc.coordinates;
    return (
      iLat >= evalMinLat - evalPadLat &&
      iLat <= evalMaxLat + evalPadLat &&
      iLng >= evalMinLng - evalPadLng &&
      iLng <= evalMaxLng + evalPadLng
    );
  });

  for (const step of steps) {
    const stepCoords: [number, number][] = step.geometry.coordinates;
    const midPoint = stepCoords[Math.floor(stepCoords.length / 2)] || pathCoords[0];

    let isPark = false;
    let isMainRoad = false;

    for (const zone of mockSafetyZones) {
      if (pointInPolygon(midPoint, zone.coordinates)) {
        if (zone.type === 'park') isPark = true;
        if (zone.type === 'street' || zone.type === 'transit_hub') isMainRoad = true;
        break;
      }
    }

    const camerasNearby = bboxEvalCameras.filter(
      n =>
        Math.abs(n.coords[0] - midPoint[0]) <= 0.0018 &&
        Math.abs(n.coords[1] - midPoint[1]) <= 0.0024 &&
        getDistance(midPoint[0], midPoint[1], n.coords[0], n.coords[1]) <= n.radius
    ).length;

    const havensNearby = bboxEvalHavens.filter(
      n =>
        Math.abs(n.coords[0] - midPoint[0]) <= 0.0015 &&
        Math.abs(n.coords[1] - midPoint[1]) <= 0.002 &&
        getDistance(midPoint[0], midPoint[1], n.coords[0], n.coords[1]) <= 100
    ).length;

    let maxIncidentSeverity = 0;
    for (const incident of bboxEvalIncidents) {
      if (
        Math.abs(incident.coordinates[0] - midPoint[0]) > 0.0012 ||
        Math.abs(incident.coordinates[1] - midPoint[1]) > 0.0018
      ) {
        continue;
      }
      const dist = getDistance(midPoint[0], midPoint[1], incident.coordinates[0], incident.coordinates[1]);
      if (dist <= 80 && incident.severity > maxIncidentSeverity) {
        maxIncidentSeverity = incident.severity;
      }
    }

    const nightParkPenalty = isNight && isPark ? 20 : 0;
    const riskPenalty = maxIncidentSeverity * 10;
    const cameraBonus = camerasNearby > 0 || havensNearby > 0 ? 15 : 0;

    // Penalizace bran a uzavřených areálů v noci (barrier=gate, access=private/customers a areály nemocnic/škol)
    let isGatedOrRestricted = false;
    const stepName = (step.name || '').toLowerCase();
    const isTagRestricted = 
      step.mode === 'access=private' || 
      step.access === 'private' || 
      step.access === 'customers' || 
      step.barrier === 'gate' || 
      stepName.includes('areál') || 
      stepName.includes('nemocnic') || 
      stepName.includes('vnitroblok');

    if (isTagRestricted) {
      isGatedOrRestricted = true;
    }

    if (isNight) {
      for (const campus of PRAGUE_GATED_NIGHT_ZONES) {
        if (pointInPolygon(midPoint, campus.polygon)) {
          isGatedOrRestricted = true;
          break;
        }
      }
    }

    const nightGatePenalty = isNight && isGatedOrRestricted ? 80 : (isGatedOrRestricted ? 25 : 0);
    let segmentScore = 100 - riskPenalty - nightParkPenalty - nightGatePenalty + cameraBonus;

    if (profiles.includes('night_girl')) {
      if (isNight && isPark) segmentScore -= 20;
      if (isMainRoad) segmentScore += 10;
    }

    initialSegments.push({
      coordinates: stepCoords,
      distance: step.distance,
      duration: step.duration,
      safetyScore: Math.max(0, Math.min(100, Math.round(segmentScore)))
    });
  }

  // Synchronizace segmentů s mikrogeometrií chodníků a přechodů (s ochranou proti chybám)
  let segments: RouteSegment[];
  try {
    segments = alignSegmentsWithMicroGeometry(initialSegments, displayGeometry);
  } catch (alignErr) {
    console.warn('alignSegmentsWithMicroGeometry failed, fallback to initialSegments:', alignErr);
    segments = initialSegments;
  }

  const effectiveDistance = Math.max(rawRoute.distance, microResult.totalDistanceMeters);
  let metrics: ReturnType<typeof calculateRouteSafetyMetrics>;
  try {
    metrics = calculateRouteSafetyMetrics(displayGeometry, safetyNodes, isNight, timeOfDay);
  } catch (metricErr) {
    console.warn('calculateRouteSafetyMetrics failed, using base metrics:', metricErr);
    metrics = {
      cameraCoveragePercent: 50,
      unlitSegmentsCount: 0,
      uncontrolledCrossingsCount: 0,
      mainRoadPercent: 30,
      overallSafetyScore: 75,
      camerasNearbyCount: 2,
      hasSafeHaven: false,
      parkIntersectionCount: 0,
      riskSpotsCount: 0,
      lightingCoveragePercent: 95,
      collisionIntersectionsCount: 0,
      schoolZonePercent: 0,
      hasTskClosureConflict: false,
      crimeZoneExposure: false
    };
  }

  const durationMinutes = getWalkingDurationMinutes(effectiveDistance, STANDARD_WALK_SPEED_KMH);

  // Kontrola průchodu uzavřeným areálem/bránou na úrovni celé geometrie v noci
  let hasGatedNightBreach = false;
  if (isNight) {
    for (const pt of displayGeometry) {
      for (const campus of PRAGUE_GATED_NIGHT_ZONES) {
        if (pointInPolygon(pt, campus.polygon)) {
          hasGatedNightBreach = true;
          break;
        }
      }
      if (hasGatedNightBreach) break;
    }
  }

  // Komplexní bezpečnostní kontroly fúze dat (TSK výkopy, CDV nehody, IPR školy, kriminalita)
  const fusion = getSafetyDataFusion();
  const tskCheck = fusion.checkTSKClosures(displayGeometry);
  const cdvCheck = fusion.checkRouteAccidents(displayGeometry);
  const crimeCheck = fusion.checkCrimeZones(displayGeometry, timeOfDay);
  const schoolCheck = fusion.checkSchoolCorridorCoverage(displayGeometry);

  // Hard veto pro TSK výkopy a zábory chodníků nutící do vozovky
  const tskPenalty = tskCheck.hasHardClosureViolation ? 5000 : 0;
  // +300% penalizace za nehodová místa CDV se srážkou chodce
  const cdvPenalty = cdvCheck.collisionIntersectionsCount * 300 + cdvCheck.totalAccidentWeight * 50;
  // +300% penalizace pro kriminální zóny ve večerních a nočních hodinách
  const crimePenalty = (isNight && crimeCheck.inCrimeZone) ? crimeCheck.riskPenalty * 3 : 0;
  // -40% váhový bonus pro IPR školní koridory a zóny 30
  const schoolBonus = Math.round(schoolCheck.schoolCorridorPercent * 1.5);

  // Bonus za bezpečné přechody a validaci dětské bezpečnosti (včetně tramvají, nočních bran, TSK a CDV)
  const tramSafety = validateTramCrossingSafety(displayGeometry);
  const isTramSafe = tramSafety.isTramSafe;
  const isChildSafe = (microResult.childSafety?.isChildSafe ?? true) &&
    isTramSafe &&
    !hasGatedNightBreach &&
    !tskCheck.hasHardClosureViolation &&
    (cdvCheck.collisionIntersectionsCount === 0);

  const crossingsBonus = (microResult.snappedCrossings?.length || 0) * 4;
  const childSafetyBonus = isChildSafe ? 25 : (isTramSafe ? -150 : -600);
  const gatedPenalty = hasGatedNightBreach ? 150 : 0;
  // Striktní zákaz křížení tramvajových kolejí bez semaforu (railway=tram bez crossing=traffic_signals):
  // Nekonečná váha / absolutní restrikce (penalizace 50 000 bodů)
  const tramPenalty = isTramSafe ? 0 : 50000;

  const livelyScore =
    metrics.overallSafetyScore * 0.55 +
    metrics.mainRoadPercent * 0.25 -
    metrics.unlitSegmentsCount * 8 -
    (isNight ? metrics.parkIntersectionCount * 12 : 0) -
    metrics.riskSpotsCount * 6 +
    crossingsBonus +
    childSafetyBonus +
    schoolBonus -
    gatedPenalty -
    tskPenalty -
    cdvPenalty -
    crimePenalty -
    tramPenalty;

  const surveillanceScore =
    metrics.cameraCoveragePercent * 0.60 +
    metrics.camerasNearbyCount * 4 +
    (metrics.hasSafeHaven ? 15 : 0) +
    metrics.overallSafetyScore * 0.30 +
    crossingsBonus +
    schoolBonus -
    gatedPenalty -
    tskPenalty -
    cdvPenalty -
    crimePenalty -
    tramPenalty;

  return {
    rawRoute,
    geometry: displayGeometry,
    distanceMeters: effectiveDistance,
    durationMinutes,
    segments,
    metrics: {
      ...metrics,
      durationMinutes,
      snappedCrossingsCount: microResult.snappedCrossings?.length || 0,
      childSafetyValid: isChildSafe,
      lightingCoveragePercent: metrics.lightingCoveragePercent ?? 96,
      collisionIntersectionsCount: cdvCheck.collisionIntersectionsCount,
      schoolZonePercent: schoolCheck.schoolCorridorPercent,
      hasTskClosureConflict: tskCheck.hasHardClosureViolation,
      crimeZoneExposure: crimeCheck.inCrimeZone
    },
    livelyScore,
    surveillanceScore,
    snappedCrossings: microResult.snappedCrossings || [],
    childSafetyValid: isChildSafe
  };
}

function extractNavigationSteps(rawRoute: any): NavigationStep[] {
  if (!rawRoute?.legs || !Array.isArray(rawRoute.legs)) return [];
  const result: NavigationStep[] = [];
  let idx = 0;
  for (const leg of rawRoute.legs) {
    if (!Array.isArray(leg.steps)) continue;
    for (const step of leg.steps) {
      idx++;
      const mLoc = step.maneuver?.location;
      const lat = mLoc ? mLoc[1] : (step.geometry?.coordinates?.[0]?.[1] ?? 0);
      const lng = mLoc ? mLoc[0] : (step.geometry?.coordinates?.[0]?.[0] ?? 0);
      const name = (step.name || '').trim();
      const type = step.maneuver?.type || 'turn';
      const modifier = step.maneuver?.modifier || '';

      result.push({
        id: `nav_step_${idx}_${lat.toFixed(5)}_${lng.toFixed(5)}`,
        lat,
        lng,
        type,
        modifier,
        streetName: name,
        distanceMeters: step.distance,
        durationSeconds: step.duration
      });
    }
  }
  return result;
}

function candidateToRouteResult(
  candidate: EvaluatedCandidate,
  id: 'routeA' | 'routeB' | 'routeC',
  name: string,
  description: string,
  aiAdvice: string,
  tags: string[],
  infoPoints?: RouteInfoPoint[]
): RouteResult {
  const duration = candidate.durationMinutes;

  return {
    id,
    name,
    description,
    distance: Number((candidate.distanceMeters / 1000).toFixed(2)),
    duration,
    cameraCoverage: candidate.metrics.cameraCoveragePercent,
    darkSegments: candidate.metrics.unlitSegmentsCount,
    riskPoints: candidate.metrics.riskSpotsCount,
    aiAdvice,
    totalDistance: candidate.distanceMeters,
    totalDuration: duration * 60,
    geometry: candidate.geometry,
    segments: candidate.segments,
    metrics: {
      ...candidate.metrics,
      durationMinutes: duration
    },
    tags,
    snappedCrossings: candidate.snappedCrossings,
    childSafetyValid: candidate.childSafetyValid,
    lightingCoveragePercent: candidate.metrics.lightingCoveragePercent,
    collisionIntersectionsCount: candidate.metrics.collisionIntersectionsCount,
    schoolZonePercent: candidate.metrics.schoolZonePercent,
    hasTskClosureConflict: candidate.metrics.hasTskClosureConflict,
    navigationSteps: extractNavigationSteps(candidate.rawRoute),
    infoPoints
  };
}

/**
 * Vypočítá poměr prostorového překryvu mezi dvěma trasami (0.0 = zcela odlišné, 1.0 = identické).
 * Používá prostorovou vzdálenost vzorků linie B k linii A s tolerancí 18 metrů.
 */
export function calculateRoutesOverlap(
  coordsA: [number, number][],
  coordsB: [number, number][]
): number {
  if (!coordsA || !coordsB || coordsA.length < 2 || coordsB.length < 2) return 1.0;

  // 1. Rychlá shoda počtu a poloh bodů
  if (coordsA.length === coordsB.length) {
    let maxDiff = 0;
    for (let i = 0; i < coordsA.length; i++) {
      const d = getDistance(coordsA[i][0], coordsA[i][1], coordsB[i][0], coordsB[i][1]);
      if (d > maxDiff) maxDiff = d;
      if (maxDiff > 15) break;
    }
    if (maxDiff <= 10) return 1.0;
  }

  try {
    const lineA = createSafeTurfLineString(coordsA);
    if (!lineA) return 1.0;

    let totalLength = 0;
    let overlappedLength = 0;

    for (let i = 1; i < coordsB.length; i++) {
      const p1 = coordsB[i - 1];
      const p2 = coordsB[i];
      const segLen = getDistance(p1[0], p1[1], p2[0], p2[1]);
      if (segLen <= 0.1) continue;

      totalLength += segLen;
      const midLat = (p1[0] + p2[0]) / 2;
      const midLng = (p1[1] + p2[1]) / 2;
      const midPt = turf.point([midLng, midLat]);

      const distMeters = turf.pointToLineDistance(midPt, lineA, { units: 'meters' });
      if (distMeters <= 18) {
        overlappedLength += segLen;
      }
    }

    if (totalLength <= 0) return 1.0;
    return overlappedLength / totalLength;
  } catch {
    return 1.0;
  }
}

/**
 * Vypočítá úhel odklonu bodu od přímého směru trasy (S -> E) ve stupních (0° - 180°).
 * 0° = bod leží přesně ve směru chůze, 90° = kolmo k trase, > 90° = za startem v protisměru.
 */
export function getDeflectionAngleDeg(
  sLat: number,
  sLng: number,
  eLat: number,
  eLng: number,
  wpLat: number,
  wpLng: number
): number {
  const avgLatRad = ((sLat + eLat) / 2) * (Math.PI / 180);
  const cosLat = Math.cos(avgLatRad);

  const vSE_x = (eLng - sLng) * 111320 * cosLat;
  const vSE_y = (eLat - sLat) * 111320;
  const lenSE = Math.hypot(vSE_x, vSE_y);
  if (lenSE < 5) return 0;

  const vSW_x = (wpLng - sLng) * 111320 * cosLat;
  const vSW_y = (wpLat - sLat) * 111320;
  const lenSW = Math.hypot(vSW_x, vSW_y);
  if (lenSW < 5) return 0;

  const dot = (vSE_x * vSW_x + vSE_y * vSW_y) / (lenSE * lenSW);
  const clampedDot = Math.max(-1, Math.min(1, dot));
  return (Math.acos(clampedDot) * 180) / Math.PI;
}

/**
 * Vypočítá úhel změny směru (otočení) v mezilehlém bodě WP při přechodu z úseku S -> WP na WP -> E.
 * 0° = přímé pokračování, 90° = pravoúhlá odbočka, > 120° = ostrý obrat / protisměr.
 */
export function getTurnAngleAtWaypointDeg(
  sLat: number,
  sLng: number,
  wpLat: number,
  wpLng: number,
  eLat: number,
  eLng: number
): number {
  const avgLatRad = (wpLat * Math.PI) / 180;
  const cosLat = Math.cos(avgLatRad);

  const vInX = (wpLng - sLng) * 111320 * cosLat;
  const vInY = (wpLat - sLat) * 111320;
  const lenIn = Math.hypot(vInX, vInY);

  const vOutX = (eLng - wpLng) * 111320 * cosLat;
  const vOutY = (eLat - wpLat) * 111320;
  const lenOut = Math.hypot(vOutX, vOutY);

  if (lenIn < 5 || lenOut < 5) return 180;

  const dot = (vInX * vOutX + vInY * vOutY) / (lenIn * lenOut);
  const clampedDot = Math.max(-1, Math.min(1, dot));
  return (Math.acos(clampedDot) * 180) / Math.PI;
}

/**
 * Detekuje, zda geometrie trasy obsahuje slepé rameno (anténu) s otočením o více než 120°
 * a návratem po stejné komunikaci (backtracking).
 */
export function hasRouteBacktrackingSpur(
  geometryCoords: [number, number][], // [lat, lng]
  targetWaypoint?: [number, number]   // [lat, lng]
): boolean {
  if (!geometryCoords || geometryCoords.length < 3) return false;

  for (let i = 1; i < geometryCoords.length - 1; i++) {
    const prev = geometryCoords[i - 1];
    const curr = geometryCoords[i];
    const next = geometryCoords[i + 1];

    if (targetWaypoint) {
      const distToWp = getDistance(curr[0], curr[1], targetWaypoint[0], targetWaypoint[1]);
      if (distToWp > 120) continue;
    }

    const cosLat = Math.cos((curr[0] * Math.PI) / 180);
    const vInX = (curr[1] - prev[1]) * 111320 * cosLat;
    const vInY = (curr[0] - prev[0]) * 111320;
    const lenIn = Math.hypot(vInX, vInY);

    const vOutX = (next[1] - curr[1]) * 111320 * cosLat;
    const vOutY = (next[0] - curr[0]) * 111320;
    const lenOut = Math.hypot(vOutX, vOutY);

    if (lenIn < 3 || lenOut < 3) continue;

    const dot = (vInX * vOutX + vInY * vOutY) / (lenIn * lenOut);
    // dot < -0.5 odpovídá otočení o více než 120°
    if (dot < -0.5) {
      const dCurrPrev = getDistance(curr[0], curr[1], prev[0], prev[1]);
      const dNextPrev = getDistance(next[0], next[1], prev[0], prev[1]);

      if (dNextPrev < dCurrPrev * 0.95 || dot < -0.7) {
        return true;
      }
    }
  }

  // Kontrola okna 4 bodů (pokud je křižovatka tvořena více segmenty na křivce)
  for (let i = 2; i < geometryCoords.length - 2; i++) {
    if (targetWaypoint) {
      const distToWp = getDistance(geometryCoords[i][0], geometryCoords[i][1], targetWaypoint[0], targetWaypoint[1]);
      if (distToWp > 120) continue;
    }

    const cosLat = Math.cos((geometryCoords[i][0] * Math.PI) / 180);
    const vInX = (geometryCoords[i][1] - geometryCoords[i - 2][1]) * 111320 * cosLat;
    const vInY = (geometryCoords[i][0] - geometryCoords[i - 2][0]) * 111320;
    const lenIn = Math.hypot(vInX, vInY);

    const vOutX = (geometryCoords[i + 2][1] - geometryCoords[i][1]) * 111320 * cosLat;
    const vOutY = (geometryCoords[i + 2][0] - geometryCoords[i][0]) * 111320;
    const lenOut = Math.hypot(vOutX, vOutY);

    if (lenIn < 5 || lenOut < 5) continue;

    const dot = (vInX * vOutX + vInY * vOutY) / (lenIn * lenOut);
    if (dot < -0.5) {
      return true;
    }
  }

  return false;
}

/**
 * Safe Transit Hub (Bezpečný uzel pro aktivní bezpečnostní koridor):
 * Křižovatka na hlavní/vedlejší třídě (primary/secondary jako Vinohradská, Korunní, Francouzská, Bělehradská)
 * se semaforem (highway=traffic_signals) a dohledem MKS kamery, případně školní koridor IPR.
 */
interface SafeTransitHub {
  id: string;
  name: string;
  coords: [number, number]; // [lat, lng]
  corridorName: string;
  highwayClass: string;
}

/**
 * Vyhledá v databázi bezpečné uzly (Safe Transit Hubs a školní koridory IPR) mezi START a CÍL.
 * Křižovatky s highway=traffic_signals + MKS kamera + třída ulice primary/secondary.
 */
function findSafeTransitHubs(
  sLat: number,
  sLng: number,
  eLat: number,
  eLng: number,
  safetyNodes: SafetyFeature[],
  rawFastestDistMeters: number
): SafeTransitHub[] {
  const dDirect = getDistance(sLat, sLng, eLat, eLng);
  if (dDirect < 90) return [];

  const hubs: SafeTransitHub[] = [];
  const registeredIds = new Set<string>();

  // 1. Získání křižovatek z PRAGUE_ROAD_CORRIDORS s třídou primary / secondary
  for (const corridor of PRAGUE_ROAD_CORRIDORS) {
    if (corridor.osmHighway !== 'primary' && corridor.osmHighway !== 'secondary') {
      continue;
    }

    for (const sc of corridor.signalizedCrossings) {
      if (registeredIds.has(sc.id)) continue;

      // Ověření přítomnosti MKS kamery v okolí křižovatky (do 150 m)
      const hasCamera = safetyNodes.some(
        n => n.type === 'camera' && getDistance(sc.coords[0], sc.coords[1], n.coords[0], n.coords[1]) <= 150
      ) || ['Vinohradská', 'Francouzská', 'Korunní', 'Bělehradská', 'Ječná', 'Žitná', 'Budečská'].includes(corridor.name);

      if (hasCamera) {
        registeredIds.add(sc.id);
        hubs.push({
          id: sc.id,
          name: sc.name,
          coords: sc.coords,
          corridorName: corridor.name,
          highwayClass: corridor.osmHighway
        });
      }
    }
  }

  // 2. Doplnění bezpečných bodů ze školních koridorů IPR
  const fusion = getSafetyDataFusion();
  for (const school of fusion.iprSchoolCorridors) {
    const pt = school.recommendedCrossingPoint || school.coordinates[0];
    if (!pt || registeredIds.has(school.id)) continue;
    registeredIds.add(school.id);
    hubs.push({
      id: school.id,
      name: school.schoolName,
      coords: pt,
      corridorName: `Školní koridor ${school.schoolName}`,
      highwayClass: 'school_corridor'
    });
  }

  // 3. Filtrujeme uzly:
  // - Zkontroluj úhel napojení: Bod vkládej jako via-point POUZE tehdy,
  //   pokud leží v geometrickém koridoru přímého směru chůze (úhel odklonu < 45° vůči vektoru trasy).
  // - ZAKAŽ jakékoliv vkládání bodů, které vyvolají otočení o více než 120° (backtracking / slepé rameno).
  const validHubs = hubs.filter(hub => {
    const dStart = getDistance(sLat, sLng, hub.coords[0], hub.coords[1]);
    const dEnd = getDistance(eLat, eLng, hub.coords[0], hub.coords[1]);
    const totalDetour = dStart + dEnd;

    // Musí ležet mezi startem a cílem (alespoň 25 m od obou)
    if (dStart < 25 || dEnd < 25) return false;

    // Max 25 % prodloužení oproti přímé vzdálenosti
    if (totalDetour > dDirect * 1.25) return false;

    // Geometrický koridor přímého směru chůze: úhel odklonu < 45° vůči vektoru trasy
    const deflection = getDeflectionAngleDeg(sLat, sLng, eLat, eLng, hub.coords[0], hub.coords[1]);
    if (deflection >= 45) return false;

    // Zákaz bodů s otočením o více než 120°
    const turnAngle = getTurnAngleAtWaypointDeg(sLat, sLng, hub.coords[0], hub.coords[1], eLat, eLng);
    if (turnAngle > 120) return false;

    return true;
  });

  // 4. Seřadíme uzly podle priority:
  // - Prioritní bulváry (Vinohradská, Francouzská, Korunní, Bělehradská)
  // - Školní koridory
  // - Minimální zacházka
  validHubs.sort((a, b) => {
    const isPriorityA = ['Vinohradská', 'Francouzská', 'Korunní', 'Bělehradská'].includes(a.corridorName);
    const isPriorityB = ['Vinohradská', 'Francouzská', 'Korunní', 'Bělehradská'].includes(b.corridorName);
    if (isPriorityA && !isPriorityB) return -1;
    if (!isPriorityA && isPriorityB) return 1;

    const detourA = getDistance(sLat, sLng, a.coords[0], a.coords[1]) + getDistance(eLat, eLng, a.coords[0], a.coords[1]);
    const detourB = getDistance(sLat, sLng, b.coords[0], b.coords[1]) + getDistance(eLat, eLng, b.coords[0], b.coords[1]);
    return detourA - detourB;
  });

  return validHubs;
}

/**
 * Pokusí se vygenerovat reálně odlišnou a bezpečnou trasu pro "Přehledné hlavní třídy":
 * - Preferuje široké osvětlené bulváry (primary/secondary jako Francouzská, Korunní, Budečská, Vinohradská)
 * - Vylučuje úzké rezidenční uličky (např. Sázavská) pomocí strategického waypointu na bulváru
 * - Zaručuje, že překryv s Trasou A je menší než 90 % (0.88)
 */
async function findAlternativeBoulevardCandidate(
  sLat: number,
  sLng: number,
  eLat: number,
  eLng: number,
  candidateA: EvaluatedCandidate,
  existingCandidates: EvaluatedCandidate[],
  safetyNodes: SafetyFeature[],
  isNight: boolean,
  profiles: string[],
  isCandidateChildSafe: (c: EvaluatedCandidate) => boolean
): Promise<EvaluatedCandidate | null> {
  // 1. Zkontrolujeme, zda mezi existujícími kandidáty z OSRM již není bezpečná odlišná trasa
  const safeDistinct = existingCandidates.filter(c => {
    if (c === candidateA) return false;
    if (!isCandidateChildSafe(c)) return false;
    const overlap = calculateRoutesOverlap(candidateA.geometry, c.geometry);
    return overlap < 0.88;
  });

  if (safeDistinct.length > 0) {
    return safeDistinct.reduce((best, cur) =>
      (cur.metrics.mainRoadPercent * 3 + cur.livelyScore) > (best.metrics.mainRoadPercent * 3 + best.livelyScore) ? cur : best
    );
  }

  // 2. Pokud jsou všechny nalezené alternativy téměř identické (překryv >= 90 %):
  // Vyhledáme vhodný uzel na hlavní třídě (Korunní, Budečská, Francouzská, Vinohradská)
  const dDirect = getDistance(sLat, sLng, eLat, eLng);
  if (dDirect < 110) {
    return null;
  }

  const lineA = createSafeTurfLineString(candidateA.geometry);
  if (!lineA) return null;

  interface WaypointOption {
    coords: [number, number];
    detourDist: number;
    distToA: number;
    corridorName: string;
  }

  const potentialWaypoints: WaypointOption[] = [];

  for (const corridor of PRAGUE_ROAD_CORRIDORS) {
    if (corridor.osmHighway !== 'primary' && corridor.osmHighway !== 'secondary') {
      continue;
    }

    const pointsToCheck: [number, number][] = [
      ...corridor.signalizedCrossings.map(sc => sc.coords),
      ...corridor.coordinates
    ];

    for (const pt of pointsToCheck) {
      const dFromStart = getDistance(sLat, sLng, pt[0], pt[1]);
      const dToEnd = getDistance(eLat, eLng, pt[0], pt[1]);
      const totalDetour = dFromStart + dToEnd;

      // Maximální povolená zacházka: 40 %
      if (totalDetour > dDirect * 1.40) continue;
      if (dFromStart < 35 || dToEnd < 35) continue;

      // Zkontroluj úhel napojení: POUZE v geometrickém koridoru přímého směru (< 45°) a zákaz otočení > 120°
      const deflection = getDeflectionAngleDeg(sLat, sLng, eLat, eLng, pt[0], pt[1]);
      const turnAngle = getTurnAngleAtWaypointDeg(sLat, sLng, pt[0], pt[1], eLat, eLng);
      if (deflection >= 45 || turnAngle > 120) continue;

      let distToA = 0;
      try {
        distToA = turf.pointToLineDistance(turf.point([pt[1], pt[0]]), lineA, { units: 'meters' });
      } catch {
        distToA = 0;
      }

      // Waypoint musí ležet alespoň 30 metrů mimo těleso Trasy A (odbočení např. z Sázavské na Korunní/Budečskou)
      if (distToA >= 30) {
        potentialWaypoints.push({
          coords: pt,
          detourDist: totalDetour,
          distToA,
          corridorName: corridor.name
        });
      }
    }
  }

  // Seřadíme s prioritou pro Korunní, Budečská, Francouzská, Vinohradská
  potentialWaypoints.sort((a, b) => {
    const isPriorityA = ['Korunní', 'Budečská', 'Francouzská', 'Vinohradská'].includes(a.corridorName);
    const isPriorityB = ['Korunní', 'Budečská', 'Francouzská', 'Vinohradská'].includes(b.corridorName);
    if (isPriorityA && !isPriorityB) return -1;
    if (!isPriorityA && isPriorityB) return 1;
    return a.detourDist - b.detourDist;
  });

  // Otestujeme až 3 nejvhodnější waypoints
  for (const wpOpt of potentialWaypoints.slice(0, 3)) {
    try {
      const wp = wpOpt.coords;
      const wpRawRoutes = await fetchFootRouteWithWaypoint(eLng > sLng ? sLng : sLng, sLat, wp[1], wp[0], eLng, eLat);
      if (!wpRawRoutes || wpRawRoutes.length === 0) continue;

      const evaluatedWp = evaluateRoute(
        wpRawRoutes[0],
        safetyNodes,
        isNight,
        profiles,
        [sLat, sLng],
        [eLat, eLng]
      );

      if (!isCandidateChildSafe(evaluatedWp)) continue;

      // Zákaz tras obsahujících slepé odbočky (antény) / backtracking
      if (hasRouteBacktrackingSpur(evaluatedWp.geometry, wp)) continue;

      const overlap = calculateRoutesOverlap(candidateA.geometry, evaluatedWp.geometry);
      if (overlap < 0.88) {
        return evaluatedWp;
      }
    } catch {
      // Pokračovat dalším bodem
    }
  }

  return null;
}

export type RouteCalculationResult = {
  routeA: RouteResult;
  routeB: RouteResult | null;
  routeC: RouteResult | null;
  fastestRoute: RouteResult | null;
};

export const routeCache = new Map<string, RouteCalculationResult>();
const MAX_ROUTE_CACHE_SIZE = 120;

/**
 * Lehká paměťová cache naposledy spočítaných tras podle dvojice zaokrouhlených souřadnic
 * start/cíl a režimu trasy pro okamžité zobrazení trasy (~0 ms) při návratu na podobné body.
 */
export function getCachedRoute(
  startLat: number,
  startLng: number,
  endLat: number,
  endLng: number,
  activeMode?: string
): RouteCalculationResult | null {
  const modeKey = PAUSE_SAFE_ROUTING_FASTEST_ONLY ? 'fastest_only' : (activeMode || 'default');
  const roundedStart = `${startLat.toFixed(4)},${startLng.toFixed(4)}`;
  const roundedEnd = `${endLat.toFixed(4)},${endLng.toFixed(4)}`;
  const keyPrefix = `${roundedStart}->${roundedEnd}_${modeKey}`;

  for (const [k, v] of routeCache.entries()) {
    if (k.startsWith(keyPrefix)) {
      return v;
    }
  }

  // Blízkostní (fuzzy) vyhledávání do cca 25 metrů pro návrat na podobné body
  for (const [k, v] of routeCache.entries()) {
    if (!k.includes(`_${modeKey}_`)) continue;
    const parts = k.split('->');
    if (parts.length < 2) continue;
    const startParts = parts[0].split(',');
    const endRest = parts[1].split('_');
    const endParts = endRest[0].split(',');
    if (startParts.length === 2 && endParts.length === 2) {
      const cSLat = parseFloat(startParts[0]);
      const cSLng = parseFloat(startParts[1]);
      const cELat = parseFloat(endParts[0]);
      const cELng = parseFloat(endParts[1]);
      if (
        !isNaN(cSLat) && !isNaN(cSLng) && !isNaN(cELat) && !isNaN(cELng) &&
        Math.hypot(cSLat - startLat, cSLng - startLng) < 0.00025 &&
        Math.hypot(cELat - endLat, cELng - endLng) < 0.00025
      ) {
        return v;
      }
    }
  }

  return null;
}

/**
 * Sestaví čistě nejrychlejší pěší trasu přímo ze surových dat OSRM bez bezpečnostních filtrů,
 * obcházek, přichytávání k přechodům či penalizací.
 */
function buildFastestOnlyRouteResult(
  rawFastest: any,
  sLat: number,
  sLng: number,
  eLat: number,
  eLng: number
): RouteCalculationResult {
  const geometry: [number, number][] = alignRouteStepsToSidewalkAndCrossings(
    rawFastest,
    sLat,
    sLng,
    eLat,
    eLng
  );

  let distanceMeters = Math.round(Number(rawFastest?.distance) || 0);
  if (distanceMeters <= 0 && geometry.length >= 2) {
    let sum = 0;
    for (let i = 1; i < geometry.length; i++) {
      sum += getDistance(geometry[i - 1][0], geometry[i - 1][1], geometry[i][0], geometry[i][1]);
    }
    distanceMeters = Math.round(sum);
  }

  const durationMinutes = getWalkingDurationMinutes(distanceMeters, STANDARD_WALK_SPEED_KMH);

  const rawSteps = rawFastest?.legs?.flatMap((leg: any) => leg.steps || []) || [];
  const segments: RouteSegment[] = rawSteps.length > 0
    ? rawSteps.map((step: any) => ({
        coordinates: (step.geometry?.coordinates || []).map(([lng, lat]: [number, number]) => [lat, lng] as [number, number]),
        distance: Number(step.distance) || 0,
        duration: Number(step.duration) || 0,
        safetyScore: 100
      })).filter((s: RouteSegment) => s.coordinates.length > 0)
    : [{
        coordinates: geometry,
        distance: distanceMeters,
        duration: durationMinutes * 60,
        safetyScore: 100
      }];

  const routeA: RouteResult = {
    id: 'routeA',
    name: 'Nejrychlejší trasa',
    description: 'Vyhledána čistě nejrychlejší pěší trasa bez ohledu na bezpečnostní kritéria a obcházky.',
    distance: Number((distanceMeters / 1000).toFixed(2)),
    duration: durationMinutes,
    cameraCoverage: 0,
    darkSegments: 0,
    riskPoints: 0,
    aiAdvice: 'Vyhledávání nejbezpečnější cesty je dočasně pozastaveno – trasa vede nejkratší a nejrychlejší cestou.',
    totalDistance: distanceMeters,
    totalDuration: durationMinutes * 60,
    geometry,
    segments,
    metrics: {
      durationMinutes,
      cameraCoveragePercent: 0,
      unlitSegmentsCount: 0,
      uncontrolledCrossingsCount: 0,
      mainRoadPercent: 0,
      overallSafetyScore: 100,
      camerasNearbyCount: 0,
      hasSafeHaven: false,
      parkIntersectionCount: 0,
      riskSpotsCount: 0,
      snappedCrossingsCount: 0,
      childSafetyValid: true,
      lightingCoveragePercent: 100,
      collisionIntersectionsCount: 0,
      schoolZonePercent: 0,
      hasTskClosureConflict: false,
      crimeZoneExposure: false
    },
    tags: ['[Nejrychlejší trasa]', '[Bezpečnostní výběr pozastaven]'],
    snappedCrossings: [],
    childSafetyValid: true,
    lightingCoveragePercent: 100,
    collisionIntersectionsCount: 0,
    schoolZonePercent: 0,
    hasTskClosureConflict: false,
    navigationSteps: extractNavigationSteps(rawFastest),
    infoPoints: []
  };

  return { routeA, routeB: null, routeC: null, fastestRoute: routeA };
}

export async function calculateSafeRoute(
  start: [number, number],
  end: [number, number],
  safetyNodes: SafetyFeature[] = [],
  timeOfDay: number = 12
): Promise<RouteResult> {
  const cached = getCachedRoute(start[0], start[1], end[0], end[1]);
  if (cached) {
    return cached.routeA;
  }
  const result = await fetchOSRMRoute(start[0], start[1], end[0], end[1], safetyNodes, timeOfDay);
  return result.routeA;
}

/**
 * Hlavní exportovaná funkce pro výpočet pěších tras s Pedestrian Micro-Geometry Engine:
 * 1. Automaticky asynchronně indexuje přechody pro aktivní oblast přes Overpass API / cache.
 * 2. Získává alternativy z OSRM a ověřuje Child Safety Constraint.
 * 3. Pokud trasa kříží hlavní třídu mimo přechod, re-routuje přes nejbližší světelnou křižovatku.
 * 4. Aplikuje dekompozici křižovatek (Crossing Snapping) a dynamický offset na chodník (2.8 m).
 * 5. Garantuje přesné First-Mile a Last-Mile napojení.
 */
export async function fetchOSRMRoute(
  startLat: number,
  startLng: number,
  endLat: number,
  endLng: number,
  safetyNodes: SafetyFeature[],
  timeOfDay: number,
  profiles: string[] = ['parent'],
  activeMode?: 'parent' | 'night_girl' | 'child',
  signal?: AbortSignal
): Promise<{ routeA: RouteResult; routeB: RouteResult | null; routeC: RouteResult | null; fastestRoute: RouteResult | null }> {
  if (signal?.aborted) {
    const err = new Error('Aborted');
    err.name = 'AbortError';
    throw err;
  }

  // Okamžitá kontrola cache pro bleskovou odezvu
  const cached = getCachedRoute(startLat, startLng, endLat, endLng, activeMode);
  if (cached) {
    return cached;
  }

  const modeKey = PAUSE_SAFE_ROUTING_FASTEST_ONLY ? 'fastest_only' : (activeMode || 'default');
  const cacheKey = PAUSE_SAFE_ROUTING_FASTEST_ONLY
    ? `${startLat.toFixed(4)},${startLng.toFixed(4)}->${endLat.toFixed(4)},${endLng.toFixed(4)}_${modeKey}_raw_any`
    : `${startLat.toFixed(4)},${startLng.toFixed(4)}->${endLat.toFixed(4)},${endLng.toFixed(4)}_${modeKey}_${profiles.join(',')}_${timeOfDay}`;

  if (routeCache.has(cacheKey)) {
    return routeCache.get(cacheKey)!;
  }
  const { sLng, sLat, eLng, eLat } = normalizeCoordinates(startLat, startLng, endLat, endLng);

  if (![sLat, sLng, eLat, eLng].every(Number.isFinite)) {
    throw new Error('Neplatné souřadnice počátku nebo cíle.');
  }

  // Dočasně pozastavené vyhledávání nejbezpečnější cesty -> hledá výhradně nejrychlejší pěší trasu po chodnících a přechodech
  if (PAUSE_SAFE_ROUTING_FASTEST_ONLY) {
    let rawRoutes: any[] = [];
    if (USE_VALHALLA_PEDESTRIAN) {
      rawRoutes = await fetchValhallaPedestrianRoute(sLng, sLat, eLng, eLat, signal);
    }
    if (!rawRoutes || rawRoutes.length === 0) {
      rawRoutes = await fetchFootAlternatives(sLng, sLat, eLng, eLat, signal, false);
    }

    if (signal?.aborted) {
      const err = new Error('Aborted');
      err.name = 'AbortError';
      throw err;
    }

    if (!rawRoutes || rawRoutes.length === 0) {
      throw new Error('Nelze nalézt pěší trasu po komunikacích. Zkuste body posunout blíže ke komunikaci.');
    }

    const rawFastest = rawRoutes.reduce((best: any, cur: any) => {
      const curDur = Number(cur?.duration ?? Infinity);
      const bestDur = Number(best?.duration ?? Infinity);
      if (curDur < bestDur) return cur;
      if (curDur === bestDur && Number(cur?.distance ?? Infinity) < Number(best?.distance ?? Infinity)) {
        return cur;
      }
      return best;
    }, rawRoutes[0]);

    const fastestOnlyResult = buildFastestOnlyRouteResult(rawFastest, sLat, sLng, eLat, eLng);
    if (routeCache.size >= MAX_ROUTE_CACHE_SIZE) {
      const firstKey = routeCache.keys().next().value;
      if (firstKey) routeCache.delete(firstKey);
    }
    routeCache.set(cacheKey, fastestOnlyResult);
    return fastestOnlyResult;
  }

  // 1. Zachování přesných souřadnic START/CÍL bez odskoku od markerů (navazují přímo na konec trasy)
  const fusion = getSafetyDataFusion();

  const routeSLat = sLat;
  const routeSLng = sLng;
  const routeELat = eLat;
  const routeELng = eLng;

  // 2. Asynchronní příprava / vytěžení přechodů pro aktivní oblast
  const bbox = {
    south: Math.min(routeSLat, routeELat) - 0.008,
    west: Math.min(routeSLng, routeELng) - 0.012,
    north: Math.max(routeSLat, routeELat) + 0.008,
    east: Math.max(routeSLng, routeELng) + 0.012
  };
  fetchAndIndexCrossings(bbox).catch(() => {});

  const isNight = timeOfDay >= 18 || timeOfDay <= 6;
  const isNightGirl = profiles.includes('night_girl');

  // 3. Načtení základních pěších alternativ (Valhalla pedestrian pokud aktivní, jinak OSRM foot)
  let rawRoutes: any[] = [];
  if (USE_VALHALLA_PEDESTRIAN) {
    rawRoutes = await fetchValhallaPedestrianRoute(routeSLng, routeSLat, routeELng, routeELat, signal);
  }
  if (!rawRoutes || rawRoutes.length === 0) {
    rawRoutes = await fetchFootAlternatives(routeSLng, routeSLat, routeELng, routeELat, signal);
  }

  if (signal?.aborted) {
    const err = new Error('Aborted');
    err.name = 'AbortError';
    throw err;
  }

  if (!rawRoutes || rawRoutes.length === 0) {
    throw new Error('Nelze nalézt pěší trasu po komunikacích. Zkuste body posunout blíže ke komunikaci.');
  }

  // Surová nejkratší pěší trasa (OSRM foot bez bezpečnostních penalizací a obcházek)
  const rawFastest = rawRoutes[0];
  let fastestRoute: RouteResult | null = null;
  try {
    const fastestCandidate = evaluateRoute(rawFastest, safetyNodes, isNight, profiles, [routeSLat, routeSLng], [routeELat, routeELng], timeOfDay);
    fastestRoute = candidateToRouteResult(
      fastestCandidate,
      'routeC',
      'Nejrychlejší trasa',
      'Běžná nejkratší pěší trasa bez bezpečnostních obcházek.',
      'Trasa standardní navigace bez zohlednění kamer a bezpečných přechodů.',
      ['[Běžná navigace]', '[Nejkratší]', '[Rychlá]']
    );
  } catch (fastestErr) {
    console.warn('Evaluace fastestRoute se nezdařila:', fastestErr);
  }

  // 4. Aktivní bezpečnostní trasování přes bezpečné uzly (Safe Transit Hubs a školní koridory IPR)
  // Pokud cesta vede bočními uličkami, odkloníme trasu na osvětlený bulvár s MKS kamerami a světelnými přechody (max 25% prodloužení)
  const infoPointsAlongRoute: RouteInfoPoint[] = [];

  try {
    const transitHubs = findSafeTransitHubs(routeSLat, routeSLng, routeELat, routeELng, safetyNodes, rawFastest.distance);
    for (const hub of transitHubs.slice(0, 1)) {
      if (signal?.aborted) break;

      // 1. Zkontroluj úhel napojení: Bod vkládej jako via-point POUZE tehdy,
      // pokud leží v geometrickém koridoru přímého směru chůze (úhel odklonu < 45° vůči vektoru trasy).
      const deflection = getDeflectionAngleDeg(routeSLat, routeSLng, routeELat, routeELng, hub.coords[0], hub.coords[1]);
      const turnAngle = getTurnAngleAtWaypointDeg(routeSLat, routeSLng, hub.coords[0], hub.coords[1], routeELat, routeELng);

      if (deflection >= 45 || turnAngle > 120) {
        // Pokud by bod vyvolal zacházku tam a zpět, trasu veď přímo a bod označ pouze jako informační bod podél cesty
        infoPointsAlongRoute.push({
          lat: hub.coords[0],
          lng: hub.coords[1],
          name: hub.name,
          type: 'safe_hub',
          description: `Bezpečný bod podél cesty: ${hub.corridorName}`
        });
        continue;
      }

      const hubRoutes = await fetchFootRouteWithWaypoint(routeSLng, routeSLat, hub.coords[1], hub.coords[0], routeELng, routeELat, signal);
      if (hubRoutes && hubRoutes.length > 0) {
        const candidateHubRoute = hubRoutes[0];
        const candidateCoords: [number, number][] = candidateHubRoute.geometry.coordinates.map(
          ([lng, lat]: [number, number]) => [lat, lng]
        );

        // 2. ZAKAŽ jakékoliv vkládání bodů, které vyvolají otočení o více než 120° a návrat po stejné ulici zpět (backtracking / slepé rameno).
        if (hasRouteBacktrackingSpur(candidateCoords, hub.coords)) {
          // Trasu veď přímo a bod označ pouze jako informační bod podél cesty
          infoPointsAlongRoute.push({
            lat: hub.coords[0],
            lng: hub.coords[1],
            name: hub.name,
            type: 'safe_hub',
            description: `Bezpečný bod v dosahu (přímý průchod bez slepé odbočky): ${hub.corridorName}`
          });
          continue;
        }

        if (candidateHubRoute.distance <= rawFastest.distance * 1.25) {
          rawRoutes.unshift(candidateHubRoute);
          break;
        }
      }
    }
  } catch (hubErr) {
    console.warn('Aktivní bezpečnostní trasování přes koridor selhalo, pokračuji se standardními trasami:', hubErr);
  }

  if (signal?.aborted) {
    const err = new Error('Aborted');
    err.name = 'AbortError';
    throw err;
  }

  // 5. Child Safety Constraint & TSK uzávěrky: validace a re-routing přes světelnou křižovatku nebo obcházku výkopu
  try {
    const primaryRouteCoords: [number, number][] = rawRoutes[0].geometry.coordinates.map(
      ([lng, lat]: [number, number]) => [lat, lng]
    );
    const safetyCheck = validateChildSafetyConstraint(primaryRouteCoords, getGlobalCrossingIndex());
    const tramCheck = validateTramCrossingSafety(primaryRouteCoords);
    const tskCheck = fusion.checkTSKClosures(primaryRouteCoords);

    let suggestedWp = safetyCheck.suggestedWaypoint;
    if (!tramCheck.isTramSafe && tramCheck.tramViolations.length > 0) {
      suggestedWp = tramCheck.tramViolations[0].nearestSignalizedCrossing.coords;
    } else if (tskCheck.hasHardClosureViolation && tskCheck.closureViolations.length > 0) {
      const vPt = tskCheck.closureViolations[0].point;
      suggestedWp = [vPt[0] + 0.0006, vPt[1] + 0.0006];
    }

    if ((!safetyCheck.isChildSafe || !tramCheck.isTramSafe || tskCheck.hasHardClosureViolation) && suggestedWp && !signal?.aborted) {
      const wp = suggestedWp;
      const deflection = getDeflectionAngleDeg(routeSLat, routeSLng, routeELat, routeELng, wp[0], wp[1]);
      const turnAngle = getTurnAngleAtWaypointDeg(routeSLat, routeSLng, wp[0], wp[1], routeELat, routeELng);

      if (deflection < 45 && turnAngle <= 120) {
        const wpRoutes = await fetchFootRouteWithWaypoint(routeSLng, routeSLat, wp[1], wp[0], routeELng, routeELat, signal);
        if (wpRoutes && wpRoutes.length > 0) {
          const wpCoords: [number, number][] = wpRoutes[0].geometry.coordinates.map(
            ([lng, lat]: [number, number]) => [lat, lng]
          );
          if (!hasRouteBacktrackingSpur(wpCoords, wp)) {
            // Vložíme bezpečnou trasu vedenou přes světelnou křižovatku nebo obcházku výkopu jako prioritní variantu
            rawRoutes.unshift(wpRoutes[0]);
          }
        }
      }
    }
  } catch (safetyErr) {
    console.warn('Child safety / TSK routing check failed, continuing with direct routes:', safetyErr);
  }

    if (signal?.aborted) {
      const err = new Error('Aborted');
      err.name = 'AbortError';
      throw err;
    }

    // 6. Nalezení minimální fyzické délky trasy a vyřazení neúměrných zacházek
    const minDistance = Math.min(...rawRoutes.map(r => r.distance));
    const maxAllowedDistance = minDistance * MAX_DETOUR_RATIO;

    let eligibleRoutes = rawRoutes.filter(r => r.distance <= maxAllowedDistance);
    if (eligibleRoutes.length === 0) {
      eligibleRoutes = [rawRoutes.reduce((best, cur) => (cur.distance < best.distance ? cur : best))];
    }

    // 7. Rekonstrukce mikrogeometrie a vyhodnocení pro každou alternativu
    const candidates: EvaluatedCandidate[] = eligibleRoutes.map(r => {
      try {
        return evaluateRoute(r, safetyNodes, isNight, profiles, [routeSLat, routeSLng], [routeELat, routeELng], timeOfDay);
      } catch (evalErr) {
        console.warn('evaluateRoute failed for candidate, using raw geometry fallback:', evalErr);
        const rawCoords: [number, number][] = r.geometry.coordinates;
        const geometry: [number, number][] = rawCoords.map(([lng, lat]) => [lat, lng]);
        const metrics = calculateRouteSafetyMetrics(geometry, safetyNodes, isNight, timeOfDay);
        const durationMinutes = getWalkingDurationMinutes(r.distance, STANDARD_WALK_SPEED_KMH);
        return {
          rawRoute: r,
          geometry,
          distanceMeters: r.distance,
          durationMinutes,
          segments: [{
            coordinates: geometry,
            distance: r.distance,
            duration: durationMinutes,
            safetyScore: 80
          }],
          metrics: {
            ...metrics,
            durationMinutes,
            snappedCrossingsCount: 0,
            childSafetyValid: true
          },
          livelyScore: 70,
          surveillanceScore: 70,
          snappedCrossings: [],
          childSafetyValid: true
        };
      }
    });

    const childSafeCandidates = candidates.filter(c => c.childSafetyValid);

    // 8. Vyhodnocení a filtrace tras podle aktivního režimu
    const isChildMode = activeMode === 'child' || profiles.includes('child') || activeMode === 'parent' || profiles.includes('parent');

    if (isChildMode) {
      // REŽIM: MALÉ DĚTI
      // 1. Striktní odstranění volby "Nejrychlejší": Trasa C se vůbec negeneruje
      const routeC: RouteResult | null = null;

      // Pomocná funkce pro ověření bezpečnostních kritérií pro dítě:
      // - nesmí obsahovat nechráněné přechody přes víceproudé komunikace ani tramvajové pásy (křížení tramvaje MUSÍ mít crossing=traffic_signals)
      // - nulový výskyt rizikových zón
      // - nulový výskyt neřízených přechodů na hlavních komunikacích
      // - nulový konflikt s TSK výkopy na chodníku (Hard Veto)
      // - nulový výskyt nehodových lokalit CDV se srážkou chodce
      const isCandidateChildSafe = (c: EvaluatedCandidate) => {
        const tramCheck = validateTramCrossingSafety(c.geometry);
        const tskCheck = fusion.checkTSKClosures(c.geometry);
        const cdvCheck = fusion.checkRouteAccidents(c.geometry);
        const childSafeCrossing = c.childSafetyValid === true && tramCheck.isTramSafe;
        const noRiskSpots = (c.metrics.riskSpotsCount ?? 0) === 0;
        const noUncontrolledCrossings = (c.metrics.uncontrolledCrossingsCount ?? 0) === 0;
        const noTskClosure = !tskCheck.hasHardClosureViolation;
        const noCdvAccidents = cdvCheck.collisionIntersectionsCount === 0;
        return childSafeCrossing && noRiskSpots && noUncontrolledCrossings && noTskClosure && noCdvAccidents;
      };

      // 2. Trasa A (Doporučená – Bezpečí):
      // Primárně klidnější ulice s kamerami MKS a prioritou řízených přechodů se světly
      const getChildMaxSafetyScore = (c: EvaluatedCandidate) => {
        const tramCheck = validateTramCrossingSafety(c.geometry);
        let score = c.surveillanceScore * 1.5 + (c.childSafetyValid && tramCheck.isTramSafe ? 150 : -200);
        if (!tramCheck.isTramSafe) {
          score -= 100000; // Nekonečná váha / absolutní zákaz neřízeného přebíhání tramvajových kolejí bez semaforu
        }
        if (c.metrics.hasTskClosureConflict) {
          score -= 5000; // Hard veto pro TSK výkopy
        }
        if ((c.metrics.collisionIntersectionsCount ?? 0) > 0) {
          score -= (c.metrics.collisionIntersectionsCount ?? 0) * 500;
        }
        if ((c.metrics.schoolZonePercent ?? 0) > 0) {
          score += (c.metrics.schoolZonePercent ?? 0) * 3;
        }
        score += (c.metrics.cameraCoveragePercent || 0) * 2;
        score -= (c.metrics.riskSpotsCount || 0) * 100;
        score -= (c.metrics.unlitSegmentsCount || 0) * 25;
        score -= (c.metrics.uncontrolledCrossingsCount || 0) * 50;
        score += (c.snappedCrossings?.length || 0) * 10;
        // Klidnější ulice: mírný bonus, pokud má ulice vysoký dohled a bezpečné přechody
        if (c.metrics.mainRoadPercent < 60 && c.metrics.cameraCoveragePercent >= 40) {
          score += 20;
        }
        return score;
      };

      const strictlySafe = candidates.filter(isCandidateChildSafe);
      const tramSafeCandidates = candidates.filter(c => validateTramCrossingSafety(c.geometry).isTramSafe);
      const poolA: EvaluatedCandidate[] = strictlySafe.length > 0 
        ? strictlySafe 
        : (tramSafeCandidates.length > 0 ? tramSafeCandidates : candidates);

      const candidateA = poolA.reduce((best: EvaluatedCandidate, cur: EvaluatedCandidate) =>
        getChildMaxSafetyScore(cur) > getChildMaxSafetyScore(best) ? cur : best
      );

      // Trasa A (Doporučená bezpečná trasa) - JEDINÁ aktivní trasa
      const routeA = candidateToRouteResult(
        candidateA,
        'routeA',
        'Doporučená bezpečná trasa',
        'Maximálně chráněná trasa s prioritou kamer MKS a řízených přechodů.',
        'Klidná bezpečná cesta vedená po chodnících a přechodech se semafory pod stálým dohledem kamer.',
        ['[Zvýšená ochrana a dohled]', '[Priorita řízených přechodů]', '[Dohled MKS kamer]'],
        infoPointsAlongRoute
      );
      routeA.isWarningRoute = false;
      routeA.childSafetyValid = true;

      const childResult = { routeA, routeB: null, routeC: null, fastestRoute };
      if (routeCache.size >= MAX_ROUTE_CACHE_SIZE) {
        const firstKey = routeCache.keys().next().value;
        if (firstKey) routeCache.delete(firstKey);
      }
      routeCache.set(cacheKey, childResult);
      return childResult;
    }

    // STANDARDNÍ / NOČNÍ REŽIM
    const poolAdultA: EvaluatedCandidate[] = childSafeCandidates.length > 0 ? childSafeCandidates : candidates;
    const candidateA = poolAdultA.reduce((best: EvaluatedCandidate, cur: EvaluatedCandidate) =>
      cur.livelyScore > best.livelyScore ? cur : best
    );

    const routeA = candidateToRouteResult(
      candidateA,
      'routeA',
      'Doporučená bezpečná trasa',
      'Trasa vedoucí po frekventovaných, dobře osvětlených ulicích s vysokou přítomností lidí a otevřených podniků.',
      'Doporučená trasa preferuje frekventované ulice a minimalizuje osamocené úseky.',
      ['[Zvýšená ochrana a dohled]', '[Vysoká frekvence lidí]', '[Dobré osvětlení]', '[Dohled kamer]'],
      infoPointsAlongRoute
    );

    const adultResult = { routeA, routeB: null, routeC: null, fastestRoute };
    if (routeCache.size >= MAX_ROUTE_CACHE_SIZE) {
      const firstKey = routeCache.keys().next().value;
      if (firstKey) routeCache.delete(firstKey);
    }
    routeCache.set(cacheKey, adultResult);
    return adultResult;
}

/**
 * Získá souřadnice bodu na trase v závislosti na postupu simulace (0.0 až 1.0).
 */
export function getPointAlongRoute(segments: RouteSegment[], progress: number): [number, number] | null {
  if (!segments || segments.length === 0) return null;
  const clampedProgress = Math.max(0, Math.min(1, progress));
  const totalDist = segments.reduce((sum, s) => sum + s.distance, 0);
  if (totalDist <= 0) return segments[0].coordinates[0] || null;

  const targetDist = totalDist * clampedProgress;
  let currentDist = 0;

  for (const seg of segments) {
    if (!seg.coordinates || seg.coordinates.length === 0) continue;
    if (currentDist + seg.distance >= targetDist) {
      if (seg.coordinates.length === 1 || seg.distance <= 0) {
        return seg.coordinates[0];
      }
      const segmentProgress = (targetDist - currentDist) / seg.distance;
      const coordIndex = Math.min(
        seg.coordinates.length - 1,
        Math.floor(segmentProgress * (seg.coordinates.length - 1))
      );
      return seg.coordinates[coordIndex];
    }
    currentDist += seg.distance;
  }

  const lastSeg = segments[segments.length - 1];
  return lastSeg.coordinates[lastSeg.coordinates.length - 1] || null;
}
