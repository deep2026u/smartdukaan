import jwt from 'jsonwebtoken';
import User from '../models/User.js';

const JWT_SECRET = () => process.env.JWT_SECRET || 'smartdukaan_dev_secret';

export function signToken(user) {
  return jwt.sign(
    {
      userId: user._id,
      businessId: user.businessId,
      role: user.role,
      permissions: user.permissions || {},
      name: user.name,
    },
    JWT_SECRET(),
    { expiresIn: '30d' }
  );
}

export function signAdminToken(user) {
  return jwt.sign(
    {
      userId: user._id,
      role: 'super_admin',
      tokenType: 'super_admin',
      name: user.name,
      email: user.email || '',
    },
    JWT_SECRET(),
    { expiresIn: '12h' }
  );
}

/**
 * Verifies JWT and attaches req.user & req.businessId for strict multi-tenant isolation.
 */
export function requireAuth(req, res, next) {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;
  if (!token) {
    return res.status(401).json({ message: 'Authentication required' });
  }

  try {
    const decoded = jwt.verify(token, JWT_SECRET());
    req.user = decoded;
    req.businessId = decoded.businessId;
    next();
  } catch {
    return res.status(401).json({ message: 'Invalid or expired token' });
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
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;
  if (!token) {
    return res.status(401).json({ message: 'Super Admin authentication required' });
  }

  try {
    const decoded = jwt.verify(token, JWT_SECRET());
    if (decoded.role !== 'super_admin' || decoded.tokenType !== 'super_admin') {
      return res.status(403).json({ message: 'Super Admin access required' });
    }
    const admin = await User.findById(decoded.userId).select('-passwordHash');
    if (!admin || !admin.isActive || admin.role !== 'super_admin') {
      return res.status(403).json({ message: 'Super Admin account is inactive or unauthorized' });
    }
    req.admin = admin;
    next();
  } catch {
    return res.status(401).json({ message: 'Invalid or expired Super Admin session' });
  }
}
