import CashEntry from '../models/CashEntry.js';

export async function listCashEntries(req, res, next) {
  try {
    const entries = await CashEntry.find({ businessId: req.businessId })
      .sort({ createdAt: -1 })
      .limit(100);
    res.json({ entries });
  } catch (err) {
    next(err);
  }
}

export async function createCashEntry(req, res, next) {
  try {
    const { type, category = 'expense', amount, note = '', counterCode = 'OWNER' } = req.body;
    const numAmount = Number(amount);
    if (!['in', 'out', 'opening'].includes(type) || !Number.isFinite(numAmount) || numAmount <= 0) {
      return res.status(400).json({ message: 'Valid type (in/out/opening) and amount > 0 are required' });
    }

    const entry = await CashEntry.create({
      businessId: req.businessId,
      type,
      category,
      amount: numAmount,
      note: String(note || '').trim(),
      counterCode: String(counterCode || 'OWNER').trim().toUpperCase(),
      createdBy: req.user?.name || 'Owner',
      entryDate: new Date().toISOString().slice(0, 10),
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
