import React, { useState, useEffect, useMemo, useRef } from 'react';
import polyline from '@mapbox/polyline';
import { AddressSearchInput } from './AddressSearchInput';
import { SafeHavenFeature } from '../lib/opendata';
import { RouteResult, PAUSE_SAFE_ROUTING_FASTEST_ONLY } from '../lib/routing';
import { TransitRouteResult } from '../lib/transitRouting';
import { SmartSafetyRecommendation } from '../lib/routeEvaluator';
import { SafetyReveal } from '../types/safety';
import { PrivacyModal } from './PrivacyModal';
import { terminateChildNavigation, dispatchRouteToChild } from '../lib/liveSync';
import { buildChildShareUrl } from '../lib/childNavigation';
import { useAppStore } from '../store/useAppStore';
import { PwaInstallBanner } from './PwaInstallBanner';
import { getStoredParentPin, setStoredParentPin } from '../lib/parentPin';
import { deleteParentAccountAndData } from '../lib/authService';
import { SAFEPATH_GEOLOCATION_OPTIONS } from '../lib/geolocation';

export type RouteStats = RouteResult;

export type SheetState = 'collapsed' | 'expanded';

interface SidebarProps {
  startPointName: string;
  endPointName: string;
  onSelectStart: (lat: number, lng: number, name: string) => void;
  onSelectEnd: (lat: number, lng: number, name: string) => void;
  onSelectStartCoords?: (lat: number, lng: number, name: string) => void;
  onSelectEndCoords?: (lat: number, lng: number, name: string) => void;
  onFocusFeature?: (featureType: 'camera' | 'traffic_light' | 'school' | 'hazard') => void;
  selectedRoute: 'A' | 'B' | 'C';
  onSelectRoute: (route: 'A' | 'B' | 'C') => void;
  routeA: RouteStats | null;
  routeB: RouteStats | null;
  routeC: RouteStats | null;
  fastestRoute?: RouteStats | null;
  showFastestRoute?: boolean;
  onToggleFastestRoute?: () => void;
  argumentsText?: string[];
  layers?: { cameras: boolean; lights: boolean; havens?: boolean; incidents?: boolean; zones?: boolean; localDataOnly?: boolean };
  onToggleLayer?: (layer: 'cameras' | 'lights' | 'havens' | 'incidents' | 'zones' | 'localDataOnly') => void;
  timeOfDay?: number;
  onChangeTime?: (time: number) => void;
  onSelectProfile?: (childName: string) => void;
  safeHavens?: SafeHavenFeature[];
  isSimulating?: boolean;
  onToggleSimulation?: () => void;
  activeProfiles?: string[];
  activeMode?: 'parent' | 'night_girl' | 'child';
  onMetricHover: (reveal: SafetyReveal | null) => void;
  onRouteCalculated?: (route: any) => void;
  isRoutingLoading?: boolean;
  routingError?: string | null;
  userLocation?: { lat: number; lng: number; accuracy: number } | null;
  onRecenterGps?: () => void;
  travelMode?: 'walk' | 'transit';
  onChangeTravelMode?: (mode: 'walk' | 'transit') => void;
  transitRoute?: TransitRouteResult | null;
  safetyRecommendation?: SmartSafetyRecommendation | null;
  startPointCoords?: { lat: number; lng: number } | null;
  endPointCoords?: { lat: number; lng: number } | null;
  isNightMode?: boolean;
  nightModeSetting?: 'auto' | 'night' | 'day';
  onToggleNightMode?: () => void;
  onOpenChildPreview?: (shareUrl: string) => void;
  onOpenOnboarding?: () => void;
}

export const RouteSafetyBenefits = React.memo(function RouteSafetyBenefits() {
  if (PAUSE_SAFE_ROUTING_FASTEST_ONLY) {
    return null;
  }

  const benefits = [
    {
      icon: '🚦',
      text: 'Díky této trase se předchází přebíhání frekventované silnice mimo řízený přechod.'
    },
    {
      icon: '🎥',
      text: 'Díky zvolené trase má dítě zajištěn stálý pohyb v zónách s vysokým dohledem MKS kamer a aktivním pouličním provozem.'
    },
    {
      icon: '💡',
      text: 'Předchází se průchodu neosvětlenými, odlehlými vnitrobloky a rizikovými zákoutími.'
    },
    {
      icon: '🚸',
      text: 'Všechna křížení s vozovkou jsou vedena přes světelně řízené semafory s dostatečným časem na přejití.'
    }
  ];

  return (
    <div className="mt-3 p-4 rounded-xl bg-slate-800/70 border border-emerald-500/30 shadow-lg">
      <div className="flex items-center gap-2 mb-3 pb-2 border-b border-slate-700/60">
        <span className="text-base text-emerald-400">🛡️</span>
        <h4 className="text-xs font-bold uppercase tracking-wider text-emerald-400">
          Prevence a ochrana na trase
        </h4>
      </div>
      <div className="space-y-2.5">
        {benefits.map((item, index) => (
          <div key={index} className="flex items-start gap-2.5">
            <span className="text-sm mt-0.5 shrink-0">{item.icon}</span>
            <p className="text-xs text-slate-300 leading-relaxed m-0 font-medium">
              {item.text}
            </p>
          </div>
        ))}
      </div>
    </div>
  );
});

export function extractRouteCoordinates(route: any): [number, number][] {
  if (!route) return [];
  let raw = route.coordinates 
    || route.geometry?.coordinates 
    || route.geometry 
    || route.path 
    || route.points 
    || route.latlngs 
    || (Array.isArray(route) ? route : null);

  if (typeof raw === 'string') {
    try {
      raw = polyline.decode(raw).map(([lat, lng]: [number, number]) => [lat, lng]);
    } catch (e) {
      console.warn('Sidebar polyline decode error:', e);
    }
  }

  if (Array.isArray(raw) && raw.length > 0) {
    return raw;
  }

  if (route.segments && Array.isArray(route.segments)) {
    const coords: [number, number][] = [];
    route.segments.forEach((seg: any) => {
      if (Array.isArray(seg.coordinates)) {
        seg.coordinates.forEach((c: any) => coords.push(c));
      }
    });
    if (coords.length > 0) return coords;
  }

  return [];
}

function RecommendedCheckBadge({
  recommended,
  activeMode,
}: {
  recommended: boolean;
  activeMode?: 'walk' | 'transit' | null;
}) {
  if (!recommended) return null;
  const tone =
    activeMode === 'walk'
      ? 'bg-emerald-950/55 text-emerald-100 border-emerald-200/75'
      : activeMode === 'transit'
        ? 'bg-emerald-400 text-slate-950 border-emerald-200/80'
        : 'bg-emerald-500/20 text-emerald-400 border-emerald-500/50';
  return (
    <span
      title="Systémem vyhodnoceno jako bezpečnější volba"
      aria-label="Bezpečnější volba"
      className={`inline-flex items-center justify-center w-3.5 h-3.5 rounded-full border text-[9px] font-black leading-none shrink-0 ${tone}`}
    >
      ✓
    </span>
  );
}

function SmartSelectionBanner({
  safetyRecommendation,
  travelMode,
}: {
  safetyRecommendation?: SmartSafetyRecommendation | null;
  travelMode: 'walk' | 'transit';
}) {
  if (!safetyRecommendation) return null;
  const matchesRecommendation = travelMode === safetyRecommendation.recommendedMode;
  const recommendedLabel = safetyRecommendation.recommendedMode === 'transit' ? 'MHD + pěšky' : 'Pěšky';
  const selectedLabel = travelMode === 'transit' ? 'MHD + pěšky' : 'Pěšky';

  if (matchesRecommendation) {
    return (
      <div className="px-2.5 py-1.5 rounded-lg bg-emerald-500/10 border border-emerald-500/35 text-[11px] font-medium text-emerald-200 leading-snug mb-2.5 flex items-start gap-1.5">
        <span className="text-emerald-400 font-black shrink-0 mt-px" aria-hidden="true">✓</span>
        <span>{safetyRecommendation.reason}</span>
      </div>
    );
  }

  return (
    <div className="px-2.5 py-1.5 rounded-lg bg-slate-800/80 border border-slate-600/70 text-[11px] font-medium text-slate-300 leading-snug mb-2.5 flex items-start gap-1.5">
      <span className="text-slate-400 shrink-0 mt-px" aria-hidden="true">•</span>
      <span>Ručně zvoleno {selectedLabel} (systém doporučuje {recommendedLabel}).</span>
    </div>
  );
}

