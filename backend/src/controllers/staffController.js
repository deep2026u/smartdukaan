import bcrypt from 'bcryptjs';
import User from '../models/User.js';
import ActivityLog from '../models/ActivityLog.js';
import { checkStaffFits } from '../utils/planAccess.js';

const SUSPENDED = 'SmartDukaan has suspended this person. Please contact support.';
const PERMISSION_KEYS = ['canBill', 'canManageProducts', 'canViewReports', 'canManageUdhaar'];

export async function listStaff(req, res, next) {
  try {
    const staff = await User.find({ businessId: req.businessId })
      .select('-passwordHash')
      .sort({ role: -1, createdAt: -1 });
    res.json({ staff });
  } catch (err) {
    next(err);
  }
}

export async function createStaff(req, res, next) {
  try {
    const { name, phone, password, assignedCounter = 'C1', permissions = {} } = req.body;
    const cleanPhone = String(phone || '').replace(/\D/g, '').slice(-10);
    if (!name?.trim() || cleanPhone.length < 10 || !password || String(password).length < 4) {
      return res.status(400).json({
        message: 'Name, 10-digit mobile number, and 4+ character PIN/password are required.',
      });
    }

    const existing = await User.findOne({ phone: cleanPhone });
    if (existing) {
      return res.status(409).json({
        message: 'This mobile number is already registered.',
      });
    }

    const counter = String(assignedCounter || 'C1').trim().toUpperCase();
    await checkStaffFits(req.businessId, counter);

    const passwordHash = await bcrypt.hash(String(password), 10);
    const staffUser = await User.create({
      businessId: req.businessId,
      name: name.trim(),
      phone: cleanPhone,
      passwordHash,
      role: 'cashier',
      assignedCounter: counter,
      permissions: {
        canBill: permissions.canBill ?? true,
        canManageProducts: Boolean(permissions.canManageProducts),
        canViewReports: Boolean(permissions.canViewReports),
        canManageUdhaar: permissions.canManageUdhaar ?? true,
      },
      isActive: true,
    });

    await ActivityLog.create({
      businessId: req.businessId,
      userId: req.user.userId,
      userName: req.user.name,
      role: req.user.role,
      action: 'STAFF_CREATED',
      details: `Added cashier ${staffUser.name} (${cleanPhone})`,
    });

    const { passwordHash: _ph, ...safeUser } = staffUser.toObject();
    res.status(201).json({ staff: safeUser });
  } catch (err) {
    next(err);
  }
}

export async function updateStaff(req, res, next) {
  try {
    const target = await User.findOne({ _id: req.params.id, businessId: req.businessId });
    if (!target) return res.status(404).json({ message: 'Staff member not found' });

    // Edge case: Owner cannot disable their own account
    if (String(target._id) === String(req.user.userId) && req.body.isActive === false) {
      return res.status(400).json({ message: 'You cannot disable your own owner account.' });
    }

    if (target.suspendedByAdmin && req.body.isActive === true) {
      return res.status(403).json({ message: SUSPENDED });
    }
    const before = { isActive: target.isActive, counter: target.assignedCounter };

    if (req.body.name !== undefined) {
      const name = String(req.body.name).trim();
      if (!name) return res.status(400).json({ message: 'Name is required' });
      target.name = name;
    }
    if (req.body.phone !== undefined && target.role !== 'owner') {
      const cleanPhone = String(req.body.phone || '').replace(/\D/g, '').slice(-10);
      if (cleanPhone.length < 10) {
        return res.status(400).json({ message: 'Enter a valid 10-digit mobile number.' });
      }
      const existing = await User.findOne({ phone: cleanPhone, _id: { $ne: target._id } });
      if (existing) {
        return res.status(409).json({ message: 'This mobile number is already registered.' });
      }
      target.phone = cleanPhone;
    }
    if (req.body.assignedCounter !== undefined) {
      target.assignedCounter = String(req.body.assignedCounter).trim().toUpperCase() || 'C1';
    }
    if (req.body.isActive !== undefined) target.isActive = Boolean(req.body.isActive);
    const joins = target.isActive && (!before.isActive || target.assignedCounter !== before.counter);
    if (target.role === 'cashier' && joins) {
      await checkStaffFits(req.businessId, target.assignedCounter, target._id);
    }
    if (req.body.permissions) {
      for (const key of PERMISSION_KEYS) {
        if (req.body.permissions[key] !== undefined) {
          target.permissions[key] = Boolean(req.body.permissions[key]);
        }
      }
    }
    if (req.body.password) {
      const minLength = target.role === 'owner' ? 6 : 4;
      if (String(req.body.password).length < minLength) {
        return res.status(400).json({ message: `Password must be at least ${minLength} characters` });
      }
      target.passwordHash = await bcrypt.hash(String(req.body.password), 10);
      // Signs the staff member out everywhere; an owner changing their own stays signed in
      if (String(target._id) !== String(req.user.userId)) {
        target.tokenVersion = (target.tokenVersion || 0) + 1;
      }
    }

    await target.save();

    await ActivityLog.create({
      businessId: req.businessId,
      userId: req.user.userId,
      userName: req.user.name,
      role: req.user.role,
      action: 'STAFF_UPDATED',
      details: `Updated ${target.name} (${target.isActive ? 'Active' : 'Disabled'})`,
    });

    const { passwordHash: _ph, ...safeUser } = target.toObject();
    res.json({ staff: safeUser });
  } catch (err) {
    next(err);
  }
}

export async function deleteStaff(req, res, next) {
  try {
    const target = await User.findOne({ _id: req.params.id, businessId: req.businessId });
    if (!target) return res.status(404).json({ message: 'Staff member not found' });
    if (target.role === 'owner' || String(target._id) === String(req.user.userId)) {
      return res.status(400).json({ message: 'Owner account cannot be deleted.' });
    }
    if (target.suspendedByAdmin) return res.status(403).json({ message: SUSPENDED });
    await User.deleteOne({ _id: target._id, businessId: req.businessId });
    await ActivityLog.create({
      businessId: req.businessId,
      userId: req.user.userId,
      userName: req.user.name,
      role: req.user.role,
      action: 'STAFF_DELETED',
      details: `Removed cashier ${target.name} (${target.phone})`,
    });
    res.json({ deleted: true });
  } catch (err) {
    next(err);
  }
}

export async function listActivityLogs(req, res, next) {
  try {
    const logs = await ActivityLog.find({ businessId: req.businessId })
      .sort({ createdAt: -1 })
      .limit(300);
    res.json({ logs });
  } catch (err) {
    next(err);
  }
}
