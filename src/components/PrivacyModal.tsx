import React, { useEffect, useState } from 'react';

interface PrivacyModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialTab?: 'privacy' | 'terms';
}

export function PrivacyModal({ isOpen, onClose, initialTab = 'privacy' }: PrivacyModalProps) {
  const [activeTab, setActiveTab] = useState<'privacy' | 'terms'>(initialTab);

  useEffect(() => {
    if (isOpen) {
      setActiveTab(initialTab);
    }
  }, [isOpen, initialTab]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[10060] bg-slate-950/92 flex items-center justify-center p-3 sm:p-4 overflow-y-auto animate-fadeIn font-sans"
      role="dialog"
      aria-modal="true"
      aria-label="Ochrana soukromí a Podmínky užívání"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[calc(100vw-1.5rem)] sm:max-w-lg bg-slate-900 border border-slate-700/80 rounded-3xl p-4 sm:p-6 shadow-2xl relative text-white my-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          className="absolute top-4 right-4 sm:top-5 sm:right-5 text-slate-400 hover:text-white bg-slate-800/80 hover:bg-slate-700 w-9 h-9 min-w-[36px] min-h-[36px] rounded-full flex items-center justify-center transition-all border border-slate-700 text-sm font-bold active:scale-90"
          aria-label="Zavřít"
        >
          ✕
        </button>

        <div className="flex items-center gap-3 mb-4 pr-10">
          <div className="w-10 h-10 rounded-2xl bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center text-xl text-emerald-400 shrink-0">
            {activeTab === 'privacy' ? '🛡️' : '📜'}
          </div>
          <div>
            <h3 className="text-lg sm:text-xl font-black tracking-tight text-white">
              {activeTab === 'privacy' ? 'Zásady ochrany soukromí (GDPR)' : 'Podmínky užívání SafePath'}
            </h3>
            <span className="text-[11px] font-bold text-emerald-400 uppercase tracking-wider">
              {activeTab === 'privacy' ? 'Minimalizace dat • EU servery' : 'Právní doložka a odpovědnost'}
            </span>
          </div>
        </div>

        {/* Přepínač záložek */}
        <div className="grid grid-cols-2 gap-1.5 bg-slate-950 p-1 rounded-xl border border-slate-800 mb-4">
          <button
            type="button"
            onClick={() => setActiveTab('privacy')}
            className={`py-2 px-3 rounded-lg text-xs font-bold transition-colors ${
              activeTab === 'privacy'
                ? 'bg-emerald-600 text-white shadow'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            🛡️ Ochrana soukromí
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('terms')}
            className={`py-2 px-3 rounded-lg text-xs font-bold transition-colors ${
              activeTab === 'terms'
                ? 'bg-emerald-600 text-white shadow'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            📜 Podmínky užívání
          </button>
        </div>

        {activeTab === 'privacy' ? (
          <div className="space-y-3 text-xs text-slate-300 max-h-[58vh] overflow-y-auto pr-1">
            <div className="bg-slate-950/70 border border-slate-800 rounded-2xl p-3.5 flex items-start gap-3">
              <span className="text-lg shrink-0">📍</span>
              <div>
                <strong className="text-slate-100 block mb-0.5">Rozsah zpracovávaných údajů</strong>
                Zpracováváme pouze e-mail rodiče (pro přihlášení a párování) a aktuální GPS polohu zařízení dítěte v reálném čase. <strong>Neukládáme žádnou historii pohybu</strong> — v databázi se vždy přepisuje výhradně poslední známý bod.
              </div>
            </div>

            <div className="bg-slate-950/70 border border-slate-800 rounded-2xl p-3.5 flex items-start gap-3">
              <span className="text-lg shrink-0">🇪🇺</span>
              <div>
                <strong className="text-slate-100 block mb-0.5">Uložení dat v EU (Firebase)</strong>
                Veškerá provozní data jsou uložena na zabezpečených serverech Google Firebase v Evropské unii (region <span className="font-mono text-emerald-300">europe-west1</span>) s šifrovaným přenosem HTTPS/TLS.
              </div>
            </div>

            <div className="bg-slate-950/70 border border-slate-800 rounded-2xl p-3.5 flex items-start gap-3">
              <span className="text-lg shrink-0">🗑️</span>
              <div>
                <strong className="text-slate-100 block mb-0.5">Automatické mazání a práva uživatele</strong>
                Po ukončení navigace se poloha maže okamžitě; neaktivní sezení starší než 2 hodiny se odstraňují automaticky. Máte právo na přístup, opravu a okamžité smazání účtu i všech dat přímo v nastavení aplikace.
              </div>
            </div>

            <div className="bg-slate-950/70 border border-slate-800 rounded-2xl p-3.5 flex items-start gap-3">
              <span className="text-lg shrink-0">🔒</span>
              <div>
                <strong className="text-slate-100 block mb-0.5">Žádný prodej dat ani reklama</strong>
                Údaje nikdy nepředáváme třetím stranám pro marketing, profilování ani reklamní účely.
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-3 text-xs text-slate-300 max-h-[58vh] overflow-y-auto pr-1">
            <div className="bg-slate-950/70 border border-slate-800 rounded-2xl p-3.5 flex items-start gap-3">
              <span className="text-lg shrink-0">🧭</span>
              <div>
                <strong className="text-slate-100 block mb-0.5">Orientační charakter služby</strong>
                SafePath je asistenční a orientační pomůcka. Nenahrazuje osobní dohled zákonného zástupce, pravidla silničního provozu ani tísňové linky IZS (<strong>112 / 158</strong>). Za bezpečnost dítěte nese plnou odpovědnost zákonný zástupce.
              </div>
            </div>

            <div className="bg-slate-950/70 border border-slate-800 rounded-2xl p-3.5 flex items-start gap-3">
              <span className="text-lg shrink-0">💡</span>
              <div>
                <strong className="text-slate-100 block mb-0.5">Přesnost mapových a městských dat</strong>
                Informace o veřejném osvětlení, kamerách MKS, přechodech a rizikových místech vycházejí z veřejných a otevřených datasetů (OpenStreetMap, IPR/THMP Praha). Provozovatel neručí za jejich nepřetržitou aktuálnost v terénu.
              </div>
            </div>

            <div className="bg-slate-950/70 border border-slate-800 rounded-2xl p-3.5 flex items-start gap-3">
              <span className="text-lg shrink-0">📡</span>
              <div>
                <strong className="text-slate-100 block mb-0.5">Výpadky GPS, sítě a routování (OSRM)</strong>
                Přesnost polohy závisí na kvalitě GPS signálu zařízení a mobilního internetu. Provozovatel nenese odpovědnost za dočasné výpadky GPS, routovacích serverů (OSRM) ani za omezení přenosu polohy při zamčené obrazovce prohlížeče.
              </div>
            </div>
          </div>
        )}

        <div className="mt-5 pt-4 border-t border-slate-800 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="w-full sm:w-auto bg-emerald-600 hover:bg-emerald-500 text-white font-bold py-3 px-6 rounded-xl text-xs transition-all shadow-lg active:scale-95 min-h-[44px] flex items-center justify-center"
          >
            Rozumím a zavřít
          </button>
        </div>
      </div>
    </div>
  );
}

export default PrivacyModal;
