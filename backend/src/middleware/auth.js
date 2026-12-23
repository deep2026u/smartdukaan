import jwt from 'jsonwebtoken';
import Shop from '../models/Shop.js';
import User from '../models/User.js';
import { getJwtSecret } from '../config/env.js';

export function signToken(user) {
  return jwt.sign(
    {
      userId: user._id,
      businessId: user.businessId,
      role: user.role,
      name: user.name,
      tv: user.tokenVersion || 0,
    },
    getJwtSecret(),
    { expiresIn: '30d' }
  );
}

export function signAdminToken(user, hours = 12) {
  return jwt.sign(
    {
      userId: user._id,
      role: 'super_admin',
      tokenType: 'super_admin',
      name: user.name,
      email: user.email || '',
      tv: user.tokenVersion || 0,
    },
    getJwtSecret(),
    { expiresIn: `${hours}h` }
  );
}

function readToken(req) {
  const header = req.headers.authorization || '';
  return header.startsWith('Bearer ') ? header.slice(7) : null;
}

/** Explains why a shop may not use the app right now, or returns null when it may. */
export function shopBlockReason(shop) {
  if (!shop) return { code: 'SHOP_NOT_FOUND', message: 'Shop not found.' };
  if (shop.subscriptionStatus === 'suspended') {
    return {
      code: 'SHOP_SUSPENDED',
      message: 'This shop account is suspended. Please contact SmartDukaan support.',
    };
  }
  if (shop.subscriptionStatus === 'pending') {
    return {
      code: 'SHOP_PENDING',
      message: 'This shop is waiting for approval. You can sign in once it is approved.',
    };
  }
  return null;
}

/**
 * Verifies a JWT and loads the user as they are now, so a disabled account, changed
 * permissions, a password reset or a suspended shop takes effect on the next request.
 */
export async function authenticateToken(token) {
  let decoded;
  const secret = getJwtSecret();
  try {
    decoded = jwt.verify(token, secret);
  } catch {
    return { status: 401, message: 'Your session has expired. Please sign in again.' };
  }

  const user = await User.findById(decoded.userId).select('-passwordHash').lean();
  if (!user || user.role === 'super_admin' || decoded.tokenType === 'super_admin') {
    return { status: 401, message: 'Please sign in again.' };
  }
  if (!user.isActive) {
    return { status: 401, message: 'This account has been disabled.' };
  }
  if ((decoded.tv || 0) !== (user.tokenVersion || 0)) {
    return { status: 401, message: 'Your password was changed. Please sign in again.' };
  }

  const shop = await Shop.findOne({ businessId: user.businessId }).select('subscriptionStatus').lean();
  const blocked = shopBlockReason(shop);
  if (blocked) return { status: 403, ...blocked };

  return {
    user: {
      userId: String(user._id),
      businessId: user.businessId,
      role: user.role,
      permissions: user.permissions || {},
      assignedCounter: user.assignedCounter || '',
      name: user.name,
    },
  };
}

/** Attaches req.user & req.businessId for strict multi-tenant isolation. */
export async function requireAuth(req, res, next) {
  try {
    const token = readToken(req);
    if (!token) return res.status(401).json({ message: 'Authentication required' });
    const { user, status, message, code } = await authenticateToken(token);
    if (!user) return res.status(status).json({ message, ...(code ? { code } : {}) });
    req.user = user;
    req.businessId = user.businessId;
    next();
  } catch (err) {
    next(err);
  }
}

export function requireOwner(req, res, next) {
  if (req.user?.role !== 'owner') {
    return res.status(403).json({ message: 'Owner access required' });
  }
  next();
}

export function requirePermission(permKey) {
  return (req, res, next) => {
    if (req.user?.role === 'owner') return next();
    if (req.user?.permissions?.[permKey]) return next();
    return res.status(403).json({ message: `Permission denied: ${permKey} required` });
  };
}

/**
 * Strict server-side Super Admin authorization.
 * Verifies token signature, explicit tokenType, and current DB status/role.
 */
export async function requireSuperAdmin(req, res, next) {
  try {
    const token = readToken(req);
    if (!token) {
      return res.status(401).json({ message: 'Super Admin authentication required' });
    }
    const secret = getJwtSecret();
    let decoded;
    try {
      decoded = jwt.verify(token, secret);
    } catch {
      return res.status(401).json({ message: 'Invalid or expired Super Admin session' });
    }
    if (decoded.role !== 'super_admin' || decoded.tokenType !== 'super_admin') {
      return res.status(403).json({ message: 'Super Admin access required' });
    }
    const admin = await User.findById(decoded.userId).select('-passwordHash');
    if (!admin || !admin.isActive || admin.role !== 'super_admin') {
      return res.status(403).json({ message: 'Super Admin account is inactive or unauthorized' });
    }
    if ((decoded.tv || 0) !== (admin.tokenVersion || 0)) {
      return res.status(401).json({ message: 'Invalid or expired Super Admin session' });
    }
    req.admin = admin;
    next();
  } catch (err) {
    next(err);
  }
}
