import React, { useEffect, useRef, useState } from 'react';
import { Camera, ChevronDown, ChevronUp, Download, Move3d, Sparkles, Video } from 'lucide-react';
import { ambientSynth } from '../audio/ambientSynth';
import { CameraMode } from '../types/scene';

interface CinematicDockProps {
  dedication: string;
  subtitle: string;
  accentColor: string;
  cameraMode: CameraMode;
  isMuted: boolean;
  onToggleCameraMode: () => void;
  onTriggerWish: () => void;
  onSavePostcard: () => void;
}

export const CinematicDock: React.FC<CinematicDockProps> = ({
  dedication,
  subtitle,
  accentColor,
  cameraMode,
  isMuted,
  onToggleCameraMode,
  onTriggerWish,
  onSavePostcard,
}) => {
  const [collapsed, setCollapsed] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 640 : false
  );
  const [savedNotice, setSavedNotice] = useState(false);
  const [wishPulse, setWishPulse] = useState(false);
  const eqCanvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (collapsed) return;
    const canvas = eqCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cssW = 76;
    const cssH = 20;
    canvas.width = Math.floor(cssW * dpr);
    canvas.height = Math.floor(cssH * dpr);

    const barCount = 12;
    const smoothBars = new Float32Array(barCount);
    let rafId = 0;

    const draw = (now: number) => {
      const freq = ambientSynth.getFrequencyData();
      const t = now * 0.003;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, cssW, cssH);

      const gap = 2.5;
      const barW = (cssW - gap * (barCount - 1)) / barCount;

      for (let i = 0; i < barCount; i++) {
        const binIndex = Math.min(
          freq.length - 1,
          Math.floor((i / barCount) * (freq.length * 0.72))
        );
        const raw = isMuted ? 0 : freq[binIndex] / 255;
        const idle = isMuted ? 0.08 : 0.14 + 0.08 * Math.sin(t + i * 0.55);
        const target = Math.max(idle, raw);
        smoothBars[i] += (target - smoothBars[i]) * 0.24;

        const barH = Math.max(2.5, smoothBars[i] * (cssH - 3));
        const x = i * (barW + gap);
        const y = cssH - barH;

        const grad = ctx.createLinearGradient(0, cssH, 0, y);
        grad.addColorStop(0, 'rgba(245, 208, 122, 0.45)');
        grad.addColorStop(1, accentColor);
        ctx.fillStyle = grad;

        ctx.beginPath();
        ctx.roundRect(x, y, barW, barH, 1.5);
        ctx.fill();
      }

      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, [collapsed, isMuted, accentColor]);

  const handleWish = () => {
    setWishPulse(true);
    onTriggerWish();
    window.setTimeout(() => setWishPulse(false), 550);
  };

  const handleSave = () => {
    onSavePostcard();
    setSavedNotice(true);
    window.setTimeout(() => setSavedNotice(false), 2200);
  };

  if (collapsed) {
    return (
      <div className="pointer-events-none fixed bottom-2.5 inset-x-0 z-30 flex justify-center px-3">
        <button
          type="button"
          onClick={() => setCollapsed(false)}
          aria-label="Mostrar controles de director"
          className="pointer-events-auto inline-flex items-center gap-1.5 rounded-full border border-white/12 bg-[#050811]/60 px-3.5 py-1 text-[11px] text-amber-100 shadow-lg backdrop-blur-md transition hover:border-amber-300/35 hover:bg-[#090e1c]/80"
        >
          <Sparkles className="h-3 w-3 text-amber-300" />
          <span>Controles</span>
          <ChevronUp className="h-3 w-3 text-slate-400" />
        </button>
      </div>
    );
  }

  return (
    <aside
      aria-label="Panel flotante de director"
      className="pointer-events-none fixed bottom-2.5 inset-x-2.5 z-30 flex justify-center sm:bottom-3 sm:inset-x-4"
    >
      <div className="pointer-events-auto relative w-full max-w-3xl rounded-2xl border border-white/10 bg-[#050811]/55 px-3 py-1.5 shadow-2xl shadow-black/60 backdrop-blur-xl sm:px-4 sm:py-2">
        <button
          type="button"
          onClick={() => setCollapsed(true)}
          title="Modo cine (ocultar barra)"
          aria-label="Ocultar barra inferior"
          className="absolute -top-2.5 right-3.5 inline-flex h-5 w-5 items-center justify-center rounded-full border border-white/12 bg-[#080d1a] text-slate-300 shadow transition hover:border-amber-200/40 hover:text-white"
        >
          <ChevronDown className="h-3 w-3" />
        </button>

        <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between md:gap-3">
          {/* Dedication + Compact Audio Visualizer */}
          <div className="flex min-w-0 items-center justify-between gap-2.5 md:flex-1">
            <div className="min-w-0">
              <p className="font-display text-[11px] leading-snug font-semibold tracking-wide text-amber-100/95 sm:text-xs">
                {dedication}
              </p>
              <p className="font-serif-italic truncate text-[10px] italic text-slate-300/75 sm:text-[11px]">
                {subtitle}
              </p>
            </div>

            <div className="flex shrink-0 items-center rounded-lg border border-white/8 bg-black/25 px-2 py-1">
              <canvas
                ref={eqCanvasRef}
                aria-label="Visualizador de audio"
                className="block h-[20px] w-[76px]"
              />
            </div>
          </div>

          {/* Director Controls */}
          <div className="flex flex-wrap items-center justify-between gap-1.5 sm:justify-end">
            <button
              type="button"
              onClick={onToggleCameraMode}
              title={
                cameraMode === 'auto'
                  ? 'Cámara automática activa (clic para cámara libre)'
                  : 'Cámara libre activa (clic para cámara automática)'
              }
              className={`inline-flex flex-1 items-center justify-center gap-1 whitespace-nowrap rounded-xl border px-2.5 py-1 text-[11px] font-medium transition sm:flex-initial ${
                cameraMode === 'free'
                  ? 'border-sky-300/40 bg-sky-400/15 text-sky-100'
                  : 'border-white/10 bg-white/4 text-slate-200 hover:border-white/20 hover:bg-white/10'
              }`}
            >
              {cameraMode === 'auto' ? (
                <>
                  <Video className="h-3 w-3 text-amber-300" />
                  <span>Cámara Auto</span>
                </>
              ) : (
                <>
                  <Move3d className="h-3 w-3 text-sky-300" />
                  <span>Cámara Libre</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleWish}
              className={`inline-flex flex-1 items-center justify-center gap-1 whitespace-nowrap rounded-xl border px-3 py-1 text-[11px] font-semibold transition sm:flex-initial ${
                wishPulse
                  ? 'scale-95 border-amber-200 bg-amber-300 text-slate-950 shadow-lg shadow-amber-400/35'
                  : 'border-amber-300/40 bg-gradient-to-r from-amber-300/22 to-yellow-300/18 text-amber-100 hover:border-amber-200/65 hover:from-amber-300/32 hover:to-yellow-300/28'
              }`}
            >
              <Sparkles className="h-3 w-3 text-amber-300" />
              <span>Deseo ✨</span>
            </button>

            <button
              type="button"
              onClick={handleSave}
              title="Guardar Postal HD (PNG)"
              className={`inline-flex flex-1 items-center justify-center gap-1 whitespace-nowrap rounded-xl border px-2.5 py-1 text-[11px] font-medium transition sm:flex-initial ${
                savedNotice
                  ? 'border-emerald-400/50 bg-emerald-400/20 text-emerald-100'
                  : 'border-white/10 bg-white/4 text-slate-200 hover:border-white/20 hover:bg-white/10'
              }`}
            >
              {savedNotice ? (
                <>
                  <Download className="h-3 w-3 text-emerald-300" />
                  <span>Guardada ✓</span>
                </>
              ) : (
                <>
                  <Camera className="h-3 w-3 text-slate-300" />
                  <span>Postal HD</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </aside>
  );
};
