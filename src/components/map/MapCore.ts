import * as maplibregl from 'maplibre-gl';
import { getGlobalCrossingIndex, PedestrianCrossing } from '../../lib/crossings';

export const PRAGUE_CENTER_LNG_LAT: [number, number] = [14.4378, 50.0755];

export const MAP_BACKGROUND_COLOR = '#f8f4f0';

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
 * Vygeneruje ostrý canvas sprite pro přechod pro chodce (bílé pruhy zebry na tmavém podkladu).
 */
function ensureZebraCrossingIcon(map: maplibregl.Map): void {
  if (!map || map.hasImage('zebra-crossing-icon')) return;

  try {
    const size = 32;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Tmavý zaoblený obdélník vozovky pod zebrou pro vysoký kontrast
    ctx.fillStyle = '#334155';
    ctx.beginPath();
    ctx.roundRect(2, 4, 28, 24, 5);
    ctx.fill();

    // Jemný světlý obrys
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Pruhování zebry
    ctx.fillStyle = '#ffffff';
    const stripePositions = [6, 12, 18, 24];
    for (const y of stripePositions) {
      ctx.fillRect(6, y, 20, 3);
    }

    const imageData = ctx.getImageData(0, 0, size, size);
    map.addImage('zebra-crossing-icon', imageData, { pixelRatio: 2 });
  } catch (err) {
    console.warn('MapCore: Nelze vytvořit ikonu přechodu:', err);
  }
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

/**
 * Nastaví u všech textových symbol vrstev vektorového stylu prioritu českých názvů
 * (např. „Praha / Staré Město / Nové Město“ místo anglického `name_en`).
 */
function applyCzechMapLabels(map: maplibregl.Map): void {
  const layers = map.getStyle()?.layers || [];
  for (const layer of layers) {
    if (layer.type !== 'symbol') continue;
    if (layer.id.includes('shield')) continue;
    const textField = (layer.layout as Record<string, unknown> | undefined)?.['text-field'];
    if (!textField) continue;
    if (JSON.stringify(textField).includes('name')) {
      try {
        map.setLayoutProperty(layer.id, 'text-field', CZECH_LABEL_TEXT_FIELD);
      } catch {
        // Ignorovat při změně stylu
      }
    }
  }
}

/**
 * Vylepší vektorový styl OpenFreeMap Bright při přiblížení (zoom >= 15.5 / 16):
 * - upřednostní české popisky (`name:cs` -> `name`),
 * - vozovky mají tmavší asfaltově šedou barvu s tenkým tmavším obrysem (obrubníkem),
 * - chodníky a pěší zóny (footway, pedestrian, path) jsou jasně čitelné světlé pruhy podél budov,
 * - přechody pro chodce jsou zvýrazněné.
 */
function applyPedestrianRoadAndSidewalkStyling(map: maplibregl.Map): void {
  if (!map.getSource('openmaptiles')) return;
  if (map.getLayer('pedestrian-sidewalk-corridor') && map.getLayer('pedestrian-crossings-highlight')) {
    return;
  }

  applyCzechMapLabels(map);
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
            'match',
            ['get', 'class'],
            'primary',
            ['interpolate', ['exponential', 1.2], ['zoom'], 15, 16, 16, 25, 18, 38, 20, 52],
            ['secondary', 'tertiary'],
            ['interpolate', ['exponential', 1.2], ['zoom'], 15, 13, 16, 21, 18, 33, 20, 44],
            ['interpolate', ['exponential', 1.2], ['zoom'], 15, 10, 16, 17, 18, 27, 20, 38]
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
