import Product from '../models/Product.js';
import Shop from '../models/Shop.js';
import User from '../models/User.js';
import { loadShopWithSeqs } from './invoiceSeq.js';
import { allPlans, DAY_MS, findPlan } from './plans.js';
import { getSettings } from './platformSettings.js';
import { HttpError } from './validation.js';

/** How long bills made before the stop may still arrive from a device that was offline. */
const LATE_UPLOAD_DAYS = 7;

/** The day the shop's trial or plan runs out, or null when it has no end. */
export const planEndsAt = (shop) =>
  (shop.plan === 'trial' ? shop.trialEndsAt : shop.subscriptionEndsAt) || null;

export const isPlanOver = (shop, now = Date.now()) => {
  const endsAt = planEndsAt(shop);
  return (
    ['expired', 'cancelled'].includes(shop.subscriptionStatus) ||
    Boolean(endsAt && new Date(endsAt).getTime() <= now)
  );
};

/** MongoDB filter for the same rule as isPlanOver. */
export const planOverFilter = (now = new Date()) => ({
  $or: [
    { subscriptionStatus: { $in: ['expired', 'cancelled'] } },
    { plan: 'trial', trialEndsAt: { $ne: null, $lte: now } },
    { plan: { $ne: 'trial' }, subscriptionEndsAt: { $ne: null, $lte: now } },
  ],
});

/** When new bills stop: the end of the plan plus the grace days. null means never. */
function stopsAt(shop, settings) {
  if (!settings.stopWhenPlanEnds) return null;
  if (['expired', 'cancelled'].includes(shop.subscriptionStatus)) return new Date(0);
  const endsAt = planEndsAt(shop);
  return endsAt ? new Date(new Date(endsAt).getTime() + settings.planGraceDays * DAY_MS) : null;
}

/** Limits of the shop's plan. 0 means no limit. A trial has none, so owners can try everything. */
const limitsOf = (plan) => ({
  maxStaff: plan?.maxStaff || 0,
  maxCounters: plan?.maxCounters || 0,
  maxProducts: plan?.maxProducts || 0,
});

export async function planAccess(shop) {
  const [settings, plans] = await Promise.all([getSettings(), allPlans()]);
  const plan = shop.plan === 'trial' ? null : findPlan(plans, shop.plan);
  return {
    planName: shop.plan === 'trial' ? 'Free trial' : plan?.name || shop.plan,
    endsAt: planEndsAt(shop),
    stopsAt: stopsAt(shop, settings),
    limits: limitsOf(plan),
  };
}

/** A shop as the apps receive it. They keep planAccess, so the rule also works offline. */
export async function shopForClient(shop) {
  if (!shop) return shop;
  const plain = shop.toObject ? shop.toObject() : shop;
  return { ...plain, planAccess: await planAccess(plain) };
}

export const loadShopForClient = async (businessId) => shopForClient(await loadShopWithSeqs(businessId));

const loadAccess = async (businessId) => planAccess(await Shop.findOne({ businessId }).lean());

const PLAN_ENDED = 'Your plan has ended. Choose a plan in Settings → Plan to continue.';

/**
 * Returns a check for one upload: it throws for a bill the plan does not cover. Such a bill stays
 * on the device and uploads after the shop renews, so nothing is lost.
 */
export async function billGate(businessId) {
  const { stopsAt: stop } = await loadAccess(businessId);
  const now = Date.now();
  if (!stop || now <= stop.getTime()) return () => {};
  const lateIsOver = now > stop.getTime() + LATE_UPLOAD_DAYS * DAY_MS;
  return (madeAt) => {
    if (lateIsOver || new Date(madeAt).getTime() > stop.getTime()) {
      throw new HttpError(400, PLAN_ENDED, 'PLAN_ENDED');
    }
  };
}

const overLimit = (access, limit, what) =>
  new HttpError(
    403,
    `Your ${access.planName} plan allows ${limit} ${what}. Choose a bigger plan in Settings → Plan.`,
    'PLAN_LIMIT'
  );

const activeStaff = (businessId, exceptId) =>
  User.find({
    businessId,
    role: 'cashier',
    isActive: true,
    ...(exceptId ? { _id: { $ne: exceptId } } : {}),
  })
    .select('assignedCounter')
    .lean();

const countersOf = (staff) => new Set(staff.map((u) => u.assignedCounter));

/** Throws when one more working staff member, at this counter, does not fit the plan. */
export async function checkStaffFits(businessId, counter, exceptId) {
  const [access, staff] = await Promise.all([loadAccess(businessId), activeStaff(businessId, exceptId)]);
  if (access.stopsAt && Date.now() > access.stopsAt.getTime()) {
    throw new HttpError(403, PLAN_ENDED, 'PLAN_ENDED');
  }
  const { maxStaff, maxCounters } = access.limits;
  if (maxStaff && staff.length + 1 > maxStaff) throw overLimit(access, maxStaff, 'staff');
  const counters = countersOf([...staff, { assignedCounter: counter }]);
  if (maxCounters && counters.size > maxCounters) throw overLimit(access, maxCounters, 'counter(s)');
}

/** Throws when this many new products do not fit the plan. */
export async function checkProductsFit(businessId, adding) {
  if (adding <= 0) return;
  const access = await loadAccess(businessId);
  const { maxProducts } = access.limits;
  if (!maxProducts) return;
  const have = await Product.countDocuments({ businessId });
  if (have + adding > maxProducts) throw overLimit(access, maxProducts, 'products');
}

export async function planUsage(businessId) {
  const [staff, products] = await Promise.all([
    activeStaff(businessId),
    Product.countDocuments({ businessId }),
  ]);
  return { staff: staff.length, counters: countersOf(staff).size, products };
}

/** Explains why a shop is already too big for a plan, or returns null when it fits. */
export function tooBigFor(plan, usage) {
  const { maxStaff, maxCounters, maxProducts } = limitsOf(plan);
  const over = [
    maxStaff && usage.staff > maxStaff && `${usage.staff} working staff (limit ${maxStaff})`,
    maxCounters && usage.counters > maxCounters && `${usage.counters} counters (limit ${maxCounters})`,
    maxProducts && usage.products > maxProducts && `${usage.products} products (limit ${maxProducts})`,
  ].filter(Boolean);
  return over.length ? `${plan.name} is too small for your shop. You have ${over.join(', ')}.` : null;
}
