import mongoose from 'mongoose';

const cashEntrySchema = new mongoose.Schema(
  {
    businessId: { type: String, required: true, index: true },
    clientTxnId: { type: String },
    type: { type: String, enum: ['in', 'out', 'opening'], required: true },
    category: {
      type: String,
      enum: ['opening_float', 'expense', 'supplier_payment', 'owner_withdrawal', 'other_in'],
      default: 'expense',
    },
    amount: { type: Number, required: true, min: 0 },
    note: { type: String, default: '', trim: true },
    counterCode: { type: String, default: 'OWNER' },
    createdBy: { type: String, default: '' },
    entryDate: { type: String, required: true },
  },
  { timestamps: true }
);

cashEntrySchema.index({ businessId: 1, createdAt: -1 });

// Idempotency: a device retrying after a lost reply must not record this twice
cashEntrySchema.index(
  { businessId: 1, clientTxnId: 1 },
  { unique: true, partialFilterExpression: { clientTxnId: { $type: 'string' } } }
);

export default mongoose.model('CashEntry', cashEntrySchema);
