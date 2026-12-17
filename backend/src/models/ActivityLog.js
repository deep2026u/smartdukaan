import mongoose from 'mongoose';

const activityLogSchema = new mongoose.Schema(
  {
    businessId: { type: String, required: true, index: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    userName: { type: String, required: true },
    role: { type: String, default: 'owner' },
    action: { type: String, required: true },
    details: { type: String, default: '' },
  },
  { timestamps: true }
);

activityLogSchema.index({ businessId: 1, createdAt: -1 });

export default mongoose.model('ActivityLog', activityLogSchema);
