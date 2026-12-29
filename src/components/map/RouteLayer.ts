import * as maplibregl from 'maplibre-gl';
import { ensureBaseStyleAndLayers } from './MapCore';

export const TRANSIT_ROUTE_SOURCE_ID = 'transit-route-source';
export const TRANSIT_ROUTE_CASING_LAYER_ID = 'transit-route-casing';
export const TRANSIT_ROUTE_CORE_LAYER_ID = 'transit-route-core';
export const TRANSIT_WALK2_SOURCE_ID = 'transit-walk2-source';
export const TRANSIT_WALK2_GLOW_LAYER_ID = 'transit-walk2-glow';
export const TRANSIT_WALK2_CORE_LAYER_ID = 'transit-walk2-core';
export const TRANSIT_STOPS_SOURCE_ID = 'transit-stops-source';
export const TRANSIT_STOPS_CIRCLE_LAYER_ID = 'transit-stops-circle';
export const TRANSIT_STOPS_LABEL_LAYER_ID = 'transit-stops-label';
export const SOS_ROUTE_SOURCE_ID = 'sos-emergency-route-source';
export const SOS_ROUTE_CASING_LAYER_ID = 'sos-emergency-route-casing';
export const SOS_ROUTE_CORE_LAYER_ID = 'sos-emergency-route-core';
export const SOS_TARGET_POINT_SOURCE_ID = 'sos-target-point-source';
export const SOS_TARGET_POINT_LAYER_ID = 'sos-target-point-layer';
export const SOS_TARGET_LABEL_LAYER_ID = 'sos-target-label-layer';

export const OFFICIAL_METRO_COLORS = {
  A: '#00A562',
  B: '#F8B322',
  C: '#CF003D',
  SURFACE: '#2563EB'
} as const;

export function resolveOfficialTransitColor(lineLabel?: string, explicitColor?: string): string {
  if (lineLabel) {
    if (/\bMetro\s*A\b/i.test(lineLabel)) return OFFICIAL_METRO_COLORS.A;
    if (/\bMetro\s*B\b/i.test(lineLabel)) return OFFICIAL_METRO_COLORS.B;
    if (/\bMetro\s*C\b/i.test(lineLabel)) return OFFICIAL_METRO_COLORS.C;
  }
  return explicitColor || OFFICIAL_METRO_COLORS.SURFACE;
}

/**
 * Normalizuje a ověří pole souřadnic pro MapLibre GeoJSON.
 * MapLibre vyžaduje formát [lng, lat].
 * Pokud souřadnice přijdou jako [lat, lng] (v ČR lat cca 48-51, lng 12-19), automaticky je přehodí.
 */
export function normalizeRouteCoords(raw: any[]): [number, number][] {
  if (!raw || !Array.isArray(raw)) return [];

  const cleaned = raw
    .map((p: any) => {
      if (!p) return null;
      let lng: number;
      let lat: number;

      if (Array.isArray(p)) {
        if (p.length < 2) return null;
        const v0 = Number(p[0]);
        const v1 = Number(p[1]);
        if (!Number.isFinite(v0) || !Number.isFinite(v1)) return null;

        if (v0 > 30) {
          lat = v0;
          lng = v1;
        } else {
          lng = v0;
          lat = v1;
        }
      } else if (typeof p === 'object') {
        const pLat = Number(p.lat ?? p.latitude);
        const pLng = Number(p.lng ?? p.longitude ?? p.lon);
        if (!Number.isFinite(pLat) || !Number.isFinite(pLng)) return null;
        lat = pLat;
        lng = pLng;
      } else {
        return null;
      }

      if (lng < -180 || lng > 180 || lat < -90 || lat > 90) return null;
      return [lng, lat] as [number, number];
    })
    .filter((pt): pt is [number, number] => pt !== null);

  if (cleaned.length < 2) return cleaned;

  const deduped: [number, number][] = [cleaned[0]];
  for (let i = 1; i < cleaned.length - 1; i++) {
    const prev = deduped[deduped.length - 1];
    const curr = cleaned[i];
    if (Math.hypot(curr[0] - prev[0], curr[1] - prev[1]) > 0.000003) {
      deduped.push(curr);
    }
  }
  const finalPt = cleaned[cleaned.length - 1];
  const lastDeduped = deduped[deduped.length - 1];
  if (Math.hypot(finalPt[0] - lastDeduped[0], finalPt[1] - lastDeduped[1]) > 0.0000001 || deduped.length < 2) {
    deduped.push(finalPt);
  }

  return deduped.length >= 2 ? deduped : cleaned;
}

// Výchozí hodnoty vrstev pěší trasy (čisté GPU line + line-dasharray bez těžkého symbol workeru)
const DEFAULT_GLOW_OPACITY = 0.90;
const DEFAULT_GLOW_BLUR = 0.4;
const DEFAULT_CORE_OPACITY = 1.0;

const lastRouteCoordsSignature = new WeakMap<maplibregl.Map, string>();
const lastWalk2Signature = new WeakMap<maplibregl.Map, string>();
const lastTransitSignature = new WeakMap<maplibregl.Map, string>();
const lastSosSignature = new WeakMap<maplibregl.Map, string>();

const PEDESTRIAN_GLOW_WIDTH_EXPR: maplibregl.ExpressionSpecification = [
  'interpolate',
  ['linear'],
  ['zoom'],
  10, 7.5,
  12, 8.8,
  14, 10.2,
  16, 11.5,
  18, 12.8
];

const PEDESTRIAN_DASH_WIDTH_EXPR: maplibregl.ExpressionSpecification = [
  'interpolate',
  ['linear'],
  ['zoom'],
  10, 4.4,
  12, 5.2,
  14, 6.2,
  16, 7.2,
  18, 8.2
];

