import * as maplibregl from 'maplibre-gl';
import * as turf from '@turf/turf';
import { getGlobalCrossingIndex, PedestrianCrossing } from '../../lib/crossings';
import incidentsData from '../../data/incidents.json';
import enrichedSafetyData from '../../data/pragueEnrichedSafety.json';
import pragueOsmHazardsData from '../../data/pragueOsmHazards.json';

export const PRAGUE_CENTER_LNG_LAT: [number, number] = [14.4378, 50.0755];

export const MAP_BACKGROUND_COLOR = '#f8f4f0';

export const HAZARDS_SOURCE_ID = 'hazards-incidents-source';
export const HAZARDS_CLUSTERS_LAYER_ID = 'hazards-clusters-layer';
export const HAZARDS_CLUSTER_COUNT_LAYER_ID = 'hazards-cluster-count-layer';
export const HAZARDS_LAYER_ID = 'hazards-incidents-layer';
export const ROUTE_SAFE_HAVENS_SOURCE_ID = 'route-safe-havens-source';
export const ROUTE_SAFE_HAVENS_LAYER_ID = 'route-safe-havens-layer';
export const CORRIDOR_POINTS_SOURCE_ID = 'route-corridor-points-source';
export const CORRIDOR_POINTS_LAYER_ID = 'route-corridor-points-layer';
export const LIVE_ENTITIES_SOURCE_ID = 'live-entities-source';
export const LIVE_ENTITIES_HALO_LAYER_ID = 'live-entities-halo-layer';
export const LIVE_ENTITIES_LAYER_ID = 'live-entities-layer';
export const LIVE_ENTITIES_LABEL_LAYER_ID = 'live-entities-label-layer';

/**
 * Vypočítá optimální pixelRatio pro MapLibre plátno s ohledem na výkon na slabších telefonech.
 */
export function getOptimalMapPixelRatio(): number {
  if (typeof window === 'undefined') return 1;
  const dpr = window.devicePixelRatio || 1;
  const isMobile = window.innerWidth < 768;
  return Math.min(dpr, isMobile ? 1.5 : 2);
}

export const OPTIMAL_MAP_MAX_ZOOM = 17.5;

/**
 * Vrací výkonově optimalizované parametry inicializace MapLibre GL pro 60 FPS na desktopu i mobilu.
 */
export function getOptimalMapOptions() {
  return {
    pixelRatio: getOptimalMapPixelRatio(),
    canvasContextAttributes: {
      antialias: false,
      failIfMajorPerformanceCaveat: false,
      powerPreference: 'high-performance' as WebGLPowerPreference
    },
    fadeDuration: 0,
    pitchWithRotate: false,
    maxPitch: 0,
    maxTileCacheSize: 50
  };
}

// Kompaktní režim atribuce mapy, aby nedocházelo ke kolizi s tlačítkem SOS vpravo dole
export const MAP_ATTRIBUTION_OPTIONS: maplibregl.AttributionControlOptions = {
  compact: true
};

// Vektorový styl OpenFreeMap Bright s detailní geometrií budov, komunikací, chodníků a pěších zón
export const OPENFREEMAP_BRIGHT_STYLE_URL = 'https://tiles.openfreemap.org/styles/bright';

// Záložní rastrový styl Esri World Street Map pro případ výpadku vektorového stylu (zabraňuje černému pozadí)
export const RASTER_FALLBACK_STYLE: maplibregl.StyleSpecification = {
  version: 8,
  sources: {
    'street-tiles': {
      type: 'raster',
      tiles: [
        'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}',
        'https://services.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}'
      ],
      tileSize: 256,
      maxzoom: 19,
      attribution: '&copy; Esri, HERE, Garmin, USGS, NGA, EPA, USDA, NPS'
    }
  },
  layers: [
    {
      id: 'background',
      type: 'background',
      paint: {
        'background-color': MAP_BACKGROUND_COLOR
      }
    },
    {
      id: 'street-base-layer',
      type: 'raster',
      source: 'street-tiles',
      minzoom: 0,
      maxzoom: 24,
      paint: {
        'raster-fade-duration': 0
      }
    }
  ]
};

// Výchozí styl mapy používá vektorový OpenFreeMap Bright (při chybě automatický fallback na RASTER_FALLBACK_STYLE)
export const VIBRANT_STREET_STYLE: string | maplibregl.StyleSpecification = OPENFREEMAP_BRIGHT_STYLE_URL;

// Guard proti rekurzivnímu volání uvnitř styledata událostí
const applyingStyleGuards = new WeakSet<maplibregl.Map>();

/**
 * Sdílený pomocník pro registraci canvas sprite ikon do MapLibre atlasu bez duplicity kódu.
 */
function registerCanvasSprite(
  map: maplibregl.Map,
  imageId: string,
  size: number,
  draw: (ctx: CanvasRenderingContext2D, size: number) => void,
  pixelRatio: number = 2
): void {
  if (!map || map.hasImage(imageId)) return;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    draw(ctx, size);
    const imageData = ctx.getImageData(0, 0, size, size);
    map.addImage(imageId, imageData, { pixelRatio });
  } catch (err) {
    console.warn(`MapCore: Nelze vytvořit ikonu ${imageId}:`, err);
  }
}

/**
 * Vygeneruje ostrý canvas sprite pro přechod pro chodce (bílé pruhy zebry na tmavém podkladu).
 */
function ensureZebraCrossingIcon(map: maplibregl.Map): void {
  registerCanvasSprite(map, 'zebra-crossing-icon', 32, (ctx) => {
    ctx.fillStyle = '#334155';
    ctx.beginPath();
    ctx.roundRect(2, 4, 28, 24, 5);
    ctx.fill();

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    for (const y of [6, 12, 18, 24]) {
      ctx.fillRect(6, y, 20, 3);
    }
  });
}

