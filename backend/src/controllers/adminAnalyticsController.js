import Shop from '../models/Shop.js';
import User from '../models/User.js';
import SubscriptionPayment from '../models/SubscriptionPayment.js';
import { isPlanOver } from '../utils/planAccess.js';
import { planCodeOf } from '../utils/plans.js';
import { indiaDay, indiaDayStart } from '../utils/validation.js';

/** Days are Indian calendar days, whatever time zone the server runs in. */
function getDateWindow({ range = '30d', from, to }) {
  if (range === 'custom' && from && to) {
    return { start: indiaDayStart(from), end: new Date(indiaDayStart(to, 1).getTime() - 1) };
  }
  const days = { today: 1, '7d': 7, '90d': 90 }[range] || 30;
  const today = indiaDay();
  return { start: indiaDayStart(today, 1 - days), end: new Date(indiaDayStart(today, 1).getTime() - 1) };
}

export async function getAdminDashboard(req, res, next) {
  try {
    const { start, end } = getDateWindow(req.query);

    const [shops, usersCount, payments] = await Promise.all([
      Shop.find({}).select('businessId name plan subscriptionStatus stateName city category createdAt trialEndsAt subscriptionEndsAt').lean(),
      User.countDocuments({ role: { $in: ['owner', 'cashier'] } }),
      SubscriptionPayment.find({}).lean(),
    ]);

    const totalShops = shops.length;
    // Every shop is counted in exactly one of these groups
    const suspendedShops = shops.filter((s) => s.subscriptionStatus === 'suspended').length;
    const waitingShops = shops.filter((s) => s.subscriptionStatus === 'pending').length;
    const open = shops.filter((s) => !['suspended', 'pending'].includes(s.subscriptionStatus));
    const running = open.filter((s) => !isPlanOver(s));
    const activeShops = running.length;
    const expiredSubscriptions = open.length - running.length;
    const trialSubscriptions = running.filter((s) => s.plan === 'trial').length;
    const paidPlanShops = running.filter((s) => !['trial', 'free'].includes(s.plan));
    const activeSubscriptions = paidPlanShops.length;

    const newRegistrations = shops.filter(
      (s) => new Date(s.createdAt) >= start && new Date(s.createdAt) <= end
    ).length;

    // Platform subscription revenue strictly from SubscriptionPayment (never Kirana bill sales)
    const successfulPayments = payments.filter((p) => p.status === 'successful');

    // Monthly income is what each running shop last paid, so a new price counts only once it is paid.
    // A yearly payment is spread over 12 months. Plans given by hand bring in nothing.
    const lastPaid = new Map();
    for (const p of successfulPayments) {
      const seen = lastPaid.get(p.businessId);
      if (!seen || new Date(p.paidAt) > new Date(seen.paidAt)) lastPaid.set(p.businessId, p);
    }
    const mrr = paidPlanShops.reduce((sum, s) => {
      const paid = lastPaid.get(s.businessId);
      if (!paid || planCodeOf(paid.planCode) !== planCodeOf(s.plan)) return sum;
      return sum + (paid.billingCycle === 'annual' ? paid.amount / 12 : paid.amount);
    }, 0);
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
      const key = indiaDay(dt);
      regByDay.set(key, (regByDay.get(key) || 0) + 1);
    }
    const registrationsSeries = Array.from(regByDay.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([date, count]) => ({ date: date.slice(5), fullDate: date, registrations: count }));

    // Revenue by plan
    const revByPlanMap = new Map();
    for (const p of successfulPayments) {
      const code = planCodeOf(p.planCode) || 'OTHER';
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
      const key = indiaDay(dt).slice(0, 7);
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
      { name: 'Paid plan', value: activeSubscriptions },
      { name: 'Trial or free', value: activeShops - activeSubscriptions },
      { name: 'Expired', value: expiredSubscriptions },
      { name: 'Suspended', value: suspendedShops },
    ];

    res.json({
      range: { start, end },
      kpis: {
        totalShops,
        activeShops,
        waitingShops,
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
