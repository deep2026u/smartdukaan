import QrPayment from '../models/QrPayment.js';
import RazorpayAccount from '../models/RazorpayAccount.js';
import Shop from '../models/Shop.js';
import { counterOf } from '../utils/access.js';
import { loadKeys, refreshQr } from '../utils/qrPayments.js';
import { checkKeys, closeQr, createQr, isTestKey, sealSecret } from '../utils/razorpay.js';
import { badRequest, HttpError, round2, toAmount } from '../utils/validation.js';

/** Long enough to pay at the counter, short enough that a forgotten QR is not paid later. */
const QR_MINUTES = 20;
const RECHECK_HOURS = 48;

const refOf = (value) => {
  const ref = String(value || '');
  if (!/^[\w-]{8,60}$/.test(ref)) throw badRequest('Payment reference is missing');
  return ref;
};

const viewOf = (r) => ({
  ref: r.ref,
  amount: r.amount,
  status: r.status,
  imageUrl: r.imageUrl,
  closeBy: r.closeBy,
  paymentId: r.paymentId,
  test: r.test,
  used: Boolean(r.billTxnId),
});

const accountView = (account) =>
  account
    ? { on: true, keyEnd: account.keyId.slice(-4), test: isTestKey(account.keyId), savedAt: account.updatedAt }
    : { on: false };

export async function getRazorpay(req, res, next) {
  try {
    res.json({ razorpay: accountView(await RazorpayAccount.findOne({ businessId: req.businessId }).lean()) });
  } catch (err) {
    next(err);
  }
}

export async function saveRazorpay(req, res, next) {
  try {
    const { businessId } = req;
    const keyId = String(req.body?.keyId || '').trim();
    const keySecret = String(req.body?.keySecret || '').trim();
    if (!/^rzp_(test|live)_\w{6,40}$/.test(keyId)) {
      throw badRequest('Check the Key ID. It starts with rzp_live_ or rzp_test_.');
    }
    if (!/^[\x21-\x7e]{8,100}$/.test(keySecret)) throw badRequest('Check the Key Secret.');
    await checkKeys({ keyId, keySecret });
    const account = await RazorpayAccount.findOneAndUpdate(
      { businessId },
      { $set: { keyId, sealedSecret: sealSecret(keySecret, businessId) } },
      { upsert: true, returnDocument: 'after' }
    );
    await Shop.updateOne({ businessId }, { $set: { razorpayOn: true } });
    res.json({ razorpay: accountView(account) });
  } catch (err) {
    next(err);
  }
}

export async function removeRazorpay(req, res, next) {
  try {
    const { businessId } = req;
    await Shop.updateOne({ businessId }, { $set: { razorpayOn: false } });
    await RazorpayAccount.deleteOne({ businessId });
    res.json({ razorpay: { on: false } });
  } catch (err) {
    next(err);
  }
}

/** Makes the QR for one amount. The same ref always gives the same QR, so a refresh never makes two. */
export async function startQr(req, res, next) {
  try {
    const { businessId } = req;
    const ref = refOf(req.body?.ref);
    const amount = round2(toAmount(req.body?.amount, 'Amount'));
    if (amount < 1) throw badRequest('A UPI payment must be at least ₹1');

    const keys = await loadKeys(businessId);
    const existing = await QrPayment.findOne({ businessId, ref });
    if (existing) {
      if (existing.amount !== amount) throw new HttpError(409, 'This QR is for another amount', 'QR_AMOUNT');
      return res.json({ qr: viewOf(await refreshQr(existing, keys)) });
    }

    const shop = await Shop.findOne({ businessId }).select('name').lean();
    const made = await createQr(keys, {
      amount,
      ref,
      shopName: shop.name,
      closeBy: new Date(Date.now() + QR_MINUTES * 60 * 1000),
    });
    try {
      const record = await QrPayment.create({
        businessId,
        ref,
        amount,
        qrId: made.id,
        imageUrl: made.image_url,
        closeBy: new Date(made.close_by * 1000 || Date.now() + QR_MINUTES * 60 * 1000),
        test: isTestKey(keys.keyId),
        counterCode: counterOf(req.user),
        userId: req.user.userId,
      });
      res.status(201).json({ qr: viewOf(record) });
    } catch (err) {
      if (err?.code !== 11000) throw err;
      // Two requests raced: keep the one saved first, and close this one so nobody can pay it
      await closeQr(keys, made.id).catch(() => {});
      res.json({ qr: viewOf(await QrPayment.findOne({ businessId, ref })) });
    }
  } catch (err) {
    next(err);
  }
}

async function findQr(req) {
  const record = await QrPayment.findOne({ businessId: req.businessId, ref: refOf(req.params.ref) });
  if (!record) throw new HttpError(404, 'Payment not found');
  return record;
}

export async function getQr(req, res, next) {
  try {
    const record = await findQr(req);
    const done = record.status === 'paid';
    res.json({ qr: viewOf(done ? record : await refreshQr(record, await loadKeys(req.businessId))) });
  } catch (err) {
    next(err);
  }
}

/** Stops a QR. Says "paid" when the customer was quicker. */
export async function stopQr(req, res, next) {
  try {
    let record = await findQr(req);
    if (record.status === 'open') {
      const keys = await loadKeys(req.businessId);
      await closeQr(keys, record.qrId).catch((err) => {
        // Razorpay refuses to close a QR that is already paid or expired
        if (err.code !== 'RAZORPAY_REFUSED') throw err;
      });
      record = await refreshQr(record, keys);
      if (record.status === 'open') {
        record = await QrPayment.findOneAndUpdate(
          { _id: record._id, status: 'open' },
          { $set: { status: 'closed' } },
          { returnDocument: 'after' }
        ).then((closed) => closed || QrPayment.findById(record._id));
      }
    }
    res.json({ qr: viewOf(record) });
  } catch (err) {
    next(err);
  }
}

/** Money that came by QR but is on no bill, so the owner can refund it or make the bill. */
export async function listUnbilled(req, res, next) {
  try {
    const mine = { businessId: req.businessId, billTxnId: '' };
    // Someone may have paid after the cashier left the bill
    const unsure = await QrPayment.find({
      ...mine,
      status: { $ne: 'paid' },
      createdAt: { $gt: new Date(Date.now() - RECHECK_HOURS * 3600000) },
    })
      .sort({ createdAt: -1 })
      .limit(20);
    if (unsure.length) {
      const keys = await loadKeys(req.businessId).catch(() => null);
      if (keys) await Promise.all(unsure.map((r) => refreshQr(r, keys).catch(() => null)));
    }
    const paid = await QrPayment.find({ ...mine, status: 'paid', settledAt: null }).sort({ paidAt: -1 }).limit(50);
    res.json({
      payments: paid.map((r) => ({ ...viewOf(r), paidAt: r.paidAt, counterCode: r.counterCode })),
    });
  } catch (err) {
    next(err);
  }
}

export async function settleUnbilled(req, res, next) {
  try {
    const done = await QrPayment.findOneAndUpdate(
      { businessId: req.businessId, ref: refOf(req.params.ref), status: 'paid', billTxnId: '' },
      { $set: { settledAt: new Date() } }
    );
    if (!done) throw new HttpError(404, 'Payment not found');
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
}
