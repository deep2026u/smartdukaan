import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import Shop from '../models/Shop.js';
import User from '../models/User.js';
import SubscriptionPayment from '../models/SubscriptionPayment.js';
import AuditLog from '../models/AuditLog.js';
import { logAdminAction } from './adminAuthController.js';
import { escapeRegex } from '../utils/validation.js';
import { DAY_MS } from '../utils/plans.js';
import { getSettings } from '../utils/platformSettings.js';
import { isPlanOver, planAccess, planOverFilter, planUsage } from '../utils/planAccess.js';

export async function listAllShops(req, res, next) {
  try {
    const {
      search = '',
      status = '',
      plan = '',
      state = '',
      city = '',
      page = 1,
      limit = 15,
      sort = 'createdAt',
      order = 'desc',
    } = req.query;

    const filter = {};
    // A plan runs out by date, so "expired" and "active" look at the dates too
    if (status === 'expired') {
      filter.$and = [planOverFilter(), { subscriptionStatus: { $nin: ['suspended', 'pending'] } }];
    } else if (status === 'active') {
      filter.subscriptionStatus = 'active';
      filter.$nor = planOverFilter().$or;
    } else if (status) {
      filter.subscriptionStatus = status;
    }
    if (plan) filter.plan = plan;
    if (state) filter.stateName = { $regex: escapeRegex(state), $options: 'i' };
    if (city) filter.city = { $regex: escapeRegex(city), $options: 'i' };
    const q = escapeRegex(search);
    if (q) {
      filter.$or = [
        { name: { $regex: q, $options: 'i' } },
        { phone: { $regex: q, $options: 'i' } },
        { email: { $regex: q, $options: 'i' } },
        { businessId: { $regex: q, $options: 'i' } },
        { city: { $regex: q, $options: 'i' } },
        { stateName: { $regex: q, $options: 'i' } },
      ];
    }

    const allowedSort = ['createdAt', 'name', 'plan', 'subscriptionStatus'];
    const sortField = allowedSort.includes(sort) ? sort : 'createdAt';
    const sortObj = { [sortField]: order === 'asc' ? 1 : -1 };

    const safeLimit = Math.min(100, Math.max(1, Number(limit) || 15));
    const safePage = Math.max(1, Number(page) || 1);

    const [total, shops] = await Promise.all([
      Shop.countDocuments(filter),
      Shop.find(filter)
        .sort(sortObj)
        .skip((safePage - 1) * safeLimit)
        .limit(safeLimit)
        .lean(),
    ]);

    const bIds = shops.map((s) => s.businessId);
    const owners = await User.find({ businessId: { $in: bIds }, role: 'owner' })
      .select('businessId name email phone lastLoginAt isActive')
      .lean();
    const ownerMap = new Map(owners.map((o) => [o.businessId, o]));

    const items = shops.map((s) => {
      const o = ownerMap.get(s.businessId);
      return {
        ...s,
        planOver: isPlanOver(s),
        ownerName: o?.name || '—',
        ownerEmail: o?.email || s.email || '—',
        ownerPhone: o?.phone || s.phone,
        ownerActive: o?.isActive ?? true,
        ownerLastLoginAt: o?.lastLoginAt || null,
      };
    });

    res.json({
      items,
      total,
      page: safePage,
      pages: Math.max(1, Math.ceil(total / safeLimit)),
    });
  } catch (err) {
    next(err);
  }
}

export async function getShopDetails(req, res, next) {
  try {
    const { businessId } = req.params;
    const shop = await Shop.findOne({ businessId }).lean();
    if (!shop) return res.status(404).json({ message: 'Shop not found' });

    const [users, payments, auditLogs, access, usage] = await Promise.all([
      User.find({ businessId }).select('-passwordHash').lean(),
      SubscriptionPayment.find({ businessId }).sort({ createdAt: -1 }).limit(30).lean(),
      AuditLog.find({ targetType: 'shop', targetId: businessId }).sort({ createdAt: -1 }).limit(30).lean(),
      planAccess(shop),
      planUsage(businessId),
    ]);

    const owner = users.find((u) => u.role === 'owner') || null;
    const staffCount = users.filter((u) => u.role === 'cashier').length;

    res.json({ shop: { ...shop, planOver: isPlanOver(shop) }, access, usage, owner, staffCount, users, payments, auditLogs });
  } catch (err) {
    next(err);
  }
}