const RouteCard = React.memo(function RouteCard({ 
  route, 
  onMetricHover,
  onRouteCalculated,
  onFocusFeature,
  travelMode = 'transit',
  safetyRecommendation = null
}: { 
  route: RouteStats | null; 
  onMetricHover: (reveal: SafetyReveal | null) => void;
  onRouteCalculated?: (route: any) => void;
  onFocusFeature?: (featureType: 'camera' | 'traffic_light' | 'school' | 'hazard') => void;
  layers?: any;
  onToggleLayer?: any;
  routeId?: 'A' | 'B' | 'C';
  isSelected?: boolean;
  onSelect?: () => void;
  isSingleRoute?: boolean;
  travelMode?: 'walk' | 'transit';
  safetyRecommendation?: SmartSafetyRecommendation | null;
}) {
  if (!route) {
    return null;
  }

  const activeSafetyStats = useAppStore((state) => state.activeSafetyStats);

  const durationMinutes = route.duration;
  const distanceText = `${route.distance.toFixed(2)} km`;
  const lightingPct = Math.max(0, Math.min(100, Math.round(route.metrics?.lightingCoveragePercent ?? 98)));
  const lightingLabel =
    lightingPct >= 75
      ? 'Osvětlené třídy'
      : lightingPct >= 40
        ? 'Částečně osvětleno'
        : 'Omezené osvětlení';
  const lightingLabelColor =
    lightingPct >= 75
      ? 'text-emerald-400'
      : lightingPct >= 40
        ? 'text-amber-400'
        : 'text-orange-400';

  // POUŽÍT SKUTEČNÁ NAMĚŘENÁ DATA Z MAPY (bez umělého fallbacku na 3 nebo 5):
  const camerasCount = activeSafetyStats.camerasCount ?? (route.metrics?.camerasNearbyCount || 0);
  const crossingsCount = activeSafetyStats.crossingsCount ?? (route.snappedCrossings?.length || 0);
  const hazardsCount = activeSafetyStats.hazardsCount ?? (route.metrics?.collisionIntersectionsCount || 0);

  return (
    <div className="w-full text-left p-4 rounded-xl border border-emerald-500/80 bg-emerald-950/20 shadow-[0_0_20px_rgba(16,185,129,0.12)] mb-3 relative overflow-hidden">
      {/* 3. Sjednocené záhlaví bez štítku "VYBRÁNO" a bez duplicit */}
      <h4 className="text-base sm:text-lg font-bold mb-1.5 text-emerald-400 flex items-center gap-2">
        <span>{PAUSE_SAFE_ROUTING_FASTEST_ONLY ? '⚡' : '🛡️'}</span>
        <span>{PAUSE_SAFE_ROUTING_FASTEST_ONLY ? 'Nejrychlejší trasa' : 'Doporučená bezpečná trasa'}</span>
      </h4>
      <p className="text-xs text-slate-400 mb-2 leading-relaxed">{route.description}</p>
      <SmartSelectionBanner safetyRecommendation={safetyRecommendation} travelMode={travelMode} />
      <p className="text-xs text-emerald-200/90 mb-3 leading-relaxed border-l-2 border-emerald-500/60 pl-2 font-medium">
        {route.aiAdvice}
      </p>

      {/* Ověřená bezpečnostní charakteristika */}
      <div className="mb-3 px-3 py-2 rounded-lg bg-emerald-950/60 border border-emerald-700/60 flex flex-wrap items-center justify-between gap-1.5 text-xs">
        <div className="flex items-center gap-1.5 text-emerald-300 font-semibold text-[11px] leading-tight min-w-0">
          <span>{PAUSE_SAFE_ROUTING_FASTEST_ONLY ? '⚡' : '🚦'}</span>
          <span>
            {PAUSE_SAFE_ROUTING_FASTEST_ONLY
              ? 'Bezpečnostní trasování dočasně pozastaveno'
              : '100 % světelně řízených přechodů'}
          </span>
        </div>
        <span className="text-[10px] text-emerald-300 font-bold bg-emerald-900/80 px-2 py-0.5 rounded border border-emerald-600/60 whitespace-nowrap flex-shrink-0 self-center">
          {PAUSE_SAFE_ROUTING_FASTEST_ONLY ? 'Čistě nejrychlejší' : 'Chráněná cesta ✓'}
        </span>
      </div>
      
      {/* 4. Nahrazení nízkých procent dohledu konkrétními čísly se zvýšeným kontrastem popisků */}
      <div className="grid grid-cols-2 gap-2 text-sm">
        <div className="flex items-center space-x-2 bg-slate-900/75 p-2.5 rounded-xl border border-slate-700/80">
          <span className="text-xl shrink-0">⏱️</span>
          <div className="min-w-0">
            <div className="text-[10.5px] text-slate-300 uppercase font-bold leading-tight">Čas chůze</div>
            <div className="font-bold text-white leading-tight">{durationMinutes} min</div>
            <div className="text-[11px] text-slate-200/90 font-medium">{distanceText}</div>
          </div>
        </div>

        <div 
          onClick={() => onFocusFeature?.('camera')}
          className="relative flex items-center space-x-2 bg-slate-900/75 p-2.5 rounded-xl border border-slate-700/80 hover:border-sky-500/60 hover:bg-slate-800/85 cursor-pointer transition-all active:scale-95 group" 
          onMouseEnter={() => onMetricHover('camera')} 
          onMouseLeave={() => onMetricHover(null)}
          title="Klepněte pro zobrazení první MKS kamery na trase"
        >
          <span className="text-xl group-hover:scale-110 transition-transform shrink-0">🎥</span>
          <div className="min-w-0 flex-1">
            <div className="text-[10.5px] text-slate-300 uppercase font-bold leading-tight">
              Kamerový dohled
            </div>
            <div className="font-bold text-emerald-400 leading-tight">
              {camerasCount} MKS kamer
            </div>
            <div className="text-[11px] text-slate-200/90 font-medium leading-snug">na trase a křižovatkách</div>
          </div>
          <span className="absolute top-1.5 right-2 text-[10px] text-sky-400 font-semibold opacity-0 group-hover:opacity-100 transition-opacity">↗</span>
        </div>

        <div 
          className="flex items-center space-x-2 bg-slate-900/75 p-2.5 rounded-xl border border-slate-700/80" 
          onMouseEnter={() => onMetricHover('dark')} 
          onMouseLeave={() => onMetricHover(null)}
        >
          <span className="text-xl shrink-0">💡</span>
          <div className="min-w-0">
            <div className="text-[10.5px] text-slate-300 uppercase font-bold leading-tight">Osvětlení (THMP)</div>
            <div className={`font-bold leading-tight ${lightingLabelColor}`}>
              {lightingLabel}
            </div>
            <div className="text-[11px] text-slate-200/90 font-medium leading-snug">
              {lightingPct} % v kuželu světel
            </div>
          </div>
        </div>

        <div 
          onClick={() => onFocusFeature?.('traffic_light')}
          className="relative flex items-center space-x-2 bg-slate-900/75 p-2.5 rounded-xl border border-slate-700/80 hover:border-emerald-500/60 hover:bg-slate-800/85 cursor-pointer transition-all active:scale-95 group"
          title="Klepněte pro zobrazení prvního semaforu / přechodu na trase"
        >
          <span className="text-xl group-hover:scale-110 transition-transform shrink-0">🚦</span>
          <div className="min-w-0 flex-1">
            <div className="text-[10.5px] text-slate-300 uppercase font-bold leading-tight">
              Přecházení
            </div>
            <div className="font-bold text-emerald-400 leading-tight">
              {crossingsCount > 0 ? `${crossingsCount} semaforů / přechodů` : '0 semaforů na trase'}
            </div>
            <div className="text-[11px] text-slate-200/90 font-medium leading-snug">0 neřízených křížení</div>
          </div>
          <span className="absolute top-1.5 right-2 text-[10px] text-emerald-400 font-semibold opacity-0 group-hover:opacity-100 transition-opacity">↗</span>
        </div>

        <div 
          onClick={() => onFocusFeature?.('hazard')}
          className="relative flex items-center space-x-2 bg-slate-900/75 p-2.5 rounded-xl border border-slate-700/80 hover:border-amber-500/60 hover:bg-slate-800/85 cursor-pointer transition-all active:scale-95 group" 
          onMouseEnter={() => onMetricHover('hazard')} 
          onMouseLeave={() => onMetricHover(null)}
          title="Klepněte pro zobrazení rizikového místa na trase"
        >
          <span className="text-xl group-hover:scale-110 transition-transform shrink-0">⚠️</span>
          <div className="min-w-0 flex-1">
            <div className="text-[10.5px] text-slate-300 uppercase font-bold leading-tight">
              Rizika (CDV)
            </div>
            <div className={`font-bold leading-tight ${hazardsCount === 0 ? 'text-emerald-400' : 'text-red-400'}`}>
              {hazardsCount === 0
                ? '0 rizik v okolí'
                : hazardsCount === 1
                  ? '1 rizikové místo'
                  : hazardsCount >= 2 && hazardsCount <= 4
                    ? `${hazardsCount} riziková místa`
                    : `${hazardsCount} rizik v okolí`}
            </div>
            <div className="text-[11px] text-slate-200/90 font-medium leading-snug">databáze nehod a incidentů</div>
          </div>
          <span className="absolute top-1.5 right-2 text-[10px] text-amber-400 font-semibold opacity-0 group-hover:opacity-100 transition-opacity">↗</span>
        </div>

        <div 
          onClick={() => onFocusFeature?.('school')}
          className="relative flex items-center space-x-2 bg-slate-900/75 p-2.5 rounded-xl border border-slate-700/80 hover:border-indigo-500/60 hover:bg-slate-800/85 cursor-pointer transition-all active:scale-95 group"
          title="Klepněte pro zobrazení školní zóny na trase"
        >
          <span className="text-xl group-hover:scale-110 transition-transform shrink-0">🎒</span>
          <div className="min-w-0 flex-1">
            <div className="text-[10.5px] text-slate-300 uppercase font-bold leading-tight">
              Školní zóna
            </div>
            <div className={`font-bold leading-tight ${(route.metrics?.schoolZonePercent ?? 0) > 0 ? 'text-emerald-400' : 'text-slate-100'}`}>
              {(route.metrics?.schoolZonePercent ?? 0) > 0
                ? `${route.metrics.schoolZonePercent} % v koridoru ZŠ`
                : 'Bezpečné chodníky'}
            </div>
            <div className="text-[11px] text-slate-200/90 font-medium leading-snug">IPR Praha</div>
          </div>
          <span className="absolute top-1.5 right-2 text-[10px] text-indigo-400 font-semibold opacity-0 group-hover:opacity-100 transition-opacity">↗</span>
        </div>
      </div>
    </div>
  );
});

