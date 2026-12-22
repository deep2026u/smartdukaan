import mongoose from 'mongoose';

/** Money added to, taken from or paid against one staff member's salary for one month. */
const salaryEntrySchema = new mongoose.Schema(
  {
    businessId: { type: String, required: true },
    staffId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    staffName: { type: String, default: '' }, // kept for when the staff login is removed later
    clientTxnId: { type: String, required: true },
    month: { type: String, required: true }, // YYYY-MM
    type: { type: String, enum: ['bonus', 'deduction', 'advance', 'payment'], required: true },
    amount: { type: Number, required: true, min: 0 },
    mode: { type: String, enum: ['cash', 'upi', 'bank', ''], default: '' },
    note: { type: String, default: '', trim: true },
    entryDate: { type: String, required: true },
    createdBy: { type: String, default: '' },
  },
  { timestamps: true }
);

salaryEntrySchema.index({ businessId: 1, month: 1, staffId: 1 });
// A double tap or a retry must not pay someone twice
salaryEntrySchema.index({ businessId: 1, clientTxnId: 1 }, { unique: true });

export default mongoose.model('SalaryEntry', salaryEntrySchema);
