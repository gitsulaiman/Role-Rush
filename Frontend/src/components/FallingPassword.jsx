import { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Eye, EyeOff } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * Monochrome password input with an eye visibility toggle and a falling/crumbling
 * letter animation triggered whenever `failureKey` increments after auth failure.
 */
export function FallingPassword({
  name = 'password',
  value = '',
  onChange,
  placeholder = '••••••••',
  autoComplete = 'current-password',
  required = true,
  minLength = 6,
  failureKey = 0,
  className = '',
}) {
  const [showPassword, setShowPassword] = useState(false);
  const [fallingChars, setFallingChars] = useState([]);
  const [isCrumbling, setIsCrumbling] = useState(false);
  const valueRef = useRef(value);

  useEffect(() => {
    valueRef.current = value;
  }, [value]);

  useEffect(() => {
    if (!failureKey) return;

    const currentVal = valueRef.current || '';
    const count = Math.min(18, Math.max(6, currentVal.length || 8));
    const glyphs = Array.from({ length: count }, (_, idx) => ({
      id: `${failureKey}-${idx}`,
      char: showPassword && currentVal[idx] ? currentVal[idx] : '•',
      driftX: (idx % 2 === 0 ? 1 : -1) * (6 + ((idx * 7) % 14)),
      dropY: 28 + ((idx * 11) % 24),
      rotate: (idx % 2 === 0 ? 1 : -1) * (15 + ((idx * 13) % 35)),
      delay: idx * 0.022,
    }));

    const rafId = requestAnimationFrame(() => {
      setFallingChars(glyphs);
      setIsCrumbling(true);
    });

    const timer = setTimeout(() => {
      setIsCrumbling(false);
      setFallingChars([]);
    }, 780);

    return () => {
      cancelAnimationFrame(rafId);
      clearTimeout(timer);
    };
  }, [failureKey, showPassword]);

  const handleChange = (e) => {
    if (isCrumbling) {
      setIsCrumbling(false);
      setFallingChars([]);
    }
    onChange?.(e);
  };

  return (
    <motion.div
      key={`shake-${failureKey}`}
      animate={failureKey ? { x: [0, -5, 5, -3, 3, 0] } : { x: 0 }}
      transition={{ duration: 0.35, ease: 'easeInOut' }}
      className="relative w-full"
    >
      <input
        name={name}
        type={showPassword ? 'text' : 'password'}
        autoComplete={autoComplete}
        placeholder={placeholder}
        value={value}
        onChange={handleChange}
        required={required}
        minLength={minLength}
        aria-invalid={failureKey > 0}
        className={cn(
          'auth-input w-full h-[42px] rounded-xl border bg-white/5 pl-3.5 pr-11 py-2.5 text-sm leading-5 placeholder-white/35 focus:outline-none transition-colors',
          failureKey > 0 ? 'border-white/60 focus:border-white' : 'border-white/15 focus:border-white',
          isCrumbling ? 'text-transparent caret-white' : 'text-white',
          className
        )}
      />

      <button
        type="button"
        onClick={() => setShowPassword((prev) => !prev)}
        aria-label="Toggle password visibility"
        aria-pressed={showPassword}
        className="absolute inset-y-0 right-0 flex items-center justify-center px-3 text-white/55 hover:text-white focus:outline-none focus:text-white transition-colors"
      >
        {showPassword ? <EyeOff className="w-4 h-4" aria-hidden="true" /> : <Eye className="w-4 h-4" aria-hidden="true" />}
      </button>

      {isCrumbling && fallingChars.length > 0 && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-0 right-10 flex items-center px-3.5 overflow-visible"
        >
          <div className="flex items-center gap-[3px]">
            {fallingChars.map((item) => (
              <motion.span
                key={item.id}
                initial={{ y: 0, x: 0, opacity: 1, rotate: 0, scale: 1 }}
                animate={{
                  y: item.dropY,
                  x: item.driftX,
                  opacity: [1, 0.9, 0],
                  rotate: item.rotate,
                  scale: 0.75,
                }}
                transition={{
                  duration: 0.65,
                  delay: item.delay,
                  ease: [0.22, 1, 0.36, 1],
                }}
                className="inline-block text-sm leading-none text-white/90 select-none will-change-transform"
              >
                {item.char}
              </motion.span>
            ))}
          </div>
        </div>
      )}
    </motion.div>
  );
}
