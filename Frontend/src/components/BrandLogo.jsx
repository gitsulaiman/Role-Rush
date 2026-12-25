import { APP_NAME } from '@/config/brand';

export function BrandLogo({ darkText = true, showWordmark = true }) {
  return (
    <div className="flex items-center gap-2.5 select-none">
      <div
        aria-hidden="true"
        className="rounded-full h-9 w-9 bg-white border border-gray-200 flex items-center justify-center shadow-xs flex-shrink-0"
      >
        {/* Geometric interlocking "RR" monogram with upward-forward speed chevron */}
        <svg
          width="22"
          height="22"
          viewBox="0 0 28 28"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
        >
          {/* First R */}
          <path
            d="M5.5 20V8.5H10.5C12.3 8.5 13.5 9.6 13.5 11.3C13.5 12.9 12.4 14 10.7 14.1L13.5 20"
            stroke="#0a0a0a"
            strokeWidth="2.1"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M5.5 14.1H10.7"
            stroke="#0a0a0a"
            strokeWidth="2.1"
            strokeLinecap="round"
          />
          {/* Interlocking Second R */}
          <path
            d="M12.5 20V8.5H17.3C19.1 8.5 20.3 9.6 20.3 11.3C20.3 12.9 19.2 14 17.5 14.1L20.3 20"
            stroke="#0a0a0a"
            strokeWidth="2.1"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M12.5 14.1H17.5"
            stroke="#0a0a0a"
            strokeWidth="2.1"
            strokeLinecap="round"
          />
          {/* Upward-forward speed chevron */}
          <path
            d="M20.5 9.5L23.5 6.5M23.5 6.5H20.8M23.5 6.5V9.2"
            stroke="#0a0a0a"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </div>
      {showWordmark && (
        <span
          className={`text-[20px] font-bold tracking-tight ${
            darkText ? 'text-neutral-950' : 'text-white'
          }`}
        >
          {APP_NAME}
        </span>
      )}
    </div>
  );
}
