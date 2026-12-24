import mongoose from 'mongoose';

const userSchema = new mongoose.Schema(
  {
    businessId: { type: String, required: true, index: true },
    name: { type: String, required: true, trim: true },
    email: { type: String, lowercase: true, trim: true, default: undefined },
    phone: { type: String, required: true, trim: true },
    passwordHash: { type: String, required: true },
    role: { type: String, enum: ['owner', 'cashier', 'super_admin'], default: 'owner' },
    assignedCounter: { type: String, default: 'OWNER', uppercase: true },
    permissions: {
      canBill: { type: Boolean, default: true },
      canManageProducts: { type: Boolean, default: false },
      canViewReports: { type: Boolean, default: false },
      canManageUdhaar: { type: Boolean, default: true },
    },
    isActive: { type: Boolean, default: true },
    // Set by the super admin; the shop owner cannot undo it
    suspendedByAdmin: { type: Boolean, default: false },
    lastLoginAt: { type: Date, default: null },
    // Newest rate starting in or before a month applies to it, so a raise never alters the past
    salaryRates: {
      type: [
        {
          _id: false,
          from: { type: String, required: true }, // YYYY-MM
          type: { type: String, enum: ['monthly', 'daily'], required: true },
          amount: { type: Number, required: true, min: 0 },
        },
      ],
      default: undefined,
    },
    salaryVersion: { type: Number, select: false },
    // Raised on password change so older sign-ins stop working
    tokenVersion: { type: Number, default: 0 },
    // Never returned by queries unless asked for explicitly
    resetOtp: { type: String, default: null, select: false },
    resetOtpExpiresAt: { type: Date, default: null, select: false },
    resetOtpAttempts: { type: Number, default: 0, select: false },
    // Confirmed with a code. Not unique: one owner may run two shops. `email` is for the super admin's sign-in
    recoveryEmail: { type: String, select: false },
    emailCheck: {
      type: { _id: false, email: String, code: String, expiresAt: Date, attempts: Number },
      select: false,
    },
    codesSentAt: { type: [Date], default: undefined, select: false },
  },
  { timestamps: true }
);

userSchema.index({ businessId: 1, phone: 1 }, { unique: true });
userSchema.index({ phone: 1 }); // sign-in looks users up by phone alone
userSchema.index(
  { email: 1 },
  { unique: true, partialFilterExpression: { email: { $type: 'string', $gt: '' } } }
);

export default mongoose.model('User', userSchema);
