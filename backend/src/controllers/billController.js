import Invoice from '../models/Invoice.js';
import Product from '../models/Product.js';
import Customer from '../models/Customer.js';
import UdhaarTransaction from '../models/UdhaarTransaction.js';
import { counterFilter, counterOf, isOwner } from '../utils/access.js';
import { recordInvoiceNumbers } from '../utils/invoiceSeq.js';
import { runInTransaction } from '../utils/transaction.js';
import { billGate } from '../utils/planAccess.js';
import {
  badRequest,
  cleanPhone,
  isObjectId,
  productMatch,
  round2,
  toAmount,
  udhaarOnBill,
} from '../utils/validation.js';

const MAX_BILLS_PER_SYNC = 100;
const CLOSED_STATUSES = ['returned', 'cancelled'];

/**
 * Without `since`: the latest 200 bills (what installed mobile apps expect).
 * With `since` (+ `afterId`): bills changed after that point, oldest change first, in pages.
 * A cashier gets only the bills of their own counter.
 */
export async function listBills(req, res, next) {
  try {
    const filter = { businessId: req.businessId, ...counterFilter(req.user) };
    if (!req.query.since) {
      const bills = await Invoice.find(filter).sort({ createdAt: -1 }).limit(200);
      return res.json({ bills });
    }

    const since = new Date(String(req.query.since));
    if (Number.isNaN(since.getTime())) throw badRequest('Invalid since date');
    const limit = Math.min(500, Math.max(1, Number(req.query.limit) || 500));
    const afterId = String(req.query.afterId || '');
    filter.$or = [{ updatedAt: { $gt: since } }];
    if (isObjectId(afterId)) filter.$or.push({ updatedAt: since, _id: { $gt: afterId } });

    const bills = await Invoice.find(filter).sort({ updatedAt: 1, _id: 1 }).limit(limit).lean();
    const last = bills[bills.length - 1];
    res.json({
      bills,
      hasMore: bills.length === limit,
      cursor: last ? { since: last.updatedAt, afterId: last._id } : null,
    });
  } catch (err) {
    next(err);
  }
}

/** Moves stock for every catalogue item on a bill. direction: -1 sells, +1 puts back. */
async function moveStock(businessId, items, direction, session) {
  for (const item of items || []) {
    if (item.isManual || !item.productId) continue;
    const qty = item.isLoose ? Number(item.weightGrams || 0) / 1000 : Number(item.qty || 0);
    if (!(qty > 0)) continue;
    // Done inside MongoDB so two counters selling the same item never overwrite each other
    await Product.updateOne(
      productMatch(businessId, item.productId),
      [
        {
          $set: {
            stock: {
              $max: [0, { $round: [{ $add: [{ $ifNull: ['$stock', 0] }, qty * direction] }, 3] }],
            },
          },
        },
      ],
      { session, updatePipeline: true }
    );
  }
}

function toInvoiceDoc(req, b) {
  if (!b || typeof b !== 'object') throw badRequest('Invalid bill');
  if (!b.invoiceNumber) throw badRequest('Bill number is missing');
  if (!Array.isArray(b.items) || b.items.length === 0) throw badRequest('Bill has no items');

  const createdAt = b.createdAt ? new Date(b.createdAt) : new Date();
  const phone = cleanPhone(b.customer?.phone);
  return {
    businessId: req.businessId,
    clientTxnId: String(b.clientTxnId),
    invoiceNumber: String(b.invoiceNumber),
    counterCode: String(b.counterCode || 'C1'),
    cashierId: req.user.userId,
    customer: {
      name: String(b.customer?.name || '').trim() || 'Customer',
      phone: phone || String(b.customer?.phone || '').trim(),
    },
    items: b.items,
    subtotal: toAmount(b.subtotal, 'Subtotal'),
    itemDiscountTotal: toAmount(b.itemDiscountTotal, 'Item discount'),
    billDiscountAmount: toAmount(b.billDiscountAmount, 'Bill discount'),
    gstTotal: toAmount(b.gstTotal, 'GST'),
    grandTotal: toAmount(b.grandTotal, 'Grand total', NaN),
    payment: b.payment || {},
    status: CLOSED_STATUSES.includes(b.status) ? b.status : 'completed',
    returnReason: String(b.returnReason || ''),
    ...(b.returnedAt ? { returnedAt: new Date(b.returnedAt) } : {}),
    clientCreatedAt: Number.isNaN(createdAt.getTime()) ? new Date() : createdAt,
    syncedAt: new Date(),
  };
}

const mayReturn = (user, invoice) => isOwner(user) || invoice.counterCode === counterOf(user);
const NOT_YOUR_COUNTER = 'Only the owner can return a bill from another counter.';

/** Closes a completed bill exactly once: status, stock and Udhaar move together. */
async function closeBill(invoice, { status, reason }, session) {
  const nextStatus = status === 'cancelled' ? 'cancelled' : 'returned';
  const bill = await Invoice.findOneAndUpdate(
    { _id: invoice._id, status: 'completed' },
    {
      $set: {
        status: nextStatus,
        returnReason: String(reason || 'Customer return'),
        returnedAt: new Date(),
      },
    },
    { returnDocument: 'after', session }
  );
  if (!bill) return null; // another device already closed it

  await moveStock(bill.businessId, bill.items, 1, session);

  const credit = round2(udhaarOnBill(bill));
  const phone = cleanPhone(bill.customer?.phone);
  if (credit > 0 && phone) {
    const customer = await Customer.findOneAndUpdate(
      { businessId: bill.businessId, phone },
      { $inc: { udhaarBalance: -credit } },
      { returnDocument: 'after', session }
    );
    if (customer) {
      await UdhaarTransaction.create(
        [
          {
            businessId: bill.businessId,
            customerId: customer._id,
            clientTxnId: `return:${bill.clientTxnId}`,
            type: 'payment',
            amount: credit,
            mode: 'return_reversal',
            counterCode: bill.counterCode,
            note: `Bill ${bill.invoiceNumber} ${nextStatus}`,
          },
        ],
        { session }
      );
    }
  }
  return bill;
}

