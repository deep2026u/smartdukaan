import SubscriptionPlan from '../models/SubscriptionPlan.js';
import SubscriptionPayment from '../models/SubscriptionPayment.js';
import Shop from '../models/Shop.js';
import { logAdminAction } from './adminAuthController.js';
import { escapeRegex } from '../utils/validation.js';

const DAY_MS = 24 * 60 * 60 * 1000;

const DEFAULT_PLANS = [
  {
    code: 'FREE',
    name: 'Free Plan',
    monthlyPrice: 0,
    annualPrice: 0,
    trialDays: 14,
    maxStaff: 1,
    maxCounters: 1,
    maxProducts: 200,
    features: ['1 Counter', '1 Owner Login', 'Offline Billing', 'WhatsApp Receipts'],
    isActive: true,
  },
  {
    code: 'BASIC',
    name: 'Basic Kirana',
    monthlyPrice: 299,
    annualPrice: 2990,
    trialDays: 14,
    maxStaff: 2,
    maxCounters: 2,
    maxProducts: 2000,
    features: ['2 Counters', '2 Staff Logins', 'Cloud Sync', 'Udhaar Khata'],
    isActive: true,
  },
  {
    code: 'PREMIUM',
    name: 'Premium Store',
    monthlyPrice: 599,
    annualPrice: 5990,
    trialDays: 14,
    maxStaff: 5,
    maxCounters: 5,
    maxProducts: 10000,
    features: ['5 Counters', '5 Staff Logins', 'GST Reports', 'Stock & Suppliers'],
    isActive: true,
  },
  {
    code: 'ENTERPRISE',
    name: 'Enterprise',
    monthlyPrice: 1499,
    annualPrice: 14990,
    trialDays: 30,
    maxStaff: 25,
    maxCounters: 15,
    maxProducts: 50000,
    features: ['Unlimited Support', 'Multi-Counter Analytics', 'Priority Onboarding'],
    isActive: true,
  },
];

async function ensureDefaultPlans() {
  const count = await SubscriptionPlan.countDocuments();
  if (count === 0) {
    await SubscriptionPlan.insertMany(DEFAULT_PLANS);
  }
}

export async function listPlans(_req, res, next) {
  try {
    await ensureDefaultPlans();
    const plans = await SubscriptionPlan.find({}).sort({ monthlyPrice: 1 }).lean();
    res.json({ plans });
  } catch (err) {
    next(err);
  }
}

export async function upsertPlan(req, res, next) {
  try {
    const code = String(req.body.code || '').trim().toUpperCase();
    if (!code) return res.status(400).json({ message: 'Plan code is required.' });

    const existing = await SubscriptionPlan.findOne({ code }).lean();
    const data = {
      code,
      name: String(req.body.name || code).trim(),
      monthlyPrice: Math.max(0, Number(req.body.monthlyPrice) || 0),
      annualPrice: Math.max(0, Number(req.body.annualPrice) || 0),
      trialDays: Math.max(0, Number(req.body.trialDays) || 0),
      maxStaff: Math.max(0, Number(req.body.maxStaff) || 0),
      maxCounters: Math.max(1, Number(req.body.maxCounters) || 1),
      maxProducts: Math.max(0, Number(req.body.maxProducts) || 0),
      billingInterval: req.body.billingInterval === 'annual' ? 'annual' : 'monthly',
      features: Array.isArray(req.body.features)
        ? req.body.features.map((f) => String(f).trim()).filter(Boolean)
        : String(req.body.features || '')
            .split(',')
            .map((f) => f.trim())
            .filter(Boolean),
      isActive: req.body.isActive !== false,
    };

    const plan = await SubscriptionPlan.findOneAndUpdate(
      { code },
      { $set: data },
      { upsert: true, returnDocument: 'after' }
    );

    await logAdminAction(req, {
      action: existing ? 'PLAN_UPDATED' : 'PLAN_CREATED',
      targetType: 'plan',
      targetId: code,
      details: `${data.name} (₹${data.monthlyPrice}/mo)`,
      previousValue: existing || null,
      newValue: data,
    });

    res.json({ plan });
  } catch (err) {
    next(err);
  }
}

