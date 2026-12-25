import { useEffect, useRef, useState } from 'react';

/**
 * Smoothly animates a numeric value from 0 (on mount) or its prior value
 * to `target` over `durationMs` (default 1200ms) using ease-out cubic easing.
 */
export function useCountUp(target, durationMs = 1200) {
  const safeTarget = Number.isFinite(Number(target)) ? Math.max(0, Math.round(Number(target))) : 0;
  const [display, setDisplay] = useState(0);
  const fromRef = useRef(0);

  useEffect(() => {
    const startVal = fromRef.current;
    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    let rafId = 0;
    const startTime = performance.now();

    const tick = (now) => {
      if (reducedMotion || startVal === safeTarget) {
        fromRef.current = safeTarget;
        setDisplay(safeTarget);
        return;
      }

      const elapsed = now - startTime;
      const progress = Math.min(1, elapsed / durationMs);
      const eased = 1 - Math.pow(1 - progress, 3);
      const current = Math.round(startVal + (safeTarget - startVal) * eased);
      fromRef.current = current;
      setDisplay(current);

      if (progress < 1) {
        rafId = requestAnimationFrame(tick);
      } else {
        fromRef.current = safeTarget;
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [safeTarget, durationMs]);

  return display;
}
