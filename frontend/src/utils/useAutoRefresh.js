import { useEffect, useRef } from 'react';

/** Runs `refresh` every minute while the page is visible, and when the user comes back to it. */
export function useAutoRefresh(refresh, intervalMs = 60000) {
  const latest = useRef(refresh);
  useEffect(() => {
    latest.current = refresh;
  });
  useEffect(() => {
    const run = () => {
      if (document.visibilityState === 'visible' && navigator.onLine) latest.current();
    };
    const timer = setInterval(run, intervalMs);
    window.addEventListener('focus', run);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', run);
    };
  }, [intervalMs]);
}
