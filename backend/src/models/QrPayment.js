import mongoose from 'mongoose';

/** One Razorpay QR code made for one bill. `ref` comes from the device, so asking again gives the same QR. */
const qrPaymentSchema = new mongoose.Schema(
  {
    businessId: { type: String, required: true },
    ref: { type: String, required: true },
    amount: { type: Number, required: true },
    qrId: { type: String, required: true },
    imageUrl: { type: String, required: true },
    closeBy: { type: Date, required: true },
    status: { type: String, enum: ['open', 'closed', 'paid'], default: 'open' },
    // Made with test keys: no real money moves
    test: { type: Boolean, default: false },
    paymentId: { type: String, default: '' },
    paidAt: { type: Date },
    counterCode: { type: String, default: 'C1' },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    // The bill this money belongs to. One payment can never settle two bills.
    billTxnId: { type: String, default: '' },
    // The owner has dealt with a payment that has no bill
    settledAt: { type: Date },
  },
  { timestamps: true }
);

qrPaymentSchema.index({ businessId: 1, ref: 1 }, { unique: true });
qrPaymentSchema.index({ businessId: 1, billTxnId: 1, createdAt: -1 });

export default mongoose.model('QrPayment', qrPaymentSchema);
