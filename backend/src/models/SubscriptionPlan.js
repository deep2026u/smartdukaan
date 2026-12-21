import mongoose from 'mongoose';

const subscriptionPlanSchema = new mongoose.Schema(
  {
    code: {
      type: String,
      required: true,
      unique: true,
      uppercase: true,
      trim: true,
    }, // FREE | BASIC | PREMIUM | ENTERPRISE
    name: { type: String, required: true, trim: true },
    monthlyPrice: { type: Number, default: 0, min: 0 },
    annualPrice: { type: Number, default: 0, min: 0 },
    trialDays: { type: Number, default: 14, min: 0 },
    maxStaff: { type: Number, default: 2, min: 0 },
    maxCounters: { type: Number, default: 1, min: 1 },
    maxProducts: { type: Number, default: 500, min: 0 },
    billingInterval: { type: String, enum: ['monthly', 'annual'], default: 'monthly' },
    features: { type: [String], default: [] },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

export default mongoose.model('SubscriptionPlan', subscriptionPlanSchema);
