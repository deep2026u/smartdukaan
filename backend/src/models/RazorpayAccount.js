import mongoose from 'mongoose';

/** A shop's own Razorpay keys. Kept apart from Shop so they can never travel with a shop's details. */
const razorpayAccountSchema = new mongoose.Schema(
  {
    businessId: { type: String, required: true, unique: true },
    keyId: { type: String, required: true },
    sealedSecret: { type: String, required: true, select: false },
  },
  { timestamps: true }
);

export default mongoose.model('RazorpayAccount', razorpayAccountSchema);
