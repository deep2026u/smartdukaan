import mongoose from 'mongoose';

const udhaarTransactionSchema = new mongoose.Schema(
  {
    businessId: { type: String, required: true, index: true },
    customerId: { type: mongoose.Schema.Types.ObjectId, ref: 'Customer', required: true },
    type: { type: String, enum: ['credit', 'payment'], required: true },
    amount: { type: Number, required: true },
    mode: { type: String, default: 'cash' },
    note: { type: String, default: '' },
  },
  { timestamps: true }
);

udhaarTransactionSchema.index({ businessId: 1, customerId: 1, createdAt: -1 });

export default mongoose.model('UdhaarTransaction', udhaarTransactionSchema);
