import Shop from '../models/Shop.js';
import { loadShopForClient, shopForClient } from '../utils/planAccess.js';
import { badRequest, cleanPhone } from '../utils/validation.js';

export async function getShopProfile(req, res, next) {
  try {
    const shop = await loadShopForClient(req.businessId);
    if (!shop) return res.status(404).json({ message: 'Shop not found' });
    res.json({ shop });
  } catch (err) {
    next(err);
  }
}

/** The number of this phone or browser in the shop. The same device always gets the same one. */
export async function registerDevice(req, res, next) {
  try {
    const id = String(req.body?.deviceId || '').trim().slice(0, 80);
    if (id.length < 8) throw badRequest('Device id is missing');
    const { businessId } = req;
    const find = async () =>
      (await Shop.findOne({ businessId }).select('+devices').lean())?.devices?.find((d) => d.id === id)?.no;

    let deviceNo = await find();
    if (!deviceNo) {
      const { deviceSeq } = await Shop.findOneAndUpdate(
        { businessId },
        { $inc: { deviceSeq: 1 } },
        { returnDocument: 'after' }
      );
      await Shop.updateOne(
        { businessId, 'devices.id': { $ne: id } },
        { $push: { devices: { id, no: deviceSeq } } }
      );
      deviceNo = await find(); // the first one saved wins if two requests raced
    }
    res.json({ deviceNo });
  } catch (err) {
    next(err);
  }
}

export async function updateShopProfile(req, res, next) {
  try {
    const allowed = [
      'name',
      'address',
      'phone',
      'gstin',
      'upiId',
      'counterPrefix',
      'setupCompleted',
      'paperSize',
      'receiptFooter',
      'showGstinOnReceipt',
      'showMrpSavings',
      'gstEnabled',
      'roundOffBills',
      'gstMode',
      'defaultGstPercent',
      'stateName',
      'city',
    ];
    const updates = {};
    for (const key of allowed) {
      if (req.body[key] !== undefined) updates[key] = req.body[key];
    }

    if (updates.gstin) {
      updates.gstin = String(updates.gstin).trim().toUpperCase();
      if (!/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/.test(updates.gstin)) {
        return res.status(400).json({ message: 'Invalid 15-character GSTIN format' });
      }
      const dupGstin = await Shop.findOne({
        gstin: updates.gstin,
        businessId: { $ne: req.businessId },
      });
      if (dupGstin) {
        return res.status(409).json({ message: 'Another shop is already registered with this GSTIN.' });
      }
    }

    if (updates.name !== undefined && !String(updates.name).trim()) {
      return res.status(400).json({ message: 'Shop name is required' });
    }
    if (updates.phone !== undefined) {
      updates.phone = cleanPhone(updates.phone);
      if (!updates.phone) {
        return res.status(400).json({ message: 'Enter a valid 10-digit shop mobile number' });
      }
      const dupPhone = await Shop.findOne({
        phone: updates.phone,
        businessId: { $ne: req.businessId },
      });
      if (dupPhone) {
        return res.status(409).json({ message: 'Another shop is already registered with this mobile number.' });
      }
    }

    const shop = await Shop.findOneAndUpdate(
      { businessId: req.businessId },
      { $set: updates },
      { returnDocument: 'after', runValidators: true }
    );
    res.json({ shop: await shopForClient(shop) });
  } catch (err) {
    next(err);
  }
}