const PEDESTRIAN_ENDPOINT_RADIUS_EXPR: maplibregl.ExpressionSpecification = [
  'interpolate',
  ['linear'],
  ['zoom'],
  10, 2.8,
  12, 3.2,
  14, 3.8,
  16, 4.2,
  18, 4.8
];

function computeSegmentsSignature(segments: [number, number][][]): string {
  if (!segments || segments.length === 0) return 'empty';
  return segments
    .map((coords) => {
      if (!coords || coords.length < 2) return '0';
      const first = coords[0];
      const mid = coords[Math.floor(coords.length / 2)];
      const last = coords[coords.length - 1];
      return `${coords.length}:${first[0].toFixed(6)},${first[1].toFixed(6)}|${mid[0].toFixed(6)},${mid[1].toFixed(6)}|${last[0].toFixed(6)},${last[1].toFixed(6)}`;
    })
    .join(';');
}

const ROUTE_LAYER_Z_ORDER = [
  TRANSIT_ROUTE_CASING_LAYER_ID,
  TRANSIT_ROUTE_CORE_LAYER_ID,
  'safe-route-glow',
  'safe-route-core',
  TRANSIT_WALK2_GLOW_LAYER_ID,
  TRANSIT_WALK2_CORE_LAYER_ID,
  'safe-route-endpoints',
  TRANSIT_STOPS_CIRCLE_LAYER_ID,
  TRANSIT_STOPS_LABEL_LAYER_ID,
  SOS_ROUTE_CASING_LAYER_ID,
  SOS_ROUTE_CORE_LAYER_ID,
  SOS_TARGET_POINT_LAYER_ID,
  SOS_TARGET_LABEL_LAYER_ID
];

function ensureRouteLayerOrder(map: maplibregl.Map): void {
  if (!map || !map.getStyle()) return;
  try {
    const existing = ROUTE_LAYER_Z_ORDER.filter((id) => Boolean(map.getLayer(id)));
    if (existing.length < 2) return;
    const layers = map.getStyle()?.layers || [];
    let lastPos = -1;
    let outOfOrder = false;
    for (const id of existing) {
      const idx = layers.findIndex((l) => l.id === id);
      if (idx < lastPos) {
        outOfOrder = true;
        break;
      }
      lastPos = idx;
    }
    if (outOfOrder) {
      for (const id of existing) {
        map.moveLayer(id);
      }
    }
  } catch {
    // Ignorovat při přechodné změně stylu
  }
}

export function resetRouteRenderCache(map?: maplibregl.Map | null): void {
  if (map) {
    lastRouteCoordsSignature.delete(map);
    lastWalk2Signature.delete(map);
    lastTransitSignature.delete(map);
    lastSosSignature.delete(map);
  }
}

export function ensureRouteVisibilityAndIcons(map?: maplibregl.Map | null): void {
  if (!map || !map.getStyle()) return;
  try {
    ensureRouteLayerOrder(map);

    const layersToEnsure = [
      'safe-route-glow',
      'safe-route-core',
      TRANSIT_WALK2_GLOW_LAYER_ID,
      TRANSIT_WALK2_CORE_LAYER_ID,
      'safe-route-endpoints',
      TRANSIT_ROUTE_CASING_LAYER_ID,
      TRANSIT_ROUTE_CORE_LAYER_ID,
      TRANSIT_STOPS_CIRCLE_LAYER_ID,
      TRANSIT_STOPS_LABEL_LAYER_ID,
      SOS_ROUTE_CASING_LAYER_ID,
      SOS_ROUTE_CORE_LAYER_ID,
      SOS_TARGET_POINT_LAYER_ID,
      SOS_TARGET_LABEL_LAYER_ID
    ];
    let repaired = false;
    for (const layerId of layersToEnsure) {
      if (map.getLayer(layerId) && map.getLayoutProperty(layerId, 'visibility') !== 'visible') {
        map.setLayoutProperty(layerId, 'visibility', 'visible');
        repaired = true;
      }
    }
    if (repaired) {
      map.triggerRepaint();
    }
  } catch {
    // Ignorovat při přechodném stavu mapy
  }
}

// Správa animační smyčky dýchání (pulse) pouze pro výpočty trasy trvající skutečně > 1000 ms
let breathingAnimationId: number | null = null;
let breathingStartTime = 0;
let activeBreathingMap: maplibregl.Map | null = null;
let activeBreathingRequestId: number | null = null;
let breathingDelayTimer: ReturnType<typeof setTimeout> | null = null;

/**
 * Zastaví čekací časovač i běžící animační smyčku dýchání trasy a vrátí paint vlastnosti vrstev do výchozího stavu.
 */
export function stopRouteBreathing(map?: maplibregl.Map | null) {
  if (breathingDelayTimer !== null) {
    clearTimeout(breathingDelayTimer);
    breathingDelayTimer = null;
  }
  if (breathingAnimationId !== null) {
    cancelAnimationFrame(breathingAnimationId);
    breathingAnimationId = null;
  }
  activeBreathingRequestId = null;
  const targetMap = map || activeBreathingMap;
  activeBreathingMap = null;

  if (targetMap && targetMap.getStyle()) {
    try {
      if (targetMap.getLayer('safe-route-glow')) {
        targetMap.setPaintProperty('safe-route-glow', 'line-opacity', DEFAULT_GLOW_OPACITY);
        targetMap.setPaintProperty('safe-route-glow', 'line-blur', DEFAULT_GLOW_BLUR);
      }
      if (targetMap.getLayer('safe-route-core')) {
        targetMap.setPaintProperty('safe-route-core', 'line-opacity', DEFAULT_CORE_OPACITY);
      }
      if (targetMap.getLayer(TRANSIT_WALK2_GLOW_LAYER_ID)) {
        targetMap.setPaintProperty(TRANSIT_WALK2_GLOW_LAYER_ID, 'line-opacity', DEFAULT_GLOW_OPACITY);
      }
      if (targetMap.getLayer(TRANSIT_WALK2_CORE_LAYER_ID)) {
        targetMap.setPaintProperty(TRANSIT_WALK2_CORE_LAYER_ID, 'line-opacity', DEFAULT_CORE_OPACITY);
      }
    } catch {
      // Ignorovat při změně stylu
    }
  }
}

