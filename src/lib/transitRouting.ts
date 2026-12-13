import { PRAGUE_TRANSIT_STOPS, PragueTransitStop } from '../data/pragueTransitStops';
import { getDistance } from './safety-engine';
import { SafetyFeature } from './opendata';
import { fetchOSRMRoute, RouteResult } from './routing';

export interface TransitRouteResult {
  isShortWalkFaster: boolean;
  shortWalkNotice?: string;
  walkOnlyRoute?: RouteResult;
  walk1Coords: [number, number][]; // [lat, lng][]
  transitCoords: [number, number][]; // [lat, lng][]
  walk2Coords: [number, number][]; // [lat, lng][]
  walk1Minutes: number;
  walk1Meters: number;
  rideMinutes: number;
  rideMeters: number;
  walk2Minutes: number;
  walk2Meters: number;
  waitMinutes: number;
  totalMinutes: number;
  totalDistanceKm: number;
  boardStop: PragueTransitStop;
  alightStop: PragueTransitStop;
  lineLabel: string;
  lineColor: string;
  summaryLine: string;
  stopsCameraSummary: string;
  boardStopCameras: number;
  alightStopCameras: number;
  totalCamerasOnStops: number;
}

const SHORT_WALK_THRESHOLD_METERS = 600;
const WALK_SPEED_KMH = 4.5;
const METRO_SPEED_KMH = 33;
const SURFACE_TRANSIT_SPEED_KMH = 22;

function toWalkMinutes(meters: number): number {
  const mPerMin = (WALK_SPEED_KMH * 1000) / 60;
  return Math.max(1, Math.ceil(meters / mPerMin));
}

function getPreferredLineAndColor(sharedLines: string[], boardStop: PragueTransitStop, alightStop: PragueTransitStop): {
  lineLabel: string;
  lineColor: string;
  isMetro: boolean;
} {
  const metroLine = sharedLines.find((l) => l === 'A' || l === 'B' || l === 'C');
  if (metroLine) {
    return {
      lineLabel: `Metro ${metroLine}`,
      lineColor: metroLine === 'C' ? '#dc2626' : '#2563eb',
      isMetro: true
    };
  }

  if (sharedLines.length > 0) {
    const shown = sharedLines.slice(0, 2).join(' / ');
    const prefix = boardStop.type === 'bus' && alightStop.type === 'bus' ? 'Bus' : 'Tram';
    return {
      lineLabel: `${prefix} ${shown}`,
      lineColor: '#2563eb',
      isMetro: false
    };
  }

  if (boardStop.type === 'metro' || alightStop.type === 'metro') {
    return {
      lineLabel: 'Metro / přestup MHD',
      lineColor: '#2563eb',
      isMetro: true
    };
  }

  return {
    lineLabel: 'Tramvaj / Bus MHD',
    lineColor: '#2563eb',
    isMetro: false
  };
}

/**
 * Sestaví průběžnou trasu MHD přes známé pražské zastávky na sdílené lince,
 * příp. dotáže OSRM uliční síť u povrchové dopravy pro reálný průběh po komunikacích.
 */
