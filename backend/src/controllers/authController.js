import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import Shop from '../models/Shop.js';
import User from '../models/User.js';
import ActivityLog from '../models/ActivityLog.js';
import PlatformSetting from '../models/PlatformSetting.js';
import { allowDevOtp } from '../config/env.js';
import { shopBlockReason, signToken } from '../middleware/auth.js';
import { createAttemptLimiter } from '../utils/attemptLimiter.js';
import { loadShopWithSeqs } from '../utils/invoiceSeq.js';
import { cleanPhone as toPhone } from '../utils/validation.js';

const WINDOW_MS = 15 * 60 * 1000;
const failedLogins = createAttemptLimiter({ max: 10, windowMs: WINDOW_MS });
const otpRequests = createAttemptLimiter({ max: 5, windowMs: WINDOW_MS });
const registrations = createAttemptLimiter({ max: 10, windowMs: 60 * 60 * 1000 });
const MAX_OTP_ATTEMPTS = 5;
const SHOP_ROLES = ['owner', 'cashier'];

const hashOtp = (otp) => crypto.createHash('sha256').update(String(otp)).digest('hex');

export async function registerShop(req, res, next) {
  try {
    const { phone, password, gstin = '' } = req.body || {};
    const ownerName = String(req.body?.ownerName || '').trim();
    const shopName = String(req.body?.shopName || '').trim();
    const address = String(req.body?.address || '').trim();
    if (registrations.isBlocked(req.ip)) {
      return res.status(429).json({ message: 'Too many registrations from here. Try again in an hour.' });
    }
    const settings = await PlatformSetting.findOne({ key: 'default' }).lean();
    if (settings?.allowNewRegistrations === false) {
      return res.status(403).json({ message: 'New shop registrations are closed right now.' });
    }
    const needsApproval = Boolean(settings?.requireShopApproval);
    const trialDays = Math.max(0, Number(settings?.defaultTrialDays ?? 14));

    if (!ownerName || !shopName || !phone || !password) {
      return res.status(400).json({ message: 'ownerName, shopName, phone and password are required' });
    }

    const cleanPhone = toPhone(phone);
    if (!/^\d{10}$/.test(cleanPhone)) {
      return res.status(400).json({ message: 'Please enter a valid 10-digit mobile number' });
    }
    if (String(password).length < 6) {
      return res.status(400).json({ message: 'Password must be at least 6 characters long' });
    }

    const cleanGstin = String(gstin || '').trim().toUpperCase();
    if (
      cleanGstin &&
      !/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/.test(cleanGstin)
    ) {
      return res.status(400).json({ message: 'Invalid 15-character GSTIN format' });
    }

    const [existingUser, existingShopByPhone] = await Promise.all([
      User.findOne({ phone: cleanPhone }),
      Shop.findOne({ phone: cleanPhone }),
    ]);
    if (existingUser || existingShopByPhone) {
      return res
        .status(409)
        .json({ message: 'This mobile number is already registered. Please sign in.' });
    }

    if (cleanGstin) {
      const existingShopByGstin = await Shop.findOne({ gstin: cleanGstin });
      if (existingShopByGstin) {
        return res
          .status(409)
          .json({ message: 'A shop with this GSTIN is already registered.' });
      }
    }

    const businessId = `BIZ-${Date.now().toString(36).toUpperCase()}${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

    const shop = await Shop.create({
      businessId,
      name: shopName,
      phone: cleanPhone,
      gstin: cleanGstin,
      address,
      setupCompleted: false,
      plan: 'trial',
      subscriptionStatus: needsApproval ? 'pending' : 'active',
      trialEndsAt: new Date(Date.now() + trialDays * 24 * 60 * 60 * 1000),
    });

    let user;
    try {
      const passwordHash = await bcrypt.hash(String(password), 10);
      user = await User.create({
        businessId,
        name: ownerName,
        phone: cleanPhone,
        passwordHash,
        role: 'owner',
        assignedCounter: 'OWNER',
        permissions: {
          canBill: true,
          canManageProducts: true,
          canViewReports: true,
          canManageUdhaar: true,
        },
        lastLoginAt: new Date(),
      });
    } catch (userErr) {
      await Shop.deleteOne({ _id: shop._id });
      throw userErr;
    }

    await ActivityLog.create({
      businessId,
      userId: user._id,
      userName: user.name,
      role: 'owner',
      action: 'SHOP_REGISTERED',
      details: `Registered ${shop.name} on ${trialDays}-day free trial`,
    });
    registrations.hit(req.ip);

    if (needsApproval) {
      return res.status(201).json({
        pendingApproval: true,
        message: 'Shop registered. You can sign in once SmartDukaan approves it.',
      });
    }

    const token = signToken(user);
    res.status(201).json({
      token,
      user: {
        id: user._id,
        name: user.name,
        phone: user.phone,
        role: user.role,
        assignedCounter: user.assignedCounter || (user.role === 'owner' ? 'OWNER' : 'C1'),
        permissions: user.permissions,
        businessId,
      },
      shop,
    });
  } catch (err) {
    next(err);
  }
}

export async function login(req, res, next) {
  try {
    const { phone, password } = req.body || {};
    if (!phone || !password) {
      return res.status(400).json({ message: 'Phone and password are required' });
    }

    const cleanPhone = toPhone(phone);
    const attemptKey = `${cleanPhone}|${req.ip}`;
    if (failedLogins.isBlocked(attemptKey)) {
      return res.status(429).json({ message: 'Too many wrong attempts. Please wait 15 minutes.' });
    }
    // Super Admins sign in only through their own login page
    const user = await User.findOne({ phone: cleanPhone, role: { $in: SHOP_ROLES } });
    if (!user) {
      failedLogins.hit(attemptKey);
      return res.status(401).json({ message: 'Invalid credentials' });
    }
    const ok = await bcrypt.compare(String(password), user.passwordHash);
    if (!ok) {
      failedLogins.hit(attemptKey);
      return res.status(401).json({ message: 'Invalid credentials' });
    }

    failedLogins.reset(attemptKey);
    if (!user.isActive) {
      return res.status(403).json({
        message:
          user.role === 'owner'
            ? 'This account has been disabled. Please contact SmartDukaan support.'
            : 'Your staff account has been disabled by the shop owner.',
      });
    }

    const shop = await loadShopWithSeqs(user.businessId);
    const blocked = shopBlockReason(shop);
    if (blocked) return res.status(403).json(blocked);

    user.lastLoginAt = new Date();
    await user.save();
    const token = signToken(user);

    await ActivityLog.create({
      businessId: user.businessId,
      userId: user._id,
      userName: user.name,
      role: user.role,
      action: 'USER_LOGIN',
      details: `${user.role} signed in`,
    });

    res.json({
      token,
      user: {
        id: user._id,
        name: user.name,
        phone: user.phone,
        role: user.role,
        assignedCounter: user.assignedCounter || (user.role === 'owner' ? 'OWNER' : 'C1'),
        permissions: user.permissions,
        businessId: user.businessId,
      },
      shop,
    });
  } catch (err) {
    next(err);
  }
}

export async function getMe(req, res, next) {
  try {
    const user = await User.findById(req.user.userId).select('-passwordHash');
    const shop = await loadShopWithSeqs(req.businessId);
    res.json({ user, shop });
  } catch (err) {
    next(err);
  }
}

/**
 * There is no SMS provider yet, so a real OTP can only reach a developer (ALLOW_DEV_OTP).
 * Everyone else is told who can reset the password instead of waiting for an SMS that
 * will never come. When an SMS provider is added, send `otp` from here.
 */
export async function forgotPassword(req, res, next) {
  try {
    const cleanPhone = toPhone(req.body?.phone);
    if (!cleanPhone) {
      return res.status(400).json({ message: 'Enter a valid 10-digit mobile number' });
    }
    if (!allowDevOtp()) {
      return res.status(503).json({
        code: 'OTP_UNAVAILABLE',
        message:
          'SMS OTP is not available yet. Staff: ask your shop owner for a new password. Owners: contact SmartDukaan support.',
      });
    }
    if (otpRequests.isBlocked(cleanPhone)) {
      return res.status(429).json({ message: 'Too many OTP requests. Please wait 15 minutes.' });
    }
    otpRequests.hit(cleanPhone);

    const otp = String(crypto.randomInt(100000, 1000000));
    const user = await User.findOneAndUpdate(
      { phone: cleanPhone, role: { $in: SHOP_ROLES } },
      {
        $set: {
          resetOtp: hashOtp(otp),
          resetOtpExpiresAt: new Date(Date.now() + 10 * 60 * 1000),
          resetOtpAttempts: 0,
        },
      }
    );
    if (!user) {
      return res.status(404).json({ message: 'No account found with this mobile number' });
    }

    res.json({
      sent: true,
      message: 'OTP generated. Enter the 6-digit OTP to set a new password.',
      devOtp: otp,
    });
  } catch (err) {
    next(err);
  }
}

export async function resetPassword(req, res, next) {
  try {
    const cleanPhone = toPhone(req.body?.phone);
    const { otp, newPassword } = req.body || {};
    if (!cleanPhone || !otp || !newPassword || String(newPassword).length < 6) {
      return res
        .status(400)
        .json({ message: 'Mobile, 6-digit OTP, and 6+ character new password are required' });
    }

    // The attempt is counted before the OTP is compared, so parallel guesses cannot slip through
    const user = await User.findOneAndUpdate(
      {
        phone: cleanPhone,
        role: { $in: SHOP_ROLES },
        resetOtp: { $type: 'string' },
        resetOtpExpiresAt: { $gt: new Date() },
        resetOtpAttempts: { $lt: MAX_OTP_ATTEMPTS },
      },
      { $inc: { resetOtpAttempts: 1 } },
      { returnDocument: 'after' }
    ).select('+resetOtp');
    if (!user || user.resetOtp !== hashOtp(String(otp).trim())) {
      return res.status(400).json({ message: 'Invalid or expired OTP. Request a new one.' });
    }

    user.passwordHash = await bcrypt.hash(String(newPassword), 10);
    user.tokenVersion = (user.tokenVersion || 0) + 1;
    user.resetOtp = null;
    user.resetOtpExpiresAt = null;
    await user.save();

    await ActivityLog.create({
      businessId: user.businessId,
      userId: user._id,
      userName: user.name,
      role: user.role,
      action: 'PASSWORD_RESET',
      details: 'Password reset via OTP',
    });

    res.json({ reset: true, message: 'Password updated! Please sign in.' });
  } catch (err) {
    next(err);
  }
}
