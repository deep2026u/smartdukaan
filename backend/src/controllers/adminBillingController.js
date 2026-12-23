import SubscriptionPlan from '../models/SubscriptionPlan.js';
import SubscriptionPayment from '../models/SubscriptionPayment.js';
import Shop from '../models/Shop.js';
import { logAdminAction } from './adminAuthController.js';
import { escapeRegex, indiaDayStart } from '../utils/validation.js';
import { runInTransaction } from '../utils/transaction.js';
import {
  allPlans,
  DAY_MS,
  daysOf,
  endAfterPayment,
  findPlan,
  planCodeOf,
  RESERVED_CODES,
} from '../utils/plans.js';

export async function listPlans(_req, res, next) {
  try {
    res.json({ plans: await allPlans() });
  } catch (err) {
    next(err);
  }
}

/** Creates or edits a plan. A field left out of the request keeps its saved value. */
export async function upsertPlan(req, res, next) {
  try {
    const body = req.body || {};
    const code = String(req.params.code || body.code || '').trim().toUpperCase();
    if (!code) return res.status(400).json({ message: 'Plan code is required.' });

    const existing = await SubscriptionPlan.findOne({ code }).lean();
    if (!existing) {
      if (!/^[A-Z0-9_-]{2,20}$/.test(code)) {
        return res.status(400).json({ message: 'Plan code: use 2 to 20 letters, numbers, - or _.' });
      }
      if (RESERVED_CODES.includes(code)) {
        return res.status(400).json({ message: `${code} is used by the app. Choose another code.` });
      }
    } else if (body.isNew) {
      return res.status(409).json({ message: `${code} already exists. Use Edit Plan to change it.` });
    }

    const data = { code };
    const numbers = {
      monthlyPrice: 'Monthly price',
      annualPrice: 'Yearly price',
      maxStaff: 'Max staff',
      maxCounters: 'Max counters',
      maxProducts: 'Max products',
    };
    for (const [field, label] of Object.entries(numbers)) {
      if (body[field] === undefined) continue;
      const value = Number(body[field]);
      const blank = body[field] === null || String(body[field]).trim() === '';
      if (blank || !Number.isFinite(value) || value < 0) {
        return res.status(400).json({ message: `${label} must be 0 or more.` });
      }
      data[field] = field.endsWith('Price') ? Math.round(value * 100) / 100 : Math.floor(value);
    }
    if (body.name !== undefined || !existing) data.name = String(body.name || code).trim();
    if (body.isActive !== undefined) data.isActive = body.isActive !== false;
    if (body.features !== undefined) {
      data.features = (Array.isArray(body.features) ? body.features : String(body.features || '').split(','))
        .map((f) => String(f).trim())
        .filter(Boolean);
    }

    const plan = await SubscriptionPlan.findOneAndUpdate(
      { code },
      { $set: data },
      { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true, runValidators: true }
    );

    await logAdminAction(req, {
      action: existing ? 'PLAN_UPDATED' : 'PLAN_CREATED',
      targetType: 'plan',
      targetId: code,
      details: `${plan.name} (₹${plan.monthlyPrice}/mo, ₹${plan.annualPrice}/yr)`,
      previousValue: existing || null,
      newValue: data,
    });

    res.json({ plan });
  } catch (err) {
    next(err);
  }
}

