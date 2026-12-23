const DAY_MS = 24 * 60 * 60 * 1000;
const WARN_DAYS = 5;

/**
 * Where the shop's plan stands: '' (fine), 'soon', 'grace' (over, still working) or 'ended'
 * (no new bills). Uses what the server last sent, so it also works offline.
 */
export function planState(shop, now = Date.now()) {
  const { endsAt, stopsAt } = shop?.planAccess || {};
  if (stopsAt && now > new Date(stopsAt).getTime()) return 'ended';
  if (!endsAt || !stopsAt) return '';
  const left = new Date(endsAt).getTime() - now;
  if (left <= 0) return 'grace';
  return left <= WARN_DAYS * DAY_MS ? 'soon' : '';
}

export const formatPlanDate = (iso) =>
  new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

/** How many more products the plan allows, or Infinity when it has no limit. */
export function productsLeft(shop, have) {
  const max = shop?.planAccess?.limits?.maxProducts;
  return max ? Math.max(0, max - have) : Infinity;
}
