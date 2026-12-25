import { useEffect, useRef } from 'react';
import { cn } from '@/lib/utils';

// Lightweight subtle monochromatic beams (no expensive CSS/backdrop blur passes)
function createBeam(width, height) {
  return {
    x: Math.random() * width * 1.4 - width * 0.2,
    y: Math.random() * height * 1.4 - height * 0.2,
    width: 60 + Math.random() * 80,
    length: height * 2.2,
    angle: -35 + Math.random() * 10,
    speed: 0.6 + Math.random() * 0.6,
    opacity: 0.045 + Math.random() * 0.05,
    lightness: 78 + Math.random() * 18,
    pulse: Math.random() * Math.PI * 2,
    pulseSpeed: 0.025 + Math.random() * 0.02,
  };
}

const OPACITY = { subtle: 0.55, medium: 0.8, strong: 1 };
const BEAM_COUNT = 8;
const FRAME_INTERVAL_MS = 40; // ~25fps is plenty for slow ambient background beams

export function BeamsBackground({ className, intensity = 'subtle', children }) {
  const containerRef = useRef(null);
  const canvasRef = useRef(null);
  const beamsRef = useRef([]);
  const frameRef = useRef(0);

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d', { alpha: true });
    if (!container || !canvas || !ctx) return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    const resize = () => {
      const w = container.clientWidth || 1;
      const h = container.clientHeight || 1;
      canvas.width = w;
      canvas.height = h;
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      beamsRef.current = Array.from({ length: BEAM_COUNT }, () => createBeam(w, h));
    };
    resize();

    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
    ro?.observe(container);

    const drawBeam = (beam) => {
      ctx.save();
      ctx.translate(beam.x, beam.y);
      ctx.rotate((beam.angle * Math.PI) / 180);
      const pulsing = beam.opacity * (0.8 + Math.sin(beam.pulse) * 0.2) * (OPACITY[intensity] ?? 0.55);

      // Horizontal soft feathering built into gradient width (avoids GPU filter: blur)
      const hGrad = ctx.createLinearGradient(-beam.width / 2, 0, beam.width / 2, 0);
      const tone = `hsla(0, 0%, ${beam.lightness}%,`;
      hGrad.addColorStop(0, `${tone} 0)`);
      hGrad.addColorStop(0.5, `${tone} ${pulsing})`);
      hGrad.addColorStop(1, `${tone} 0)`);
      ctx.fillStyle = hGrad;
      ctx.fillRect(-beam.width / 2, 0, beam.width, beam.length);
      ctx.restore();
    };

    const drawOnce = () => {
      const w = container.clientWidth || 1;
      const h = container.clientHeight || 1;
      ctx.clearRect(0, 0, w, h);
      beamsRef.current.forEach((beam, i) => {
        beam.y -= beam.speed;
        beam.pulse += beam.pulseSpeed;
        if (beam.y + beam.length < -80) {
          beam.y = h + 80;
          beam.x = ((i % 3) * (w / 3)) + (w / 6) + (Math.random() - 0.5) * (w / 4);
        }
        drawBeam(beam);
      });
    };

    if (prefersReducedMotion) {
      drawOnce();
      return () => ro?.disconnect();
    }

    let lastTime = 0;
    const animate = (ts) => {
      if (ts - lastTime >= FRAME_INTERVAL_MS) {
        lastTime = ts;
        drawOnce();
      }
      frameRef.current = requestAnimationFrame(animate);
    };
    frameRef.current = requestAnimationFrame(animate);

    const handleVisibility = () => {
      cancelAnimationFrame(frameRef.current);
      if (!document.hidden) {
        lastTime = 0;
        frameRef.current = requestAnimationFrame(animate);
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      ro?.disconnect();
      document.removeEventListener('visibilitychange', handleVisibility);
      cancelAnimationFrame(frameRef.current);
    };
  }, [intensity]);

  return (
    <div ref={containerRef} className={cn('relative w-full overflow-hidden bg-black/95 text-white', className)}>
      <div
        className="absolute inset-0 overflow-hidden pointer-events-none rounded-[inherit]"
        style={{
          background:
            'radial-gradient(ellipse at 50% 0%, rgba(255,255,255,0.06) 0%, rgba(0,0,0,0) 65%)',
        }}
      >
        <canvas ref={canvasRef} className="absolute inset-0" />
      </div>
      {children && <div className="relative z-10 w-full">{children}</div>}
    </div>
  );
}
