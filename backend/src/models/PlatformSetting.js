import mongoose from 'mongoose';

const platformSettingSchema = new mongoose.Schema(
  {
    key: { type: String, unique: true, default: 'default' },
    platformName: { type: String, default: 'SmartDukaan' },
    supportEmail: { type: String, default: 'support@smartdukaan.in' },
    supportPhone: { type: String, default: '' },
    currency: { type: String, default: 'INR' },
    timezone: { type: String, default: 'Asia/Kolkata' },
    allowNewRegistrations: { type: Boolean, default: true },
    requireShopApproval: { type: Boolean, default: false },
    defaultTrialDays: { type: Number, default: 14 },
    paymentGatewayProvider: { type: String, default: 'none' }, // none | razorpay | stripe
    paymentGatewayKeyId: { type: String, default: '' }, // public key id only; never expose secret
    emailProvider: { type: String, default: 'none' },
    whatsappProvider: { type: String, default: 'none' },
    sessionTimeoutHours: { type: Number, default: 12 },
  },
  { timestamps: true }
);

export default mongoose.model('PlatformSetting', platformSettingSchema);
