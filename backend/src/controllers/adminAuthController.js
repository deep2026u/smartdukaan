import bcrypt from 'bcryptjs';
import User from '../models/User.js';
import AuditLog from '../models/AuditLog.js';
import { signAdminToken } from '../middleware/auth.js';

export function getClientIp(req) {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.length > 0) return fwd.split(',')[0].trim();
  return req.socket?.remoteAddress || req.ip || '';
}

export async function logAdminAction(req, payload) {
  try {
    await AuditLog.create({
      adminId: req.admin._id,
      adminName: req.admin.name,
      adminEmail: req.admin.email || '',
      action: payload.action,
      targetType: payload.targetType || 'platform',
      targetId: String(payload.targetId || ''),
      details: payload.details || '',
      previousValue: payload.previousValue ?? null,
      newValue: payload.newValue ?? null,
      ipAddress: getClientIp(req),
    });
  } catch {
    // Do not crash primary action if audit write fails
  }
}

export async function adminLogin(req, res, next) {
  try {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');

    if (!email || !password) {
      return res.status(400).json({ message: 'Email and password are required.' });
    }

    const admin = await User.findOne({ email, role: 'super_admin' });
    if (!admin) {
      return res.status(401).json({ message: 'Invalid Super Admin credentials.' });
    }
    if (!admin.isActive) {
      return res.status(403).json({ message: 'This Super Admin account is disabled.' });
    }

    const ok = await bcrypt.compare(password, admin.passwordHash);
    if (!ok) {
      return res.status(401).json({ message: 'Invalid Super Admin credentials.' });
    }

    admin.lastLoginAt = new Date();
    await admin.save();

    const token = signAdminToken(admin);

    await AuditLog.create({
      adminId: admin._id,
      adminName: admin.name,
      adminEmail: admin.email || '',
      action: 'ADMIN_LOGIN',
      targetType: 'auth',
      targetId: String(admin._id),
      details: 'Super Admin signed in',
      ipAddress: getClientIp(req),
    });

    res.json({
      token,
      admin: {
        id: admin._id,
        name: admin.name,
        email: admin.email,
        phone: admin.phone,
        role: admin.role,
        lastLoginAt: admin.lastLoginAt,
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function adminMe(req, res) {
  const admin = req.admin;
  res.json({
    admin: {
      id: admin._id,
      name: admin.name,
      email: admin.email,
      phone: admin.phone,
      role: admin.role,
      lastLoginAt: admin.lastLoginAt,
    },
  });
}

export async function adminLogout(req, res) {
  await logAdminAction(req, {
    action: 'ADMIN_LOGOUT',
    targetType: 'auth',
    targetId: req.admin._id,
    details: 'Super Admin signed out',
  });
  res.json({ ok: true });
}
