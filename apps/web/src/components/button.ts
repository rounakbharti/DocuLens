const base =
  'inline-flex shrink-0 items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-medium whitespace-nowrap transition duration-150 active:translate-y-px disabled:cursor-not-allowed disabled:opacity-60 disabled:active:translate-y-0';

/** Class names shared by buttons and links that look like buttons. */
export const primaryButton = `${base} bg-brand text-on-brand shadow-[inset_0_1px_0_rgb(255_255_255/0.2),var(--shadow-card)] hover:bg-brand-strong`;
export const secondaryButton = `${base} border border-line-strong bg-surface shadow-card hover:border-faint hover:bg-hover`;
export const dangerButton = `${base} bg-danger-solid text-on-brand shadow-card hover:brightness-110`;
export const iconButton =
  'flex size-9 shrink-0 items-center justify-center rounded-lg text-muted transition-colors hover:bg-hover hover:text-ink aria-[current]:bg-hover aria-[current]:text-ink';
