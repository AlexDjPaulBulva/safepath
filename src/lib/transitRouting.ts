import { LINE_STOP_SEQUENCES, PRAGUE_TRANSIT_STOPS, PragueTransitStop } from '../data/pragueTransitStops';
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

const SHORT_WALK_THRESHOLD_METERS = 520;
const WALK_SPEED_KMH = 4.5;
const METRO_SPEED_KMH = 33;
const SURFACE_TRANSIT_SPEED_KMH = 22;
const TRANSIT_LINE_BLUE = '#2563eb';
const TRANSIT_OSRM_TIMEOUT_MS = 3200;
const STOP_BY_ID = new Map(PRAGUE_TRANSIT_STOPS.map((stop) => [stop.id, stop]));
const transitStreetGeometryCache = new Map<string, [number, number][]>();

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
      lineColor: TRANSIT_LINE_BLUE,
      isMetro: true
    };
  }

  if (sharedLines.length > 0) {
    const shown = sharedLines.slice(0, 2).join(' / ');
    const prefix = boardStop.type === 'bus' && alightStop.type === 'bus' ? 'Bus' : 'Tram';
    return {
      lineLabel: `${prefix} ${shown}`,
      lineColor: TRANSIT_LINE_BLUE,
      isMetro: false
    };
  }

  if (boardStop.type === 'metro' || alightStop.type === 'metro') {
    return {
      lineLabel: 'Metro / přestup MHD',
      lineColor: TRANSIT_LINE_BLUE,
      isMetro: true
    };
  }

  return {
    lineLabel: 'Tramvaj / Bus MHD',
    lineColor: TRANSIT_LINE_BLUE,
    isMetro: false
  };
}

/**
 * Odstraní případné ostré zpětné smyčky a zdvojené vrcholy v geometrii koridoru MHD.
 */
function sanitizeCorridorNoLoops(
  rawPts: [number, number][],
  boardPt: [number, number],
  alightPt: [number, number]
): [number, number][] {
  const pts: [number, number][] = [boardPt];
  for (const p of rawPts) {
    if (!p || !Number.isFinite(p[0]) || !Number.isFinite(p[1])) continue;
    const prev = pts[pts.length - 1];
    if (getDistance(prev[0], prev[1], p[0], p[1]) > 15 && getDistance(p[0], p[1], alightPt[0], alightPt[1]) > 15) {
      pts.push(p);
    }
  }
  pts.push(alightPt);

  // Vynecháme jakýkoli mezilehlý bod, který by vytvářel ostrý návrat / smyčku (cos < -0.25)
  if (pts.length <= 2) return pts;
  const cleaned: [number, number][] = [pts[0]];
  for (let i = 1; i < pts.length - 1; i++) {
    const a = cleaned[cleaned.length - 1];
    const b = pts[i];
    const c = pts[i + 1];
    const v1x = b[1] - a[1];
    const v1y = b[0] - a[0];
    const v2x = c[1] - b[1];
    const v2y = c[0] - b[0];
    const len1 = Math.hypot(v1x, v1y);
    const len2 = Math.hypot(v2x, v2y);
    if (len1 > 0 && len2 > 0) {
      const cos = (v1x * v2x + v1y * v2y) / (len1 * len2);
      if (cos < -0.25) {
        continue;
      }
    }
    cleaned.push(b);
  }
  cleaned.push(alightPt);
  return cleaned;
}

/**
 * Sestaví uspořádanou sekvenci souřadnic zastávek daného MHD úseku
 * (nástupní, všechny mezizastávky po trase, výstupní) jako vstupní waypointy pro OSRM.
 */
