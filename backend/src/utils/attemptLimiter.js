/**
 * Counts attempts per key inside a time window.
 * In-memory, so on serverless hosting each instance keeps its own count. It slows guessing
 * down; the OTP attempt cap is stored in MongoDB because it must hold everywhere.
 */
export function createAttemptLimiter({ max, windowMs }) {
  const entries = new Map();

  function current(key) {
    const entry = entries.get(key);
    if (!entry) return null;
    if (Date.now() - entry.start > windowMs) {
      entries.delete(key);
      return null;
    }
    return entry;
  }

  return {
    isBlocked: (key) => (current(key)?.count || 0) >= max,
    hit(key) {
      const entry = current(key);
      if (entry) {
        entry.count += 1;
        return;
      }
      if (entries.size > 10000) {
        for (const k of entries.keys()) current(k);
      }
      entries.set(key, { count: 1, start: Date.now() });
    },
    reset: (key) => entries.delete(key),
  };
}