async function buildTransitCorridorGeometry(
  boardStop: PragueTransitStop,
  alightStop: PragueTransitStop,
  sharedLines: string[],
  isMetro: boolean,
  signal?: AbortSignal
): Promise<[number, number][]> {
  // Pro tramvaj / autobus zkusíme rychlou trasu po silniční síti OSRM (timeout 1400 ms)
  if (!isMetro) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 1400);
    const onParentAbort = () => controller.abort();
    signal?.addEventListener('abort', onParentAbort, { once: true });

    try {
      const url = `https://router.project-osrm.org/route/v1/driving/${boardStop.lng},${boardStop.lat};${alightStop.lng},${alightStop.lat}?overview=full&geometries=geojson`;
      const res = await fetch(url, { signal: controller.signal });
      if (res.ok) {
        const data = await res.json();
        const rawCoords = data?.routes?.[0]?.geometry?.coordinates;
        if (Array.isArray(rawCoords) && rawCoords.length >= 2) {
          const pts: [number, number][] = rawCoords.map(([lng, lat]: [number, number]) => [lat, lng]);
          pts[0] = [boardStop.lat, boardStop.lng];
          pts[pts.length - 1] = [alightStop.lat, alightStop.lng];
          return pts;
        }
      }
    } catch {
      // Plynulý fallback na řetězec zastávek níže
    } finally {
      clearTimeout(timeoutId);
      signal?.removeEventListener('abort', onParentAbort);
    }
  }

  // Geometrie podél mezilehlých zastávek sdílené linky (metro i fallback tram/bus)
  const primaryLine = sharedLines[0];
  const corridorPts: [number, number][] = [[boardStop.lat, boardStop.lng]];

  if (primaryLine) {
    const totalSegDist = getDistance(boardStop.lat, boardStop.lng, alightStop.lat, alightStop.lng);
    const dx = alightStop.lng - boardStop.lng;
    const dy = alightStop.lat - boardStop.lat;
    const lenSq = dx * dx + dy * dy;

    if (lenSq > 0) {
      const intermediates = PRAGUE_TRANSIT_STOPS
        .filter((s) => s.id !== boardStop.id && s.id !== alightStop.id && s.lines.includes(primaryLine))
        .map((s) => {
          const t = ((s.lng - boardStop.lng) * dx + (s.lat - boardStop.lat) * dy) / lenSq;
          const distFromBoard = getDistance(boardStop.lat, boardStop.lng, s.lat, s.lng);
          const distFromAlight = getDistance(alightStop.lat, alightStop.lng, s.lat, s.lng);
          return { stop: s, t, distFromBoard, distFromAlight };
        })
        .filter((x) => x.t > 0.05 && x.t < 0.95 && x.distFromBoard + x.distFromAlight <= totalSegDist * 1.35)
        .sort((a, b) => a.t - b.t);

      for (const item of intermediates) {
        corridorPts.push([item.stop.lat, item.stop.lng]);
      }
    }
  }

  corridorPts.push([alightStop.lat, alightStop.lng]);
  return corridorPts;
}

/**
 * Vybere nejlepší dvojici nástupní a výstupní zastávky v Praze s preferencí
 * přímé linky, krátké docházky a kamerového zabezpečení zastávek.
 */
function selectBestTransitStopPair(
  startLat: number,
  startLng: number,
  endLat: number,
  endLng: number
): { boardStop: PragueTransitStop; alightStop: PragueTransitStop; sharedLines: string[] } | null {
  const withStartDist = PRAGUE_TRANSIT_STOPS
    .map((stop) => ({
      stop,
      dist: getDistance(startLat, startLng, stop.lat, stop.lng)
    }))
    .sort((a, b) => a.dist - b.dist);

  const withEndDist = PRAGUE_TRANSIT_STOPS
    .map((stop) => ({
      stop,
      dist: getDistance(endLat, endLng, stop.lat, stop.lng)
    }))
    .sort((a, b) => a.dist - b.dist);

  const startCandidates = withStartDist.filter((x) => x.dist <= 1600).slice(0, 6);
  const endCandidates = withEndDist.filter((x) => x.dist <= 1600).slice(0, 6);

  const sPool = startCandidates.length > 0 ? startCandidates : withStartDist.slice(0, 3);
  const ePool = endCandidates.length > 0 ? endCandidates : withEndDist.slice(0, 3);

  const directDist = getDistance(startLat, startLng, endLat, endLng);
  let bestScore = Infinity;
  let bestPair: { boardStop: PragueTransitStop; alightStop: PragueTransitStop; sharedLines: string[] } | null = null;

  for (const sItem of sPool) {
    for (const eItem of ePool) {
      if (sItem.stop.id === eItem.stop.id) continue;

      const rideDist = getDistance(sItem.stop.lat, sItem.stop.lng, eItem.stop.lat, eItem.stop.lng);
      if (rideDist < 280) continue;
      if (sItem.dist + eItem.dist >= directDist * 1.15) continue;

      const sharedLines = sItem.stop.lines.filter((line) => eItem.stop.lines.includes(line));
      const hasDirectMetro = sharedLines.some((l) => l === 'A' || l === 'B' || l === 'C');
      const hasDirectLine = sharedLines.length > 0;

      const walkMin = (sItem.dist + eItem.dist) / ((WALK_SPEED_KMH * 1000) / 60);
      const rideSpeed = hasDirectMetro ? METRO_SPEED_KMH : SURFACE_TRANSIT_SPEED_KMH;
      const rideMin = rideDist / ((rideSpeed * 1000) / 60);
      const waitAndTransferPenalty = hasDirectLine ? (hasDirectMetro ? 3 : 4) : 11;
      const cameraBonus = Math.min(2.5, (sItem.stop.mksCamerasCount + eItem.stop.mksCamerasCount) * 0.25);

      const score = walkMin * 1.35 + rideMin + waitAndTransferPenalty - cameraBonus;
      if (score < bestScore) {
        bestScore = score;
        bestPair = {
          boardStop: sItem.stop,
          alightStop: eItem.stop,
          sharedLines
        };
      }
    }
  }

  return bestPair;
}