/**
 * Spustí jemnou animaci dýchání při výpočtech trasy > 1000 ms.
 */
export function startRouteBreathing(map: maplibregl.Map) {
  if (!map) return;
  if (breathingAnimationId !== null && activeBreathingMap === map) {
    return;
  }

  stopRouteBreathing(map);

  activeBreathingMap = map;
  breathingStartTime = performance.now();

  const step = () => {
    if (!activeBreathingMap || activeBreathingMap !== map || !(map as any)._container) {
      stopRouteBreathing(map);
      return;
    }

    if (!map.getStyle() || !map.getLayer('safe-route-glow') || !map.getLayer('safe-route-core')) {
      stopRouteBreathing(map);
      return;
    }

    try {
      const elapsed = performance.now() - breathingStartTime;
      const wave = (Math.sin((elapsed / 1000) * Math.PI * 1.33) + 1) / 2;

      const currentGlowOpacity = 0.4 + wave * 0.45;
      const currentCoreOpacity = 0.55 + wave * 0.45;

      map.setPaintProperty('safe-route-glow', 'line-opacity', currentGlowOpacity);
      map.setPaintProperty('safe-route-core', 'line-opacity', currentCoreOpacity);

      breathingAnimationId = requestAnimationFrame(step);
    } catch {
      stopRouteBreathing(map);
    }
  };

  breathingAnimationId = requestAnimationFrame(step);
}

/**
 * Naplánuje animaci dýchání trasy s ochranou: spustí se pouze pokud výpočet trvá > 1000 ms.
 */
export function scheduleRouteBreathing(map: maplibregl.Map, requestId: number, currentCoords?: [number, number][]) {
  stopRouteBreathing(map);
  if (!currentCoords || currentCoords.length < 2) {
    return;
  }
  activeBreathingRequestId = requestId;

  breathingDelayTimer = setTimeout(() => {
    if (activeBreathingRequestId === requestId && map && map.getStyle()) {
      if (map.getLayer('safe-route-glow') && map.getLayer('safe-route-core')) {
        startRouteBreathing(map);
      }
    }
  }, 1000);
}

export function isRouteBreathing(): boolean {
  return breathingAnimationId !== null;
}

/**
 * Sdílený pomocník pro vytvoření/aktualizaci jedné samostatné GeoJSON pěší vrstvy (zelená tečkovaná čára + bílý podklad).
 */
function ensureDottedWalkSegmentLayers(
  map: maplibregl.Map,
  sourceId: string,
  glowLayerId: string,
  coreLayerId: string,
  geojsonData: GeoJSON.FeatureCollection<GeoJSON.LineString>,
  glowOpacity: number,
  coreOpacity: number,
  needsDataUpdate: boolean
): void {
  if (needsDataUpdate) {
    const source = map.getSource(sourceId) as maplibregl.GeoJSONSource | undefined;
    if (!source) {
      map.addSource(sourceId, { type: 'geojson', data: geojsonData });
    } else {
      source.setData(geojsonData);
    }
  }

  if (!map.getLayer(glowLayerId)) {
    map.addLayer({
      id: glowLayerId,
      type: 'line',
      source: sourceId,
      layout: {
        'line-join': 'round',
        'line-cap': 'round',
        'visibility': 'visible'
      },
      paint: {
        'line-color': '#ffffff',
        'line-opacity': glowOpacity,
        'line-blur': DEFAULT_GLOW_BLUR,
        'line-width': PEDESTRIAN_GLOW_WIDTH_EXPR
      }
    });
  } else {
    if (map.getLayoutProperty(glowLayerId, 'visibility') !== 'visible') {
      map.setLayoutProperty(glowLayerId, 'visibility', 'visible');
    }
    map.setPaintProperty(glowLayerId, 'line-opacity', glowOpacity);
  }

  const existingCore = map.getLayer(coreLayerId);
  if (existingCore && existingCore.type !== 'line') {
    map.removeLayer(coreLayerId);
  }

  if (!map.getLayer(coreLayerId)) {
    map.addLayer({
      id: coreLayerId,
      type: 'line',
      source: sourceId,
      layout: {
        'line-join': 'round',
        'line-cap': 'round',
        'visibility': 'visible'
      },
      paint: {
        'line-color': '#059669',
        'line-width': PEDESTRIAN_DASH_WIDTH_EXPR,
        'line-dasharray': [0.05, 1.65],
        'line-opacity': coreOpacity
      }
    });
  } else {
    if (map.getLayoutProperty(coreLayerId, 'visibility') !== 'visible') {
      map.setLayoutProperty(coreLayerId, 'visibility', 'visible');
    }
    map.setPaintProperty(coreLayerId, 'line-opacity', coreOpacity);
  }
}

