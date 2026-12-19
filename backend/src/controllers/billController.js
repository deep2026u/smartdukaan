import Invoice from '../models/Invoice.js';
import Product from '../models/Product.js';
import Customer from '../models/Customer.js';
import UdhaarTransaction from '../models/UdhaarTransaction.js';

export async function listBills(req, res, next) {
  try {
    const bills = await Invoice.find({ businessId: req.businessId })
      .sort({ createdAt: -1 })
      .limit(200);
    res.json({ bills });
  } catch (err) {
    next(err);
  }
}

/**
 * Idempotent batch sync of offline bills keyed by (businessId, clientTxnId).
 * Prevents duplicate invoices if a mobile/web client retries after network drop.
 */
export async function syncBills(req, res, next) {
  try {
    const { bills = [] } = req.body;
    if (!Array.isArray(bills)) {
      return res.status(400).json({ message: 'bills array is required' });
    }

    const syncedIds = [];
    for (const b of bills) {
      const existing = await Invoice.findOne({
        businessId: req.businessId,
        clientTxnId: b.clientTxnId,
      });

      if (existing) {
        syncedIds.push(b.clientTxnId);
        continue;
      }

      const rawPhone = String(b.customer?.phone || '').replace(/\D/g, '');
      const cleanPhone = rawPhone.length >= 10 ? rawPhone.slice(-10) : '';
      const customerName = String(b.customer?.name || '').trim();

      const invoice = await Invoice.create({
        businessId: req.businessId,
        clientTxnId: b.clientTxnId,
        invoiceNumber: b.invoiceNumber,
        counterCode: b.counterCode || 'C1',
        cashierId: req.user.userId,
        customer: {
          name: customerName || 'Customer',
          phone: cleanPhone || String(b.customer?.phone || '').trim(),
        },
        items: b.items || [],
        subtotal: b.subtotal,
        itemDiscountTotal: b.itemDiscountTotal || 0,
        billDiscountAmount: b.billDiscountAmount || 0,
        gstTotal: b.gstTotal || 0,
        grandTotal: b.grandTotal,
        payment: b.payment || {},
        status: b.status || 'completed',
        clientCreatedAt: b.createdAt ? new Date(b.createdAt) : new Date(),
        syncedAt: new Date(),
      });

      // Deduct stock for non-manual items with safe 0-floor clamping
      for (const item of b.items || []) {
        if (item.isManual) continue;
        const deduct = item.isLoose ? (item.weightGrams || 0) / 1000 : item.qty || 0;
        if (deduct > 0 && item.productId) {
          const orConditions = [{ clientId: item.productId }];
          if (/^[0-9a-fA-F]{24}$/.test(String(item.productId))) {
            orConditions.push({ _id: item.productId });
          }
          const prod = await Product.findOne({
            businessId: req.businessId,
            $or: orConditions,
          });
          if (prod) {
            prod.stock = Math.max(0, Math.round((Number(prod.stock || 0) - deduct) * 100) / 100);
            await prod.save();
          }
        }
      }

      // Save/upsert customer on every bill when mobile number is provided (all payment modes)
      if (cleanPhone) {
        const isUdhaar = b.payment?.mode === 'udhaar';
        const updateDoc = {
          $setOnInsert: {
            businessId: req.businessId,
            phone: cleanPhone,
          },
        };
        if (customerName && customerName !== 'Walk-in Customer') {
          updateDoc.$set = { name: customerName };
        } else {
          updateDoc.$setOnInsert.name = customerName || 'Customer';
        }
        if (isUdhaar) {
          updateDoc.$inc = { udhaarBalance: Number(b.grandTotal || 0) };
        }

        const cust = await Customer.findOneAndUpdate(
          { businessId: req.businessId, phone: cleanPhone },
          updateDoc,
          { upsert: true, new: true }
        );

        if (isUdhaar) {
          await UdhaarTransaction.create({
            businessId: req.businessId,
            customerId: cust._id,
            type: 'credit',
            amount: b.grandTotal,
            mode: 'udhaar',
            note: `Bill ${b.invoiceNumber}`,
          });
        }
      }

      req.io?.to(req.businessId).emit('bill:synced', { invoiceNumber: invoice.invoiceNumber });
      syncedIds.push(b.clientTxnId);
    }

    res.json({ syncedIds, syncedCount: syncedIds.length });
  } catch (err) {
    next(err);
  }
}

export async function returnBill(req, res, next) {
  try {
    const idOrTxn = String(req.params.id || '').trim();
    const orQuery = [{ clientTxnId: idOrTxn }];
    if (/^[0-9a-fA-F]{24}$/.test(idOrTxn)) {
      orQuery.push({ _id: idOrTxn });
    }
    const bill = await Invoice.findOne({ businessId: req.businessId, $or: orQuery });
    if (!bill) return res.status(404).json({ message: 'Bill not found' });
    if (bill.status !== 'completed') {
      return res.status(400).json({ message: `Bill already ${bill.status}` });
    }

    bill.status = req.body.status === 'cancelled' ? 'cancelled' : 'returned';
    bill.returnReason = req.body.reason || 'Customer return';
    bill.returnedAt = new Date();
    await bill.save();

    // Restore stock for catalog items
    for (const item of bill.items || []) {
      if (item.isManual) continue;
      const restore = item.isLoose ? (item.weightGrams || 0) / 1000 : item.qty || 0;
      if (restore > 0 && item.productId) {
        const orConditions = [{ clientId: item.productId }];
        if (/^[0-9a-fA-F]{24}$/.test(String(item.productId))) {
          orConditions.push({ _id: item.productId });
        }
        const prod = await Product.findOne({ businessId: req.businessId, $or: orConditions });
        if (prod) {
          prod.stock = Math.round((Number(prod.stock || 0) + restore) * 100) / 100;
          await prod.save();
        }
      }
    }

    // Reverse Udhaar if bill was on credit
    if (bill.payment?.mode === 'udhaar' && bill.customer?.phone) {
      const cleanPhone = String(bill.customer.phone).replace(/\D/g, '').slice(-10);
      const cust = await Customer.findOne({ businessId: req.businessId, phone: cleanPhone });
      if (cust) {
        cust.udhaarBalance =
          Math.round((Number(cust.udhaarBalance || 0) - Number(bill.grandTotal || 0)) * 100) / 100;
        await cust.save();
        await UdhaarTransaction.create({
          businessId: req.businessId,
          customerId: cust._id,
          type: 'payment',
          amount: bill.grandTotal,
          mode: 'return_reversal',
          note: `Bill ${bill.invoiceNumber} ${bill.status}`,
        });
      }
    }

    res.json({ bill });
  } catch (err) {
    next(err);
  }
}
