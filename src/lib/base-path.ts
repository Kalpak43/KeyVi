// Set when the app is served under a sub-path (e.g. /keyvi). Next adds it to <Link> and router calls on its own;
// plain fetch/URL strings need it added by hand.
export const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH ?? '';
export const withBase = (p: string) => `${BASE_PATH}${p}`;
