import mongoose from 'mongoose';

const supplierSchema = new mongoose.Schema(
  {
    businessId: { type: String, required: true, index: true },
    name: { type: String, required: true, trim: true },
    phone: { type: String, default: '', trim: true },
    gstin: { type: String, default: '', uppercase: true },
    address: { type: String, default: '' },
    notes: { type: String, default: '' },
  },
  { timestamps: true }
);

supplierSchema.index({ businessId: 1, name: 1 });

export default mongoose.model('Supplier', supplierSchema);