/** Gives a shop a plan by hand. No money is recorded; income comes only from confirmed payments. */
export async function assignShopSubscription(req, res, next) {
  try {
    const { businessId } = req.params;
    const { planCode, billingCycle = 'monthly', durationDays } = req.body || {};
    const shop = await Shop.findOne({ businessId });
    if (!shop) return res.status(404).json({ message: 'Shop not found' });

    const prev = {
      plan: shop.plan,
      subscriptionStatus: shop.subscriptionStatus,
      trialEndsAt: shop.trialEndsAt,
      subscriptionEndsAt: shop.subscriptionEndsAt,
    };

    const code = planCodeOf(planCode || shop.plan);
    if (code !== 'TRIAL' && !findPlan(await allPlans(), code)) {
      return res.status(400).json({ message: 'Choose a plan from the list.' });
    }
    const days = Math.min(3650, Math.max(1, Math.floor(Number(durationDays)) || daysOf(billingCycle)));
    const endsAt = new Date(Date.now() + days * DAY_MS);
    shop.plan = code.toLowerCase();
    // A plan does not lift a suspension or approve a waiting shop; those have their own buttons
    if (!['suspended', 'pending'].includes(shop.subscriptionStatus)) shop.subscriptionStatus = 'active';
    if (code === 'TRIAL') {
      shop.trialEndsAt = endsAt;
      shop.subscriptionEndsAt = null;
    } else {
      shop.subscriptionEndsAt = endsAt;
    }
    await shop.save();

    await logAdminAction(req, {
      action: 'SUBSCRIPTION_UPDATED',
      targetType: 'shop',
      targetId: businessId,
      details: `${shop.name}: ${prev.plan} → ${shop.plan} (${shop.subscriptionStatus}, ${days} days)`,
      previousValue: prev,
      newValue: {
        plan: shop.plan,
        subscriptionStatus: shop.subscriptionStatus,
        trialEndsAt: shop.trialEndsAt,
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
      if (from) filter.createdAt.$gte = indiaDayStart(from);
      if (to) filter.createdAt.$lt = indiaDayStart(to, 1);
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

const NEXT_STATUS = {
  pending: ['successful', 'failed'],
  failed: ['successful'],
  successful: ['refunded'],
  refunded: [],
};

const refuse = (status, message) => Object.assign(new Error(message), { statusCode: status });

/** Turns the paid plan on, and remembers what the shop had before in case the money is returned. */
function startPlan(shop, payment, plans) {
  payment.previousPlan = shop.plan;
  payment.previousEndsAt = shop.subscriptionEndsAt;
  shop.subscriptionEndsAt = endAfterPayment({
    shop,
    plans,
    planCode: payment.planCode,
    cycle: payment.billingCycle,
  });
  shop.plan = planCodeOf(payment.planCode).toLowerCase();
  if (shop.subscriptionStatus !== 'suspended') shop.subscriptionStatus = 'active';
  payment.planEndsAt = shop.subscriptionEndsAt;
}

/** Takes back what a refunded payment gave. */
function endPlan(shop, payment) {
  if (!payment.planEndsAt || planCodeOf(shop.plan) !== planCodeOf(payment.planCode)) return;
  const end = new Date(shop.subscriptionEndsAt || 0).getTime();
  if (end === payment.planEndsAt.getTime()) {
    // Nothing changed since this payment, so put the shop back as it was
    shop.plan = payment.previousPlan || 'trial';
    shop.subscriptionEndsAt = payment.previousEndsAt || null;
  } else {
    shop.subscriptionEndsAt = new Date(end - daysOf(payment.billingCycle) * DAY_MS);
  }
}

export async function updatePaymentStatus(req, res, next) {
  try {
    const { status, notes = '', amount, planCode, billingCycle } = req.body || {};
    if (!NEXT_STATUS[status]) {
      return res.status(400).json({ message: 'Invalid payment status.' });
    }
    const plans = await allPlans();

    const { payment, prevStatus } = await runInTransaction(async (session) => {
      let doc = await SubscriptionPayment.findById(req.params.id).session(session);
      if (!doc) throw refuse(404, 'Payment not found');
      const before = doc.status;
      // A second click on the same button must not add the days twice
      if (before === status) return { payment: doc, prevStatus: before };
      if (!NEXT_STATUS[before].includes(status)) {
        throw refuse(409, `This payment is already ${before}. Refresh the page.`);
      }
      // The owner can change an open request while this page is showing the old one
      const changed =
        (amount !== undefined && Number(amount) !== doc.amount) ||
        (planCode !== undefined && planCode !== doc.planCode) ||
        (billingCycle !== undefined && billingCycle !== doc.billingCycle);
      if (changed) throw refuse(409, 'The shop has changed this request. Refresh the page and check the new amount.');

      const shop = await Shop.findOne({ businessId: doc.businessId }).session(session);
      if (!shop && status === 'successful') throw refuse(404, 'Shop for this payment not found');

      // Only one of two clicks at the same moment gets past here, also on a database without transactions
      const seen = { amount: doc.amount, planCode: doc.planCode, billingCycle: doc.billingCycle };
      doc = await SubscriptionPayment.findOneAndUpdate(
        { _id: doc._id, status: before, ...seen },
        { $set: { status } },
        { returnDocument: 'after', session }
      );
      if (!doc) {
        const latest = await SubscriptionPayment.findById(req.params.id).session(session);
        if (latest?.status === status) return { payment: latest, prevStatus: status };
        throw refuse(409, 'This payment has just changed. Refresh the page.');
      }

      if (status === 'successful' || status === 'refunded') {
        if (status === 'successful') {
          startPlan(shop, doc, plans);
          doc.paidAt = new Date();
        } else {
          if (shop) endPlan(shop, doc);
          doc.refundedAt = new Date();
        }
        if (shop) await shop.save({ session });
      }
      if (notes) doc.notes = notes;
      await doc.save({ session });
      return { payment: doc, prevStatus: before };
    });

    if (prevStatus !== status) {
      await logAdminAction(req, {
        action: status === 'refunded' ? 'PAYMENT_REFUNDED' : 'PAYMENT_STATUS_UPDATED',
        targetType: 'payment',
        targetId: payment.txnId,
        details: `${payment.txnId} (${payment.shopName}, ₹${payment.amount}): ${prevStatus} → ${status}`,
        previousValue: { status: prevStatus },
        newValue: { status },
      });
    }

    res.json({ payment });
  } catch (err) {
    next(err);
  }
}
