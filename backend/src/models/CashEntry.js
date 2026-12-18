import mongoose from 'mongoose';

const cashEntrySchema = new mongoose.Schema(
  {
    businessId: { type: String, required: true, index: true },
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
    entryDate: { type: String, default: () => new Date().toISOString().slice(0, 10) },
  },
  { timestamps: true }
);

cashEntrySchema.index({ businessId: 1, createdAt: -1 });

export default mongoose.model('CashEntry', cashEntrySchema);
