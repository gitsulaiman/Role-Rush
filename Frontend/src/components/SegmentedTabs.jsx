import { motion } from 'framer-motion';

// Pill tab bar: scrolls horizontally on narrow screens instead of wrapping
// or overflowing. Scrollbar is hidden across browsers but the scroll itself
// still works (including touch swipe / momentum scroll on iOS).
export function SegmentedTabs({ options, value, onChange, layoutId = 'tab-pill', dark = false, centered = false }) {
  return (
    <div
      className={`${
        centered ? 'w-fit max-w-full mx-auto' : 'w-full md:w-auto'
      } overflow-x-auto scroll-smooth [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden`}
      style={{ WebkitOverflowScrolling: 'touch' }}
    >
      <div
        className={`inline-flex items-center gap-1 rounded-full border p-1 min-w-max ${
          dark ? 'border-white/20 bg-white/10 backdrop-blur-sm' : 'border-neutral-200 bg-neutral-100'
        }`}
      >
        {options.map((opt) => {
          const active = value === opt.key;
          const activeColor = dark ? '#0a0a0a' : '#fff';
          const inactiveColor = dark ? 'rgba(255,255,255,0.75)' : '#171717';
          return (
            <button
              key={opt.key}
              type="button"
              onClick={() => onChange(opt.key)}
              className="relative px-3 sm:px-4 py-1.5 text-sm font-medium rounded-full whitespace-nowrap transition-colors"
              style={{ color: active ? activeColor : inactiveColor }}
            >
              {active && (
                <motion.span
                  layoutId={layoutId}
                  className={`absolute inset-0 rounded-full ${dark ? 'bg-white' : 'bg-neutral-950'}`}
                  transition={{ type: 'spring', bounce: 0.2, duration: 0.5 }}
                />
              )}
              <span className="relative z-10">
                {opt.label}
                {opt.count !== undefined && <sup className="ml-1 opacity-70">{opt.count}</sup>}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