function ensureCorridorSpriteIcons(map: maplibregl.Map): void {
  // 1. MKS kamera se směrovým kuželem záběru (míří nahoru na 0°, MapLibre otáčí dle icon-rotate)
  registerCanvasSprite(map, 'corridor-camera-icon', 56, (ctx, size) => {
    const c = size / 2;
    // Kužel zorného pole směrem k vozovce
    ctx.beginPath();
    ctx.moveTo(c, c);
    ctx.arc(c, c, 25, -Math.PI * 0.72, -Math.PI * 0.28);
    ctx.closePath();
    ctx.fillStyle = 'rgba(56, 189, 248, 0.30)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.78)';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // Tmavý kruh s modrým lemem
    ctx.beginPath();
    ctx.arc(c, c, 13, 0, Math.PI * 2);
    ctx.fillStyle = '#0f172a';
    ctx.fill();
    ctx.lineWidth = 2.2;
    ctx.strokeStyle = '#38bdf8';
    ctx.stroke();

    // Tělo kamery + objektiv
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.roundRect(c - 6, c - 4, 9, 8, 1.5);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(c + 3, c - 1.5);
    ctx.lineTo(c + 7, c - 4);
    ctx.lineTo(c + 7, c + 4);
    ctx.lineTo(c + 3, c + 1.5);
    ctx.closePath();
    ctx.fill();
  });

  // 2. Safe Haven nouzový úkryt (čistý modrozelený štít pro WebGL GeoJSON vrstvy)
  const drawTealShield = (ctx: CanvasRenderingContext2D, size: number) => {
    const c = size / 2;
    const r = size * 0.42;
    ctx.beginPath();
    ctx.arc(c, c, r, 0, Math.PI * 2);
    ctx.fillStyle = '#0d9488';
    ctx.fill();
    ctx.lineWidth = Math.max(2, size * 0.065);
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();

    // Bílý obrys/výplň štítu uprostřed
    const w = size * 0.38;
    const topY = c - size * 0.22;
    const midY = c + size * 0.01;
    const botY = c + size * 0.24;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(c, topY);
    ctx.lineTo(c - w * 0.5, topY + size * 0.08);
    ctx.lineTo(c - w * 0.5, midY);
    ctx.quadraticCurveTo(c - w * 0.45, botY - size * 0.06, c, botY);
    ctx.quadraticCurveTo(c + w * 0.45, botY - size * 0.06, c + w * 0.5, midY);
    ctx.lineTo(c + w * 0.5, topY + size * 0.08);
    ctx.closePath();
    ctx.fill();

    // Jemný modrozelený křížek bezpečí uvnitř štítu
    ctx.fillStyle = '#0f766e';
    const barW = Math.max(2, size * 0.055);
    const barL = size * 0.14;
    ctx.fillRect(c - barW / 2, c - barL / 2 - size * 0.01, barW, barL);
    ctx.fillRect(c - barL / 2, c - barW / 2 - size * 0.01, barL, barW);
  };

  registerCanvasSprite(map, 'corridor-haven-icon', 38, drawTealShield);
  registerCanvasSprite(map, 'route-safe-haven-shield-icon', 40, drawTealShield);

  // 3. Školní zóna ZŠ (IPR Praha)
  registerCanvasSprite(map, 'corridor-school-icon', 36, (ctx, size) => {
    const c = size / 2;
    ctx.beginPath();
    ctx.arc(c, c, 15, 0, Math.PI * 2);
    ctx.fillStyle = '#4f46e5';
    ctx.fill();
    ctx.lineWidth = 2.2;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(c - 6.5, c - 6, 5.5, 11.5);
    ctx.fillRect(c + 1, c - 6, 5.5, 11.5);
    ctx.fillRect(c - 7, c + 5, 14, 2);
  });

  // 4. Světelně řízený přechod / semafor
  registerCanvasSprite(map, 'corridor-traffic-icon', 36, (ctx, size) => {
    const c = size / 2;
    ctx.beginPath();
    ctx.arc(c, c, 15, 0, Math.PI * 2);
    ctx.fillStyle = '#059669';
    ctx.fill();
    ctx.lineWidth = 2.2;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();

    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.roundRect(c - 4.5, c - 9, 9, 18, 3);
    ctx.fill();

    const lights: Array<[number, string]> = [
      [c - 4.5, '#ef4444'],
      [c, '#f59e0b'],
      [c + 4.5, '#10b981']
    ];
    for (const [ly, color] of lights) {
      ctx.beginPath();
      ctx.arc(c, ly, 1.8, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
    }
  });
}

/**
 * Sestaví GeoJSON kolekci přechodů pro chodce z prostorového indexu.
 */
function buildCrossingsGeoJSON(crossings?: PedestrianCrossing[]): GeoJSON.FeatureCollection<GeoJSON.Point> {
  const list = crossings && crossings.length > 0 ? crossings : getGlobalCrossingIndex().getAll();
  const features: GeoJSON.Feature<GeoJSON.Point>[] = [];

  for (const c of list) {
    if (!Number.isFinite(c.lat) || !Number.isFinite(c.lng)) continue;
    features.push({
      type: 'Feature',
      properties: {
        id: String(c.id),
        hasSignals: Boolean(c.hasSignals),
        hasZebra: Boolean(c.hasZebra),
        crossingType: c.crossingType || 'marked'
      },
      geometry: {
        type: 'Point',
        coordinates: [c.lng, c.lat]
      }
    });
  }

  return {
    type: 'FeatureCollection',
    features
  };
}

/**
 * Aktualizuje GeoJSON zdroj zvýrazněných přechodů pro chodce na mapě.
 */
export function updateCrossingsOverlayData(map: maplibregl.Map, crossings?: PedestrianCrossing[]): void {
  if (!map || !map.getStyle()) return;
  try {
    const source = map.getSource('pedestrian-crossings-source') as maplibregl.GeoJSONSource | undefined;
    if (source) {
      source.setData(buildCrossingsGeoJSON(crossings));
    }
  } catch {
    // Ignorovat při přepínání stylu
  }
}

/**
 * Najde ID první vrstvy ze zadaného seznamu, která ve stylu existuje.
 */
function findFirstExistingLayerId(map: maplibregl.Map, candidates: string[]): string | undefined {
  for (const id of candidates) {
    if (map.getLayer(id)) return id;
  }
  return undefined;
}

const CZECH_LABEL_TEXT_FIELD: maplibregl.ExpressionSpecification = [
  'coalesce',
  ['get', 'name:cs'],
  ['get', 'name']
];

// Guard proti opakovanému procházení a úpravám vrstev OpenFreeMap stylu
const optimizedStyleMaps = new WeakSet<maplibregl.Map>();

/**
 * Odlehčí vektorový styl OpenFreeMap Bright a nastaví české popisky v jednom průchodu:
 * - vypne 3D budovy (fill-extrusion) a stínované střechy (building-top),
 * - skryje komerční POI (restaurace, obchody) a jednosměrky pod zoom 16, ponechá ulice, čtvrti a MHD zastávky,
 * - upřednostní české popisky (`name:cs` -> `name`).
 */
function optimizeOpenFreeMapStyleAndLabels(map: maplibregl.Map): void {
  if (optimizedStyleMaps.has(map)) return;
  const layers = map.getStyle()?.layers || [];
  if (layers.length === 0) return;

  optimizedStyleMaps.add(map);

  for (const layer of layers) {
    try {
      // 1. Vypnutí těžkých 3D budov a duplicitní 2.5D vrstvy střech
      if (layer.type === 'fill-extrusion' || layer.id === 'building-top') {
        map.setLayoutProperty(layer.id, 'visibility', 'none');
        continue;
      }

      // 2. Odstranění US dálničních štítů a letišť z pohledů nad Prahou
      if (layer.id.includes('shield_us') || layer.id.includes('shield-us') || layer.id === 'airport') {
        map.setLayoutProperty(layer.id, 'visibility', 'none');
        continue;
      }

      // 3. Skrytí komerčních POI a šipek jednosměrek při zoom < 16 (dramaticky snižuje kolize textů při posunu mapy)
      if (
        layer.id.startsWith('poi_r') ||
        layer.id.startsWith('road_oneway') ||
        ((layer as any)['source-layer'] === 'poi' && layer.id !== 'poi_transit')
      ) {
        map.setLayerZoomRange(layer.id, Math.max(layer.minzoom ?? 0, 16), 24);
      } else if (layer.id === 'poi_transit') {
        // Zastávky MHD ponecháme čitelné pro režim MHD + pěšky od zoom >= 12
        map.setLayerZoomRange(layer.id, Math.max(layer.minzoom ?? 0, 12), 24);
      }

      // 4. České popisky u ponechaných textových vrstev (ulice, čtvrti, vodstvo, MHD)
      if (layer.type === 'symbol' && !layer.id.includes('shield')) {
        const textField = (layer.layout as Record<string, unknown> | undefined)?.['text-field'];
        if (textField && JSON.stringify(textField).includes('name')) {
          map.setLayoutProperty(layer.id, 'text-field', CZECH_LABEL_TEXT_FIELD);
        }
      }
    } catch {
      // Ignorovat při přechodné změně stylu
    }
  }
}

/**
 * Vylepší vektorový styl OpenFreeMap Bright při přiblížení (zoom >= 15.5 / 16):
 * - jednorázově odlehčí styl a nastaví české popisky,
 * - vozovky mají tmavší asfaltově šedou barvu s tenkým obrubníkem,
 * - chodníky a pěší zóny jsou světlé pruhy podél budov,
 * - přechody pro chodce jsou zvýrazněné.
 */
function applyPedestrianRoadAndSidewalkStyling(map: maplibregl.Map): void {
  if (!map.getSource('openmaptiles')) return;
  optimizeOpenFreeMapStyleAndLabels(map);

  if (map.getLayer('pedestrian-sidewalk-corridor') && map.getLayer('pedestrian-crossings-highlight')) {
    return;
  }

  ensureZebraCrossingIcon(map);

  const routeAnchorId = findFirstExistingLayerId(map, [
    'fastest-route-corridor',
    'safe-route-glow',
    'safe-route-core'
  ]);

  const labelAnchorId = findFirstExistingLayerId(map, [
    'highway-name-path',
    'highway-name-minor',
    'highway-name-major',
    'fastest-route-corridor',
    'safe-route-glow',
    'safe-route-core'
  ]);

  const roadCasingAnchorId = findFirstExistingLayerId(map, [
    'highway-minor-casing',
    'highway-secondary-tertiary-casing',
    'highway-primary-casing',
    'highway-minor'
  ]);

  // 1. Světlý pruh chodníkového koridoru podél ulic (pod vrstvami obrubníků a vozovek)
  if (!map.getLayer('pedestrian-sidewalk-corridor')) {
    map.addLayer(
      {
        id: 'pedestrian-sidewalk-corridor',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'transportation',
        minzoom: 15,
        filter: [
          'all',
          ['match', ['geometry-type'], ['LineString', 'MultiLineString'], true, false],
          ['!=', ['get', 'brunnel'], 'tunnel'],
          ['match', ['get', 'class'], ['primary', 'secondary', 'tertiary', 'minor', 'service'], true, false]
        ],
        layout: {
          'line-join': 'round',
          'line-cap': 'round'
        },
        paint: {
          'line-color': '#fcfaf7',
          'line-opacity': ['interpolate', ['linear'], ['zoom'], 15, 0, 15.8, 0.96],
          'line-width': [
            'interpolate',
            ['exponential', 1.2],
            ['zoom'],
            15,
            ['match', ['get', 'class'], 'primary', 16, ['secondary', 'tertiary'], 13, 10],
            16,
            ['match', ['get', 'class'], 'primary', 25, ['secondary', 'tertiary'], 21, 17],
            18,
            ['match', ['get', 'class'], 'primary', 38, ['secondary', 'tertiary'], 33, 27],
            20,
            ['match', ['get', 'class'], 'primary', 52, ['secondary', 'tertiary'], 44, 38]
          ]
        }
      },
      roadCasingAnchorId
    );
  }

  // 2. Pěší náměstí a zóny (highway-area) jako světlá dlažba
  if (map.getLayer('highway-area')) {
    map.setPaintProperty('highway-area', 'fill-color', [
      'interpolate',
      ['linear'],
      ['zoom'],
      15,
      'hsla(0, 0%, 89%, 0.56)',
      16,
      '#faf7f2'
    ]);
    map.setPaintProperty('highway-area', 'fill-outline-color', '#cfc7bd');
  }

  // 3. Výraznější rozlišení vozovky (tmavší šedý asfalt) a tenký obrubník (casing) od zoom 15.5–16
  if (map.getLayer('highway-minor-casing')) {
    map.setPaintProperty('highway-minor-casing', 'line-color', [
      'interpolate',
      ['linear'],
      ['zoom'],
      15,
      '#cfcdca',
      16,
      '#76808c'
    ]);
    map.setPaintProperty('highway-minor-casing', 'line-width', [
      'interpolate',
      ['exponential', 1.2],
      ['zoom'],
      12,
      0.5,
      13,
      1,
      14,
      4,
      15,
      6,
      16,
      10.5,
      18,
      18,
      20,
      26
    ]);
  }

  if (map.getLayer('highway-minor')) {
    map.setPaintProperty('highway-minor', 'line-color', [
      'interpolate',
      ['linear'],
      ['zoom'],
      15,
      '#ffffff',
      16,
      '#adb5c0'
    ]);
    map.setPaintProperty('highway-minor', 'line-width', [
      'interpolate',
      ['exponential', 1.2],
      ['zoom'],
      13.5,
      0,
      14,
      2.5,
      15,
      4.5,
      16,
      8.2,
      18,
      15,
      20,
      22
    ]);
  }

  if (map.getLayer('highway-secondary-tertiary-casing')) {
    map.setPaintProperty('highway-secondary-tertiary-casing', 'line-color', [
      'interpolate',
      ['linear'],
      ['zoom'],
      15,
      '#e9ac77',
      16,
      '#626c78'
    ]);
    map.setPaintProperty('highway-secondary-tertiary-casing', 'line-width', [
      'interpolate',
      ['exponential', 1.2],
      ['zoom'],
      8,
      1.5,
      15,
      9,
      16,
      14,
      18,
      22.5,
      20,
      32
    ]);
  }

  if (map.getLayer('highway-secondary-tertiary')) {
    map.setPaintProperty('highway-secondary-tertiary', 'line-color', [
      'interpolate',
      ['linear'],
      ['zoom'],
      15,
      '#ffeeaa',
      16,
      '#949eab'
    ]);
    map.setPaintProperty('highway-secondary-tertiary', 'line-width', [
      'interpolate',
      ['exponential', 1.2],
      ['zoom'],
      6.5,
      0,
      8,
      0.5,
      15,
      7,
      16,
      11.2,
      18,
      19,
      20,
      28
    ]);
  }

  if (map.getLayer('highway-primary-casing')) {
    map.setPaintProperty('highway-primary-casing', 'line-color', [
      'interpolate',
      ['linear'],
      ['zoom'],
      15,
      '#e9ac77',
      16,
      '#555f6c'
    ]);
    map.setPaintProperty('highway-primary-casing', 'line-width', [
      'interpolate',
      ['exponential', 1.2],
      ['zoom'],
      7,
      0,
      8,
      0.6,
      9,
      1.5,
      15,
      11.5,
      16,
      17.5,
      18,
      27.5,
      20,
      38
    ]);
  }

  if (map.getLayer('highway-primary')) {
    map.setPaintProperty('highway-primary', 'line-color', [
      'interpolate',
      ['linear'],
      ['zoom'],
      15,
      '#ffeeaa',
      16,
      '#8691a0'
    ]);
    map.setPaintProperty('highway-primary', 'line-width', [
      'interpolate',
      ['exponential', 1.2],
      ['zoom'],
      8.5,
      0,
      9,
      0.5,
      15,
      9,
      16,
      14.5,
      18,
      23.5,
      20,
      34
    ]);
  }

  if (map.getLayer('highway-link-casing')) {
    map.setPaintProperty('highway-link-casing', 'line-color', [
      'interpolate',
      ['linear'],
      ['zoom'],
      15,
      '#e9ac77',
      16,
      '#626c78'
    ]);
  }

  if (map.getLayer('highway-link')) {
    map.setPaintProperty('highway-link', 'line-color', [
      'interpolate',
      ['linear'],
      ['zoom'],
      15,
      '#ffeeaa',
      16,
      '#949eab'
    ]);
  }

  // 4. Jasně čitelné světlé pruhy pro chodníky, pěší zóny a stezky (footway, pedestrian, path, steps)
  if (!map.getLayer('pedestrian-footway-casing')) {
    map.addLayer(
      {
        id: 'pedestrian-footway-casing',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'transportation',
        minzoom: 15,
        filter: [
          'all',
          ['match', ['geometry-type'], ['LineString', 'MultiLineString'], true, false],
          ['!=', ['get', 'brunnel'], 'tunnel'],
          ['==', ['get', 'class'], 'path']
        ],
        layout: {
          'line-join': 'round',
          'line-cap': 'round'
        },
        paint: {
          'line-color': '#cbc3b8',
          'line-opacity': ['interpolate', ['linear'], ['zoom'], 15, 0.35, 16, 0.95],
          'line-width': ['interpolate', ['exponential', 1.2], ['zoom'], 15, 2.8, 16, 4.8, 18, 7.8, 20, 11]
        }
      },
      labelAnchorId
    );
  }

  if (!map.getLayer('pedestrian-footway-fill')) {
    map.addLayer(
      {
        id: 'pedestrian-footway-fill',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'transportation',
        minzoom: 15,
        filter: [
          'all',
          ['match', ['geometry-type'], ['LineString', 'MultiLineString'], true, false],
          ['!=', ['get', 'brunnel'], 'tunnel'],
          ['==', ['get', 'class'], 'path']
        ],
        layout: {
          'line-join': 'round',
          'line-cap': 'round'
        },
        paint: {
          'line-color': [
            'match',
            ['get', 'subclass'],
            ['footway', 'pedestrian'],
            '#ffffff',
            'steps',
            '#f2ece4',
            '#fbf8f3'
          ],
          'line-opacity': ['interpolate', ['linear'], ['zoom'], 15, 0.4, 16, 1],
          'line-width': ['interpolate', ['exponential', 1.2], ['zoom'], 15, 1.5, 16, 3.2, 18, 5.4, 20, 8.2]
        }
      },
      labelAnchorId
    );
  }

  // 5. Zvýrazněné přechody pro chodce (zebra ikony nad vozovkou od zoom 15.5)
  if (!map.getSource('pedestrian-crossings-source')) {
    map.addSource('pedestrian-crossings-source', {
      type: 'geojson',
      data: buildCrossingsGeoJSON()
    });
  }

  if (!map.getLayer('pedestrian-crossings-highlight')) {
    map.addLayer(
      {
        id: 'pedestrian-crossings-highlight',
        type: 'symbol',
        source: 'pedestrian-crossings-source',
        minzoom: 15.5,
        layout: {
          'icon-image': 'zebra-crossing-icon',
          'icon-size': ['interpolate', ['linear'], ['zoom'], 15.5, 0.45, 16.5, 0.65, 18, 0.85],
          'icon-allow-overlap': true,
          'icon-ignore-placement': false,
          'icon-padding': 4
        },
        paint: {
          'icon-opacity': ['interpolate', ['linear'], ['zoom'], 15.5, 0.75, 16, 0.95]
        }
      },
      routeAnchorId
    );
  }
}

export interface HazardFeatureItem {
  id: string;
  lat: number;
  lng: number;
  title: string;
  incidentType: string;
  summary: string;
  recommendation: string;
  severity: number;
  timeOfDay: string;
  sourceLabel: string;
  category: 'incident' | 'cdv' | 'crime_zone';
}

function normalizeHazardTimeWindow(rawTime?: string, incidentType?: string): string {
  const t = String(rawTime || '').trim();
  const typeLower = String(incidentType || '').toLowerCase();
  if (t.includes('(')) return t;
  if (typeLower.includes('dopravní') || typeLower.includes('přechod') || typeLower.includes('koliz')) {
    return 'Ranní a odpolední špička (7–9, 15–18)';
  }
  const lower = t.toLowerCase();
  if (lower.includes('noc') || lower.includes('podvečer') || lower.includes('setmění') || typeLower.includes('podchod') || typeLower.includes('osvětlen')) {
    return 'Po setmění (17–7)';
  }
  if (lower.includes('odpoledne')) {
    return 'Odpoledne a podvečer (14–20)';
  }
  return 'Celodenně';
}

let cachedHazardsList: HazardFeatureItem[] | null = null;

/**
 * Sestaví sjednocený seznam rizikových míst Prahy (incidenty PČR, kolizní místa CDV, rizikové zóny a statická OSM data pro Prahu 1–15+).
 */
export function getAllPragueHazards(): HazardFeatureItem[] {
  if (cachedHazardsList) return cachedHazardsList;

  const items: HazardFeatureItem[] = [];

  // 1. Hlášené incidenty z incidents.json (krádeže, loupeže, napadení, vandalismus, rizikové uzly)
  const rawIncidents = Array.isArray(incidentsData)
    ? incidentsData
    : (incidentsData as any)?.incidents || (incidentsData as any)?.features || [];

  rawIncidents.forEach((inc: any, idx: number) => {
    const rawLat = inc.lat ?? inc.coordinates?.[0] ?? inc.geometry?.coordinates?.[1];
    const rawLng = inc.lng ?? inc.coordinates?.[1] ?? inc.geometry?.coordinates?.[0];
    const lat = Number(rawLat);
    const lng = Number(rawLng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;

    const incType = inc.incident_type || 'Bezpečnostní incident';
    const isTraffic = String(incType).toLowerCase().includes('dopravní') || String(incType).toLowerCase().includes('přechod');

    items.push({
      id: String(inc.id || `inc_${idx}`),
      lat: lat > 30 ? lat : lng,
      lng: lat > 30 ? lng : lat,
      title: inc.title || inc.location_name || inc.name || 'Rizikové místo',
      incidentType: incType,
      summary: inc.summary || inc.description || 'Evidovaný bezpečnostní incident v okolí.',
      recommendation: inc.recommendation || 'Doporučujeme využít osvětlené hlavní třídy pod dohledem kamer.',
      severity: Number(inc.severity) || 6,
      timeOfDay: normalizeHazardTimeWindow(inc.time_of_day, incType),
      sourceLabel: inc.source_label || (isTraffic ? 'CDV / Portál nehod • 2025/2026' : 'PČR / Open Data • 2025/2026'),
      category: isTraffic ? 'cdv' : 'incident'
    });
  });

  // 2. Kolizní místa chodců CDV
  const cdvList = (enrichedSafetyData as any)?.cdvAccidents || [];
  cdvList.forEach((acc: any, idx: number) => {
    const lat = Number(acc.lat);
    const lng = Number(acc.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;

    items.push({
      id: String(acc.id || `cdv_${idx}`),
      lat,
      lng,
      title: acc.locationDescription || 'Kolizní místo dopravy (CDV)',
      incidentType: 'Kolizní úsek chodců (CDV)',
      summary: acc.description || 'Opakovaná srážka nebo zvýšené dopravní riziko pro chodce.',
      recommendation: 'Bezpečná trasa místo obchází po chodnících a světelně řízených přechodech.',
      severity: acc.severity === 'severe' ? 9 : 7,
      timeOfDay: 'Ranní a odpolední špička (7–9, 15–18)',
      sourceLabel: 'CDV / Portál nehod • 2025/2026',
      category: 'cdv'
    });
  });

  // 3. Kriminální / rizikové zóny (střed zóny)
  const crimeZones = (enrichedSafetyData as any)?.crimeZones || [];
  crimeZones.forEach((zone: any, idx: number) => {
    const coords = Array.isArray(zone.coordinates) ? zone.coordinates : [];
    if (coords.length === 0) return;
    let sumLat = 0;
    let sumLng = 0;
    let count = 0;
    for (const pt of coords) {
      if (Array.isArray(pt) && pt.length >= 2 && Number.isFinite(pt[0]) && Number.isFinite(pt[1])) {
        sumLat += pt[0];
        sumLng += pt[1];
        count++;
      }
    }
    if (count === 0) return;

    items.push({
      id: String(zone.id || `crime_${idx}`),
      lat: sumLat / count,
      lng: sumLng / count,
      title: zone.name || 'Riziková zóna',
      incidentType: 'Riziková zóna (večerní/noční)',
      summary: zone.description || 'Oblast se zvýšeným výskytem pouličních incidentů.',
      recommendation: 'Trasa zónu automaticky penalizuje a vede kolem ní po frekventovaných bulvárech.',
      severity: zone.riskLevel === 'high' ? 8 : 6,
      timeOfDay: 'Po setmění (17–7)',
      sourceLabel: 'PČR / IPR Praha • 2025/2026',
      category: 'crime_zone'
    });
  });

  // 4. Statická riziková místa z OpenStreetMap pro celou Prahu 1–15+ (podchody, neosvětlené cesty, tramvajové/neřízené přechody)
  const osmHazards = Array.isArray(pragueOsmHazardsData) ? pragueOsmHazardsData : [];
  osmHazards.forEach((item: any, idx: number) => {
    const rawLat = item.coordinates?.[0];
    const rawLng = item.coordinates?.[1];
    const lat = Number(rawLat);
    const lng = Number(rawLng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;

    const incType = item.incident_type || 'Rizikové místo';
    items.push({
      id: String(item.id || `osm_haz_${idx}`),
      lat,
      lng,
      title: item.title || item.location_name || 'Rizikové místo',
      incidentType: incType,
      summary: item.summary || 'Rizikový pěší úsek evidovaný v OpenStreetMap.',
      recommendation: item.recommendation || 'Dbejte zvýšené opatrnosti a upřednostněte osvětlené ulice.',
      severity: Number(item.severity) || 6,
      timeOfDay: normalizeHazardTimeWindow(item.time_of_day, incType),
      sourceLabel: item.source_label || 'OSM / IPR Praha • 2026',
      category: item.category === 'cdv' ? 'cdv' : 'incident'
    });
  });

  cachedHazardsList = items;
  return items;
}

function escapePopupHtml(str: string): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Vygeneruje výrazný červený kruhový odznak s bílým vykřičníkem (`!`) pro vrstvu rizikových míst.
 */
function ensureHazardExclamationIcon(map: maplibregl.Map): void {
  if (!map || map.hasImage('hazard-exclamation-icon')) return;

  try {
    const size = 48;
    const cx = size / 2;
    const cy = size / 2;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Jemný tmavý stín pro oddělení od podkladu i ikon MHD
    ctx.beginPath();
    ctx.arc(cx, cy + 1.5, 21.4, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.36)';
    ctx.fill();

    // Výrazný tenký bílý lem pro kontrast mezi ikonami MHD a silnicemi
    ctx.beginPath();
    ctx.arc(cx, cy, 20.0, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();

    // Sytě červená výplň
    ctx.beginPath();
    ctx.arc(cx, cy, 16.8, 0, Math.PI * 2);
    ctx.fillStyle = '#dc2626';
    ctx.fill();

    // Tmavší červený vnitřní lem pro ostrost
    ctx.beginPath();
    ctx.arc(cx, cy, 16.8, 0, Math.PI * 2);
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = '#991b1b';
    ctx.stroke();

    // Výrazný bílý vykřičník "!"
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.roundRect(cx - 2.6, cy - 10.6, 5.2, 13.4, 2.5);
    ctx.fill();

    ctx.beginPath();
    ctx.arc(cx, cy + 7.2, 2.7, 0, Math.PI * 2);
    ctx.fill();

    const imageData = ctx.getImageData(0, 0, size, size);
    map.addImage('hazard-exclamation-icon', imageData, { pixelRatio: 2 });
  } catch (err) {
    console.warn('MapCore: Nelze vytvořit ikonu červeného vykřičníku:', err);
  }
}

/**
 * Vytvoří nebo aktualizuje vrstvu červených vykřičníků (riziková místa a incidenty) na mapě.
 */
export function updateHazardsOverlayLayer(map: maplibregl.Map, visible: boolean = true): void {
  if (!map || !map.getStyle()) return;

  try {
    ensureHazardExclamationIcon(map);

    const hazards = getAllPragueHazards();
    const fc: GeoJSON.FeatureCollection<GeoJSON.Point> = {
      type: 'FeatureCollection',
      features: hazards.map((h) => ({
        type: 'Feature',
        properties: {
          id: h.id,
          title: h.title,
          incidentType: h.incidentType,
          summary: h.summary,
          recommendation: h.recommendation,
          severity: h.severity,
          timeOfDay: h.timeOfDay,
          sourceLabel: h.sourceLabel,
          category: h.category
        },
        geometry: {
          type: 'Point',
          coordinates: [h.lng, h.lat]
        }
      }))
    };

    const existingSource = map.getSource(HAZARDS_SOURCE_ID) as maplibregl.GeoJSONSource | undefined;
    if (!existingSource) {
      map.addSource(HAZARDS_SOURCE_ID, {
        type: 'geojson',
        data: fc,
        cluster: true,
        clusterMaxZoom: 13,
        clusterRadius: 70
      });
    } else {
      existingSource.setData(fc);
    }

    const visibilityVal = visible ? 'visible' : 'none';

    if (!map.getLayer(HAZARDS_CLUSTERS_LAYER_ID)) {
      map.addLayer({
        id: HAZARDS_CLUSTERS_LAYER_ID,
        type: 'circle',
        source: HAZARDS_SOURCE_ID,
        filter: ['has', 'point_count'],
        layout: {
          visibility: visibilityVal
        },
        paint: {
          'circle-color': ['step', ['get', 'point_count'], '#f97316', 8, '#ea580c', 25, '#dc2626'],
          'circle-radius': ['step', ['get', 'point_count'], 11, 8, 13.5, 25, 16, 60, 18],
          'circle-stroke-width': 1.5,
          'circle-stroke-color': '#ffffff',
          'circle-opacity': 0.78
        }
      });
    } else if (map.getLayoutProperty(HAZARDS_CLUSTERS_LAYER_ID, 'visibility') !== visibilityVal) {
      map.setLayoutProperty(HAZARDS_CLUSTERS_LAYER_ID, 'visibility', visibilityVal);
    }

    if (!map.getLayer(HAZARDS_CLUSTER_COUNT_LAYER_ID)) {
      map.addLayer({
        id: HAZARDS_CLUSTER_COUNT_LAYER_ID,
        type: 'symbol',
        source: HAZARDS_SOURCE_ID,
        filter: ['has', 'point_count'],
        layout: {
          'text-field': ['get', 'point_count_abbreviated'],
          'text-font': ['Noto Sans Bold'],
          'text-size': 10,
          'text-allow-overlap': true,
          'text-ignore-placement': true,
          visibility: visibilityVal
        },
        paint: {
          'text-color': '#ffffff'
        }
      });
    } else if (map.getLayoutProperty(HAZARDS_CLUSTER_COUNT_LAYER_ID, 'visibility') !== visibilityVal) {
      map.setLayoutProperty(HAZARDS_CLUSTER_COUNT_LAYER_ID, 'visibility', visibilityVal);
    }

    if (!map.getLayer(HAZARDS_LAYER_ID)) {
      map.addLayer({
        id: HAZARDS_LAYER_ID,
        type: 'symbol',
        source: HAZARDS_SOURCE_ID,
        filter: ['!', ['has', 'point_count']],
        layout: {
          'icon-image': 'hazard-exclamation-icon',
          'icon-size': ['interpolate', ['linear'], ['zoom'], 10, 0.44, 12, 0.5, 13.5, 0.56, 16, 0.66, 18, 0.74],
          'icon-allow-overlap': true,
          'icon-ignore-placement': true,
          'symbol-sort-key': 100,
          'icon-padding': 2,
          visibility: visibilityVal
        },
        paint: {
          'icon-opacity': 0.92
        }
      });
    } else if (map.getLayoutProperty(HAZARDS_LAYER_ID, 'visibility') !== visibilityVal) {
      map.setLayoutProperty(HAZARDS_LAYER_ID, 'visibility', visibilityVal);
    }
  } catch (err) {
    console.warn('MapCore: Chyba při aktualizaci vrstvy rizikových míst:', err);
  }
}

export interface RouteSafeHavenPoint {
  id: string;
  name: string;
  address: string;
  distanceMeters: number;
  lng: number;
  lat: number;
  categoryLabel: string;
  is247: boolean;
  phone?: string;
  popupHtml: string;
}

/**
 * Vykresluje 2–3 nejbližší Safe Havens v okruhu do 250 m podél aktivní trasy čistě v GPU WebGL vrstvě (ikona modrozeleného štítu).
 */
export function updateRouteSafeHavensLayer(
  map: maplibregl.Map,
  havens: RouteSafeHavenPoint[]
): void {
  if (!map || !map.getStyle()) return;

  try {
    ensureCorridorSpriteIcons(map);

    const fc: GeoJSON.FeatureCollection<GeoJSON.Point> = {
      type: 'FeatureCollection',
      features: havens.map((h) => ({
        type: 'Feature',
        properties: {
          id: h.id,
          name: h.name,
          address: h.address,
          distanceMeters: h.distanceMeters,
          categoryLabel: h.categoryLabel,
          is247: h.is247,
          phone: h.phone || '',
          popupHtml: h.popupHtml
        },
        geometry: {
          type: 'Point',
          coordinates: [h.lng, h.lat]
        }
      }))
    };

    const source = map.getSource(ROUTE_SAFE_HAVENS_SOURCE_ID) as maplibregl.GeoJSONSource | undefined;
    if (!source) {
      map.addSource(ROUTE_SAFE_HAVENS_SOURCE_ID, { type: 'geojson', data: fc });
    } else {
      source.setData(fc);
    }

    if (!map.getLayer(ROUTE_SAFE_HAVENS_LAYER_ID)) {
      map.addLayer({
        id: ROUTE_SAFE_HAVENS_LAYER_ID,
        type: 'symbol',
        source: ROUTE_SAFE_HAVENS_SOURCE_ID,
        minzoom: 11,
        layout: {
          'icon-image': 'route-safe-haven-shield-icon',
          'icon-size': ['interpolate', ['linear'], ['zoom'], 11, 0.70, 13.5, 0.86, 16, 1.02],
          'icon-allow-overlap': true,
          'icon-ignore-placement': true,
          'symbol-sort-key': 90
        }
      });
    }
  } catch (err) {
    console.warn('MapCore: Chyba při aktualizaci WebGL vrstvy Safe Havens:', err);
  }
}

export interface CorridorGeoJSONFeatureProps {
  id: string;
  category: 'camera' | 'haven' | 'school' | 'traffic_light';
  bearing: number;
  popupHtml: string;
}

/**
 * Aktualizuje GPU-akcelerovanou WebGL vrstvu prvků koridoru (kamery, semafory, školy, Safe Haven) s LOD od zoom >= 13.
 */
export function updateCorridorPointsLayer(
  map: maplibregl.Map,
  features: Array<{ lng: number; lat: number; category: 'camera' | 'haven' | 'school' | 'traffic_light'; bearing?: number; popupHtml: string }>
): void {
  if (!map || !map.getStyle()) return;

  try {
    ensureCorridorSpriteIcons(map);

    const fc: GeoJSON.FeatureCollection<GeoJSON.Point> = {
      type: 'FeatureCollection',
      features: features.map((f, idx) => ({
        type: 'Feature',
        properties: {
          id: `${f.category}_${idx}`,
          category: f.category,
          bearing: Number.isFinite(f.bearing) ? f.bearing : 0,
          popupHtml: f.popupHtml
        },
        geometry: {
          type: 'Point',
          coordinates: [f.lng, f.lat]
        }
      }))
    };

    const source = map.getSource(CORRIDOR_POINTS_SOURCE_ID) as maplibregl.GeoJSONSource | undefined;
    if (!source) {
      map.addSource(CORRIDOR_POINTS_SOURCE_ID, { type: 'geojson', data: fc });
    } else {
      source.setData(fc);
    }

    if (!map.getLayer(CORRIDOR_POINTS_LAYER_ID)) {
      map.addLayer({
        id: CORRIDOR_POINTS_LAYER_ID,
        type: 'symbol',
        source: CORRIDOR_POINTS_SOURCE_ID,
        minzoom: 13,
        layout: {
          'icon-image': [
            'match',
            ['get', 'category'],
            'camera', 'corridor-camera-icon',
            'haven', 'corridor-haven-icon',
            'school', 'corridor-school-icon',
            'corridor-traffic-icon'
          ],
          'icon-rotate': [
            'case',
            ['==', ['get', 'category'], 'camera'],
            ['coalesce', ['get', 'bearing'], 0],
            0
          ],
          'icon-rotation-alignment': [
            'match',
            ['get', 'category'],
            'camera', 'map',
            'viewport'
          ],
          'icon-size': ['interpolate', ['linear'], ['zoom'], 13, 0.72, 15.5, 0.90, 18, 1.05],
          'icon-allow-overlap': true,
          'icon-ignore-placement': true
        }
      });
    }
  } catch (err) {
    console.warn('MapCore: Chyba při aktualizaci koridorové GeoJSON vrstvy:', err);
  }
}

export interface LiveEntityPoint {
  kind: 'user' | 'child' | 'avatar';
  lng: number;
  lat: number;
  isOffline?: boolean;
  label?: string;
  popupHtml?: string;
}

/**
 * Vykresluje dynamické entity (poloha uživatele, poloha dítěte, simulační chodec) čistě v WebGL GeoJSON vrstvách bez DOM markerů.
 */
export function updateLiveEntitiesLayer(map: maplibregl.Map, entities: LiveEntityPoint[]): void {
  if (!map || !map.getStyle()) return;

  try {
    const fc: GeoJSON.FeatureCollection<GeoJSON.Point> = {
      type: 'FeatureCollection',
      features: entities.map((e) => ({
        type: 'Feature',
        properties: {
          kind: e.kind,
          isOffline: Boolean(e.isOffline),
          label: e.label || '',
          popupHtml: e.popupHtml || ''
        },
        geometry: {
          type: 'Point',
          coordinates: [e.lng, e.lat]
        }
      }))
    };

    const source = map.getSource(LIVE_ENTITIES_SOURCE_ID) as maplibregl.GeoJSONSource | undefined;
    if (!source) {
      map.addSource(LIVE_ENTITIES_SOURCE_ID, { type: 'geojson', data: fc });
    } else {
      source.setData(fc);
    }

    if (!map.getLayer(LIVE_ENTITIES_HALO_LAYER_ID)) {
      map.addLayer({
        id: LIVE_ENTITIES_HALO_LAYER_ID,
        type: 'circle',
        source: LIVE_ENTITIES_SOURCE_ID,
        paint: {
          'circle-radius': [
            'match',
            ['get', 'kind'],
            'child', 19,
            'avatar', 17,
            16
          ],
          'circle-color': [
            'case',
            ['==', ['get', 'kind'], 'child'],
            ['case', ['==', ['get', 'isOffline'], true], 'rgba(148, 163, 184, 0.35)', 'rgba(132, 204, 22, 0.35)'],
            ['==', ['get', 'kind'], 'avatar'],
            'rgba(16, 185, 129, 0.35)',
            'rgba(37, 99, 235, 0.25)'
          ],
          'circle-stroke-width': 0
        }
      });
    }

    if (!map.getLayer(LIVE_ENTITIES_LAYER_ID)) {
      map.addLayer({
        id: LIVE_ENTITIES_LAYER_ID,
        type: 'circle',
        source: LIVE_ENTITIES_SOURCE_ID,
        paint: {
          'circle-radius': [
            'match',
            ['get', 'kind'],
            'child', 11,
            'avatar', 10,
            8.5
          ],
          'circle-color': [
            'case',
            ['==', ['get', 'kind'], 'child'],
            ['case', ['==', ['get', 'isOffline'], true], '#475569', '#84cc16'],
            ['==', ['get', 'kind'], 'avatar'],
            '#0f172a',
            '#2563eb'
          ],
          'circle-stroke-color': [
            'match',
            ['get', 'kind'],
            'avatar', '#10b981',
            '#ffffff'
          ],
          'circle-stroke-width': 2.5
        }
      });
    }

    if (!map.getLayer(LIVE_ENTITIES_LABEL_LAYER_ID)) {
      map.addLayer({
        id: LIVE_ENTITIES_LABEL_LAYER_ID,
        type: 'symbol',
        source: LIVE_ENTITIES_SOURCE_ID,
        filter: ['!=', ['get', 'label'], ''],
        layout: {
          'text-field': ['get', 'label'],
          'text-size': 10,
          'text-offset': [0, -1.7],
          'text-anchor': 'bottom',
          'text-allow-overlap': true,
          'text-ignore-placement': true
        },
        paint: {
          'text-color': '#ffffff',
          'text-halo-color': '#0f172a',
          'text-halo-width': 2
        }
      });
    }
  } catch (err) {
    console.warn('MapCore: Chyba při aktualizaci live GeoJSON entit:', err);
  }
}

/**
 * Sestaví čistý HTML obsah popupu po kliknutí na červený vykřičník (rizikové místo).
 */
export function buildHazardPopupHtml(
  hazard: {
    title?: string;
    incidentType?: string;
    summary?: string;
    recommendation?: string;
    timeOfDay?: string;
    sourceLabel?: string;
    severity?: number;
    lng?: number;
    lat?: number;
  },
  activeRouteCoords: [number, number][] = []
): string {
  const title = escapePopupHtml(hazard.title || 'Rizikové místo');
  const incidentType = escapePopupHtml(hazard.incidentType || 'Rizikový úsek');
  const summary = escapePopupHtml(hazard.summary || 'Hlášený incident v databázi bezpečnosti.');
  const recommendation = escapePopupHtml(
    hazard.recommendation || 'Doporučujeme držet se osvětlených ulic s kamerovým dohledem.'
  );
  const timeWindow = escapePopupHtml(normalizeHazardTimeWindow(hazard.timeOfDay, hazard.incidentType));
  const sourceLabel = escapePopupHtml(hazard.sourceLabel || 'OSM / IPR Praha • 2026');

  let avoidanceInfo =
    'Bezpečnostní model SafePath toto místo při výpočtu penalizuje a automaticky upřednostňuje osvětlené ulice s kamerami a řízenými přechody.';

  if (
    activeRouteCoords &&
    activeRouteCoords.length >= 2 &&
    Number.isFinite(hazard.lng) &&
    Number.isFinite(hazard.lat)
  ) {
    try {
      const distMeters = turf.pointToLineDistance(
        turf.point([hazard.lng!, hazard.lat!]),
        turf.lineString(activeRouteCoords),
        { units: 'meters' }
      );
      if (distMeters > 45) {
        avoidanceInfo = `Aktivní bezpečná trasa toto místo cíleně obchází (vede v odstupu cca ${Math.round(distMeters)} m přes sledované a osvětlené úseky).`;
      } else {
        avoidanceInfo = `Trasa prochází v blízkosti tohoto místa (${Math.round(distMeters)} m) – dbejte zvýšené opatrnosti a držte se hlavního osvětleného chodníku.`;
      }
    } catch {
      // Použít výchozí vysvětlení
    }
  }

  return `
    <div style="max-width: 268px; font-family: system-ui, -apple-system, sans-serif; padding: 2px;">
      <div style="display: inline-flex; align-items: center; gap: 4px; font-size: 10px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.04em; color: #dc2626; background: #fef2f2; border: 1px solid #fecaca; padding: 2px 6px; border-radius: 9999px; margin-bottom: 5px;">
        <span>❗</span><span>${incidentType}</span>
      </div>
      <div style="font-size: 12.5px; font-weight: 800; color: #0f172a; line-height: 1.3; margin-bottom: 4px;">
        ${title}
      </div>
      <div style="display: flex; align-items: center; gap: 5px; font-size: 10.5px; font-weight: 700; color: #92400e; background: #fffbeb; border: 1px solid #fde68a; border-radius: 7px; padding: 3px 7px; margin-bottom: 5px;">
        <span>🕒</span><span>Kdy platí nejvíc: ${timeWindow}</span>
      </div>
      <div style="font-size: 11px; color: #475569; line-height: 1.4; margin-bottom: 6px;">
        ${summary}
      </div>
      <div style="font-size: 10.5px; color: #065f46; background: #ecfdf5; border: 1px solid #a7f3d0; border-radius: 8px; padding: 6px 8px; line-height: 1.35;">
        <b style="display: block; margin-bottom: 2px;">🛡️ Proč se mu trasa vyhýbá:</b>
        ${avoidanceInfo}
        <div style="margin-top: 3px; color: #047857;"><i>${recommendation}</i></div>
      </div>
      <div style="margin-top: 6px; padding-top: 4px; border-top: 1px solid #e2e8f0; font-size: 9.5px; font-weight: 600; color: #64748b; display: flex; justify-content: space-between; align-items: center;">
        <span>Zdroj: ${sourceLabel}</span>
      </div>
    </div>
  `;
}

/**
 * Obnoví chybějící canvas sprite ikony registrované MapCore při události `styleimagemissing`.
 */
export function restoreMissingMapCoreImage(map: maplibregl.Map, imageId: string): void {
  if (!map || !imageId) return;
  if (imageId === 'zebra-crossing-icon') {
    ensureZebraCrossingIcon(map);
  } else if (imageId === 'hazard-exclamation-icon') {
    ensureHazardExclamationIcon(map);
  } else if (
    imageId === 'corridor-camera-icon' ||
    imageId === 'corridor-haven-icon' ||
    imageId === 'route-safe-haven-shield-icon' ||
    imageId === 'corridor-school-icon' ||
    imageId === 'corridor-traffic-icon'
  ) {
    ensureCorridorSpriteIcons(map);
  }
}

/**
 * Rychlá O(1) kontrola před spuštěním ensureBaseStyleAndLayers uvnitř styledata událostí.
 */
export function isBaseStyleIntact(map: maplibregl.Map): boolean {
  if (!map || !map.getStyle()) return false;
  if (!map.getLayer('background')) return false;
  if (map.getSource('openmaptiles')) {
    return Boolean(
      map.getLayer('pedestrian-sidewalk-corridor') &&
      map.getLayer('pedestrian-crossings-highlight')
    );
  }
  return Boolean(map.getLayer('street-base-layer'));
}

/**
 * Zaručí, že mapa má vždy načtený a zachovaný podkladový styl, background vrstvu
 * a podle typu stylu buď vektorové vrstvy silnic/chodníků/přechodů, nebo rastrové dlaždice.
 */
export function ensureBaseStyleAndLayers(map: maplibregl.Map): void {
  if (!map || !map.getStyle()) return;
  if (applyingStyleGuards.has(map)) return;

  applyingStyleGuards.add(map);
  try {
    // 1. Zajištění background vrstvy se světlou barvou (nikdy černá)
    if (!map.getLayer('background')) {
      const firstLayerId = map.getStyle()?.layers?.[0]?.id;
      map.addLayer(
        {
          id: 'background',
          type: 'background',
          paint: {
            'background-color': MAP_BACKGROUND_COLOR
          }
        },
        firstLayerId
      );
    }

    // 2. Vektorový styl OpenFreeMap Bright: aplikujeme pěší úpravy silnic, chodníků a přechodů
    if (map.getSource('openmaptiles')) {
      applyPedestrianRoadAndSidewalkStyling(map);
      return;
    }

    // 3. Záložní rastrový styl (Esri World Street Map): zachováme rastrovou vrstvu bez černého pozadí
    if (!map.getSource('street-tiles')) {
      map.addSource('street-tiles', RASTER_FALLBACK_STYLE.sources['street-tiles']);
    }

    if (!map.getLayer('street-base-layer')) {
      const beforeId = map.getLayer('safe-route-glow') ? 'safe-route-glow' : undefined;
      map.addLayer(
        {
          id: 'street-base-layer',
          type: 'raster',
          source: 'street-tiles',
          minzoom: 0,
          maxzoom: 24,
          paint: {
            'raster-fade-duration': 0
          }
        },
        beforeId
      );
    }
  } catch (err) {
    console.warn('MapCore: Bezpečnostní kontrola stylu mapy zachytila chybu:', err);
  } finally {
    applyingStyleGuards.delete(map);
  }
}
