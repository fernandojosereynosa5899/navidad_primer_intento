import React from 'react';
import { Pencil, RotateCcw, Volume2, VolumeX } from 'lucide-react';
import { SceneDescriptor, SceneId } from '../types/scene';

interface TopNavBarProps {
  scenes: SceneDescriptor[];
  activeSceneId: SceneId;
  recipientName: string;
  isMuted: boolean;
  onSelectScene: (id: SceneId) => void;
  onResetScene: () => void;
  onToggleMute: () => void;
  onEditRecipient: () => void;
}

function getFirstName(fullName: string): string {
  const trimmed = fullName.trim();
  if (!trimmed) return 'Ti';
  return trimmed.split(/\s+/)[0] || trimmed;
}

export const TopNavBar: React.FC<TopNavBarProps> = ({
  scenes,
  activeSceneId,
  recipientName,
  isMuted,
  onSelectScene,
  onResetScene,
  onToggleMute,
  onEditRecipient,
}) => {
  const displayName = getFirstName(recipientName);

  return (
    <header className="pointer-events-none fixed top-2.5 inset-x-2.5 z-30 flex justify-center sm:top-3 sm:inset-x-4">
      <div className="pointer-events-auto flex w-full max-w-5xl items-center justify-between gap-2 rounded-2xl border border-white/8 bg-[#050811]/48 px-2.5 py-1.5 shadow-xl shadow-black/45 backdrop-blur-lg sm:px-3.5">
        <nav
          aria-label="Escenas navideñas"
          className="no-scrollbar flex min-w-0 flex-1 items-center gap-1 overflow-x-auto sm:gap-1.5"
        >
          {scenes.map((scene, idx) => {
            const active = scene.id === activeSceneId;
            return (
              <button
                key={scene.id}
                type="button"
                onClick={() => onSelectScene(scene.id)}
                className={`flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border px-2.5 py-1 text-xs transition sm:px-3 ${
                  active
                    ? 'border-amber-200/25 bg-white/10 text-amber-50'
                    : 'border-transparent bg-transparent text-slate-300/75 hover:border-white/10 hover:bg-white/5 hover:text-white'
                }`}
              >
                <span
                  className="h-1.5 w-1.5 shrink-0 rounded-full transition-transform"
                  style={{
                    backgroundColor: scene.accentColor,
                    boxShadow: active ? `0 0 8px ${scene.accentColor}` : 'none',
                    opacity: active ? 1 : 0.48,
                  }}
                />
                <span className="font-medium tracking-tight">
                  <span className="mr-1 hidden text-slate-400/80 md:inline">{idx + 1}.</span>
                  {scene.tabLabel}
                </span>
              </button>
            );
          })}
        </nav>

        <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
          <button
            type="button"
            onClick={onEditRecipient}
            title={`Editar destinatario (${recipientName})`}
            aria-label="Editar destinatario"
            className="inline-flex max-w-[140px] items-center gap-1.5 rounded-xl border border-white/8 bg-white/4 px-2.5 py-1 text-xs text-slate-200 transition hover:border-amber-200/35 hover:bg-white/10 sm:max-w-[200px]"
          >
            <span className="font-display truncate font-medium tracking-wide text-amber-100/95">
              {displayName}
            </span>
            <Pencil className="h-3 w-3 shrink-0 text-amber-300/75" />
          </button>

          <button
            type="button"
            onClick={onResetScene}
            title="Reiniciar escena"
            aria-label="Reiniciar escena"
            className="inline-flex shrink-0 items-center justify-center rounded-xl border border-white/8 bg-white/4 p-1.5 text-slate-300 transition hover:border-white/20 hover:bg-white/10 hover:text-white"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={onToggleMute}
            title={isMuted ? 'Activar audio' : 'Silenciar audio'}
            aria-label={isMuted ? 'Activar audio' : 'Silenciar audio'}
            className={`inline-flex shrink-0 items-center justify-center rounded-xl border p-1.5 transition ${
              !isMuted
                ? 'border-amber-300/30 bg-amber-300/12 text-amber-200 hover:bg-amber-300/20'
                : 'border-white/8 bg-white/4 text-slate-400 hover:border-white/20 hover:text-white'
            }`}
          >
            {isMuted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
          </button>
        </div>
      </div>
    </header>
  );
};