/**
 * Vypočítá kombinovanou trasu "MHD + pěšky":
 * 1. Je-li cesta kratší než ~600 m, informuje uživatele, že pěší cesta je rychlejší než čekání na MHD.
 * 2. Jinak najde nejbližší bezpečné zastávky u START i CÍL a paralelně spočítá 3 segmenty:
 *    pěšky k zastávce -> jízda MHD -> pěšky do cíle.
 */
export async function calculateTransitRoute(
  startLat: number,
  startLng: number,
  endLat: number,
  endLng: number,
  safetyNodes: SafetyFeature[],
  timeOfDay: number,
  profiles: string[] = ['parent'],
  activeMode?: 'parent' | 'night_girl' | 'child',
  signal?: AbortSignal
): Promise<TransitRouteResult> {
  if (signal?.aborted) {
    const err = new Error('Aborted');
    err.name = 'AbortError';
    throw err;
  }

  const directMeters = getDistance(startLat, startLng, endLat, endLng);

  // Kontrola krátké vzdálenosti (~600 m): v takovém případě je pěší chůze rychlejší než čekání na MHD
  if (directMeters < SHORT_WALK_THRESHOLD_METERS) {
    const walkResult = await fetchOSRMRoute(
      startLat,
      startLng,
      endLat,
      endLng,
      safetyNodes,
      timeOfDay,
      profiles,
      activeMode,
      signal
    );

    const walkRoute = walkResult.routeA;
    if (walkRoute.totalDistance < 750 || directMeters < 520) {
      const dummyStop = PRAGUE_TRANSIT_STOPS[0];
      return {
        isShortWalkFaster: true,
        shortWalkNotice: `Pěší cesta (${Math.round(walkRoute.totalDistance)} m, cca ${walkRoute.duration} min) je kratší než 600 m a vyjde rychleji než čekání na MHD.`,
        walkOnlyRoute: walkRoute,
        walk1Coords: walkRoute.geometry || [],
        transitCoords: [],
        walk2Coords: [],
        walk1Minutes: walkRoute.duration,
        walk1Meters: Math.round(walkRoute.totalDistance),
        rideMinutes: 0,
        rideMeters: 0,
        walk2Minutes: 0,
        walk2Meters: 0,
        waitMinutes: 0,
        totalMinutes: walkRoute.duration,
        totalDistanceKm: walkRoute.distance,
        boardStop: dummyStop,
        alightStop: dummyStop,
        lineLabel: 'Pěšky',
        lineColor: '#059669',
        summaryLine: `${walkRoute.duration} min pěšky přímo do cíle (${Math.round(walkRoute.totalDistance)} m)`,
        stopsCameraSummary: 'Krátký bezpečný přesun přímo po chodníku.',
        boardStopCameras: 0,
        alightStopCameras: 0,
        totalCamerasOnStops: walkRoute.metrics?.camerasNearbyCount || 0
      };
    }
  }

  const selectedPair = selectBestTransitStopPair(startLat, startLng, endLat, endLng);

  // Fallback na přímou pěší trasu, pokud u bodů neexistuje rozumné spojení MHD bez zbytečné zacházky
  if (!selectedPair) {
    const walkResult = await fetchOSRMRoute(
      startLat,
      startLng,
      endLat,
      endLng,
      safetyNodes,
      timeOfDay,
      profiles,
      activeMode,
      signal
    );
    const walkRoute = walkResult.routeA;
    const dummyStop = PRAGUE_TRANSIT_STOPS[0];
    return {
      isShortWalkFaster: true,
      shortWalkNotice: `Pěší cesta (${walkRoute.duration} min, ${walkRoute.distance.toFixed(2)} km) je na tomto úseku rychlejší než přestup a čekání na MHD.`,
      walkOnlyRoute: walkRoute,
      walk1Coords: walkRoute.geometry || [],
      transitCoords: [],
      walk2Coords: [],
      walk1Minutes: walkRoute.duration,
      walk1Meters: Math.round(walkRoute.totalDistance),
      rideMinutes: 0,
      rideMeters: 0,
      walk2Minutes: 0,
      walk2Meters: 0,
      waitMinutes: 0,
      totalMinutes: walkRoute.duration,
      totalDistanceKm: walkRoute.distance,
      boardStop: dummyStop,
      alightStop: dummyStop,
      lineLabel: 'Pěšky',
      lineColor: '#059669',
      summaryLine: `${walkRoute.duration} min pěšky přímo do cíle`,
      stopsCameraSummary: 'Krátká trasa vhodnější pro chůzi po chodníku.',
      boardStopCameras: 0,
      alightStopCameras: 0,
      totalCamerasOnStops: walkRoute.metrics?.camerasNearbyCount || 0
    };
  }

  const { boardStop, alightStop, sharedLines } = selectedPair;
  const { lineLabel, lineColor, isMetro } = getPreferredLineAndColor(sharedLines, boardStop, alightStop);

  // Paralelní výpočet všech 3 úseků (Pěšky -> Zastávka, Jízda MHD, Zastávka -> Cíl)
  const [walk1Res, transitCoords, walk2Res] = await Promise.all([
    fetchOSRMRoute(startLat, startLng, boardStop.lat, boardStop.lng, safetyNodes, timeOfDay, profiles, activeMode, signal),
    buildTransitCorridorGeometry(boardStop, alightStop, sharedLines, isMetro, signal),
    fetchOSRMRoute(alightStop.lat, alightStop.lng, endLat, endLng, safetyNodes, timeOfDay, profiles, activeMode, signal)
  ]);

  const walk1Meters = Math.round(walk1Res.routeA.totalDistance);
  const walk1Minutes = toWalkMinutes(walk1Meters);
  const walk2Meters = Math.round(walk2Res.routeA.totalDistance);
  const walk2Minutes = toWalkMinutes(walk2Meters);

  let rideMeters = 0;
  for (let i = 1; i < transitCoords.length; i++) {
    rideMeters += getDistance(transitCoords[i - 1][0], transitCoords[i - 1][1], transitCoords[i][0], transitCoords[i][1]);
  }
  rideMeters = Math.round(Math.max(rideMeters, getDistance(boardStop.lat, boardStop.lng, alightStop.lat, alightStop.lng)));

  const speedKmh = isMetro ? METRO_SPEED_KMH : SURFACE_TRANSIT_SPEED_KMH;
  const rideMinutes = Math.max(2, Math.ceil(rideMeters / ((speedKmh * 1000) / 60)));
  const waitMinutes = isMetro ? 3 : 4;
  const totalMinutes = walk1Minutes + waitMinutes + rideMinutes + walk2Minutes;
  const totalDistanceKm = Number(((walk1Meters + rideMeters + walk2Meters) / 1000).toFixed(2));

  const boardStopCameras = boardStop.mksCamerasCount;
  const alightStopCameras = alightStop.mksCamerasCount;
  const totalCamerasOnStops = boardStopCameras + alightStopCameras;

  const stopsCameraSummary =
    boardStopCameras > 0 && alightStopCameras > 0
      ? `Obě zastávky pod dohledem kamer (${boardStop.name}: ${boardStopCameras}× MKS, ${alightStop.name}: ${alightStopCameras}× MKS)`
      : `Kamerový dohled zastávek: celkem ${totalCamerasOnStops} kamer MKS/DPP`;

  const summaryLine = `${walk1Minutes} min pěšky → Nástup: ${boardStop.name} → Výstup: ${alightStop.name} → ${walk2Minutes} min pěšky`;

  return {
    isShortWalkFaster: false,
    walk1Coords: walk1Res.routeA.geometry || [],
    transitCoords,
    walk2Coords: walk2Res.routeA.geometry || [],
    walk1Minutes,
    walk1Meters,
    rideMinutes,
    rideMeters,
    walk2Minutes,
    walk2Meters,
    waitMinutes,
    totalMinutes,
    totalDistanceKm,
    boardStop,
    alightStop,
    lineLabel,
    lineColor,
    summaryLine,
    stopsCameraSummary,
    boardStopCameras,
    alightStopCameras,
    totalCamerasOnStops
  };
}
