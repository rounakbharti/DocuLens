const KEY = 'theme';

/**
 * Pages are dark unless light was chosen. Runs before anything is painted, so that a page never
 * flashes in the wrong colors.
 */
export const applyTheme = `try{if(localStorage.getItem('${KEY}')==='light')document.documentElement.dataset.theme='light'}catch{}`;

/** Goes from dark to light or back. The browser remembers it. */
export function toggleTheme() {
  const { dataset } = document.documentElement;
  const theme = dataset.theme === 'light' ? 'dark' : 'light';
  dataset.theme = theme;
  try {
    localStorage.setItem(KEY, theme);
  } catch {
    // Without storage it lasts until the page is loaded again.
  }
}