function upsertEndpointsLayer(
  map: maplibregl.Map,
  endpointsData: GeoJSON.FeatureCollection<GeoJSON.Point>,
  coreOpacity: number,
  needsDataUpdate: boolean
): void {
  if (needsDataUpdate) {
    const endpointsSource = map.getSource('safe-route-endpoints-source') as maplibregl.GeoJSONSource | undefined;
    if (!endpointsSource) {
      map.addSource('safe-route-endpoints-source', { type: 'geojson', data: endpointsData });
    } else {
      endpointsSource.setData(endpointsData);
    }
  }

  const existingEndpoints = map.getLayer('safe-route-endpoints');
  if (existingEndpoints && existingEndpoints.type !== 'circle') {
    map.removeLayer('safe-route-endpoints');
  }

  if (!map.getLayer('safe-route-endpoints')) {
    map.addLayer({
      id: 'safe-route-endpoints',
      type: 'circle',
      source: 'safe-route-endpoints-source',
      layout: {
        'visibility': 'visible'
      },
      paint: {
        'circle-color': '#059669',
        'circle-stroke-color': '#ffffff',
        'circle-stroke-width': 2,
        'circle-radius': PEDESTRIAN_ENDPOINT_RADIUS_EXPR,
        'circle-opacity': coreOpacity,
        'circle-stroke-opacity': coreOpacity
      }
    });
  } else {
    if (map.getLayoutProperty('safe-route-endpoints', 'visibility') !== 'visible') {
      map.setLayoutProperty('safe-route-endpoints', 'visibility', 'visible');
    }
    map.setPaintProperty('safe-route-endpoints', 'circle-opacity', coreOpacity);
    map.setPaintProperty('safe-route-endpoints', 'circle-stroke-opacity', coreOpacity);
  }
}

/**
 * Sdílený GPU renderer pěší trasy (čistá `line` vrstva s `line-dasharray` a `line-cap: 'round'` bez těžkého `symbol` workeru).
 */
function applyWalkSegments(
  map: maplibregl.Map,
  walkSegments: [number, number][][],
  isPending: boolean = false,
  endpointPointsOverride?: [number, number][]
) {
  if (!map) return;

  const validSegments = walkSegments
    .map((seg) => normalizeRouteCoords(seg))
    .filter((seg) => seg.length >= 2);

  if (validSegments.length === 0) {
    stopRouteBreathing(map);
    if (lastRouteCoordsSignature.get(map) === 'empty') {
      return;
    }
    lastRouteCoordsSignature.set(map, 'empty');
    try {
      const source = map.getSource('safe-route-source') as maplibregl.GeoJSONSource | undefined;
      if (source) {
        source.setData({ type: 'FeatureCollection', features: [] });
      }
      const endpointsSource = map.getSource('safe-route-endpoints-source') as maplibregl.GeoJSONSource | undefined;
      if (endpointsSource) {
        endpointsSource.setData({ type: 'FeatureCollection', features: [] });
      }
      map.triggerRepaint();
    } catch (e) {
      console.warn('Chyba při promazávání safe-route-source:', e);
    }
    return;
  }

  if (!map.getStyle()) {
    map.once('load', () => {
      applyWalkSegments(map, validSegments, isPending, endpointPointsOverride);
    });
    return;
  }

  ensureBaseStyleAndLayers(map);
  stopRouteBreathing(map);

  const nextSignature = `${computeSegmentsSignature(validSegments)}__ep:${(endpointPointsOverride || []).map(p => `${p[0].toFixed(6)},${p[1].toFixed(6)}`).join('|')}`;
  const sourcesExist = Boolean(map.getSource('safe-route-source') && map.getSource('safe-route-endpoints-source'));
  const needsDataUpdate = !sourcesExist || lastRouteCoordsSignature.get(map) !== nextSignature;
  lastRouteCoordsSignature.set(map, nextSignature);

  const geojsonData: GeoJSON.FeatureCollection<GeoJSON.LineString> = {
    type: 'FeatureCollection',
    features: validSegments.map((seg, idx) => ({
      type: 'Feature',
      properties: { segmentIndex: idx },
      geometry: {
        type: 'LineString',
        coordinates: seg
      }
    }))
  };

  const endpointFeatures: GeoJSON.Feature<GeoJSON.Point>[] = [];
  if (endpointPointsOverride && endpointPointsOverride.length > 0) {
    endpointPointsOverride.forEach((pt, idx) => {
      endpointFeatures.push({
        type: 'Feature',
        properties: { kind: idx === 0 ? 'start' : 'end' },
        geometry: { type: 'Point', coordinates: pt }
      });
    });
  } else {
    validSegments.forEach((seg, segIdx) => {
      endpointFeatures.push({
        type: 'Feature',
        properties: { kind: `start_${segIdx}` },
        geometry: { type: 'Point', coordinates: seg[0] }
      });
      endpointFeatures.push({
        type: 'Feature',
        properties: { kind: `end_${segIdx}` },
        geometry: { type: 'Point', coordinates: seg[seg.length - 1] }
      });
    });
  }

  const endpointsData: GeoJSON.FeatureCollection<GeoJSON.Point> = {
    type: 'FeatureCollection',
    features: endpointFeatures
  };

  try {
    const glowOpacity = isPending ? 0.50 : DEFAULT_GLOW_OPACITY;
    const coreOpacity = isPending ? 0.72 : DEFAULT_CORE_OPACITY;

    ensureDottedWalkSegmentLayers(
      map,
      'safe-route-source',
      'safe-route-glow',
      'safe-route-core',
      geojsonData,
      glowOpacity,
      coreOpacity,
      needsDataUpdate
    );
    upsertEndpointsLayer(map, endpointsData, coreOpacity, needsDataUpdate);

    ensureRouteLayerOrder(map);
    map.triggerRepaint();
  } catch (err) {
    console.error('Chyba při renderování trasy v RouteLayer:', err);
  }
}

export function renderRoute(
  map: maplibregl.Map,
  coords: [number, number][] | any[],
  isPending: boolean = false
) {
  applyWalkSegments(map, coords && coords.length >= 2 ? [coords] : [], isPending);
}

export function renderMultiWalkRoutes(
  map: maplibregl.Map,
  segments: [number, number][][],
  isPending: boolean = false
) {
  applyWalkSegments(map, segments, isPending);
}

export interface TransitStopOverlayPoint {
  lng: number;
  lat: number;
  label: string;
  kind: 'board' | 'alight';
  lineLabel?: string;
}

