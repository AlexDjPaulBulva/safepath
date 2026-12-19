import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import * as turf from '@turf/turf';
import { PRAGUE_SAFE_HAVENS, SafeHavenPOI, getSafeHavenIcon, getSafeHavenTypeLabel } from '../data/safe-havens-poi';
import { SafeHavenFeature } from '../lib/opendata';
import { getActiveSafeHavens, getSafeHavenBadge } from '../lib/safeHavens';

interface SafeHavenButtonProps {
  currentLocation: { lat: number; lng: number } | null;
  onNavigateToHaven: (haven: SafeHavenPOI, distanceMeters: number) => void;
  activeHaven: SafeHavenPOI | null;
  onCancelHaven: () => void;
  extraHavens?: SafeHavenFeature[];
  className?: string;
}

export function SafeHavenButton({
  currentLocation,
  onNavigateToHaven,
  activeHaven,
  onCancelHaven,
  extraHavens = [],
  className = ''
}: SafeHavenButtonProps) {
  const [isSearching, setIsSearching] = useState(false);

  // Spojení statického pražského POI datasetu s dynamicky načtenými Overpass body s filtrací podle denní/noční doby
  const allHavens: SafeHavenPOI[] = React.useMemo(() => {
    const list = [...PRAGUE_SAFE_HAVENS];
    if (extraHavens && extraHavens.length > 0) {
      for (const h of extraHavens) {
        if (!list.some(existing => existing.coords[0] === h.lat && existing.coords[1] === h.lng)) {
          let mappedType: SafeHavenPOI['type'] = 'police';
          if (h.type === 'pharmacy') mappedType = 'pharmacy';
          else if (h.type === 'fuel') mappedType = 'fuel';

          list.push({
            id: `extra_${h.id}`,
            name: h.name,
            type: mappedType,
            address: 'Praha',
            coords: [h.lat, h.lng],
            is247: h.is247,
            phone: h.phone,
            description: 'Ověřený záchytný bod z mapové sítě'
          });
        }
      }
    }
    // Aplikace právního a časového filtru (v noci 20:00-07:00 výhradně ověřené 24/7 provozy)
    return getActiveSafeHavens(new Date().getHours(), list);
  }, [extraHavens]);

  const handleFindNearestHaven = () => {
    if (activeHaven) {
      onCancelHaven();
      return;
    }

    // Výchozí pozice uživatele: pokud není k dispozici GPS, použijeme centrum Prahy (Václavské náměstí)
    const userLat = currentLocation?.lat ?? 50.0815;
    const userLng = currentLocation?.lng ?? 14.4280;

    setIsSearching(true);

    try {
      // Sestavení Turf bodů
      const userPoint = turf.point([userLng, userLat]);
      const features = allHavens.map((haven) =>
        turf.point([haven.coords[1], haven.coords[0]], { ...haven })
      );
      const featureCollection = turf.featureCollection(features);

      // Vyhledání prostorově nejbližšího úkrytu
      const nearest = turf.nearestPoint(userPoint, featureCollection);
      const havenData = nearest.properties as unknown as SafeHavenPOI;

      // Výpočet přesné vzdálenosti v metrech
      const distMeters = Math.round(
        turf.distance(userPoint, nearest, { units: 'meters' })
      );

      // Vyvolání haptiky
      if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
        try {
          navigator.vibrate([150, 100, 150]);
        } catch {
          // ignore
        }
      }

      onNavigateToHaven(havenData, distMeters);
    } catch (err) {
      console.error('Chyba při hledání nejbližšího Safe Haven:', err);
      // Fallback: první položka z datasetu
      if (allHavens.length > 0) {
        onNavigateToHaven(allHavens[0], 250);
      }
    } finally {
      setIsSearching(false);
    }
  };

  return (
    <div className={`relative ${className}`}>
      <motion.button
        whileHover={{ scale: 1.05 }}
        whileTap={{ scale: 0.95 }}
        onClick={handleFindNearestHaven}
        className={`flex items-center justify-center gap-2 max-sm:gap-1.5 px-4 py-3 max-sm:px-3 max-sm:py-2 rounded-2xl font-bold shadow-2xl transition-all duration-300 border-2 w-full ${
          activeHaven
            ? 'bg-amber-600 hover:bg-amber-500 text-white border-amber-300 shadow-[0_0_30px_rgba(245,158,11,0.6)] animate-pulse'
            : 'bg-gradient-to-r from-red-600 to-rose-600 hover:from-red-500 hover:to-rose-500 text-white border-red-400 shadow-[0_0_25px_rgba(239,68,68,0.5)]'
        }`}
        title="Vyhledat nejbližší nepřetržitý bezpečný úkryt (lékárna, policie, metro, čerpací stanice)"
      >
        <div className="relative flex items-center justify-center w-7 h-7 max-sm:w-6 max-sm:h-6 bg-white/25 rounded-xl text-white">
          {activeHaven ? (
            <span className="text-sm font-black">✕</span>
          ) : (
            <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
              <line x1="12" y1="8" x2="12" y2="12" />
              <line x1="12" y1="16" x2="12.01" y2="16" />
            </svg>
          )}
          {!activeHaven && (
            <span className="absolute -top-1 -right-1 w-2.5 h-2.5 bg-amber-400 rounded-full animate-ping"></span>
          )}
        </div>
        <div className="flex flex-col text-left">
          <span className="text-sm max-sm:text-xs font-extrabold text-white leading-tight whitespace-nowrap tracking-wide">
            {isSearching ? 'Hledám...' : activeHaven ? 'UKONČIT NOUZI' : 'SOS ÚKRYT'}
          </span>
        </div>
      </motion.button>
    </div>
  );
}