function buildTransitCorridorWaypoints(
  boardStop: PragueTransitStop,
  alightStop: PragueTransitStop,
  sharedLines: string[]
): [number, number][] {
  const boardPt: [number, number] = [boardStop.lat, boardStop.lng];
  const alightPt: [number, number] = [alightStop.lat, alightStop.lng];

  // 1. Hledáme přesnou kolejovou/linkovou sekvenci ze známých pražských linek (nejkratší počet mezizastávek)
  let bestChain: [number, number][] | null = null;
  let bestHopCount = Infinity;

  for (const line of sharedLines) {
    const seq = LINE_STOP_SEQUENCES[line];
    if (!seq) continue;
    const idxBoard = seq.indexOf(boardStop.id);
    const idxAlight = seq.indexOf(alightStop.id);
    if (idxBoard === -1 || idxAlight === -1 || idxBoard === idxAlight) continue;

    const hopCount = Math.abs(idxAlight - idxBoard);
    if (hopCount < bestHopCount) {
      bestHopCount = hopCount;
      const step = idxBoard < idxAlight ? 1 : -1;
      const chain: [number, number][] = [];
      for (let i = idxBoard; ; i += step) {
        const s = STOP_BY_ID.get(seq[i]);
        if (s) chain.push([s.lat, s.lng]);
        if (i === idxAlight) break;
      }
      bestChain = chain;
    }
  }

  if (bestChain && bestChain.length >= 2) {
    return sanitizeCorridorNoLoops(bestChain, boardPt, alightPt);
  }

  // 2. Fallback seznamu zastávek, pokud dvojice nemá záznam v LINE_STOP_SEQUENCES
  const primaryLine = sharedLines[0];
  const corridorPts: [number, number][] = [boardPt];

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

  corridorPts.push(alightPt);
  return sanitizeCorridorNoLoops(corridorPts, boardPt, alightPt);
}

/**
 * Získá hustou reálnou uliční geometrii z OSRM (`foot` profil s `geometries=geojson&overview=full&continue_straight=true`)
 * přes všechny zastávky daného MHD úseku jako waypointy. Nikdy potichu nepadá na přímou čáru přes budovy;
 * při chybě zaloguje chybu do konzole a provede 1 opakovaný pokus (retry).
 */
