import mongoose from 'mongoose';

const supplierSchema = new mongoose.Schema(
  {
    businessId: { type: String, required: true, index: true },
    clientTxnId: { type: String },
    name: { type: String, required: true, trim: true },
    phone: { type: String, default: '', trim: true },
    gstin: { type: String, default: '', uppercase: true },
    address: { type: String, default: '' },
    notes: { type: String, default: '' },
  },
  { timestamps: true }
);

supplierSchema.index({ businessId: 1, name: 1 });

// Idempotency: a device retrying after a lost reply must not record this twice
supplierSchema.index(
  { businessId: 1, clientTxnId: 1 },
  { unique: true, partialFilterExpression: { clientTxnId: { $type: 'string' } } }
);

export default mongoose.model('Supplier', supplierSchema);
