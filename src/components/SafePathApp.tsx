import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AuthModal } from './AuthModal';
import { ParentDashboard } from './ParentDashboard';
import { ChildCompanion } from './ChildCompanion';
import { ChildNavigationView } from './ChildNavigationView';
import { ResetPasswordModal } from './ResetPasswordModal';
import { SafePassCrisisPortal } from './SafePassCrisisPortal';
import { LegalGateModal } from './LegalGateModal';
import { useAppStore } from '../store/useAppStore';
import {
  ChildRouteUrlParams,
  clearChildParamsFromUrl,
  isChildUrlMode,
  parseChildRouteUrlParams
} from '../lib/childNavigation';

export type AppMode = 'map' | 'login' | 'parent' | 'child' | 'child_nav';

const readStoredMode = (): 'parent' | 'night_girl' => {
  if (typeof window === 'undefined') return 'parent';
  const mode = window.localStorage.getItem('safepath_mode');
  const validModes = ['parent', 'night_girl'];
  return validModes.includes(mode ?? '') ? (mode as 'parent' | 'night_girl') : 'parent';
};

export interface SafePathAppProps {
  routeData?: any;
  currentRouteData?: any;
  currentRoute?: any;
  onRouteCalculated?: (route: any) => void;
}

export default function SafePathApp({ 
  routeData: propRouteData,
  currentRouteData: propCurrentRouteData,
  currentRoute: propCurrentRoute, 
  onRouteCalculated: propOnRouteCalculated 
}: SafePathAppProps = {}) {
  const [internalRoute, setInternalRoute] = useState<any>(null);
  const currentRouteData = propRouteData ?? propCurrentRouteData ?? propCurrentRoute ?? internalRoute;
  const currentRoute = currentRouteData;
  const propOnRouteCalculatedRef = useRef(propOnRouteCalculated);
  propOnRouteCalculatedRef.current = propOnRouteCalculated;

  const handleRouteCalculated = useCallback((route: any) => {
    setInternalRoute(route);
    propOnRouteCalculatedRef.current?.(route);
  }, []);

  const [appMode, setAppMode] = useState<AppMode>(() => (isChildUrlMode() ? 'child_nav' : 'login'));
  const [childNavParams, setChildNavParams] = useState<ChildRouteUrlParams | null>(() => parseChildRouteUrlParams());
  const [parentSeed, setParentSeed] = useState<ChildRouteUrlParams | null>(null);
  const [initialProfiles, setInitialProfiles] = useState<string[]>(['parent']);
  const [resetCode, setResetCode] = useState<string | null>(null);
  const [safePassCode, setSafePassCode] = useState<string | null>(null);
  const [prefilledEmail, setPrefilledEmail] = useState<string>('');
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const setActiveMode = useAppStore((state) => state.setActiveMode);

  // Kontrola URL parametrů pro in-app reset hesla, dětskou navigaci nebo SafePass krizový portál
  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const urlParams = new URLSearchParams(window.location.search);
      const mode = urlParams.get('mode');
      const oobCode = urlParams.get('oobCode');
      const safepass = urlParams.get('safepass');

      if (safepass && safepass.trim().length > 0) {
        setSafePassCode(safepass.trim());
      } else if (mode === 'child') {
        setChildNavParams(parseChildRouteUrlParams(window.location.search));
        setAppMode('child_nav');
      } else if (mode === 'resetPassword') {
        if (oobCode && oobCode.trim().length > 0) {
          setResetCode(oobCode.trim());
        } else {
          // Pokud parametr mode=resetPassword neobsahuje platný ověřovací kód, okamžitě vyčisti URL
          window.history.replaceState({}, document.title, window.location.pathname);
        }
      }
    } catch (e) {
      console.warn('Chyba při čtení URL parametrů:', e);
    }
  }, []);

  useEffect(() => {
    const savedMode = readStoredMode();
    setInitialProfiles([savedMode]);
    setActiveMode(savedMode);
    window.localStorage.setItem('safepath_mode', savedMode);
  }, [setActiveMode]);

  // Automatické skrytí toast zprávy po 3.5 sekundách
  useEffect(() => {
    if (!toastMessage) return;
    const timer = setTimeout(() => {
      setToastMessage(null);
    }, 3500);
    return () => clearTimeout(timer);
  }, [toastMessage]);

  // Pokud návštěvník otevře odkaz ze SafePass QR kódu (?safepass=...), zobrazíme veřejný krizový záchranný portál
  if (safePassCode) {
    return (
      <SafePassCrisisPortal
        childCode={safePassCode}
        onContinueToApp={() => {
          setSafePassCode(null);
          setAppMode('login');
          if (typeof window !== 'undefined') {
            window.history.replaceState({}, document.title, window.location.pathname);
          }
        }}
      />
    );
  }

  // Pokud je v URL přítomen jednorázový kód pro reset hesla, zobrazíme moderní SafePath in-app modal
  if (resetCode) {
    return (
      <ResetPasswordModal
        oobCode={resetCode}
        onSuccess={(email) => {
          setPrefilledEmail(email);
          setToastMessage('Heslo bylo úspěšně změněno.');
          setResetCode(null);
          setAppMode('login');

          // Vyčištění URL parametrů
          if (typeof window !== 'undefined') {
            window.history.replaceState({}, document.title, window.location.pathname);
          }
        }}
        onClose={() => {
          setResetCode(null);
          setAppMode('login');

          // Okamžité vyčištění URL parametrů při zavření/zrušení
          if (typeof window !== 'undefined') {
            window.history.replaceState({}, document.title, window.location.pathname);
          }
        }}
      />
    );
  }

  return (
    <div className="relative min-h-screen">
      <LegalGateModal />
      {/* Plovoucí globální toast notifikace po úspěšném resetu (centrovaně nahoře, nekoliduje s UI) */}
      {toastMessage && (
        <div 
          className="fixed z-[2500] pointer-events-none flex justify-center w-full max-w-md px-4"
          style={{ top: '1rem', left: '50%', transform: 'translateX(-50%)' }}
        >
          <div className="bg-emerald-600/95 text-white px-5 py-3 rounded-2xl shadow-2xl border border-emerald-400 flex items-center gap-3 text-sm font-bold pointer-events-auto animate-fadeIn">
            <span className="text-lg">✅</span>
            <span>{toastMessage}</span>
            <button
              onClick={() => setToastMessage(null)}
              className="ml-2 hover:bg-emerald-700/60 p-1 rounded-lg text-emerald-100 transition-colors"
            >
              ✕
            </button>
          </div>
        </div>
      )}

      {appMode === 'login' && (
        <AuthModal
          onSelectMode={setAppMode}
          onSelectProfiles={setInitialProfiles}
          initialEmail={prefilledEmail}
          initialToastMessage={toastMessage || undefined}
        />
      )}

      {appMode === 'child' && (
        <ChildCompanion onBack={() => setAppMode('login')} />
      )}

      {appMode === 'child_nav' && (
        <ChildNavigationView
          routeParams={childNavParams}
          onReturnToParent={() => {
            clearChildParamsFromUrl();
            if (childNavParams) {
              setParentSeed(childNavParams);
            }
            setInitialProfiles(['parent']);
            setActiveMode('parent');
            setAppMode('parent');
          }}
        />
      )}

      {appMode !== 'login' && appMode !== 'child' && appMode !== 'child_nav' && (
        <ParentDashboard
          isPublic={true}
          initialProfiles={initialProfiles}
          initialChildSeed={parentSeed}
          onBackToMenu={() => setAppMode('login')}
          onLoginClick={() => setAppMode('login')}
          routeData={currentRouteData}
          currentRouteData={currentRouteData}
          currentRoute={currentRouteData}
          onRouteCalculated={handleRouteCalculated}
          onOpenChildPreview={(shareUrl) => {
            try {
              const u = new URL(shareUrl);
              window.history.pushState({}, document.title, u.toString());
              setChildNavParams(parseChildRouteUrlParams(u.search));
              setAppMode('child_nav');
            } catch (err) {
              console.warn('Nelze otevřít dětský náhled:', err);
            }
          }}
        />
      )}
    </div>
  );
}
