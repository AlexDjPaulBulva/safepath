import * as maplibregl from 'maplibre-gl';
import { ensureBaseStyleAndLayers } from './MapCore';

export const TRANSIT_ROUTE_SOURCE_ID = 'transit-route-source';
export const TRANSIT_ROUTE_CASING_LAYER_ID = 'transit-route-casing';
export const TRANSIT_ROUTE_CORE_LAYER_ID = 'transit-route-core';
export const TRANSIT_STOPS_SOURCE_ID = 'transit-stops-source';
export const TRANSIT_STOPS_CIRCLE_LAYER_ID = 'transit-stops-circle';
export const TRANSIT_STOPS_LABEL_LAYER_ID = 'transit-stops-label';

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
const lastTransitSignature = new WeakMap<maplibregl.Map, string>();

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

function ensureRouteLayerOrder(map: maplibregl.Map): void {
  if (!map || !map.getStyle()) return;
  try {
    const layers = map.getStyle()?.layers || [];
    const glowIdx = layers.findIndex((l) => l.id === 'safe-route-glow');
    const coreIdx = layers.findIndex((l) => l.id === 'safe-route-core');
    const endpointsIdx = layers.findIndex((l) => l.id === 'safe-route-endpoints');

    if (glowIdx !== -1 && coreIdx !== -1 && coreIdx < glowIdx) {
      map.moveLayer('safe-route-core');
    }
    if (endpointsIdx !== -1 && (endpointsIdx < glowIdx || endpointsIdx < coreIdx)) {
      map.moveLayer('safe-route-endpoints');
    }
  } catch {
    // Ignorovat při přechodné změně stylu
  }
}

export function resetRouteRenderCache(map?: maplibregl.Map | null): void {
  if (map) {
    lastRouteCoordsSignature.delete(map);
    lastTransitSignature.delete(map);
  }
}

