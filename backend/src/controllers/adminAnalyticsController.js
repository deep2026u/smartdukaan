import Shop from '../models/Shop.js';
import User from '../models/User.js';
import SubscriptionPayment from '../models/SubscriptionPayment.js';
import SubscriptionPlan from '../models/SubscriptionPlan.js';
import { PLANS } from './subscriptionController.js';

function getDateWindow(query) {
  const { range = '30d', from, to } = query;
  const now = new Date();
  let start = new Date(now);
  let end = new Date(now);
  end.setHours(23, 59, 59, 999);

  if (range === 'custom' && from && to) {
    start = new Date(`${from}T00:00:00.000Z`);
    end = new Date(`${to}T23:59:59.999Z`);
    return { start, end };
  }
  if (range === 'today') {
    start.setHours(0, 0, 0, 0);
  } else if (range === '7d') {
    start.setDate(start.getDate() - 6);
    start.setHours(0, 0, 0, 0);
  } else if (range === '90d') {
    start.setDate(start.getDate() - 89);
    start.setHours(0, 0, 0, 0);
  } else {
    start.setDate(start.getDate() - 29);
    start.setHours(0, 0, 0, 0);
  }
  return { start, end };
}

export async function getAdminDashboard(req, res, next) {
  try {
    const { start, end } = getDateWindow(req.query);
    const now = new Date();

    const [shops, usersCount, payments, plans] = await Promise.all([
      Shop.find({}).select('businessId name plan subscriptionStatus stateName city category createdAt trialEndsAt subscriptionEndsAt').lean(),
      User.countDocuments({ role: { $in: ['owner', 'cashier'] } }),
      SubscriptionPayment.find({}).lean(),
      SubscriptionPlan.find({}).lean(),
    ]);

    const totalShops = shops.length;
    const activeShops = shops.filter((s) => s.subscriptionStatus === 'active' || s.subscriptionStatus === 'trial').length;
    const inactiveShops = shops.filter((s) => s.subscriptionStatus === 'expired' || s.subscriptionStatus === 'pending' || s.subscriptionStatus === 'cancelled').length;
    const suspendedShops = shops.filter((s) => s.subscriptionStatus === 'suspended').length;
    const trialSubscriptions = shops.filter((s) => s.plan === 'trial' && s.subscriptionStatus !== 'suspended').length;
    const expiredSubscriptions = shops.filter((s) => {
      if (s.subscriptionStatus === 'expired') return true;
      if (s.plan === 'trial' && s.trialEndsAt && new Date(s.trialEndsAt) < now) return true;
      if (s.subscriptionEndsAt && new Date(s.subscriptionEndsAt) < now) return true;
      return false;
    }).length;
    const activeSubscriptions = shops.filter(
      (s) => s.plan !== 'trial' && s.plan !== 'free' && s.subscriptionStatus === 'active'
    ).length;

    const newRegistrations = shops.filter(
      (s) => new Date(s.createdAt) >= start && new Date(s.createdAt) <= end
    ).length;

    // Platform subscription revenue strictly from SubscriptionPayment (never Kirana bill sales)
    const planPriceMap = new Map([
      ...PLANS.map((p) => [p.id, p.priceMonthly]),
      ...plans.map((p) => [String(p.code || '').toLowerCase(), Number(p.monthlyPrice || 0)]),
    ]);
    const mrr = shops.reduce((sum, s) => {
      if (s.subscriptionStatus !== 'active') return sum;
      return sum + (planPriceMap.get(String(s.plan || '').toLowerCase()) || 0);
    }, 0);

    const successfulPayments = payments.filter((p) => p.status === 'successful');
    const totalRevenue = successfulPayments.reduce((s, p) => s + Number(p.amount || 0), 0);
    const pendingPayments = payments
      .filter((p) => p.status === 'pending')
      .reduce((s, p) => s + Number(p.amount || 0), 0);
    const failedPaymentsCount = payments.filter((p) => p.status === 'failed').length;

    // Registration trend (daily buckets inside window)
    const regByDay = new Map();
    for (const s of shops) {
      const dt = new Date(s.createdAt);
      if (dt < start || dt > end) continue;
      const key = dt.toISOString().slice(0, 10);
      regByDay.set(key, (regByDay.get(key) || 0) + 1);
    }
    const registrationsSeries = Array.from(regByDay.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([date, count]) => ({ date: date.slice(5), fullDate: date, registrations: count }));

    // Revenue by plan
    const revByPlanMap = new Map();
    for (const p of successfulPayments) {
      const code = p.planCode || 'OTHER';
      revByPlanMap.set(code, (revByPlanMap.get(code) || 0) + Number(p.amount || 0));
    }
    const revenueByPlan = Array.from(revByPlanMap.entries()).map(([plan, revenue]) => ({
      plan,
      revenue: Math.round(revenue),
    }));

    // Monthly revenue trend
    const revByMonthMap = new Map();
    for (const p of successfulPayments) {
      const dt = new Date(p.paidAt || p.createdAt);
      const key = dt.toISOString().slice(0, 7);
      revByMonthMap.set(key, (revByMonthMap.get(key) || 0) + Number(p.amount || 0));
    }
    const monthlyRevenueSeries = Array.from(revByMonthMap.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([month, revenue]) => ({ month, revenue: Math.round(revenue) }));

    // Shops by state
    const stateMap = new Map();
    for (const s of shops) {
      const st = (s.stateName || '').trim() || 'Unspecified';
      stateMap.set(st, (stateMap.get(st) || 0) + 1);
    }
    const shopsByState = Array.from(stateMap.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([state, count]) => ({ state, count }));

    // Shops by category
    const catMap = new Map();
    for (const s of shops) {
      const cat = (s.category || '').trim() || 'Kirana & Grocery';
      catMap.set(cat, (catMap.get(cat) || 0) + 1);
    }
    const shopsByCategory = Array.from(catMap.entries()).map(([category, count]) => ({
      category,
      count,
    }));

    // Subscription status split
    const subscriptionSplit = [
      { name: 'Active Paid', value: activeSubscriptions },
      { name: 'Trial', value: trialSubscriptions },
      { name: 'Expired', value: expiredSubscriptions },
      { name: 'Suspended', value: suspendedShops },
    ];

    res.json({
      range: { start, end },
      kpis: {
        totalShops,
        activeShops,
        inactiveShops,
        suspendedShops,
        totalUsers: usersCount,
        activeSubscriptions,
        trialSubscriptions,
        expiredSubscriptions,
        mrr: Math.round(mrr),
        totalRevenue: Math.round(totalRevenue),
        pendingPayments: Math.round(pendingPayments),
        failedPaymentsCount,
        newRegistrations,
      },
      charts: {
        registrationsSeries,
        revenueByPlan,
        monthlyRevenueSeries,
        shopsByState,
        shopsByCategory,
        subscriptionSplit,
      },
    });
  } catch (err) {
    next(err);
  }
}
