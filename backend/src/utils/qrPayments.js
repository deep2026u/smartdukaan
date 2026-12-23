import Invoice from '../models/Invoice.js';
import QrPayment from '../models/QrPayment.js';
import RazorpayAccount from '../models/RazorpayAccount.js';
import { findPayment, openSecret } from './razorpay.js';
import { HttpError } from './validation.js';

export async function loadKeys(businessId) {
  const account = await RazorpayAccount.findOne({ businessId }).select('+sealedSecret').lean();
  if (!account) throw new HttpError(409, 'Razorpay is not turned on for this shop.', 'RAZORPAY_OFF');
  return { keyId: account.keyId, keySecret: openSecret(account.sealedSecret, businessId) };
}

const isSamePaise = (a, b) => Math.abs(Number(a) - Number(b)) < 0.005;

/** Asks Razorpay whether a QR has been paid, and remembers the answer. */
export async function refreshQr(record, keys) {
  if (record.status === 'paid') return record;
  const payment = await findPayment(keys, record.qrId, record.amount);
  if (!payment) {
    if (record.status === 'closed' || record.closeBy > new Date()) return record;
    return QrPayment.findOneAndUpdate(
      { _id: record._id, status: 'open' },
      { $set: { status: 'closed' } },
      { returnDocument: 'after' }
    ).then((closed) => closed || QrPayment.findById(record._id));
  }
  const paid = await QrPayment.findByIdAndUpdate(
    record._id,
    { $set: { status: 'paid', paymentId: payment.id, paidAt: new Date() } },
    { returnDocument: 'after' }
  );
  // The bill was saved by hand before Razorpay had the money
  if (paid.billTxnId && !paid.test) {
    await Invoice.updateOne(
      { businessId: paid.businessId, clientTxnId: paid.billTxnId, 'payment.qrRef': paid.ref },
      { $set: { 'payment.upiVerified': true, 'payment.razorpayPaymentId': paid.paymentId } }
    );
  }
  return paid;
}

/** Before a bill is saved: a device that lost its connection may not know that its QR was paid. */
export async function refreshForBill(businessId, bill) {
  const ref = bill?.payment?.qrRef;
  if (!ref) return;
  const record = await QrPayment.findOne({ businessId, ref: String(ref) });
  if (!record || record.status === 'paid' || record.billTxnId) return;
  await refreshQr(record, await loadKeys(businessId));
}

/**
 * The payment to save on a new bill. What the device says about Razorpay is never believed:
 * "verified" is set only when this shop's own QR was paid, for this amount, and for no other bill.
 */
export async function claimQrPayment(businessId, clientTxnId, sent, session) {
  const { qrRef, upiVerified, razorpayPaymentId, ...payment } = sent || {};
  if (!qrRef) return payment;
  const ref = String(qrRef);
  const record = await QrPayment.findOne({ businessId, ref }).session(session);
  if (!record || !isSamePaise(record.amount, payment.upiAmount)) return payment;
  const mine = await QrPayment.findOneAndUpdate(
    { _id: record._id, billTxnId: { $in: ['', clientTxnId] } },
    { $set: { billTxnId: clientTxnId } },
    { returnDocument: 'after', session }
  );
  if (!mine) return payment;
  if (mine.status !== 'paid' || mine.test) return { ...payment, qrRef: ref };
  return { ...payment, qrRef: ref, upiVerified: true, razorpayPaymentId: mine.paymentId };
}
