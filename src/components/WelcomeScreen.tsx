import React, { useEffect, useRef, useState } from 'react';
import { Sparkles } from 'lucide-react';

interface WelcomeScreenProps {
  initialName: string;
  onStart: (name: string) => void;
}

interface BokehParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  alpha: number;
  hue: number;
  phase: number;
}

export const WelcomeScreen: React.FC<WelcomeScreenProps> = ({ initialName, onStart }) => {
  const [nameInput, setNameInput] = useState(initialName);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
    };
    resize();
    window.addEventListener('resize', resize);

    const count = Math.min(95, Math.max(42, Math.floor((width * height) / 17000)));
    const particles: BokehParticle[] = Array.from({ length: count }, (_, i) => ({
      x: Math.random() * width,
      y: Math.random() * height,
      vx: (Math.random() - 0.5) * 10,
      vy: -8 - Math.random() * 16,
      radius: i % 5 === 0 ? 18 + Math.random() * 24 : 2.2 + Math.random() * 5.5,
      alpha: i % 5 === 0 ? 0.05 + Math.random() * 0.08 : 0.25 + Math.random() * 0.55,
      hue: i % 4 === 0 ? 44 : i % 4 === 1 ? 36 : 195,
      phase: Math.random() * Math.PI * 2,
    }));

    let rafId = 0;
    let lastTime = performance.now();

    const frame = (now: number) => {
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;
      const t = now * 0.001;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // Deep nocturnal radial sky background
      const bg = ctx.createRadialGradient(
        width * 0.5,
        height * 0.42,
        20,
        width * 0.5,
        height * 0.5,
        Math.max(width, height) * 0.78
      );
      bg.addColorStop(0, '#0d1528');
      bg.addColorStop(0.55, '#060a14');
      bg.addColorStop(1, '#020408');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, width, height);

      ctx.save();
      ctx.globalCompositeOperation = 'lighter';

      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        p.x += (p.vx + Math.sin(t * 0.7 + p.phase) * 7) * dt;
        p.y += p.vy * dt;

        if (p.y < -p.radius * 2) {
          p.y = height + p.radius * 2;
          p.x = Math.random() * width;
        }
        if (p.x < -p.radius * 2) p.x = width + p.radius * 2;
        if (p.x > width + p.radius * 2) p.x = -p.radius * 2;

        const twinkle = 0.72 + 0.28 * Math.sin(t * 1.9 + p.phase);
        const a = p.alpha * twinkle;
        const grad = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.radius);
        if (p.hue === 195) {
          grad.addColorStop(0, `rgba(186, 230, 253, ${a})`);
          grad.addColorStop(0.45, `rgba(125, 211, 252, ${a * 0.35})`);
          grad.addColorStop(1, 'rgba(125, 211, 252, 0)');
        } else {
          grad.addColorStop(0, `rgba(255, 240, 196, ${a})`);
          grad.addColorStop(0.42, `rgba(245, 196, 98, ${a * 0.42})`);
          grad.addColorStop(1, 'rgba(245, 180, 72, 0)');
        }

        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      rafId = requestAnimationFrame(frame);
    };

    rafId = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    };
  }, []);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = nameInput.trim() || 'Ti';
    const url = new URL(window.location.href);
    url.searchParams.set('para', cleaned);
    window.history.replaceState({}, '', url.toString());
    onStart(cleaned);
  };

  return (
    <div className="relative flex h-dvh w-screen items-center justify-center overflow-hidden bg-[#03050a] px-4">
      <canvas
        ref={canvasRef}
        className="pointer-events-none absolute inset-0 h-full w-full"
        aria-hidden="true"
      />

      {/* Ambient halo behind card */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute h-80 w-80 rounded-full bg-amber-400/10 blur-3xl sm:h-[420px] sm:w-[420px]"
      />

      <div className="animate-gold-glow relative z-10 w-full max-w-lg rounded-3xl border border-amber-200/20 bg-[#070b15]/70 p-6 shadow-2xl backdrop-blur-xl sm:p-9">
        <div className="mb-6 flex items-center justify-between text-xs tracking-[0.2em] text-amber-200/70 uppercase">
          <span>Experiencia 3D • WebGL</span>
          <span className="inline-flex items-center gap-1.5 text-emerald-300/80">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
            60 FPS
          </span>
        </div>

        <div className="mb-7 space-y-2 text-center sm:text-left">
          <h1 className="font-display bg-gradient-to-r from-amber-100 via-amber-300 to-amber-100 bg-clip-text text-3xl font-semibold tracking-wide text-transparent sm:text-4xl">
            Navidad 2026
          </h1>
          <p className="font-serif-italic text-sm italic text-slate-300/85 sm:text-base">
            Cuatro mundos de luz, cristal y música generativa diseñados en tiempo real.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5">
          <div className="space-y-2.5">
            <label
              htmlFor="recipient-input"
              className="block text-sm font-medium text-amber-100/95"
            >
              ¿Para quién es esta experiencia?
            </label>

            <div className="flex items-center rounded-2xl border border-white/15 bg-black/40 px-4 py-3 transition focus-within:border-amber-300/60 focus-within:ring-2 focus-within:ring-amber-300/20">
              <input
                ref={inputRef}
                id="recipient-input"
                type="text"
                maxLength={32}
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value)}
                placeholder="Escribe su nombre (ej. Sofía)..."
                className="w-full bg-transparent text-base text-slate-100 placeholder-slate-500 outline-none"
              />
            </div>
          </div>

          <div className="flex flex-col-reverse gap-3 pt-2 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-center text-xs text-slate-400 sm:text-left">
              Pulsa <kbd className="rounded border border-white/15 bg-white/5 px-1.5 py-0.5 text-slate-200">Enter</kbd> para comenzar con audio
            </p>
            <button
              type="submit"
              className="inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-2xl bg-gradient-to-r from-amber-300 via-amber-400 to-yellow-300 px-6 py-3 text-sm font-semibold text-slate-950 shadow-lg shadow-amber-500/20 transition hover:brightness-105 active:scale-[0.98]"
            >
              <span>Iniciar ✨</span>
              <Sparkles className="h-4 w-4 shrink-0" />
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
