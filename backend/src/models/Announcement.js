import mongoose from 'mongoose';

const announcementSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true },
    message: { type: String, required: true },
    targetType: {
      type: String,
      enum: ['all', 'plan', 'location', 'shops'],
      default: 'all',
    },
    targetValue: { type: String, default: '' }, // e.g., plan code, state/city, or comma-separated businessIds
    channels: { type: [String], default: ['in_app'] }, // in_app | email | whatsapp
    createdByName: { type: String, default: 'Super Admin' },
    sentCount: { type: Number, default: 0 },
  },
  { timestamps: true }
);

export default mongoose.model('Announcement', announcementSchema);
