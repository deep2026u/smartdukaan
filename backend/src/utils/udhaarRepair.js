import Customer from '../models/Customer.js';
import Invoice from '../models/Invoice.js';
import UdhaarTransaction from '../models/UdhaarTransaction.js';
import { runInTransaction } from './transaction.js';
import { cleanPhone, round2, udhaarOnBill } from './validation.js';

/** True when this bill's Udhaar is in the ledger, in the current format or the older one. */
async function isRecorded(bill, session = null) {
  const { businessId } = bill;
  const customer = await Customer.findOne({
    businessId,
    phone: cleanPhone(bill.customer?.phone),
  }).session(session);
  const older = customer
    ? [{ customerId: customer._id, note: `Bill ${bill.invoiceNumber}`, amount: round2(udhaarOnBill(bill)) }]
    : [];
  return Boolean(
    await UdhaarTransaction.exists({
      businessId,
      type: 'credit',
      $or: [{ clientTxnId: `bill:${bill.clientTxnId}` }, ...older],
    }).session(session)
  );
}

export async function findMissingUdhaar(filter = {}) {
  const bills = await Invoice.find({
    ...filter,
    status: 'completed',
    $or: [{ 'payment.mode': 'udhaar' }, { 'payment.udhaarAmount': { $gt: 0 } }],
  }).sort({ createdAt: 1 }).lean();
  const missing = [];
  for (const bill of bills) {
    const credit = round2(udhaarOnBill(bill));
    if (credit > 0 && cleanPhone(bill.customer?.phone) && !(await isRecorded(bill))) {
      missing.push({ bill, credit });
    }
  }
  return missing;
}

/** Adds one bill's Udhaar to the khata, dated when the bill was made. False if already there. */
export function restoreUdhaar(bill) {
  return runInTransaction(async (session) => {
    if (await isRecorded(bill, session)) return false;
    const credit = round2(udhaarOnBill(bill));
    const customer = await Customer.findOneAndUpdate(
      { businessId: bill.businessId, phone: cleanPhone(bill.customer.phone) },
      { $inc: { udhaarBalance: credit }, $setOnInsert: { name: bill.customer.name || 'Customer' } },
      { upsert: true, returnDocument: 'after', session }
    );
    await UdhaarTransaction.create(
      [
        {
          businessId: bill.businessId,
          customerId: customer._id,
          clientTxnId: `bill:${bill.clientTxnId}`,
          type: 'credit',
          amount: credit,
          mode: 'udhaar',
          note: `Bill ${bill.invoiceNumber}`,
          createdAt: bill.clientCreatedAt || bill.createdAt,
        },
      ],
      { session }
    );
    return true;
  });
}