type LabelPlacement = 'top' | 'bottom' | 'left' | 'right';

/**
 * Přesně ukotví začátek nebo konec polyline na referenční souřadnici zastávky/bodu,
 * aby zelená pěší čára, marker zastávky i čára MHD sdílely identické souřadnice.
 */
function snapLineEndpoint(
  coords: [number, number][],
  exactPt: [number, number],
  side: 'start' | 'end'
): [number, number][] {
  if (!coords || coords.length === 0) return coords;
  const idx = side === 'start' ? 0 : coords.length - 1;
  const dist = Math.hypot(coords[idx][0] - exactPt[0], coords[idx][1] - exactPt[1]);
  if (dist === 0) return coords;
  const next = [...coords];
  if (dist > 0.00001) {
    if (side === 'start') {
      next.unshift([exactPt[0], exactPt[1]]);
    } else {
      next.push([exactPt[0], exactPt[1]]);
    }
  } else {
    next[idx] = [exactPt[0], exactPt[1]];
  }
  return next;
}

/**
 * Vybere volnou světovou stranu pro popisek zastávky („Nástup“ / „Výstup“),
 * aby text nezakrýval napojenou pěší čáru ani linku MHD.
 */
function computeBestStopLabelPlacement(
  stopCoord: [number, number],
  incidentVectors: [number, number][]
): LabelPlacement {
  const candidates: Array<{ placement: LabelPlacement; dir: [number, number]; bias: number }> = [
    { placement: 'top', dir: [0, 1], bias: 0.08 },      // popisek nad bodem
    { placement: 'bottom', dir: [0, -1], bias: 0.06 },  // popisek pod bodem
    { placement: 'right', dir: [1, 0], bias: 0.02 },
    { placement: 'left', dir: [-1, 0], bias: 0.0 }
  ];

  // Převod do metrově přiměřeného směru (cos(50°) ≈ 0.64)
  const normalizedDirs = incidentVectors
    .map(([dx, dy]) => {
      const mx = dx * 0.64;
      const my = dy;
      const len = Math.hypot(mx, my);
      return len > 1e-7 ? ([mx / len, my / len] as [number, number]) : null;
    })
    .filter((v): v is [number, number] => v !== null);

  if (normalizedDirs.length === 0) return 'bottom';

  let bestPlacement: LabelPlacement = 'bottom';
  let bestScore = -Infinity;

  for (const cand of candidates) {
    // Čím menší maximální cos úhlu k jakémukoli připojenému segmentu, tím volnější strana
    let maxAlignment = -1;
    for (const v of normalizedDirs) {
      const dot = cand.dir[0] * v[0] + cand.dir[1] * v[1];
      if (dot > maxAlignment) maxAlignment = dot;
    }
    const clearanceScore = -maxAlignment + cand.bias;
    if (clearanceScore > bestScore) {
      bestScore = clearanceScore;
      bestPlacement = cand.placement;
    }
  }

  // Zkontroluj případné příliš těsné zarovnání se stopCoord (unused guard)
  void stopCoord;
  return bestPlacement;
}

/**
 * Vyčistí vrstvu úseku MHD, 2. pěší úsek i štítky zastávek.
 */
export function clearTransitRouteOverlay(map?: maplibregl.Map | null): void {
  if (!map || !map.getStyle()) return;
  const alreadyEmpty = lastTransitSignature.get(map) === 'empty' && lastWalk2Signature.get(map) === 'empty';
  if (alreadyEmpty) return;
  lastTransitSignature.set(map, 'empty');
  lastWalk2Signature.set(map, 'empty');
  try {
    const emptyFc: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };
    const routeSrc = map.getSource(TRANSIT_ROUTE_SOURCE_ID) as maplibregl.GeoJSONSource | undefined;
    if (routeSrc) routeSrc.setData(emptyFc);
    const walk2Src = map.getSource(TRANSIT_WALK2_SOURCE_ID) as maplibregl.GeoJSONSource | undefined;
    if (walk2Src) walk2Src.setData(emptyFc);
    const stopsSrc = map.getSource(TRANSIT_STOPS_SOURCE_ID) as maplibregl.GeoJSONSource | undefined;
    if (stopsSrc) stopsSrc.setData(emptyFc);
  } catch {
    // Ignorovat při přechodném stavu mapy
  }
}

/**
 * Vykreslí GPU vrstvy úseku jízdy MHD (plná linka s bílým lemem + kruhy a popisky nástupní/výstupní zastávky).
 */
