import 'maplibre-gl/dist/maplibre-gl.css';
import React, { useEffect, useLayoutEffect, useState, useMemo, useRef, useCallback } from 'react';
import * as maplibregl from 'maplibre-gl';
import * as turf from '@turf/turf';
import polyline from '@mapbox/polyline';

import staticSafetyData from '../data/pragueStaticSafety.json';
import { PRAGUE_SAFE_HAVENS, SafeHavenPOI, getSafeHavenTypeLabel } from '../data/safe-havens-poi';
import { useAppStore } from '../store/useAppStore';
import { subscribeToChildSession, ChildSessionData } from '../lib/liveSync';
import { RouteResult, getPointAlongRoute } from '../lib/routing';
import { TransitRouteResult } from '../lib/transitRouting';
import { SafetyFeature, SafeHavenFeature } from '../lib/opendata';
import { OSMSurveillanceFeature } from '../lib/osm-surveillance-harvester';
import { SafetyPoint, getSafetyPointsAlongRoute, buildSafetyPointsCollection, isPointNearRoute } from '../lib/safetyPoints';
import { SafetyReveal } from '../types/safety';
import { useVoiceNavigation } from '../hooks/useVoiceNavigation';
import { useCompassHeading } from '../hooks/useCompassHeading';
import { AudioNavToggle } from './AudioNavToggle';
import { MapErrorBoundary, MapErrorFallback } from './MapErrorBoundary';
import {
  renderRoute,
  renderCombinedTransitRoute,
  clearTransitRouteOverlay,
  renderSosRouteOverlay,
  clearSosRouteOverlay,
  normalizeRouteCoords,
  stopRouteBreathing,
  scheduleRouteBreathing,
  ensureRouteVisibilityAndIcons,
  resetRouteRenderCache
} from './map/RouteLayer';
import { setupMapClickHandler } from './map/ClickHandler';
import {
  PRAGUE_CENTER_LNG_LAT,
  VIBRANT_STREET_STYLE,
  RASTER_FALLBACK_STYLE,
  MAP_ATTRIBUTION_OPTIONS,
  OPTIMAL_MAP_MAX_ZOOM,
  HAZARDS_SOURCE_ID,
  HAZARDS_CLUSTERS_LAYER_ID,
  HAZARDS_LAYER_ID,
  ROUTE_SAFE_HAVENS_LAYER_ID,
  CORRIDOR_POINTS_LAYER_ID,
  LIVE_ENTITIES_LAYER_ID,
  LiveEntityPoint,
  RouteSafeHavenPoint,
  getOptimalMapOptions,
  isBaseStyleIntact,
  ensureBaseStyleAndLayers,
  updateCrossingsOverlayData,
  getAllPragueHazards,
  updateHazardsOverlayLayer,
  updateRouteSafeHavensLayer,
  updateCorridorPointsLayer,
  updateLiveEntitiesLayer,
  buildHazardPopupHtml,
  restoreMissingMapCoreImage
} from './map/MapCore';
import { getSafetyDataFusion } from '../lib/safetyDataFusion';

export { MapErrorBoundary, MapErrorFallback };

export interface UserLocation {
  lat: number;
  lng: number;
  accuracy: number;
  heading?: number | null;
  speed?: number | null;
}

export interface MapEngineProps {
  routeData?: any;
  routeCoordinates?: any;
  routeA?: RouteResult | null;
  routeB?: RouteResult | null;
  routeC?: RouteResult | null;
  fastestRoute?: RouteResult | null;
  showFastestRoute?: boolean;
  travelMode?: 'walk' | 'transit';
  transitRoute?: TransitRouteResult | null;
  selectedRoute?: 'A' | 'B' | 'C';
  startPoint?: { lat: number; lng: number; name?: string } | null;
  endPoint?: { lat: number; lng: number; name?: string } | null;
  userLocation?: UserLocation | null;
  recenterTrigger?: { coords: [number, number]; timestamp: number } | null;
  setStartPoint?: (point: { lat: number; lng: number; name?: string } | null) => void;
  setEndPoint?: (point: { lat: number; lng: number; name?: string } | null) => void;
  onToast?: (message: string) => void;
  safetyNodes?: SafetyFeature[];
  osmCameras?: OSMSurveillanceFeature[];
  safeHavens?: SafeHavenFeature[];
  layers?: {
    cameras?: boolean;
    lights?: boolean;
    havens?: boolean;
    incidents?: boolean;
    zones?: boolean;
    localDataOnly?: boolean;
  };
  timeOfDay?: number;
  center?: [number, number] | null;
  onMapClick?: (lat: number, lng: number, name?: string) => void;
  onSelectStart?: (lat: number, lng: number, name?: string) => void;
  onSelectEnd?: (lat: number, lng: number, name?: string) => void;
  isSimulating?: boolean;
  simulationProgress?: number;
  activeProfiles?: string[];
  scannedLocation?: { lat: number; lng: number; name: string } | null;
  onCloseScanner?: () => void;
  onMapDoubleClick?: (lat: number, lng: number) => void;
  onMapRightClick?: (lat: number, lng: number) => void;
  safeStops?: { lat: number; lng: number; name: string }[];
  childDeviation?: { lat: number; lng: number } | null;
  reveal?: SafetyReveal | null;
  proximityPoint?: [number, number] | null;
  onRouteProximityChange?: (point: [number, number] | null) => void;
  onSelectRoute?: (route: 'A' | 'B' | 'C') => void;
  isRoutingLoading?: boolean;
  routingError?: string | null;
  requestId?: number;
  childLiveLocation?: {
    lat: number;
    lng: number;
    inCorridor?: boolean;
    lastSeen?: number;
    isOffline?: boolean;
    timestamp?: number;
    battery?: number;
  } | null;
  isSosActive?: boolean;
  sosRouteCoords?: [number, number][] | null;
  sosTargetHaven?: SafeHavenPOI | null;
  isChildView?: boolean;
  focusFeatureTrigger?: { featureType: 'camera' | 'traffic_light' | 'school' | 'hazard'; timestamp: number } | null;
  onFocusFeature?: (featureType: 'camera' | 'traffic_light' | 'school' | 'hazard') => void;
}

const getRouteCoordinates = (route?: RouteResult | null): [number, number][] => {
  if (!route) return [];
  let geom: any = route.geometry;
  if (typeof geom === 'string' && geom.trim().length > 0) {
    try {
      const decoded = polyline.decode(geom.trim());
      return decoded.map(([lat, lng]: [number, number]) => [lng, lat]);
    } catch {
      return [];
    }
  }
  if (geom && Array.isArray(geom) && geom.length >= 2) {
    return geom;
  }
  if (route.segments && Array.isArray(route.segments) && route.segments.length > 0) {
    const coords: [number, number][] = [];
    route.segments.forEach((seg) => {
      if (seg.coordinates && Array.isArray(seg.coordinates)) {
        seg.coordinates.forEach((c) => coords.push(c));
      }
    });
    if (coords.length >= 2) return coords;
  }
  return [];
};

const normalizeToLngLat = (coords: [number, number][]): [number, number][] => {
  return coords.map((coord) => {
    // Pokud je první hodnota > 30 (typicky pražská latitude ~50), otoč na [lng, lat]
    return coord[0] > 30 ? [coord[1], coord[0]] : [coord[0], coord[1]];
  });
};

function getCameraAzimuth(cam: { lat: number; lng: number; direction?: number }, routeCoords: [number, number][]): number {
  if (typeof cam.direction === 'number' && !isNaN(cam.direction)) {
    return cam.direction;
  }
  if (!routeCoords || routeCoords.length === 0) return 45;
  let minDist = Infinity;
  let closest: [number, number] = routeCoords[0];
  for (const c of routeCoords) {
    const d = (c[0] - cam.lng) ** 2 + (c[1] - cam.lat) ** 2;
    if (d < minDist) {
      minDist = d;
      closest = c;
    }
  }
  const dLng = closest[0] - cam.lng;
  const dLat = closest[1] - cam.lat;
  let angle = Math.atan2(dLng, dLat) * (180 / Math.PI);
  if (angle < 0) angle += 360;
  return Math.round(angle);
}

