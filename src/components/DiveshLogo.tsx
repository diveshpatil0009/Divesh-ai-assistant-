interface DiveshLogoProps {
  size?: 'sm' | 'md' | 'lg';
  showText?: boolean;
  showTagline?: boolean;
  className?: string;
}

export function DiveshLogo({
  size = 'md',
  showText = true,
  showTagline = false,
  className = '',
}: DiveshLogoProps) {
  const iconDim = size === 'sm' ? 'w-8 h-8' : size === 'lg' ? 'w-14 h-14' : 'w-9 h-9';
  const titleSize =
    size === 'sm' ? 'text-base' : size === 'lg' ? 'text-2xl sm:text-3xl' : 'text-lg';

  return (
    <div className={`inline-flex items-center gap-3 select-none ${className}`}>
      {/* Original Geometric DA Monogram */}
      <svg
        viewBox="0 0 64 64"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={`${iconDim} shrink-0`}
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="divesh-hex-grad" x1="8" y1="6" x2="56" y2="58" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="var(--hud-accent, #22d3ee)" />
            <stop offset="100%" stopColor="var(--hud-primary, #3b82f6)" />
          </linearGradient>
        </defs>
        <polygon
          points="32,4 56,18 56,46 32,60 8,46 8,18"
          fill="rgba(7, 15, 31, 0.9)"
          stroke="url(#divesh-hex-grad)"
          strokeWidth="2.2"
        />
        <circle
          cx="32"
          cy="32"
          r="20"
          stroke="var(--hud-accent, #22d3ee)"
          strokeOpacity="0.28"
          strokeWidth="1.2"
          strokeDasharray="5 4"
        />
        {/* D Stem & Arc */}
        <path
          d="M20 42V22H28.5C34.5 22 38.5 26 38.5 32C38.5 38 34.5 42 28.5 42H20Z"
          stroke="#E2F1FF"
          strokeWidth="2.6"
          strokeLinejoin="round"
        />
        {/* Integrated A Apex accent */}
        <path
          d="M34 42L41.5 22L46.5 42"
          stroke="var(--hud-accent, #22d3ee)"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <line
          x1="37"
          y1="35.5"
          x2="44.2"
          y2="35.5"
          stroke="var(--hud-accent, #22d3ee)"
          strokeWidth="2"
          strokeLinecap="round"
        />
      </svg>

      {showText && (
        <div className="min-w-0 leading-none">
          <div
            className={`font-display font-bold tracking-[0.14em] text-slate-50 whitespace-nowrap ${titleSize}`}
          >
            DIVESH <span style={{ color: 'var(--hud-accent, #22d3ee)' }}>AI</span>
          </div>
          {showTagline && (
            <p className="mt-1 text-[11px] tracking-wide text-slate-400 truncate">
              Your Intelligence. Your Assistant. Your Future.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
