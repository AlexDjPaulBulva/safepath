import React, { useEffect, useState } from 'react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

const DISMISS_STORAGE_KEY = 'safepath_pwa_install_dismissed';

export function PwaInstallBanner() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [showInstructions, setShowInstructions] = useState(false);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIos, setIsIos] = useState(false);
  const [isDismissed, setIsDismissed] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return window.localStorage.getItem(DISMISS_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const standalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      Boolean((window.navigator as any).standalone);
    if (standalone) {
      setIsInstalled(true);
      return;
    }

    const ua = window.navigator.userAgent || '';
    setIsIos(/iPhone|iPad|iPod/i.test(ua));

    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    const handleInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstall);
    window.addEventListener('appinstalled', handleInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
      window.removeEventListener('appinstalled', handleInstalled);
    };
  }, []);

  if (isInstalled || isDismissed) return null;

  const handleInstallClick = async () => {
    if (deferredPrompt) {
      try {
        await deferredPrompt.prompt();
        const choice = await deferredPrompt.userChoice;
        if (choice.outcome === 'accepted') {
          setIsInstalled(true);
        }
        setDeferredPrompt(null);
        return;
      } catch {
        // Fallback na textový návod níže
      }
    }
    setShowInstructions((v) => !v);
  };

  return (
    <div className="p-2.5 rounded-xl bg-slate-800/75 border border-slate-700/80 space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={handleInstallClick}
          className="flex-1 text-left text-xs font-bold text-teal-300 hover:text-teal-200 flex items-center gap-1.5 transition-colors"
        >
          <span>📲</span>
          <span>Nainstalovat aplikaci na mobil</span>
        </button>
        <button
          type="button"
          onClick={() => {
            setIsDismissed(true);
            try {
              window.localStorage.setItem(DISMISS_STORAGE_KEY, 'true');
            } catch {
              // ignore
            }
          }}
          className="text-slate-500 hover:text-slate-300 text-[11px] px-1"
          aria-label="Skrýt návod k instalaci"
          title="Skrýt"
        >
          ✕
        </button>
      </div>

      {showInstructions && (
        <div className="text-[11px] text-slate-300 leading-snug bg-slate-900/85 border border-slate-700/70 rounded-lg p-2">
          {isIos ? (
            <>
              <div>1. V Safari klepněte dole na ikonu <b>Sdílet</b> (čtvereček se šipkou).</div>
              <div>2. Zvolte <b>Přidat na plochu</b> a potvrďte.</div>
            </>
          ) : (
            <>
              <div>1. V prohlížeči Chrome otevřete menu <b>(⋮)</b> vpravo nahoře.</div>
              <div>2. Klepněte na <b>Přidat na plochu</b> / <b>Nainstalovat aplikaci</b>.</div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
