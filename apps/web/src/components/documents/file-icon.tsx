const colors: Record<string, string> = {
  pdf: '#c0262f',
  docx: '#2456b8',
  md: '#0b6e69',
  txt: '#5a5a6e',
};

/** A sheet with the type of the file on it. */
export function FileIcon({ extension = '' }: { extension: string | undefined }) {
  return (
    <span aria-hidden="true" className="relative block h-12 w-10 shrink-0">
      <svg viewBox="0 0 40 48" className="absolute inset-0 fill-surface stroke-line-strong">
        <path
          d="M4 1h22l13 13v30a3 3 0 0 1-3 3H4a3 3 0 0 1-3-3V4a3 3 0 0 1 3-3Z"
          strokeWidth="1.5"
        />
        <path d="M26 1v10a3 3 0 0 0 3 3h10" className="fill-hover" strokeWidth="1.5" />
        <path d="M8 13h11M8 19h18" strokeWidth="2" strokeLinecap="round" />
      </svg>
      <span
        style={{ background: colors[extension] ?? colors.txt }}
        className="absolute bottom-2 -left-1 rounded px-1 py-0.5 text-[0.625rem] leading-none font-bold tracking-wide text-on-brand uppercase"
      >
        {extension}
      </span>
    </span>
  );
}
