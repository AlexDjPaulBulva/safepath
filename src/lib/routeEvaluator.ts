import staticSafetyData from '../data/pragueStaticSafety.json';
import { getAllPragueHazards } from '../components/map/MapCore';
import { OSMSurveillanceFeature } from './osm-surveillance-harvester';
import { getSafetyDataFusion } from './safetyDataFusion';
import { RouteResult } from './routing';
import { TransitRouteResult } from './transitRouting';

export interface ModeSafetyEvaluation {
  hazardsCount: number;
  lightingPercent: number;
  camerasCount: number;
  walkingMinutes: number;
  totalMinutes: number;
  distanceMeters: number;
  safetyScore: number;
}

export interface SmartSafetyRecommendation {
  recommendedMode: 'walk' | 'transit';
  reason: string;
  walkEval: ModeSafetyEvaluation;
  transitEval: ModeSafetyEvaluation;
}

const WALK_HAZARD_CORRIDOR_METERS = 120;
const WALK_CAMERA_CORRIDOR_METERS = 55;

function computeSegmentsBBox(segments: [number, number][][]) {
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLng = Infinity;
  let maxLng = -Infinity;
  for (const seg of segments) {
    for (const [lat, lng] of seg) {
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
      if (lng < minLng) minLng = lng;
      if (lng > maxLng) maxLng = lng;
    }
  }
  return { minLat, maxLat, minLng, maxLng };
}

function minDistancePointToSegmentsMeters(
  ptLat: number,
  ptLng: number,
  segments: [number, number][][]
): number {
  const cosLat = Math.cos((ptLat * Math.PI) / 180);
  const px = ptLng * 111320 * cosLat;
  const py = ptLat * 111320;
  let minDist = Infinity;

  for (const seg of segments) {
    for (let i = 1; i < seg.length; i++) {
      const a = seg[i - 1];
      const b = seg[i];
      const ax = a[1] * 111320 * cosLat;
      const ay = a[0] * 111320;
      const bx = b[1] * 111320 * cosLat;
      const by = b[0] * 111320;
      const dx = bx - ax;
      const dy = by - ay;
      const lenSq = dx * dx + dy * dy;
      const t = lenSq > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq)) : 0;
      const d = Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
      if (d < minDist) minDist = d;
    }
  }
  return minDist;
}

function formatRiskPhraseInstrumental(count: number): string {
  if (count === 1) return 's 1 rizikem';
  if (count >= 2 && count <= 4) return `se ${count} riziky`;
  return `s ${count} riziky`;
}

function scoreModeSafety(params: {
  hazardsCount: number;
  lightingPercent: number;
  camerasCount: number;
  walkingMinutes: number;
  timeOfDay: number;
  isChildMode: boolean;
}): number {
  const isNight = params.timeOfDay >= 17 || params.timeOfDay <= 6;
  let score = 90;

  // 1. Nejvyšší penalizace: riziková místa (červené vykřičníky) podél pěších úseků
  score -= Math.min(60, params.hazardsCount * 11);

  // 2. Procento THMP osvětlení pěších úseků (vyšší váha večer a v noci)
  const lightingWeight = isNight ? 0.35 : 0.16;
  score -= (100 - params.lightingPercent) * lightingWeight;

  // 3. Bonus za MKS kamery na trase / zastávkách
  score += Math.min(12, params.camerasCount * 1.5);

  // 4. Mírná penalizace dlouhé chůze nad 15 min v režimu „Malé děti“ oproti MHD
  if (params.isChildMode && params.walkingMinutes > 15) {
    score -= Math.min(14, (params.walkingMinutes - 15) * 0.9);
  }

  return Math.max(0, Math.min(100, Math.round(score)));
}

/**
 * Vyhodnotí stejná bezpečnostní kritéria pro zadané pěší úseky trasy (`[lat, lng][][]`).
 */
