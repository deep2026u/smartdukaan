import mongoose from 'mongoose';

const subscriptionPaymentSchema = new mongoose.Schema(
  {
    txnId: { type: String, required: true, unique: true, index: true },
    businessId: { type: String, required: true, index: true },
    shopName: { type: String, default: '' },
    ownerName: { type: String, default: '' },
    planCode: { type: String, required: true, uppercase: true },
    billingCycle: { type: String, enum: ['monthly', 'annual'], default: 'monthly' },
    amount: { type: Number, required: true, min: 0 },
    currency: { type: String, default: 'INR' },
    method: { type: String, default: 'upi' }, // upi | card | netbanking | manual
    status: {
      type: String,
      enum: ['successful', 'pending', 'failed', 'refunded'],
      default: 'pending',
      index: true,
    },
    gatewayRef: { type: String, default: '' },
    notes: { type: String, default: '' },
    paidAt: { type: Date, default: null },
    refundedAt: { type: Date, default: null },
    // What the shop had before this payment started its plan, and when that plan ends
    previousPlan: { type: String, default: '' },
    previousEndsAt: { type: Date, default: null },
    planEndsAt: { type: Date, default: null },
  },
  { timestamps: true }
);

subscriptionPaymentSchema.index({ createdAt: -1 });
subscriptionPaymentSchema.index({ status: 1, paidAt: -1 });
// A shop has at most one open request
subscriptionPaymentSchema.index(
  { businessId: 1 },
  { name: 'one_pending_per_shop', unique: true, partialFilterExpression: { status: 'pending' } }
);

export default mongoose.model('SubscriptionPayment', subscriptionPaymentSchema);
