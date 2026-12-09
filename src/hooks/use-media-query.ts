'use client';

import { useCallback, useSyncExternalStore } from 'react';

/** Whether a CSS media query matches; false on the server and in the first client render. */
export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (cb: () => void) => {
      const mq = window.matchMedia(query);
      mq.addEventListener('change', cb);
      return () => mq.removeEventListener('change', cb);
    },
    [query],
  );
  return useSyncExternalStore(subscribe, () => window.matchMedia(query).matches, () => false);
}

/** Below Tailwind's `md` breakpoint (768 px): phones, where the workspace shows one pane at a time. */
export function useIsMobile(): boolean {
  return useMediaQuery('(max-width: 767.98px)');
}
