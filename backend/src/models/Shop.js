import mongoose from 'mongoose';

const shopSchema = new mongoose.Schema(
  {
    businessId: { type: String, required: true, unique: true, index: true },
    name: { type: String, required: true, trim: true },
    address: { type: String, default: '' },
    phone: { type: String, required: true, unique: true },
    gstin: { type: String, default: '', uppercase: true },
    upiId: { type: String, default: '' },
    counterPrefix: { type: String, default: 'C1', uppercase: true },
    invoiceSeq: { type: Number, default: 1 },
    setupCompleted: { type: Boolean, default: false },
    // Invoice & GST preferences (only what owner sets)
    paperSize: { type: String, enum: ['80mm', '58mm'], default: '80mm' },
    receiptFooter: { type: String, default: '' },
    showGstinOnReceipt: { type: Boolean, default: true },
    showMrpSavings: { type: Boolean, default: true },
    gstEnabled: { type: Boolean, default: false },
    gstMode: { type: String, enum: ['inclusive', 'exclusive'], default: 'inclusive' },
    defaultGstPercent: { type: Number, default: 0 },
    stateName: { type: String, default: '' },
    // MVP 3 Subscription & Trial fields
    plan: { type: String, enum: ['trial', 'starter', 'pro'], default: 'trial' },
    subscriptionStatus: {
      type: String,
      enum: ['active', 'expired', 'suspended'],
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
