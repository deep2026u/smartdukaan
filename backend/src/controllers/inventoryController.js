import Supplier from '../models/Supplier.js';
import StockMovement from '../models/StockMovement.js';
import Product from '../models/Product.js';
import ActivityLog from '../models/ActivityLog.js';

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
    const { name, phone = '', gstin = '', address = '', notes = '' } = req.body;
    if (!name?.trim()) {
      return res.status(400).json({ message: 'Supplier name is required' });
    }
    const supplier = await Supplier.create({
      businessId: req.businessId,
      name: name.trim(),
      phone: String(phone).trim(),
      gstin: String(gstin).trim().toUpperCase(),
      address: address.trim(),
      notes: notes.trim(),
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
      .limit(150);
    res.json({ movements });
  } catch (err) {
    next(err);
  }
}

export async function recordStockMovement(req, res, next) {
  try {
    const {
      productId,
      productName,
      type = 'purchase',
      quantity,
      unitCost = 0,
      batchNo = '',
      expiryDate = null,
      supplierId = '',
      supplierName = '',
      note = '',
    } = req.body;

    const qty = Number(quantity);
    if (!productId || !qty || qty <= 0) {
      return res.status(400).json({ message: 'Valid product and positive quantity required' });
    }

    const isAddition = type === 'purchase' || (type === 'adjustment' && req.body.direction !== 'out');
    const quantityDelta = isAddition ? qty : -qty;

    const orConds = [{ clientId: productId }];
    if (/^[0-9a-fA-F]{24}$/.test(String(productId))) {
      orConds.push({ _id: productId });
    }
    const prod = await Product.findOne({ businessId: req.businessId, $or: orConds });
    if (prod) {
      prod.stock = Math.max(0, Math.round((Number(prod.stock || 0) + quantityDelta) * 100) / 100);
      if (type === 'purchase' && Number(unitCost) > 0) {
        prod.purchasePrice = Number(unitCost);
      }
      await prod.save();
    }

    const movement = await StockMovement.create({
      businessId: req.businessId,
      productId: String(productId),
      productName: prod?.name || productName || 'Product',
      type,
      quantityDelta,
      unitCost: Number(unitCost) || 0,
      batchNo: String(batchNo).trim(),
      expiryDate: expiryDate ? new Date(expiryDate) : null,
      supplierId: String(supplierId || ''),
      supplierName: String(supplierName || ''),
      note: String(note || '').trim(),
      createdBy: req.user?.name || 'Owner',
    });

    await ActivityLog.create({
      businessId: req.businessId,
      userId: req.user.userId,
      userName: req.user.name,
      role: req.user.role,
      action: `STOCK_${type.toUpperCase()}`,
      details: `${movement.productName}: ${quantityDelta > 0 ? `+${quantityDelta}` : quantityDelta}`,
    });

    req.io?.to(req.businessId).emit('catalog:updated');
    res.status(201).json({ movement, product: prod });
  } catch (err) {
    next(err);
  }
}
