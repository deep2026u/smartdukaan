import mongoose from 'mongoose';

const productSchema = new mongoose.Schema(
  {
    businessId: { type: String, required: true, index: true },
    clientId: { type: String },
    name: { type: String, required: true, trim: true },
    nameHi: { type: String, default: '' },
    sku: { type: String, default: '' },
    barcode: { type: String, default: '' },
    category: { type: String, default: 'staples' },
    purchasePrice: { type: Number, default: 0 },
    sellingPrice: { type: Number, required: true },
    mrp: { type: Number, default: 0 },
    gstPercent: { type: Number, default: 0 },
    hsnCode: { type: String, default: '' },
    stock: { type: Number, default: 0 },
    lowStockThreshold: { type: Number, default: 10 },
    unit: { type: String, default: 'packet' },
    isLoose: { type: Boolean, default: false },
    emoji: { type: String, default: '📦' },
    imageUrl: { type: String, default: '' },
  },
  { timestamps: true }
);

// Fast indexed lookups for 20,000+ products per shop
productSchema.index({ businessId: 1, barcode: 1 });
productSchema.index({ businessId: 1, sku: 1 });
productSchema.index({ businessId: 1, clientId: 1 });
productSchema.index({ businessId: 1, category: 1 });
productSchema.index({ businessId: 1, name: 'text', nameHi: 'text' });

export default mongoose.model('Product', productSchema);
