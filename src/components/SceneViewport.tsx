import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Sparkles } from 'lucide-react';
import { ambientSynth } from '../audio/ambientSynth';
import { CameraMode, SceneDescriptor, SceneEngine } from '../types/scene';

export interface SceneViewportHandle {
  triggerWish: () => void;
  capturePostcard: (title: string, dedication: string, recipientName: string) => void;
}

interface SceneViewportProps {
  descriptor: SceneDescriptor;
  recipientName: string;
  cameraMode: CameraMode;
  resetSignal: number;
}

export const SceneViewport = forwardRef<SceneViewportHandle, SceneViewportProps>(
  ({ descriptor, recipientName, cameraMode, resetSignal }, ref) => {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const engineRef = useRef<SceneEngine | null>(null);
    const cameraModeRef = useRef<CameraMode>(cameraMode);
    cameraModeRef.current = cameraMode;

    const [secretMessage, setSecretMessage] = useState<string | null>(null);
    const msgTimerRef = useRef<number | null>(null);

    useEffect(() => {
      engineRef.current?.setCameraMode(cameraMode);
    }, [cameraMode]);

    useImperativeHandle(
      ref,
      () => ({
        triggerWish: () => {
          engineRef.current?.triggerWish();
        },
        capturePostcard: (title: string, dedication: string, recipient: string) => {
          const srcCanvas = canvasRef.current;
          const engine = engineRef.current;
          if (!srcCanvas || !engine) return;

          engine.render();

          const srcW = Math.max(1, srcCanvas.width);
          const srcH = Math.max(1, srcCanvas.height);
          const outW = Math.max(1920, srcW);
          const outH = Math.round((outW * srcH) / srcW);

          const outCanvas = document.createElement('canvas');
          outCanvas.width = outW;
          outCanvas.height = outH;
          const ctx = outCanvas.getContext('2d');
          if (!ctx) return;

          ctx.drawImage(srcCanvas, 0, 0, outW, outH);

          const vignette = ctx.createLinearGradient(0, outH * 0.62, 0, outH);
          vignette.addColorStop(0, 'rgba(3, 5, 10, 0)');
          vignette.addColorStop(0.55, 'rgba(3, 5, 10, 0.55)');
          vignette.addColorStop(1, 'rgba(3, 5, 10, 0.88)');
          ctx.fillStyle = vignette;
          ctx.fillRect(0, outH * 0.62, outW, outH * 0.38);

          const pad = Math.round(outW * 0.018);
          ctx.strokeStyle = 'rgba(245, 208, 122, 0.42)';
          ctx.lineWidth = Math.max(2, Math.round(outW * 0.0014));
          ctx.strokeRect(pad, pad, outW - pad * 2, outH - pad * 2);

          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          const titleSize = Math.round(outW * 0.025);
          ctx.font = `600 ${titleSize}px "Cinzel", Georgia, serif`;
          ctx.shadowColor = 'rgba(245, 185, 72, 0.55)';
          ctx.shadowBlur = 18;
          ctx.fillStyle = '#fde68a';
          ctx.fillText(
            `FELIZ NAVIDAD 2026 • ${recipient.toUpperCase()}`,
            outW * 0.5,
            outH - pad * 3.5
          );

          const subSize = Math.round(outW * 0.0135);
          ctx.shadowBlur = 10;
          ctx.font = `italic 500 ${subSize}px "Playfair Display", Georgia, serif`;
          ctx.fillStyle = 'rgba(241, 245, 249, 0.92)';
          ctx.fillText(`${title} — ${dedication}`, outW * 0.5, outH - pad * 1.9);

          const slug =
            recipient
              .trim()
              .toLowerCase()
              .replace(/[^a-z0-9]+/g, '-')
              .replace(/^-+|-+$/g, '') || 'navidad';

          const link = document.createElement('a');
          link.download = `postal-navidad-${slug}.png`;
          link.href = outCanvas.toDataURL('image/png');
          document.body.appendChild(link);
          link.click();
          document.body.removeChild(link);
        },
      }),
      []
    );

    useEffect(() => {
      const container = containerRef.current;
      const canvas = canvasRef.current;
      if (!container || !canvas) return;

      setSecretMessage(null);
      if (msgTimerRef.current !== null) {
        window.clearTimeout(msgTimerRef.current);
        msgTimerRef.current = null;
      }

      const engine = descriptor.createEngine();
      engineRef.current = engine;
      engine.init(canvas, recipientName);
      engine.setCameraMode(cameraModeRef.current);
      engine.setMessageHandler?.((msg: string) => {
        setSecretMessage(msg);
        if (msgTimerRef.current !== null) {
          window.clearTimeout(msgTimerRef.current);
        }
        msgTimerRef.current = window.setTimeout(() => {
          setSecretMessage(null);
          msgTimerRef.current = null;
        }, 5600);
      });

      const applySize = (nextW: number, nextH: number) => {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const width = Math.max(1, Math.floor(nextW));
        const height = Math.max(1, Math.floor(nextH));
        engine.resize(width, height, dpr);
      };

      applySize(container.clientWidth, container.clientHeight);

      const observer = new ResizeObserver((entries) => {
        for (const entry of entries) {
          const cr = entry.contentRect;
          if (cr.width > 0 && cr.height > 0) {
            applySize(cr.width, cr.height);
          }
        }
      });
      observer.observe(container);

      let rafId = 0;
      let lastTime = performance.now();
      let elapsed = 0;

      engine.update(0, 0);
      engine.render();

      const tick = (now: number) => {
        const dt = Math.min(0.05, Math.max(0, (now - lastTime) / 1000));
        lastTime = now;
        elapsed += dt;

        engine.setAudioLevel?.(ambientSynth.getNormalizedEnergy());
        engine.update(dt, elapsed);
        engine.render();

        rafId = requestAnimationFrame(tick);
      };

      rafId = requestAnimationFrame(tick);

      return () => {
        cancelAnimationFrame(rafId);
        observer.disconnect();
        if (msgTimerRef.current !== null) {
          window.clearTimeout(msgTimerRef.current);
          msgTimerRef.current = null;
        }
        engine.destroy();
        engineRef.current = null;
      };
    }, [descriptor, recipientName, resetSignal]);

    return (
      <div
        ref={containerRef}
        className="relative h-full w-full overflow-hidden bg-[#03050a] select-none"
      >
        <canvas
          key={`${descriptor.id}-${resetSignal}`}
          ref={canvasRef}
          className="block h-full w-full touch-none"
        />

        {secretMessage && (
          <div
            role="status"
            className="pointer-events-none fixed top-16 inset-x-4 z-30 flex justify-center sm:top-20"
          >
            <div className="flex max-w-lg items-center gap-2 rounded-2xl border border-amber-200/35 bg-[#060b18]/78 px-4 py-2.5 text-center shadow-2xl shadow-amber-500/15 backdrop-blur-xl">
              <Sparkles className="h-4 w-4 shrink-0 text-amber-300" />
              <p className="font-serif-italic text-xs italic text-amber-100 sm:text-sm">
                {secretMessage}
              </p>
            </div>
          </div>
        )}
      </div>
    );
  }
);

SceneViewport.displayName = 'SceneViewport';
