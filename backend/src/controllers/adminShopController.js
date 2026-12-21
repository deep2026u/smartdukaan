import Shop from '../models/Shop.js';
import User from '../models/User.js';
import SubscriptionPayment from '../models/SubscriptionPayment.js';
import AuditLog from '../models/AuditLog.js';
import { logAdminAction } from './adminAuthController.js';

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
    if (status) filter.subscriptionStatus = status;
    if (plan) filter.plan = plan;
    if (state) filter.stateName = { $regex: String(state).trim(), $options: 'i' };
    if (city) filter.city = { $regex: String(city).trim(), $options: 'i' };
    if (search.trim()) {
      const q = String(search).trim();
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

    const [users, payments, auditLogs] = await Promise.all([
      User.find({ businessId }).select('-passwordHash').lean(),
      SubscriptionPayment.find({ businessId }).sort({ createdAt: -1 }).limit(30).lean(),
      AuditLog.find({ targetType: 'shop', targetId: businessId }).sort({ createdAt: -1 }).limit(30).lean(),
    ]);

    const owner = users.find((u) => u.role === 'owner') || null;
    const staffCount = users.filter((u) => u.role === 'cashier').length;

    res.json({ shop, owner, staffCount, users, payments, auditLogs });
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
    await shop.save();

    await logAdminAction(req, {
      action:
        status === 'suspended'
          ? 'SHOP_SUSPENDED'
          : status === 'active'
            ? 'SHOP_REACTIVATED'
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
    if (search.trim()) {
      const q = String(search).trim();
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
