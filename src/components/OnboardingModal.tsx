import React, { useEffect, useState } from 'react';

export const ONBOARDING_STORAGE_KEY = 'safepath_onboarding_seen';

interface OnboardingModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const ONBOARDING_STEPS = [
  {
    badge: '1 / 3 • Bezpečné koridory',
    icon: '💡',
    title: 'Osvětlené a kamerami hlídané trasy',
    description:
      'SafePath automaticky porovnává chůzi i MHD+pěšky, vyhýbá se rizikovým křižovatkám a po setmění upřednostňuje veřejně osvětlené třídy a zastávky s kamerami MKS.'
  },
  {
    badge: '2 / 3 • Zamčený dětský režim',
    icon: '🧒',
    title: 'Odeslání trasy dítěti na jedno kliknutí',
    description:
      'Kliknutím na „Odeslat trasu dítěti“ zkopírujete sdílecí odkaz do telefonu dítěte. Dětská navigace ukazuje jen jednoduché kroky a opuštění režimu je chráněno 4místným rodičovským PINem (výchozí 1234).'
  },
  {
    badge: '3 / 3 • Okamžitá pomoc',
    icon: '🛡️',
    title: 'SOS tlačítko a nejbližší Safe Haven',
    description:
      'V nouzi stačí klepnout na červené tlačítko SAFE HAVEN (SOS). Mapa okamžitě skryje ostatní čáry, ukáže nejkratší cestu k nejbližší služebně PČR, nonstop recepci nebo lékárně a nabídne rychlé volání 158 i rodiče.'
  }
] as const;

export function OnboardingModal({ isOpen, onClose }: OnboardingModalProps) {
  const [stepIndex, setStepIndex] = useState(0);

  useEffect(() => {
    if (isOpen) {
      setStepIndex(0);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const current = ONBOARDING_STEPS[stepIndex];
  const isLast = stepIndex === ONBOARDING_STEPS.length - 1;

  const handleFinish = () => {
    try {
      window.localStorage.setItem(ONBOARDING_STORAGE_KEY, 'true');
    } catch {
      // ignore storage errors
    }
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-[10040] bg-slate-950/90 flex items-center justify-center p-4 pointer-events-auto"
      role="dialog"
      aria-modal="true"
      aria-label="Průvodce aplikací SafePath"
      onClick={handleFinish}
    >
      <div
        className="w-full max-w-md bg-slate-900 border-2 border-slate-700 rounded-3xl p-5 sm:p-6 shadow-2xl space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <img
              src="/icons/icon-192.png"
              alt="SafePath"
              className="w-7 h-7 rounded-lg border border-slate-700"
            />
            <span className="text-xs font-extrabold uppercase tracking-wider text-emerald-400">
              {current.badge}
            </span>
          </div>
          <button
            type="button"
            onClick={handleFinish}
            className="text-xs font-bold text-slate-400 hover:text-white px-2.5 py-1 rounded-lg hover:bg-slate-800 transition-colors"
          >
            Přeskočit
          </button>
        </div>

        <div className="p-4 rounded-2xl bg-slate-800/80 border border-slate-700/80 space-y-2.5">
          <div className="w-12 h-12 rounded-2xl bg-emerald-600/20 border border-emerald-500/40 flex items-center justify-center text-2xl">
            {current.icon}
          </div>
          <h3 className="text-lg font-extrabold text-white leading-snug">
            {current.title}
          </h3>
          <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
            {current.description}
          </p>
        </div>

        {/* Indikátory kroků */}
        <div className="flex items-center gap-1.5">
          {ONBOARDING_STEPS.map((step, idx) => (
            <button
              key={step.badge}
              type="button"
              onClick={() => setStepIndex(idx)}
              className={`h-1.5 rounded-full flex-1 transition-all ${
                idx === stepIndex ? 'bg-emerald-400' : 'bg-slate-700 hover:bg-slate-600'
              }`}
              aria-label={`Krok ${idx + 1}`}
            />
          ))}
        </div>

        <div className="flex items-center justify-between gap-2 pt-1">
          {stepIndex > 0 ? (
            <button
              type="button"
              onClick={() => setStepIndex((i) => Math.max(0, i - 1))}
              className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold border border-slate-700"
            >
              ← Zpět
            </button>
          ) : (
            <div />
          )}

          {isLast ? (
            <button
              type="button"
              onClick={handleFinish}
              className="flex-1 sm:flex-none px-5 py-2.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white text-xs sm:text-sm font-extrabold border border-emerald-400 shadow-lg"
            >
              Začít používat SafePath ✓
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setStepIndex((i) => Math.min(ONBOARDING_STEPS.length - 1, i + 1))}
              className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs sm:text-sm font-extrabold border border-emerald-400 shadow-lg"
            >
              Další →
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
