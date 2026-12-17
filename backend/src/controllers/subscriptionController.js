import Shop from '../models/Shop.js';
import ActivityLog from '../models/ActivityLog.js';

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
    });
  } catch (err) {
    next(err);
  }
}

export async function upgradePlan(req, res, next) {
  try {
    const { planId, billingCycle = 'monthly' } = req.body;
    const valid = PLANS.find((p) => p.id === planId && p.id !== 'trial');
    if (!valid) {
      return res.status(400).json({ message: 'Invalid subscription plan selected' });
    }

    const durationDays = billingCycle === 'yearly' ? 365 : 30;
    const endsAt = new Date(Date.now() + durationDays * 24 * 60 * 60 * 1000);

    const shop = await Shop.findOneAndUpdate(
      { businessId: req.businessId },
      {
        $set: {
          plan: planId,
          subscriptionStatus: 'active',
          subscriptionEndsAt: endsAt,
        },
      },
      { new: true }
    );

    await ActivityLog.create({
      businessId: req.businessId,
      userId: req.user.userId,
      userName: req.user.name,
      role: req.user.role,
      action: 'PLAN_UPGRADED',
      details: `Upgraded to ${valid.name} (${billingCycle})`,
    });

    res.json({ shop, message: `Upgraded to ${valid.name}!` });
  } catch (err) {
    next(err);
  }
}