export function renderTransitRouteOverlay(
  map: maplibregl.Map,
  transitCoordsRaw: [number, number][],
  stops: TransitStopOverlayPoint[],
  transitColor: string = OFFICIAL_METRO_COLORS.SURFACE,
  walkContext?: { walk1Coords?: [number, number][]; walk2Coords?: [number, number][] }
): void {
  if (!map || !map.getStyle()) return;

  const resolvedColor = resolveOfficialTransitColor(stops[0]?.lineLabel, transitColor);
  let transitCoords = normalizeRouteCoords(transitCoordsRaw);
  if (transitCoords.length < 2) {
    clearTransitRouteOverlay(map);
    return;
  }

  // Zaručit přesnou shodu koncových bodů MHD trasy se značkami Nástup a Výstup
  const boardStop = stops.find((s) => s.kind === 'board');
  const alightStop = stops.find((s) => s.kind === 'alight');
  if (boardStop) {
    transitCoords = snapLineEndpoint(transitCoords, [boardStop.lng, boardStop.lat], 'start');
  }
  if (alightStop) {
    transitCoords = snapLineEndpoint(transitCoords, [alightStop.lng, alightStop.lat], 'end');
  }

  const pickVectorFrom = (origin: [number, number], target?: [number, number]): [number, number] | null => {
    if (!target) return null;
    const dx = target[0] - origin[0];
    const dy = target[1] - origin[1];
    return Math.hypot(dx, dy) > 1e-7 ? [dx, dy] : null;
  };

  const w1 = walkContext?.walk1Coords || [];
  const w2 = walkContext?.walk2Coords || [];
  const stopPlacements = stops.map((s) => {
    const pt: [number, number] = [s.lng, s.lat];
    const vectors: [number, number][] = [];
    if (s.kind === 'board') {
      const tVec = pickVectorFrom(pt, transitCoords[Math.min(1, transitCoords.length - 1)]);
      if (tVec) vectors.push(tVec);
      if (w1.length >= 2) {
        const wVec = pickVectorFrom(pt, w1[w1.length - 2]);
        if (wVec) vectors.push(wVec);
      }
    } else {
      const tVec = pickVectorFrom(pt, transitCoords[Math.max(0, transitCoords.length - 2)]);
      if (tVec) vectors.push(tVec);
      if (w2.length >= 2) {
        const wVec = pickVectorFrom(pt, w2[1]);
        if (wVec) vectors.push(wVec);
      }
    }
    return computeBestStopLabelPlacement(pt, vectors);
  });

  const stopsSig = stops
    .map((s, idx) => `${s.label}@${s.lng.toFixed(6)},${s.lat.toFixed(6)}:${stopPlacements[idx]}`)
    .join('|');
  const nextSig = `${computeSegmentsSignature([transitCoords])}_${resolvedColor}_${stopsSig}`;
  const sourcesExist = Boolean(map.getSource(TRANSIT_ROUTE_SOURCE_ID) && map.getSource(TRANSIT_STOPS_SOURCE_ID));
  const needsUpdate = !sourcesExist || lastTransitSignature.get(map) !== nextSig;
  lastTransitSignature.set(map, nextSig);

  const lineFc: GeoJSON.FeatureCollection<GeoJSON.LineString> = {
    type: 'FeatureCollection',
    features: [{
      type: 'Feature',
      properties: { color: resolvedColor },
      geometry: { type: 'LineString', coordinates: transitCoords }
    }]
  };

  const stopsFc: GeoJSON.FeatureCollection<GeoJSON.Point> = {
    type: 'FeatureCollection',
    features: stops.map((s, idx) => ({
      type: 'Feature',
      properties: {
        label: s.label,
        kind: s.kind,
        color: resolvedColor,
        labelPlacement: stopPlacements[idx]
      },
      geometry: { type: 'Point', coordinates: [s.lng, s.lat] }
    }))
  };

  try {
    if (needsUpdate) {
      const routeSrc = map.getSource(TRANSIT_ROUTE_SOURCE_ID) as maplibregl.GeoJSONSource | undefined;
      if (!routeSrc) {
        map.addSource(TRANSIT_ROUTE_SOURCE_ID, { type: 'geojson', data: lineFc });
      } else {
        routeSrc.setData(lineFc);
      }

      const stopsSrc = map.getSource(TRANSIT_STOPS_SOURCE_ID) as maplibregl.GeoJSONSource | undefined;
      if (!stopsSrc) {
        map.addSource(TRANSIT_STOPS_SOURCE_ID, { type: 'geojson', data: stopsFc });
      } else {
        stopsSrc.setData(stopsFc);
      }
    }

    if (!map.getLayer(TRANSIT_ROUTE_CASING_LAYER_ID)) {
      map.addLayer({
        id: TRANSIT_ROUTE_CASING_LAYER_ID,
        type: 'line',
        source: TRANSIT_ROUTE_SOURCE_ID,
        layout: {
          'line-join': 'round',
          'line-cap': 'round',
          'visibility': 'visible'
        },
        paint: {
          'line-color': '#ffffff',
          'line-width': ['interpolate', ['linear'], ['zoom'], 10, 7.0, 13, 9.0, 16, 11.5],
          'line-opacity': 0.96
        }
      });
    } else if (map.getLayoutProperty(TRANSIT_ROUTE_CASING_LAYER_ID, 'visibility') !== 'visible') {
      map.setLayoutProperty(TRANSIT_ROUTE_CASING_LAYER_ID, 'visibility', 'visible');
    }

    if (!map.getLayer(TRANSIT_ROUTE_CORE_LAYER_ID)) {
      map.addLayer({
        id: TRANSIT_ROUTE_CORE_LAYER_ID,
        type: 'line',
        source: TRANSIT_ROUTE_SOURCE_ID,
        layout: {
          'line-join': 'round',
          'line-cap': 'round',
          'visibility': 'visible'
        },
        paint: {
          'line-color': ['coalesce', ['get', 'color'], '#2563eb'],
          'line-width': ['interpolate', ['linear'], ['zoom'], 10, 4.2, 13, 5.8, 16, 7.5],
          'line-opacity': 0.98
        }
      });
    } else if (map.getLayoutProperty(TRANSIT_ROUTE_CORE_LAYER_ID, 'visibility') !== 'visible') {
      map.setLayoutProperty(TRANSIT_ROUTE_CORE_LAYER_ID, 'visibility', 'visible');
    }

    if (!map.getLayer(TRANSIT_STOPS_CIRCLE_LAYER_ID)) {
      map.addLayer({
        id: TRANSIT_STOPS_CIRCLE_LAYER_ID,
        type: 'circle',
        source: TRANSIT_STOPS_SOURCE_ID,
        layout: { 'visibility': 'visible' },
        paint: {
          'circle-radius': 7.5,
          'circle-color': '#ffffff',
          'circle-stroke-width': 3.5,
          'circle-stroke-color': ['coalesce', ['get', 'color'], '#2563eb']
        }
      });
    } else if (map.getLayoutProperty(TRANSIT_STOPS_CIRCLE_LAYER_ID, 'visibility') !== 'visible') {
      map.setLayoutProperty(TRANSIT_STOPS_CIRCLE_LAYER_ID, 'visibility', 'visible');
    }

    if (!map.getLayer(TRANSIT_STOPS_LABEL_LAYER_ID)) {
      map.addLayer({
        id: TRANSIT_STOPS_LABEL_LAYER_ID,
        type: 'symbol',
        source: TRANSIT_STOPS_SOURCE_ID,
        layout: {
          'text-field': ['get', 'label'],
          'text-font': ['Noto Sans Bold'],
          'text-size': 11.5,
          'text-offset': [
            'match',
            ['get', 'labelPlacement'],
            'top', ['literal', [0, -1.2]],
            'left', ['literal', [-1.2, 0]],
            'right', ['literal', [1.2, 0]],
            ['literal', [0, 1.2]]
          ],
          'text-anchor': [
            'match',
            ['get', 'labelPlacement'],
            'top', 'bottom',
            'left', 'right',
            'right', 'left',
            'top'
          ],
          'text-allow-overlap': true,
          'text-ignore-placement': true,
          'visibility': 'visible'
        },
        paint: {
          'text-color': '#0f172a',
          'text-halo-color': '#ffffff',
          'text-halo-width': 2.2
        }
      });
    } else if (map.getLayoutProperty(TRANSIT_STOPS_LABEL_LAYER_ID, 'visibility') !== 'visible') {
      map.setLayoutProperty(TRANSIT_STOPS_LABEL_LAYER_ID, 'visibility', 'visible');
    }

    ensureRouteLayerOrder(map);
    map.triggerRepaint();
  } catch (err) {
    console.warn('RouteLayer: Chyba při vykreslení MHD trasy:', err);
  }
}

