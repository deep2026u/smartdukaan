import Customer from '../models/Customer.js';
import UdhaarTransaction from '../models/UdhaarTransaction.js';
import { counterFilter, counterForNew, isOwner } from '../utils/access.js';
import { runInTransaction } from '../utils/transaction.js';
import { HttpError, badRequest, cleanPhone, isObjectId, round2, toAmount } from '../utils/validation.js';

const PAYMENT_MODES = ['cash', 'upi', 'card', 'other'];

export async function listCustomers(req, res, next) {
  try {
    const customers = await Customer.find({ businessId: req.businessId }).sort({
      udhaarBalance: -1,
    });
    res.json({ customers });
  } catch (err) {
    next(err);
  }
}

/**
 * Adds a customer, with any opening Udhaar recorded in the ledger.
 * `merge` is sent by devices replaying an offline entry: if a bill already created the
 * customer meanwhile, the opening balance is added to them instead of being refused.
 */
export async function createCustomer(req, res, next) {
  try {
    const { name, phone, udhaarBalance, clientTxnId, merge = false } = req.body || {};
    const clean = cleanPhone(phone);
    const cleanName = String(name || '').trim();
    if (!cleanName || !clean) throw badRequest('Valid name and 10-digit phone required');
    const opening = round2(toAmount(udhaarBalance, 'Opening balance'));
    const txnId = clientTxnId ? String(clientTxnId) : undefined;

    const customer = await runInTransaction(async (session) => {
      const filter = { businessId: req.businessId, phone: clean };
      const existing = await Customer.findOne(filter).session(session);
      if (existing) {
        if (!merge) throw new HttpError(409, 'Customer with this mobile already exists');
        const replayed =
          txnId &&
          (await UdhaarTransaction.exists({ businessId: req.businessId, clientTxnId: txnId }).session(session));
        if (replayed || opening === 0) return existing;
      }

      const saved = existing
        ? await Customer.findOneAndUpdate(
            { _id: existing._id },
            { $inc: { udhaarBalance: opening } },
            { returnDocument: 'after', session }
          )
        : (await Customer.create([{ ...filter, name: cleanName, udhaarBalance: opening }], { session }))[0];

      if (opening > 0) {
        await UdhaarTransaction.create(
          [
            {
              businessId: req.businessId,
              customerId: saved._id,
              clientTxnId: txnId,
              type: 'credit',
              amount: opening,
              mode: 'opening',
              counterCode: counterForNew(req.user, req.body.counterCode),
              note: 'Opening balance',
            },
          ],
          { session }
        );
      }
      return saved;
    });
    res.status(201).json({ customer });
  } catch (err) {
    next(err);
  }
}

/** A payment taken offline keeps its own date, unless the device clock is clearly wrong. */
function offlineDate(value) {
  const at = value ? new Date(value).getTime() : NaN;
  const age = Date.now() - at;
  return age > 0 && age < 90 * 86400000 ? { createdAt: new Date(at) } : {};
}

/** `:id` may be the customer's _id, or their 10-digit mobile when added while offline. */
export async function collectUdhaarPayment(req, res, next) {
  try {
    const { receivedAmount, overpayAction = 'return_change', note = '', clientTxnId, paidAt } = req.body || {};
    const mode = PAYMENT_MODES.includes(req.body?.mode) ? req.body.mode : 'cash';
    const received = round2(toAmount(receivedAmount, 'Received amount'));
    if (received <= 0) throw badRequest('Enter an amount greater than 0');
    const id = String(req.params.id);
    const txnId = clientTxnId ? String(clientTxnId) : undefined;

    const result = await runInTransaction(async (session) => {
      const customer = await Customer.findOne({
        businessId: req.businessId,
        ...(isObjectId(id) ? { _id: id } : { phone: cleanPhone(id) }),
      }).session(session);
      if (!customer) throw new HttpError(404, 'Customer not found');

      if (txnId) {
        const done = await UdhaarTransaction.findOne({
          businessId: req.businessId,
          clientTxnId: txnId,
        }).session(session);
        if (done) return { customer, transaction: done };
      }

      const due = Math.max(0, Number(customer.udhaarBalance || 0));
      const extra = round2(Math.max(0, received - due));
      const keepAdvance = extra > 0 && overpayAction === 'keep_advance';
      if (due === 0 && !keepAdvance) throw badRequest('This customer has no pending Udhaar');

      const recorded = extra > 0 && !keepAdvance ? due : received;
      let defaultNote = `Udhaar received (${mode.toUpperCase()})`;
      if (keepAdvance) {
        defaultNote = `Received ₹${received} (Settled ₹${due} + ₹${extra} Advance)`;
      } else if (extra > 0) {
        defaultNote = `Received ₹${received}, Settled ₹${due}, Returned ₹${extra} change`;
      }

      const updated = await Customer.findOneAndUpdate(
        { _id: customer._id },
        [{ $set: { udhaarBalance: { $round: [{ $subtract: ['$udhaarBalance', recorded] }, 2] } } }],
        { returnDocument: 'after', session, updatePipeline: true }
      );
      const [transaction] = await UdhaarTransaction.create(
        [
          {
            businessId: req.businessId,
            customerId: customer._id,
            clientTxnId: txnId,
            type: 'payment',
            amount: recorded,
            mode,
            counterCode: counterForNew(req.user, req.body.counterCode),
            note: String(note || '').trim() || defaultNote,
            ...offlineDate(paidAt),
          },
        ],
        { session }
      );
      return { customer: updated, transaction };
    });

    res.json(result);
  } catch (err) {
    next(err);
  }
}

export async function getCustomerLedger(req, res, next) {
  try {
    const transactions = await UdhaarTransaction.find({
      businessId: req.businessId,
      customerId: req.params.id,
    }).sort({ createdAt: -1 });
    res.json({ transactions });
  } catch (err) {
    next(err);
  }
}

/** A cashier without the Udhaar permission gets only what happened at their own counter. */
export async function listUdhaarTransactions(req, res, next) {
  try {
    const seesAll = isOwner(req.user) || req.user.permissions.canManageUdhaar;
    const transactions = await UdhaarTransaction.find({
      businessId: req.businessId,
      ...(seesAll ? {} : counterFilter(req.user)),
    })
      .sort({ createdAt: -1 })
      .limit(5000)
      .lean();
    res.json({ transactions });
  } catch (err) {
    next(err);
  }
}
