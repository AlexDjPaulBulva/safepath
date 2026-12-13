import * as maplibregl from 'maplibre-gl';
import { ensureBaseStyleAndLayers } from './MapCore';

export const PEDESTRIAN_DOT_IMAGE_ID = 'pedestrian-route-dot';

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

        // Pokud je první hodnota > 30 (zeměpisná šířka v ČR/Evropě je ~50°), jedná se o [lat, lng]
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

  // Odstranění bezprostředních identických vnitřních bodů při zachování přesných koncových bodů START a CÍL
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

/**
 * Vygeneruje ostrý SVG/Canvas sprite kuličky pro pěší navigaci (smaragdový střed + výrazný bílý lem + jemný stín)
 * po vzoru Google Maps pěší trasy.
 */
export function ensurePedestrianDotImage(map: maplibregl.Map): void {
  if (!map || map.hasImage(PEDESTRIAN_DOT_IMAGE_ID)) return;

  try {
    const size = 36;
    const cx = size / 2;
    const cy = size / 2;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Jemný tmavý stín pro čitelnost i na světlých chodnících
    ctx.beginPath();
    ctx.arc(cx, cy + 1, 13.2, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.28)';
    ctx.fill();

    // Výrazný bílý obrysový lem (kroužek)
    ctx.beginPath();
    ctx.arc(cx, cy, 11.8, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();

    // Vnitřní sytá pěší kulička (SafePath smaragdová)
    ctx.beginPath();
    ctx.arc(cx, cy, 9.2, 0, Math.PI * 2);
    ctx.fillStyle = '#059669';
    ctx.fill();

    // Jemný vnitřní okraj pro ostrost na Retina/HiDPI displejích
    ctx.beginPath();
    ctx.arc(cx, cy, 9.2, 0, Math.PI * 2);
    ctx.lineWidth = 1;
    ctx.strokeStyle = '#047857';
    ctx.stroke();

    const imageData = ctx.getImageData(0, 0, size, size);
    map.addImage(PEDESTRIAN_DOT_IMAGE_ID, imageData, { pixelRatio: 2 });
  } catch (err) {
    console.warn('RouteLayer: Nelze vytvořit sprite pěší tečky:', err);
  }
}

// Výchozí hodnoty vrstev pěší trasy (bílý/světlý casing pod zelenými tečkami pro čitelnost i při oddálení)
const DEFAULT_GLOW_OPACITY = 0.85;
const DEFAULT_GLOW_BLUR = 1.0;
const DEFAULT_CORE_OPACITY = 1.0;
const PEDESTRIAN_DOT_SPACING_EXPR: maplibregl.ExpressionSpecification = [
  'interpolate',
  ['linear'],
  ['zoom'],
  10, 7.2,
  12, 8.2,
  14, 9.2,
  16, 10.2,
  18, 11.5
];
const PEDESTRIAN_DOT_SIZE_EXPR: maplibregl.ExpressionSpecification = [
  'interpolate',
  ['linear'],
  ['zoom'],
  10, 0.62,
  12, 0.72,
  14, 0.80,
  16, 0.86,
  18, 0.94
];

// Sledování naposledy nahraných souřadnic a očekávaného pořadí vrstev pro zamezení race condition u setData/setLayoutProperty
const lastRouteCoordsSignature = new WeakMap<maplibregl.Map, string>();

const PEDESTRIAN_ENDPOINT_RADIUS_EXPR: maplibregl.ExpressionSpecification = [
  'interpolate',
  ['linear'],
  ['zoom'],
  10, 3.0,
  12, 3.5,
  14, 4.0,
  16, 4.4,
  18, 5.0
];

function computeCoordsSignature(coords: [number, number][]): string {
  if (!coords || coords.length === 0) return 'empty';
  const mid = coords[Math.floor(coords.length / 2)];
  const first = coords[0];
  const last = coords[coords.length - 1];
  return `${coords.length}:${first[0].toFixed(6)},${first[1].toFixed(6)}|${mid[0].toFixed(6)},${mid[1].toFixed(6)}|${last[0].toFixed(6)},${last[1].toFixed(6)}`;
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
  }
}

