import Product from '../models/Product.js';
import { hideCost, isOwner } from '../utils/access.js';
import { checkProductsFit } from '../utils/planAccess.js';
import { badRequest, escapeRegex, isObjectId, productMatch, toAmount } from '../utils/validation.js';

const TEXT_FIELDS = ['name', 'nameHi', 'sku', 'barcode', 'category', 'hsnCode', 'unit', 'emoji', 'imageUrl'];
const NUMBER_FIELDS = ['purchasePrice', 'sellingPrice', 'mrp', 'gstPercent', 'lowStockThreshold'];
const MAX_IMPORT = 5000;

/** Keeps only known product fields, so a request can never set _id, businessId or timestamps. */
function pickProduct(user, body, { partial = false } = {}) {
  const data = {};
  for (const key of TEXT_FIELDS) {
    if (body?.[key] !== undefined && body[key] !== null) data[key] = String(body[key]).trim();
  }
  for (const key of NUMBER_FIELDS) {
    if (body?.[key] !== undefined && body[key] !== null) data[key] = toAmount(body[key], key);
  }
  // Below zero when more was sold than had been entered
  if (body?.stock !== undefined && body.stock !== null) {
    data.stock = Number(body.stock);
    if (!Number.isFinite(data.stock)) throw badRequest('stock must be a number');
  }
  // A cashier's app does not know the purchase price, so its 0 must not erase the real one
  if (!isOwner(user) && !data.purchasePrice) delete data.purchasePrice;
  if (body?.isLoose !== undefined) data.isLoose = Boolean(body.isLoose);
  if (data.name === '' || (!partial && !data.name)) throw badRequest('Product name is required');
  if (!partial && data.sellingPrice === undefined) throw badRequest('Selling price is required');
  return data;
}

/**
 * `afterId` pages through the whole catalogue in a fixed order (used by full device sync).
 * Otherwise returns the most recently updated products, `page` by `page`.
 */
export async function listProducts(req, res, next) {
  try {
    const { search = '', category = 'all', afterId } = req.query;
    const limit = Math.min(1000, Math.max(1, Number(req.query.limit) || 100));
    const page = Math.max(1, Math.floor(Number(req.query.page)) || 1);

    const filter = { businessId: req.businessId };
    if (category && category !== 'all') filter.category = String(category);
    const text = escapeRegex(search);
    if (text) {
      const rx = new RegExp(text, 'i');
      filter.$or = [{ name: rx }, { nameHi: rx }, { sku: rx }, { barcode: rx }];
    }

    if (afterId !== undefined) {
      if (isObjectId(afterId)) filter._id = { $gt: afterId };
      const items = await Product.find(filter).sort({ _id: 1 }).limit(limit).lean();
      return res.json({ items: items.map((p) => hideCost(req.user, p)), hasMore: items.length === limit });
    }

    const [items, total] = await Promise.all([
      Product.find(filter)
        .sort({ updatedAt: -1, _id: 1 })
        .skip((page - 1) * limit)
        .limit(limit),
      Product.countDocuments(filter),
    ]);
    res.json({ items: items.map((p) => hideCost(req.user, p)), total, page });
  } catch (err) {
    next(err);
  }
}

export async function createOrUpdateProduct(req, res, next) {
  try {
    if (req.params.id) {
      const updated = await Product.findOneAndUpdate(
        productMatch(req.businessId, req.params.id),
        { $set: pickProduct(req.user, req.body, { partial: true }) },
        { returnDocument: 'after' }
      );
      if (!updated) return res.status(404).json({ message: 'Product not found' });
      return res.json({ product: hideCost(req.user, updated) });
    }

    const data = pickProduct(req.user, req.body);
    const clientId = req.body.clientId ? String(req.body.clientId) : '';
    if (!clientId || !(await Product.exists({ businessId: req.businessId, clientId }))) {
      await checkProductsFit(req.businessId, 1);
    }
    if (!clientId) {
      const created = await Product.create({ ...data, businessId: req.businessId });
      return res.status(201).json({ product: hideCost(req.user, created) });
    }
    // A device that lost the first reply sends the same clientId again: update, never duplicate
    const product = await Product.findOneAndUpdate(
      { businessId: req.businessId, clientId },
      { $set: data },
      { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true }
    );
    res.status(201).json({ product: hideCost(req.user, product) });
  } catch (err) {
    next(err);
  }
}

export async function deleteProduct(req, res, next) {
  try {
    await Product.deleteOne(productMatch(req.businessId, req.params.id));
    res.json({ deleted: true });
  } catch (err) {
    next(err);
  }
}

export async function bulkImportProducts(req, res, next) {
  try {
    const { products } = req.body || {};
    if (!Array.isArray(products) || products.length === 0) {
      throw badRequest('products array is required');
    }
    if (products.length > MAX_IMPORT) throw badRequest(`Import at most ${MAX_IMPORT} products at a time`);

    const ops = [];
    const clientIds = [];
    const skipped = [];
    products.forEach((p, index) => {
      try {
        const data = pickProduct(req.user, p);
        const clientId = p.clientId ? String(p.clientId) : `imp-${Date.now()}-${index}`;
        clientIds.push(clientId);
        ops.push({
          updateOne: {
            filter: { businessId: req.businessId, clientId },
            update: { $set: data },
            upsert: true,
            setDefaultsOnInsert: true,
          },
        });
      } catch (err) {
        skipped.push({ row: index + 1, name: String(p?.name || ''), message: err.message });
      }
    });
    if (ops.length === 0) throw badRequest(skipped[0].message);

    const known = await Product.countDocuments({ businessId: req.businessId, clientId: { $in: clientIds } });
    await checkProductsFit(req.businessId, new Set(clientIds).size - known);
    await Product.bulkWrite(ops);
    const saved = await Product.find({ businessId: req.businessId, clientId: { $in: clientIds } });
    // Same order as the request; mobile app 1.0.0 pairs rows by position
    const order = new Map(clientIds.map((id, i) => [id, i]));
    saved.sort((a, b) => order.get(a.clientId) - order.get(b.clientId));
    res.status(201).json({ importedCount: saved.length, products: saved.map((p) => hideCost(req.user, p)), skipped });
  } catch (err) {
    next(err);
  }
}
