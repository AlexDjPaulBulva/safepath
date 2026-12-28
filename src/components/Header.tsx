import React from 'react';

interface HeaderProps {
  activeProfiles: string[];
  onOpenModeModal: () => void;
  onBackToMenu?: () => void;
  onOpenSafePass?: () => void;
}

export function Header({ activeProfiles, onOpenModeModal, onBackToMenu, onOpenSafePass }: HeaderProps) {
  const isChild = activeProfiles.length === 1 && activeProfiles.includes('parent');
  const isNightGirl = activeProfiles.length === 1 && activeProfiles.includes('night_girl');
  const isCombined = activeProfiles.length > 1;

  const handleBack = () => {
    if (onBackToMenu) {
      onBackToMenu();
    } else {
      onOpenModeModal();
    }
  };

  return (
    <>
      {/* Mobilní elegantní tlačítko Zpět (←) do hlavního menu */}
      <div 
        className="md:hidden fixed z-[1050] transition-all pointer-events-auto"
        style={{
          top: 'calc(0.75rem + env(safe-area-inset-top, 0px))',
          left: 'calc(0.75rem + env(safe-area-inset-left, 0px))'
        }}
      >
        <button
          onClick={handleBack}
          className="w-12 h-12 min-w-[44px] min-h-[44px] rounded-full flex items-center justify-center text-white border border-slate-700/80 shadow-2xl active:scale-90 transition-all select-none"
          style={{ backgroundColor: 'rgba(15, 23, 42, 0.85)' }}
          title="Zpět do hlavního menu / výběr režimu"
          aria-label="Zpět do hlavního menu"
        >
          {/* ArrowLeft ikona */}
          <svg 
            className="w-5 h-5 text-slate-200" 
            viewBox="0 0 24 24" 
            fill="none" 
            stroke="currentColor" 
            strokeWidth="2.5" 
            strokeLinecap="round" 
            strokeLinejoin="round"
          >
            <line x1="19" y1="12" x2="5" y2="12"></line>
            <polyline points="12 19 5 12 12 5"></polyline>
          </svg>
        </button>
      </div>

      {/* Mobilní kompaktní QR tlačítko (bez duplicitního odznaku SafePath) */}
      {onOpenSafePass && (
        <div
          className="md:hidden fixed z-[1050] transition-all pointer-events-auto"
          style={{
            top: 'calc(0.75rem + env(safe-area-inset-top, 0px))',
            right: 'calc(0.75rem + env(safe-area-inset-right, 0px))'
          }}
        >
          <button
            type="button"
            onClick={onOpenSafePass}
            className="w-11 h-11 min-w-[44px] min-h-[44px] rounded-full flex items-center justify-center text-emerald-300 border border-emerald-500/70 shadow-2xl active:scale-90 transition-all select-none"
            style={{ backgroundColor: 'rgba(15, 23, 42, 0.88)' }}
            title="Zobrazit QR kartičku SafePath"
            aria-label="Zobrazit QR kartičku SafePath"
          >
            <svg
              className="w-5 h-5"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <rect x="3" y="3" width="7" height="7" rx="1" />
              <rect x="14" y="3" width="7" height="7" rx="1" />
              <rect x="3" y="14" width="7" height="7" rx="1" />
              <path d="M14 14h3v3h-3z" />
              <path d="M21 14v.01" />
              <path d="M21 21h-4" />
              <path d="M14 21v-1" />
              <path d="M21 18h-1" />
            </svg>
          </button>
        </div>
      )}

      {/* Desktopová lišta přepínače režimu (bez duplicitního odznaku SafePath — logo je v levém panelu) */}
      <div className="hidden md:flex absolute top-4 right-4 z-[1000] items-center gap-2 pointer-events-auto">
        <button 
          onClick={onOpenModeModal}
          className="bg-slate-800/95 hover:bg-slate-700 text-white font-bold py-2.5 px-6 rounded-xl shadow-lg transition-all border border-slate-600 flex items-center gap-2"
        >
          {isChild && '👨‍👧 Režim: Malé děti'}
          {isNightGirl && '🌙 Režim: Dívky 14+'}
          {isCombined && `🔄 Režim: Kombinovaný (${activeProfiles.length})`}
          <span className="ml-2 text-xs text-slate-400">▼ Změnit</span>
        </button>
      </div>
    </>
  );
}

export default Header;