/**
 * Striktně rozdělí a vykreslí kombinovanou trasu ve 3 na sebe navazujících samostatných GeoJSON segmentech bez překryvu:
 * 1) safe-route-source: zelený tečkovaný pěší úsek START -> nástupní zastávka
 * 2) transit-route-source: plná modrá čára MHD s bílým lemem nástupní -> výstupní zastávka
 * 3) transit-walk2-source: zelený tečkovaný pěší úsek výstupní zastávka -> CÍL
 */
export function renderCombinedTransitRoute(
  map: maplibregl.Map,
  params: {
    walk1Coords: [number, number][];
    transitCoords: [number, number][];
    walk2Coords: [number, number][];
    stops: TransitStopOverlayPoint[];
    transitColor?: string;
    isPending?: boolean;
  }
): void {
  if (!map || !map.getStyle()) return;

  let w1 = normalizeRouteCoords(params.walk1Coords || []);
  let w2 = normalizeRouteCoords(params.walk2Coords || []);
  let transit = normalizeRouteCoords(params.transitCoords || []);
  const isPending = Boolean(params.isPending);
  const transitColor = params.transitColor || '#2563eb';

  // Tvrdé sjednocení sdílených uzlů: konec úvodní pěší čáry == marker Nástup == začátek MHD polyline
  // (a stejně pro Výstup a začátek závěrečné pěší čáry)
  const boardStop = params.stops.find((s) => s.kind === 'board');
  const alightStop = params.stops.find((s) => s.kind === 'alight');
  if (boardStop) {
    const boardPt: [number, number] = [boardStop.lng, boardStop.lat];
    w1 = snapLineEndpoint(w1, boardPt, 'end');
    transit = snapLineEndpoint(transit, boardPt, 'start');
  }
  if (alightStop) {
    const alightPt: [number, number] = [alightStop.lng, alightStop.lat];
    transit = snapLineEndpoint(transit, alightPt, 'end');
    w2 = snapLineEndpoint(w2, alightPt, 'start');
  }

  // Segment 1 (START -> nástupní zastávka) na safe-route-source, koncové body jen pro START a CÍL
  const outerEndpoints: [number, number][] = [];
  if (w1.length >= 1) outerEndpoints.push(w1[0]);
  if (w2.length >= 1) outerEndpoints.push(w2[w2.length - 1]);

  if (w1.length >= 2) {
    applyWalkSegments(map, [w1], isPending, outerEndpoints);
  } else {
    applyWalkSegments(map, [], isPending);
  }

  // Segment 2 (nástupní zastávka -> výstupní zastávka) plnou linkou na transit-route-source
  renderTransitRouteOverlay(map, transit, params.stops, transitColor, { walk1Coords: w1, walk2Coords: w2 });

  // Segment 3 (výstupní zastávka -> CÍL) na samostatném transit-walk2-source
  const glowOpacity = isPending ? 0.50 : DEFAULT_GLOW_OPACITY;
  const coreOpacity = isPending ? 0.72 : DEFAULT_CORE_OPACITY;
  const walk2Fc: GeoJSON.FeatureCollection<GeoJSON.LineString> = w2.length >= 2
    ? {
        type: 'FeatureCollection',
        features: [{
          type: 'Feature',
          properties: { segmentIndex: 1 },
          geometry: { type: 'LineString', coordinates: w2 }
        }]
      }
    : { type: 'FeatureCollection', features: [] };

  const w2Sig = w2.length >= 2 ? computeSegmentsSignature([w2]) : 'empty';
  const w2SrcExists = Boolean(map.getSource(TRANSIT_WALK2_SOURCE_ID));
  const w2NeedsUpdate = !w2SrcExists || lastWalk2Signature.get(map) !== w2Sig;
  lastWalk2Signature.set(map, w2Sig);

  try {
    ensureDottedWalkSegmentLayers(
      map,
      TRANSIT_WALK2_SOURCE_ID,
      TRANSIT_WALK2_GLOW_LAYER_ID,
      TRANSIT_WALK2_CORE_LAYER_ID,
      walk2Fc,
      glowOpacity,
      coreOpacity,
      w2NeedsUpdate
    );
    ensureRouteLayerOrder(map);
    map.triggerRepaint();
  } catch (err) {
    console.warn('RouteLayer: Chyba při vykreslení 2. pěšího úseku MHD trasy:', err);
  }
}