export const Map = React.memo(function Map(props: MapEngineProps) {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const [isMapLoaded, setIsMapLoaded] = useState(false);
  const [isCourseUp, setIsCourseUp] = useState(false);
  const [showHazards, setShowHazards] = useState(true);
  const effectiveShowHazards = showHazards && props.layers?.incidents !== false;
  const effectiveShowHazardsRef = useRef(effectiveShowHazards);
  effectiveShowHazardsRef.current = effectiveShowHazards;
  const lastFittedRouteIdRef = useRef<string | null>(null);
  const userInteractedRef = useRef<boolean>(false);

  // Zásada čisté mapy: správa aktivních koridorových prvků přes WebGL GeoJSON (bez DOM markerů)
  interface CorridorFeatureItem {
    type: 'camera' | 'traffic_light' | 'school' | 'hazard' | 'haven';
    lng: number;
    lat: number;
    popupHtml?: string;
    distanceAlongRoute: number;
  }
  const corridorFeaturesRef = useRef<CorridorFeatureItem[]>([]);
  const corridorGeoFeaturesRef = useRef<Array<{ lng: number; lat: number; category: 'camera' | 'haven' | 'school' | 'traffic_light'; bearing?: number; popupHtml: string }>>([]);
  const routeSafeHavensRef = useRef<RouteSafeHavenPoint[]>([]);
  const sosOverlayRef = useRef<{ coords: [number, number][]; haven: SafeHavenPOI | null }>({ coords: [], haven: null });
  const liveEntitiesRef = useRef<LiveEntityPoint[]>([]);
  const transitOverlayRef = useRef<{
    travelMode?: 'walk' | 'transit';
    transitRoute?: TransitRouteResult | null;
    startPoint?: { lat: number; lng: number } | null;
    endPoint?: { lat: number; lng: number } | null;
    isSosActive?: boolean;
  }>({});

  const syncRouteLayersOnMap = useCallback((map: maplibregl.Map, isPending: boolean = false) => {
    const tOverlay = transitOverlayRef.current;
    // Během aktivního SOS nouzového režimu skrýt původní zelenou/modrou trasu a ponechat výhradně červenou SOS trasu
    if (tOverlay.isSosActive) {
      clearTransitRouteOverlay(map);
      renderRoute(map, [], false);
      return;
    }

    const tRoute = tOverlay.transitRoute;
    const isTransitActive = Boolean(
      tOverlay.travelMode === 'transit' &&
      tRoute &&
      !tRoute.isShortWalkFaster &&
      tRoute.transitCoords.length >= 2
    );

    if (isTransitActive && tRoute) {
      const w1 = normalizeRouteCoords(tRoute.walk1Coords || []);
      const transit = normalizeRouteCoords(tRoute.transitCoords || []);
      const w2 = normalizeRouteCoords(tRoute.walk2Coords || []);
      const boardCoord: [number, number] = [tRoute.boardStop.lng, tRoute.boardStop.lat];
      const alightCoord: [number, number] = [tRoute.alightStop.lng, tRoute.alightStop.lat];

      if (tOverlay.startPoint && w1.length >= 1) {
        if (Math.hypot(w1[0][0] - tOverlay.startPoint.lng, w1[0][1] - tOverlay.startPoint.lat) > 0.00001) {
          w1.unshift([tOverlay.startPoint.lng, tOverlay.startPoint.lat]);
        } else {
          w1[0] = [tOverlay.startPoint.lng, tOverlay.startPoint.lat];
        }
      }
      if (w1.length >= 1) {
        const lastW1 = w1[w1.length - 1];
        if (Math.hypot(lastW1[0] - boardCoord[0], lastW1[1] - boardCoord[1]) > 0.00001) {
          w1.push(boardCoord);
        } else {
          w1[w1.length - 1] = boardCoord;
        }
      }
      if (transit.length >= 1) {
        if (Math.hypot(transit[0][0] - boardCoord[0], transit[0][1] - boardCoord[1]) > 0.00001) {
          transit.unshift(boardCoord);
        } else {
          transit[0] = boardCoord;
        }
        const lastT = transit[transit.length - 1];
        if (Math.hypot(lastT[0] - alightCoord[0], lastT[1] - alightCoord[1]) > 0.00001) {
          transit.push(alightCoord);
        } else {
          transit[transit.length - 1] = alightCoord;
        }
      }
      if (w2.length >= 1) {
        if (Math.hypot(w2[0][0] - alightCoord[0], w2[0][1] - alightCoord[1]) > 0.00001) {
          w2.unshift(alightCoord);
        } else {
          w2[0] = alightCoord;
        }
      }
      if (tOverlay.endPoint && w2.length >= 1) {
        const lastW2 = w2[w2.length - 1];
        if (Math.hypot(lastW2[0] - tOverlay.endPoint.lng, lastW2[1] - tOverlay.endPoint.lat) > 0.00001) {
          w2.push([tOverlay.endPoint.lng, tOverlay.endPoint.lat]);
        } else {
          w2[w2.length - 1] = [tOverlay.endPoint.lng, tOverlay.endPoint.lat];
        }
      }

      renderCombinedTransitRoute(map, {
        walk1Coords: w1,
        transitCoords: transit,
        walk2Coords: w2,
        stops: [
          { lng: boardCoord[0], lat: boardCoord[1], label: `Nástup: ${tRoute.boardStop.name}`, kind: 'board', lineLabel: tRoute.lineLabel },
          { lng: alightCoord[0], lat: alightCoord[1], label: `Výstup: ${tRoute.alightStop.name}`, kind: 'alight', lineLabel: tRoute.lineLabel }
        ],
        transitColor: tRoute.lineColor,
        isPending
      });
      return;
    }

    clearTransitRouteOverlay(map);
    const coords = (validCoordsRef.current && validCoordsRef.current.length >= 2) ? validCoordsRef.current : [];
    renderRoute(map, coords, isPending);
  }, []);
  const activeHazardPopupRef = useRef<maplibregl.Popup | null>(null);
  const validCoordsRef = useRef<[number, number][]>([]);
  const clearCorridorElements = () => {
    corridorFeaturesRef.current = [];
    corridorGeoFeaturesRef.current = [];
  };

  // References pro zamezení stale closures při kliknutí do mapy
  const onMapClickRef = useRef(props.onMapClick);
  const startPointRef = useRef(props.startPoint);
  const endPointRef = useRef(props.endPoint);
  const setStartPointRef = useRef(props.setStartPoint);
  const setEndPointRef = useRef(props.setEndPoint);
  const onToastRef = useRef(props.onToast);
  const onSelectStartRef = useRef(props.onSelectStart);
  const onSelectEndRef = useRef(props.onSelectEnd);
  const isChildViewRef = useRef(Boolean(props.isChildView));
  isChildViewRef.current = Boolean(props.isChildView);

  const prevStartKeyRef = useRef<string | null>(null);
  const prevEndKeyRef = useRef<string | null>(null);

  // Reset uživatelského zámku kamery POUZE při výběru nového startu nebo nového cíle
  useEffect(() => {
    const startKey = props.startPoint ? `${props.startPoint.lat.toFixed(5)},${props.startPoint.lng.toFixed(5)}` : null;
    const endKey = props.endPoint ? `${props.endPoint.lat.toFixed(5)},${props.endPoint.lng.toFixed(5)}` : null;

    if (startKey !== prevStartKeyRef.current || endKey !== prevEndKeyRef.current) {
      prevStartKeyRef.current = startKey;
      prevEndKeyRef.current = endKey;
      userInteractedRef.current = false;
      lastFittedRouteIdRef.current = null;
    }
  }, [props.startPoint, props.endPoint]);

  useEffect(() => { onMapClickRef.current = props.onMapClick; }, [props.onMapClick]);
  useEffect(() => { startPointRef.current = props.startPoint; }, [props.startPoint]);
  useEffect(() => { endPointRef.current = props.endPoint; }, [props.endPoint]);
  useEffect(() => { setStartPointRef.current = props.setStartPoint; }, [props.setStartPoint]);
  useEffect(() => { setEndPointRef.current = props.setEndPoint; }, [props.setEndPoint]);
  useEffect(() => { onToastRef.current = props.onToast; }, [props.onToast]);
  useEffect(() => { onSelectStartRef.current = props.onSelectStart; }, [props.onSelectStart]);
  useEffect(() => { onSelectEndRef.current = props.onSelectEnd; }, [props.onSelectEnd]);

  // Jako HTML DOM markery ponecháváme pouze • START a • CÍL; ostatní ikony vykresluje WebGL
  const startMarkerRef = useRef<maplibregl.Marker | null>(null);
  const endMarkerRef = useRef<maplibregl.Marker | null>(null);

  const activeMode = useAppStore((state) => state.activeMode);
  const storePairedCode = useAppStore((state) => state.pairedChildCode);
  const setStoreChildLocation = useAppStore((state) => state.setChildLocation);
  const setChildSession = useAppStore((state) => state.setChildSession);
  const setActiveSafetyStats = useAppStore((state) => state.setActiveSafetyStats);

  const lastSafetyStatsRef = useRef<{ camerasCount: number; crossingsCount: number; hazardsCount: number; havensCount: number } | null>(null);
  const reportSafetyStats = useCallback((stats: { camerasCount: number; crossingsCount: number; hazardsCount: number; havensCount: number }) => {
    const prev = lastSafetyStatsRef.current;
    if (
      prev &&
      prev.camerasCount === stats.camerasCount &&
      prev.crossingsCount === stats.crossingsCount &&
      prev.hazardsCount === stats.hazardsCount &&
      prev.havensCount === stats.havensCount
    ) {
      return;
    }
    lastSafetyStatsRef.current = stats;
    setActiveSafetyStats(stats);
  }, [setActiveSafetyStats]);

  const pairedCode = storePairedCode || (typeof window !== 'undefined' ? localStorage.getItem('safepath_paired_child_code') : null);
  const isChildMode = props.activeProfiles?.includes('child') || activeMode === 'child';
  const isParentMode = !isChildMode && (activeMode === 'parent' || props.activeProfiles?.includes('parent') || false);

  const [childData, setChildData] = useState<ChildSessionData | null>(null);

  // Firebase Realtime Database živé předplatné
  useEffect(() => {
    if (!pairedCode || !isParentMode) {
      setChildData(null);
      return;
    }

    const unsubscribe = subscribeToChildSession(pairedCode, (data) => {
      if (data && typeof data.lat === 'number' && typeof data.lng === 'number') {
        setChildData(data);
        setChildSession(data);
        setStoreChildLocation({ lat: data.lat, lng: data.lng });
      } else {
        setChildData(null);
      }
    });

    return () => {
      unsubscribe();
    };
  }, [pairedCode, isParentMode, setChildSession, setStoreChildLocation]);

  const isDeviated = childData !== null && childData.inCorridor === false;
  const isLowBattery = Boolean(
    childData?.low_battery_alert ||
    (childData?.battery !== undefined && childData.battery <= 15 && childData.charging !== true)
  );

  const [isHeartbeatLost, setIsHeartbeatLost] = useState<boolean>(false);
  const [minutesSinceLastSeen, setMinutesSinceLastSeen] = useState<number>(0);
  const [gpsTimedOut, setGpsTimedOut] = useState<boolean>(false);

  // Po ~5 sekundách bez aktivní GPS/živé polohy přepnout stav „Čekám na polohu“ na klidný režim plánování
  useEffect(() => {
    if (childData || props.userLocation) {
      setGpsTimedOut(false);
      return;
    }
    setGpsTimedOut(false);
    const timer = setTimeout(() => {
      setGpsTimedOut(true);
    }, 5000);
    return () => clearTimeout(timer);
  }, [childData, props.userLocation, pairedCode]);

  const childDataRef = useRef(childData);
  childDataRef.current = childData;
  const childLiveLocRef = useRef(props.childLiveLocation);
  childLiveLocRef.current = props.childLiveLocation;

  // Heartbeat Watchdog
  useEffect(() => {
    if (!pairedCode || !isParentMode) {
      setIsHeartbeatLost(false);
      setMinutesSinceLastSeen(0);
      return;
    }

    const checkHeartbeat = () => {
      const activeChild = childDataRef.current || childLiveLocRef.current;
      const lastSeen = activeChild?.lastSeen || activeChild?.timestamp;
      if (lastSeen && typeof lastSeen === 'number') {
        const diffMs = Date.now() - lastSeen;
        if (diffMs > 60000) {
          setIsHeartbeatLost(true);
          const mins = Math.max(1, Math.floor(diffMs / 60000));
          setMinutesSinceLastSeen(mins);
        } else {
          setIsHeartbeatLost(false);
          setMinutesSinceLastSeen(0);
        }
      } else {
        setIsHeartbeatLost(false);
      }
    };

    checkHeartbeat();
    const interval = setInterval(checkHeartbeat, 10000);
    return () => clearInterval(interval);
  }, [pairedCode, isParentMode]);

  const storeSafeHaven = useAppStore((state) => state.activeSafeHaven);
  const isSos = Boolean(props.isSosActive || storeSafeHaven);

  const effectiveChildLocation = (childData || props.childLiveLocation)
    ? {
        ...(childData || props.childLiveLocation)!,
        isOffline: isHeartbeatLost
      }
    : null;

  // Aktivní trasa
  const activeRoute = props.selectedRoute === 'A'
    ? props.routeA
    : props.selectedRoute === 'B'
      ? props.routeB
      : props.selectedRoute === 'C'
        ? props.routeC
        : props.routeA;

  // Efektivní aktuální poloha pro navigaci
  const currentNavPosition = useMemo(() => {
    if (props.isSimulating && activeRoute?.segments) {
      const pt = getPointAlongRoute(activeRoute.segments, props.simulationProgress ?? 0);
      if (pt) return { lat: pt[0], lng: pt[1], accuracy: 5 };
    }
    if (childData && typeof childData.lat === 'number' && typeof childData.lng === 'number') {
      return { lat: childData.lat, lng: childData.lng, accuracy: 5 };
    }
    if (props.childLiveLocation && typeof props.childLiveLocation.lat === 'number') {
      return { lat: props.childLiveLocation.lat, lng: props.childLiveLocation.lng, accuracy: 5 };
    }
    if (props.userLocation) {
      return {
        lat: props.userLocation.lat,
        lng: props.userLocation.lng,
        accuracy: props.userLocation.accuracy,
        heading: props.userLocation.heading,
        speed: props.userLocation.speed
      };
    }
    return null;
  }, [props.isSimulating, props.simulationProgress, activeRoute, childData, props.childLiveLocation, props.userLocation]);

  // Hlasová a haptická turn-by-turn navigace
  const {
    isVoiceEnabled,
    toggleVoice,
    lastSpokenText
  } = useVoiceNavigation({
    currentLocation: currentNavPosition,
    activeRoute: activeRoute ?? null,
    snappedCrossings: activeRoute?.snappedCrossings,
    staticCrossings: staticSafetyData?.crossings as any[]
  });

  const [visibleSpokenText, setVisibleSpokenText] = useState<string | null>(null);

  useEffect(() => {
    if (lastSpokenText) {
      setVisibleSpokenText(lastSpokenText);
      const timer = setTimeout(() => {
        setVisibleSpokenText(null);
      }, 4500);
      return () => clearTimeout(timer);
    }
  }, [lastSpokenText]);

  // Vyhlazení azimutu pro rotaci mapy aktivní pouze při Course-Up režimu (šetří CPU i re-rendery)
  const { heading: effectiveHeading } = useCompassHeading({
    enabled: isCourseUp,
    gpsHeading: currentNavPosition?.heading ?? props.userLocation?.heading,
    speed: currentNavPosition?.speed ?? props.userLocation?.speed,
    accuracy: currentNavPosition?.accuracy ?? props.userLocation?.accuracy,
    minWalkingSpeedMps: 0.5
  });

  // Pomocná funkce pro zaručené vykreslení vrstvy nejrychlejší alternativní trasy
  const drawFastestRoute = (map: maplibregl.Map) => {
    if (!map.getStyle()) {
      map.once('load', () => drawFastestRoute(map));
      return;
    }

    const rawFastestCoords = getRouteCoordinates(props.fastestRoute);
    const normalizedFastestCoords = (!props.isSosActive && props.showFastestRoute && rawFastestCoords.length >= 2)
      ? normalizeToLngLat(rawFastestCoords)
      : [];

    const fastestData: GeoJSON.Feature<GeoJSON.LineString> = {
      type: 'Feature',
      properties: {},
      geometry: {
        type: 'LineString',
        coordinates: normalizedFastestCoords
      }
    };

    const existingFastestSource = map.getSource('fastest-route') as maplibregl.GeoJSONSource | undefined;
    if (!existingFastestSource) {
      map.addSource('fastest-route', {
        type: 'geojson',
        data: fastestData
      });
    } else {
      existingFastestSource.setData(fastestData);
    }

    if (!map.getLayer('fastest-route-corridor')) {
      map.addLayer({
        id: 'fastest-route-corridor',
        type: 'line',
        source: 'fastest-route',
        layout: {
          'line-cap': 'round',
          'line-join': 'round'
        },
        paint: {
          'line-color': '#94a3b8',
          'line-width': 4,
          'line-dasharray': [2, 2],
          'line-opacity': 0.75
        }
      });
    }
  };

  // 1. Inicializace MapLibre GL mapy se spolehlivým životním cyklem Reactu
  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) return;

    let initialCenter = PRAGUE_CENTER_LNG_LAT;
    const initialRouteCoords = normalizeToLngLat(getRouteCoordinates(activeRoute));
    if (props.center) {
      initialCenter = props.center[0] > 30 ? [props.center[1], props.center[0]] : [props.center[0], props.center[1]];
    } else if (initialRouteCoords.length > 0) {
      initialCenter = initialRouteCoords[0];
    } else if (props.userLocation) {
      initialCenter = [props.userLocation.lng, props.userLocation.lat];
    }

    let hasFallenBackToRaster = false;

    const optimalMapOptions = getOptimalMapOptions();
    let map: maplibregl.Map;
    try {
      map = new maplibregl.Map({
        container: mapContainerRef.current,
        style: VIBRANT_STREET_STYLE,
        center: initialCenter,
        zoom: 14,
        maxZoom: OPTIMAL_MAP_MAX_ZOOM,
        pitch: 0,
        bearing: 0,
        touchZoomRotate: true,
        boxZoom: false,
        attributionControl: false,
        ...optimalMapOptions
      });
    } catch (initErr: any) {
      console.error('SafePath: Chyba inicializace MapLibre/WebGL:', initErr);
      return;
    }

    // Kompaktní atribuce umístěná vlevo od tlačítka SAFE HAVEN (SOS) — od prvního načtení sbalená jen do ikony (i)
    map.addControl(new maplibregl.AttributionControl(MAP_ATTRIBUTION_OPTIONS), 'bottom-right');

    let userToggledAttrib = false;
    const collapseAttributionIfUntouched = () => {
      if (userToggledAttrib) return;
      const attribEl = mapContainerRef.current?.querySelector('.maplibregl-ctrl-attrib') as HTMLElement | null;
      if (attribEl && attribEl.classList.contains('maplibregl-compact-show')) {
        attribEl.classList.remove('maplibregl-compact-show');
      }
    };
    const attribButtonEl = mapContainerRef.current?.querySelector('.maplibregl-ctrl-attrib-button') as HTMLElement | null;
    const handleAttribButtonClick = () => {
      userToggledAttrib = true;
    };
    attribButtonEl?.addEventListener('click', handleAttribButtonClick);
    collapseAttributionIfUntouched();
    map.on('sourcedata', collapseAttributionIfUntouched);

    // Navigační kompas v pravém horním rohu (na mobilech < 768px skryt v CSS)
    map.addControl(new maplibregl.NavigationControl({ visualizePitch: false }), 'top-right');

    const activeHazardPopup = new maplibregl.Popup({
      offset: 18,
      closeButton: true,
      maxWidth: '280px'
    });
    activeHazardPopupRef.current = activeHazardPopup;

    const openHazardPopup = (e: maplibregl.MapMouseEvent & { features?: maplibregl.MapGeoJSONFeature[] }) => {
      const feature = e.features?.[0];
      if (!feature || feature.geometry.type !== 'Point') return;
      const [hLng, hLat] = feature.geometry.coordinates as [number, number];
      const fProps = (feature.properties || {}) as Record<string, any>;
      const html = buildHazardPopupHtml(
        {
          title: fProps.title,
          incidentType: fProps.incidentType,
          summary: fProps.summary,
          recommendation: fProps.recommendation,
          timeOfDay: fProps.timeOfDay,
          sourceLabel: fProps.sourceLabel,
          severity: Number(fProps.severity),
          lng: hLng,
          lat: hLat
        },
        validCoordsRef.current
      );
      activeHazardPopup.setLngLat([hLng, hLat]).setHTML(html).addTo(map);
    };

    const openGeoFeaturePopup = (e: maplibregl.MapMouseEvent & { features?: maplibregl.MapGeoJSONFeature[] }) => {
      const feature = e.features?.[0];
      if (!feature || feature.geometry.type !== 'Point') return;
      const popupHtml = feature.properties?.popupHtml;
      if (!popupHtml) return;
      const [fLng, fLat] = feature.geometry.coordinates as [number, number];
      activeHazardPopup.setLngLat([fLng, fLat]).setHTML(String(popupHtml)).addTo(map);
    };

    const bindInteractiveCursor = (layerId: string) => {
      map.on('mouseenter', layerId, () => {
        map.getCanvas().style.cursor = 'pointer';
      });
      map.on('mouseleave', layerId, () => {
        map.getCanvas().style.cursor = '';
      });
    };

    const openHazardCluster = (e: maplibregl.MapMouseEvent & { features?: maplibregl.MapGeoJSONFeature[] }) => {
      const feature = e.features?.[0];
      if (!feature || feature.geometry.type !== 'Point') return;
      const clusterId = Number(feature.properties?.cluster_id);
      if (!Number.isFinite(clusterId)) return;
      const source = map.getSource(HAZARDS_SOURCE_ID) as maplibregl.GeoJSONSource | undefined;
      if (!source || typeof source.getClusterExpansionZoom !== 'function') return;
      const [cLng, cLat] = feature.geometry.coordinates as [number, number];
      source.getClusterExpansionZoom(clusterId)
        .then((zoom) => {
          map.easeTo({
            center: [cLng, cLat],
            zoom: Math.min(Math.max(zoom, map.getZoom() + 1), 16),
            duration: 450
          });
        })
        .catch(() => undefined);
    };

    bindInteractiveCursor(HAZARDS_CLUSTERS_LAYER_ID);
    bindInteractiveCursor(HAZARDS_LAYER_ID);
    bindInteractiveCursor(ROUTE_SAFE_HAVENS_LAYER_ID);
    bindInteractiveCursor(CORRIDOR_POINTS_LAYER_ID);
    bindInteractiveCursor(LIVE_ENTITIES_LAYER_ID);

    map.on('click', HAZARDS_CLUSTERS_LAYER_ID, openHazardCluster);
    map.on('click', HAZARDS_LAYER_ID, openHazardPopup);
    map.on('click', ROUTE_SAFE_HAVENS_LAYER_ID, openGeoFeaturePopup);
    map.on('click', CORRIDOR_POINTS_LAYER_ID, openGeoFeaturePopup);
    map.on('click', LIVE_ENTITIES_LAYER_ID, openGeoFeaturePopup);

    map.on('load', () => {
      collapseAttributionIfUntouched();
      map.resize();
      resetRouteRenderCache(map);
      ensureBaseStyleAndLayers(map);
      updateCrossingsOverlayData(map);
      updateHazardsOverlayLayer(map, effectiveShowHazardsRef.current);
      updateRouteSafeHavensLayer(map, routeSafeHavensRef.current);
      updateCorridorPointsLayer(map, corridorGeoFeaturesRef.current);
      updateLiveEntitiesLayer(map, liveEntitiesRef.current);
      stopRouteBreathing(map);
      drawFastestRoute(map);
      syncRouteLayersOnMap(map, false);
      if (sosOverlayRef.current.coords.length >= 2) {
        renderSosRouteOverlay(
          map,
          sosOverlayRef.current.coords,
          sosOverlayRef.current.haven
            ? { lng: sosOverlayRef.current.haven.coords[1], lat: sosOverlayRef.current.haven.coords[0], label: sosOverlayRef.current.haven.name }
            : null
        );
      }
      setIsMapLoaded(true);
    });

    map.on('style.load', () => {
      collapseAttributionIfUntouched();
      resetRouteRenderCache(map);
      ensureBaseStyleAndLayers(map);
      updateCrossingsOverlayData(map);
      updateHazardsOverlayLayer(map, effectiveShowHazardsRef.current);
      updateRouteSafeHavensLayer(map, routeSafeHavensRef.current);
      updateCorridorPointsLayer(map, corridorGeoFeaturesRef.current);
      updateLiveEntitiesLayer(map, liveEntitiesRef.current);
      stopRouteBreathing(map);
      drawFastestRoute(map);
      syncRouteLayersOnMap(map, false);
      if (sosOverlayRef.current.coords.length >= 2) {
        renderSosRouteOverlay(
          map,
          sosOverlayRef.current.coords,
          sosOverlayRef.current.haven
            ? { lng: sosOverlayRef.current.haven.coords[1], lat: sosOverlayRef.current.haven.coords[0], label: sosOverlayRef.current.haven.name }
            : null
        );
      }
    });

    // Ochrana stylu a vrstev trasy při změnách styledata (pouze pokud chybí základní vrstva – neopakuje se v cyklu)
    map.on('styledata', () => {
      if (!isBaseStyleIntact(map)) {
        ensureBaseStyleAndLayers(map);
      }
      if (validCoordsRef.current?.length >= 2 || transitOverlayRef.current?.transitRoute) {
        syncRouteLayersOnMap(map, false);
      }
    });

    // Zotavení vlastních canvas ikon (zebry, červené vykřičníky, kamery/přechody), pokud je MapLibre vyžádá po reloadu stylu
    map.on('styleimagemissing', (e: any) => {
      const missingId = e?.id;
      if (missingId) {
        restoreMissingMapCoreImage(map, missingId);
      }
    });

    map.on('moveend', () => {
      if (validCoordsRef.current && validCoordsRef.current.length >= 2) {
        ensureRouteVisibilityAndIcons(map);
      }
    });

    // Bezpečné ošetření chyb dlaždic / vektorového stylu s automatickým fallbackem
    map.on('error', (e: any) => {
      if (e?.error?.message?.includes('abort') || e?.status === 404) return;
      console.warn('SafePath: MapLibre tile/render warning:', e);
      if (!hasFallenBackToRaster && !map.getStyle()) {
        hasFallenBackToRaster = true;
        map.setStyle(RASTER_FALLBACK_STYLE);
        return;
      }
      ensureBaseStyleAndLayers(map);
    });

    // Obnovení WebGL kontextu při ztrátě (např. na mobilu při přepínání oken/WebView)
    const canvas = map.getCanvas();
    const handleContextLost = (e: Event) => {
      e.preventDefault();
      console.warn('SafePath: WebGL context ztracen, čekám na obnovení...');
    };
    const handleContextRestored = () => {
      console.warn('SafePath: WebGL context obnoven, obnovuji styl a vrstvy...');
      map.resize();
      resetRouteRenderCache(map);
      ensureBaseStyleAndLayers(map);
      syncRouteLayersOnMap(map, false);
      drawFastestRoute(map);
    };
    canvas.addEventListener('webglcontextlost', handleContextLost);
    canvas.addEventListener('webglcontextrestored', handleContextRestored);

    // Uživatelský zámek kamery pro zamezení gumového zoomu (Rubberbanding)
    map.on('dragstart', () => { userInteractedRef.current = true; });
    map.on('zoomstart', (e: any) => { if (e.originalEvent) userInteractedRef.current = true; });
    map.on('rotatestart', () => { userInteractedRef.current = true; });

    setupMapClickHandler(
      map,
      () => startPointRef.current,
      () => endPointRef.current,
      (pt) => {
        if (isChildViewRef.current) return;
        startPointRef.current = { lat: pt.lat, lng: pt.lng };
        onSelectStartRef.current?.(pt.lat, pt.lng);
      },
      (pt) => {
        if (isChildViewRef.current) return;
        endPointRef.current = { lat: pt.lat, lng: pt.lng };
        onSelectEndRef.current?.(pt.lat, pt.lng);
      },
      (pt) => {
        if (isChildViewRef.current) return;
        endPointRef.current = null;
        startPointRef.current = { lat: pt.lat, lng: pt.lng };
        setEndPointRef.current?.(null);
        onSelectStartRef.current?.(pt.lat, pt.lng);
        onToastRef.current?.('Nový start nastaven. Nyní klepněte na cíl.');
      }
    );

    map.on('dblclick', (e: maplibregl.MapMouseEvent) => {
      props.onMapDoubleClick?.(e.lngLat.lat, e.lngLat.lng);
    });

    mapRef.current = map;

    const handleResize = () => {
      map.resize();
    };
    window.addEventListener('resize', handleResize);

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible' && mapRef.current) {
        mapRef.current.resize();
        syncRouteLayersOnMap(mapRef.current, false);
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && mapContainerRef.current) {
      resizeObserver = new ResizeObserver(() => {
        if (mapRef.current) {
          mapRef.current.resize();
        }
      });
      resizeObserver.observe(mapContainerRef.current);
    }

    // Záložní přepočet rozměrů pro pomalejší WebView (Instagram, Facebook in-app prohlížeče)
    const resizeTimer1 = setTimeout(() => {
      if (mapRef.current) mapRef.current.resize();
    }, 150);

    const resizeTimer2 = setTimeout(() => {
      if (mapRef.current) mapRef.current.resize();
    }, 300);

    const resizeTimer3 = setTimeout(() => {
      if (mapRef.current) mapRef.current.resize();
    }, 800);

    return () => {
      attribButtonEl?.removeEventListener('click', handleAttribButtonClick);
      map.off('sourcedata', collapseAttributionIfUntouched);
      canvas.removeEventListener('webglcontextlost', handleContextLost);
      canvas.removeEventListener('webglcontextrestored', handleContextRestored);
      window.removeEventListener('resize', handleResize);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (resizeObserver) {
        resizeObserver.disconnect();
        resizeObserver = null;
      }
      clearTimeout(resizeTimer1);
      clearTimeout(resizeTimer2);
      clearTimeout(resizeTimer3);
      stopRouteBreathing(mapRef.current);
      resetRouteRenderCache(mapRef.current);
      setIsMapLoaded(false);
      clearCorridorElements();
      if (startMarkerRef.current) {
        startMarkerRef.current.remove();
        startMarkerRef.current = null;
      }
      if (endMarkerRef.current) {
        endMarkerRef.current.remove();
        endMarkerRef.current = null;
      }
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
      }
    };
  }, []);

  const routeData = props.routeData ?? props.routeCoordinates ?? activeRoute;

  const validCoords: [number, number][] = useMemo(() => {
    // Podpora pro libovolný formát trasy s prioritou na props.routeA
    const source = props.routeA || activeRoute || props.routeData || props.routeCoordinates;
    if (!source) return [];

    let rawPoints = 
      props.routeA?.geometry ||
      activeRoute?.geometry ||
      source?.coordinates || 
      source?.geometry?.coordinates || 
      source?.geometry || 
      source?.path || 
      source?.points || 
      source?.latlngs || 
      (Array.isArray(source) ? source : null);

    // Pokud přišla zakódovaná polyline jako řetězec, dekóduj ji
    if (typeof rawPoints === 'string') {
      try {
        rawPoints = polyline.decode(rawPoints).map(([lat, lng]) => [lng, lat]);
      } catch (e) {
        console.error('Chyba dekódování polyline:', e);
      }
    }

    const rawCoords = normalizeRouteCoords(Array.isArray(rawPoints) ? rawPoints : []);
    if (rawCoords.length < 2) return [];

    const resultCoords: [number, number][] = [...rawCoords];

    // Plynulé napojení na přesné souřadnice markeru • START bez mezery
    if (props.startPoint) {
      const sLng = props.startPoint.lng;
      const sLat = props.startPoint.lat;
      const first = resultCoords[0];
      if (Math.hypot(first[0] - sLng, first[1] - sLat) > 0.0000005) {
        resultCoords.unshift([sLng, sLat]);
      } else {
        resultCoords[0] = [sLng, sLat];
      }
    }

    // Plynulé napojení na přesné souřadnice markeru • CÍL bez mezery
    if (props.endPoint) {
      const eLng = props.endPoint.lng;
      const eLat = props.endPoint.lat;
      const last = resultCoords[resultCoords.length - 1];
      if (Math.hypot(last[0] - eLng, last[1] - eLat) > 0.0000005) {
        resultCoords.push([eLng, eLat]);
      } else {
        resultCoords[resultCoords.length - 1] = [eLng, eLat];
      }
    }

    return resultCoords;
  }, [
    props.routeA,
    props.routeA?.geometry,
    props.routeB?.geometry,
    props.routeC?.geometry,
    props.routeData,
    props.routeCoordinates,
    props.selectedRoute,
    props.startPoint?.lat,
    props.startPoint?.lng,
    props.endPoint?.lat,
    props.endPoint?.lng,
    activeRoute
  ]);

  const hasBothPoints = Boolean(props.startPoint && props.endPoint);
  const hasCalculatedRoute = Boolean(
    routeData && (
      (Array.isArray(routeData) && routeData.length >= 2) ||
      (routeData.geometry && (Array.isArray(routeData.geometry) ? routeData.geometry.length >= 2 : typeof routeData.geometry === 'string')) ||
      (routeData.coordinates && routeData.coordinates.length >= 2) ||
      (activeRoute && ((activeRoute.geometry && activeRoute.geometry.length >= 2) || (activeRoute.segments && activeRoute.segments.length > 0)))
    )
  );

  const showSelectionBanner = !hasBothPoints && !hasCalculatedRoute && Boolean(
    (props.startPoint && !props.endPoint) || (!props.startPoint && props.endPoint)
  );

  validCoordsRef.current = validCoords;

  const isRoutePending = Boolean(props.isRoutingLoading);

  // Přechod při výpočtu trasy s prahovou hodnotou 1000 ms:
  // - Pokud se nová trasa dopočítá do 1 s, vykreslí se okamžitě a čekací animace se nespouští.
  // - Pokud výpočet trvá déle než 1 s pro aktuální requestId, spustíme jemné dýchání vrstvy.
  // - Jakmile nová trasa dorazí (nebo je výpočet ukončen/zrušen), animace se ihned zastaví.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (props.isRoutingLoading) {
      scheduleRouteBreathing(map, props.requestId || 0, validCoordsRef.current);
    } else {
      stopRouteBreathing(map);
    }

    return () => {
      stopRouteBreathing(map);
    };
  }, [props.isRoutingLoading, props.requestId]);

  // 2. Synchronní vykreslení pěší nebo kombinované trasy MHD + pěšky WebGL vrstvami
  const isMultiLegTransit = Boolean(
    props.travelMode === 'transit' &&
    props.transitRoute &&
    !props.transitRoute.isShortWalkFaster &&
    props.transitRoute.transitCoords.length >= 2
  );

  const normalizedSosCoords = useMemo(
    () => normalizeRouteCoords(props.sosRouteCoords || []),
    [props.sosRouteCoords]
  );

  sosOverlayRef.current = {
    coords: normalizedSosCoords,
    haven: props.sosTargetHaven || null
  };

  transitOverlayRef.current = {
    travelMode: props.travelMode,
    transitRoute: props.transitRoute,
    startPoint: props.startPoint,
    endPoint: props.endPoint,
    isSosActive: Boolean(props.isSosActive)
  };

  useLayoutEffect(() => {
    validCoordsRef.current = validCoords;
    const map = mapRef.current;
    if (!map) return;

    syncRouteLayersOnMap(map, isRoutePending);
  }, [validCoords, isRoutePending, isMapLoaded, isMultiLegTransit, props.transitRoute, props.startPoint?.lat, props.startPoint?.lng, props.endPoint?.lat, props.endPoint?.lng, props.isSosActive, syncRouteLayersOnMap]);

  // Chytré automatické přizpůsobení pohledu na každou novou trasu (~60–75 % viditelné plochy mapy)
  useEffect(() => {
    if (props.isSosActive) {
      lastFittedRouteIdRef.current = null;
      return;
    }
    const map = mapRef.current;
    if (!map || !isMapLoaded || !validCoords || validCoords.length < 2) {
      if (!validCoords || validCoords.length < 2) {
        lastFittedRouteIdRef.current = null;
      }
      return;
    }

    const transitKey = isMultiLegTransit && props.transitRoute
      ? `${props.transitRoute.boardStop.id}->${props.transitRoute.alightStop.id}`
      : 'walk';
    const routeSignature = `${transitKey}:${validCoords[0].join(',')}-${validCoords[validCoords.length - 1].join(',')}-${validCoords.length}`;
    if (lastFittedRouteIdRef.current === routeSignature) return;
    lastFittedRouteIdRef.current = routeSignature;

    // Kontejner mapy je na desktopu již vpravo od levého panelu (flex-1), proto nepoužíváme dvojitý levý offset
    const isDesktop = typeof window !== 'undefined' && window.innerWidth >= 768;
    const rawSheetCss = typeof window !== 'undefined'
      ? parseInt(getComputedStyle(document.documentElement).getPropertyValue('--bottom-sheet-height') || '0', 10)
      : 0;
    const mobileBottomSheetPx = typeof window !== 'undefined' && !isDesktop
      ? (props.isChildView ? 145 : (rawSheetCss > 60 ? rawSheetCss : 165) + 52)
      : 0;
    const fitPadding = isDesktop
      ? { top: 110, bottom: 140, left: 85, right: 120 }
      : { top: props.isChildView ? 145 : 88, bottom: mobileBottomSheetPx, left: 48, right: 56 };

    // Sestavení ohraničujícího obdélníku zahrnujícího celou trasu i markery • START a • CÍL
    const bounds = new maplibregl.LngLatBounds();
    validCoords.forEach((c) => bounds.extend(c));
    if (isMultiLegTransit && props.transitRoute) {
      normalizeRouteCoords(props.transitRoute.walk1Coords).forEach((c) => bounds.extend(c));
      normalizeRouteCoords(props.transitRoute.transitCoords).forEach((c) => bounds.extend(c));
      normalizeRouteCoords(props.transitRoute.walk2Coords).forEach((c) => bounds.extend(c));
    }
    if (props.startPoint) {
      bounds.extend([props.startPoint.lng, props.startPoint.lat]);
    }
    if (props.endPoint) {
      bounds.extend([props.endPoint.lng, props.endPoint.lat]);
    }

    // Plynulé zarámování trasy v rozsahu zoomu 12 až 16.5, aby krátké trasy nebyly z výšky celé Prahy
    try {
      const targetCamera = map.cameraForBounds(bounds, {
        padding: fitPadding,
        maxZoom: 16.5
      });

      if (targetCamera && typeof targetCamera.zoom === 'number') {
        const clampedZoom = Math.max(12, Math.min(16.5, targetCamera.zoom));
        map.easeTo({
          center: targetCamera.center,
          zoom: clampedZoom,
          bearing: 0,
          duration: 550,
          essential: true
        });
        return;
      }
    } catch {
      // Fallback na fitBounds níže
    }

    map.fitBounds(bounds, {
      padding: fitPadding,
      maxZoom: 16.5,
      duration: 550
    });
  }, [validCoords, isMapLoaded, isMultiLegTransit, props.transitRoute, props.startPoint, props.endPoint, props.isSosActive]);

  // Vykreslení a zarámování nouzové SOS trasy do nejbližšího Safe Havenu
  useEffect(() => {
    sosOverlayRef.current = { coords: normalizedSosCoords, haven: props.sosTargetHaven || null };
    const map = mapRef.current;
    if (!map || !isMapLoaded) return;

    if (props.isSosActive && normalizedSosCoords.length >= 2) {
      const targetPt = props.sosTargetHaven
        ? {
            lng: props.sosTargetHaven.coords[1],
            lat: props.sosTargetHaven.coords[0],
            label: `ÚKRYT: ${props.sosTargetHaven.name}`
          }
        : null;
      renderSosRouteOverlay(map, normalizedSosCoords, targetPt);

      const bounds = new maplibregl.LngLatBounds();
      normalizedSosCoords.forEach((c) => bounds.extend(c));
      if (targetPt) bounds.extend([targetPt.lng, targetPt.lat]);
      const isDesktop = typeof window !== 'undefined' && window.innerWidth >= 768;
      const rawSheetCss = typeof window !== 'undefined'
        ? parseInt(getComputedStyle(document.documentElement).getPropertyValue('--bottom-sheet-height') || '0', 10)
        : 0;
      const mobileBottom = typeof window !== 'undefined' && !isDesktop
        ? (props.isChildView ? 145 : (rawSheetCss > 60 ? rawSheetCss : 165) + 52)
        : 120;
      const mobileSosTop = props.isChildView ? 190 : 240;
      map.fitBounds(bounds, {
        padding: isDesktop
          ? { top: 160, bottom: 130, left: 80, right: 110 }
          : { top: mobileSosTop, bottom: mobileBottom, left: 48, right: 56 },
        maxZoom: 16.8,
        duration: 500
      });
    } else {
      lastFittedRouteIdRef.current = null;
      clearSosRouteOverlay(map);
    }
  }, [props.isSosActive, normalizedSosCoords, props.sosTargetHaven, props.isChildView, isMapLoaded]);

  // Synchronizace viditelnosti vrstvy červených vykřičníků (incidenty a kolizní místa)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !isMapLoaded) return;
    updateHazardsOverlayLayer(map, effectiveShowHazards);
  }, [isMapLoaded, effectiveShowHazards]);

  // Podpora pro volitelnou linku nejrychlejší alternativní trasy
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    drawFastestRoute(map);
  }, [props.showFastestRoute, props.fastestRoute, props.isSosActive, isMapLoaded]);

  // 3. Plynulé vycentrování mapy na pokyn uživatele (GPS recenter / center prop)
  const lastRecenterRef = useRef<number>(0);
  const lastCenterKeyRef = useRef<string | null>(null);
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !isMapLoaded) return;

    if (props.recenterTrigger && props.recenterTrigger.timestamp > lastRecenterRef.current) {
      lastRecenterRef.current = props.recenterTrigger.timestamp;
      const rc = props.recenterTrigger.coords;
      const normalizedRc: [number, number] = rc[0] > 30 ? [rc[1], rc[0]] : [rc[0], rc[1]];
      map.flyTo({
        center: normalizedRc,
        zoom: 17,
        duration: 1000
      });
      return;
    }

    if (props.center && (!validCoords || validCoords.length < 2)) {
      const centerKey = `${props.center[0].toFixed(5)},${props.center[1].toFixed(5)}`;
      if (lastCenterKeyRef.current !== centerKey) {
        lastCenterKeyRef.current = centerKey;
        const c = props.center;
        const normalizedCenter: [number, number] = c[0] > 30 ? [c[1], c[0]] : [c[0], c[1]];
        map.flyTo({
          center: normalizedCenter,
          zoom: 15,
          duration: 1000
        });
      }
    }
  }, [props.recenterTrigger, props.center, isMapLoaded, validCoords]);

  // 4. Course-Up rotace mapy při navigaci (bez překreslování DOM markerů)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const loc = currentNavPosition || props.userLocation;
    if (loc && isCourseUp && typeof effectiveHeading === 'number') {
      map.easeTo({
        center: [loc.lng, loc.lat],
        bearing: effectiveHeading,
        pitch: 0,
        duration: 800
      });
    }
  }, [currentNavPosition, props.userLocation, effectiveHeading, isCourseUp]);

  // 6. Start a Cíl Markery: synchronní ukotvení a plynulé posouvání bez blikání či přemazávání DOMu
  useLayoutEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    // Start
    if (props.startPoint) {
      const markerLng = props.startPoint.lng;
      const markerLat = props.startPoint.lat;

      if (!startMarkerRef.current) {
        const startEl = document.createElement('div');
        startEl.style.cssText = 'box-sizing: border-box !important; display: inline-flex !important; align-items: center !important; justify-content: center !important; gap: 5px !important; padding: 4px 10px !important; background: #059669 !important; color: #ffffff !important; font-size: 11px !important; font-weight: 800 !important; border-radius: 9999px !important; border: 2px solid #ffffff !important; box-shadow: 0 4px 12px rgba(0,0,0,0.3) !important; white-space: nowrap !important; width: auto !important; min-width: max-content !important; flex-shrink: 0 !important; overflow: visible !important; line-height: 1 !important; z-index: 50 !important; cursor: pointer !important; user-select: none !important;';
        startEl.innerHTML = `<span style="display: inline-block !important; width: 6px !important; height: 6px !important; border-radius: 50% !important; background: #ffffff !important; flex-shrink: 0 !important;"></span><span style="display: inline-block !important; white-space: nowrap !important; flex-shrink: 0 !important; font-size: 11px !important; font-weight: 800 !important; line-height: 1 !important;">START</span>`;

        startMarkerRef.current = new maplibregl.Marker({ element: startEl, anchor: 'center' })
          .setLngLat([markerLng, markerLat])
          .addTo(map);
      } else {
        startMarkerRef.current.setLngLat([markerLng, markerLat]);
      }
    } else if (startMarkerRef.current) {
      startMarkerRef.current.remove();
      startMarkerRef.current = null;
    }

    // Cíl (během aktivního SOS režimu původní CÍL dočasně skryjeme, aby nebyl matoucí vedle Safe Havenu)
    if (props.endPoint && !props.isSosActive) {
      const markerLng = props.endPoint.lng;
      const markerLat = props.endPoint.lat;

      if (!endMarkerRef.current) {
        const destEl = document.createElement('div');
        destEl.style.cssText = 'box-sizing: border-box !important; display: inline-flex !important; align-items: center !important; justify-content: center !important; gap: 5px !important; padding: 4px 10px !important; background: #4f46e5 !important; color: #ffffff !important; font-size: 11px !important; font-weight: 800 !important; border-radius: 9999px !important; border: 2px solid #ffffff !important; box-shadow: 0 4px 12px rgba(0,0,0,0.3) !important; white-space: nowrap !important; width: auto !important; min-width: max-content !important; flex-shrink: 0 !important; overflow: visible !important; line-height: 1 !important; z-index: 50 !important; cursor: pointer !important; user-select: none !important;';
        destEl.innerHTML = `<span style="display: inline-block !important; width: 6px !important; height: 6px !important; border-radius: 50% !important; background: #ffffff !important; flex-shrink: 0 !important;"></span><span style="display: inline-block !important; white-space: nowrap !important; flex-shrink: 0 !important; font-size: 11px !important; font-weight: 800 !important; line-height: 1 !important;">CÍL</span>`;

        endMarkerRef.current = new maplibregl.Marker({ element: destEl, anchor: 'center' })
          .setLngLat([markerLng, markerLat])
          .addTo(map);
      } else {
        endMarkerRef.current.setLngLat([markerLng, markerLat]);
      }
    } else if (endMarkerRef.current) {
      endMarkerRef.current.remove();
      endMarkerRef.current = null;
    }
  }, [props.startPoint?.lat, props.startPoint?.lng, props.endPoint?.lat, props.endPoint?.lng, props.isSosActive, isMapLoaded]);

  // 7. Vykreslení bezpečnostních odznaků podél trasy čistě v GPU GeoJSON vrstvě (bez HTML DOM markerů)
  useEffect(() => {
    corridorFeaturesRef.current = [];
    corridorGeoFeaturesRef.current = [];
    const map = mapRef.current;

    if (props.isSosActive || !validCoords || validCoords.length < 2) {
      routeSafeHavensRef.current = [];
      if (map && map.getStyle()) {
        updateCorridorPointsLayer(map, []);
        updateRouteSafeHavensLayer(map, []);
      }
      if (!props.isSosActive) {
        reportSafetyStats({
          camerasCount: 0,
          crossingsCount: 0,
          hazardsCount: 0,
          havensCount: 0
        });
      }
      return;
    }

    // 2. Vytvoření geometrie trasy pro Turf.js
    const routeLine = turf.lineString(validCoords);

    // 3. Sloučení bezpečnostních bodů a incidentů z JSONu
    const basePoints = buildSafetyPointsCollection({
      snappedCrossings: activeRoute?.snappedCrossings,
      staticCrossings: staticSafetyData?.crossings as any[],
      osmCameras: props.osmCameras,
      safetyNodes: props.safetyNodes,
      staticCameras: staticSafetyData?.cameras as any[],
      safeHavens: props.safeHavens
    }) || [];

    const fusion = getSafetyDataFusion();
    const schoolCoverage = fusion.checkSchoolCorridorCoverage(validCoords);
    const schoolPoints = (schoolCoverage.badgePoints || []).map((b, idx) => ({
      id: `school_${idx}`,
      lat: b.coords[0] > 30 ? b.coords[0] : b.coords[1],
      lng: b.coords[0] > 30 ? b.coords[1] : b.coords[0],
      type: 'school',
      name: b.schoolName || 'Školní koridor ZŠ',
      description: b.description || 'Chráněný přístupový koridor základní školy (IPR Praha)'
    }));

    const allSafetyPoints = [...basePoints, ...schoolPoints];

    // Rychlý BBox trasy v stupních (~85 m pro kamery/přechody, ~300 m pro okolní incidenty a kolizní místa)
    let minLng = Infinity, maxLng = -Infinity, minLat = Infinity, maxLat = -Infinity;
    for (let i = 0; i < validCoords.length; i++) {
      const [lng, lat] = validCoords[i];
      if (lng < minLng) minLng = lng;
      if (lng > maxLng) maxLng = lng;
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
    }
    const padLng = 0.0012; // cca 85 metrů v Praze
    const padLat = 0.0008;
    const bMinLng = minLng - padLng;
    const bMaxLng = maxLng + padLng;
    const bMinLat = minLat - padLat;
    const bMaxLat = maxLat + padLat;

    // 1. Krok: Okamžitý BBox pre-filter pro bezpečnostní body koridoru
    const candidates = allSafetyPoints.filter((pt: any) => {
      const pLng = Number(pt.lng ?? pt.longitude ?? pt.lon);
      const pLat = Number(pt.lat ?? pt.latitude);
      return pLng >= bMinLng && pLng <= bMaxLng && pLat >= bMinLat && pLat <= bMaxLat;
    });

    // 2. Krok: Přesný Turf výpočet pro kamery/přechody/školy (<= 50 m)
    const corridorPoints = candidates.filter((pt: any) => {
      try {
        const pLng = Number(pt.lng ?? pt.longitude ?? pt.lon);
        const pLat = Number(pt.lat ?? pt.latitude);
        const ptGeo = turf.point([pLng, pLat]);
        return turf.pointToLineDistance(ptGeo, routeLine, { units: 'meters' }) <= 50;
      } catch {
        return false;
      }
    });

    // 3. Krok: Okolní riziková místa a incidenty z databáze (v okruhu 250 m od trasy) pro kartu RIZIKA a fokusování
    const allHazards = getAllPragueHazards();
    const hPadLng = 0.0040;
    const hPadLat = 0.0028;
    const nearbyHazards = allHazards.filter((h) => {
      if (
        h.lng < minLng - hPadLng ||
        h.lng > maxLng + hPadLng ||
        h.lat < minLat - hPadLat ||
        h.lat > maxLat + hPadLat
      ) {
        return false;
      }
      try {
        return turf.pointToLineDistance(turf.point([h.lng, h.lat]), routeLine, { units: 'meters' }) <= 250;
      } catch {
        return false;
      }
    });

    // 5. Rozdělení kategorií
    const cameras = corridorPoints.filter((p: any) => p.type === 'camera' || p.type === 'mks' || String(p.name || '').toLowerCase().includes('kamera'));
    const schools = corridorPoints.filter((p: any) => p.type === 'school');
    const crossings = corridorPoints.filter((p: any) => !cameras.includes(p) && p.type !== 'safe_haven' && p.type !== 'haven' && !schools.includes(p));

    // 5b. Vyfiltrování 2–3 nejbližších Safe Havens v okruhu do 250 m od aktivní trasy pro dedikovanou GPU WebGL vrstvu modrozelených štítů
    const unifiedHavenCandidates: Array<{
      id: string;
      name: string;
      address: string;
      lat: number;
      lng: number;
      categoryLabel: string;
      is247: boolean;
      phone?: string;
    }> = PRAGUE_SAFE_HAVENS.map((h) => ({
      id: h.id,
      name: h.name,
      address: h.address,
      lat: h.coords[0],
      lng: h.coords[1],
      categoryLabel: getSafeHavenTypeLabel(h.type),
      is247: h.is247,
      phone: h.phone
    }));

    if (Array.isArray(props.safeHavens)) {
      for (const h of props.safeHavens) {
        const dup = unifiedHavenCandidates.some(
          (ex) => Math.hypot(ex.lat - h.lat, ex.lng - h.lng) < 0.00025
        );
        if (!dup && Number.isFinite(h.lat) && Number.isFinite(h.lng)) {
          unifiedHavenCandidates.push({
            id: `osm_haven_${h.id}`,
            name: h.name,
            address: 'Praha',
            lat: h.lat,
            lng: h.lng,
            categoryLabel: h.type === 'pharmacy' ? 'Lékárna' : h.type === 'police' ? 'Policie' : 'Bezpečný bod',
            is247: Boolean(h.is247),
            phone: h.phone
          });
        }
      }
    }

    const havenWithDist: Array<{ item: typeof unifiedHavenCandidates[number]; distanceMeters: number }> = [];
    for (const h of unifiedHavenCandidates) {
      if (
        h.lng < minLng - hPadLng ||
        h.lng > maxLng + hPadLng ||
        h.lat < minLat - hPadLat ||
        h.lat > maxLat + hPadLat
      ) {
        continue;
      }
      try {
        const dMeters = Math.round(turf.pointToLineDistance(turf.point([h.lng, h.lat]), routeLine, { units: 'meters' }));
        if (dMeters <= 250) {
          havenWithDist.push({ item: h, distanceMeters: dMeters });
        }
      } catch {
        // Ignorovat neplatnou geometrii
      }
    }

    havenWithDist.sort((a, b) => a.distanceMeters - b.distanceMeters);
    const nearestRouteHavens: RouteSafeHavenPoint[] = havenWithDist.slice(0, 3).map(({ item, distanceMeters }) => ({
      id: item.id,
      name: item.name,
      address: item.address,
      distanceMeters,
      lng: item.lng,
      lat: item.lat,
      categoryLabel: item.categoryLabel,
      is247: item.is247,
      phone: item.phone,
      popupHtml: `
        <div style="font-family: sans-serif; color: #0f172a; padding: 3px; font-size: 12px; line-height: 1.35;">
          <div style="font-weight: 800; color: #0f766e; display: flex; align-items: center; gap: 4px; margin-bottom: 3px;">
            <span>🛡️</span>
            <span>${item.name}</span>
          </div>
          <div style="color: #334155; font-size: 11px;">${item.address}</div>
          <div style="margin-top: 4px; display: flex; gap: 6px; flex-wrap: wrap; align-items: center;">
            <span style="background: #ccfbf1; color: #0f766e; font-weight: 700; font-size: 10px; padding: 1px 6px; border-radius: 999px;">
              ${distanceMeters} m od trasy
            </span>
            <span style="color: #475569; font-size: 10px; font-weight: 600;">
              ${item.categoryLabel}
            </span>
          </div>
        </div>
      `
    }));
    routeSafeHavensRef.current = nearestRouteHavens;
    if (map && map.getStyle()) {
      updateRouteSafeHavensLayer(map, nearestRouteHavens);
    }

    // Synchronizace se Sidebarem (včetně reálného počtu rizik a Safe Havens v okolí trasy)
    reportSafetyStats({
      camerasCount: cameras.length,
      crossingsCount: crossings.length,
      hazardsCount: nearbyHazards.length,
      havensCount: nearestRouteHavens.length
    });

    // Registrace okolních rizik do corridorFeaturesRef pro proklik z levého panelu (červené vykřičníky kreslí vrstva hazards-incidents-layer)
    nearbyHazards.forEach((h) => {
      let distAlong = 0;
      let minD = Infinity;
      for (let i = 0; i < validCoords.length; i++) {
        const d = (validCoords[i][0] - h.lng) ** 2 + (validCoords[i][1] - h.lat) ** 2;
        if (d < minD) {
          minD = d;
          distAlong = i;
        }
      }
      corridorFeaturesRef.current.push({
        type: 'hazard',
        lng: h.lng,
        lat: h.lat,
        popupHtml: buildHazardPopupHtml(h, validCoords),
        distanceAlongRoute: distAlong
      });
    });

    // 6. Vytvoření GeoJSON prvků pro GPU vrstvu (žádné DOM markery ani zoom event listenery)
    const geoFeatures: Array<{ lng: number; lat: number; category: 'camera' | 'haven' | 'school' | 'traffic_light'; bearing?: number; popupHtml: string }> = [];

    corridorPoints.forEach((pt: any) => {
      if (pt.type === 'safe_haven' || pt.type === 'haven') return;
      const pLng = Number(pt.lng ?? pt.longitude ?? pt.lon);
      const pLat = Number(pt.lat ?? pt.latitude);
      const isCam = cameras.includes(pt);
      const isSchool = schools.includes(pt);

      let category: 'camera' | 'haven' | 'school' | 'traffic_light' = 'traffic_light';
      let bearing = 0;
      let popupContent = '';

      if (isCam) {
        category = 'camera';
        bearing = getCameraAzimuth({ lat: pLat, lng: pLng, direction: pt.direction }, validCoords);
        popupContent = `<div class="p-1 text-xs"><b class="text-sky-600">📹 ${pt.name || 'Dohledová MKS kamera'}</b><div class="text-slate-500 text-[11px] mt-0.5">Pod dohledem PČR / Městské policie</div></div>`;
      } else if (isSchool) {
        category = 'school';
        popupContent = `<div class="p-1 text-xs"><b class="text-indigo-600">🎒 Školní zóna: ${pt.name || 'ZŠ'}</b><div class="text-slate-500 text-[11px] mt-0.5">${pt.description || 'Chráněný koridor pro školáky (IPR Praha)'}</div></div>`;
      } else {
        category = 'traffic_light';
        popupContent = `<div class="p-1 text-xs"><b class="text-emerald-700">🚦 Světelně řízený přechod</b><div class="text-slate-500 text-[11px] mt-0.5">Bezpečný přechod se signalizací</div></div>`;
      }

      geoFeatures.push({
        lng: pLng,
        lat: pLat,
        category,
        bearing,
        popupHtml: popupContent
      });

      let distAlong = 0;
      let minD = Infinity;
      for (let i = 0; i < validCoords.length; i++) {
        const d = (validCoords[i][0] - pLng) ** 2 + (validCoords[i][1] - pLat) ** 2;
        if (d < minD) {
          minD = d;
          distAlong = i;
        }
      }

      corridorFeaturesRef.current.push({
        type: category,
        lng: pLng,
        lat: pLat,
        popupHtml: popupContent,
        distanceAlongRoute: distAlong
      });
    });

    corridorFeaturesRef.current.sort((a, b) => a.distanceAlongRoute - b.distanceAlongRoute);
    corridorGeoFeaturesRef.current = geoFeatures;

    if (map && isMapLoaded) {
      updateCorridorPointsLayer(map, geoFeatures);
    }

    return () => {
      corridorFeaturesRef.current = [];
      corridorGeoFeaturesRef.current = [];
    };
  }, [
    validCoords,
    activeRoute,
    props.osmCameras,
    props.safetyNodes,
    props.safeHavens,
    props.isSosActive,
    isMapLoaded,
    reportSafetyStats
  ]);

  // Centrování mapy na první nalezený prvek daného typu na trase
  const focusOnFeature = (featureType: 'camera' | 'traffic_light' | 'school' | 'hazard') => {
    const map = mapRef.current;
    if (!map) return;

    const matching = corridorFeaturesRef.current.filter(item => item.type === featureType);

    if (matching.length > 0) {
      const target = matching[0];
      const lngLat: [number, number] = [target.lng, target.lat];

      map.flyTo({
        center: lngLat,
        zoom: Math.max(map.getZoom(), 16),
        duration: 800,
        essential: true
      });

      if (target.popupHtml && activeHazardPopupRef.current) {
        activeHazardPopupRef.current.setLngLat(lngLat).setHTML(target.popupHtml).addTo(map);
      }
      return;
    }

    // Fallback pokud specifický bod nebyl přímo v corridorFeatures (např. škola):
    if (featureType === 'school') {
      if (props.endPoint?.name?.toLowerCase().includes('škola') || props.endPoint?.name?.toLowerCase().includes('zš')) {
        map.flyTo({ center: [props.endPoint.lng, props.endPoint.lat], zoom: 16, duration: 800 });
        props.onToast?.(`Centruji na školu v cíli: ${props.endPoint.name}`);
        return;
      }
      const fusion = getSafetyDataFusion();
      const schoolCoverage = fusion.checkSchoolCorridorCoverage(validCoords);
      if (schoolCoverage.activeCorridors.length > 0) {
        const c = schoolCoverage.activeCorridors[0];
        const pt = c.recommendedCrossingPoint || c.coordinates[0];
        if (pt) {
          const lng = pt[0] > 30 ? pt[1] : pt[0];
          const lat = pt[0] > 30 ? pt[0] : pt[1];
          map.flyTo({ center: [lng, lat], zoom: 16, duration: 800 });
          props.onToast?.(`Školní koridor: ${c.schoolName}`);
          return;
        }
      }
    }

    if (props.onToast) {
      const labels: Record<string, string> = {
        camera: 'Na této trase nebyla nalezena žádná MKS kamera v dosahu.',
        traffic_light: 'Na této trase nebyl nalezen žádný semafor v koridoru.',
        hazard: 'Na této trase nejsou žádná evidovaná riziková místa.',
        school: 'Na této trase nebyl nalezen žádný specifický školní bod.'
      };
      props.onToast(labels[featureType] || 'Prvek nebyl na trase nalezen.');
    }
  };

  const focusOnFeatureRef = useRef(focusOnFeature);
  focusOnFeatureRef.current = focusOnFeature;

  // Reakce na triggery centrování na prvek (z props, store nebo eventu)
  useEffect(() => {
    if (props.focusFeatureTrigger?.featureType) {
      focusOnFeatureRef.current(props.focusFeatureTrigger.featureType);
    }
  }, [props.focusFeatureTrigger]);

  const storeFocusTrigger = useAppStore((state) => state.focusedFeatureTrigger);
  useEffect(() => {
    if (storeFocusTrigger?.featureType) {
      focusOnFeatureRef.current(storeFocusTrigger.featureType);
    }
  }, [storeFocusTrigger]);

  useEffect(() => {
    const handleCustomFocus = (e: any) => {
      if (e?.detail?.featureType) {
        focusOnFeatureRef.current(e.detail.featureType);
      }
    };
    window.addEventListener('safepath:focus-feature', handleCustomFocus);
    return () => window.removeEventListener('safepath:focus-feature', handleCustomFocus);
  }, []);

  // 9. Sjednocená GPU WebGL vrstva dynamických entit (poloha uživatele, živé dítě, simulační chodec) bez DOM markerů
  const liveEntities = useMemo<LiveEntityPoint[]>(() => {
    const list: LiveEntityPoint[] = [];
    const navLoc = currentNavPosition || props.userLocation;
    if (navLoc && Number.isFinite(navLoc.lng) && Number.isFinite(navLoc.lat)) {
      list.push({ kind: 'user', lng: navLoc.lng, lat: navLoc.lat });
    }

    if (effectiveChildLocation && Number.isFinite(effectiveChildLocation.lng) && Number.isFinite(effectiveChildLocation.lat)) {
      const isOffline = Boolean(effectiveChildLocation.isOffline);
      list.push({
        kind: 'child',
        lng: effectiveChildLocation.lng,
        lat: effectiveChildLocation.lat,
        isOffline,
        label: isOffline ? 'OFFLINE' : 'DÍTĚ',
        popupHtml: `
          <div style="font-family: sans-serif; color: #0f172a; padding: 4px; font-size: 11px;">
            <div style="font-weight: bold; font-size: 12px; margin-bottom: 2px; color: ${isOffline ? '#64748b' : '#4d7c0f'};">
              ${isOffline ? '⚠️ Dítě (Offline / Ztráta signálu)' : '👶 Dítě (Živý GPS signál)'}
            </div>
            <div>Souřadnice: ${effectiveChildLocation.lat.toFixed(5)}, ${effectiveChildLocation.lng.toFixed(5)}</div>
            <div>Baterie: <b>${effectiveChildLocation.battery ?? 85} %</b></div>
            <div style="font-weight: bold; margin-top: 4px; color: ${effectiveChildLocation.inCorridor !== false ? '#15803d' : '#b91c1c'};">
              ${effectiveChildLocation.inCorridor !== false ? '✓ V bezpečnostním koridoru' : '🚨 Odchýleno z trasy!'}
            </div>
          </div>
        `
      });
    }

    if (props.isSimulating && activeRoute?.segments && activeRoute.segments.length > 0) {
      let simLat: number | null = null;
      let simLng: number | null = null;
      if (props.childDeviation) {
        simLat = props.childDeviation.lat;
        simLng = props.childDeviation.lng;
      } else {
        const pt = getPointAlongRoute(activeRoute.segments, props.simulationProgress ?? 0);
        if (pt) {
          [simLat, simLng] = pt;
        }
      }
      if (simLat !== null && simLng !== null) {
        list.push({
          kind: 'avatar',
          lng: simLng,
          lat: simLat,
          label: isParentMode ? 'Dítě' : 'Chodec'
        });
      }
    }

    return list;
  }, [
    currentNavPosition,
    props.userLocation,
    effectiveChildLocation,
    props.isSimulating,
    activeRoute?.segments,
    props.simulationProgress,
    props.childDeviation,
    isParentMode
  ]);

  useEffect(() => {
    liveEntitiesRef.current = liveEntities;
    const map = mapRef.current;
    if (!map || !isMapLoaded) return;
    updateLiveEntitiesLayer(map, liveEntities);
  }, [liveEntities, isMapLoaded]);

  return (
    <div className="relative w-full h-full map-viewport-height overflow-hidden select-none bg-[#f8f4f0]">
      {/* Plátno MapLibre GL WebGL mapy pevně roztažené přes celou plochu se světlým neutrálním podkladem */}
      <div id="map" ref={mapContainerRef} className="w-full h-full map-viewport-height bg-[#f8f4f0]" style={{ backgroundColor: '#f8f4f0' }} />

      {/* Tlačítko Course-Up: "Sledovat směr chůze" (3D rotace mapy s pohledem chodce) */}
      <button
        type="button"
        onClick={() => {
          setIsCourseUp((prev) => {
            const next = !prev;
            if (next && mapRef.current) {
              mapRef.current.easeTo({
                bearing: effectiveHeading ?? mapRef.current.getBearing(),
                pitch: 0,
                duration: 600
              });
            } else if (mapRef.current) {
              mapRef.current.easeTo({
                bearing: 0,
                pitch: 0,
                duration: 600
              });
            }
            return next;
          });
        }}
        className={`absolute ${props.isChildView ? 'top-[176px]' : 'top-[68px]'} right-3 md:top-3.5 md:right-14 z-[400] px-3 py-1.5 rounded-xl text-xs font-bold shadow-xl border transition-all flex items-center gap-1.5 active:scale-95 ${
          isCourseUp
            ? 'bg-emerald-600/95 text-white border-emerald-400 shadow-[0_0_20px_rgba(16,185,129,0.5)]'
            : 'bg-slate-900/95 text-slate-300 border-slate-700/90 hover:text-white hover:bg-slate-800'
        }`}
        title={isCourseUp ? 'Vypnout sledování směru (srovnat na sever)' : 'Sledovat směr chůze'}
      >
        <svg className={`w-4 h-4 shrink-0 ${isCourseUp ? 'animate-pulse' : ''}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="10" />
          <polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76" />
        </svg>
        <span className="sm:hidden font-semibold">Směr</span>
        <span className="hidden sm:inline font-semibold">
          Sledovat směr chůze
        </span>
      </button>

      {/* Malý přepínač viditelnosti vrstvy rizikových bodů (Eye / EyeOff) */}
      {!isSos && props.layers?.incidents !== false && (
        <button
          type="button"
          onClick={() => setShowHazards((prev) => !prev)}
          aria-pressed={showHazards}
          aria-label={showHazards ? 'Skrýt rizikové body' : 'Zobrazit rizikové body'}
          title={showHazards ? 'Skrýt rizikové body na mapě' : 'Zobrazit rizikové body na mapě'}
          className={`absolute ${props.isChildView ? 'top-[216px]' : 'top-[108px]'} right-3 md:top-[176px] md:right-[16px] z-[400] h-8 w-8 rounded-lg shadow-lg border flex items-center justify-center transition-all active:scale-95 ${
            showHazards
              ? 'bg-slate-900/95 text-rose-400 border-rose-500/40 hover:bg-slate-800 hover:text-rose-300'
              : 'bg-slate-900/90 text-slate-400 border-slate-700/90 hover:bg-slate-800 hover:text-slate-200'
          }`}
        >
          {showHazards ? (
            <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0" />
              <circle cx="12" cy="12" r="3" />
            </svg>
          ) : (
            <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.747 10.747 0 0 1-1.444 2.49" />
              <path d="M14.084 14.158a3 3 0 0 1-4.242-4.242" />
              <path d="M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143" />
              <path d="m2 2 20 20" />
            </svg>
          )}
        </button>
      )}

      {/* Stavový pruh při výběru bodů trasy (kompletně skryt během SOS nebo pokud existuje start i cíl NEBO vypočtená trasa) */}
      {!isSos && showSelectionBanner && (
        <div
          className="fixed top-4 left-1/2 -translate-x-1/2 z-[2600] bg-slate-900/95 border-2 border-emerald-400 text-white px-5 py-2.5 rounded-2xl shadow-2xl flex items-center gap-2.5 animate-bounce pointer-events-auto"
          role="status"
        >
          <span className="text-emerald-400 text-base">🟢</span>
          <span className="text-xs font-bold text-slate-100">
            {props.startPoint && !props.endPoint
              ? 'Start nastaven. Nyní klepněte na cíl.'
              : 'Cíl nastaven. Zvolte start klepnutím do mapy.'}
          </span>
        </div>
      )}

      {/* Vizuální notifikace naposledy proneseného hlasového pokynu */}
      {isVoiceEnabled && visibleSpokenText && (
        <div
          className="fixed top-16 md:top-20 left-1/2 -translate-x-1/2 z-[2500] max-w-sm w-[90%] bg-slate-900/95 border-2 border-emerald-400 text-white px-4 py-2.5 rounded-2xl shadow-2xl flex items-center gap-3 animate-fadeIn pointer-events-auto"
          role="status"
        >
          <span className="text-xl animate-pulse flex-shrink-0">🔊</span>
          <span className="text-xs font-bold text-slate-100 flex-1 leading-snug">{visibleSpokenText}</span>
          <button
            type="button"
            onClick={() => setVisibleSpokenText(null)}
            className="text-slate-400 hover:text-white text-xs px-1.5 py-0.5 rounded"
            aria-label="Zavřít"
          >
            ✕
          </button>
        </div>
      )}

      {/* Plovoucí přepínač hlasových pokynů na mapě */}
      <div
        className="fixed md:absolute right-4 md:right-6 z-[1000] transition-all duration-300 pointer-events-auto"
        style={{ bottom: isChildMode ? '8.5rem' : 'calc(var(--bottom-sheet-height, 9.5rem) + 8.25rem + env(safe-area-inset-bottom, 0px))' }}
      >
        <AudioNavToggle
          isVoiceEnabled={isVoiceEnabled}
          onToggle={toggleVoice}
        />
      </div>

      {/* Skupina varovných a krizových bannerů na obrazovce rodiče */}
      {isParentMode && (
        <div
          className="fixed z-[3100] w-[92vw] max-w-lg flex flex-col gap-2.5 pointer-events-none"
          style={{ top: '1rem', left: '50%', transform: 'translateX(-50%)' }}
        >
          {/* SafePass krizové hlášení */}
          {childData?.safePassCrisisReport && (
            <div
              className="w-full bg-emerald-950/95 text-white px-5 py-3.5 rounded-2xl shadow-[0_0_35px_rgba(16,185,129,0.7)] border-2 border-emerald-400 flex items-center gap-3 animate-bounce pointer-events-auto"
              role="alert"
            >
              <span className="text-3xl flex-shrink-0">📍</span>
              <div className="flex-1 min-w-0">
                <div className="font-black text-xs uppercase tracking-wider text-emerald-300">
                  SafePath • Záchranné hlášení
                </div>
                <div className="text-sm font-bold text-white leading-snug">
                  {childData.safePassCrisisReport.message}
                </div>
                <div className="text-[11px] text-emerald-200/80 mt-1">
                  Hlášeno: {new Date(childData.safePassCrisisReport.reportedAt).toLocaleTimeString('cs-CZ')}
                </div>
              </div>
            </div>
          )}

          {/* Kritický stav baterie */}
          {isLowBattery && (
            <div
              className="w-full bg-gradient-to-r from-red-700 via-rose-600 to-red-800 text-white px-5 py-3.5 rounded-2xl shadow-[0_0_35px_rgba(220,38,38,0.7)] border-2 border-red-300 flex items-center gap-3 animate-pulse pointer-events-auto"
              role="alert"
            >
              <span className="text-3xl flex-shrink-0">🪫</span>
              <div className="flex-1 min-w-0">
                <div className="font-black text-xs uppercase tracking-wider text-red-200">
                  Kritický stav baterie
                </div>
                <div className="text-sm font-black text-white leading-snug">
                  ⚠️ Zařízení dítěte má kriticky málo baterie ({childData?.battery ?? 12} %). Poslední poloha: {childData?.lastStreetName || 'Praha'}.
                </div>
              </div>
            </div>
          )}

          {/* Odchýlení z trasy */}
          {isDeviated && (
            <div
              className="w-full bg-rose-600/95 text-white px-5 py-3.5 rounded-2xl shadow-2xl border-2 border-rose-300 flex items-center gap-3 animate-bounce pointer-events-auto"
              role="alert"
            >
              <span className="text-3xl animate-pulse flex-shrink-0">🚨</span>
              <div className="flex-1 min-w-0">
                <div className="font-black text-xs uppercase tracking-wider text-rose-200">
                  Bezpečnostní koridor narušen
                </div>
                <div className="text-base font-black text-white leading-tight">
                  Dítě se odchýlilo z trasy!
                </div>
                {childData && (
                  <div className="text-[11px] text-rose-100 mt-0.5 truncate">
                    Poslední známá poloha: {childData.lat.toFixed(5)}, {childData.lng.toFixed(5)}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Ztráta signálu (Heartbeat watchdog > 60s) */}
          {isHeartbeatLost && !isDeviated && !isLowBattery && (
            <div
              className="w-full bg-gradient-to-r from-amber-950 via-slate-900 to-rose-950 text-white px-5 py-3.5 rounded-2xl shadow-[0_0_25px_rgba(245,158,11,0.5)] border-2 border-amber-500 flex items-center gap-3 animate-pulse pointer-events-auto"
              role="alert"
            >
              <span className="text-3xl flex-shrink-0">⚠️</span>
              <div className="flex-1 min-w-0">
                <div className="font-black text-xs uppercase tracking-wider text-amber-400">
                  Ztráta spojení se zařízením
                </div>
                <div className="text-sm font-bold text-white leading-snug">
                  Upozornění: Zařízení dítěte je déle než 1 minutu offline. Poslední známá poloha před {minutesSinceLastSeen} min.
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Minimalistická stavová pilulka spárovaného dítěte / režimu plánování */}
      {isParentMode && !props.isChildView && (
        <div className="absolute top-3 left-3 z-[400] hidden sm:flex items-center gap-2">
          <div className="flex items-center gap-2 bg-slate-900/95 border border-slate-700/90 px-2.5 py-1 rounded-full shadow-md text-[11px] font-semibold text-slate-200">
            {(() => {
              const isPlanningIdle = !isHeartbeatLost && !childData && (gpsTimedOut || Boolean(props.userLocation));
              return (
                <>
                  <span className="relative flex h-2 w-2">
                    {!isPlanningIdle && !isHeartbeatLost && (
                      <span className={`animate-ping absolute inline-flex h-full w-full rounded-full ${childData ? 'bg-lime-400' : 'bg-amber-400'} opacity-75`}></span>
                    )}
                    <span
                      className={`relative inline-flex rounded-full h-2 w-2 ${
                        isHeartbeatLost
                          ? 'bg-slate-400'
                          : childData
                            ? 'bg-lime-500'
                            : isPlanningIdle
                              ? 'bg-sky-400'
                              : 'bg-amber-500'
                      }`}
                    ></span>
                  </span>
                  <span
                    className={
                      isHeartbeatLost
                        ? 'text-slate-300'
                        : childData
                          ? 'text-lime-300 font-bold'
                          : isPlanningIdle
                            ? 'text-slate-200 font-semibold'
                            : 'text-amber-300'
                    }
                  >
                    {isHeartbeatLost ? 'Offline' : (childData ? 'Dítě sledováno' : (isPlanningIdle ? 'Režim plánování' : 'Čekám na polohu'))}
                  </span>
                  {pairedCode && !isPlanningIdle && (
                    <span className="text-slate-400 font-mono text-[10px]">({pairedCode})</span>
                  )}
                </>
              );
            })()}

            {childData?.battery !== undefined && (
              <span className={`text-[10px] font-mono px-1 py-0.5 rounded flex items-center gap-0.5 ${
                isLowBattery ? 'bg-red-500/20 text-red-300' : 'bg-slate-800 text-slate-300'
              }`}>
                <span>{childData.charging ? '⚡' : (isLowBattery ? '🪫' : '🔋')}</span>
                <span>{childData.battery}%</span>
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  );
});

export const MapEngine = Map;
export default Map;