export function SafeHavenBanner({
  haven,
  distanceMeters,
  durationMinutes,
  parentPhone,
  isCalculatingRoute = false,
  onCancel
}: {
  haven: SafeHavenPOI;
  distanceMeters: number;
  durationMinutes?: number;
  parentPhone?: string;
  isCalculatingRoute?: boolean;
  onCancel: () => void;
}) {
  const storedParentPhone =
    parentPhone ||
    (typeof window !== 'undefined' ? localStorage.getItem('safepath_parent_phone') : null) ||
    '112';

  return (
    <motion.div
      initial={{ opacity: 0, y: -16 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -16 }}
      className="bg-slate-900 border-2 border-red-500 rounded-2xl p-3 sm:p-4 shadow-[0_0_35px_rgba(239,68,68,0.45)] max-w-[calc(100vw-1.5rem)] sm:max-w-lg w-full flex flex-col gap-2.5 pointer-events-auto"
    >
      <div className="flex items-start justify-between gap-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-red-600/30 border border-red-500 flex items-center justify-center text-xl shrink-0">
            {getSafeHavenIcon(haven.type)}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full bg-red-600 text-white shrink-0">
                Nouzový režim SOS
              </span>
              <span className="text-xs text-red-300 font-bold shrink-0">
                {isCalculatingRoute
                  ? 'Počítám nejkratší trasu...'
                  : `${distanceMeters} m${durationMinutes ? ` • ${durationMinutes} min pěšky` : ''}`}
              </span>
            </div>
            <h4 className="text-sm sm:text-base font-bold text-white mt-0.5 leading-snug truncate">
              {haven.name}
            </h4>
            <p className="text-[11px] text-slate-300 leading-tight truncate">
              {haven.address} • <span className="text-teal-300 font-semibold">{getSafeHavenBadge(haven)}</span>
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onCancel}
          className="px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-xl text-xs font-bold border border-slate-600 transition-colors shrink-0 active:scale-95 min-h-[36px]"
          aria-label="Ukončit nouzi"
        >
          ✕ Ukončit nouzi
        </button>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <a
          href="tel:158"
          className="flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-extrabold border border-red-400 transition-colors active:scale-95 text-center"
        >
          <span>📞</span>
          <span>Zavolat 158</span>
        </a>
        <a
          href={`tel:${storedParentPhone}`}
          className="flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-extrabold border border-teal-400 transition-colors active:scale-95 text-center"
        >
          <span>👪</span>
          <span>Zavolat rodiči</span>
        </a>
      </div>
    </motion.div>
  );
}
