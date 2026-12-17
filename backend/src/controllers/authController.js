import bcrypt from 'bcryptjs';
import Shop from '../models/Shop.js';
import User from '../models/User.js';
import ActivityLog from '../models/ActivityLog.js';
import { signToken } from '../middleware/auth.js';

export async function registerShop(req, res, next) {
  try {
    const { ownerName, shopName, phone, password, gstin = '', address = '' } = req.body;
    if (!ownerName || !shopName || !phone || !password) {
      return res.status(400).json({ message: 'ownerName, shopName, phone and password are required' });
    }

    const cleanPhone = String(phone).replace(/\D/g, '').slice(-10);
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

    const businessId = `BIZ-${Date.now().toString(36).toUpperCase()}`;

    const shop = await Shop.create({
      businessId,
      name: shopName.trim(),
      phone: cleanPhone,
      gstin: cleanGstin,
      address: address.trim(),
      setupCompleted: false,
      plan: 'trial',
      subscriptionStatus: 'active',
      trialEndsAt: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000),
    });

    let user;
    try {
      const passwordHash = await bcrypt.hash(password, 10);
      user = await User.create({
        businessId,
        name: ownerName.trim(),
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
      details: `Registered ${shop.name} on 14-day free trial`,
    });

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
    const { phone, password } = req.body;
    if (!phone || !password) {
      return res.status(400).json({ message: 'Phone and password are required' });
    }

    const cleanPhone = String(phone).replace(/\D/g, '').slice(-10);
    const user = await User.findOne({ phone: cleanPhone });
    if (!user) {
      return res.status(401).json({ message: 'Invalid credentials' });
    }
    if (!user.isActive) {
      return res.status(403).json({ message: 'Your staff account has been disabled by the shop owner.' });
    }

    const ok = await bcrypt.compare(password, user.passwordHash);
    if (!ok) {
      return res.status(401).json({ message: 'Invalid credentials' });
    }

    user.lastLoginAt = new Date();
    await user.save();

    const shop = await Shop.findOne({ businessId: user.businessId });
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
    const shop = await Shop.findOne({ businessId: req.businessId });
    res.json({ user, shop });
  } catch (err) {
    next(err);
  }
}

export async function forgotPassword(req, res, next) {
  try {
    const cleanPhone = String(req.body.phone || '').replace(/\D/g, '').slice(-10);
    if (!/^\d{10}$/.test(cleanPhone)) {
      return res.status(400).json({ message: 'Enter a valid 10-digit mobile number' });
    }
    const user = await User.findOne({ phone: cleanPhone });
    if (!user) {
      return res.status(404).json({ message: 'No account found with this mobile number' });
    }

    const otp = String(Math.floor(100000 + Math.random() * 900000));
    user.resetOtp = otp;
    user.resetOtpExpiresAt = new Date(Date.now() + 10 * 60 * 1000);
    await user.save();

    console.log(`[SmartDukaan OTP] Password reset OTP for ${cleanPhone}: ${otp}`);
    res.json({
      sent: true,
      message: 'OTP generated. Enter the 6-digit OTP to set a new password.',
      // Returned in non-production for local testing without an SMS gateway
      ...(process.env.NODE_ENV !== 'production' ? { devOtp: otp } : {}),
    });
  } catch (err) {
    next(err);
  }
}

export async function resetPassword(req, res, next) {
  try {
    const cleanPhone = String(req.body.phone || '').replace(/\D/g, '').slice(-10);
    const { otp, newPassword } = req.body;
    if (!cleanPhone || !otp || !newPassword || String(newPassword).length < 6) {
      return res
        .status(400)
        .json({ message: 'Mobile, 6-digit OTP, and 6+ character new password are required' });
    }

    const user = await User.findOne({ phone: cleanPhone });
    if (!user || !user.resetOtp || user.resetOtp !== String(otp).trim()) {
      return res.status(400).json({ message: 'Invalid OTP' });
    }
    if (!user.resetOtpExpiresAt || user.resetOtpExpiresAt.getTime() < Date.now()) {
      return res.status(400).json({ message: 'OTP has expired. Request a new one.' });
    }

    user.passwordHash = await bcrypt.hash(String(newPassword), 10);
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
