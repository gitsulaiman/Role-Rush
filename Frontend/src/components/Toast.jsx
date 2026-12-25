import { AnimatePresence, motion } from 'framer-motion';

export function Toast({ toast, onDismiss }) {
  return (
    <div
      aria-live="polite"
      className="fixed bottom-6 right-6 left-6 sm:left-auto z-50 flex justify-end pointer-events-none"
    >
      <AnimatePresence>
        {toast && (
          <motion.div
            key={toast.id}
            initial={{ opacity: 0, y: 12, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.96 }}
            transition={{ duration: 0.18 }}
            role={toast.type === 'error' ? 'alert' : 'status'}
            className={`pointer-events-auto max-w-full sm:max-w-md rounded-full py-2.5 px-4 shadow-lg flex items-center gap-2 border text-sm font-medium ${
              toast.type === 'error'
                ? 'bg-red-50 border-red-200 text-red-700'
                : 'bg-white border-gray-200 text-neutral-950'
            }`}
          >
            <span
              aria-hidden="true"
              className={`flex-shrink-0 font-bold ${
                toast.type === 'error' ? 'text-red-600' : 'text-neutral-950'
              }`}
            >
              {toast.type === 'error' ? '!' : '✓'}
            </span>
            <span className="truncate">{toast.message}</span>
            <button
              type="button"
              onClick={onDismiss}
              aria-label="Dismiss notification"
              className={`flex-shrink-0 ml-1 text-xs px-1 ${
                toast.type === 'error' ? 'text-red-500 hover:text-red-800' : 'text-neutral-400 hover:text-neutral-950'
              }`}
            >
              ✕
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