export async function assignShopSubscription(req, res, next) {
  try {
    const { businessId } = req.params;
    const { planCode, billingCycle = 'monthly', durationDays = 30, status = 'active' } = req.body;
    const shop = await Shop.findOne({ businessId });
    if (!shop) return res.status(404).json({ message: 'Shop not found' });

    const prev = {
      plan: shop.plan,
      subscriptionStatus: shop.subscriptionStatus,
      subscriptionEndsAt: shop.subscriptionEndsAt,
    };

    const normalizedPlan = String(planCode || shop.plan).toLowerCase();
    const days = Math.max(1, Number(durationDays) || (billingCycle === 'annual' ? 365 : 30));
    shop.plan = normalizedPlan;
    shop.subscriptionStatus = status;
    shop.subscriptionEndsAt = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
    await shop.save();

    await logAdminAction(req, {
      action: 'SUBSCRIPTION_UPDATED',
      targetType: 'shop',
      targetId: businessId,
      details: `${shop.name}: ${prev.plan} → ${shop.plan} (${status}, ${days} days)`,
      previousValue: prev,
      newValue: {
        plan: shop.plan,
        subscriptionStatus: shop.subscriptionStatus,
        subscriptionEndsAt: shop.subscriptionEndsAt,
      },
    });

    res.json({ shop });
  } catch (err) {
    next(err);
  }
}

export async function listPayments(req, res, next) {
  try {
    const { search = '', status = '', from = '', to = '', page = 1, limit = 20 } = req.query;
    const filter = {};
    if (status) filter.status = status;
    if (from || to) {
      filter.createdAt = {};
      if (from) filter.createdAt.$gte = new Date(`${from}T00:00:00.000Z`);
      if (to) filter.createdAt.$lte = new Date(`${to}T23:59:59.999Z`);
    }
    const q = escapeRegex(search);
    if (q) {
      filter.$or = [
        { txnId: { $regex: q, $options: 'i' } },
        { shopName: { $regex: q, $options: 'i' } },
        { ownerName: { $regex: q, $options: 'i' } },
        { gatewayRef: { $regex: q, $options: 'i' } },
      ];
    }

    const safeLimit = Math.min(100, Math.max(1, Number(limit) || 20));
    const safePage = Math.max(1, Number(page) || 1);

    const [total, items] = await Promise.all([
      SubscriptionPayment.countDocuments(filter),
      SubscriptionPayment.find(filter)
        .sort({ createdAt: -1 })
        .skip((safePage - 1) * safeLimit)
        .limit(safeLimit)
        .lean(),
    ]);

    res.json({ items, total, page: safePage, pages: Math.max(1, Math.ceil(total / safeLimit)) });
  } catch (err) {
    next(err);
  }
}

export async function updatePaymentStatus(req, res, next) {
  try {
    const { id } = req.params;
    const { status, notes = '' } = req.body;
    const allowed = ['successful', 'pending', 'failed', 'refunded'];
    if (!allowed.includes(status)) {
      return res.status(400).json({ message: 'Invalid payment status.' });
    }
    const payment = await SubscriptionPayment.findById(id);
    if (!payment) return res.status(404).json({ message: 'Payment not found' });

    const prevStatus = payment.status;
    payment.status = status;
    if (notes) payment.notes = notes;
    if (status === 'refunded') payment.refundedAt = new Date();
    if (status === 'successful' && !payment.paidAt) payment.paidAt = new Date();

    // Confirming the payment is what turns the plan on. Paying early adds to the time left.
    if (status === 'successful' && prevStatus !== 'successful') {
      const shop = await Shop.findOne({ businessId: payment.businessId });
      if (!shop) return res.status(404).json({ message: 'Shop for this payment not found' });
      const days = payment.billingCycle === 'annual' ? 365 : 30;
      const from = Math.max(Date.now(), new Date(shop.subscriptionEndsAt || 0).getTime());
      shop.plan = payment.planCode.toLowerCase();
      shop.subscriptionEndsAt = new Date(from + days * DAY_MS);
      if (shop.subscriptionStatus !== 'suspended') shop.subscriptionStatus = 'active';
      await shop.save();
    }
    await payment.save();

    await logAdminAction(req, {
      action: status === 'refunded' ? 'PAYMENT_REFUNDED' : 'PAYMENT_STATUS_UPDATED',
      targetType: 'payment',
      targetId: payment.txnId,
      details: `${payment.txnId} (${payment.shopName}): ${prevStatus} → ${status}`,
      previousValue: { status: prevStatus },
      newValue: { status },
    });

    res.json({ payment });
  } catch (err) {
    next(err);
  }
}
