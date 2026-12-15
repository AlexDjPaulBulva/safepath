import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence } from 'framer-motion';
import { Map, MapErrorBoundary, MapErrorFallback } from './Map';
import { SafeHavenButton, SafeHavenBanner } from './SafeHavenButton';
import { ParentPinModal } from './ParentPinModal';
import { SafeHavenPOI } from '../data/safe-havens-poi';
import { fetchOSRMRoute, RouteResult } from '../lib/routing';
import { calculateTransitRoute, TransitRouteResult } from '../lib/transitRouting';
import { fetchOSMCameras, OSMSurveillanceFeature } from '../lib/osm-surveillance-harvester';
import { fetchOSMSafeHavens, OpenDataService, SafeHavenFeature } from '../lib/opendata';
import { getLocalStreetOrPlace, reverseGeocode } from '../lib/geocoding';
import { computeEmergencySosRoute, ActiveSosRouteState } from '../lib/sosRouting';
import { SyncEngine } from '../lib/sync-engine';
import { SAFEPATH_GEOLOCATION_OPTIONS, shouldAcceptGpsSample } from '../lib/geolocation';
import {
  buildChildNavigationSteps,
  ChildRouteUrlParams
} from '../lib/childNavigation';

interface ChildNavigationViewProps {
  routeParams: ChildRouteUrlParams | null;
  onReturnToParent: () => void;
}

const CHILD_NAV_MAP_LAYERS = {
  cameras: true,
  lights: true,
  havens: true,
  incidents: true,
  zones: false,
  localDataOnly: true
};

