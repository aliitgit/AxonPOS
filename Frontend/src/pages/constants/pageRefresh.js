import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef } from 'react';

// Only the visible page receives the header's registry. One page can have
// independent requests for its rows, filter options and selected details.
export const PageRefresh = createContext(null);

export function usePageRefresh(handler) {
  const handlers = useContext(PageRefresh);
  useLayoutEffect(() => {
    if (!handlers) return;
    handlers.add(handler);
    return () => { handlers.delete(handler); };
  }, [handlers, handler]);
}

// Share the same loader across mount, filter changes and manual refresh.
// Check current() after awaiting so older results cannot overwrite newer ones.
export function usePageData(loader, dependencies) {
  const sequence = useRef(0);
  const latest = useRef(loader);
  useLayoutEffect(() => { latest.current = loader; });

  const run = useCallback(async (background, ...args) => {
    const id = ++sequence.current;
    const current = () => sequence.current === id;
    try {
      const result = await latest.current(current, background, ...args);
      // A skipped or superseded request must not trigger a success notice.
      if (background) return current() && result !== false;
    } catch (error) {
      if (!current()) return false;
      if (background) throw error;
      console.error(error);
    }
  }, []);

  useEffect(() => {
    run(false);
    return () => { sequence.current++; };
  }, dependencies);

  usePageRefresh(useCallback(() => run(true), [run]));
  return useCallback((...args) => run(false, ...args), [run]);
}