export function ensureRouteVisibilityAndIcons(map?: maplibregl.Map | null): void {
  if (!map || !map.getStyle()) return;
  try {
    let repaired = false;
    if (!map.hasImage(PEDESTRIAN_DOT_IMAGE_ID)) {
      ensurePedestrianDotImage(map);
      repaired = true;
    }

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
      const coreLayer = targetMap.getLayer('safe-route-core');
      if (coreLayer) {
        if (coreLayer.type === 'symbol') {
          targetMap.setPaintProperty('safe-route-core', 'icon-opacity', DEFAULT_CORE_OPACITY);
        } else {
          targetMap.setPaintProperty('safe-route-core', 'line-opacity', DEFAULT_CORE_OPACITY);
        }
      }
    } catch {
      // Ignorovat, pokud se styl právě mění
    }
  }
}

/**
 * Spustí jemnou plynulou animaci dýchání na vrstvách trasy.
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

    const coreLayer = map.getLayer('safe-route-core');
    if (!map.getStyle() || !map.getLayer('safe-route-glow') || !coreLayer) {
      stopRouteBreathing(map);
      return;
    }

    try {
      const elapsed = performance.now() - breathingStartTime;
      const wave = (Math.sin((elapsed / 1000) * Math.PI * 1.33) + 1) / 2;

      const currentGlowOpacity = 0.35 + wave * 0.45;
      const currentGlowBlur = 0.8 + wave * 1.5;
      const currentCoreOpacity = 0.65 + wave * 0.35;

      map.setPaintProperty('safe-route-glow', 'line-opacity', currentGlowOpacity);
      map.setPaintProperty('safe-route-glow', 'line-blur', currentGlowBlur);
      if (coreLayer.type === 'symbol') {
        map.setPaintProperty('safe-route-core', 'icon-opacity', currentCoreOpacity);
      } else {
        map.setPaintProperty('safe-route-core', 'line-opacity', currentCoreOpacity);
      }

      breathingAnimationId = requestAnimationFrame(step);
    } catch {
      stopRouteBreathing(map);
    }
  };

  breathingAnimationId = requestAnimationFrame(step);
}

/**
 * Naplánuje animaci dýchání trasy s ochranou:
 * Spustí se POUZE v případě, kdy výpočet aktuálního requestId trvá déle než 1000 ms.
 * Pokud výpočet trasy skončí rychleji, animace se vůbec nespustí.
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

export function renderRoute(
  map: maplibregl.Map,
  coords: [number, number][] | any[],
  isPending: boolean = false
) {
  if (!map) return;

  const validCoords = normalizeRouteCoords(coords);

  // Pokud souřadnice chybí nebo je méně než 2 body, vyčistíme zdroj trasy
  if (!validCoords || validCoords.length < 2) {
    stopRouteBreathing(map);
    if (lastRouteCoordsSignature.get(map) === 'empty') {
      return;
    }
    lastRouteCoordsSignature.set(map, 'empty');
    try {
      const source = map.getSource('safe-route-source') as maplibregl.GeoJSONSource | undefined;
      if (source) {
        source.setData({
          type: 'FeatureCollection',
          features: []
        });
      }
      const endpointsSource = map.getSource('safe-route-endpoints-source') as maplibregl.GeoJSONSource | undefined;
      if (endpointsSource) {
        endpointsSource.setData({
          type: 'FeatureCollection',
          features: []
        });
      }
      map.triggerRepaint();
    } catch (e) {
      console.warn('Chyba při promazávání safe-route-source:', e);
    }
    return;
  }

  // Pokud styl mapy ještě není inicializován, počkáme na prvotní načtení mapy
  if (!map.getStyle()) {
    map.once('load', () => {
      renderRoute(map, validCoords, isPending);
    });
    return;
  }

  // Zajistíme, že základní styl a podkladové vrstvy jsou neporušeny
  ensureBaseStyleAndLayers(map);

  // Registrace sprite ikony pěší tečky pro aktuální styl mapy
  ensurePedestrianDotImage(map);

  // Zastavíme čekací animaci a obnovíme čisté zobrazení trasy
  stopRouteBreathing(map);

  const nextSignature = computeCoordsSignature(validCoords);
  const sourcesExist = Boolean(map.getSource('safe-route-source') && map.getSource('safe-route-endpoints-source'));
  const needsDataUpdate = !sourcesExist || lastRouteCoordsSignature.get(map) !== nextSignature;
  lastRouteCoordsSignature.set(map, nextSignature);

  const geojsonData: GeoJSON.FeatureCollection<GeoJSON.LineString> = {
    type: 'FeatureCollection',
    features: [{
      type: 'Feature',
      properties: {},
      geometry: {
        type: 'LineString',
        coordinates: validCoords
      }
    }]
  };

  const endpointFeatures: GeoJSON.Feature<GeoJSON.Point>[] = [
    {
      type: 'Feature',
      properties: { kind: 'start' },
      geometry: { type: 'Point', coordinates: validCoords[0] }
    },
    {
      type: 'Feature',
      properties: { kind: 'end' },
      geometry: { type: 'Point', coordinates: validCoords[validCoords.length - 1] }
    }
  ];

  // Doplňková mezitečka na krátkém koncovém/počátečním napojení, aby při velkém přiblížení nevznikala mezera k markeru
  if (validCoords.length >= 2) {
    const [s0, s1] = [validCoords[0], validCoords[1]];
    if (Math.hypot(s1[0] - s0[0], s1[1] - s0[1]) > 0.00006) {
      endpointFeatures.push({
        type: 'Feature',
        properties: { kind: 'start-mid' },
        geometry: { type: 'Point', coordinates: [(s0[0] + s1[0]) / 2, (s0[1] + s1[1]) / 2] }
      });
    }
    const [e0, e1] = [validCoords[validCoords.length - 2], validCoords[validCoords.length - 1]];
    if (Math.hypot(e1[0] - e0[0], e1[1] - e0[1]) > 0.00006) {
      endpointFeatures.push({
        type: 'Feature',
        properties: { kind: 'end-mid' },
        geometry: { type: 'Point', coordinates: [(e0[0] + e1[0]) / 2, (e0[1] + e1[1]) / 2] }
      });
    }
  }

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

    // 1. Jemný bílý/světlý podklad (casing/halo) pod zelenými tečkami pro vysoký kontrast při oddálení na celou Prahu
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
          'line-width': ['interpolate', ['linear'], ['zoom'], 10, 8.5, 12, 10, 14, 11.5, 16, 13, 18, 14.5]
        }
      });
    } else {
      if (map.getLayoutProperty('safe-route-glow', 'visibility') !== 'visible') {
        map.setLayoutProperty('safe-route-glow', 'visibility', 'visible');
      }
      map.setPaintProperty('safe-route-glow', 'line-color', '#ffffff');
      map.setPaintProperty('safe-route-glow', 'line-opacity', glowOpacity);
      map.setPaintProperty('safe-route-glow', 'line-blur', DEFAULT_GLOW_BLUR);
    }

    // 2. Pěší styl trasy: tečkovaná linie se škálováním velikosti i hustoty podle zoom úrovně
    // Nesmí volat redundantní setLayoutProperty při každém překreslení, aby MapLibre nepauzoval GeoJSON tileManager uprostřed setData()
    const existingCore = map.getLayer('safe-route-core');
    if (existingCore && existingCore.type !== 'symbol') {
      map.removeLayer('safe-route-core');
    }

    if (!map.getLayer('safe-route-core')) {
      map.addLayer({
        id: 'safe-route-core',
        type: 'symbol',
        source: 'safe-route-source',
        layout: {
          'symbol-placement': 'line',
          'symbol-spacing': PEDESTRIAN_DOT_SPACING_EXPR,
          'icon-image': PEDESTRIAN_DOT_IMAGE_ID,
          'icon-size': PEDESTRIAN_DOT_SIZE_EXPR,
          'icon-allow-overlap': true,
          'icon-ignore-placement': true,
          'icon-rotation-alignment': 'viewport',
          'icon-pitch-alignment': 'viewport',
          'visibility': 'visible'
        },
        paint: {
          'icon-opacity': coreOpacity
        }
      });
    } else {
      if (map.getLayoutProperty('safe-route-core', 'visibility') !== 'visible') {
        map.setLayoutProperty('safe-route-core', 'visibility', 'visible');
      }
      map.setPaintProperty('safe-route-core', 'icon-opacity', coreOpacity);
    }

    // 3. Přesné koncové tečky na souřadnicích • START a • CÍL vykreslené nativní WebGL circle vrstvou (bez závislosti na sprite atlasu)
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

export const updateRouteLayer = renderRoute;
