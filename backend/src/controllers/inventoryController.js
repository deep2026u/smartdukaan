import Supplier from '../models/Supplier.js';
import StockMovement from '../models/StockMovement.js';
import Product from '../models/Product.js';
import ActivityLog from '../models/ActivityLog.js';
import { hideCost } from '../utils/access.js';
import { runInTransaction } from '../utils/transaction.js';
import { badRequest, productMatch, toAmount } from '../utils/validation.js';

// 'damage' is what mobile app 1.0.0 sends for damaged stock
const MOVEMENT_TYPES = {
  purchase: 'purchase',
  adjustment: 'adjustment',
  damaged: 'damaged',
  damage: 'damaged',
  expired: 'expired',
};

export async function listSuppliers(req, res, next) {
  try {
    const suppliers = await Supplier.find({ businessId: req.businessId }).sort({ createdAt: -1 });
    res.json({ suppliers });
  } catch (err) {
    next(err);
  }
}

export async function createSupplier(req, res, next) {
  try {
    const { phone = '', gstin = '', address = '', notes = '', clientTxnId } = req.body || {};
    const name = String(req.body?.name || '').trim();
    if (!name) throw badRequest('Supplier name is required');
    const txnId = clientTxnId ? String(clientTxnId) : undefined;
    if (txnId) {
      const done = await Supplier.findOne({ businessId: req.businessId, clientTxnId: txnId });
      if (done) return res.json({ supplier: done });
    }
    const supplier = await Supplier.create({
      businessId: req.businessId,
      clientTxnId: txnId,
      name,
      phone: String(phone).trim(),
      gstin: String(gstin).trim().toUpperCase(),
      address: String(address).trim(),
      notes: String(notes).trim(),
    });
    res.status(201).json({ supplier });
  } catch (err) {
    next(err);
  }
}

export async function listMovements(req, res, next) {
  try {
    const movements = await StockMovement.find({ businessId: req.businessId })
      .sort({ createdAt: -1 })
      .limit(500);
    res.json({ movements: movements.map((m) => hideCost(req.user, m)) });
  } catch (err) {
    next(err);
  }
}

export async function recordStockMovement(req, res, next) {
  try {
    const body = req.body || {};
    const type = MOVEMENT_TYPES[body.type || 'purchase'];
    if (!type) throw badRequest('Invalid stock movement type');
    // qtyChange and batchNumber are the names mobile app 1.0.0 uses
    const qty = toAmount(body.quantity ?? body.qtyChange, 'Quantity');
    if (!body.productId || qty <= 0) throw badRequest('Valid product and positive quantity required');
    const unitCost = toAmount(body.unitCost, 'Unit cost');
    const expiryDate = body.expiryDate ? new Date(body.expiryDate) : null;
    if (expiryDate && Number.isNaN(expiryDate.getTime())) {
      throw badRequest('Expiry date must look like 2026-12-31');
    }

    const isAddition = type === 'purchase' || (type === 'adjustment' && body.direction !== 'out');
    const quantityDelta = isAddition ? qty : -qty;
    const clientTxnId = body.clientTxnId ? String(body.clientTxnId) : undefined;

    const { movement, product, replayed } = await runInTransaction(async (session) => {
      if (clientTxnId) {
        const done = await StockMovement.findOne({ businessId: req.businessId, clientTxnId }).session(session);
        if (done) return { movement: done, product: null, replayed: true };
      }
      const prod = await Product.findOneAndUpdate(
        productMatch(req.businessId, body.productId),
        [
          {
            $set: {
              stock: {
                // Goods taken out stop at zero; goods coming in first fill what was sold without stock
                $max: [
                  quantityDelta > 0 ? -1e9 : { $min: [0, { $ifNull: ['$stock', 0] }] },
                  { $round: [{ $add: [{ $ifNull: ['$stock', 0] }, quantityDelta] }, 3] },
                ],
              },
              ...(type === 'purchase' && unitCost > 0 ? { purchasePrice: unitCost } : {}),
            },
          },
        ],
        { returnDocument: 'after', session, updatePipeline: true }
      );
      if (!prod) throw badRequest('This product no longer exists');

      const [created] = await StockMovement.create(
        [
          {
            businessId: req.businessId,
            clientTxnId,
            productId: String(body.productId),
            productName: prod.name,
            type,
            quantityDelta,
            unitCost,
            batchNo: String(body.batchNo ?? body.batchNumber ?? '').trim(),
            expiryDate,
            supplierId: String(body.supplierId || ''),
            supplierName: String(body.supplierName || ''),
            note: String(body.note || '').trim(),
            createdBy: req.user.name || 'Owner',
          },
        ],
        { session }
      );
      return { movement: created, product: prod, replayed: false };
    });

    if (!replayed) {
      await ActivityLog.create({
        businessId: req.businessId,
        userId: req.user.userId,
        userName: req.user.name,
        role: req.user.role,
        action: `STOCK_${type.toUpperCase()}`,
        details: `${movement.productName}: ${quantityDelta > 0 ? `+${quantityDelta}` : quantityDelta}`,
      });
      req.io?.to(req.businessId).emit('catalog:updated');
    }
    res.status(201).json({ movement: hideCost(req.user, movement), product: hideCost(req.user, product) });
  } catch (err) {
    next(err);
  }
}