export function ChildNavigationView({
  routeParams,
  onReturnToParent
}: ChildNavigationViewProps) {
  const [travelMode, setTravelMode] = useState<'walk' | 'transit'>(routeParams?.transport || 'transit');
  const [routeA, setRouteA] = useState<RouteResult | null>(null);
  const [transitRoute, setTransitRoute] = useState<TransitRouteResult | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [routeError, setRouteError] = useState<string | null>(null);
  const [routeRetryNonce, setRouteRetryNonce] = useState<number>(0);
  const [activeStepIndex, setActiveStepIndex] = useState<number>(0);
  const [arrivedConfirmed, setArrivedConfirmed] = useState<boolean>(false);
  const [isPinModalOpen, setIsPinModalOpen] = useState<boolean>(false);
  const [isWeakGps, setIsWeakGps] = useState<boolean>(false);
  const hasAccurateGpsRef = useRef<boolean>(false);

  const [safetyNodes, setSafetyNodes] = useState<any[]>([]);
  const [osmCameras, setOsmCameras] = useState<OSMSurveillanceFeature[]>([]);
  const [safeHavens, setSafeHavens] = useState<SafeHavenFeature[]>([]);

  const [userLocation, setUserLocation] = useState<{
    lat: number;
    lng: number;
    accuracy: number;
    heading?: number | null;
    speed?: number | null;
  } | null>(null);

  const [activeSafeHaven, setActiveSafeHaven] = useState<ActiveSosRouteState | null>(null);
  const sosAbortRef = useRef<AbortController | null>(null);

  const fallbackFrom = useMemo(() => ({
    lat: routeParams?.fromLat ?? 50.0650,
    lng: routeParams?.fromLng ?? 14.4300
  }), [routeParams]);

  const fallbackTo = useMemo(() => ({
    lat: routeParams?.toLat ?? 50.0820,
    lng: routeParams?.toLng ?? 14.4450
  }), [routeParams]);

  const [startPoint, setStartPoint] = useState<{ lat: number; lng: number; name: string }>({
    lat: fallbackFrom.lat,
    lng: fallbackFrom.lng,
    name: routeParams?.fromName || getLocalStreetOrPlace(fallbackFrom.lat, fallbackFrom.lng) || 'Start'
  });

  const [endPoint, setEndPoint] = useState<{ lat: number; lng: number; name: string }>({
    lat: fallbackTo.lat,
    lng: fallbackTo.lng,
    name: routeParams?.toName || getLocalStreetOrPlace(fallbackTo.lat, fallbackTo.lng) || 'Cíl'
  });

  // Synchronizace URL parametrů při příchodu
  useEffect(() => {
    if (!routeParams) return;
    setTravelMode(routeParams.transport || 'transit');
    setStartPoint({
      lat: routeParams.fromLat,
      lng: routeParams.fromLng,
      name: routeParams.fromName || getLocalStreetOrPlace(routeParams.fromLat, routeParams.fromLng) || 'Start'
    });
    setEndPoint({
      lat: routeParams.toLat,
      lng: routeParams.toLng,
      name: routeParams.toName || getLocalStreetOrPlace(routeParams.toLat, routeParams.toLng) || 'Cíl'
    });
    setActiveStepIndex(0);
    setArrivedConfirmed(false);
  }, [routeParams]);

  // Nastavení výšky spodního doku pro čisté umístění mapových prvků nad panelem (i při rozvržení < 420 px)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const syncDockHeight = () => {
      const h = window.innerWidth < 420 ? '168px' : '118px';
      document.documentElement.style.setProperty('--bottom-sheet-height', h);
    };
    syncDockHeight();
    window.addEventListener('resize', syncDockHeight);
    return () => {
      window.removeEventListener('resize', syncDockHeight);
      document.documentElement.style.setProperty('--bottom-sheet-height', '0px');
    };
  }, []);

  // Načtení bezpečnostních dat (kamery, lampy, Safe Havens) v pozadí
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const service = new OpenDataService();
        const bbox = { minLat: 50.00, maxLat: 50.15, minLng: 14.30, maxLng: 14.50 };
        const [data, cameras, havens] = await Promise.all([
          service.getSafetyFeatures(bbox),
          fetchOSMCameras().catch(() => []),
          fetchOSMSafeHavens(bbox).catch(() => [])
        ]);
        if (!active) return;
        setSafetyNodes(data.features.filter((f) => f.type === 'light'));
        setOsmCameras(cameras);
        setSafeHavens(havens);
      } catch (err) {
        console.warn('ChildNavigationView: Nelze načíst doplňková bezpečnostní data:', err);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  // Živá poloha dítěte (neblokuje plánovanou trasu z URL)
  useEffect(() => {
    if (!navigator.geolocation) return;
    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        if (!shouldAcceptGpsSample(pos.coords.accuracy, hasAccurateGpsRef.current)) {
          setIsWeakGps(true);
          return;
        }
        hasAccurateGpsRef.current = true;
        setIsWeakGps(false);
        setUserLocation({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: pos.coords.accuracy || 20,
          heading: typeof pos.coords.heading === 'number' && !isNaN(pos.coords.heading) ? pos.coords.heading : null,
          speed: typeof pos.coords.speed === 'number' && !isNaN(pos.coords.speed) ? pos.coords.speed : null
        });
      },
      (err) => {
        if (err.code !== 1) {
          setIsWeakGps(true);
        }
      },
      SAFEPATH_GEOLOCATION_OPTIONS
    );
    return () => navigator.geolocation.clearWatch(watchId);
  }, []);

  // Doplnění čitelných adres pro Start/Cíl, pokud nebyly v URL
  useEffect(() => {
    const ac = new AbortController();
    if (!routeParams?.fromName) {
      reverseGeocode(startPoint.lat, startPoint.lng, ac.signal)
        .then((name) => {
          if (!ac.signal.aborted && name) {
            setStartPoint((prev) => ({ ...prev, name }));
          }
        })
        .catch(() => undefined);
    }
    if (!routeParams?.toName) {
      reverseGeocode(endPoint.lat, endPoint.lng, ac.signal)
        .then((name) => {
          if (!ac.signal.aborted && name) {
            setEndPoint((prev) => ({ ...prev, name }));
          }
        })
        .catch(() => undefined);
    }
    return () => ac.abort();
  }, [startPoint.lat, startPoint.lng, endPoint.lat, endPoint.lng, routeParams?.fromName, routeParams?.toName]);

  // Výpočet aktivní trasy pro zjednodušené zobrazení
  useEffect(() => {
    const controller = new AbortController();
    setIsLoading(true);
    setRouteError(null);
    const hour = new Date().getHours();

    (async () => {
      try {
        if (travelMode === 'transit') {
          const tRes = await calculateTransitRoute(
            startPoint.lat,
            startPoint.lng,
            endPoint.lat,
            endPoint.lng,
            [],
            hour,
            ['child'],
            'child',
            controller.signal
          );
          if (controller.signal.aborted) return;
          setTransitRoute(tRes);
          if (tRes.isShortWalkFaster && tRes.walkOnlyRoute) {
            setRouteA(tRes.walkOnlyRoute);
          } else {
            const combinedGeom: [number, number][] = [
              ...tRes.walk1Coords,
              ...tRes.transitCoords,
              ...tRes.walk2Coords
            ];
            setRouteA({
              id: 'routeA',
              name: `MHD (${tRes.lineLabel})`,
              description: tRes.summaryLine,
              distance: tRes.totalDistanceKm,
              duration: tRes.totalMinutes,
              cameraCoverage: 90,
              darkSegments: 0,
              riskPoints: 0,
              aiAdvice: tRes.stopsCameraSummary,
              totalDistance: Math.round(tRes.totalDistanceKm * 1000),
              totalDuration: tRes.totalMinutes * 60,
              geometry: combinedGeom,
              segments: [
                { coordinates: tRes.walk1Coords, distance: tRes.walk1Meters, duration: tRes.walk1Minutes * 60, safetyScore: 95 },
                { coordinates: tRes.transitCoords, distance: tRes.rideMeters, duration: tRes.rideMinutes * 60, safetyScore: 95 },
                { coordinates: tRes.walk2Coords, distance: tRes.walk2Meters, duration: tRes.walk2Minutes * 60, safetyScore: 95 }
              ],
              metrics: {
                durationMinutes: tRes.totalMinutes,
                cameraCoveragePercent: 90,
                unlitSegmentsCount: 0,
                uncontrolledCrossingsCount: 0,
                mainRoadPercent: 40,
                overallSafetyScore: 95,
                camerasNearbyCount: tRes.totalCamerasOnStops,
                hasSafeHaven: true,
                parkIntersectionCount: 0,
                riskSpotsCount: 0,
                lightingCoveragePercent: 92,
                collisionIntersectionsCount: 0
              },
              tags: ['[MHD + pěšky]'],
              snappedCrossings: [],
              childSafetyValid: true,
              lightingCoveragePercent: 92,
              collisionIntersectionsCount: 0,
              schoolZonePercent: 0
            });
          }
        } else {
          const walkRes = await fetchOSRMRoute(
            startPoint.lat,
            startPoint.lng,
            endPoint.lat,
            endPoint.lng,
            [],
            hour,
            ['child'],
            'child',
            controller.signal
          );
          if (controller.signal.aborted) return;
          setTransitRoute(null);
          setRouteA(walkRes.routeA);
        }
      } catch (err: any) {
        if (err?.name === 'AbortError' || controller.signal.aborted) return;
        setRouteError('Nepodařilo se načíst trasu. Zkus prosím přepnout na pěší trasu nebo se spoj s rodičem.');
      } finally {
        if (!controller.signal.aborted) {
          setIsLoading(false);
        }
      }
    })();

    return () => controller.abort();
  }, [startPoint.lat, startPoint.lng, endPoint.lat, endPoint.lng, travelMode, routeRetryNonce]);

  const handleNavigateToHaven = useCallback((haven: SafeHavenPOI, directDist: number) => {
    if (sosAbortRef.current) {
      sosAbortRef.current.abort();
    }
    const ac = new AbortController();
    sosAbortRef.current = ac;

    const origin = userLocation
      ? { lat: userLocation.lat, lng: userLocation.lng }
      : { lat: startPoint.lat, lng: startPoint.lng };

    setActiveSafeHaven({
      haven,
      distanceMeters: directDist,
      durationMinutes: Math.max(1, Math.ceil(directDist / 75)),
      coordinates: [[origin.lat, origin.lng], [haven.coords[0], haven.coords[1]]],
      isCalculating: true
    });

    computeEmergencySosRoute({
      originLat: origin.lat,
      originLng: origin.lng,
      haven,
      timeOfDay: new Date().getHours(),
      signal: ac.signal
    })
      .then((res) => {
        if (ac.signal.aborted) return;
        setActiveSafeHaven({
          haven,
          distanceMeters: res.distanceMeters,
          durationMinutes: res.durationMinutes,
          coordinates: res.coordinates,
          isCalculating: false
        });
      })
      .catch((err) => {
        if (err?.name === 'AbortError' || ac.signal.aborted) return;
        setActiveSafeHaven((prev) => (prev ? { ...prev, isCalculating: false } : null));
      });
  }, [userLocation, startPoint.lat, startPoint.lng]);

  const handleCancelHaven = useCallback(() => {
    if (sosAbortRef.current) {
      sosAbortRef.current.abort();
      sosAbortRef.current = null;
    }
    setActiveSafeHaven(null);
  }, []);

  const steps = useMemo(() => buildChildNavigationSteps({
    travelMode,
    routeA,
    transitRoute,
    startName: startPoint.name,
    endName: endPoint.name
  }), [travelMode, routeA, transitRoute, startPoint.name, endPoint.name]);

  const currentStep = steps[Math.min(activeStepIndex, Math.max(0, steps.length - 1))];

  const handleConfirmArrival = () => {
    setArrivedConfirmed(true);
    try {
      SyncEngine.broadcast('SAFE_ARRIVAL', {
        location: [endPoint.lat, endPoint.lng],
        destination: endPoint.name,
        arrivedAt: Date.now()
      });
    } catch {
      // Lokální náhled bez spárování pokračuje normálně
    }
  };

  return (
    <div className="relative h-[100dvh] w-full overflow-hidden bg-slate-950 select-none">
      {/* Mapa přes celou obrazovku */}
      <div id="map" className="fixed inset-0 w-full h-full z-0">
        <MapErrorBoundary fallback={<MapErrorFallback />}>
          <Map
            isChildView={true}
            routeData={routeA}
            routeCoordinates={routeA}
            routeA={routeA}
            travelMode={travelMode}
            transitRoute={travelMode === 'transit' ? transitRoute : null}
            selectedRoute="A"
            startPoint={startPoint}
            endPoint={endPoint}
            userLocation={userLocation}
            safetyNodes={safetyNodes}
            osmCameras={osmCameras}
            safeHavens={safeHavens}
            layers={CHILD_NAV_MAP_LAYERS}
            isSosActive={Boolean(activeSafeHaven)}
            sosRouteCoords={activeSafeHaven?.coordinates ?? null}
            sosTargetHaven={activeSafeHaven?.haven ?? null}
            isRoutingLoading={isLoading}
            routingError={routeError}
          />
        </MapErrorBoundary>
      </div>

      {/* Horní velká přehledná karta s aktuálním jednoduchým krokem (nebo nouzovou kartou SOS) */}
      <div
        className="fixed inset-x-0 top-0 z-[1100] p-3 pointer-events-none flex flex-col items-center gap-2"
        style={{ paddingTop: 'calc(0.75rem + env(safe-area-inset-top, 0px))' }}
      >
        {activeSafeHaven ? (
          <SafeHavenBanner
            haven={activeSafeHaven.haven}
            distanceMeters={activeSafeHaven.distanceMeters}
            durationMinutes={activeSafeHaven.durationMinutes}
            isCalculatingRoute={activeSafeHaven.isCalculating}
            onCancel={handleCancelHaven}
          />
        ) : (
          <div className="w-full max-w-lg bg-slate-900 border-2 border-emerald-500/80 rounded-2xl p-3.5 sm:p-4 shadow-2xl pointer-events-auto">
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <div className="flex items-center gap-1.5">
                <span className="px-2 py-0.5 rounded-full bg-emerald-600 text-white text-[10px] font-black uppercase tracking-wider">
                  🧒 Dětská navigace
                </span>
                {routeA && (
                  <span className="text-xs font-bold text-emerald-300">
                    {routeA.duration} min • {routeA.distance.toFixed(2)} km
                  </span>
                )}
              </div>
              {steps.length > 1 && (
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setActiveStepIndex((i) => Math.max(0, i - 1))}
                    disabled={activeStepIndex === 0}
                    className="w-7 h-7 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-35 text-white text-xs font-bold border border-slate-700 flex items-center justify-center"
                    aria-label="Předchozí krok"
                  >
                    ◀
                  </button>
                  <span className="text-[11px] font-bold text-slate-300 px-1 tabular-nums">
                    {activeStepIndex + 1}/{steps.length}
                  </span>
                  <button
                    type="button"
                    onClick={() => setActiveStepIndex((i) => Math.min(steps.length - 1, i + 1))}
                    disabled={activeStepIndex >= steps.length - 1}
                    className="w-7 h-7 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-35 text-white text-xs font-bold border border-slate-700 flex items-center justify-center"
                    aria-label="Další krok"
                  >
                    ▶
                  </button>
                </div>
              )}
            </div>

            <div className="flex items-start gap-3">
              <div className="w-11 h-11 rounded-2xl bg-slate-800 border border-slate-700 flex items-center justify-center text-2xl shrink-0">
                {currentStep.icon}
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-base sm:text-lg font-extrabold text-white leading-snug">
                  {currentStep.title}
                </div>
                <div className="text-xs text-slate-300 mt-0.5 leading-snug">
                  {currentStep.subtitle}
                </div>
              </div>
            </div>

            {steps.length > 1 && (
              <div className="flex items-center gap-1.5 mt-2.5">
                {steps.map((step, idx) => (
                  <button
                    key={step.id}
                    type="button"
                    onClick={() => setActiveStepIndex(idx)}
                    className={`h-1.5 rounded-full flex-1 transition-all ${
                      idx === activeStepIndex ? 'bg-emerald-400' : 'bg-slate-700 hover:bg-slate-600'
                    }`}
                    aria-label={`Krok ${idx + 1}`}
                  />
                ))}
              </div>
            )}

            {routeError && (
              <div className="mt-2 p-2.5 rounded-lg bg-red-950/90 border border-red-500/70 text-xs text-red-200 font-semibold flex items-center justify-between gap-2">
                <span>{routeError}</span>
                <button
                  type="button"
                  onClick={() => {
                    setRouteError(null);
                    setRouteRetryNonce((n) => n + 1);
                  }}
                  className="px-2.5 py-1 rounded-lg bg-red-600 hover:bg-red-500 text-white text-[11px] font-extrabold border border-red-400 shrink-0"
                >
                  🔄 Zkusit znovu
                </button>
              </div>
            )}
          </div>
        )}

        {isWeakGps && (
          <div className="px-3 py-1 rounded-full bg-amber-950/90 border border-amber-500/60 text-amber-200 text-[11px] font-bold shadow-lg flex items-center gap-1.5 pointer-events-auto">
            <span>📡</span>
            <span>Slabý GPS signál</span>
          </div>
        )}
        <AnimatePresence>{null}</AnimatePresence>
      </div>

      {/* Dolní akční panel pro dítě: velké zelené potvrzení příchodu + SOS + návrat do rodičovského režimu */}
      <div
        className="fixed inset-x-0 bottom-0 z-[1100] p-3 pointer-events-none"
        style={{ paddingBottom: 'calc(0.75rem + env(safe-area-inset-bottom, 0px))' }}
      >
        <div className="max-w-xl mx-auto flex flex-col items-center gap-2 pointer-events-auto">
          {arrivedConfirmed ? (
            <div className="w-full bg-emerald-950 border-2 border-emerald-400 rounded-2xl p-3.5 shadow-2xl flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="text-2xl shrink-0">🎉</span>
                <div className="min-w-0">
                  <div className="text-sm font-extrabold text-emerald-300">
                    Skvělá práce! Příchod do cíle potvrzen ✓
                  </div>
                  <div className="text-xs text-slate-200 truncate">
                    Cíl: {endPoint.name}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setArrivedConfirmed(false)}
                className="px-3 py-1.5 rounded-xl bg-slate-800 border border-slate-600 text-xs font-bold text-slate-200 shrink-0"
              >
                OK
              </button>
            </div>
          ) : (
            <div className="w-full flex flex-col min-[420px]:flex-row items-stretch gap-2">
              <button
                type="button"
                onClick={handleConfirmArrival}
                className="flex-1 min-w-0 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-extrabold py-3 px-3 sm:px-4 rounded-2xl text-sm sm:text-base shadow-2xl border-2 border-emerald-400 flex items-center justify-center gap-1.5 active:scale-[0.98]"
              >
                <span>Jsem bezpečně v cíli ✓</span>
              </button>
              {!activeSafeHaven && (
                <div className="w-full min-[420px]:w-auto shrink-0 flex items-center">
                  <SafeHavenButton
                    className="w-full min-[420px]:w-auto"
                    currentLocation={userLocation ?? startPoint}
                    onNavigateToHaven={handleNavigateToHaven}
                    activeHaven={null}
                    onCancelHaven={handleCancelHaven}
                    extraHavens={safeHavens}
                  />
                </div>
              )}
            </div>
          )}

          <button
            type="button"
            onClick={() => setIsPinModalOpen(true)}
            className="px-3.5 py-1.5 rounded-full bg-slate-900/95 hover:bg-slate-800 border border-slate-700 text-[11px] font-semibold text-slate-300 hover:text-white transition-colors shadow"
          >
            🔐 ← Zpět do rodičovského režimu
          </button>
        </div>
      </div>

      {/* Ochranný rodičovský PIN pro opuštění Dětského režimu */}
      <ParentPinModal
        isOpen={isPinModalOpen}
        onUnlock={() => {
          setIsPinModalOpen(false);
          onReturnToParent();
        }}
        onClose={() => setIsPinModalOpen(false)}
      />
    </div>
  );
}
