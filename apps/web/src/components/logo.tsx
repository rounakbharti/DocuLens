/** Lines of text under a lens, with the one that matters lit up. */
export function LogoMark({ className = 'size-7' }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true" className={`shrink-0 ${className}`}>
      <circle cx="16" cy="16" r="13" className="fill-brand" />
      <path
        d="M10.5 11.5h11M10.5 20.5h7"
        className="stroke-on-brand"
        strokeOpacity="0.55"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      <path d="M9 16h14" stroke="#ffe27a" strokeWidth="2.6" strokeLinecap="round" />
      <path
        d="M7.2 9.5A11 11 0 0 1 14 5.2"
        fill="none"
        className="stroke-on-brand"
        strokeOpacity="0.8"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function Logo() {
  return (
    <span className="flex items-center gap-2 text-lg font-semibold tracking-tight">
      <LogoMark />
      DocuLens
    </span>
  );
}
