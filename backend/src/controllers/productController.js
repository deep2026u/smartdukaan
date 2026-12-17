import Product from '../models/Product.js';

export async function listProducts(req, res, next) {
  try {
    const { search = '', category = 'all', page = 1, limit = 100 } = req.query;
    const filter = { businessId: req.businessId };
    if (category && category !== 'all') filter.category = category;
    if (search.trim()) {
      const rx = new RegExp(search.trim(), 'i');
      filter.$or = [{ name: rx }, { nameHi: rx }, { sku: rx }, { barcode: rx }];
    }

    const skip = (Math.max(1, Number(page)) - 1) * Number(limit);
    const [items, total] = await Promise.all([
      Product.find(filter).sort({ updatedAt: -1 }).skip(skip).limit(Number(limit)),
      Product.countDocuments(filter),
    ]);

    res.json({ items, total, page: Number(page) });
  } catch (err) {
    next(err);
  }
}

export async function createOrUpdateProduct(req, res, next) {
  try {
    const data = { ...req.body, businessId: req.businessId };
    if (req.params.id) {
      const updated = await Product.findOneAndUpdate(
        { _id: req.params.id, businessId: req.businessId },
        { $set: data },
        { new: true }
      );
      if (!updated) return res.status(404).json({ message: 'Product not found' });
      return res.json({ product: updated });
    }
    const created = await Product.create(data);
    res.status(201).json({ product: created });
  } catch (err) {
    next(err);
  }
}

export async function deleteProduct(req, res, next) {
  try {
    await Product.deleteOne({ _id: req.params.id, businessId: req.businessId });
    res.json({ deleted: true });
  } catch (err) {
    next(err);
  }
}

export async function bulkImportProducts(req, res, next) {
  try {
    const { products = [] } = req.body;
    if (!Array.isArray(products) || products.length === 0) {
      return res.status(400).json({ message: 'products array is required' });
    }
    const docs = products.map((p) => ({ ...p, businessId: req.businessId }));
    const inserted = await Product.insertMany(docs, { ordered: false });
    res.status(201).json({ importedCount: inserted.length, products: inserted });
  } catch (err) {
    next(err);
  }
}
