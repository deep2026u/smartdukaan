import mongoose from 'mongoose';

const customerSchema = new mongoose.Schema(
  {
    businessId: { type: String, required: true, index: true },
    name: { type: String, required: true, trim: true },
    phone: { type: String, required: true, trim: true },
    udhaarBalance: { type: Number, default: 0 },
  },
  { timestamps: true }
);

customerSchema.index({ businessId: 1, phone: 1 }, { unique: true });

export default mongoose.model('Customer', customerSchema);
