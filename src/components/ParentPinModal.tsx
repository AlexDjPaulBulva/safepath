import React, { useCallback, useEffect, useState } from 'react';
import { verifyParentPin } from '../lib/parentPin';

interface ParentPinModalProps {
  isOpen: boolean;
  onUnlock: () => void;
  onClose: () => void;
}

const KEYPAD_ROWS = [
  ['1', '2', '3'],
  ['4', '5', '6'],
  ['7', '8', '9'],
  ['clear', '0', 'backspace']
] as const;

/**
 * Tmavý ochranný modal s číselnou klávesnicí (0–9) bránící dítěti nechtěně opustit dětský režim.
 */
export function ParentPinModal({ isOpen, onUnlock, onClose }: ParentPinModalProps) {
  const [digits, setDigits] = useState<string>('');
  const [errorText, setErrorText] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) {
      setDigits('');
      setErrorText(null);
    }
  }, [isOpen]);

  const handleDigit = useCallback((d: string) => {
    setErrorText(null);
    setDigits((prev) => {
      if (prev.length >= 4) return prev;
      const next = prev + d;
      if (next.length === 4) {
        if (verifyParentPin(next)) {
          setTimeout(() => onUnlock(), 80);
        } else {
          setTimeout(() => {
            setErrorText('Nesprávný PIN, zkuste to znovu.');
            setDigits('');
          }, 160);
        }
      }
      return next;
    });
  }, [onUnlock]);

  const handleBackspace = useCallback(() => {
    setErrorText(null);
    setDigits((prev) => prev.slice(0, -1));
  }, []);

  const handleClear = useCallback(() => {
    setErrorText(null);
    setDigits('');
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (/^\d$/.test(e.key)) {
        e.preventDefault();
        handleDigit(e.key);
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        handleBackspace();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, handleDigit, handleBackspace, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[10050] bg-slate-950/90 flex items-center justify-center p-4 pointer-events-auto"
      role="dialog"
      aria-modal="true"
      aria-label="Rodičovský PIN"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xs sm:max-w-sm bg-slate-900 border-2 border-slate-700 rounded-3xl p-5 shadow-2xl space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <h3 className="text-base font-extrabold text-white flex items-center gap-2">
              <span>🔐</span>
              <span>Rodičovský PIN</span>
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Pro návrat do rodičovského režimu zadejte 4místný PIN.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-white px-2.5 py-1 rounded-lg bg-slate-800 border border-slate-700 text-xs font-bold"
            aria-label="Zavřít"
          >
            ✕
          </button>
        </div>

        {/* 4 sloty pro PIN */}
        <div className="flex items-center justify-center gap-3 py-1" aria-label="Zadané číslice PINu">
          {[0, 1, 2, 3].map((idx) => {
            const filled = idx < digits.length;
            return (
              <div
                key={idx}
                className={`w-11 h-12 rounded-xl border-2 flex items-center justify-center text-xl font-black transition-all ${
                  errorText
                    ? 'border-red-500 bg-red-950/40 text-red-300'
                    : filled
                      ? 'border-emerald-400 bg-emerald-950/40 text-white'
                      : 'border-slate-700 bg-slate-950 text-slate-600'
                }`}
              >
                {filled ? '●' : '·'}
              </div>
            );
          })}
        </div>

        {errorText ? (
          <div className="text-center text-xs font-bold text-red-400" role="alert">
            {errorText}
          </div>
        ) : (
          <div className="text-center text-[11px] text-slate-500">
            Výchozí PIN pro testování: <span className="font-mono text-slate-300 font-bold">1234</span>
          </div>
        )}

        {/* Velká číselná klávesnice 0–9 */}
        <div className="grid grid-cols-3 gap-2.5">
          {KEYPAD_ROWS.flat().map((key) => {
            if (key === 'clear') {
              return (
                <button
                  key={key}
                  type="button"
                  onClick={handleClear}
                  className="min-h-[54px] rounded-2xl bg-slate-800/80 hover:bg-slate-700 text-slate-300 font-bold text-xs border border-slate-700 active:scale-95 transition-transform"
                >
                  Smazat
                </button>
              );
            }
            if (key === 'backspace') {
              return (
                <button
                  key={key}
                  type="button"
                  onClick={handleBackspace}
                  className="min-h-[54px] rounded-2xl bg-slate-800/80 hover:bg-slate-700 text-slate-200 font-extrabold text-lg border border-slate-700 active:scale-95 transition-transform"
                  aria-label="Smazat poslední číslici"
                >
                  ⌫
                </button>
              );
            }
            return (
              <button
                key={key}
                type="button"
                onClick={() => handleDigit(key)}
                className="min-h-[54px] rounded-2xl bg-slate-800 hover:bg-slate-700 text-white font-extrabold text-xl border border-slate-600/80 shadow-md active:scale-95 active:bg-emerald-700 transition-all"
              >
                {key}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={onClose}
          className="w-full py-2.5 rounded-xl bg-slate-800/90 hover:bg-slate-800 text-slate-300 text-xs font-bold border border-slate-700"
        >
          Zůstat v dětském režimu
        </button>
      </div>
    </div>
  );
}
