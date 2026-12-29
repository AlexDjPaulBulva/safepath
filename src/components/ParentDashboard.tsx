import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Sidebar } from './Sidebar';
import { Map, MapErrorBoundary, MapErrorFallback } from './Map';
import { Header } from './Header';
import { ModeSelectionModal } from './ModeSelectionModal';
import { OpenDataService, SafetyFeature } from '../lib/opendata';
import { generateParentArguments, RouteComparison } from '../lib/nlp-generator';
import {
  fetchOSRMRoute,
  RouteResult,
  RouteSegment,
  getPointAlongRoute,
  getCachedRoute,
  PAUSE_SAFE_ROUTING_FASTEST_ONLY
} from '../lib/routing';
import { calculateTransitRoute, TransitRouteResult } from '../lib/transitRouting';
import {
  evaluateAndRecommendTravelMode,
  isPragueAfterDark,
  SmartSafetyRecommendation
} from '../lib/routeEvaluator';
import { computeEmergencySosRoute, ActiveSosRouteState } from '../lib/sosRouting';
import { ChildRouteUrlParams } from '../lib/childNavigation';
import { getDistance } from '../lib/safety-engine';
import { fetchOSMCameras, OSMSurveillanceFeature } from '../lib/osm-surveillance-harvester';
import { reverseGeocode, getLocalStreetOrPlace } from '../lib/geocoding';
import { fetchOSMSafeHavens, SafeHavenFeature } from '../lib/opendata';
import polyline from '@mapbox/polyline';

import { SyncEngine, SyncMessage } from '../lib/sync-engine';
import { useAppStore } from '../store/useAppStore';
import { SafetyReveal } from '../types/safety';
import { SafeHavenButton, SafeHavenBanner } from './SafeHavenButton';
import { SafeHavenPOI } from '../data/safe-havens-poi';
import { useRouteGeofence } from '../hooks/useRouteGeofence';
import { useMotionAnomaly } from '../hooks/useMotionAnomaly';
import { MotionAnomalyModals } from './MotionAnomalyModals';
import { GeolocationPermissionModal } from './GeolocationPermissionModal';
import { SafePassModal } from './SafePassModal';
import { OnboardingModal, ONBOARDING_STORAGE_KEY } from './OnboardingModal';

const modeLayerConfig: Record<string, { cameras: boolean; lights: boolean; havens: boolean; incidents: boolean; zones: boolean; localDataOnly: boolean }> = {
  parent: { cameras: true, lights: true, havens: true, incidents: true, zones: false, localDataOnly: true },
  night_girl: { cameras: true, lights: true, havens: true, incidents: true, zones: false, localDataOnly: true },
  child: { cameras: true, lights: true, havens: true, incidents: true, zones: false, localDataOnly: true },
};

/**
 * Ověří, zda má doporučená bezpečná trasa stejný čas chůze i vzdálenost jako nejrychlejší trasa.
 */
function isSafeRouteIdenticalToFastest(routeA: RouteResult | null, fastestRoute: RouteResult | null): boolean {
  return Boolean(
    !PAUSE_SAFE_ROUTING_FASTEST_ONLY &&
    routeA &&
    fastestRoute &&
    routeA.duration === fastestRoute.duration &&
    routeA.distance.toFixed(2) === fastestRoute.distance.toFixed(2)
  );
}

