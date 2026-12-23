import crypto from 'crypto';
import Shop from '../models/Shop.js';
import ActivityLog from '../models/ActivityLog.js';
import SubscriptionPayment from '../models/SubscriptionPayment.js';
import { planAccess, planUsage, tooBigFor } from '../utils/planAccess.js';
import { allPlans, DAY_MS, findPlan, isForSale, planCodeOf, priceOf } from '../utils/plans.js';

const daysUntil = (date) => Math.max(0, Math.ceil((new Date(date).getTime() - Date.now()) / DAY_MS));

/** What the owner sees. Names and prices always come from the super admin's saved plans. */
export async function getSubscription(req, res, next) {
  try {
    const [shop, plans, payments] = await Promise.all([
      Shop.findOne({ businessId: req.businessId }).lean(),
      allPlans(),
      SubscriptionPayment.find({ businessId: req.businessId })
        .select('txnId planCode amount billingCycle status createdAt updatedAt paidAt refundedAt')
        .sort({ updatedAt: -1 })
        .limit(12)
        .lean(),
    ]);
    if (!shop) return res.status(404).json({ message: 'Shop not found' });

    const pending = payments.find((p) => p.status === 'pending');
    const nameOf = (code) => findPlan(plans, code)?.name || planCodeOf(code);
    const onTrial = shop.plan === 'trial';
    const endsAt = onTrial ? shop.trialEndsAt : shop.subscriptionEndsAt;

    res.json({
      plan: onTrial ? 'trial' : planCodeOf(shop.plan).toLowerCase(),
      planName: onTrial ? 'Free trial' : nameOf(shop.plan),
      subscriptionStatus: shop.subscriptionStatus,
      trialEndsAt: shop.trialEndsAt,
      subscriptionEndsAt: shop.subscriptionEndsAt,
      endsAt: endsAt || null,
      daysLeft: endsAt ? daysUntil(endsAt) : null,
      stopsAt: (await planAccess(shop)).stopsAt,
      payments: payments
        .filter((p) => p.status !== 'pending')
        .map((p) => ({ ...p, planName: nameOf(p.planCode) })),
      plans: plans.filter(isForSale).map((p) => ({
        id: p.code.toLowerCase(),
        name: p.name,
        priceMonthly: priceOf(p, 'monthly'),
        priceAnnual: priceOf(p, 'annual'),
        features: p.features || [],
      })),
      pendingRequest: pending ? { ...pending, planName: nameOf(pending.planCode) } : null,
    });
  } catch (err) {
    next(err);
  }
}

/**
 * Records an upgrade request. No payment gateway is connected, so the plan changes only when
 * a Super Admin confirms the money arrived by marking this payment successful.
 */
export async function upgradePlan(req, res, next) {
  try {
    const { planId, billingCycle = 'monthly', amount: shownPrice } = req.body || {};
    const plan = findPlan(await allPlans(), planId);
    if (!plan || !isForSale(plan)) {
      return res.status(400).json({ message: 'This plan is not available. Please choose another.' });
    }
    const cycle = ['annual', 'yearly'].includes(billingCycle) ? 'annual' : 'monthly';
    const amount = priceOf(plan, cycle);
    if (amount <= 0) {
      return res.status(400).json({
        message: `${plan.name} is not sold ${cycle === 'annual' ? 'yearly' : 'monthly'}. Please choose another.`,
      });
    }
    if (shownPrice !== undefined && Number(shownPrice) !== amount) {
      const err = new Error('The price has changed. Please check the new price and choose again.');
      err.statusCode = 409;
      err.code = 'PRICE_CHANGED';
      throw err;
    }
    const shop = await Shop.findOne({ businessId: req.businessId });
    if (!shop) return res.status(404).json({ message: 'Shop not found' });

    const tooBig = tooBigFor(plan, await planUsage(req.businessId));
    if (tooBig) return res.status(409).json({ code: 'PLAN_TOO_SMALL', message: tooBig });

    // One open request per shop: choosing again replaces it
    const saveRequest = () => SubscriptionPayment.findOneAndUpdate(
      { businessId: req.businessId, status: 'pending' },
      {
        $set: {
          shopName: shop.name,
          ownerName: req.user.name,
          planCode: plan.code,
          billingCycle: cycle,
          amount,
          method: 'manual',
        },
        $setOnInsert: { txnId: `REQ-${crypto.randomBytes(6).toString('hex').toUpperCase()}` },
      },
      { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true }
    );
    // Two taps at the same moment: the second one finds the first one's request
    const request = await saveRequest().catch((err) => {
      if (err.code !== 11000) throw err;
      return saveRequest();
    });

    await ActivityLog.create({
      businessId: req.businessId,
      userId: req.user.userId,
      userName: req.user.name,
      role: req.user.role,
      action: 'PLAN_REQUESTED',
      details: `Requested ${plan.name} (${cycle}, ₹${amount})`,
    });

    res.status(202).json({
      request,
      message: `${plan.name} requested for ₹${amount}. It starts as soon as SmartDukaan confirms your payment.`,
    });
  } catch (err) {
    next(err);
  }
}
