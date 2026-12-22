import mongoose from 'mongoose';

const udhaarTransactionSchema = new mongoose.Schema(
  {
    businessId: { type: String, required: true, index: true },
    customerId: { type: mongoose.Schema.Types.ObjectId, ref: 'Customer', required: true },
    clientTxnId: { type: String },
    type: { type: String, enum: ['credit', 'payment'], required: true },
    amount: { type: Number, required: true },
    mode: { type: String, default: 'cash' },
    // Where it was given or collected. Missing on entries made before December 2026.
    counterCode: { type: String },
    note: { type: String, default: '' },
  },
  { timestamps: true }
);

udhaarTransactionSchema.index({ businessId: 1, customerId: 1, createdAt: -1 });

// Idempotency: a device retrying after a lost reply must not record this twice
udhaarTransactionSchema.index(
  { businessId: 1, clientTxnId: 1 },
  { unique: true, partialFilterExpression: { clientTxnId: { $type: 'string' } } }
);

export default mongoose.model('UdhaarTransaction', udhaarTransactionSchema);
