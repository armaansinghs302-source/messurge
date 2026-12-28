export function SigmaIcon({ className = 'w-7 h-7' }: { className?: string }) {
  return (
    <svg viewBox="0 0 100 100" fill="none" className={className} aria-hidden="true">
      <defs>
        <linearGradient id="messcoSigmaGrad" x1="27" y1="19" x2="55" y2="81" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="60%" stopColor="#e2e8f0" />
          <stop offset="100%" stopColor="#cbd5e1" />
        </linearGradient>
      </defs>
      <polygon points="27,19 33.5,19 55,50 33.5,81 27,81 48.5,50" fill="url(#messcoSigmaGrad)" />
      <polygon points="37,19 73,19 73,34.5 67.5,34.5 67.5,24.5 40.8,24.5" fill="#f8fafc" />
      <polygon points="37,81 73,81 73,65.5 67.5,65.5 67.5,75.5 40.8,75.5" fill="#f8fafc" />
    </svg>
  );
}
