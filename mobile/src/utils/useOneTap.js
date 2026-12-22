import { useRef } from 'react';

/**
 * Wraps a save so that a second tap does nothing while the first is being saved.
 * State alone is too slow for this: two quick taps both run before the screen updates.
 */
export function useOneTap(task) {
  const busy = useRef(false);
  return async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      await task();
    } finally {
      busy.current = false;
    }
  };
}