export async function updateShopStatus(req, res, next) {
  try {
    const { businessId } = req.params;
    const { status, reason = '' } = req.body;
    const allowed = ['active', 'suspended', 'expired', 'pending', 'cancelled'];
    if (!allowed.includes(status)) {
      return res.status(400).json({ message: 'Invalid shop status.' });
    }

    const shop = await Shop.findOne({ businessId });
    if (!shop) return res.status(404).json({ message: 'Shop not found' });

    const prevStatus = shop.subscriptionStatus;
    shop.subscriptionStatus = status;
    // The free trial starts when the shop is let in, not while it was waiting
    if (prevStatus === 'pending' && status === 'active' && shop.plan === 'trial') {
      shop.trialEndsAt = new Date(Date.now() + (await getSettings()).defaultTrialDays * DAY_MS);
    }
    await shop.save();

    await logAdminAction(req, {
      action:
        status === 'suspended'
          ? 'SHOP_SUSPENDED'
          : status === 'active'
            ? prevStatus === 'pending'
              ? 'SHOP_APPROVED'
              : 'SHOP_REACTIVATED'
            : 'SHOP_STATUS_UPDATED',
      targetType: 'shop',
      targetId: businessId,
      details: `${shop.name}: ${prevStatus} → ${status}${reason ? ` (${reason})` : ''}`,
      previousValue: { subscriptionStatus: prevStatus },
      newValue: { subscriptionStatus: status },
    });

    res.json({ shop });
  } catch (err) {
    next(err);
  }
}

export async function listAllUsers(req, res, next) {
  try {
    const { search = '', role = '', status = '', page = 1, limit = 20 } = req.query;
    const filter = {};
    if (role && ['owner', 'cashier', 'super_admin'].includes(role)) {
      filter.role = role;
    } else {
      filter.role = { $in: ['owner', 'cashier'] };
    }
    if (status === 'active') filter.isActive = true;
    if (status === 'suspended') filter.isActive = false;
    const q = escapeRegex(search);
    if (q) {
      filter.$or = [
        { name: { $regex: q, $options: 'i' } },
        { phone: { $regex: q, $options: 'i' } },
        { email: { $regex: q, $options: 'i' } },
      ];
    }

    const safeLimit = Math.min(100, Math.max(1, Number(limit) || 20));
    const safePage = Math.max(1, Number(page) || 1);

    const [total, users] = await Promise.all([
      User.countDocuments(filter),
      User.find(filter)
        .select('-passwordHash')
        .sort({ createdAt: -1 })
        .skip((safePage - 1) * safeLimit)
        .limit(safeLimit)
        .lean(),
    ]);

    const bIds = [...new Set(users.map((u) => u.businessId))];
    const shops = await Shop.find({ businessId: { $in: bIds } })
      .select('businessId name subscriptionStatus plan')
      .lean();
    const shopMap = new Map(shops.map((s) => [s.businessId, s]));

    res.json({
      items: users.map((u) => ({
        ...u,
        shopName: shopMap.get(u.businessId)?.name || 'Platform',
        shopPlan: shopMap.get(u.businessId)?.plan || '',
      })),
      total,
      page: safePage,
      pages: Math.max(1, Math.ceil(total / safeLimit)),
    });
  } catch (err) {
    next(err);
  }
}

export async function updateUserStatus(req, res, next) {
  try {
    const { id } = req.params;
    const { isActive } = req.body;
    const user = await User.findById(id).select('-passwordHash');
    if (!user) return res.status(404).json({ message: 'User not found' });
    if (String(user._id) === String(req.admin._id) && isActive === false) {
      return res.status(400).json({ message: 'Cannot suspend your own Super Admin account.' });
    }
    const prev = user.isActive;
    user.isActive = Boolean(isActive);
    user.suspendedByAdmin = !user.isActive;
    await user.save();

    await logAdminAction(req, {
      action: user.isActive ? 'USER_REACTIVATED' : 'USER_SUSPENDED',
      targetType: 'user',
      targetId: String(user._id),
      details: `${user.name} (${user.phone}): ${prev ? 'active' : 'suspended'} → ${user.isActive ? 'active' : 'suspended'}`,
      previousValue: { isActive: prev },
      newValue: { isActive: user.isActive },
    });

    res.json({ user });
  } catch (err) {
    next(err);
  }
}

/**
 * Gives a shop user a new temporary password. It is shown once to the Super Admin and
 * only its hash is stored. This is how owners recover access while there is no SMS OTP.
 */
