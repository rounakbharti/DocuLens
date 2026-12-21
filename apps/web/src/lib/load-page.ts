/**
 * Goes to a page with a full load instead of a client-side transition, so that nothing rendered
 * for one user stays in memory for the next. Use it whenever the logged-in user changes.
 */
export function loadPage(path: string) {
  window.location.assign(path);
}