export function ensureRouteVisibilityAndIcons(map?: maplibregl.Map | null): void {
  if (!map || !map.getStyle()) return;
  try {
    let repaired = false;
    const layers = map.getStyle()?.layers || [];
    const glowIdx = layers.findIndex((l) => l.id === 'safe-route-glow');
    const coreIdx = layers.findIndex((l) => l.id === 'safe-route-core');
    const endpointsIdx = layers.findIndex((l) => l.id === 'safe-route-endpoints');
    if (
      (glowIdx !== -1 && coreIdx !== -1 && coreIdx < glowIdx) ||
      (endpointsIdx !== -1 && (endpointsIdx < glowIdx || endpointsIdx < coreIdx))
    ) {
      ensureRouteLayerOrder(map);
      repaired = true;
    }

    if (map.getLayer('safe-route-core') && map.getLayoutProperty('safe-route-core', 'visibility') !== 'visible') {
      map.setLayoutProperty('safe-route-core', 'visibility', 'visible');
      repaired = true;
    }
    if (map.getLayer('safe-route-endpoints') && map.getLayoutProperty('safe-route-endpoints', 'visibility') !== 'visible') {
      map.setLayoutProperty('safe-route-endpoints', 'visibility', 'visible');
      repaired = true;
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
 * Sdílený GPU renderer pěší trasy (čistá `line` vrstva s `line-dasharray` a `line-cap: 'round'` bez těžkého `symbol` workeru).
 */
function applyWalkSegments(
  map: maplibregl.Map,
  walkSegments: [number, number][][],
  isPending: boolean = false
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
      applyWalkSegments(map, validSegments, isPending);
    });
    return;
  }

  ensureBaseStyleAndLayers(map);
  stopRouteBreathing(map);

  const nextSignature = computeSegmentsSignature(validSegments);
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

  const endpointsData: GeoJSON.FeatureCollection<GeoJSON.Point> = {
    type: 'FeatureCollection',
    features: endpointFeatures
  };

  try {
    if (needsDataUpdate) {
      const source = map.getSource('safe-route-source') as maplibregl.GeoJSONSource | undefined;
      if (!source) {
        map.addSource('safe-route-source', { type: 'geojson', data: geojsonData });
      } else {
        source.setData(geojsonData);
      }

      const endpointsSource = map.getSource('safe-route-endpoints-source') as maplibregl.GeoJSONSource | undefined;
      if (!endpointsSource) {
        map.addSource('safe-route-endpoints-source', { type: 'geojson', data: endpointsData });
      } else {
        endpointsSource.setData(endpointsData);
      }
    }

    const glowOpacity = isPending ? 0.50 : DEFAULT_GLOW_OPACITY;
    const coreOpacity = isPending ? 0.72 : DEFAULT_CORE_OPACITY;

    // 1. Jemné bílé halo pod zelenou tečkovanou čarou
    if (!map.getLayer('safe-route-glow')) {
      map.addLayer({
        id: 'safe-route-glow',
        type: 'line',
        source: 'safe-route-source',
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
      if (map.getLayoutProperty('safe-route-glow', 'visibility') !== 'visible') {
        map.setLayoutProperty('safe-route-glow', 'visibility', 'visible');
      }
      map.setPaintProperty('safe-route-glow', 'line-opacity', glowOpacity);
    }

    // 2. Čistě GPU tečkovaná pěší vrstva (line + line-cap: round + line-dasharray — násobně rychlejší na mobilu než symbol vrstva)
    const existingCore = map.getLayer('safe-route-core');
    if (existingCore && existingCore.type !== 'line') {
      map.removeLayer('safe-route-core');
    }

    if (!map.getLayer('safe-route-core')) {
      map.addLayer({
        id: 'safe-route-core',
        type: 'line',
        source: 'safe-route-source',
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
      if (map.getLayoutProperty('safe-route-core', 'visibility') !== 'visible') {
        map.setLayoutProperty('safe-route-core', 'visibility', 'visible');
      }
      map.setPaintProperty('safe-route-core', 'line-opacity', coreOpacity);
    }

    // 3. Přesné koncové tečky na bodech • START a • CÍL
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
}

/**
 * Vyčistí vrstvu úseku MHD a nástupních/výstupních zastávek.
 */
export function clearTransitRouteOverlay(map?: maplibregl.Map | null): void {
  if (!map || !map.getStyle()) return;
  if (lastTransitSignature.get(map) === 'empty') return;
  lastTransitSignature.set(map, 'empty');
  try {
    const routeSrc = map.getSource(TRANSIT_ROUTE_SOURCE_ID) as maplibregl.GeoJSONSource | undefined;
    if (routeSrc) {
      routeSrc.setData({ type: 'FeatureCollection', features: [] });
    }
    const stopsSrc = map.getSource(TRANSIT_STOPS_SOURCE_ID) as maplibregl.GeoJSONSource | undefined;
    if (stopsSrc) {
      stopsSrc.setData({ type: 'FeatureCollection', features: [] });
    }
  } catch {
    // Ignorovat při přechodném stavu mapy
  }
}

/**
 * Vykreslí GPU vrstvy úseku jízdy MHD (plná barevná linka + označené kruhy a popisky nástupní/výstupní zastávky).
 */
export function renderTransitRouteOverlay(
  map: maplibregl.Map,
  transitCoordsRaw: [number, number][],
  stops: TransitStopOverlayPoint[],
  transitColor: string = '#2563eb'
): void {
  if (!map || !map.getStyle()) return;

  const transitCoords = normalizeRouteCoords(transitCoordsRaw);
  if (transitCoords.length < 2) {
    clearTransitRouteOverlay(map);
    return;
  }

  const nextSig = `${computeSegmentsSignature([transitCoords])}_${transitColor}_${stops.map(s => s.label).join('|')}`;
  const sourcesExist = Boolean(map.getSource(TRANSIT_ROUTE_SOURCE_ID) && map.getSource(TRANSIT_STOPS_SOURCE_ID));
  const needsUpdate = !sourcesExist || lastTransitSignature.get(map) !== nextSig;
  lastTransitSignature.set(map, nextSig);

  const lineFc: GeoJSON.FeatureCollection<GeoJSON.LineString> = {
    type: 'FeatureCollection',
    features: [{
      type: 'Feature',
      properties: { color: transitColor },
      geometry: { type: 'LineString', coordinates: transitCoords }
    }]
  };

  const stopsFc: GeoJSON.FeatureCollection<GeoJSON.Point> = {
    type: 'FeatureCollection',
    features: stops.map((s) => ({
      type: 'Feature',
      properties: {
        label: s.label,
        kind: s.kind,
        color: transitColor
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
          'line-width': ['interpolate', ['linear'], ['zoom'], 10, 6.5, 13, 8.5, 16, 11],
          'line-opacity': 0.95
        }
      });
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
          'line-width': ['interpolate', ['linear'], ['zoom'], 10, 4.0, 13, 5.5, 16, 7.2],
          'line-opacity': 0.95
        }
      });
    }

    if (!map.getLayer(TRANSIT_STOPS_CIRCLE_LAYER_ID)) {
      map.addLayer({
        id: TRANSIT_STOPS_CIRCLE_LAYER_ID,
        type: 'circle',
        source: TRANSIT_STOPS_SOURCE_ID,
        paint: {
          'circle-radius': 7,
          'circle-color': '#ffffff',
          'circle-stroke-width': 3.5,
          'circle-stroke-color': ['coalesce', ['get', 'color'], '#2563eb']
        }
      });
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
          'text-offset': [0, 1.35],
          'text-anchor': 'top',
          'text-allow-overlap': true,
          'text-ignore-placement': true
        },
        paint: {
          'text-color': '#0f172a',
          'text-halo-color': '#ffffff',
          'text-halo-width': 2.2
        }
      });
    }

    map.triggerRepaint();
  } catch (err) {
    console.warn('RouteLayer: Chyba při vykreslení MHD trasy:', err);
  }
}

export const updateRouteLayer = renderRoute;
