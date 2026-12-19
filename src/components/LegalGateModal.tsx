import React, { useState } from 'react';
import { PrivacyModal } from './PrivacyModal';

export const TERMS_ACCEPTED_STORAGE_KEY = 'termsAcceptedV1';

export function hasAcceptedTermsV1(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    return window.localStorage.getItem(TERMS_ACCEPTED_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function LegalGateModal({ onAccepted }: { onAccepted?: () => void }) {
  const [isOpen, setIsOpen] = useState<boolean>(() => !hasAcceptedTermsV1());
  const [isChecked, setIsChecked] = useState<boolean>(false);
  const [legalModalTab, setLegalModalTab] = useState<'privacy' | 'terms' | null>(null);

  if (!isOpen) return null;

  const handleContinue = () => {
    if (!isChecked) return;
    try {
      window.localStorage.setItem(TERMS_ACCEPTED_STORAGE_KEY, 'true');
    } catch {
      // Ignorovat chybu úložiště
    }
    setIsOpen(false);
    onAccepted?.();
  };

  return (
    <>
      <div
        className="fixed inset-0 z-[99999] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 font-sans pointer-events-auto overflow-y-auto touch-manipulation"
        role="dialog"
        aria-modal="true"
        aria-label="Souhlas s podmínkami užívání SafePath"
      >
        <div className="w-full max-w-lg bg-slate-900 border border-slate-700/90 rounded-3xl p-5 sm:p-7 shadow-2xl space-y-5">
          <div className="flex items-center gap-3">
            <img
              src="/icons/icon-192.png"
              alt="SafePath logo"
              className="w-9 h-9 rounded-xl border border-slate-700 object-cover shrink-0"
            />
            <div>
              <h2 className="text-lg sm:text-xl font-black text-white leading-tight">
                SafePath – Důležité upozornění
              </h2>
              <p className="text-[11px] font-semibold text-emerald-400 uppercase tracking-wider">
                Právní podmínky a ochrana soukromí
              </p>
            </div>
          </div>

          <label className="flex items-start gap-3 p-4 rounded-2xl bg-slate-950/80 border border-slate-800 hover:border-slate-700 cursor-pointer select-none transition-colors touch-manipulation">
            <input
              type="checkbox"
              checked={isChecked}
              onChange={(e) => setIsChecked(e.target.checked)}
              className="mt-0.5 h-5 w-5 min-w-[20px] min-h-[20px] rounded border-slate-600 bg-slate-900 text-emerald-500 focus:ring-emerald-500 shrink-0 cursor-pointer touch-manipulation"
            />
            <span className="text-xs sm:text-[13px] text-slate-200 leading-relaxed">
              Souhlasím s{' '}
              <button
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setLegalModalTab('terms');
                }}
                className="text-emerald-400 hover:text-emerald-300 underline font-bold"
              >
                Podmínkami užívání
              </button>{' '}
              a{' '}
              <button
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setLegalModalTab('privacy');
                }}
                className="text-emerald-400 hover:text-emerald-300 underline font-bold"
              >
                Zásadami ochrany soukromí
              </button>
              . Beru na vědomí, že SafePath je pouze orientační pomůcka, nenahrazuje dohled zákonného zástupce, pravidla silničního provozu ani tísňové linky (112/158) a za bezpečnost dítěte nesu plnou odpovědnost.
            </span>
          </label>

          <button
            type="button"
            disabled={!isChecked}
            onClick={handleContinue}
            className="w-full py-3.5 px-5 rounded-2xl bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-800 disabled:text-slate-500 disabled:border-slate-700 text-white font-extrabold text-sm border border-emerald-400 shadow-lg transition-all active:scale-[0.99] disabled:cursor-not-allowed"
          >
            Pokračovat
          </button>
        </div>
      </div>

      <PrivacyModal
        isOpen={legalModalTab !== null}
        initialTab={legalModalTab || 'privacy'}
        onClose={() => setLegalModalTab(null)}
      />
    </>
  );
}

export default LegalGateModal;
