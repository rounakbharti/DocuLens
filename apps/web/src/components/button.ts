const base =
  'inline-flex shrink-0 items-center justify-center rounded-lg px-4 py-2.5 text-sm font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-stone-900 disabled:cursor-not-allowed disabled:opacity-60';

/** Class names shared by buttons and links that look like buttons. */
export const primaryButton = `${base} bg-stone-900 text-white hover:bg-stone-700`;
export const secondaryButton = `${base} border border-stone-300 bg-white hover:bg-stone-100`;
export const dangerButton = `${base} bg-red-700 text-white hover:bg-red-800`;
