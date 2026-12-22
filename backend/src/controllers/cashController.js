import CashEntry from '../models/CashEntry.js';
import { counterFilter, counterForNew } from '../utils/access.js';
import { badRequest, indiaDay, round2, toAmount } from '../utils/validation.js';

export async function listCashEntries(req, res, next) {
  try {
    const entries = await CashEntry.find({ businessId: req.businessId, ...counterFilter(req.user) })
      .sort({ createdAt: -1 })
      .limit(1000);
    res.json({ entries });
  } catch (err) {
    next(err);
  }
}

export async function createCashEntry(req, res, next) {
  try {
    const { type, category = 'expense', amount, note = '', counterCode, entryDate, clientTxnId } =
      req.body || {};
    const value = round2(toAmount(amount, 'Amount'));
    if (!['in', 'out', 'opening'].includes(type) || value <= 0) {
      throw badRequest('Valid type (in/out/opening) and amount > 0 are required');
    }

    const txnId = clientTxnId ? String(clientTxnId) : undefined;
    if (txnId) {
      const done = await CashEntry.findOne({ businessId: req.businessId, clientTxnId: txnId });
      if (done) return res.json({ entry: done });
    }

    const entry = await CashEntry.create({
      businessId: req.businessId,
      clientTxnId: txnId,
      type,
      category,
      amount: value,
      note: String(note || '').trim(),
      counterCode: counterForNew(req.user, counterCode),
      createdBy: req.user.name || 'Owner',
      // An entry made offline keeps the day it was made on
      entryDate: /^\d{4}-\d{2}-\d{2}$/.test(String(entryDate || '')) ? entryDate : indiaDay(),
    });

    res.status(201).json({ entry });
  } catch (err) {
    next(err);
  }
}

export async function deleteCashEntry(req, res, next) {
  try {
    await CashEntry.deleteOne({ _id: req.params.id, businessId: req.businessId });
    res.json({ deleted: true });
  } catch (err) {
    next(err);
  }
}