export async function resetUserPassword(req, res, next) {
  try {
    const user = await User.findOne({ _id: req.params.id, role: { $in: ['owner', 'cashier'] } });
    if (!user) return res.status(404).json({ message: 'User not found' });

    // No 0/O or 1/l/I, because this gets read out over the phone
    const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789';
    const temporaryPassword = Array.from({ length: 10 }, () => alphabet[crypto.randomInt(alphabet.length)]).join('');
    user.passwordHash = await bcrypt.hash(temporaryPassword, 10);
    user.tokenVersion = (user.tokenVersion || 0) + 1;
    await user.save();

    await logAdminAction(req, {
      action: 'USER_PASSWORD_RESET',
      targetType: 'user',
      targetId: String(user._id),
      details: `Temporary password issued for ${user.name} (${user.phone})`,
    });
    res.json({ temporaryPassword });
  } catch (err) {
    next(err);
  }
}

export async function globalSearch(req, res, next) {
  try {
    const { q = '', limit = 10 } = req.query;
    const query = escapeRegex(q);
    const safeLimit = Math.min(50, Math.max(1, Number(limit) || 10));
    const results = { shops: [], users: [], payments: [] };

    if (!query) {
      return res.json(results);
    }

    const regex = { $regex: query, $options: 'i' };

    // Search shops: name, businessId, phone, email
    const shops = await Shop.find({
      $or: [
        { name: regex },
        { businessId: regex },
        { phone: regex },
        { email: regex },
      ],
    })
      .select('businessId name phone email plan subscriptionStatus city stateName')
      .limit(safeLimit)
      .lean();

    results.shops = shops.map((s) => ({
      type: 'shop',
      id: s.businessId,
      title: s.name,
      subtitle: `Shop ID: ${s.businessId}`,
      meta: [
        { label: 'Owner Mobile', value: s.phone },
        { label: 'Email', value: s.email || '—' },
        { label: 'Plan', value: s.plan },
        { label: 'Status', value: s.subscriptionStatus },
        { label: 'Location', value: [s.city, s.stateName].filter(Boolean).join(', ') || '—' },
      ],
      link: `/super-admin/shops/${s.businessId}`,
    }));

    // Search users (owners & cashiers): name, phone, email
    const users = await User.find({
      role: { $in: ['owner', 'cashier'] },
      $or: [{ name: regex }, { phone: regex }, { email: regex }],
    })
      .select('name phone email role businessId isActive')
      .limit(safeLimit)
      .lean();

    const uBizIds = [...new Set(users.map((u) => u.businessId))];
    const uShops = await Shop.find({ businessId: { $in: uBizIds } })
      .select('businessId name')
      .lean();
    const uShopMap = new Map(uShops.map((s) => [s.businessId, s.name]));

    results.users = users.map((u) => ({
      type: 'user',
      id: String(u._id),
      title: u.name,
      subtitle: `${u.role === 'owner' ? 'Owner' : 'Cashier'} • ${uShopMap.get(u.businessId) || 'Platform'}`,
      meta: [
        { label: 'Mobile', value: u.phone },
        { label: 'Email', value: u.email || '—' },
        { label: 'Shop', value: uShopMap.get(u.businessId) || '—' },
        { label: 'Status', value: u.isActive ? 'Active' : 'Suspended' },
      ],
      link: `/super-admin/users?search=${encodeURIComponent(u.phone)}`,
    }));

    // Search payments: txnId, shopName, ownerName
    const payments = await SubscriptionPayment.find({
      $or: [{ txnId: regex }, { shopName: regex }, { ownerName: regex }],
    })
      .select('txnId shopName ownerName planCode amount status createdAt businessId')
      .sort({ createdAt: -1 })
      .limit(safeLimit)
      .lean();

    results.payments = payments.map((p) => ({
      type: 'payment',
      id: String(p._id),
      title: p.txnId,
      subtitle: `${p.shopName} • ${p.ownerName}`,
      meta: [
        { label: 'Plan', value: p.planCode },
        { label: 'Amount', value: `₹${Number(p.amount).toLocaleString('en-IN')}` },
        { label: 'Status', value: p.status },
        { label: 'Date', value: new Date(p.createdAt).toLocaleDateString('en-IN') },
      ],
      link: `/super-admin/payments?search=${encodeURIComponent(p.txnId)}`,
    }));

    res.json(results);
  } catch (err) {
    next(err);
  }
}