async function fetchTransitStreetGeometry(
  stopWaypoints: [number, number][],
  signal?: AbortSignal
): Promise<[number, number][]> {
  if (!stopWaypoints || stopWaypoints.length < 2) {
    throw new Error('Nedostatečný počet zastávek pro výpočet MHD geometrie.');
  }

  const cacheKey = stopWaypoints
    .map(([lat, lng]) => `${lat.toFixed(5)},${lng.toFixed(5)}`)
    .join(';');
  const cached = transitStreetGeometryCache.get(cacheKey);
  if (cached && cached.length >= 2) {
    return cached;
  }

  const coordStr = stopWaypoints
    .map(([lat, lng]) => `${lng.toFixed(6)},${lat.toFixed(6)}`)
    .join(';');
  const url = `https://routing.openstreetmap.de/routed-foot/route/v1/foot/${coordStr}?geometries=geojson&overview=full&continue_straight=true`;

  const boardPt = stopWaypoints[0];
  const alightPt = stopWaypoints[stopWaypoints.length - 1];

  let lastError: unknown = null;
  for (let attempt = 1; attempt <= 2; attempt++) {
    if (signal?.aborted) {
      const abortErr = new Error('Aborted');
      abortErr.name = 'AbortError';
      throw abortErr;
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), TRANSIT_OSRM_TIMEOUT_MS);
    const onParentAbort = () => controller.abort();
    signal?.addEventListener('abort', onParentAbort, { once: true });

    try {
      const res = await fetch(url, { signal: controller.signal });
      if (!res.ok) {
        throw new Error(`OSRM foot API vrátilo HTTP ${res.status}`);
      }
      const data = await res.json();
      const rawCoords = data?.routes?.[0]?.geometry?.coordinates;
      if (data?.code !== 'Ok' || !Array.isArray(rawCoords) || rawCoords.length < 2) {
        throw new Error(`Neplatná odpověď OSRM pro MHD waypointy (code=${data?.code ?? 'unknown'})`);
      }

      const streetPts: [number, number][] = rawCoords
        .filter((pt: any) => Array.isArray(pt) && pt.length >= 2 && Number.isFinite(pt[0]) && Number.isFinite(pt[1]))
        .map(([lng, lat]: [number, number]) => [lat, lng] as [number, number]);

      if (streetPts.length < 2) {
        throw new Error('OSRM vrátilo méně než 2 validní souřadnice pro MHD úsek.');
      }

      // Ukotvíme přesně na ikony nástupní a výstupní zastávky bez přepsání uličních lomových bodů
      if (getDistance(streetPts[0][0], streetPts[0][1], boardPt[0], boardPt[1]) > 2) {
        streetPts.unshift(boardPt);
      } else {
        streetPts[0] = boardPt;
      }
      const lastIdx = streetPts.length - 1;
      if (getDistance(streetPts[lastIdx][0], streetPts[lastIdx][1], alightPt[0], alightPt[1]) > 2) {
        streetPts.push(alightPt);
      } else {
        streetPts[lastIdx] = alightPt;
      }

      transitStreetGeometryCache.set(cacheKey, streetPts);
      return streetPts;
    } catch (err: any) {
      if (signal?.aborted) {
        const abortErr = new Error('Aborted');
        abortErr.name = 'AbortError';
        throw abortErr;
      }
      lastError = err;
      if (attempt === 1) {
        console.error('[SafePath MHD] Selhal výpočet reálné uliční OSRM geometrie pro MHD (pokus 1/2), spouštím retry:', err);
      } else {
        console.error('[SafePath MHD] Opakovaný pokus (retry) o získání uliční geometrie MHD z OSRM selhal:', err);
      }
    } finally {
      clearTimeout(timeoutId);
      signal?.removeEventListener('abort', onParentAbort);
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error('Nepodařilo se získat reálnou uliční geometrii MHD z OSRM.');
}

/**
 * Ukotví pěší úsek přesně na souřadnice startu/zastávky/cíle a ořízne drobné koncové přestřely u zastávky.
 */
function anchorWalkSegmentToStop(
  rawGeom: [number, number][],
  exactStart: [number, number],
  exactEnd: [number, number],
  mode: 'to-board-stop' | 'from-alight-stop'
): [number, number][] {
  const pts: [number, number][] = Array.isArray(rawGeom)
    ? rawGeom
        .filter((p) => Array.isArray(p) && p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]))
        .map(([lat, lng]) => [lat, lng] as [number, number])
    : [];

  if (pts.length === 0) {
    return [exactStart, exactEnd];
  }

  if (mode === 'to-board-stop') {
    // Ořízneme koncový přestřel za nástupní zastávkou (max posledních 3 bodů do 80 m od zastávky)
    while (pts.length > 2 && pts.length >= 3) {
      const n = pts.length;
      const distPrev = getDistance(pts[n - 2][0], pts[n - 2][1], exactEnd[0], exactEnd[1]);
      const distLast = getDistance(pts[n - 1][0], pts[n - 1][1], exactEnd[0], exactEnd[1]);
      if (distPrev < 85 && distPrev < distLast) {
        pts.pop();
        continue;
      }
      break;
    }
    pts[0] = exactStart;
    if (getDistance(pts[pts.length - 1][0], pts[pts.length - 1][1], exactEnd[0], exactEnd[1]) > 1) {
      pts.push(exactEnd);
    } else {
      pts[pts.length - 1] = exactEnd;
    }
    return pts;
  }

  // Ořízneme počáteční přestřel před výstupní zastávkou (max prvních 3 bodů do 85 m od zastávky)
  while (pts.length > 2) {
    const distFirst = getDistance(pts[0][0], pts[0][1], exactStart[0], exactStart[1]);
    const distSecond = getDistance(pts[1][0], pts[1][1], exactStart[0], exactStart[1]);
    if (distSecond < 85 && distSecond < distFirst) {
      pts.shift();
      continue;
    }
    break;
  }
  if (getDistance(pts[0][0], pts[0][1], exactStart[0], exactStart[1]) > 1) {
    pts.unshift(exactStart);
  } else {
    pts[0] = exactStart;
  }
  pts[pts.length - 1] = exactEnd;
  return pts;
}

/**
 * Spočítá nejmenší vzdálenost bodu [ptLat, ptLng] k úseku trasy MHD po opuštění nástupní zastávky
 * (t >= 0.08 na prvním segmentu nebo libovolný navazující segment) v metrech.
 */
