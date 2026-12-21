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
    lastLoginAt: { type: Date, default: null },
    resetOtp: { type: String, default: null },
    resetOtpExpiresAt: { type: Date, default: null },
  },
  { timestamps: true }
);

userSchema.index({ businessId: 1, phone: 1 }, { unique: true });
userSchema.index(
  { email: 1 },
  { unique: true, partialFilterExpression: { email: { $type: 'string', $gt: '' } } }
);

export default mongoose.model('User', userSchema);
