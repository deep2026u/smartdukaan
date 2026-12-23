import mongoose from 'mongoose';

const shopSchema = new mongoose.Schema(
  {
    businessId: { type: String, required: true, unique: true, index: true },
    name: { type: String, required: true, trim: true },
    address: { type: String, default: '' },
    city: { type: String, default: '' },
    email: { type: String, lowercase: true, trim: true, default: '' },
    category: { type: String, default: 'Kirana & Grocery' },
    phone: { type: String, required: true, unique: true },
    gstin: { type: String, default: '', uppercase: true },
    upiId: { type: String, default: '' },
    // UPI payments confirm themselves through the shop's own Razorpay account
    razorpayOn: { type: Boolean, default: false },
    counterPrefix: { type: String, default: 'C1', uppercase: true },
    invoiceSeq: { type: Number, default: 1 },
    // Last used bill number per year and series, e.g. { 2026: { C1: 41 } }
    invoiceSeqs: { type: mongoose.Schema.Types.Mixed },
    invoiceSeqsReady: { type: Boolean, default: false },
    // Each phone or browser gets its own number, used in its bill numbers
    deviceSeq: { type: Number, default: 0 },
    devices: { type: [{ _id: false, id: String, no: Number }], default: [], select: false },
    setupCompleted: { type: Boolean, default: false },
    // Invoice & GST preferences (only what owner sets)
    paperSize: { type: String, enum: ['80mm', '58mm'], default: '80mm' },
    receiptFooter: { type: String, default: '' },
    showGstinOnReceipt: { type: Boolean, default: true },
    showMrpSavings: { type: Boolean, default: true },
    gstEnabled: { type: Boolean, default: false },
    gstMode: { type: String, enum: ['inclusive', 'exclusive'], default: 'inclusive' },
    defaultGstPercent: { type: Number, default: 0 },
    roundOffBills: { type: Boolean, default: true },
    stateName: { type: String, default: '' },
    // MVP 3 Subscription & Trial fields
    // 'trial' or the lowercase code of a SubscriptionPlan. The super admin can add plans.
    plan: { type: String, lowercase: true, trim: true, default: 'trial' },
    subscriptionStatus: {
      type: String,
      enum: ['active', 'expired', 'suspended', 'pending', 'cancelled', 'trial'],
      default: 'active',
    },
    trialEndsAt: {
      type: Date,
      default: () => new Date(Date.now() + 14 * 24 * 60 * 60 * 1000),
    },
    subscriptionEndsAt: { type: Date, default: null },
  },
  { timestamps: true }
);

shopSchema.index(
  { gstin: 1 },
  { unique: true, partialFilterExpression: { gstin: { $type: 'string', $gt: '' } } }
);

export default mongoose.model('Shop', shopSchema);
