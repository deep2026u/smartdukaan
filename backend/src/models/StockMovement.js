import mongoose from 'mongoose';

const stockMovementSchema = new mongoose.Schema(
  {
    businessId: { type: String, required: true, index: true },
    clientTxnId: { type: String },
    productId: { type: String, required: true },
    productName: { type: String, required: true },
    type: {
      type: String,
      enum: ['purchase', 'adjustment', 'damaged', 'expired'],
      required: true,
    },
    quantityDelta: { type: Number, required: true },
    unitCost: { type: Number, default: 0 },
    batchNo: { type: String, default: '' },
    expiryDate: { type: Date, default: null },
    supplierId: { type: String, default: '' },
    supplierName: { type: String, default: '' },
    note: { type: String, default: '' },
    createdBy: { type: String, default: '' },
  },
  { timestamps: true }
);

stockMovementSchema.index({ businessId: 1, createdAt: -1 });
stockMovementSchema.index({ businessId: 1, expiryDate: 1 });

// Idempotency: a device retrying after a lost reply must not record this twice
stockMovementSchema.index(
  { businessId: 1, clientTxnId: 1 },
  { unique: true, partialFilterExpression: { clientTxnId: { $type: 'string' } } }
);

export default mongoose.model('StockMovement', stockMovementSchema);
