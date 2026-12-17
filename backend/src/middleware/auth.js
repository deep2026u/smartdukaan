import jwt from 'jsonwebtoken';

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
