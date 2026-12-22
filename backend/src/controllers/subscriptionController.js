import Shop from '../models/Shop.js';
import ActivityLog from '../models/ActivityLog.js';
import SubscriptionPayment from '../models/SubscriptionPayment.js';
import crypto from 'crypto';

export const PLANS = [
  {
    id: 'trial',
    name: '14-Day Free Trial',
    priceMonthly: 0,
    features: ['1 Counter', '1 Owner + 1 Staff', 'Offline Billing & UPI QR', 'WhatsApp Bills'],
  },
  {
    id: 'starter',
    name: 'Kirana Starter',
    priceMonthly: 299,
    features: ['1 Counter', 'Up to 2 Staff Logins', 'Cloud Sync & Backup', 'Udhaar Khata'],
  },
  {
    id: 'pro',
    name: 'SmartDukaan Pro',
    priceMonthly: 599,
    features: ['Unlimited Products', 'Unlimited Staff Logins', 'GST Reports & CSV', 'Priority WhatsApp Support'],
  },
];

export async function getSubscription(req, res, next) {
  try {
    const shop = await Shop.findOne({ businessId: req.businessId });
    if (!shop) return res.status(404).json({ message: 'Shop not found' });

    const now = Date.now();
    const trialEnds = shop.trialEndsAt ? new Date(shop.trialEndsAt).getTime() : now;
    const daysLeft =
      shop.plan === 'trial'
        ? Math.max(0, Math.ceil((trialEnds - now) / (1000 * 60 * 60 * 24)))
        : shop.subscriptionEndsAt
          ? Math.max(0, Math.ceil((new Date(shop.subscriptionEndsAt).getTime() - now) / (1000 * 60 * 60 * 24)))
          : 30;

    res.json({
      plan: shop.plan,
      subscriptionStatus: shop.subscriptionStatus,
      trialEndsAt: shop.trialEndsAt,
      subscriptionEndsAt: shop.subscriptionEndsAt,
      daysLeft,
      plans: PLANS,
      pendingRequest: await SubscriptionPayment.findOne({ businessId: req.businessId, status: 'pending' })
        .select('planCode amount billingCycle createdAt')
        .lean(),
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
    const { planId, billingCycle = 'monthly' } = req.body || {};
    const plan = PLANS.find((p) => p.id === planId && p.id !== 'trial');
    if (!plan) {
      return res.status(400).json({ message: 'Invalid subscription plan selected' });
    }
    const annual = ['annual', 'yearly'].includes(billingCycle);
    const shop = await Shop.findOne({ businessId: req.businessId });
    if (!shop) return res.status(404).json({ message: 'Shop not found' });

    // One open request per shop: choosing again replaces it
    const request = await SubscriptionPayment.findOneAndUpdate(
      { businessId: req.businessId, status: 'pending' },
      {
        $set: {
          shopName: shop.name,
          ownerName: req.user.name,
          planCode: plan.id.toUpperCase(),
          billingCycle: annual ? 'annual' : 'monthly',
          amount: annual ? plan.priceMonthly * 12 : plan.priceMonthly,
          method: 'manual',
        },
        $setOnInsert: { txnId: `REQ-${crypto.randomBytes(6).toString('hex').toUpperCase()}` },
      },
      { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true }
    );

    await ActivityLog.create({
      businessId: req.businessId,
      userId: req.user.userId,
      userName: req.user.name,
      role: req.user.role,
      action: 'PLAN_REQUESTED',
      details: `Requested ${plan.name} (${request.billingCycle})`,
    });

    res.status(202).json({
      request,
      message: `${plan.name} requested. It starts as soon as SmartDukaan confirms your payment.`,
    });
  } catch (err) {
    next(err);
  }
}
