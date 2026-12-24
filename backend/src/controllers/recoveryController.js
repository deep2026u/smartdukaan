import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import ActivityLog from '../models/ActivityLog.js';
import User from '../models/User.js';
import { allowDevOtp } from '../config/env.js';
import { signToken } from '../middleware/auth.js';
import { createAttemptLimiter } from '../utils/attemptLimiter.js';
import { emailReady, hideEmail, sendCode, smsReady } from '../utils/sendCode.js';
import { badRequest, cleanPhone, HttpError } from '../utils/validation.js';

const MINUTE = 60 * 1000;
const CODE_LIFE_MS = 10 * MINUTE;
const MAX_WRONG_CODES = 5;
const MAX_CODES_A_DAY = 6;
const EMAIL = /^[^\s@<>,;:"]+@[^\s@<>,;:"]+\.[^\s@<>,;:".]{2,}$/;

const requestsByIp = createAttemptLimiter({ max: 20, windowMs: 15 * MINUTE });
const wrongPasswords = createAttemptLimiter({ max: 5, windowMs: 15 * MINUTE });

const hashCode = (code) => crypto.createHash('sha256').update(String(code).trim()).digest('hex');
const newCode = () => String(crypto.randomInt(100000, 1000000));

/**
 * Saves a new code and counts it, in one step so that parallel requests cannot send more.
 * The count is in the database because every server instance must see it.
 */
async function claimSend(userId, set) {
  const now = new Date();
  await User.updateOne({ _id: userId }, { $pull: { codesSentAt: { $lt: new Date(now - 24 * 60 * MINUTE) } } });
  const claimed = await User.findOneAndUpdate(
    {
      _id: userId,
      codesSentAt: { $not: { $gt: new Date(now - MINUTE) } },
      [`codesSentAt.${MAX_CODES_A_DAY - 1}`]: { $exists: false },
    },
    { $set: set, $push: { codesSentAt: now } }
  );
  if (claimed) return now;
  const { codesSentAt = [] } = await User.findById(userId).select('+codesSentAt').lean();
  throw new HttpError(
    429,
    codesSentAt.length >= MAX_CODES_A_DAY
      ? 'Too many codes today. Try again tomorrow or contact SmartDukaan support.'
      : 'A code was just sent. Wait one minute before asking again.'
  );
}

/** Nothing reached the owner, so the code is dropped and not counted. */
async function dropSend(userId, sentAt, unset) {
  await User.updateOne({ _id: userId }, { $pull: { codesSentAt: sentAt }, $unset: unset });
  throw new HttpError(502, 'The code could not be sent. Please try again later or contact SmartDukaan support.');
}

/** Sends the owner a code to the saved recovery email and by SMS, whichever is set up. */
export async function forgotPassword(req, res, next) {
  try {
    const phone = cleanPhone(req.body?.phone);
    if (!phone) throw badRequest('Enter a valid 10-digit mobile number');
    if (!emailReady() && !smsReady() && !allowDevOtp()) {
      throw new HttpError(
        503,
        'Password reset by code is not available yet. Staff: ask your shop owner for a new password. Owners: contact SmartDukaan support.',
        'OTP_UNAVAILABLE'
      );
    }
    if (requestsByIp.isBlocked(req.ip)) {
      throw new HttpError(429, 'Too many OTP requests. Please wait 15 minutes.');
    }
    requestsByIp.hit(req.ip);

    const user = await User.findOne({ phone, role: { $in: ['owner', 'cashier'] } }).select('+recoveryEmail');
    if (!user) throw new HttpError(404, 'No account found with this mobile number');
    if (user.role !== 'owner') {
      throw new HttpError(403, 'Staff cannot reset their own password. Ask your shop owner for a new one.', 'ASK_OWNER');
    }
    if (!user.isActive) {
      throw new HttpError(403, 'This account has been disabled. Please contact SmartDukaan support.');
    }
    const code = newCode();
    const saved = {
      resetOtp: hashCode(code),
      resetOtpExpiresAt: new Date(Date.now() + CODE_LIFE_MS),
      resetOtpAttempts: 0,
    };
    if ((emailReady() && user.recoveryEmail) || smsReady()) {
      const sentAt = await claimSend(user._id, saved);
      const sentTo = await sendCode({ email: user.recoveryEmail, phone }, code);
      if (!sentTo.length) await dropSend(user._id, sentAt, { resetOtp: 1, resetOtpExpiresAt: 1 });
      return res.json({ sent: true, sentTo, message: `Code sent to ${sentTo.join(', ')}` });
    }
    if (!allowDevOtp()) {
      throw new HttpError(
        409,
        'No recovery email is saved for this number. Please contact SmartDukaan support.',
        'NO_RECOVERY_EMAIL'
      );
    }
    await User.updateOne({ _id: user._id }, { $set: saved });
    res.json({ sent: true, sentTo: [], message: 'Test code made. Enter it to set a new password.', devOtp: code });
  } catch (err) {
    next(err);
  }
}

export async function resetPassword(req, res, next) {
  try {
    const phone = cleanPhone(req.body?.phone);
    const { otp, newPassword } = req.body || {};
    if (!phone || !otp || !newPassword || String(newPassword).length < 6) {
      throw badRequest('Mobile, 6-digit OTP, and 6+ character new password are required');
    }

    // The attempt is counted before the code is compared, so parallel guesses cannot slip through
    const user = await User.findOneAndUpdate(
      {
        phone,
        role: 'owner',
        resetOtp: { $type: 'string' },
        resetOtpExpiresAt: { $gt: new Date() },
        resetOtpAttempts: { $lt: MAX_WRONG_CODES },
      },
      { $inc: { resetOtpAttempts: 1 } },
      { returnDocument: 'after' }
    ).select('+resetOtp');
    if (!user || user.resetOtp !== hashCode(otp)) {
      throw badRequest('Invalid or expired OTP. Request a new one.');
    }

    user.passwordHash = await bcrypt.hash(String(newPassword), 10);
    user.tokenVersion = (user.tokenVersion || 0) + 1;
    user.resetOtp = null;
    user.resetOtpExpiresAt = null;
    await user.save();
    await log(user, 'PASSWORD_RESET', 'Password reset with a code');
    res.json({ reset: true, message: 'Password updated! Please sign in.' });
  } catch (err) {
    next(err);
  }
}

const log = (user, action, details) =>
  ActivityLog.create({
    businessId: user.businessId,
    userId: user._id,
    userName: user.name,
    role: user.role,
    action,
    details,
  });

/** Returns the signed-in user if the password is theirs. Someone may have found the device open. */
async function checkPassword(userId, password) {
  if (wrongPasswords.isBlocked(userId)) {
    throw new HttpError(429, 'Too many wrong attempts. Please wait 15 minutes.');
  }
  const user = await User.findById(userId);
  if (!(await bcrypt.compare(String(password || ''), user.passwordHash))) {
    wrongPasswords.hit(userId);
    throw badRequest('The password is not correct');
  }
  wrongPasswords.reset(userId);
  return user;
}

/** Signs out every other device; the one that asked goes on with the new token. */
export async function changePassword(req, res, next) {
  try {
    const { currentPassword, newPassword } = req.body || {};
    if (typeof newPassword !== 'string' || newPassword.length < 6) {
      throw badRequest('Password must be at least 6 characters');
    }
    const user = await checkPassword(req.user.userId, currentPassword);
    if (newPassword === currentPassword) throw badRequest('Choose a password different from the current one');

    user.passwordHash = await bcrypt.hash(newPassword, 10);
    user.tokenVersion = (user.tokenVersion || 0) + 1;
    user.resetOtp = null; // a code asked for earlier must not undo this
    user.resetOtpExpiresAt = null;
    await user.save();
    await log(user, 'PASSWORD_CHANGED', 'Password changed in Settings');
    res.json({ token: signToken(user) });
  } catch (err) {
    next(err);
  }
}

/** Whether this owner could reset a password alone, for the settings page and the reminder. */
export async function getRecovery(req, res, next) {
  try {
    const user = await User.findById(req.user.userId).select('recoveryEmail').lean();
    res.json({ email: hideEmail(user?.recoveryEmail) || '', emailReady: emailReady(), smsReady: smsReady() });
  } catch (err) {
    next(err);
  }
}

/**
 * Starts saving a recovery email. The password is asked again because whoever controls this
 * email controls the account, and a signed-in shop device is often left open.
 */
export async function askRecoveryEmail(req, res, next) {
  try {
    const email = String(req.body?.email || '').trim().toLowerCase();
    if (email.length > 254 || !EMAIL.test(email)) throw badRequest('Enter a valid email address');
    if (!emailReady()) throw new HttpError(503, 'Email is not set up yet. Please try again later.');

    const { userId } = req.user;
    await checkPassword(userId, req.body?.password);

    const code = newCode();
    const sentAt = await claimSend(userId, {
      emailCheck: { email, code: hashCode(code), expiresAt: new Date(Date.now() + CODE_LIFE_MS), attempts: 0 },
    });
    const sentTo = await sendCode({ email }, code);
    if (!sentTo.length) await dropSend(userId, sentAt, { emailCheck: 1 });
    res.json({ sent: true, sentTo });
  } catch (err) {
    next(err);
  }
}

/** The code proves that the email is typed right and belongs to the owner. */
export async function confirmRecoveryEmail(req, res, next) {
  try {
    const user = await User.findOneAndUpdate(
      {
        _id: req.user.userId,
        'emailCheck.expiresAt': { $gt: new Date() },
        'emailCheck.attempts': { $lt: MAX_WRONG_CODES },
      },
      { $inc: { 'emailCheck.attempts': 1 } },
      { returnDocument: 'after' }
    ).select('+emailCheck');
    if (!user || user.emailCheck.code !== hashCode(req.body?.otp || '')) {
      throw badRequest('Invalid or expired OTP. Request a new one.');
    }
    const { email } = user.emailCheck;
    await User.updateOne({ _id: user._id }, { $set: { recoveryEmail: email }, $unset: { emailCheck: 1 } });
    await log(user, 'RECOVERY_EMAIL_SAVED', `Recovery email set to ${hideEmail(email)}`);
    res.json({ email: hideEmail(email) });
  } catch (err) {
    next(err);
  }
}