export function ParentDashboard({ 
  isPublic = false, 
  onLoginClick, 
  onBackToMenu,
  initialProfiles = ['parent'],
  routeData: propRouteData,
  currentRouteData: propCurrentRouteData,
  currentRoute: propCurrentRoute,
  onRouteCalculated: propOnRouteCalculated,
  initialChildSeed,
  onOpenChildPreview
}: { 
  isPublic?: boolean; 
  onLoginClick?: () => void; 
  onBackToMenu?: () => void; 
  initialProfiles?: string[]; 
  routeData?: any;
  currentRouteData?: any;
  currentRoute?: any;
  onRouteCalculated?: (route: any) => void;
  initialChildSeed?: ChildRouteUrlParams | null;
  onOpenChildPreview?: (shareUrl: string) => void;
}) {
  const [internalRoute, setInternalRoute] = useState<any>(null);
  const currentRouteData = propRouteData ?? propCurrentRouteData ?? propCurrentRoute ?? internalRoute;
  const currentRoute = currentRouteData;
  const propOnRouteCalculatedRef = useRef(propOnRouteCalculated);
  propOnRouteCalculatedRef.current = propOnRouteCalculated;
  const setCurrentRouteData = useCallback((route: any) => {
    setInternalRoute(route);
    propOnRouteCalculatedRef.current?.(route);
  }, []);
  const setCurrentRoute = setCurrentRouteData;

  const activeMode = useAppStore((state) => state.activeMode);
  const setActiveMode = useAppStore((state) => state.setActiveMode);
  const pairedChildCode = useAppStore((state) => state.pairedChildCode);
  const childSession = useAppStore((state) => state.childSession);
  const storeChildLocation = useAppStore((state) => state.childLocation);
  const [isSafePassModalOpen, setIsSafePassModalOpen] = useState(false);
  const [isOnboardingOpen, setIsOnboardingOpen] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return window.localStorage.getItem(ONBOARDING_STORAGE_KEY) !== 'true';
    } catch {
      return false;
    }
  });
  const [showPwaTip, setShowPwaTip] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    return localStorage.getItem('safepath_pwa_tip_dismissed') !== 'true';
  });
  const [layers, setLayers] = useState({ cameras: true, lights: false, havens: false, incidents: true, zones: false, localDataOnly: true });
  
  // Bezpečnostní prvky
  const [safetyNodes, setSafetyNodes] = useState<SafetyFeature[]>([]); // Osvětlení (mock)
  const [osmCameras, setOsmCameras] = useState<OSMSurveillanceFeature[]>([]); // Reálné kamery
  const [safeHavens, setSafeHavens] = useState<SafeHavenFeature[]>([]); // Policie, Hasiči, Lékárny

  const [argumentsText, setArgumentsText] = useState<string[]>([]);
  
  // Přidáno pro Parent Dashboard sync
  const [pairingPin, setPairingPin] = useState<string | null>(null);
  const [isPaired, setIsPaired] = useState(false);
  const [sosAlert, setSosAlert] = useState<{ active: boolean, location: [number, number] | null }>({ active: false, location: null });
  const [isWeakGps, setIsWeakGps] = useState<boolean>(false);

  useEffect(() => {
    SyncEngine.init();
    const unsubscribe = SyncEngine.subscribe((msg: SyncMessage) => {
      if (msg.type === 'PAIRING_SUCCESS') {
        setIsPaired(true);
      } else if (msg.type === 'SOS_ALERT' || msg.type === 'DEVIATION_ALERT') {
        setSosAlert({ active: true, location: msg.payload.location });
      } else if (msg.type === 'TOGGLE_SIMULATION') {
        setIsSimulating((prev) => {
          if (!prev) {
            setSimulationProgress(0);
            setChildDeviation(null);
            setDeviationTimer(0);
            setChildStatus('ON_ROUTE');
            return true;
          }
          return false;
        });
      }
    });
    return () => {
      unsubscribe();
      SyncEngine.destroy();
    };
  }, []);

  const handleGeneratePin = () => {
    const pin = SyncEngine.generatePin();
    setPairingPin(pin);
  };
  const [loading, setLoading] = useState(true);
  const [isRoutingLoading, setIsRoutingLoading] = useState(false);
  const [routingError, setRoutingError] = useState<string | null>(null);

  // Nové stavy pro V2 a automatický noční bezpečnostní režim
  const [timeOfDay, setTimeOfDay] = useState<number>(new Date().getHours()); // Default na aktuální čas
  const [isAutoAfterDark, setIsAutoAfterDark] = useState<boolean>(() => isPragueAfterDark());
  const [nightModeSetting, setNightModeSetting] = useState<'auto' | 'night' | 'day'>('auto');
  const isNightMode = nightModeSetting === 'night'
    ? true
    : (nightModeSetting === 'day' ? false : isAutoAfterDark);

  const handleToggleNightMode = useCallback(() => {
    setNightModeSetting((prev) => {
      const currentlyNight = prev === 'night' ? true : (prev === 'day' ? false : isPragueAfterDark());
      return currentlyNight ? 'day' : 'night';
    });
  }, []);
  
  useEffect(() => {
    const interval = setInterval(() => {
      setTimeOfDay(new Date().getHours());
      setIsAutoAfterDark(isPragueAfterDark());
    }, 60000); // Kontrola každou minutu
    return () => clearInterval(interval);
  }, []);

  const [startPoint, setStartPoint] = useState<{lat: number, lng: number, name: string} | null>(() =>
    initialChildSeed
      ? { lat: initialChildSeed.fromLat, lng: initialChildSeed.fromLng, name: initialChildSeed.fromName || `${initialChildSeed.fromLat.toFixed(4)}, ${initialChildSeed.fromLng.toFixed(4)}` }
      : null
  );
  const [endPoint, setEndPoint] = useState<{lat: number, lng: number, name: string} | null>(() =>
    initialChildSeed
      ? { lat: initialChildSeed.toLat, lng: initialChildSeed.toLng, name: initialChildSeed.toName || `${initialChildSeed.toLat.toFixed(4)}, ${initialChildSeed.toLng.toFixed(4)}` }
      : null
  );
  const [mapCenter, setMapCenter] = useState<[number, number] | null>(null);
  
  // Živé GPS sledování polohy uživatele (Google Maps styl)
  const [userLocation, setUserLocation] = useState<{ lat: number; lng: number; accuracy: number; heading?: number | null; speed?: number | null } | null>(null);
  const [isTrackingLocation, setIsTrackingLocation] = useState<boolean>(false);
  const [recenterTrigger, setRecenterTrigger] = useState<{ coords: [number, number]; timestamp: number } | null>(null);
  const [focusFeatureTrigger, setFocusFeatureTrigger] = useState<{ featureType: 'camera' | 'traffic_light' | 'school' | 'hazard'; timestamp: number } | null>(null);
  const handleFocusFeature = useCallback((featureType: 'camera' | 'traffic_light' | 'school' | 'hazard') => {
    setFocusFeatureTrigger({ featureType, timestamp: Date.now() });
  }, []);
  const [locationPermissionDenied, setLocationPermissionDenied] = useState<boolean>(false);
  const [showPermissionModal, setShowPermissionModal] = useState<boolean>(false);
  const [isRetryingLocation, setIsRetryingLocation] = useState<boolean>(false);

  // Mobilní vizuální toast notifikace (Start/Cíl)
  const [mapToast, setMapToast] = useState<{ message: string; type?: 'info' | 'success'; id: number } | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const showMapToast = useCallback((message: string, type: 'info' | 'success' = 'info') => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    const id = Date.now();
    setMapToast({ message, type, id });
    toastTimerRef.current = setTimeout(() => {
      setMapToast(prev => (prev?.id === id ? null : prev));
    }, 3500);
  }, []);

  // Aktivní sledování GPS v reálném čase s ochranou proti zbytečnému re-routování (40m guard)
  useEffect(() => {
    if (!navigator.geolocation) return;

    let hasCenteredInitially = false;
    let hasAccurateFix = false;

    const watchId = navigator.geolocation.watchPosition(
      (position) => {
        const { latitude: lat, longitude: lng, accuracy, heading, speed } = position.coords;
        if (typeof accuracy === 'number' && accuracy > 45 && hasAccurateFix) {
          setIsWeakGps(true);
          return;
        }
        hasAccurateFix = true;
        setIsWeakGps(false);
        const safeSpeed = (typeof speed === 'number' && !isNaN(speed) && speed * 3.6 <= 35 && speed >= 0) ? speed : null;
        const newLoc = { 
          lat, 
          lng, 
          accuracy: accuracy || 20,
          heading: typeof heading === 'number' && !isNaN(heading) ? heading : null,
          speed: safeSpeed
        };
        setUserLocation(newLoc);
        setIsTrackingLocation(true);
        setLocationPermissionDenied(false);

        // 1. One-Tap Routing: Nastav startPoint automaticky, pokud ještě není žádný vybrán
        setStartPoint(prev => {
          if (!prev) {
            return { lat, lng, name: 'Moje aktuální poloha' };
          }
          // 2. Rerouting guard: Pokud navigujeme od GPS a uživatel se posunul o > 40 m
          if (prev.name === 'Moje aktuální poloha') {
            const dist = getDistance(prev.lat, prev.lng, lat, lng);
            if (dist > 40) {
              return { lat, lng, name: 'Moje aktuální poloha' };
            }
          }
          return prev;
        });

        // Úvodní vycentrování na uživatele při prvním zachycení signálu
        if (!hasCenteredInitially) {
          hasCenteredInitially = true;
          setMapCenter([lat, lng]);
        }
      },
      (err) => {
        console.warn('Geolocation watch error:', err);
        if (err.code === 1 || err.code === (err as any).PERMISSION_DENIED) {
          setLocationPermissionDenied(true);
        } else {
          setIsWeakGps(true);
        }
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 5000 }
    );

    return () => {
      navigator.geolocation.clearWatch(watchId);
    };
  }, []);

  const handleRecenterGps = () => {
    if (userLocation) {
      setRecenterTrigger({ coords: [userLocation.lat, userLocation.lng], timestamp: Date.now() });
      showMapToast('Zaměřeno na vaši aktuální polohu', 'info');
      if (!startPoint) {
        setStartPoint({ lat: userLocation.lat, lng: userLocation.lng, name: 'Moje aktuální poloha' });
      }
    } else {
      if (!navigator.geolocation) {
        showMapToast('Váš prohlížeč nepodporuje geolokaci GPS.', 'info');
        return;
      }
      showMapToast('Vyhledávám GPS satelity...', 'info');
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const { latitude: lat, longitude: lng, accuracy, heading, speed } = pos.coords;
          const safeSpeed = (typeof speed === 'number' && !isNaN(speed) && speed * 3.6 <= 35 && speed >= 0) ? speed : null;
          const loc = { 
            lat, 
            lng, 
            accuracy: accuracy || 20,
            heading: typeof heading === 'number' && !isNaN(heading) ? heading : null,
            speed: safeSpeed
          };
          setUserLocation(loc);
          setIsTrackingLocation(true);
          setLocationPermissionDenied(false);
          setRecenterTrigger({ coords: [lat, lng], timestamp: Date.now() });
          if (!startPoint) {
            setStartPoint({ lat, lng, name: 'Moje aktuální poloha' });
          }
          showMapToast('GPS poloha zaměřena', 'success');
        },
        (err) => {
          console.warn('Geolocation error:', err);
          if (err.code === 1 || err.code === (err as any).PERMISSION_DENIED) {
            setLocationPermissionDenied(true);
            setShowPermissionModal(true);
          } else {
            showMapToast('Nepodařilo se získat GPS polohu.', 'info');
          }
        },
        { enableHighAccuracy: true, timeout: 15000, maximumAge: 5000 }
      );
    }
  };

  const handleRetryLocation = () => {
    if (!navigator.geolocation) {
      showMapToast('Váš prohlížeč nepodporuje geolokaci GPS.', 'info');
      return;
    }
    setIsRetryingLocation(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const { latitude: lat, longitude: lng, accuracy, heading, speed } = pos.coords;
        const safeSpeed = (typeof speed === 'number' && !isNaN(speed) && speed * 3.6 <= 35 && speed >= 0) ? speed : null;
        const loc = { 
          lat, 
          lng, 
          accuracy: accuracy || 20,
          heading: typeof heading === 'number' && !isNaN(heading) ? heading : null,
          speed: safeSpeed
        };
        setUserLocation(loc);
        setIsTrackingLocation(true);
        setLocationPermissionDenied(false);
        setShowPermissionModal(false);
        setIsRetryingLocation(false);
        setRecenterTrigger({ coords: [lat, lng], timestamp: Date.now() });
        setMapCenter([lat, lng]);
        setStartPoint(prev => {
          if (!prev || prev.name === 'Moje aktuální poloha') {
            return { lat, lng, name: 'Moje aktuální poloha' };
          }
          return prev;
        });
        showMapToast('GPS poloha zaměřena', 'success');
      },
      (err) => {
        setIsRetryingLocation(false);
        console.warn('Geolocation retry error:', err);
        if (err.code === 1 || err.code === (err as any).PERMISSION_DENIED) {
          setLocationPermissionDenied(true);
          showMapToast('Poloha je stále zablokována. Povolte ji v nastavení prohlížeče.', 'info');
        } else {
          showMapToast('Nepodařilo se zaměřit signál GPS. Zkuste to prosím znovu.', 'info');
        }
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 5000 }
    );
  };
  
  const [routeA, setRouteA] = useState<RouteResult | null>(null);
  const [routeB, setRouteB] = useState<RouteResult | null>(null);
  const [routeC, setRouteC] = useState<RouteResult | null>(null);
  const [fastestRoute, setFastestRoute] = useState<RouteResult | null>(null);
  const [showFastestRoute, setShowFastestRoute] = useState<boolean>(false);
  const [selectedRoute, setSelectedRoute] = useState<'A' | 'B' | 'C'>('A');
  const [travelMode, setTravelMode] = useState<'walk' | 'transit'>('transit');
  const [transitRoute, setTransitRoute] = useState<TransitRouteResult | null>(null);
  const [safetyRecommendation, setSafetyRecommendation] = useState<SmartSafetyRecommendation | null>(null);
  const [safetyReveal, setSafetyReveal] = useState<SafetyReveal | null>(null);
  const [routeProximityPoint, setRouteProximityPoint] = useState<[number, number] | null>(null);

  // Kompletní odstranění visícího výběrového toastu/banneru, jakmile existuje Start i Cíl nebo vypočtená trasa
  useEffect(() => {
    if ((startPoint && endPoint) || currentRoute || routeA) {
      setMapToast(prev => {
        if (prev?.message?.includes('nastaven') || prev?.message?.includes('Zvolte start')) {
          return null;
        }
        return prev;
      });
    }
  }, [startPoint, endPoint, currentRoute, routeA]);

  // Bezpečné zastávky (Geofencing)
  const [safeStops, setSafeStops] = useState<{lat: number, lng: number, name: string}[]>([]);
  const [childStatus, setChildStatus] = useState<'ON_ROUTE' | 'AT_SAFE_STOP' | 'DEVIATED' | 'ALERT'>('ON_ROUTE');

  // Simulace a Profil
  const [activeProfiles, setActiveProfiles] = useState<string[]>(initialProfiles);
  const [showProfileModal, setShowProfileModal] = useState(false);
  const [showModeSelectionModal, setShowModeSelectionModal] = useState(false);
  const [tempProfiles, setTempProfiles] = useState<string[]>(initialProfiles);
  const [isSimulating, setIsSimulating] = useState(false);
  const [simulationProgress, setSimulationProgress] = useState(0);

  useEffect(() => {
    const normalizedMode = activeMode && ['parent', 'night_girl', 'child'].includes(activeMode) ? activeMode : 'parent';
    const modeProfile = [normalizedMode];
    setActiveProfiles(modeProfile);
    setTempProfiles(modeProfile);
    setActiveMode(normalizedMode);
    setLayers(prev => ({ ...prev, ...(modeLayerConfig[normalizedMode] || modeLayerConfig.parent) }));
  }, [activeMode, setActiveMode]);

  // Map Scanner
  const [scannedLocation, setScannedLocation] = useState<{lat: number, lng: number, name: string} | null>(null);

  // 1. Inicializace dat (Mock Osvětlení + Reálné OSM Kamery)
  useEffect(() => {
    const fetchData = async () => {
      try {
        setLoading(true);
        // Načteme mockovaná OpenData (pro lampy)
        const service = new OpenDataService();
        const bbox = { minLat: 50.00, maxLat: 50.15, minLng: 14.30, maxLng: 14.50 };
        const data = await service.getSafetyFeatures(bbox);
        
        // Ponecháme pouze lampy, kamery zahodíme
        const lightsOnly = data.features.filter(f => f.type === 'light');
        setSafetyNodes(lightsOnly);

        // Nyní stáhneme skutečné kamery z OSM pro celou Prahu
        const cameras = await fetchOSMCameras();
        setOsmCameras(cameras);

        // Nyní stáhneme Safe Havens
        const havens = await fetchOSMSafeHavens(bbox);
        setSafeHavens(havens);

      } catch (err) {
        console.error('Chyba při inicializaci:', err);
      } finally {
        setLoading(false);
      }
    };
    fetchData();
  }, []);

  // Reference na aktuální bezpečnostní data (zabraňuje zbytečnému re-routování a problikávání při doběhnutí background fetchů)
  const safetyDataRef = useRef({ safetyNodes, osmCameras, safeHavens });
  useEffect(() => {
    safetyDataRef.current = { safetyNodes, osmCameras, safeHavens };
  }, [safetyNodes, osmCameras, safeHavens]);

  // Klíče souřadnic pro stabilní spouštění výpočtu trasy (reverzní geokódování textu nemění souřadnice a nespouští zbytečné refreshe)
  const startCoordKey = startPoint ? `${startPoint.lat.toFixed(5)},${startPoint.lng.toFixed(5)}` : '';
  const endCoordKey = endPoint ? `${endPoint.lat.toFixed(5)},${endPoint.lng.toFixed(5)}` : '';

  // 2. Načtení trasy přes OSRM s debouncingem na 0 ms, izolací kliků a sekvenčním requestId
  const globalRequestIdRef = useRef(0);
  const lastUpdatedPointRef = useRef<'start' | 'end'>('end');
  const routingAbortControllerRef = useRef<AbortController | null>(null);
  const startGeocodeAbortControllerRef = useRef<AbortController | null>(null);
  const endGeocodeAbortControllerRef = useRef<AbortController | null>(null);
  const lastPairKeyRef = useRef<string>('');
  const pairOverrideRef = useRef<{ pairKey: string; mode: 'walk' | 'transit' } | null>(null);
  const computedPairCacheRef = useRef<{
    pairKey: string;
    requestId: number;
    startPt: { lat: number; lng: number };
    endPt: { lat: number; lng: number };
    isChildMode: boolean;
    walkData: { routeA: RouteResult; fastestRoute: RouteResult | null } | null;
    transitData: TransitRouteResult | null;
    recommendation: SmartSafetyRecommendation;
  } | null>(null);

  const applySelectedModeDisplay = useCallback((
    mode: 'walk' | 'transit',
    requestId: number,
    sPt: { lat: number; lng: number },
    ePt: { lat: number; lng: number },
    walkData: { routeA: RouteResult; fastestRoute: RouteResult | null } | null,
    transitData: TransitRouteResult | null,
    recommendation: SmartSafetyRecommendation | null,
    isChildMode: boolean
  ) => {
    if (mode === 'transit' && transitData) {
      setTransitRoute(transitData);
      setRouteB(null);
      setRouteC(null);
      setFastestRoute(null);
      setShowFastestRoute(false);

      if (transitData.isShortWalkFaster && transitData.walkOnlyRoute) {
        const rAWithMeta = {
          ...transitData.walkOnlyRoute,
          routeRequestId: requestId,
          startPoint: { lat: sPt.lat, lng: sPt.lng },
          endPoint: { lat: ePt.lat, lng: ePt.lng }
        };
        setRouteA(rAWithMeta as any);
        setCurrentRoute({
          ...rAWithMeta,
          coordinates: transitData.walkOnlyRoute.geometry || [],
          distance: transitData.walkOnlyRoute.distance,
          duration: transitData.walkOnlyRoute.duration
        });
        setSafeStops([]);
      } else {
        const combinedGeom: [number, number][] = [
          ...transitData.walk1Coords,
          ...transitData.transitCoords,
          ...transitData.walk2Coords
        ];
        const tEval = recommendation?.transitEval;
        const transitRouteAsA: RouteResult = {
          id: 'routeA',
          name: `MHD (${transitData.lineLabel}) + pěšky`,
          description: transitData.summaryLine,
          distance: transitData.totalDistanceKm,
          duration: transitData.totalMinutes,
          cameraCoverage: transitData.totalCamerasOnStops > 0 ? 92 : 60,
          darkSegments: 0,
          riskPoints: tEval?.hazardsCount ?? 0,
          aiAdvice: transitData.stopsCameraSummary,
          totalDistance: Math.round(transitData.totalDistanceKm * 1000),
          totalDuration: transitData.totalMinutes * 60,
          geometry: combinedGeom,
          segments: [
            { coordinates: transitData.walk1Coords, distance: transitData.walk1Meters, duration: transitData.walk1Minutes * 60, safetyScore: tEval?.safetyScore ?? 95 },
            { coordinates: transitData.transitCoords, distance: transitData.rideMeters, duration: transitData.rideMinutes * 60, safetyScore: 96 },
            { coordinates: transitData.walk2Coords, distance: transitData.walk2Meters, duration: transitData.walk2Minutes * 60, safetyScore: tEval?.safetyScore ?? 95 }
          ],
          metrics: {
            durationMinutes: transitData.totalMinutes,
            cameraCoveragePercent: 90,
            unlitSegmentsCount: 0,
            uncontrolledCrossingsCount: 0,
            mainRoadPercent: 40,
            overallSafetyScore: tEval?.safetyScore ?? 95,
            camerasNearbyCount: tEval?.camerasCount ?? transitData.totalCamerasOnStops,
            hasSafeHaven: true,
            parkIntersectionCount: 0,
            riskSpotsCount: tEval?.hazardsCount ?? 0,
            lightingCoveragePercent: tEval?.lightingPercent ?? 92,
            collisionIntersectionsCount: tEval?.hazardsCount ?? 0
          },
          tags: ['[MHD + pěšky]', `[${transitData.lineLabel}]`],
          snappedCrossings: [],
          childSafetyValid: true,
          lightingCoveragePercent: tEval?.lightingPercent ?? 92,
          collisionIntersectionsCount: tEval?.hazardsCount ?? 0,
          schoolZonePercent: 0
        };
        const rAWithMeta = {
          ...transitRouteAsA,
          routeRequestId: requestId,
          startPoint: { lat: sPt.lat, lng: sPt.lng },
          endPoint: { lat: ePt.lat, lng: ePt.lng }
        };
        setRouteA(rAWithMeta as any);
        setCurrentRoute({
          ...rAWithMeta,
          coordinates: combinedGeom,
          distance: transitData.totalDistanceKm,
          duration: transitData.totalMinutes
        });
        setSafeStops([
          { lat: transitData.boardStop.lat, lng: transitData.boardStop.lng, name: `Nástup: ${transitData.boardStop.name}` },
          { lat: transitData.alightStop.lat, lng: transitData.alightStop.lng, name: `Výstup: ${transitData.alightStop.name}` }
        ]);
      }
      setSelectedRoute('A');
      return;
    }

    if (walkData) {
      setTransitRoute(null);
      const rA = walkData.routeA;
      const fR = walkData.fastestRoute;
      const rAWithMeta = {
        ...rA,
        routeRequestId: requestId,
        startPoint: { lat: sPt.lat, lng: sPt.lng },
        endPoint: { lat: ePt.lat, lng: ePt.lng }
      };
      setRouteA(rAWithMeta as any);
      const rACoords = Array.isArray(rA?.geometry)
        ? rA.geometry
        : (typeof rA?.geometry === 'string' ? polyline.decode(rA.geometry).map(([lat, lng]) => [lat, lng]) : []);
      setCurrentRoute({
        ...rAWithMeta,
        coordinates: rACoords,
        distance: rA?.distance,
        duration: rA?.duration
      });
      if (rA?.infoPoints && rA.infoPoints.length > 0) {
        setSafeStops(rA.infoPoints.map(p => ({ lat: p.lat, lng: p.lng, name: p.name })));
      } else {
        setSafeStops([]);
      }
      setRouteB(null);
      setRouteC(null);
      setFastestRoute(fR || null);
      if (isSafeRouteIdenticalToFastest(rA || null, fR || null)) {
        setShowFastestRoute(false);
      }
      setSelectedRoute('A');
      setArgumentsText(generateParentArguments({ safeRoute: rA.metrics }, isChildMode));
    }
  }, [setCurrentRoute]);

  const applySelectedModeDisplayRef = useRef(applySelectedModeDisplay);
  applySelectedModeDisplayRef.current = applySelectedModeDisplay;
  const activeProfilesKey = activeProfiles.join(',');

  const handleChangeTravelMode = useCallback((nextMode: 'walk' | 'transit') => {
    const pairKey = startCoordKey && endCoordKey ? `${startCoordKey}->${endCoordKey}` : '';
    if (pairKey) {
      pairOverrideRef.current = { pairKey, mode: nextMode };
    }
    setTravelMode(nextMode);

    const cachedPair = computedPairCacheRef.current;
    if (cachedPair && cachedPair.pairKey === pairKey) {
      setIsRoutingLoading(false);
      setLoading(false);
      applySelectedModeDisplay(
        nextMode,
        cachedPair.requestId,
        cachedPair.startPt,
        cachedPair.endPt,
        cachedPair.walkData,
        cachedPair.transitData,
        cachedPair.recommendation,
        cachedPair.isChildMode
      );
    }
  }, [startCoordKey, endCoordKey, applySelectedModeDisplay]);

  useEffect(() => {
    // Okamžitě zrušíme předchozí rozjetý výpočet, aby stará data nepřepisovala nová
    if (routingAbortControllerRef.current) {
      routingAbortControllerRef.current.abort();
      routingAbortControllerRef.current = null;
    }

    if (!startPoint || !endPoint) {
      lastPairKeyRef.current = '';
      pairOverrideRef.current = null;
      computedPairCacheRef.current = null;
      setSafetyRecommendation(null);
      setRouteA(null);
      setRouteB(null);
      setRouteC(null);
      setFastestRoute(null);
      setTransitRoute(null);
      setSafeStops([]);
      setCurrentRoute(null);
      setIsRoutingLoading(false);
      setLoading(false);
      return;
    }

    const pairKey = `${startCoordKey}->${endCoordKey}`;
    if (lastPairKeyRef.current !== pairKey) {
      lastPairKeyRef.current = pairKey;
      pairOverrideRef.current = null;
    }

    const currentRequestId = ++globalRequestIdRef.current;
    const isChildMode = activeMode === 'child' || activeMode === 'parent' || activeProfiles.includes('child') || activeProfiles.includes('parent');

    const controller = new AbortController();
    routingAbortControllerRef.current = controller;
    setIsRoutingLoading(true);

    // Paralelní výpočet Pěšky i MHD + pěšky bez umělého zpoždění + Smart Safety Auto-Select
    (async () => {
      try {
        setRoutingError(null);

        if (controller.signal.aborted || currentRequestId !== globalRequestIdRef.current) {
          return;
        }

        const { safetyNodes: sNodes, osmCameras: oCams, safeHavens: sHavens } = safetyDataRef.current;

        const combinedSafetyNodes = [
          ...sNodes,
          ...oCams.map(c => ({
            id: c.id.toString(),
            type: 'camera' as const,
            coords: [c.lat, c.lng] as [number, number],
            radius: c.rangeMeters,
            active_night: true
          })),
          ...sHavens.map(h => ({
            id: h.id.toString(),
            type: 'haven' as const,
            coords: [h.lat, h.lng] as [number, number],
            radius: 100,
            active_night: h.is247
          }))
        ];

        const cachedWalk = getCachedRoute(startPoint.lat, startPoint.lng, endPoint.lat, endPoint.lng, activeMode);
        const walkPromise = cachedWalk
          ? Promise.resolve(cachedWalk)
          : fetchOSRMRoute(
              startPoint.lat, startPoint.lng,
              endPoint.lat, endPoint.lng,
              combinedSafetyNodes,
              timeOfDay,
              activeProfiles,
              activeMode,
              controller.signal
            );

        const transitPromise = calculateTransitRoute(
          startPoint.lat,
          startPoint.lng,
          endPoint.lat,
          endPoint.lng,
          combinedSafetyNodes,
          timeOfDay,
          activeProfiles,
          activeMode,
          controller.signal
        );

        const [walkSettled, transitSettled] = await Promise.allSettled([walkPromise, transitPromise]);

        if (controller.signal.aborted || currentRequestId !== globalRequestIdRef.current) {
          return;
        }

        const walkData = walkSettled.status === 'fulfilled'
          ? { routeA: walkSettled.value.routeA, fastestRoute: walkSettled.value.fastestRoute }
          : null;
        const transitData = transitSettled.status === 'fulfilled'
          ? transitSettled.value
          : null;

        if (!walkData && !transitData) {
          const firstReason = walkSettled.status === 'rejected'
            ? walkSettled.reason
            : (transitSettled.status === 'rejected' ? transitSettled.reason : null);
          throw firstReason || new Error('Nepodařilo se vypočítat pěší ani MHD trasu.');
        }

        let recommendation: SmartSafetyRecommendation;
        if (walkData && transitData) {
          recommendation = evaluateAndRecommendTravelMode({
            walkRoute: walkData.routeA,
            transitRoute: transitData,
            osmCameras: safetyDataRef.current.osmCameras,
            timeOfDay,
            isChildMode,
            isNightMode
          });
        } else if (walkData) {
          const rA = walkData.routeA;
          const fallbackEval = {
            hazardsCount: rA.metrics?.collisionIntersectionsCount || 0,
            lightingPercent: rA.metrics?.lightingCoveragePercent || 90,
            camerasCount: rA.metrics?.camerasNearbyCount || 0,
            walkingMinutes: rA.duration,
            totalMinutes: rA.duration,
            distanceMeters: Math.round(rA.totalDistance || rA.distance * 1000),
            safetyScore: rA.metrics?.overallSafetyScore || 85
          };
          recommendation = {
            recommendedMode: 'walk',
            reason: 'Automaticky vybráno Pěšky: dostupná bezpečná pěší trasa.',
            isNightMode,
            walkEval: fallbackEval,
            transitEval: fallbackEval
          };
        } else {
          const t = transitData!;
          const fallbackEval = {
            hazardsCount: 0,
            lightingPercent: 92,
            camerasCount: t.totalCamerasOnStops,
            walkingMinutes: t.walk1Minutes + t.walk2Minutes,
            totalMinutes: t.totalMinutes,
            distanceMeters: Math.round(t.totalDistanceKm * 1000),
            safetyScore: 90
          };
          recommendation = {
            recommendedMode: 'transit',
            reason: isNightMode
              ? 'Automaticky vybráno MHD (noční režim): bezpečná kombinovaná trasa.'
              : 'Automaticky vybráno MHD: bezpečná kombinovaná trasa.',
            isNightMode,
            walkEval: fallbackEval,
            transitEval: fallbackEval
          };
        }

        computedPairCacheRef.current = {
          pairKey,
          requestId: currentRequestId,
          startPt: { lat: startPoint.lat, lng: startPoint.lng },
          endPt: { lat: endPoint.lat, lng: endPoint.lng },
          isChildMode,
          walkData,
          transitData,
          recommendation
        };
        setSafetyRecommendation(recommendation);

        const targetMode = pairOverrideRef.current?.pairKey === pairKey
          ? pairOverrideRef.current.mode
          : recommendation.recommendedMode;

        setTravelMode(targetMode);
        applySelectedModeDisplayRef.current(
          targetMode,
          currentRequestId,
          { lat: startPoint.lat, lng: startPoint.lng },
          { lat: endPoint.lat, lng: endPoint.lng },
          walkData,
          transitData,
          recommendation,
          isChildMode
        );
      } catch (err: any) {
        if (currentRequestId !== globalRequestIdRef.current) {
          return;
        }
        if (err?.name === 'AbortError' || controller.signal.aborted) {
          // Zrušeno novějším požadavkem – tichý odchod
        } else {
          console.error('Chyba routingu:', err);
          const message = err instanceof Error
            ? err.message
            : 'Nelze nalézt cestu po komunikacích. Zkuste body posunout blíže ke komunikaci.';
          setRoutingError(message);
        }
      } finally {
        if (currentRequestId === globalRequestIdRef.current) {
          setLoading(false);
          setIsRoutingLoading(false);
        }
      }
    })();

    return () => {
      controller.abort();
      if (currentRequestId === globalRequestIdRef.current) {
        setIsRoutingLoading(false);
        setLoading(false);
      }
    };
  }, [startCoordKey, endCoordKey, timeOfDay, activeMode, activeProfilesKey, isNightMode]);

  // Generování argumentace AI pro doporučenou bezpečnou trasu
  useEffect(() => {
    if (!routeA) {
      setArgumentsText([]);
      return;
    }
    const isChild = activeMode === 'child' || activeMode === 'parent' || activeProfiles.includes('child') || activeProfiles.includes('parent');
    setArgumentsText(generateParentArguments({ safeRoute: routeA.metrics }, isChild));
  }, [routeA, activeMode, activeProfiles]);

  const toggleLayer = useCallback((layer: 'cameras' | 'lights' | 'havens' | 'incidents' | 'zones' | 'localDataOnly') => {
    setLayers(prev => ({ ...prev, [layer]: !prev[layer] }));
  }, []);

  const handleSelectStart = useCallback((lat: number, lng: number, name?: string) => {
    const isSearchInput = name && !name.startsWith('Místo (') && !name.includes(`${lat.toFixed(4)}`);
    applyInstantPoint('start', lat, lng, name, Boolean(isSearchInput));
  }, []);

  const handleSelectEnd = useCallback((lat: number, lng: number, name?: string) => {
    const isSearchInput = name && !name.startsWith('Místo (') && !name.includes(`${lat.toFixed(4)}`);
    applyInstantPoint('end', lat, lng, name, Boolean(isSearchInput && !startPointRef.current));
    if (!startPointRef.current && (locationDeniedRef.current || !userLocationRef.current)) {
      showMapToast('Cíl nastaven. Zvolte start klepnutím do mapy', 'info');
    }
  }, [showMapToast]);

  const startPointRef = useRef(startPoint);
  startPointRef.current = startPoint;
  const endPointRef = useRef(endPoint);
  endPointRef.current = endPoint;
  const userLocationRef = useRef(userLocation);
  userLocationRef.current = userLocation;
  const locationDeniedRef = useRef(locationPermissionDenied);
  locationDeniedRef.current = locationPermissionDenied;
  const isSimulatingRef = useRef(false);

  const [childDeviation, setChildDeviation] = useState<{lat: number, lng: number} | null>(null);
  const [deviationTimer, setDeviationTimer] = useState<number>(0);
  const [activeSafeHaven, setActiveSafeHaven] = useState<ActiveSosRouteState | null>(null);
  const sosAbortRef = useRef<AbortController | null>(null);

  const handleNavigateToHaven = useCallback((haven: SafeHavenPOI, distanceMeters: number) => {
    if (sosAbortRef.current) {
      sosAbortRef.current.abort();
    }
    const abortCtrl = new AbortController();
    sosAbortRef.current = abortCtrl;

    // Priorita výchozí polohy pro SOS: živá GPS -> zadaný START -> střed Prahy
    const origin = userLocationRef.current
      ? { lat: userLocationRef.current.lat, lng: userLocationRef.current.lng }
      : startPointRef.current
        ? { lat: startPointRef.current.lat, lng: startPointRef.current.lng }
        : { lat: 50.0755, lng: 14.4378 };

    setMapToast(null);
    setActiveSafeHaven({
      haven,
      distanceMeters: distanceMeters,
      durationMinutes: Math.max(1, Math.ceil(distanceMeters / 75)),
      coordinates: [[origin.lat, origin.lng], [haven.coords[0], haven.coords[1]]],
      isCalculating: true
    });

    computeEmergencySosRoute({
      originLat: origin.lat,
      originLng: origin.lng,
      haven,
      safetyNodes: safetyDataRef.current.safetyNodes,
      timeOfDay,
      signal: abortCtrl.signal
    })
      .then((res) => {
        if (abortCtrl.signal.aborted) return;
        setActiveSafeHaven({
          haven,
          distanceMeters: res.distanceMeters,
          durationMinutes: res.durationMinutes,
          coordinates: res.coordinates,
          isCalculating: false
        });
      })
      .catch((err) => {
        if (err?.name === 'AbortError' || abortCtrl.signal.aborted) return;
        setActiveSafeHaven((prev) => (prev ? { ...prev, isCalculating: false } : null));
      });
  }, [timeOfDay]);

  const handleCancelHaven = useCallback(() => {
    if (sosAbortRef.current) {
      sosAbortRef.current.abort();
      sosAbortRef.current = null;
    }
    setActiveSafeHaven(null);
  }, []);

  const simulatedLocation = React.useMemo(() => {
    if (childDeviation) return childDeviation;
    if (isSimulating && routeA) {
      const pt = getPointAlongRoute(routeA.segments, simulationProgress);
      if (pt) return { lat: pt[0], lng: pt[1] };
    }
    return startPoint ? { lat: startPoint.lat, lng: startPoint.lng } : null;
  }, [childDeviation, isSimulating, routeA, simulationProgress, startPoint]);

  const activeGeometry = React.useMemo(() => {
    return selectedRoute === 'A' ? routeA?.geometry : selectedRoute === 'B' ? routeB?.geometry : routeC?.geometry;
  }, [selectedRoute, routeA?.geometry, routeB?.geometry, routeC?.geometry]);

  const geofence = useRouteGeofence(simulatedLocation, activeGeometry ?? null, {
    corridorMeters: 35,
    warningThresholdSec: 15,
    alertThresholdSec: 45,
    enabled: isSimulating || Boolean(activeGeometry),
    safeStops
  });

  const liveChildGpsLocation = React.useMemo(() => {
    if (childSession && Number.isFinite(childSession.lat) && Number.isFinite(childSession.lng)) {
      return { lat: childSession.lat, lng: childSession.lng };
    }
    if (storeChildLocation && Number.isFinite(storeChildLocation.lat) && Number.isFinite(storeChildLocation.lng)) {
      return { lat: storeChildLocation.lat, lng: storeChildLocation.lng };
    }
    return null;
  }, [childSession, storeChildLocation]);

  const hasLiveChildLocation = Boolean(liveChildGpsLocation);

  const motionAnomaly = useMotionAnomaly({
    enabled: true,
    hasLiveChildLocation,
    currentLocation: liveChildGpsLocation ?? (isSimulating ? simulatedLocation : null),
    activeMode: activeMode as any,
    isNight: timeOfDay >= 18 || timeOfDay <= 6,
    cameras: osmCameras
  });

  const formatCoordinateLabel = (lat?: number, lng?: number) => {
    if (lat !== undefined && lng !== undefined) {
      return `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
    }
    return '';
  };

  const applyInstantPoint = (
    kind: 'start' | 'end',
    lat: number,
    lng: number,
    fallbackName?: string,
    centerMap: boolean = false
  ) => {
    if (routingAbortControllerRef.current) {
      routingAbortControllerRef.current.abort();
      routingAbortControllerRef.current = null;
    }

    const localQuickName = getLocalStreetOrPlace(lat, lng);
    const coordFallback = `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
    const isGeneric = !fallbackName || fallbackName === 'Vybrané místo na mapě...' || fallbackName === coordFallback || fallbackName.startsWith('Místo (');
    const initialName = (!isGeneric && fallbackName) ? fallbackName : (localQuickName || coordFallback);
    const patch = { lat, lng, name: initialName };
    lastUpdatedPointRef.current = kind;

    if (centerMap) {
      setMapCenter([lat, lng]);
    }

    if (kind === 'start') {
      if (startGeocodeAbortControllerRef.current) {
        startGeocodeAbortControllerRef.current.abort();
        startGeocodeAbortControllerRef.current = null;
      }
      setStartPoint(patch);

      const geoController = new AbortController();
      startGeocodeAbortControllerRef.current = geoController;

      reverseGeocode(lat, lng, geoController.signal)
        .then(resolved => {
          if (geoController.signal.aborted || !resolved) return;
          const isCoordString = /^[\d.,\s]+$/.test(resolved.trim());
          setStartPoint(prev => {
            if (!prev || geoController.signal.aborted) return prev;
            if (Math.hypot(prev.lat - lat, prev.lng - lng) > 0.0001) return prev;
            // Pokud máme platný uliční název z lokální databáze, nepřepisovat ho surovými čísly souřadnic
            if (isCoordString && prev.name && !/^[\d.,\s]+$/.test(prev.name.trim())) {
              return prev;
            }
            // Pokud předchozí název již obsahuje číslo popisné/orientační a resolved je jen holá ulice bez čísla, zachovej číslo
            const prevHasNum = /\d+/.test(prev.name || '');
            const newHasNum = /\d+/.test(resolved);
            if (prevHasNum && !newHasNum && prev.name && prev.name.toLowerCase().includes(resolved.toLowerCase())) {
              return prev;
            }
            return { ...prev, name: resolved };
          });
        })
        .catch(() => undefined);
      return;
    }

    if (endGeocodeAbortControllerRef.current) {
      endGeocodeAbortControllerRef.current.abort();
      endGeocodeAbortControllerRef.current = null;
    }
    setEndPoint(patch);

    const geoController = new AbortController();
    endGeocodeAbortControllerRef.current = geoController;

    reverseGeocode(lat, lng, geoController.signal)
      .then(resolved => {
        if (geoController.signal.aborted || !resolved) return;
        const isCoordString = /^[\d.,\s]+$/.test(resolved.trim());
        setEndPoint(prev => {
          if (!prev || geoController.signal.aborted) return prev;
          if (Math.hypot(prev.lat - lat, prev.lng - lng) > 0.0001) return prev;
          // Pokud máme platný uliční název z lokální databáze, nepřepisovat ho surovými čísly souřadnic
          if (isCoordString && prev.name && !/^[\d.,\s]+$/.test(prev.name.trim())) {
            return prev;
          }
          // Pokud předchozí název již obsahuje číslo popisné/orientační a resolved je jen holá ulice bez čísla, zachovej číslo
          const prevHasNum = /\d+/.test(prev.name || '');
          const newHasNum = /\d+/.test(resolved);
          if (prevHasNum && !newHasNum && prev.name && prev.name.toLowerCase().includes(resolved.toLowerCase())) {
            return prev;
          }
          return { ...prev, name: resolved };
        });
      })
      .catch(() => undefined);
  };

  const handleMapClick = useCallback(async (lat: number, lng: number, name?: string) => {
    try {
      if (isSimulatingRef.current) {
        setChildDeviation({ lat, lng });
        return;
      }

      // One-Tap Routing: Pokud máme živou polohu uživatele a startPoint ještě nebyl inicializován
      let effectiveStart = startPointRef.current;
      if (!effectiveStart && userLocationRef.current && !locationDeniedRef.current) {
        effectiveStart = { lat: userLocationRef.current.lat, lng: userLocationRef.current.lng, name: 'Moje aktuální poloha' };
        setStartPoint(effectiveStart);
      }

      const defaultCoordName = name || getLocalStreetOrPlace(lat, lng) || `${lat.toFixed(4)}, ${lng.toFixed(4)}`;

      if (!effectiveStart) {
        applyInstantPoint('start', lat, lng, defaultCoordName);
        setSelectedRoute('A');
        showMapToast('Start nastaven. Nyní klepněte na cíl.', 'success');
        return;
      } else if (!endPointRef.current) {
        // Jediné klepnutí rovnou nastaví CÍL a spustí navigaci od aktuální polohy!
        applyInstantPoint('end', lat, lng, defaultCoordName);
        setSelectedRoute('A');
        if (locationDeniedRef.current || !userLocationRef.current) {
          showMapToast('Cíl nastaven. Zvolte start klepnutím do mapy', 'info');
        } else {
          showMapToast('Cíl nastaven. Počítám bezpečnou trasu z vaší polohy...', 'success');
        }
        return;
      } else {
        // Obě hodnoty existují -> cílená úprava podle blízkosti nebo nový cyklus (START -> CÍL -> nový START)
        const distToStartDeg = Math.hypot(lat - effectiveStart.lat, lng - effectiveStart.lng);
        const distToEndDeg = Math.hypot(lat - endPointRef.current.lat, lng - endPointRef.current.lng);
        const PROXIMITY_DEG = 0.0008; // cca 70-80 m

        if (distToStartDeg <= PROXIMITY_DEG && distToStartDeg <= distToEndDeg) {
          applyInstantPoint('start', lat, lng, defaultCoordName);
          setSelectedRoute('A');
          showMapToast('Start aktualizován. Přepočítávám trasu...', 'success');
          return;
        }

        if (distToEndDeg <= PROXIMITY_DEG && distToEndDeg < distToStartDeg) {
          applyInstantPoint('end', lat, lng, defaultCoordName);
          setSelectedRoute('A');
          showMapToast('Cíl aktualizován. Přepočítávám trasu...', 'success');
          return;
        }

        // Nový cyklus: po dokončení trasy další kliknutí nastaví nový START a resetuje CÍL
        setEndPoint(null);
        applyInstantPoint('start', lat, lng, defaultCoordName);
        setSelectedRoute('A');
        showMapToast('Nový start nastaven. Nyní klepněte na cíl.', 'success');
      }
    } catch (e) {
      console.error(e);
    }
  }, [showMapToast]);

  const handleMapDoubleClick = useCallback(async (lat: number, lng: number) => {
    try {
      if (!startPointRef.current) {
        applyInstantPoint('start', lat, lng);
      } else {
        applyInstantPoint('end', lat, lng);
      }
    } catch (e) {
      console.error(e);
    }
  }, []);

  const handleSelectProfiles = (profiles: string[]) => {
    setActiveProfiles(profiles);
    const newMode = profiles.includes('night_girl') ? 'night_girl' : (profiles.includes('child') ? 'child' : 'parent');
    setActiveMode(newMode);
    
    // Záměrně nevyplňujeme Start, čekáme na kliknutí do mapy nebo vyhledávání
    setStartPoint(null);
    setRouteA(null);
    setRouteB(null);
    setRouteC(null);
    setFastestRoute(null);
    setSelectedRoute('A');
    setIsSimulating(false);
    setSimulationProgress(0);
  };

  const toggleTempProfile = (profile: string) => {
    setTempProfiles(prev => {
      if (prev.includes(profile)) {
        // Zabráníme odznačení poslední volby, vždy musí být aspoň 1 vybraná
        if (prev.length === 1) return prev;
        return prev.filter(p => p !== profile);
      }
      return [...prev, profile];
    });
  };

  isSimulatingRef.current = isSimulating;
  const routeARef = useRef(routeA);
  routeARef.current = routeA;
  const routeBRef = useRef(routeB);
  routeBRef.current = routeB;
  const routeCRef = useRef(routeC);
  routeCRef.current = routeC;

  const isIdenticalFastest = useMemo(
    () => isSafeRouteIdenticalToFastest(routeA, fastestRoute),
    [routeA, fastestRoute]
  );

  const effectiveFastestRoute = useMemo(
    () => (PAUSE_SAFE_ROUTING_FASTEST_ONLY ? null : fastestRoute),
    [fastestRoute]
  );

  const effectiveShowFastestRoute = PAUSE_SAFE_ROUTING_FASTEST_ONLY || isIdenticalFastest
    ? false
    : showFastestRoute;

  const handleToggleFastestRoute = useCallback(() => {
    if (PAUSE_SAFE_ROUTING_FASTEST_ONLY || isIdenticalFastest) {
      return;
    }
    setShowFastestRoute(prev => !prev);
  }, [isIdenticalFastest]);

  const handleSidebarSelectRoute = useCallback((route: 'A' | 'B' | 'C') => {
    setSelectedRoute(route);
    setSafetyReveal(null);
    setRouteProximityPoint(null);
    const active = route === 'A' ? routeARef.current : route === 'B' ? routeBRef.current : routeCRef.current;
    setCurrentRoute(active);
  }, [setCurrentRoute]);

  const handleMapSelectRoute = useCallback((route: 'A' | 'B' | 'C') => {
    setSelectedRoute(route);
    setSafetyReveal(null);
    setRouteProximityPoint(null);
  }, []);

  const handleSelectProfileSingle = useCallback((p: string) => {
    handleSelectProfiles([p]);
  }, []);

  const handleCloseScanner = useCallback(() => setScannedLocation(null), []);

  const handleToggleSimulation = useCallback(() => {
    if (!routeARef.current) return;
    if (isSimulatingRef.current) {
      setIsSimulating(false);
      setChildDeviation(null);
      setDeviationTimer(0);
      setChildStatus('ON_ROUTE');
    } else {
      setSimulationProgress(0);
      setChildDeviation(null);
      setDeviationTimer(0);
      setChildStatus('ON_ROUTE');
      setIsSimulating(true);
    }
  }, []);

  const safeStopsRef = useRef(safeStops);
  safeStopsRef.current = safeStops;
  const childStatusRef = useRef(childStatus);
  childStatusRef.current = childStatus;

  useEffect(() => {
    let interval: any;
    if (isSimulating && routeA) {
      interval = setInterval(() => {
        setSimulationProgress(p => {
          if (p >= 1) {
            setIsSimulating(false);
            setChildDeviation(null);
            setChildStatus('ON_ROUTE');
            return 1;
          }
          return p + 0.005; // Přidá 0.5% každých 100ms
        });
        
        setChildDeviation(prevDev => {
          setDeviationTimer(prevTimer => {
            const isDeviated = prevDev !== null;
            if (isDeviated) {
               // Zkontrolujeme, jestli není na povolené zastávce
               const inSafeStop = safeStopsRef.current.some(stop => getDistance(stop.lat, stop.lng, prevDev.lat, prevDev.lng) <= 75);
               if (inSafeStop) {
                 setChildStatus('AT_SAFE_STOP');
                 return 0; // timer se resetuje
               } else {
                 setChildStatus('DEVIATED');
                 const newTimer = prevTimer + 0.1; // interval je 100ms = 0.1s
                 if (newTimer >= 120 && childStatusRef.current !== 'ALERT') { // 2 minuty timeout
                    setChildStatus('ALERT');
                    setSosAlert({ active: true, location: [prevDev.lat, prevDev.lng] });
                 }
                 return newTimer;
               }
            } else {
               setChildStatus('ON_ROUTE');
               return 0;
            }
          });
          return prevDev;
        });

      }, 100);
    }
    return () => clearInterval(interval);
  }, [isSimulating, routeA]);

  if (loading && safetyNodes.length === 0) {
    return (
      <div className="flex items-center justify-center h-screen w-full bg-slate-900 text-emerald-500">
        <div className="animate-spin rounded-full h-16 w-16 border-t-2 border-b-2 border-emerald-500"></div>
      </div>
    );
  }

  return (
    <div className="flex h-screen min-h-[100dvh] max-h-[100dvh] w-full max-w-[100vw] bg-slate-900 overflow-hidden relative">
      {/* SOS ALERT MODAL */}
      <AnimatePresence>
        {sosAlert.active && (
          <motion.div 
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="fixed inset-0 z-[9999] bg-red-950/95 flex flex-col items-center justify-center"
          >
            <div className="text-center p-8 bg-black/50 rounded-3xl border-4 border-red-500 shadow-[0_0_100px_rgba(239,68,68,0.8)]">
              <span className="text-8xl animate-bounce block mb-6">⚠️</span>
              <h1 className="text-5xl font-black text-white mb-4">SOS ALARM</h1>
              <p className="text-xl text-red-200 mb-8">Dítě spustilo nouzový protokol!</p>
              <button 
                onClick={() => { setSosAlert({active: false, location: null}); setMapCenter(sosAlert.location || [50.0755, 14.4378]); }}
                className="px-8 py-4 bg-red-600 hover:bg-red-500 text-white font-bold rounded-xl text-xl"
              >
                Zobrazit polohu na mapě
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* PROFILE SELECTOR MODAL */}
      <AnimatePresence>
        {showProfileModal && (
          <motion.div 
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="fixed inset-0 z-[10000] bg-slate-950/92 flex flex-col items-center justify-center p-4"
          >
            <motion.div 
              initial={{ scale: 0.9, y: 20 }} animate={{ scale: 1, y: 0 }} exit={{ scale: 0.9, y: 20 }}
              className="bg-slate-800 w-full max-w-3xl rounded-3xl shadow-2xl border border-slate-700 p-6 md:p-8 flex flex-col max-h-screen"
            >
              <div className="flex justify-between items-center mb-6">
                <h2 className="text-2xl font-bold text-white">Vyberte režim aplikace</h2>
                <button onClick={() => setShowProfileModal(false)} className="text-slate-400 hover:text-white">✕</button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-8 overflow-y-auto pr-2">
                
                <div 
                  onClick={() => toggleTempProfile('parent')}
                  className={`cursor-pointer rounded-2xl p-5 border-2 transition-all ${tempProfiles.includes('parent') ? 'border-emerald-500 bg-emerald-900/30' : 'border-slate-700 bg-slate-800/50 hover:border-slate-500'}`}
                >
                  <div className="flex items-center gap-3 mb-3">
                    <div className="text-3xl">👨‍👧</div>
                    <h3 className="font-bold text-lg text-white">Cesta pro malé děti</h3>
                    {tempProfiles.includes('parent') && <span className="ml-auto w-5 h-5 rounded-md bg-emerald-500 flex items-center justify-center shadow-[0_0_10px_rgba(16,185,129,0.8)]"><span className="text-white text-xs">✓</span></span>}
                    {!tempProfiles.includes('parent') && <span className="ml-auto w-5 h-5 rounded-md border-2 border-slate-500"></span>}
                  </div>
                  <p className="text-sm text-slate-300">Rodičovský režim: Zvýšená ochrana a dohled, vysoké pokrytí MKS kamerami, priorita řízených přechodů se semafory, vynechání rizikových zón.</p>
                </div>

                <div 
                  onClick={() => toggleTempProfile('night_girl')}
                  className={`cursor-pointer rounded-2xl p-5 border-2 transition-all ${tempProfiles.includes('night_girl') ? 'border-purple-500 bg-purple-900/30' : 'border-slate-700 bg-slate-800/50 hover:border-slate-500'}`}
                >
                  <div className="flex items-center gap-3 mb-3">
                    <div className="text-3xl">🌙</div>
                    <h3 className="font-bold text-lg text-white">Dívky 14+</h3>
                    {tempProfiles.includes('night_girl') && <span className="ml-auto w-5 h-5 rounded-md bg-purple-500 flex items-center justify-center shadow-[0_0_10px_rgba(168,85,247,0.8)]"><span className="text-white text-xs">✓</span></span>}
                    {!tempProfiles.includes('night_girl') && <span className="ml-auto w-5 h-5 rounded-md border-2 border-slate-500"></span>}
                  </div>
                  <p className="text-sm text-slate-300">Noční bezpečný režim: Dobře osvětlené ulice a živé třídy, aktivní podniky v okolí. Vyhýbá se tmavým parkům a podchodům.</p>
                </div>

              </div>

              <button 
                onClick={() => { handleSelectProfiles(tempProfiles); setShowProfileModal(false); }}
                className="w-full py-4 bg-blue-600 hover:bg-blue-500 text-white font-bold rounded-xl text-lg shadow-lg transition-colors"
              >
                Aplikovat režim
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
      
      {/* Sidebar - Na mobilu fixed bottom sheet, na desktopu pevný panel vlevo */}
      <div className="md:relative fixed inset-x-0 bottom-0 z-20 w-full md:w-96 md:max-w-md pointer-events-none md:pointer-events-auto flex flex-col justify-end md:justify-start md:h-full h-auto">
        <Sidebar 
          startPointName={startPoint ? startPoint.name : ''}
          endPointName={endPoint ? endPoint.name : ''}
          onSelectStart={handleSelectStart}
          onSelectEnd={handleSelectEnd}
          onSelectStartCoords={handleSelectStart}
          onSelectEndCoords={handleSelectEnd}
          onFocusFeature={handleFocusFeature}
          selectedRoute={selectedRoute}
          onSelectRoute={handleSidebarSelectRoute}
          routeA={routeA}
          routeB={routeB}
          routeC={routeC}
          fastestRoute={effectiveFastestRoute}
          showFastestRoute={effectiveShowFastestRoute}
          onToggleFastestRoute={handleToggleFastestRoute}
          travelMode={travelMode}
          onChangeTravelMode={handleChangeTravelMode}
          transitRoute={travelMode === 'transit' ? transitRoute : null}
          safetyRecommendation={safetyRecommendation}
          startPointCoords={startPoint}
          endPointCoords={endPoint}
          isNightMode={isNightMode}
          nightModeSetting={nightModeSetting}
          onToggleNightMode={handleToggleNightMode}
          onOpenChildPreview={onOpenChildPreview}
          onOpenOnboarding={() => setIsOnboardingOpen(true)}
          argumentsText={argumentsText}
          layers={layers}
          onToggleLayer={toggleLayer}
          timeOfDay={timeOfDay}
          onChangeTime={setTimeOfDay}
          onSelectProfile={handleSelectProfileSingle}
          safeHavens={safeHavens}
          isSimulating={isSimulating}
          onToggleSimulation={handleToggleSimulation}
          activeProfiles={activeProfiles}
          activeMode={activeMode}
          onMetricHover={setSafetyReveal}
          onRouteCalculated={setCurrentRouteData}
          isRoutingLoading={isRoutingLoading}
          routingError={routingError}
          userLocation={userLocation}
          onRecenterGps={handleRecenterGps}
        />
      </div>
      
      {/* Mapa - Na mobilu fixní pozadí přes celou obrazovku, na desktopu zabírá zbytek (flex-1) */}
      <div 
        id="map" 
        className="fixed inset-0 md:relative md:flex-1 z-0 w-full h-full pointer-events-auto"
        style={{ touchAction: 'pan-x pan-y' }}
      >
        {/* JEDNOTNÝ KONTEJNER PRO NOTIFIKACE A TOASTY (Centrovaně nahoře, bez kolize s přepínačem režimu a tlačítkem Zpět) */}
        <div 
          className="fixed z-[2500] pointer-events-none flex flex-col items-center gap-2 max-w-[calc(100vw-1.5rem)] md:max-w-md w-full"
          style={{ top: 'calc(0.75rem + env(safe-area-inset-top, 0px))', left: '50%', transform: 'translateX(-50%)' }}
        >
          {/* 1. Karta pro odblokování GPS při PERMISSION_DENIED (Diskrétní plovoucí pilulka) */}
          <AnimatePresence>
            {locationPermissionDenied && !userLocation && (
              <motion.div
                initial={{ opacity: 0, y: -10, scale: 0.95 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -10, scale: 0.95 }}
                transition={{ duration: 0.2 }}
                className="w-auto flex justify-center pointer-events-auto hidden md:hidden"
              >
                <div 
                  onClick={() => setShowPermissionModal(true)}
                  className="bg-slate-900/95 border border-amber-500/80 hover:border-amber-400 text-white px-3 py-1.5 rounded-full shadow-lg flex items-center gap-2 cursor-pointer group transition-all text-xs"
                  title="Poloha je zablokována. Klepněte pro návod k odblokování."
                >
                  <span className="flex h-2 w-2 relative shrink-0">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75"></span>
                    <span className="relative inline-flex rounded-full h-2 w-2 bg-amber-500"></span>
                  </span>
                  <span className="text-[11px] font-bold tracking-wide text-amber-300 group-hover:text-amber-200">
                    GPS zablokována
                  </span>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      handleRetryLocation();
                    }}
                    disabled={isRetryingLocation}
                    className="px-1.5 py-0.5 rounded-md bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 hover:text-white border border-amber-500/30 text-[10px] font-bold transition-colors flex items-center gap-1 active:scale-95"
                    title="Zkusit znovu zaměřit polohu"
                  >
                    <span>{isRetryingLocation ? '⟳...' : '⟳ Zkusit'}</span>
                  </button>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      setLocationPermissionDenied(false);
                    }}
                    className="text-slate-400 hover:text-white text-xs px-1 font-bold transition-colors ml-0.5"
                    aria-label="Trvale zavřít"
                    title="Zavřít upozornění"
                  >
                    ✕
                  </button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* 1b. Nenápadný indikátor slabého GPS signálu */}
          {isWeakGps && !activeSafeHaven && !locationPermissionDenied && (
            <div className="px-3 py-1 rounded-full bg-amber-950/90 border border-amber-500/60 text-amber-200 text-[11px] font-bold shadow-lg flex items-center gap-1.5 pointer-events-auto">
              <span>📡</span>
              <span>Slabý GPS signál</span>
            </div>
          )}

          {/* 2. Horní lišta Toast (Auto-dismiss po 3.5 sekundách; při aktivním SOS skryto) */}
          <AnimatePresence>
            {mapToast && !activeSafeHaven && !sosAlert.active && !(
              ((startPoint && endPoint) || currentRoute || routeA) &&
              (mapToast.message.includes('nastaven') || mapToast.message.includes('Zvolte start'))
            ) && (
              <motion.div
                initial={{ opacity: 0, y: -20, scale: 0.95 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -15, scale: 0.95 }}
                transition={{ duration: 0.25 }}
                className="w-full flex justify-center pointer-events-auto"
              >
                <div className="bg-slate-900/95 border-2 border-emerald-500/90 text-white px-5 py-2.5 rounded-2xl shadow-[0_10px_25px_rgba(0,0,0,0.6),0_0_15px_rgba(16,185,129,0.3)] flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <span className="flex h-2.5 w-2.5 relative shrink-0">
                      <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                      <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500"></span>
                    </span>
                    <span className="text-xs md:text-sm font-bold tracking-wide text-emerald-300">
                      {mapToast.message}
                    </span>
                  </div>
                  <button
                    onClick={() => setMapToast(null)}
                    className="text-slate-400 hover:text-white text-xs px-1 font-bold ml-1 transition-colors"
                    aria-label="Zavřít oznámení"
                  >
                    ✕
                  </button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* 3. Child Status Banner */}
          {isSimulating && (
            <div className="pointer-events-auto flex flex-col items-center">
              <div className={`px-5 py-2.5 rounded-2xl shadow-2xl border font-bold text-xs md:text-sm flex items-center gap-2.5 transition-colors duration-500
                ${childStatus === 'ON_ROUTE' ? 'bg-emerald-900/90 text-emerald-300 border-emerald-500 shadow-emerald-500/20' : ''}
                ${childStatus === 'AT_SAFE_STOP' ? 'bg-blue-900/90 text-blue-300 border-blue-500 shadow-blue-500/20' : ''}
                ${childStatus === 'DEVIATED' ? 'bg-amber-900/90 text-amber-300 border-amber-500 shadow-amber-500/20' : ''}
                ${childStatus === 'ALERT' ? 'bg-red-900/90 text-red-100 border-red-500 shadow-red-500/50 animate-pulse' : ''}
              `}>
                {childStatus === 'ON_ROUTE' && <><span className="text-lg">✅</span> Na bezpečné trase</>}
                {childStatus === 'AT_SAFE_STOP' && <><span className="text-lg">☕</span> Na povolené zastávce (Tichý stav)</>}
                {childStatus === 'DEVIATED' && <><span className="text-lg">⚠️</span> Opuštění trasy ({Math.max(0, 120 - Math.floor(deviationTimer))}s do poplachu)</>}
                {childStatus === 'ALERT' && <><span className="text-lg">🚨</span> ZÁVAŽNÁ ODCHYLKA! ALARM!</>}
              </div>
            </div>
          )}
        </div>

        {/* Záhlaví a přepínač režimů: Mobilní šipka Zpět / Desktopová lišta */}
        <Header 
          activeProfiles={activeProfiles}
          onOpenModeModal={() => { setTempProfiles(activeProfiles); setShowProfileModal(true); }}
          onOpenSafePass={() => setIsSafePassModalOpen(true)}
          onBackToMenu={() => {
            if (onBackToMenu) {
              onBackToMenu();
            } else if (onLoginClick) {
              onLoginClick();
            } else {
              setShowModeSelectionModal(true);
            }
          }}
        />

        {isRoutingLoading && startPoint && endPoint && (
           <div className="hidden md:block absolute top-16 right-16 z-50 bg-slate-900/95 px-4 py-2 rounded-full text-emerald-400 text-xs font-bold animate-pulse border border-emerald-500">
             Počítám bezpečnou trasu...
           </div>
        )}
        {routingError && (
          <div className={`absolute right-4 z-50 max-w-sm bg-red-950/95 px-4 py-3 rounded-xl text-red-200 text-xs sm:text-sm font-semibold border border-red-500 shadow-xl flex flex-col gap-2 ${isPublic ? 'top-32' : 'top-16'}`}>
            <span>{routingError}</span>
            <button
              type="button"
              onClick={() => {
                setRoutingError(null);
                setStartPoint((prev) => (prev ? { ...prev } : prev));
              }}
              className="self-start px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-extrabold border border-red-400 transition-colors"
            >
              🔄 Zkusit znovu
            </button>
          </div>
        )}
        <MapErrorBoundary fallback={<MapErrorFallback />}>
          <Map 
            routeData={currentRouteData}
            routeCoordinates={currentRouteData}
            isSosActive={sosAlert.active || Boolean(activeSafeHaven)}
            sosRouteCoords={activeSafeHaven?.coordinates ?? null}
            sosTargetHaven={activeSafeHaven?.haven ?? null}
            routeA={routeA}
            routeB={routeB}
            routeC={routeC}
            fastestRoute={effectiveFastestRoute}
            showFastestRoute={effectiveShowFastestRoute}
            travelMode={travelMode}
            transitRoute={travelMode === 'transit' ? transitRoute : null}
            selectedRoute={selectedRoute}
            startPoint={startPoint}
            endPoint={endPoint}
            userLocation={userLocation}
            recenterTrigger={recenterTrigger}
            focusFeatureTrigger={focusFeatureTrigger}
            setStartPoint={setStartPoint as any}
            setEndPoint={setEndPoint as any}
            onToast={showMapToast}
            safetyNodes={safetyNodes}
            osmCameras={osmCameras}
            safeHavens={safeHavens}
            layers={layers}
            timeOfDay={timeOfDay}
            center={mapCenter}
            onMapClick={handleMapClick}
            onSelectStart={handleSelectStart}
            onSelectEnd={handleSelectEnd}
            onSelectRoute={handleMapSelectRoute}
            isSimulating={isSimulating}
            simulationProgress={simulationProgress}
            activeProfiles={activeProfiles}
            scannedLocation={scannedLocation}
            onCloseScanner={handleCloseScanner}
            onMapDoubleClick={handleMapDoubleClick}
            safeStops={safeStops}
            childDeviation={childDeviation}
            reveal={safetyReveal}
            proximityPoint={routeProximityPoint}
            onRouteProximityChange={setRouteProximityPoint}
            isRoutingLoading={isRoutingLoading}
            routingError={routingError}
            requestId={globalRequestIdRef.current}
          />
        </MapErrorBoundary>

        {/* Safe Haven Banner */}
        <AnimatePresence>
          {activeSafeHaven && (
            <div className="fixed md:absolute top-14 md:top-4 left-1/2 -translate-x-1/2 z-[1060] w-[92%] max-w-lg flex justify-center pointer-events-none">
              <SafeHavenBanner
                haven={activeSafeHaven.haven}
                distanceMeters={activeSafeHaven.distanceMeters}
                durationMinutes={activeSafeHaven.durationMinutes}
                isCalculatingRoute={activeSafeHaven.isCalculating}
                onCancel={handleCancelHaven}
              />
            </div>
          )}
        </AnimatePresence>

        {/* GPS Recenter Floating Action Button */}
        <div 
          className="fixed md:absolute z-[1000] transition-all duration-300 pointer-events-auto"
          style={{ 
            right: 'calc(0.75rem + env(safe-area-inset-right, 0px))',
            bottom: activeSafeHaven
              ? 'calc(var(--bottom-sheet-height, 186px) + 14px + env(safe-area-inset-bottom, 0px))'
              : 'calc(var(--bottom-sheet-height, 186px) + 76px + env(safe-area-inset-bottom, 0px))' 
          }}
        >
          <button
            onClick={handleRecenterGps}
            className={`w-12 h-12 min-w-[44px] min-h-[44px] rounded-full shadow-2xl border flex items-center justify-center transition-all active:scale-90 relative ${
              userLocation 
                ? 'bg-slate-900/95 text-blue-400 hover:text-blue-300 border-blue-500/70 hover:border-blue-400 shadow-[0_0_15px_rgba(37,99,235,0.4)]'
                : 'bg-slate-900/95 text-slate-400 hover:text-white border-slate-700 hover:border-slate-500'
            }`}
            title="Zaměřit mou polohu (GPS)"
            aria-label="Zaměřit mou polohu"
          >
            <svg 
              className="w-6 h-6" 
              viewBox="0 0 24 24" 
              fill="none" 
              stroke="currentColor" 
              strokeWidth="2.2"
            >
              <circle cx="12" cy="12" r="7" />
              <circle cx="12" cy="12" r="2.5" fill="currentColor" />
              <path strokeLinecap="round" d="M12 2v3m0 14v3M2 12h3m14 0h3" />
            </svg>
            {userLocation && (
              <span className="absolute top-1.5 right-1.5 flex h-2.5 w-2.5">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-blue-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-blue-500"></span>
              </span>
            )}
          </button>
        </div>

        {/* Safe Haven FAB Button — během aktivního SOS režimu skryto, zůstává jediné „✕ Ukončit nouzi“ v horní kartě */}
        {!activeSafeHaven && (
          <div 
            className="fixed md:absolute z-[1000] transition-all duration-300 pointer-events-auto"
            style={{ 
              right: 'calc(0.75rem + env(safe-area-inset-right, 0px))',
              bottom: 'calc(var(--bottom-sheet-height, 186px) + 12px + env(safe-area-inset-bottom, 0px))' 
            }}
          >
            <SafeHavenButton
              currentLocation={userLocation ?? startPoint ?? simulatedLocation}
              onNavigateToHaven={handleNavigateToHaven}
              activeHaven={null}
              onCancelHaven={handleCancelHaven}
              extraHavens={safeHavens}
            />
          </div>
        )}

        {/* Modální okna a bannery detekovaných anomálií */}
        <MotionAnomalyModals
          fallCountdown={motionAnomaly.fallCountdown}
          onDismissFall={motionAnomaly.dismissFall}
          heightenedVigilance={motionAnomaly.heightenedVigilance}
          currentSpeedKmh={motionAnomaly.currentSpeedKmh}
          isStuckInDark={motionAnomaly.isStuckInDark}
          stuckDurationSeconds={motionAnomaly.stuckDurationSeconds}
          onDismissStuck={motionAnomaly.dismissStuck}
          deviationWarning={geofence.warningActive}
          deviationDistance={geofence.distanceMeters}
          deviationSeconds={geofence.deviationSeconds}
          onResetDeviation={geofence.resetGeofence}
        />

        {/* ÚVODNÍ MODAL VÝBĚRU REŽIMŮ (HLAVNÍ MENU) */}
        <AnimatePresence>
          {showModeSelectionModal && (
            <motion.div 
              initial={{ opacity: 0 }} 
              animate={{ opacity: 1 }} 
              exit={{ opacity: 0 }}
              className="fixed inset-0 z-[10001] bg-slate-950/95 flex items-center justify-center p-4 overflow-y-auto"
            >
              <div className="relative w-full max-w-lg my-auto">
                <button
                  onClick={() => setShowModeSelectionModal(false)}
                  className="absolute top-4 right-4 z-50 text-slate-400 hover:text-white px-3 py-1.5 rounded-lg bg-slate-800/80 border border-slate-700 text-xs font-bold"
                >
                  ✕ Zavřít
                </button>
                <ModeSelectionModal
                  onSelectMode={(mode) => {
                    setShowModeSelectionModal(false);
                    if (mode === 'child') {
                      onBackToMenu?.();
                    } else {
                      handleSelectProfiles([mode]);
                    }
                  }}
                  onSelectProfiles={(profiles) => {
                    handleSelectProfiles(profiles);
                  }}
                />
              </div>
            </motion.div>
          )}
        </AnimatePresence>
        {/* Správa očekávání u PWA na pozadí (pouze na desktopu, aby na mobilu neblokovala mapu) */}
        {showPwaTip && (
          <div 
            className="hidden md:flex fixed md:bottom-5 md:left-6 md:right-auto md:max-w-md z-[1000] bg-slate-900/95 border border-slate-700/80 rounded-2xl p-3.5 shadow-2xl text-xs text-slate-300 leading-relaxed items-start gap-2.5 pointer-events-auto animate-fadeIn"
          >
            <span className="text-base shrink-0">💡</span>
            <div className="flex-1 min-w-0">
              <span className="font-bold text-white">Tip pro spolehlivý dohled:</span> Webové prohlížeče na mobilu mohou při zamčené obrazovce omezit přenos GPS. Pro nepřetržitý dohled doporučujeme nechat aplikaci otevřenou na popředí. Pro sledování se zhasnutým displejem v kapse připravujeme nativní verzi pro App Store a Google Play.
            </div>
            <button
              onClick={() => {
                setShowPwaTip(false);
                if (typeof window !== 'undefined') {
                  localStorage.setItem('safepath_pwa_tip_dismissed', 'true');
                }
              }}
              className="text-slate-400 hover:text-white p-1 rounded transition-colors text-xs shrink-0 min-w-[28px] min-h-[28px] flex items-center justify-center"
              title="Zavřít tip"
              aria-label="Zavřít tip"
            >
              ✕
            </button>
          </div>
        )}

        {/* Návod na odblokování geolokace GPS */}
        <GeolocationPermissionModal
          isOpen={showPermissionModal}
          onClose={() => setShowPermissionModal(false)}
          onRetry={handleRetryLocation}
          isRetrying={isRetryingLocation}
        />

        {/* Krizový SafePass Modal pro rodiče (zobrazení / tisk / stažení) */}
        {isSafePassModalOpen && (
          <SafePassModal
            childCode={pairedChildCode || (typeof window !== 'undefined' ? localStorage.getItem('safepath_paired_child_code') : null) || 'SAFE-PASS-DEMO'}
            onClose={() => setIsSafePassModalOpen(false)}
          />
        )}

        {/* 3krokový úvodní průvodce aplikací */}
        <OnboardingModal
          isOpen={isOnboardingOpen}
          onClose={() => setIsOnboardingOpen(false)}
        />
      </div>
    </div>
  );
}


