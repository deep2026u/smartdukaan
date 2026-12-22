import Customer from '../models/Customer.js';
import UdhaarTransaction from '../models/UdhaarTransaction.js';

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

export async function createCustomer(req, res, next) {
  try {
    const { name, phone, udhaarBalance = 0 } = req.body;
    const cleanPhone = String(phone || '').replace(/\D/g, '').slice(-10);
    if (!name || cleanPhone.length < 10) {
      return res.status(400).json({ message: 'Valid name and 10-digit phone required' });
    }
    const customer = await Customer.create({
      businessId: req.businessId,
      name: name.trim(),
      phone: cleanPhone,
      udhaarBalance: Number(udhaarBalance) || 0,
    });
    res.status(201).json({ customer });
  } catch (err) {
    next(err);
  }
}

export async function collectUdhaarPayment(req, res, next) {
  try {
    const { receivedAmount, mode = 'cash', overpayAction = 'return_change', note = '' } = req.body;
    const customer = await Customer.findOne({
      _id: req.params.id,
      businessId: req.businessId,
    });
    if (!customer) return res.status(404).json({ message: 'Customer not found' });

    const due = Number(customer.udhaarBalance || 0);
    const received = Number(receivedAmount || 0);
    const extra = Math.max(0, Math.round((received - due) * 100) / 100);
    const isOverpay = extra > 0;

    let recordedAmt = received;
    let nextBal = Math.round((due - received) * 100) / 100;
    let defaultNote = `Udhaar received (${mode.toUpperCase()})`;

    if (isOverpay && overpayAction === 'return_change') {
      recordedAmt = due;
      nextBal = 0;
      defaultNote = `Received ₹${received}, Settled ₹${due}, Returned ₹${extra} change`;
    } else if (isOverpay && overpayAction === 'keep_advance') {
      recordedAmt = received;
      nextBal = -extra;
      defaultNote = `Received ₹${received} (Settled ₹${due} + ₹${extra} Advance)`;
    }

    customer.udhaarBalance = nextBal;
    await customer.save();

    const txn = await UdhaarTransaction.create({
      businessId: req.businessId,
      customerId: customer._id,
      type: 'payment',
      amount: recordedAmt,
      mode,
      note: note || defaultNote,
    });

    res.json({ customer, transaction: txn });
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

export async function listUdhaarTransactions(req, res, next) {
  try {
    const transactions = await UdhaarTransaction.find({
      businessId: req.businessId,
    })
      .sort({ createdAt: -1 })
      .limit(1000)
      .lean();
    res.json({ transactions });
  } catch (err) {
    next(err);
  }
}