export function evaluateWalkingCorridorSafety(params: {
  walkSegments: [number, number][][];
  walkingMinutes: number;
  totalMinutes: number;
  distanceMeters: number;
  timeOfDay: number;
  isChildMode: boolean;
  osmCameras?: OSMSurveillanceFeature[];
  extraCamerasCount?: number;
}): ModeSafetyEvaluation {
  const validSegments = params.walkSegments.filter((s) => Array.isArray(s) && s.length >= 2);
  if (validSegments.length === 0) {
    return {
      hazardsCount: 0,
      lightingPercent: 95,
      camerasCount: params.extraCamerasCount || 0,
      walkingMinutes: params.walkingMinutes,
      totalMinutes: params.totalMinutes,
      distanceMeters: params.distanceMeters,
      safetyScore: scoreModeSafety({
        hazardsCount: 0,
        lightingPercent: 95,
        camerasCount: params.extraCamerasCount || 0,
        walkingMinutes: params.walkingMinutes,
        timeOfDay: params.timeOfDay,
        isChildMode: params.isChildMode
      })
    };
  }

  const bbox = computeSegmentsBBox(validSegments);
  const padLat = 0.0018; // ~200 m
  const padLng = 0.0028;

  // Počet rizikových míst (červených vykřičníků) podél pěších úseků
  const hazards = getAllPragueHazards();
  let hazardsCount = 0;
  for (const h of hazards) {
    if (
      h.lat < bbox.minLat - padLat ||
      h.lat > bbox.maxLat + padLat ||
      h.lng < bbox.minLng - padLng ||
      h.lng > bbox.maxLng + padLng
    ) {
      continue;
    }
    if (minDistancePointToSegmentsMeters(h.lat, h.lng, validSegments) <= WALK_HAZARD_CORRIDOR_METERS) {
      hazardsCount++;
    }
  }

  // Reálné THMP osvětlení napříč pěšími úseky (segment po segmentu bez spojování walk1 a walk2)
  const fusion = getSafetyDataFusion();
  let litPointsTotal = 0;
  let samplePointsTotal = 0;
  for (const seg of validSegments) {
    const lightingEval = fusion.calculateLightingCoverage(seg);
    litPointsTotal += lightingEval.litPointsCount;
    samplePointsTotal += lightingEval.totalPointsCount;
  }
  const lightingPercent = samplePointsTotal > 0
    ? Math.round((litPointsTotal / samplePointsTotal) * 100)
    : 95;

  // Počet MKS kamer podél pěších úseků + zastávkové kamery
  const camPadLat = 0.0008;
  const camPadLng = 0.0012;
  let routeCameras = 0;
  const staticCams = Array.isArray((staticSafetyData as any)?.cameras) ? (staticSafetyData as any).cameras : [];
  for (const c of staticCams) {
    const lat = Number(c.lat ?? c.latitude);
    const lng = Number(c.lng ?? c.longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    if (lat < bbox.minLat - camPadLat || lat > bbox.maxLat + camPadLat || lng < bbox.minLng - camPadLng || lng > bbox.maxLng + camPadLng) {
      continue;
    }
    if (minDistancePointToSegmentsMeters(lat, lng, validSegments) <= WALK_CAMERA_CORRIDOR_METERS) {
      routeCameras++;
    }
  }
  if (Array.isArray(params.osmCameras)) {
    for (const oc of params.osmCameras) {
      if (oc.lat < bbox.minLat - camPadLat || oc.lat > bbox.maxLat + camPadLat || oc.lng < bbox.minLng - camPadLng || oc.lng > bbox.maxLng + camPadLng) {
        continue;
      }
      if (minDistancePointToSegmentsMeters(oc.lat, oc.lng, validSegments) <= WALK_CAMERA_CORRIDOR_METERS) {
        routeCameras++;
      }
    }
  }

  const camerasCount = routeCameras + (params.extraCamerasCount || 0);
  const safetyScore = scoreModeSafety({
    hazardsCount,
    lightingPercent,
    camerasCount,
    walkingMinutes: params.walkingMinutes,
    timeOfDay: params.timeOfDay,
    isChildMode: params.isChildMode
  });

  return {
    hazardsCount,
    lightingPercent,
    camerasCount,
    walkingMinutes: params.walkingMinutes,
    totalMinutes: params.totalMinutes,
    distanceMeters: params.distanceMeters,
    safetyScore
  };
}

/**
 * Porovná varianty `Pěšky` a `MHD + pěšky` a vybere bezpečnější výchozí režim dopravy (Smart Safety Auto-Select).
 */
export function evaluateAndRecommendTravelMode(params: {
  walkRoute: RouteResult;
  transitRoute: TransitRouteResult;
  osmCameras?: OSMSurveillanceFeature[];
  timeOfDay: number;
  isChildMode: boolean;
}): SmartSafetyRecommendation {
  const walkGeometry = Array.isArray(params.walkRoute.geometry) ? params.walkRoute.geometry : [];
  const walkEval = evaluateWalkingCorridorSafety({
    walkSegments: [walkGeometry],
    walkingMinutes: params.walkRoute.duration,
    totalMinutes: params.walkRoute.duration,
    distanceMeters: Math.round(params.walkRoute.totalDistance || params.walkRoute.distance * 1000),
    timeOfDay: params.timeOfDay,
    isChildMode: params.isChildMode,
    osmCameras: params.osmCameras,
    extraCamerasCount: 0
  });

  const transitWalkSegs = params.transitRoute.isShortWalkFaster
    ? [params.transitRoute.walk1Coords || walkGeometry]
    : [params.transitRoute.walk1Coords || [], params.transitRoute.walk2Coords || []];

  const transitEval = evaluateWalkingCorridorSafety({
    walkSegments: transitWalkSegs,
    walkingMinutes: params.transitRoute.isShortWalkFaster
      ? params.transitRoute.totalMinutes
      : params.transitRoute.walk1Minutes + params.transitRoute.walk2Minutes,
    totalMinutes: params.transitRoute.totalMinutes,
    distanceMeters: Math.round((params.transitRoute.totalDistanceKm || 0) * 1000),
    timeOfDay: params.timeOfDay,
    isChildMode: params.isChildMode,
    osmCameras: params.osmCameras,
    extraCamerasCount: params.transitRoute.totalCamerasOnStops || 0
  });

  // 1. Pravidlo: Pěší trasa < 600 m a 0 rizikových bodů -> Pěšky
  if (walkEval.distanceMeters < 600 && walkEval.hazardsCount === 0) {
    return {
      recommendedMode: 'walk',
      reason: 'Automaticky vybráno Pěšky: krátká trasa pod 600 m bez rizikových míst.',
      walkEval,
      transitEval
    };
  }

  // Pokud u extrémně krátké trasy MHD nemá reálnou zastávkovou výhodu, doporučujeme Pěšky
  if (params.transitRoute.isShortWalkFaster) {
    return {
      recommendedMode: 'walk',
      reason: walkEval.hazardsCount === 0
        ? 'Automaticky vybráno Pěšky: rychlejší a stejně bezpečná cesta.'
        : 'Automaticky vybráno Pěšky: přímá chůze je rychlejší než čekání na MHD.',
      walkEval,
      transitEval
    };
  }

  // 2. Pravidlo: Pěšky má >= safetyScore než MHD + pěšky A je rychlejší nebo max o 3 min pomalejší -> Pěšky
  if (
    walkEval.safetyScore >= transitEval.safetyScore &&
    walkEval.totalMinutes <= transitEval.totalMinutes + 3
  ) {
    const timeReason =
      walkEval.totalMinutes <= transitEval.totalMinutes
        ? 'rychlejší a stejně bezpečná cesta'
        : 'nejbezpečnější cesta při srovnatelném čase';
    return {
      recommendedMode: 'walk',
      reason: `Automaticky vybráno Pěšky: ${timeReason}.`,
      walkEval,
      transitEval
    };
  }

  // 3. Pravidlo: Jinak je bezpečnější MHD + pěšky
  let mhdWhy = `vyšší bezpečnostní skóre (${transitEval.safetyScore} b. vs ${walkEval.safetyScore} b.)`;
  if (walkEval.hazardsCount > transitEval.hazardsCount && walkEval.hazardsCount > 0) {
    mhdWhy = `bezpečnější než pěší trasa ${formatRiskPhraseInstrumental(walkEval.hazardsCount)}`;
  } else if (walkEval.lightingPercent + 8 < transitEval.lightingPercent) {
    mhdWhy = 'lépe osvětlené pěší úseky oproti celé cestě pěšky';
  } else if (params.isChildMode && walkEval.walkingMinutes > 15 && transitEval.walkingMinutes <= walkEval.walkingMinutes - 3) {
    mhdWhy = `kratší a šetrnější chůze (${transitEval.walkingMinutes} min oproti ${walkEval.walkingMinutes} min pěšky)`;
  }

  return {
    recommendedMode: 'transit',
    reason: `Automaticky vybráno MHD: ${mhdWhy}.`,
    walkEval,
    transitEval
  };
}