function distancePointPastBoardingToCorridorMeters(
  ptLat: number,
  ptLng: number,
  poly: [number, number][],
  fromEndInstead: boolean = false
): number {
  if (poly.length < 2) return Infinity;
  const ordered = fromEndInstead ? [...poly].reverse() : poly;
  const cosLat = Math.cos((ptLat * Math.PI) / 180);
  const px = ptLng * 111320 * cosLat;
  const py = ptLat * 111320;
  let minD = Infinity;

  for (let i = 1; i < ordered.length; i++) {
    const ax = ordered[i - 1][1] * 111320 * cosLat;
    const ay = ordered[i - 1][0] * 111320;
    const bx = ordered[i][1] * 111320 * cosLat;
    const by = ordered[i][0] * 111320;
    const dx = bx - ax;
    const dy = by - ay;
    const lenSq = dx * dx + dy * dy;
    if (lenSq <= 0) continue;

    const rawT = ((px - ax) * dx + (py - ay) * dy) / lenSq;
    // Na prvním segmentu bereme v úvahu až směr jízdy za zastávkou (t >= 0.08)
    const minT = i === 1 ? 0.08 : 0;
    if (i === 1 && rawT < minT) continue;
    const clampedT = Math.max(minT, Math.min(1, rawT));
    const projX = ax + clampedT * dx;
    const projY = ay + clampedT * dy;
    const d = Math.hypot(px - projX, py - projY);
    if (d < minD) minD = d;
  }
  return minD;
}

