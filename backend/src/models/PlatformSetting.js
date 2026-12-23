import mongoose from 'mongoose';

const platformSettingSchema = new mongoose.Schema(
  {
    key: { type: String, unique: true, default: 'default' },
    supportEmail: { type: String, trim: true, default: '' },
    supportPhone: { type: String, trim: true, default: '' },
    // Off until the super admin has checked that the phone and email above are right
    showSupportContact: { type: Boolean, default: false },
    allowNewRegistrations: { type: Boolean, default: true },
    requireShopApproval: { type: Boolean, default: false },
    defaultTrialDays: { type: Number, default: 14, min: 0, max: 365 },
    // Stops new bills once a trial or plan has ended and the grace days are over
    stopWhenPlanEnds: { type: Boolean, default: true },
    planGraceDays: { type: Number, default: 7, min: 0, max: 60 },
    sessionTimeoutHours: { type: Number, default: 12, min: 1, max: 72 }, // super admin sign-in
  },
  { timestamps: true }
);

export default mongoose.model('PlatformSetting', platformSettingSchema);
