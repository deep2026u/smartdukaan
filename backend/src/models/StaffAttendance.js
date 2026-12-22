import mongoose from 'mongoose';

/** The owner's own mark for a day. It replaces what logins and bills suggest. */
const staffAttendanceSchema = new mongoose.Schema(
  {
    businessId: { type: String, required: true },
    staffId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    day: { type: String, required: true }, // YYYY-MM-DD
    status: { type: String, enum: ['present', 'half', 'absent'], required: true },
  },
  { timestamps: true }
);

staffAttendanceSchema.index({ businessId: 1, staffId: 1, day: 1 }, { unique: true });

export default mongoose.model('StaffAttendance', staffAttendanceSchema);
