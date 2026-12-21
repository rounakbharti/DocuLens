import { useSyncExternalStore } from 'react';

const subscribe = () => () => {};

/** False on the server and until React has taken over the page in the browser. */
export const useHydrated = () =>
  useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
