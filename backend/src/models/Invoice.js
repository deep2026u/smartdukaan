import mongoose from 'mongoose';

const invoiceItemSchema = new mongoose.Schema(
  {
    productId: { type: String },
    name: { type: String, required: true },
    nameHi: { type: String, default: '' },
    unit: { type: String, default: 'packet' },
    isLoose: { type: Boolean, default: false },
    qty: { type: Number, default: 1 },
    weightGrams: { type: Number, default: 0 },
    sellingPrice: { type: Number, required: true },
    gstPercent: { type: Number, default: 0 },
    hsnCode: { type: String, default: '' },
    mrp: { type: Number, default: 0 },
    itemDiscount: { type: Number, default: 0 },
    lineTotal: { type: Number, required: true },
    isManual: { type: Boolean, default: false },
    // What the shop paid per piece or kg when this was sold. Never sent to staff.
    costPrice: { type: Number },
  },
  { _id: false }
);

/** Some items of a bill that came back. The bill itself already leaves them out. */
const itemReturnSchema = new mongoose.Schema(
  {
    returnId: { type: String, required: true },
    items: { type: [mongoose.Schema.Types.Mixed], default: [] },
    refund: { type: Number, default: 0 },
    back: { type: mongoose.Schema.Types.Mixed }, // { udhaar, cash, upi, card }
    reason: { type: String, default: '' },
    at: { type: Date, default: Date.now },
  },
  { _id: false }
);

const invoiceSchema = new mongoose.Schema(
  {
    businessId: { type: String, required: true, index: true },
    clientTxnId: { type: String, required: true },
    invoiceNumber: { type: String, required: true },
    counterCode: { type: String, default: 'C1' },
    cashierId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    customer: {
      name: { type: String, default: '' },
      phone: { type: String, default: '' },
    },
    items: [invoiceItemSchema],
    subtotal: { type: Number, required: true },
    itemDiscountTotal: { type: Number, default: 0 },
    billDiscountAmount: { type: Number, default: 0 },
    gstTotal: { type: Number, default: 0 },
    gstMode: { type: String, enum: ['inclusive', 'exclusive'] },
    // Added to (or taken off) the exact total to reach whole rupees
    roundOff: { type: Number, default: 0 },
    grandTotal: { type: Number, required: true },
    payment: {
      mode: { type: String, enum: ['cash', 'upi', 'card', 'split', 'udhaar'], default: 'cash' },
      status: { type: String, enum: ['paid', 'credit', 'pending'], default: 'paid' },
      cashAmount: { type: Number, default: 0 },
      cashTendered: { type: Number, default: 0 },
      changeReturned: { type: Number, default: 0 },
      upiAmount: { type: Number, default: 0 },
      cardAmount: { type: Number, default: 0 },
      udhaarAmount: { type: Number, default: 0 },
      // Set only by the server, after Razorpay said this money came
      upiVerified: { type: Boolean },
      razorpayPaymentId: { type: String },
      qrRef: { type: String },
    },
    status: { type: String, enum: ['completed', 'returned', 'cancelled'], default: 'completed' },
    returns: { type: [itemReturnSchema], default: [] },
    // Staff sold something below the price in the product list
    priceAlert: { type: Boolean, default: false },
    returnReason: { type: String, default: '' },
    returnedAt: { type: Date },
    clientCreatedAt: { type: Date },
    syncedAt: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

// Idempotency: prevents duplicate bills when offline devices retry sync
invoiceSchema.index({ businessId: 1, clientTxnId: 1 }, { unique: true });
invoiceSchema.index({ businessId: 1, createdAt: -1 });
invoiceSchema.index({ businessId: 1, updatedAt: 1, _id: 1 });

export default mongoose.model('Invoice', invoiceSchema);