/**
 * Vybere nejlepší dvojici nástupní a výstupní zastávky v Praze s preferencí
 * směru k cíli (penalizace vracení se proti cíli a míjení výchozího bodu),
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

  const startCandidates = withStartDist.filter((x) => x.dist <= 1600).slice(0, 10);
  const endCandidates = withEndDist.filter((x) => x.dist <= 1600).slice(0, 10);

  const sPool = startCandidates.length > 0 ? startCandidates : withStartDist.slice(0, 4);
  const ePool = endCandidates.length > 0 ? endCandidates : withEndDist.slice(0, 4);

  const directDist = getDistance(startLat, startLng, endLat, endLng);
  if (directDist <= 0) return null;

  const midLatRad = (((startLat + endLat) / 2) * Math.PI) / 180;
  const cosLat = Math.cos(midLatRad);
  const forwardVecX = (endLng - startLng) * 111320 * cosLat;
  const forwardVecY = (endLat - startLat) * 111320;
  const forwardLen = Math.hypot(forwardVecX, forwardVecY) || directDist;
  const ux = forwardVecX / forwardLen;
  const uy = forwardVecY / forwardLen;
  const walkMetersPerMin = (WALK_SPEED_KMH * 1000) / 60;

  let bestScore = Infinity;
  let bestPair: { boardStop: PragueTransitStop; alightStop: PragueTransitStop; sharedLines: string[] } | null = null;

  for (const sItem of sPool) {
    // Projekce pohybu START -> nástupní zastávka ve směru k cíli (záporná hodnota = chůze zpět proti cíli)
    const sbX = (sItem.stop.lng - startLng) * 111320 * cosLat;
    const sbY = (sItem.stop.lat - startLat) * 111320;
    const boardProjMeters = sbX * ux + sbY * uy;

    for (const eItem of ePool) {
      if (sItem.stop.id === eItem.stop.id) continue;

      const rideDistDirect = getDistance(sItem.stop.lat, sItem.stop.lng, eItem.stop.lat, eItem.stop.lng);
      if (rideDistDirect < 280) continue;
      if (sItem.dist + eItem.dist >= directDist * 1.15) continue;

      const sharedLines = sItem.stop.lines.filter((line) => eItem.stop.lines.includes(line));
      const hasDirectMetro = sharedLines.some((l) => l === 'A' || l === 'B' || l === 'C');
      const hasDirectLine = sharedLines.length > 0;

      const corridorCoords = buildTransitCorridorWaypoints(sItem.stop, eItem.stop, sharedLines);
      let corridorRideDist = 0;
      for (let i = 1; i < corridorCoords.length; i++) {
        corridorRideDist += getDistance(
          corridorCoords[i - 1][0],
          corridorCoords[i - 1][1],
          corridorCoords[i][0],
          corridorCoords[i][1]
        );
      }
      corridorRideDist = Math.max(corridorRideDist, rideDistDirect);

      const walkMin = (sItem.dist + eItem.dist) / walkMetersPerMin;
      const rideSpeed = hasDirectMetro ? METRO_SPEED_KMH : SURFACE_TRANSIT_SPEED_KMH;
      const rideMin = corridorRideDist / ((rideSpeed * 1000) / 60);
      const waitAndTransferPenalty = hasDirectLine ? (hasDirectMetro ? 3 : 4) : 32;
      const cameraBonus = Math.min(2.5, (sItem.stop.mksCamerasCount + eItem.stop.mksCamerasCount) * 0.25);

      // Penalizace za vracení se proti směru cíle k nástupní zastávce (chůze zpět + jízda zpět kolem START)
      let directionalPenalty = 0;
      if (boardProjMeters < -40) {
        const backtrackMeters = -boardProjMeters;
        directionalPenalty += (backtrackMeters * 2.0) / walkMetersPerMin;
        const passByStartDist = distancePointPastBoardingToCorridorMeters(startLat, startLng, corridorCoords, false);
        if (passByStartDist < sItem.dist * 0.85) {
          directionalPenalty += 10;
        }
      }

      // Symetrická penalizace přestřelení výstupní zastávky až za CÍL
      const eaX = (eItem.stop.lng - endLng) * 111320 * cosLat;
      const eaY = (eItem.stop.lat - endLat) * 111320;
      const alightOvershootMeters = eaX * ux + eaY * uy;
      if (alightOvershootMeters > 40) {
        directionalPenalty += (alightOvershootMeters * 1.8) / walkMetersPerMin;
        const passByEndDist = distancePointPastBoardingToCorridorMeters(endLat, endLng, corridorCoords, true);
        if (passByEndDist < eItem.dist * 0.85) {
          directionalPenalty += 8;
        }
      }

      const score = walkMin * 1.35 + rideMin + waitAndTransferPenalty + directionalPenalty - cameraBonus;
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

  // Kontrola velmi krátké vzdálenosti (~500 m): v takovém případě je čistá chůze rychlejší než čekání na MHD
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
    if (walkRoute.totalDistance < 650 || directMeters < 500) {
      const dummyStop = PRAGUE_TRANSIT_STOPS[0];
      return {
        isShortWalkFaster: true,
        shortWalkNotice: `Trasa je kratší než 500 m (${Math.round(walkRoute.totalDistance)} m, cca ${walkRoute.duration} min) – automaticky přepnuto na čistou chůzi bez čekání na MHD.`,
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
  const transitWaypoints = buildTransitCorridorWaypoints(boardStop, alightStop, sharedLines);

  // Paralelní výpočet obou pěších úseků a husté reálné uliční geometrie MHD úseku přes OSRM waypointy
  const [walk1Res, transitCoords, walk2Res] = await Promise.all([
    fetchOSRMRoute(startLat, startLng, boardStop.lat, boardStop.lng, safetyNodes, timeOfDay, profiles, activeMode, signal),
    fetchTransitStreetGeometry(transitWaypoints, signal),
    fetchOSRMRoute(alightStop.lat, alightStop.lng, endLat, endLng, safetyNodes, timeOfDay, profiles, activeMode, signal)
  ]);

  const walk1Coords = anchorWalkSegmentToStop(
    walk1Res.routeA.geometry || [],
    [startLat, startLng],
    [boardStop.lat, boardStop.lng],
    'to-board-stop'
  );
  const walk2Coords = anchorWalkSegmentToStop(
    walk2Res.routeA.geometry || [],
    [alightStop.lat, alightStop.lng],
    [endLat, endLng],
    'from-alight-stop'
  );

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
    walk1Coords,
    transitCoords,
    walk2Coords,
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
