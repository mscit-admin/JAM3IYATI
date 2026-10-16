export function LogoMark({ className = 'h-9 w-9' }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden>
      <rect width="64" height="64" rx="16" fill="#0f766e" />
      <circle cx="32" cy="32" r="17" fill="none" stroke="#ccfbf1" strokeWidth="4" strokeDasharray="18 8.7" />
      <circle cx="32" cy="15" r="5" fill="#fbbf24" />
      <path d="M26 33.5l4.5 4.5L39 29" fill="none" stroke="#fff" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