export function clearSosRouteOverlay(map?: maplibregl.Map | null): void {
  if (!map || !map.getStyle()) return;
  if (lastSosSignature.get(map) === 'empty') return;
  lastSosSignature.set(map, 'empty');
  try {
    const emptyFc: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };
    const lineSrc = map.getSource(SOS_ROUTE_SOURCE_ID) as maplibregl.GeoJSONSource | undefined;
    if (lineSrc) lineSrc.setData(emptyFc);
    const ptSrc = map.getSource(SOS_TARGET_POINT_SOURCE_ID) as maplibregl.GeoJSONSource | undefined;
    if (ptSrc) ptSrc.setData(emptyFc);
  } catch {
    // Ignorovat při přechodném stavu mapy
  }
}

/**
 * Zvýrazní nejkratší nouzovou pěší trasu k nejbližšímu Safe Havenu v GPU GeoJSON vrstvách (bez DOM markerů).
 */
export function renderSosRouteOverlay(
  map: maplibregl.Map,
  coordsRaw: [number, number][],
  targetPoint?: { lng: number; lat: number; label: string } | null
): void {
  if (!map || !map.getStyle()) return;
  const coords = normalizeRouteCoords(coordsRaw || []);
  if (coords.length < 2) {
    clearSosRouteOverlay(map);
    return;
  }

  const sig = `${computeSegmentsSignature([coords])}_${targetPoint?.label || ''}`;
  const hasSrc = Boolean(map.getSource(SOS_ROUTE_SOURCE_ID) && map.getSource(SOS_TARGET_POINT_SOURCE_ID));
  const needsUpdate = !hasSrc || lastSosSignature.get(map) !== sig;
  lastSosSignature.set(map, sig);

  const lineFc: GeoJSON.FeatureCollection<GeoJSON.LineString> = {
    type: 'FeatureCollection',
    features: [{
      type: 'Feature',
      properties: {},
      geometry: { type: 'LineString', coordinates: coords }
    }]
  };

  const endCoord = targetPoint ? [targetPoint.lng, targetPoint.lat] : coords[coords.length - 1];
  const ptFc: GeoJSON.FeatureCollection<GeoJSON.Point> = {
    type: 'FeatureCollection',
    features: [{
      type: 'Feature',
      properties: { label: targetPoint?.label || 'Nejbližší Safe Haven' },
      geometry: { type: 'Point', coordinates: endCoord as [number, number] }
    }]
  };

  try {
    if (needsUpdate) {
      const lineSrc = map.getSource(SOS_ROUTE_SOURCE_ID) as maplibregl.GeoJSONSource | undefined;
      if (!lineSrc) {
        map.addSource(SOS_ROUTE_SOURCE_ID, { type: 'geojson', data: lineFc });
      } else {
        lineSrc.setData(lineFc);
      }

      const ptSrc = map.getSource(SOS_TARGET_POINT_SOURCE_ID) as maplibregl.GeoJSONSource | undefined;
      if (!ptSrc) {
        map.addSource(SOS_TARGET_POINT_SOURCE_ID, { type: 'geojson', data: ptFc });
      } else {
        ptSrc.setData(ptFc);
      }
    }

    if (!map.getLayer(SOS_ROUTE_CASING_LAYER_ID)) {
      map.addLayer({
        id: SOS_ROUTE_CASING_LAYER_ID,
        type: 'line',
        source: SOS_ROUTE_SOURCE_ID,
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': '#ffffff',
          'line-width': ['interpolate', ['linear'], ['zoom'], 12, 8, 15, 11, 18, 14],
          'line-opacity': 0.95
        }
      });
    }

    if (!map.getLayer(SOS_ROUTE_CORE_LAYER_ID)) {
      map.addLayer({
        id: SOS_ROUTE_CORE_LAYER_ID,
        type: 'line',
        source: SOS_ROUTE_SOURCE_ID,
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': '#ef4444',
          'line-width': ['interpolate', ['linear'], ['zoom'], 12, 4.5, 15, 6.5, 18, 8.5],
          'line-dasharray': [1.6, 1.1],
          'line-opacity': 1.0
        }
      });
    }

    if (!map.getLayer(SOS_TARGET_POINT_LAYER_ID)) {
      map.addLayer({
        id: SOS_TARGET_POINT_LAYER_ID,
        type: 'circle',
        source: SOS_TARGET_POINT_SOURCE_ID,
        paint: {
          'circle-radius': 10,
          'circle-color': '#ef4444',
          'circle-stroke-width': 3.5,
          'circle-stroke-color': '#ffffff'
        }
      });
    }

    if (!map.getLayer(SOS_TARGET_LABEL_LAYER_ID)) {
      map.addLayer({
        id: SOS_TARGET_LABEL_LAYER_ID,
        type: 'symbol',
        source: SOS_TARGET_POINT_SOURCE_ID,
        layout: {
          'text-field': ['get', 'label'],
          'text-font': ['Noto Sans Bold'],
          'text-size': 12,
          'text-offset': [0, -1.6],
          'text-anchor': 'bottom',
          'text-allow-overlap': true,
          'text-ignore-placement': true
        },
        paint: {
          'text-color': '#991b1b',
          'text-halo-color': '#ffffff',
          'text-halo-width': 2.5
        }
      });
    }

    ensureRouteLayerOrder(map);
    map.triggerRepaint();
  } catch (err) {
    console.warn('RouteLayer: Chyba při vykreslení SOS trasy:', err);
  }
}

export const updateRouteLayer = renderRoute;
