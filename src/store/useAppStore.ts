import { create } from 'zustand';
import { SafeHavenPOI } from '../data/safe-havens-poi';
import type { ChildSessionData } from '../lib/liveSync';

export interface AuthUserInfo {
  uid: string;
  email: string | null;
}

type AppState = {
  childLocation: { lat: number; lng: number } | null;
  setChildLocation: (loc: { lat: number; lng: number } | null) => void;

  activeMode: 'parent' | 'night_girl' | 'child';
  setActiveMode: (mode: 'parent' | 'night_girl' | 'child') => void;

  isSimulating: boolean;
  setIsSimulating: (sim: boolean) => void;
  
  simulationProgress: number;
  setSimulationProgress: (prog: number) => void;
  
  childStatus: 'ON_ROUTE' | 'AT_SAFE_STOP' | 'DEVIATED' | 'ALERT';
  setChildStatus: (status: 'ON_ROUTE' | 'AT_SAFE_STOP' | 'DEVIATED' | 'ALERT') => void;
  
  deviationTimer: number;
  setDeviationTimer: (timer: number) => void;

  activeSafeHaven: SafeHavenPOI | null;
  setActiveSafeHaven: (haven: SafeHavenPOI | null) => void;

  heightenedVigilance: boolean;
  setHeightenedVigilance: (val: boolean) => void;

  // Firebase Live Sync stav
  pairedChildCode: string | null;
  setPairedChildCode: (code: string | null) => void;

  childSession: ChildSessionData | null;
  setChildSession: (session: ChildSessionData | null) => void;

  myChildCode: string | null;
  setMyChildCode: (code: string | null) => void;

  // Firebase Auth stav rodiče
  currentUser: AuthUserInfo | null;
  setCurrentUser: (user: AuthUserInfo | null) => void;

  pairedChildrenList: string[];
  setPairedChildrenList: (list: string[]) => void;

  // Statistiky bezpečnostních bodů podél aktivní trasy
  activeSafetyStats: { camerasCount: number; crossingsCount: number; hazardsCount?: number; havensCount?: number };
  setActiveSafetyStats: (stats: { camerasCount: number; crossingsCount: number; hazardsCount?: number; havensCount?: number }) => void;

  // Interaktivní centrování mapy na prvky trasy
  focusedFeatureTrigger: { featureType: 'camera' | 'traffic_light' | 'school' | 'hazard'; timestamp: number } | null;
  setFocusedFeatureTrigger: (trigger: { featureType: 'camera' | 'traffic_light' | 'school' | 'hazard'; timestamp: number } | null) => void;
};

const getInitialPairedCode = (): string | null => {
  if (typeof window === 'undefined') return null;
  return localStorage.getItem('safepath_paired_child_code') || null;
};

const getInitialMyChildCode = (): string | null => {
  if (typeof window === 'undefined') return null;
  return localStorage.getItem('safepath_child_code') || null;
};

export const useAppStore = create<AppState>((set) => ({
  childLocation: null,
  setChildLocation: (loc) => set((state) => {
    if (state.childLocation === loc) return state;
    if (state.childLocation && loc && state.childLocation.lat === loc.lat && state.childLocation.lng === loc.lng) {
      return state;
    }
    return { childLocation: loc };
  }),

  activeMode: 'parent',
  setActiveMode: (mode) => set((state) => (state.activeMode === mode ? state : { activeMode: mode })),

  isSimulating: false,
  setIsSimulating: (sim) => set({ isSimulating: sim }),
  
  simulationProgress: 0,
  setSimulationProgress: (prog) => set({ simulationProgress: prog }),
  
  childStatus: 'ON_ROUTE',
  setChildStatus: (status) => set({ childStatus: status }),
  
  deviationTimer: 0,
  setDeviationTimer: (timer) => set({ deviationTimer: timer }),

  activeSafeHaven: null,
  setActiveSafeHaven: (haven) => set({ activeSafeHaven: haven }),

  heightenedVigilance: false,
  setHeightenedVigilance: (val) => set({ heightenedVigilance: val }),

  pairedChildCode: getInitialPairedCode(),
  setPairedChildCode: (code) => {
    if (typeof window !== 'undefined') {
      if (code) {
        localStorage.setItem('safepath_paired_child_code', code);
      } else {
        localStorage.removeItem('safepath_paired_child_code');
      }
    }
    set({ pairedChildCode: code });
  },

  childSession: null,
  setChildSession: (session) => set({ childSession: session }),

  myChildCode: getInitialMyChildCode(),
  setMyChildCode: (code) => {
    if (typeof window !== 'undefined') {
      if (code) {
        localStorage.setItem('safepath_child_code', code);
      } else {
        localStorage.removeItem('safepath_child_code');
      }
    }
    set({ myChildCode: code });
  },

  currentUser: null,
  setCurrentUser: (user) => set({ currentUser: user }),

  pairedChildrenList: [],
  setPairedChildrenList: (list) => set((state) => {
    const prev = state.pairedChildrenList;
    if (prev.length === list.length && prev.every((item, idx) => item === list[idx])) {
      return state;
    }
    return { pairedChildrenList: list };
  }),

  activeSafetyStats: { camerasCount: 0, crossingsCount: 0, hazardsCount: 0, havensCount: 0 },
  setActiveSafetyStats: (stats) => set((state) => {
    const prev = state.activeSafetyStats;
    if (
      prev.camerasCount === stats.camerasCount &&
      prev.crossingsCount === stats.crossingsCount &&
      (prev.hazardsCount ?? 0) === (stats.hazardsCount ?? 0) &&
      (prev.havensCount ?? 0) === (stats.havensCount ?? 0)
    ) {
      return state;
    }
    return { activeSafetyStats: stats };
  }),

  focusedFeatureTrigger: null,
  setFocusedFeatureTrigger: (trigger) => set({ focusedFeatureTrigger: trigger }),
}));
