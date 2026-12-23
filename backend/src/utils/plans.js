import SubscriptionPlan from '../models/SubscriptionPlan.js';

export const DAY_MS = 24 * 60 * 60 * 1000;

/** Used once, to fill an empty database. After that the super admin's saved plans are the only prices. */
const DEFAULT_PLANS = [
  {
    code: 'FREE',
    name: 'Free Plan',
    monthlyPrice: 0,
    annualPrice: 0,
    maxStaff: 1,
    maxCounters: 1,
    maxProducts: 200,
    features: ['1 Counter', '1 Owner Login', 'Offline Billing', 'WhatsApp Receipts'],
  },
  {
    code: 'BASIC',
    name: 'Basic Kirana',
    monthlyPrice: 299,
    annualPrice: 2990,
    maxStaff: 2,
    maxCounters: 2,
    maxProducts: 2000,
    features: ['2 Counters', '2 Staff Logins', 'Cloud Sync', 'Udhaar Khata'],
  },
  {
    code: 'PREMIUM',
    name: 'Premium Store',
    monthlyPrice: 599,
    annualPrice: 5990,
    maxStaff: 5,
    maxCounters: 5,
    maxProducts: 10000,
    features: ['5 Counters', '5 Staff Logins', 'GST Reports', 'Stock & Suppliers'],
  },
  {
    code: 'ENTERPRISE',
    name: 'Enterprise',
    monthlyPrice: 1499,
    annualPrice: 14990,
    maxStaff: 25,
    maxCounters: 15,
    maxProducts: 50000,
    features: ['Unlimited Support', 'Multi-Counter Analytics', 'Priority Onboarding'],
  },
];

/** Names sent by web pages opened before owners saw the super admin's plans. */
const OLD_CODES = { STARTER: 'BASIC', PRO: 'PREMIUM' };
export const RESERVED_CODES = ['TRIAL', ...Object.keys(OLD_CODES)];

export function planCodeOf(value) {
  const code = String(value || '').trim().toUpperCase();
  return OLD_CODES[code] || code;
}

export async function allPlans() {
  if ((await SubscriptionPlan.countDocuments()) === 0) {
    try {
      await SubscriptionPlan.insertMany(DEFAULT_PLANS, { ordered: false });
    } catch (err) {
      // Another request filled them in at the same moment
      if (err.code !== 11000) throw err;
    }
  }
  return SubscriptionPlan.find({}).sort({ monthlyPrice: 1, annualPrice: 1 }).lean();
}

export const findPlan = (plans, value) => plans.find((p) => p.code === planCodeOf(value));

/** A price of 0 means the plan is not sold for that period. */
export const priceOf = (plan, cycle) =>
  Number((cycle === 'annual' ? plan?.annualPrice : plan?.monthlyPrice) || 0);

export const isForSale = (plan) =>
  Boolean(plan?.isActive) && (priceOf(plan, 'monthly') > 0 || priceOf(plan, 'annual') > 0);

export const daysOf = (cycle) => (cycle === 'annual' ? 365 : 30);

const perMonth = (plan) => priceOf(plan, 'monthly') || priceOf(plan, 'annual') / 12;

/**
 * When a newly paid plan ends. Renewing the same plan keeps the days left. Moving to another plan
 * keeps their value: 30 days left of a ₹299 plan become 15 days of a ₹598 one.
 */
export function endAfterPayment({ shop, plans, planCode, cycle, now = Date.now() }) {
  const left = Math.max(0, new Date(shop.subscriptionEndsAt || 0).getTime() - now);
  let kept = left;
  if (planCodeOf(shop.plan) !== planCodeOf(planCode)) {
    const newRate = perMonth(findPlan(plans, planCode));
    kept = newRate > 0 ? (left * perMonth(findPlan(plans, shop.plan))) / newRate : 0;
  }
  return new Date(now + daysOf(cycle) * DAY_MS + Math.round(kept));
}