async function saveBill(req, b, session, checkPlan) {
  const clientTxnId = String(b.clientTxnId);
  const existing = await Invoice.findOne({ businessId: req.businessId, clientTxnId }).session(session);
  if (existing) {
    // The bill was returned on a device that was offline at the time
    if (existing.status === 'completed' && CLOSED_STATUSES.includes(b.status)) {
      if (!mayReturn(req.user, existing)) throw badRequest(NOT_YOUR_COUNTER);
      await closeBill(existing, { status: b.status, reason: b.returnReason }, session);
    }
    return;
  }

  const doc = toInvoiceDoc(req, b);
  checkPlan(doc.clientCreatedAt);
  const [invoice] = await Invoice.create([doc], { session });

  // Made and returned before it ever synced: nothing left the shop, nothing is owed
  const isOpen = invoice.status === 'completed';
  if (isOpen) await moveStock(req.businessId, invoice.items, -1, session);

  const phone = cleanPhone(invoice.customer?.phone);
  if (!phone) return;

  const credit = isOpen ? round2(udhaarOnBill(invoice)) : 0;
  const name = String(b.customer?.name || '').trim();
  const hasRealName = name && name !== 'Walk-in Customer';
  const customer = await Customer.findOneAndUpdate(
    { businessId: req.businessId, phone },
    {
      $setOnInsert: hasRealName ? {} : { name: name || 'Customer' },
      ...(hasRealName ? { $set: { name } } : {}),
      ...(credit > 0 ? { $inc: { udhaarBalance: credit } } : {}),
    },
    { upsert: true, returnDocument: 'after', session }
  );
  if (credit > 0) {
    await UdhaarTransaction.create(
      [
        {
          businessId: req.businessId,
          customerId: customer._id,
          clientTxnId: `bill:${clientTxnId}`,
          type: 'credit',
          amount: credit,
          mode: 'udhaar',
          counterCode: invoice.counterCode,
          note: `Bill ${invoice.invoiceNumber}`,
        },
      ],
      { session }
    );
  }
}

/**
 * Idempotent batch sync of offline bills keyed by (businessId, clientTxnId).
 * Each bill stands alone: one bad bill is reported in `failed` and never blocks the rest.
 */
export async function syncBills(req, res, next) {
  try {
    const { bills } = req.body || {};
    if (!Array.isArray(bills)) throw badRequest('bills array is required');
    if (bills.length > MAX_BILLS_PER_SYNC) {
      throw badRequest(`Send at most ${MAX_BILLS_PER_SYNC} bills at a time`);
    }

    const checkPlan = await billGate(req.businessId);
    const syncedIds = [];
    const syncedNumbers = [];
    const failed = [];
    for (const b of bills) {
      if (!b?.clientTxnId) {
        failed.push({ clientTxnId: '', message: 'Bill id is missing' });
        continue;
      }
      try {
        try {
          await runInTransaction((session) => saveBill(req, b, session, checkPlan));
        } catch (err) {
          // Two requests raced on the same bill or customer; the second look finds it saved
          if (err?.code !== 11000) throw err;
          await runInTransaction((session) => saveBill(req, b, session, checkPlan));
        }
        syncedIds.push(b.clientTxnId);
        syncedNumbers.push(b.invoiceNumber);
        req.io?.to(req.businessId).emit('bill:synced', { invoiceNumber: b.invoiceNumber });
      } catch (err) {
        const isBadBill = err.statusCode === 400 || err.name === 'ValidationError' || err.name === 'CastError';
        if (!isBadBill) console.error(`Bill sync failed for ${b.clientTxnId}:`, err);
        failed.push({
          clientTxnId: b.clientTxnId,
          message: isBadBill ? err.message : 'Could not save this bill right now',
          retry: !isBadBill,
        });
      }
    }

    await recordInvoiceNumbers(req.businessId, syncedNumbers);

    // Installed apps treat any 200 as "saved", so a total failure must not look like success
    if (failed.length && syncedIds.length === 0) {
      return res
        .status(failed.some((f) => f.retry) ? 503 : 400)
        .json({ message: failed[0].message, syncedIds, failed });
    }
    res.json({ syncedIds, syncedCount: syncedIds.length, failed });
  } catch (err) {
    next(err);
  }
}

export async function returnBill(req, res, next) {
  try {
    const idOrTxn = String(req.params.id || '').trim();
    const orQuery = [{ clientTxnId: idOrTxn }];
    if (isObjectId(idOrTxn)) orQuery.push({ _id: idOrTxn });
    const invoice = await Invoice.findOne({ businessId: req.businessId, $or: orQuery });
    if (!invoice) return res.status(404).json({ message: 'Bill not found' });
    if (!mayReturn(req.user, invoice)) return res.status(403).json({ message: NOT_YOUR_COUNTER });

    const bill = await runInTransaction((session) =>
      closeBill(invoice, { status: req.body?.status, reason: req.body?.reason }, session)
    );
    if (!bill) return res.status(400).json({ message: 'Bill is already returned or cancelled' });
    res.json({ bill });
  } catch (err) {
    next(err);
  }
}