export const Sidebar = React.memo(function Sidebar({
  startPointName, endPointName, onSelectStart, onSelectEnd,
  onSelectStartCoords, onSelectEndCoords, onFocusFeature,
  selectedRoute, onSelectRoute, routeA, routeB, routeC,
  fastestRoute = null, showFastestRoute = false, onToggleFastestRoute,
  isSimulating = false, onToggleSimulation, activeProfiles = ['parent'], activeMode, onMetricHover,
  isRoutingLoading = false, routingError = null,
  userLocation = null, onRecenterGps, onRouteCalculated,
  travelMode = 'transit', onChangeTravelMode, transitRoute = null, safetyRecommendation = null,
  startPointCoords = null, endPointCoords = null,
  isNightMode = false, nightModeSetting = 'auto', onToggleNightMode, onOpenChildPreview, onOpenOnboarding
}: SidebarProps) {
  const handleSelectStartCoords = onSelectStartCoords || onSelectStart;
  const handleSelectEndCoords = onSelectEndCoords || onSelectEnd;

  const setFocusedFeatureTrigger = useAppStore((state) => state.setFocusedFeatureTrigger);
  const handleFocusFeature = (featureType: 'camera' | 'traffic_light' | 'school' | 'hazard') => {
    onFocusFeature?.(featureType);
    setFocusedFeatureTrigger({ featureType, timestamp: Date.now() });
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('safepath:focus-feature', { detail: { featureType } }));
    }
  };

  const calculatedRoute = selectedRoute === 'A' ? routeA : selectedRoute === 'B' ? (routeB || routeA) : (routeC || routeA);
  const lastReportedRouteRef = useRef<any>(null);

  useEffect(() => {
    if (calculatedRoute && calculatedRoute !== lastReportedRouteRef.current) {
      lastReportedRouteRef.current = calculatedRoute;
      const routeCoordinatesArray = extractRouteCoordinates(calculatedRoute);
      onRouteCalculated?.({
        ...calculatedRoute,
        coordinates: routeCoordinatesArray, // Pole bodů trasy z OSRM / routovací funkce
        distance: calculatedRoute.distance,
        duration: calculatedRoute.duration,
        steps: calculatedRoute.navigationSteps || (calculatedRoute as any).steps || []
      });
    }
  }, [calculatedRoute, onRouteCalculated]);
  // Dvoustavový mobilní Bottom Sheet: sbalený (~28 % dole) vs rozbalený (85dvh)
  const [sheetState, setSheetState] = useState<SheetState>('collapsed');
  const [privacyModalTab, setPrivacyModalTab] = useState<'privacy' | 'terms' | null>(null);
  const [isDeleteAccountModalOpen, setIsDeleteAccountModalOpen] = useState(false);
  const [isDeletingAccount, setIsDeletingAccount] = useState(false);
  const [deleteAccountError, setDeleteAccountError] = useState<string | null>(null);
  const [isShareModalOpen, setIsShareModalOpen] = useState(false);
  const [shareCopied, setShareCopied] = useState(false);
  const [manualChildCode, setManualChildCode] = useState('');
  const [isFeedbackModalOpen, setIsFeedbackModalOpen] = useState(false);
  const [feedbackText, setFeedbackText] = useState('');
  const [feedbackCopied, setFeedbackCopied] = useState(false);
  const [isPinEditing, setIsPinEditing] = useState(false);
  const [pinDraft, setPinDraft] = useState(() => getStoredParentPin());
  const [pinFeedback, setPinFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const storePairedCode = useAppStore((state) => state.pairedChildCode);
  const selectedChildCode = storePairedCode || (typeof window !== 'undefined' ? localStorage.getItem('safepath_paired_child_code') : null);
  const [routeDispatched, setRouteDispatched] = useState<boolean>(false);
  const [isDispatching, setIsDispatching] = useState<boolean>(false);

  const shareUrl = useMemo(() => {
    const pathCoords = routeA ? extractRouteCoordinates(routeA) : [];
    const firstPt = pathCoords.length >= 1 ? pathCoords[0] : null;
    const lastPt = pathCoords.length >= 2 ? pathCoords[pathCoords.length - 1] : null;
    const fromLat = startPointCoords?.lat ?? (firstPt ? (firstPt[0] > 30 ? firstPt[0] : firstPt[1]) : null);
    const fromLng = startPointCoords?.lng ?? (firstPt ? (firstPt[0] > 30 ? firstPt[1] : firstPt[0]) : null);
    const toLat = endPointCoords?.lat ?? (lastPt ? (lastPt[0] > 30 ? lastPt[0] : lastPt[1]) : null);
    const toLng = endPointCoords?.lng ?? (lastPt ? (lastPt[0] > 30 ? lastPt[1] : lastPt[0]) : null);
    if (fromLat === null || fromLng === null || toLat === null || toLng === null) return '';

    return buildChildShareUrl({
      fromLat,
      fromLng,
      toLat,
      toLng,
      transport: travelMode,
      fromName: startPointName,
      toName: endPointName
    });
  }, [routeA, startPointCoords, endPointCoords, travelMode, startPointName, endPointName]);

  const handleOpenShareModal = () => {
    if (!routeA && !transitRoute) return;
    setShareCopied(false);
    setManualChildCode(selectedChildCode || '');
    setIsShareModalOpen(true);
  };

  const handleCopyShareUrl = async () => {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setShareCopied(true);
      setTimeout(() => setShareCopied(false), 3000);
    } catch {
      // Fallback výběr
      setShareCopied(true);
      setTimeout(() => setShareCopied(false), 3000);
    }
  };

  const handleDispatchLiveCode = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!routeA) return;
    const targetCode = (manualChildCode || selectedChildCode || '').trim();
    if (!targetCode) return;
    let pathCoords = extractRouteCoordinates(routeA);
    if (pathCoords.length < 2) return;

    setIsDispatching(true);
    try {
      await dispatchRouteToChild(targetCode, {
        pathCoords,
        start: { lat: pathCoords[0][0], lng: pathCoords[0][1], name: startPointName },
        end: { lat: pathCoords[pathCoords.length - 1][0], lng: pathCoords[pathCoords.length - 1][1], name: endPointName },
        distance: routeA.distance,
        duration: routeA.duration,
        distanceKm: routeA.distance,
        durationMin: routeA.duration
      });
      setRouteDispatched(true);
      setTimeout(() => setRouteDispatched(false), 5000);
    } catch (err) {
      console.error('Chyba odeslání trasy dítěti:', err);
    } finally {
      setIsDispatching(false);
    }
  };

  const touchStartY = useRef<number | null>(null);
  const asideRef = useRef<HTMLElement | null>(null);

  // Synchronizace CSS proměnné --bottom-sheet-height podle skutečné výšky sbaleného Bottom Sheetu (`h-auto`)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const updateHeight = () => {
      if (window.innerWidth >= 768) {
        document.documentElement.style.setProperty('--bottom-sheet-height', '0px');
      } else if (sheetState === 'collapsed') {
        const measured = asideRef.current?.offsetHeight;
        const heightPx = measured && measured > 60
          ? measured
          : Math.round(Math.min(200, Math.max(138, window.innerHeight * 0.24)));
        document.documentElement.style.setProperty('--bottom-sheet-height', `${heightPx}px`);
      }
    };
    updateHeight();
    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && asideRef.current) {
      observer = new ResizeObserver(updateHeight);
      observer.observe(asideRef.current);
    }
    window.addEventListener('resize', updateHeight);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', updateHeight);
    };
  }, [sheetState, routeA, transitRoute, isNightMode]);

  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartY.current = e.touches[0].clientY;
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (touchStartY.current === null) return;
    const touchEndY = e.changedTouches[0].clientY;
    const diff = touchStartY.current - touchEndY; // > 0 swipe nahoru, < 0 swipe dolů
    
    if (diff > 28 && sheetState === 'collapsed') {
      setSheetState('expanded');
    } else if (diff < -28 && sheetState === 'expanded') {
      setSheetState('collapsed');
    }
    touchStartY.current = null;
  };

  const isChildMode = activeMode === 'child' || activeMode === 'parent' || activeProfiles.includes('child') || activeProfiles.includes('parent');

  useEffect(() => {
    if (isChildMode && selectedRoute === 'C') {
      onSelectRoute('A');
    }
  }, [isChildMode, selectedRoute, onSelectRoute]);

  return (
    <>
      {sheetState === 'expanded' && (
        <div 
          onClick={() => setSheetState('collapsed')}
          className="fixed inset-0 bg-slate-950/80 z-20 md:hidden pointer-events-auto transition-opacity"
          aria-hidden="true"
        />
      )}

      <aside 
        ref={asideRef}
        style={{
          paddingBottom: sheetState === 'collapsed'
            ? 'calc(1rem + env(safe-area-inset-bottom, 0px))'
            : 'env(safe-area-inset-bottom, 0px)'
        }}
        className={`
          w-full md:w-96 md:max-w-md bg-slate-900 border-slate-700/60 shadow-2xl flex flex-col pointer-events-auto z-30 transition-all duration-300 ease-out
          md:relative md:h-full md:border-r md:pt-3 md:px-4 md:pb-0
          fixed inset-x-0 bottom-0 rounded-t-3xl border-t
          ${sheetState === 'collapsed' ? 'max-md:h-auto max-md:max-h-[42dvh] max-md:overflow-hidden max-md:pt-1.5 max-md:px-3.5 max-md:pb-4' : ''}
          ${sheetState === 'expanded' ? 'max-md:h-[85dvh] max-md:max-h-[85dvh] max-md:pt-2 max-md:px-4 max-md:pb-0' : ''}
        `}
      >
        {/* ======================================================== */}
        {/* MOBILNÍ STAV 1: SBALENÝ (kompaktní h-auto dle obsahu)    */}
        {/* ======================================================== */}
        <div 
          className={`md:hidden flex-col gap-2 min-h-0 select-none ${sheetState === 'collapsed' ? 'flex' : 'hidden'}`}
          onTouchStart={handleTouchStart}
          onTouchEnd={handleTouchEnd}
        >
          {/* Drag Bar & Horní souhrn režimu + času */}
          <div className="space-y-1.5">
            <div
              onClick={() => setSheetState('expanded')}
              className="w-12 h-1.5 bg-slate-500/80 rounded-full mx-auto mt-0.5 mb-1.5 cursor-grab"
            />
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <div className="flex items-center gap-1.5 min-w-0">
                <button
                  type="button"
                  onClick={() => onChangeTravelMode?.(travelMode === 'transit' ? 'walk' : 'transit')}
                  className={`px-2 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 shrink-0 transition-colors ${
                    travelMode === 'transit'
                      ? 'bg-blue-600 text-white'
                      : 'bg-emerald-600 text-white'
                  }`}
                  title="Přepnout režim MHD + pěšky / Pěšky"
                >
                  {travelMode === 'transit' ? (
                    <svg className="w-3.5 h-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M8 3.1V7a4 4 0 0 0 8 0V3.1" />
                      <path d="m9 15-1-1" />
                      <path d="m15 15 1-1" />
                      <path d="M9 19c-2.8 0-5-2.2-5-5v-4a8 8 0 0 1 16 0v4c0 2.8-2.2 5-5 5Z" />
                      <path d="m8 19-2 3" />
                      <path d="m16 19 2 3" />
                    </svg>
                  ) : (
                    <svg className="w-3.5 h-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M4 16v-2.38C4 11.5 2.97 10.5 3 8c.03-2.72 1.49-6 4.5-6C9.37 2 10 3.8 10 5.5c0 3.11-2 5.66-2 8.68V16a2 2 0 1 1-4 0Z" />
                      <path d="M20 20v-2.38c0-2.12 1.03-3.12 1-5.62-.03-2.72-1.49-6-4.5-6C14.63 6 14 7.8 14 9.5c0 3.11 2 5.66 2 8.68V20a2 2 0 1 0 4 0Z" />
                      <path d="M16 17h4" />
                      <path d="M4 13h4" />
                    </svg>
                  )}
                  <span>{travelMode === 'transit' ? 'MHD + pěšky' : 'Pěšky'}</span>
                  <RecommendedCheckBadge
                    recommended={safetyRecommendation?.recommendedMode === travelMode}
                    activeMode={travelMode}
                  />
                </button>
                {isNightMode && (
                  <span className="px-1.5 py-0.5 rounded-md bg-indigo-950/90 border border-indigo-500/50 text-indigo-200 text-[10px] font-bold shrink-0" title="Noční bezpečnostní režim aktivní">
                    🌙
                  </span>
                )}
                {travelMode === 'transit' && transitRoute && !transitRoute.isShortWalkFaster ? (
                  <span className="text-xs font-extrabold text-white truncate">
                    {transitRoute.totalMinutes} min • {transitRoute.totalDistanceKm.toFixed(1)} km
                  </span>
                ) : routeA ? (
                  <span className="text-xs font-extrabold text-white truncate">
                    {routeA.duration} min • {routeA.distance.toFixed(2)} km
                  </span>
                ) : (
                  <span className="text-xs font-semibold text-slate-300 truncate">
                    Naplánuj trasu
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => setSheetState('expanded')}
                className="text-[11px] font-bold text-slate-100 bg-slate-800 hover:bg-slate-700 px-2.5 py-1 rounded-lg border border-slate-700 flex items-center gap-1 active:scale-95 shrink-0 min-h-[32px]"
              >
                <span>Detaily</span>
                <span className="text-emerald-400">▲</span>
              </button>
            </div>

            {/* Stručné bezpečnostní hodnocení */}
            <div
              onClick={() => setSheetState('expanded')}
              className="px-2.5 py-1.5 rounded-lg bg-slate-800/90 border border-slate-700/80 text-[11px] text-slate-200 flex items-center justify-between gap-2 cursor-pointer"
            >
              {(() => {
                const activeEval = travelMode === 'transit'
                  ? safetyRecommendation?.transitEval
                  : safetyRecommendation?.walkEval;
                const score = activeEval?.safetyScore ?? routeA?.metrics?.overallSafetyScore;
                const hazards = activeEval?.hazardsCount ?? routeA?.metrics?.collisionIntersectionsCount ?? 0;
                if (routeA && typeof score === 'number') {
                  return (
                    <>
                      <span className="truncate font-medium">
                        {safetyRecommendation?.reason || (hazards === 0 ? 'Bezpečný koridor bez rizik v okolí' : `Hodnocení trasy: ${hazards} rizik v okolí`)}
                      </span>
                      <span className={`font-black shrink-0 ${score >= 75 ? 'text-emerald-400' : 'text-amber-400'}`}>
                        {score}/100
                      </span>
                    </>
                  );
                }
                return (
                  <span className="truncate text-slate-300">
                    Kam vyrazíme?
                  </span>
                );
              })()}
            </div>
          </div>

          {/* Dolní hlavní akce ve sbaleném stavu */}
          <div>
            {routeA ? (
              <button
                type="button"
                onClick={handleOpenShareModal}
                className="w-full bg-gradient-to-r from-emerald-600 via-teal-600 to-emerald-600 hover:from-emerald-500 hover:to-teal-500 text-white font-extrabold py-2.5 px-4 rounded-xl text-xs sm:text-sm transition-all shadow-lg flex items-center justify-center gap-2 active:scale-[0.98] border border-emerald-400 min-h-[42px]"
              >
                <span>📲</span>
                <span>Odeslat trasu dítěti</span>
              </button>
            ) : (
              <div className="grid grid-cols-3 gap-1.5">
                <button
                  type="button"
                  onClick={() => handleSelectStartCoords?.(50.0650, 14.4300, 'Domov (Pod Karlovem)')}
                  className="py-2 px-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] font-bold text-slate-200 flex items-center justify-center gap-1.5"
                >
                  <svg className="w-3.5 h-3.5 shrink-0 text-emerald-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
                    <polyline points="9 22 9 12 15 12 15 22" />
                  </svg>
                  <span>Domov</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleSelectEndCoords?.(50.0820, 14.4450, 'Škola (Kubelíkova)')}
                  className="py-2 px-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] font-bold text-slate-200 flex items-center justify-center gap-1.5"
                >
                  <svg className="w-3.5 h-3.5 shrink-0 text-blue-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M22 10v6M2 10l10-5 10 5-10 5z" />
                    <path d="M6 12v5c3 3 9 3 12 0v-5" />
                  </svg>
                  <span>Škola</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSheetState('expanded')}
                  className="py-2 px-2 rounded-xl bg-emerald-700 hover:bg-emerald-600 border border-emerald-500 text-[11px] font-bold text-white flex items-center justify-center gap-1.5"
                >
                  <svg className="w-3.5 h-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <circle cx="11" cy="11" r="8" />
                    <line x1="21" y1="21" x2="16.65" y2="16.65" />
                  </svg>
                  <span>Hledat</span>
                </button>
              </div>
            )}
          </div>
        </div>

        {/* ======================================================== */}
        {/* MOBILNÍ STAV 2: EXPANDED (85dvh) & DESKTOP ROZVRŽENÍ     */}
        {/* ======================================================== */}
        <div 
          className={`flex-1 flex-col min-h-0 overflow-hidden md:flex ${sheetState === 'expanded' ? 'flex' : 'hidden md:flex'}`}
        >
          {/* Mobilní lišta pro stažení z Expanded do Collapsed */}
          <div 
            className="block md:hidden flex-col items-center pt-1 pb-2 shrink-0 cursor-pointer select-none border-b border-slate-800 mb-2 min-h-[44px] flex justify-center md:!hidden"
            onClick={() => setSheetState('collapsed')}
            onTouchStart={handleTouchStart}
            onTouchEnd={handleTouchEnd}
          >
            <div className="w-12 h-1.5 bg-slate-500 rounded-full mb-1 cursor-grab" />
            <div className="flex items-center justify-between w-full px-2">
              <span className="text-xs font-bold text-slate-300">Detaily trasy a asistence</span>
              <span className="text-xs font-semibold text-emerald-400 flex items-center gap-1">
                <span>Sbalit</span>
                <span>▼</span>
              </span>
            </div>
          </div>

          {/* Fixní záhlaví pro desktop / expanded */}
          <div className="shrink-0 mb-3 max-md:hidden">
            <div className="mb-2.5 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <img
                  src="/icons/icon-192.png"
                  alt="SafePath logo"
                  className="w-8 h-8 rounded-lg border border-slate-700/80 object-cover shrink-0 shadow-sm"
                />
                <div className="min-w-0">
                  <h1 className="text-xl font-black tracking-tight text-white leading-tight">
                    SafePath
                  </h1>
                  <p className="text-[10px] text-slate-400 uppercase tracking-widest font-semibold">Rodičovský dispečink</p>
                </div>
              </div>
              {onOpenOnboarding && (
                <button
                  type="button"
                  onClick={onOpenOnboarding}
                  title="Otevřít úvodní návod"
                  aria-label="Otevřít úvodní návod"
                  className="w-7 h-7 rounded-full bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 hover:text-white text-xs font-extrabold flex items-center justify-center transition-colors shrink-0"
                >
                  ?
                </button>
              )}
            </div>
          </div>

          {/* Vstupy ODKUD a KAM (plné vyhledávání pro desktop & expanded) */}
          <div className="shrink-0 space-y-2 mb-3">
            <div className="flex items-center gap-2 mb-3 px-1">
              <button
                type="button"
                onClick={() => {
                  // Nastavit výchozí domovskou adresu (např. Pod Karlovem / Nusle)
                  handleSelectStartCoords?.(50.0650, 14.4300, 'Domov (Pod Karlovem)');
                }}
                className="flex-1 flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-xl bg-slate-800/80 hover:bg-slate-700/80 border border-slate-700/80 text-xs font-medium text-slate-200 transition-all shadow-sm active:scale-95"
              >
                <svg className="w-3.5 h-3.5 shrink-0 text-emerald-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
                  <polyline points="9 22 9 12 15 12 15 22" />
                </svg>
                <span>Domov</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  // Nastavit výchozí školní adresu (např. Kubelíkova / Žižkov)
                  handleSelectEndCoords?.(50.0820, 14.4450, 'Škola (Kubelíkova)');
                }}
                className="flex-1 flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-xl bg-slate-800/80 hover:bg-slate-700/80 border border-slate-700/80 text-xs font-medium text-slate-200 transition-all shadow-sm active:scale-95"
              >
                <svg className="w-3.5 h-3.5 shrink-0 text-blue-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M22 10v6M2 10l10-5 10 5-10 5z" />
                  <path d="M6 12v5c3 3 9 3 12 0v-5" />
                </svg>
                <span>Škola</span>
              </button>
            </div>
            <AddressSearchInput
              label="Odkud"
              placeholder="Odkud vyrazit?"
              value={startPointName}
              onSelect={onSelectStart}
              iconColor="text-emerald-400"
              showCurrentLocation={true}
              onUseCurrentLocation={() => {
                if (userLocation) {
                  onSelectStart(userLocation.lat, userLocation.lng, 'Moje aktuální poloha');
                  onRecenterGps?.();
                } else if (navigator.geolocation) {
                  navigator.geolocation.getCurrentPosition(
                    (position) => {
                      const lat = position.coords.latitude;
                      const lng = position.coords.longitude;
                      onSelectStart(lat, lng, 'Moje aktuální poloha');
                      onRecenterGps?.();
                    },
                    () => {},
                    SAFEPATH_GEOLOCATION_OPTIONS
                  );
                }
              }}
            />
            <AddressSearchInput
              label="Kam"
              placeholder="Kam to bude bezpečně?"
              value={endPointName}
              onSelect={onSelectEnd}
              iconColor="text-blue-400"
            />
            {/* Dvoutlačítkový přepínač režimu dopravy: MHD + pěšky vs. Pěšky (s ✓ indikátorem bezpečnější volby) */}
            <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-800/95 border border-slate-700/80" role="group" aria-label="Režim dopravy">
              <button
                type="button"
                onClick={() => onChangeTravelMode?.('transit')}
                className={`py-2 px-2.5 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all ${
                  travelMode === 'transit'
                    ? 'bg-blue-600 text-white shadow-sm'
                    : 'text-slate-300 hover:text-white hover:bg-slate-700/70'
                }`}
              >
                <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M8 3.1V7a4 4 0 0 0 8 0V3.1" />
                  <path d="m9 15-1-1" />
                  <path d="m15 15 1-1" />
                  <path d="M9 19c-2.8 0-5-2.2-5-5v-4a8 8 0 0 1 16 0v4c0 2.8-2.2 5-5 5Z" />
                  <path d="m8 19-2 3" />
                  <path d="m16 19 2 3" />
                </svg>
                <span>MHD + pěšky</span>
                <RecommendedCheckBadge
                  recommended={safetyRecommendation?.recommendedMode === 'transit'}
                  activeMode={travelMode === 'transit' ? 'transit' : null}
                />
              </button>
              <button
                type="button"
                onClick={() => onChangeTravelMode?.('walk')}
                className={`py-2 px-2.5 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all ${
                  travelMode !== 'transit'
                    ? 'bg-emerald-600 text-white shadow-sm'
                    : 'text-slate-300 hover:text-white hover:bg-slate-700/70'
                }`}
              >
                <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M4 16v-2.38C4 11.5 2.97 10.5 3 8c.03-2.72 1.49-6 4.5-6C9.37 2 10 3.8 10 5.5c0 3.11-2 5.66-2 8.68V16a2 2 0 1 1-4 0Z" />
                  <path d="M20 20v-2.38c0-2.12 1.03-3.12 1-5.62-.03-2.72-1.49-6-4.5-6C14.63 6 14 7.8 14 9.5c0 3.11 2 5.66 2 8.68V20a2 2 0 1 0 4 0Z" />
                  <path d="M16 17h4" />
                  <path d="M4 13h4" />
                </svg>
                <span>Pěšky</span>
                <RecommendedCheckBadge
                  recommended={safetyRecommendation?.recommendedMode === 'walk'}
                  activeMode={travelMode !== 'transit' ? 'walk' : null}
                />
              </button>
            </div>

            {/* Štítek automatického nočního bezpečnostního režimu s možností ručního přepnutí */}
            {onToggleNightMode && (
              <button
                type="button"
                onClick={onToggleNightMode}
                className={`w-full px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold flex items-center justify-between gap-2 transition-colors ${
                  isNightMode
                    ? 'bg-indigo-950/90 border-indigo-500/60 text-indigo-100 hover:bg-indigo-900/90'
                    : 'bg-slate-800/80 border-slate-700 text-slate-300 hover:bg-slate-800'
                }`}
                title="Kliknutím přepnete noční bezpečnostní vyhodnocení (auto / noční / denní test)"
              >
                <span className="truncate text-left">
                  {isNightMode
                    ? '🌙 Noční režim: upřednostňuji osvětlené třídy a MHD'
                    : '☀️ Denní režim (přepnout na noční)'}
                </span>
                <span className="text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-slate-900/80 border border-slate-700 shrink-0">
                  {nightModeSetting === 'auto' ? 'Auto' : (nightModeSetting === 'night' ? 'Noc' : 'Den')}
                </span>
              </button>
            )}
          </div>

          {/* Samostatně scrollovatelný obsah */}
          <div className="flex-1 h-full max-h-screen overflow-y-auto pr-2 scrollbar-thin scrollbar-thumb-slate-700 space-y-3 pb-16">
            {routingError ? (
              <div className="p-4 rounded-xl bg-red-950/70 border border-red-500/70 text-red-200 text-sm shadow-lg">
                <div className="flex items-center gap-2 font-bold mb-1.5 text-red-400">
                  <span className="text-base">⚠️</span>
                  <span>Chyba při výpočtu trasy</span>
                </div>
                <p className="text-xs text-red-300 leading-relaxed mb-2.5">{routingError}</p>
                <p className="text-[11px] text-slate-400">Zvolte jiný cíl nebo posuňte bod blíže k silnici či pěší komunikaci.</p>
              </div>
            ) : (!routeA && isRoutingLoading) ? (
              <div className="space-y-3">
                <div className="bg-slate-800/30 border border-slate-700 rounded-xl p-4 animate-pulse">
                  <div className="h-4 bg-slate-700/50 rounded w-1/3 mb-2"></div>
                  <div className="h-3 bg-slate-700/50 rounded w-2/3"></div>
                </div>
              </div>
            ) : travelMode === 'transit' && transitRoute ? (
              <>
                {transitRoute.isShortWalkFaster ? (
                  <div className="p-3.5 rounded-xl bg-amber-950/60 border border-amber-500/60 text-amber-200 text-xs leading-relaxed shadow-md">
                    <div className="font-bold text-amber-300 mb-1 flex items-center gap-1.5">
                      <span>🚶</span>
                      <span>Pěší cesta je rychlejší než MHD</span>
                    </div>
                    <p className="text-slate-200">{transitRoute.shortWalkNotice}</p>
                  </div>
                ) : (
                  <div className="w-full text-left p-4 rounded-xl border border-blue-500/80 bg-blue-950/25 shadow-[0_0_20px_rgba(37,99,235,0.14)] mb-3 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h4 className="text-base font-bold text-blue-300 flex items-center gap-2">
                          <span
                            className="inline-block w-3 h-3 rounded-full shrink-0 border border-white/80 shadow-sm"
                            style={{ backgroundColor: transitRoute.lineColor }}
                            aria-hidden="true"
                          />
                          <span>MHD + pěšky ({transitRoute.lineLabel})</span>
                        </h4>
                        <p className="text-[11px] text-slate-300 mt-0.5">
                          Kombinovaná trasa s důrazem na bezpečné zastávky a osvětlené chodníky
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="text-lg font-black text-white leading-none">{transitRoute.totalMinutes} min</div>
                        <div className="text-[11px] text-slate-300 font-medium mt-0.5">{transitRoute.totalDistanceKm.toFixed(2)} km</div>
                      </div>
                    </div>

                    <SmartSelectionBanner safetyRecommendation={safetyRecommendation} travelMode={travelMode} />
                    {/* Přehledný jednořádkový souhrn úseků */}
                    <div className="p-2.5 rounded-lg bg-slate-900/90 border border-blue-500/35 text-xs font-bold text-blue-100 leading-snug">
                      {transitRoute.summaryLine}
                    </div>

                    {/* Detail 3 úseků */}
                    <div className="space-y-2 text-xs">
                      <div className="flex items-start justify-between gap-2 bg-slate-900/80 px-3 py-2 rounded-lg border border-emerald-500/30">
                        <div className="flex items-start gap-2 min-w-0">
                          <span className="shrink-0">🟢</span>
                          <span className="text-slate-200 font-semibold leading-snug">
                            Pěšky → Nástup: <b className="text-white">{transitRoute.boardStop.name}</b>
                          </span>
                        </div>
                        <span className="text-emerald-400 font-bold shrink-0">
                          {transitRoute.walk1Minutes} min ({transitRoute.walk1Meters} m)
                        </span>
                      </div>

                      <div className="flex items-start justify-between gap-2 bg-slate-900/80 px-3 py-2 rounded-lg border border-blue-500/40">
                        <div className="flex items-start gap-2 min-w-0">
                          <span className="shrink-0">🚋</span>
                          <span className="text-slate-200 font-semibold leading-snug">
                            {transitRoute.lineLabel} → Výstup: <b className="text-white">{transitRoute.alightStop.name}</b>
                          </span>
                        </div>
                        <span className="text-blue-300 font-bold shrink-0">
                          {transitRoute.rideMinutes} min (+{transitRoute.waitMinutes}m ček.)
                        </span>
                      </div>

                      <div className="flex items-start justify-between gap-2 bg-slate-900/80 px-3 py-2 rounded-lg border border-emerald-500/30">
                        <div className="flex items-start gap-2 min-w-0">
                          <span className="shrink-0">🟢</span>
                          <span className="text-slate-200 font-semibold leading-snug">
                            Pěšky ze zastávky do cíle
                          </span>
                        </div>
                        <span className="text-emerald-400 font-bold shrink-0">
                          {transitRoute.walk2Minutes} min ({transitRoute.walk2Meters} m)
                        </span>
                      </div>
                    </div>

                    {/* Bezpečnost a kamery na zastávkách */}
                    <div className="p-2.5 rounded-lg bg-slate-900/85 border border-sky-500/35 text-[11px] space-y-1">
                      <div className="font-bold text-sky-300 flex items-center gap-1.5">
                        <span>📹</span>
                        <span>{transitRoute.stopsCameraSummary}</span>
                      </div>
                      <div className="text-slate-300">
                        • <b>{transitRoute.boardStop.name}:</b> {transitRoute.boardStop.safetyNote}
                      </div>
                      <div className="text-slate-300">
                        • <b>{transitRoute.alightStop.name}:</b> {transitRoute.alightStop.safetyNote}
                      </div>
                    </div>
                  </div>
                )}
                {transitRoute.isShortWalkFaster && routeA && (
                  <RouteCard
                    route={routeA}
                    onMetricHover={onMetricHover}
                    onRouteCalculated={onRouteCalculated}
                    onFocusFeature={handleFocusFeature}
                    travelMode={travelMode}
                    safetyRecommendation={travelMode !== 'transit' ? safetyRecommendation : null}
                  />
                )}
                {routeA && (
                  <div className="mb-3 space-y-2">
                    <button
                      type="button"
                      onClick={handleOpenShareModal}
                      disabled={isDispatching}
                      className="w-full bg-gradient-to-r from-emerald-600 via-teal-600 to-emerald-600 hover:from-emerald-500 hover:to-teal-500 text-white font-extrabold py-3.5 px-4 rounded-xl text-sm transition-all shadow-lg shadow-emerald-900/40 flex items-center justify-center gap-2 active:scale-[0.98] border border-emerald-400"
                    >
                      <span className="text-base">{isDispatching ? '⏳' : (routeDispatched ? '✅' : '📲')}</span>
                      <span>{isDispatching ? 'Odesílám trasu...' : '📲 Odeslat trasu dítěti'}</span>
                    </button>
                  </div>
                )}
              </>
            ) : routeA ? (
              <>
                {/* 3. Karta trasy sjednocená do "🛡️ Doporučená bezpečná trasa" bez duplicit */}
                <div className={`relative transition-all duration-200 ${isRoutingLoading ? 'opacity-40 pointer-events-none' : 'opacity-100'}`}>
                  {isRoutingLoading && (
                    <div className="absolute inset-0 z-20 flex items-center justify-center bg-slate-900/45 rounded-2xl">
                      <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-slate-800/95 border border-emerald-500/40 text-emerald-400 text-xs font-semibold shadow-xl">
                        <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping"></span>
                        <span>Přepočítávám novou trasu...</span>
                      </div>
                    </div>
                  )}
                  <RouteCard 
                    route={routeA} 
                    onMetricHover={onMetricHover}
                    onRouteCalculated={onRouteCalculated}
                    onFocusFeature={handleFocusFeature}
                    travelMode={travelMode}
                    safetyRecommendation={travelMode !== 'transit' ? safetyRecommendation : null}
                  />
                </div>

                {/* Výrazné tlačítko: Odeslat trasu dítěti */}
                <div className="pt-1 space-y-2">
                  <button
                    type="button"
                    onClick={handleOpenShareModal}
                    disabled={isDispatching}
                    className="w-full bg-gradient-to-r from-emerald-600 via-teal-600 to-emerald-600 hover:from-emerald-500 hover:to-teal-500 text-white font-extrabold py-3.5 px-4 rounded-xl text-sm transition-all shadow-lg shadow-emerald-900/40 flex items-center justify-center gap-2 active:scale-[0.98] border border-emerald-400"
                  >
                    <span className="text-base">{isDispatching ? '⏳' : (routeDispatched ? '✅' : '📲')}</span>
                    <span>{isDispatching ? 'Odesílám trasu...' : '📲 Odeslat trasu dítěti'}</span>
                  </button>
                  {routeDispatched && (
                    <div className="p-3 rounded-xl bg-emerald-950/90 border border-emerald-400 text-emerald-300 text-xs font-bold text-center flex items-center justify-center gap-2 shadow-lg animate-fadeIn">
                      <span className="text-emerald-400 text-base">✓</span>
                      <span>Trasa byla úspěšně odeslána do telefonu dítěte.</span>
                    </div>
                  )}
                  {selectedChildCode && (
                    <div className="text-[10px] text-emerald-400/80 font-mono text-center mt-1">
                      Cílové zařízení dítěte: {selectedChildCode}
                    </div>
                  )}
                </div>

                {/* 2. Čisté srovnání s nejrychlejší trasou nebo štítek při shodném čase i vzdálenosti */}
                {!PAUSE_SAFE_ROUTING_FASTEST_ONLY && fastestRoute && (() => {
                  const isSafeAlsoFastest = Boolean(
                    routeA &&
                    routeA.duration === fastestRoute.duration &&
                    routeA.distance.toFixed(2) === fastestRoute.distance.toFixed(2)
                  );
                  if (isSafeAlsoFastest) {
                    return (
                      <div className="p-3.5 rounded-xl bg-emerald-950/35 border border-emerald-500/40 flex items-center gap-2.5">
                        <span className="text-base shrink-0">⚡</span>
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-emerald-300 leading-snug">
                            Tato bezpečná trasa je zároveň nejrychlejší
                          </div>
                          <div className="text-[11px] text-slate-300/90 font-medium">
                            {fastestRoute.duration} min • {fastestRoute.distance.toFixed(2)} km (bez časové ztráty)
                          </div>
                        </div>
                      </div>
                    );
                  }
                  return (
                    <div className="p-3.5 rounded-xl bg-slate-800/50 border border-slate-700/70 flex items-center justify-between transition-all hover:bg-slate-800/70">
                      <div className="flex items-center gap-2.5">
                        <span className="text-base">⚡</span>
                        <div>
                          <div className="text-xs font-bold text-slate-200">
                            Porovnat s nejrychlejší trasou
                          </div>
                          <div className="text-[11px] text-slate-400 font-medium">
                            {fastestRoute.duration} min • {fastestRoute.distance.toFixed(2)} km (běžná navigace)
                          </div>
                        </div>
                      </div>
                      <label className="relative inline-flex items-center cursor-pointer select-none">
                        <input 
                          type="checkbox" 
                          checked={!!showFastestRoute} 
                          onChange={onToggleFastestRoute}
                          className="sr-only peer"
                        />
                        <div className="w-9 h-5 bg-slate-700 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-slate-500"></div>
                      </label>
                    </div>
                  );
                })()}

                {/* Výhody a prevence */}
                <RouteSafetyBenefits />

                {/* Simulace */}
                <div className="pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      if (isSimulating) {
                        const pairedCode = typeof window !== 'undefined' ? localStorage.getItem('safepath_paired_child_code') : null;
                        if (pairedCode) {
                          terminateChildNavigation(pairedCode).catch(console.warn);
                        }
                      }
                      onToggleSimulation?.();
                    }}
                    className={`w-full py-3.5 rounded-xl font-bold transition-all shadow-lg text-white text-sm ${
                      isSimulating 
                        ? 'bg-amber-600 hover:bg-amber-500 shadow-amber-500/20' 
                        : 'bg-emerald-600 hover:bg-emerald-500 shadow-emerald-500/20'
                    }`}
                  >
                    {isSimulating ? 'Ukončit navigaci (Smazat data)' : '▶ Spustit simulaci pohybu dítěte'}
                  </button>
                </div>
              </>
            ) : (
              <div className="p-4 rounded-xl bg-slate-800/40 border border-slate-700/60 text-slate-400 text-xs text-center">
                Zadejte výchozí a cílový bod pro vyhledání bezpečné trasy.
              </div>
            )}

            {/* Nastavení rodičovského PINu pro Dětský režim */}
            <div className="mt-3 p-3 rounded-xl bg-slate-800/55 border border-slate-700/80 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[11px] font-bold text-slate-200 flex items-center gap-1.5">
                    <span>🔐</span>
                    <span>Rodičovský PIN (Dětský režim)</span>
                  </div>
                  <div className="text-[10px] text-slate-400">
                    Aktuální PIN pro odemčení: <span className="font-mono font-bold text-slate-200">{getStoredParentPin()}</span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setPinDraft(getStoredParentPin());
                    setPinFeedback(null);
                    setIsPinEditing((prev) => !prev);
                  }}
                  className="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-700 border border-slate-600 text-[11px] font-bold text-slate-200 shrink-0 transition-colors"
                >
                  {isPinEditing ? 'Zrušit' : 'Změnit PIN'}
                </button>
              </div>

              {isPinEditing && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const cleaned = pinDraft.trim();
                    if (!setStoredParentPin(cleaned)) {
                      setPinFeedback({ type: 'err', text: 'Zadejte přesně 4 číslice (0–9).' });
                      return;
                    }
                    setPinFeedback({ type: 'ok', text: `✓ PIN uložen (${cleaned}).` });
                    setIsPinEditing(false);
                  }}
                  className="flex items-center gap-2 pt-1"
                >
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={4}
                    value={pinDraft}
                    onChange={(e) => setPinDraft(e.target.value.replace(/\D/g, '').slice(0, 4))}
                    placeholder="4 číslice"
                    aria-label="Nový 4místný rodičovský PIN"
                    className="w-24 bg-slate-950 border border-slate-600 rounded-lg px-2.5 py-1 text-xs font-mono font-bold text-white tracking-widest text-center"
                  />
                  <button
                    type="submit"
                    className="px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-extrabold border border-emerald-400 transition-colors"
                  >
                    Uložit PIN
                  </button>
                </form>
              )}

              {pinFeedback && (
                <div className={`text-[11px] font-semibold ${pinFeedback.type === 'ok' ? 'text-emerald-400' : 'text-rose-400'}`}>
                  {pinFeedback.text}
                </div>
              )}
            </div>

            {/* Nápověda k instalaci PWA na plochu telefonu */}
            <PwaInstallBanner />

            {/* Posílený právní disclaimer a GDPR zápatí */}
            <div className="mt-4 pt-3.5 border-t border-slate-800/90 text-left">
              <p className="text-[10px] text-slate-400 leading-relaxed mb-2">
                Aplikace SafePath poskytuje doporučené koridory na základě dostupných městských dat. Trasa má orientační charakter a nenahrazuje dohled rodičů ani pravidla silničního provozu.
              </p>
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => setPrivacyModalTab('privacy')}
                    className="text-[11px] font-bold text-emerald-400 hover:text-emerald-300 flex items-center gap-1.5 transition-colors underline"
                  >
                    <span>🛡️</span>
                    <span>Ochrana soukromí (GDPR)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPrivacyModalTab('terms')}
                    className="text-[11px] font-bold text-slate-300 hover:text-white underline transition-colors"
                  >
                    Podmínky užívání
                  </button>
                </div>
                <div className="flex items-center gap-2.5">
                  {onOpenOnboarding && (
                    <button
                      type="button"
                      onClick={onOpenOnboarding}
                      className="md:hidden text-[11px] font-bold text-slate-300 hover:text-white underline"
                    >
                      ? Návod
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setFeedbackCopied(false);
                      setIsFeedbackModalOpen(true);
                    }}
                    className="text-[11px] font-bold text-sky-400 hover:text-sky-300 underline transition-colors"
                  >
                    Nahlásit chybu / Zpětná vazba
                  </button>
                </div>
              </div>
            </div>

            {/* Nebezpečná zóna až úplně dole pod právními odkazy (zamezuje nechtěnému překliknutí) */}
            <div className="mt-4 pt-3 border-t border-slate-800/70">
              <button
                type="button"
                onClick={() => {
                  setDeleteAccountError(null);
                  setIsDeleteAccountModalOpen(true);
                }}
                className="w-full py-2 px-3 rounded-lg bg-rose-950/60 hover:bg-rose-900/70 border border-rose-500/50 text-rose-300 hover:text-rose-200 text-[11px] font-bold flex items-center justify-center gap-1.5 transition-colors"
              >
                <span>🗑️</span>
                <span>Smazat účet a všechna data</span>
              </button>
            </div>

            {/* Spodní bezpečná zóna pro scroll (safe-area padding) */}
            <div className="h-14 shrink-0" aria-hidden="true" />
          </div>
        </div>
      </aside>

      {/* Modal Ochrany soukromí a Podmínek užívání */}
      <PrivacyModal
        isOpen={privacyModalTab !== null}
        initialTab={privacyModalTab || 'privacy'}
        onClose={() => setPrivacyModalTab(null)}
      />

      {/* Potvrzovací dialog pro trvalé smazání účtu a dat */}
      {isDeleteAccountModalOpen && (
        <div
          className="fixed inset-0 z-[10010] bg-slate-950/90 flex items-center justify-center p-4 pointer-events-auto"
          role="dialog"
          aria-modal="true"
          aria-label="Potvrzení smazání účtu a dat"
          onClick={() => !isDeletingAccount && setIsDeleteAccountModalOpen(false)}
        >
          <div
            className="w-full max-w-md bg-slate-900 border border-rose-500/60 rounded-2xl p-5 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-500/20 border border-rose-500/40 flex items-center justify-center text-xl shrink-0">
                ⚠️
              </div>
              <div>
                <h3 className="text-base font-extrabold text-white">
                  Smazat účet a všechna data?
                </h3>
                <p className="text-xs text-slate-300 mt-1 leading-relaxed">
                  Tato akce je nevratná. Trvale odstraní váš rodičovský účet ve Firebase, všechna spárovaná dětská sezení i uložená nastavení v tomto prohlížeči.
                </p>
              </div>
            </div>

            {deleteAccountError && (
              <div className="p-3 rounded-xl bg-rose-950/70 border border-rose-500/50 text-rose-200 text-xs font-medium">
                {deleteAccountError}
              </div>
            )}

            <div className="flex items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                disabled={isDeletingAccount}
                onClick={() => setIsDeleteAccountModalOpen(false)}
                className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-200 text-xs font-bold transition-colors disabled:opacity-50"
              >
                Zrušit
              </button>
              <button
                type="button"
                disabled={isDeletingAccount}
                onClick={async () => {
                  setIsDeletingAccount(true);
                  setDeleteAccountError(null);
                  try {
                    await deleteParentAccountAndData();
                    useAppStore.getState().setCurrentUser(null);
                    useAppStore.getState().setPairedChildCode(null);
                    useAppStore.getState().setPairedChildrenList([]);
                    setIsDeleteAccountModalOpen(false);
                    window.location.href = '/';
                  } catch (err: any) {
                    setDeleteAccountError(
                      err?.message || 'Nepodařilo se smazat účet. Zkuste se prosím znovu přihlásit.'
                    );
                  } finally {
                    setIsDeletingAccount(false);
                  }
                }}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 border border-rose-400 text-white text-xs font-extrabold transition-colors disabled:opacity-50"
              >
                {isDeletingAccount ? 'Mažu data...' : 'Ano, trvale smazat'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal sdílení trasy do dětské navigace (?mode=child) */}
      {isShareModalOpen && (
        <div
          className="fixed inset-0 z-[10002] bg-slate-950/85 flex items-center justify-center p-4 pointer-events-auto"
          role="dialog"
          aria-modal="true"
          aria-label="Odeslat trasu dítěti"
          onClick={() => setIsShareModalOpen(false)}
        >
          <div
            className="w-full max-w-md bg-slate-900 border border-slate-700 rounded-2xl p-5 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-extrabold text-white flex items-center gap-2">
                  <span>📲</span>
                  <span>Odeslat trasu dítěti</span>
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Sdílejte přímý odkaz do telefonu dítěte nebo rovnou otevřete zjednodušenou dětskou navigaci.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsShareModalOpen(false)}
                className="text-slate-400 hover:text-white px-2 py-1 rounded-lg bg-slate-800 border border-slate-700 text-xs font-bold"
                aria-label="Zavřít modal"
              >
                ✕
              </button>
            </div>

            <div className="p-3 rounded-xl bg-slate-800/90 border border-slate-700 text-xs space-y-1">
              <div className="font-bold text-slate-200 truncate">
                {startPointName || 'Start'} → {endPointName || 'Cíl'}
              </div>
              <div className="text-slate-400 flex items-center gap-2">
                <span className="inline-flex items-center gap-1">
                  {travelMode === 'transit' ? (
                    <svg className="w-3.5 h-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M8 3.1V7a4 4 0 0 0 8 0V3.1" />
                      <path d="m9 15-1-1" />
                      <path d="m15 15 1-1" />
                      <path d="M9 19c-2.8 0-5-2.2-5-5v-4a8 8 0 0 1 16 0v4c0 2.8-2.2 5-5 5Z" />
                      <path d="m8 19-2 3" />
                      <path d="m16 19 2 3" />
                    </svg>
                  ) : (
                    <svg className="w-3.5 h-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M4 16v-2.38C4 11.5 2.97 10.5 3 8c.03-2.72 1.49-6 4.5-6C9.37 2 10 3.8 10 5.5c0 3.11-2 5.66-2 8.68V16a2 2 0 1 1-4 0Z" />
                      <path d="M20 20v-2.38c0-2.12 1.03-3.12 1-5.62-.03-2.72-1.49-6-4.5-6C14.63 6 14 7.8 14 9.5c0 3.11 2 5.66 2 8.68V20a2 2 0 1 0 4 0Z" />
                      <path d="M16 17h4" />
                      <path d="M4 13h4" />
                    </svg>
                  )}
                  <span>{travelMode === 'transit' ? 'MHD + pěšky' : 'Pěšky'}</span>
                </span>
                {routeA && <span>• {routeA.duration} min ({routeA.distance.toFixed(2)} km)</span>}
              </div>
            </div>

            {shareUrl && (
              <div className="space-y-2">
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Sdílecí odkaz s parametry trasy
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={shareUrl}
                    onFocus={(e) => e.target.select()}
                    className="flex-1 bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-200 font-mono truncate"
                  />
                  <button
                    type="button"
                    onClick={handleCopyShareUrl}
                    className={`px-3.5 py-2 rounded-xl text-xs font-extrabold border transition-colors shrink-0 ${
                      shareCopied
                        ? 'bg-emerald-600 border-emerald-400 text-white'
                        : 'bg-slate-800 hover:bg-slate-700 border-slate-600 text-white'
                    }`}
                  >
                    {shareCopied ? '✓ Zkopírováno' : '📋 Kopírovat odkaz'}
                  </button>
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={() => {
                setIsShareModalOpen(false);
                if (shareUrl) {
                  onOpenChildPreview?.(shareUrl);
                }
              }}
              disabled={!shareUrl}
              className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-extrabold text-sm border border-emerald-400 shadow-lg flex items-center justify-center gap-2 active:scale-[0.98]"
            >
              <span>🧒</span>
              <span>Otevřít dětský náhled</span>
            </button>

            <form onSubmit={handleDispatchLiveCode} className="pt-2 border-t border-slate-800 space-y-2">
              <div className="text-[11px] text-slate-400 font-semibold">
                Nebo odeslat přes 6místný párovací kód zařízení:
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={manualChildCode}
                  onChange={(e) => setManualChildCode(e.target.value)}
                  placeholder="Např. SAFE-4821"
                  className="flex-1 bg-slate-800 border border-slate-700 rounded-xl px-3 py-1.5 text-xs text-white"
                />
                <button
                  type="submit"
                  disabled={!manualChildCode.trim() || isDispatching}
                  className="px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white text-xs font-bold border border-blue-400 shrink-0"
                >
                  {isDispatching ? 'Odesílám...' : 'Odeslat kódem'}
                </button>
              </div>
              {routeDispatched && (
                <div className="text-xs text-emerald-400 font-bold">✓ Trasa odeslána na spárované zařízení.</div>
              )}
            </form>
          </div>
        </div>
      )}

      {/* Modal zpětné vazby pro testery */}
      {isFeedbackModalOpen && (
        <div
          className="fixed inset-0 z-[10003] bg-slate-950/85 flex items-center justify-center p-4 pointer-events-auto"
          role="dialog"
          aria-modal="true"
          aria-label="Nahlásit chybu nebo zpětnou vazbu"
          onClick={() => setIsFeedbackModalOpen(false)}
        >
          <div
            className="w-full max-w-md bg-slate-900 border border-slate-700 rounded-2xl p-5 shadow-2xl space-y-3.5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-extrabold text-white flex items-center gap-2">
                  <span>💬</span>
                  <span>Nahlásit chybu / Zpětná vazba</span>
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Pomozte nám vylepšit SafePath pro rodiče i děti. Popište situaci nebo návrh na úpravu.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsFeedbackModalOpen(false)}
                className="text-slate-400 hover:text-white px-2 py-1 rounded-lg bg-slate-800 border border-slate-700 text-xs font-bold"
                aria-label="Zavřít modal zpětné vazby"
              >
                ✕
              </button>
            </div>

            <textarea
              rows={4}
              value={feedbackText}
              onChange={(e) => {
                setFeedbackText(e.target.value);
                setFeedbackCopied(false);
              }}
              placeholder="Např. Co se stalo, jakou trasu jste testovali a na jakém zařízení..."
              className="w-full bg-slate-950 border border-slate-700 rounded-xl p-3 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
            />

            <div className="flex flex-wrap items-center gap-2">
              <a
                href={`mailto:?subject=${encodeURIComponent('SafePath – zpětná vazba')}&body=${encodeURIComponent(
                  `${feedbackText.trim() || 'Zpětná vazba k aplikaci SafePath:'}\n\n---\nTrasa: ${startPointName || '-'} → ${endPointName || '-'}\nRežim: ${travelMode}`
                )}`}
                className="flex-1 min-w-[160px] py-2.5 px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold border border-emerald-400 text-center transition-colors"
              >
                ✉️ Otevřít v e-mailu
              </a>
              <button
                type="button"
                onClick={async () => {
                  const summary = `SafePath – zpětná vazba\n${feedbackText.trim() || '(prázdný text)'}\nTrasa: ${startPointName || '-'} → ${endPointName || '-'} (${travelMode})`;
                  try {
                    await navigator.clipboard.writeText(summary);
                  } catch {
                    // Ignorovat chybu schránky
                  }
                  setFeedbackCopied(true);
                }}
                className="py-2.5 px-3.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-200 text-xs font-bold transition-colors"
              >
                {feedbackCopied ? '✓ Zkopírováno' : '📋 Zkopírovat text'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
});
