import ActivityLog from '../models/ActivityLog.js';
import CashEntry from '../models/CashEntry.js';
import Invoice from '../models/Invoice.js';
import SalaryEntry from '../models/SalaryEntry.js';
import StaffAttendance from '../models/StaffAttendance.js';
import User from '../models/User.js';
import { rateForMonth, salaryFor } from '../utils/salary.js';
import { runInTransaction } from '../utils/transaction.js';
import { HttpError, badRequest, indiaDay, isObjectId, round2, toAmount } from '../utils/validation.js';

const ENTRY_TYPES = ['bonus', 'deduction', 'advance', 'payment'];
const PAY_MODES = ['cash', 'upi', 'bank'];
const rupees = (n) => `₹${Number(n).toLocaleString('en-IN')}`;

function readMonth(value) {
  const month = String(value || indiaDay().slice(0, 7));
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw badRequest('Month must look like 2026-12');
  return month;
}

async function findCashier(req) {
  const staff =
    isObjectId(req.params.staffId) &&
    (await User.findOne({ _id: req.params.staffId, businessId: req.businessId, role: 'cashier' }));
  if (!staff) throw new HttpError(404, 'Staff member not found');
  return staff;
}

const log = (req, action, details) =>
  ActivityLog.create({
    businessId: req.businessId,
    userId: req.user.userId,
    userName: req.user.name,
    role: req.user.role,
    action,
    details,
  });

/** Everything needed to work out the month, for one cashier or for all of them. */
async function loadMonth(businessId, month, staffId = null) {
  const only = staffId ? { staffId } : {};
  const start = new Date(`${month}-01T00:00:00+05:30`);
  const [y, m] = month.split('-').map(Number);
  const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
  const inMonth = { $gte: start, $lt: new Date(`${next}-01T00:00:00+05:30`) };
  const dayOf = (field) => ({ $dateToString: { date: field, format: '%Y-%m-%d', timezone: 'Asia/Kolkata' } });

  const [staff, entries, marks, bills, logins] = await Promise.all([
    User.find({ businessId, role: 'cashier', ...(staffId ? { _id: staffId } : {}) })
      .select('name phone assignedCounter isActive salaryRates createdAt')
      .sort({ name: 1 })
      .lean(),
    SalaryEntry.find({ businessId, month, ...only }).sort({ createdAt: -1 }).lean(),
    StaffAttendance.find({ businessId, day: { $regex: `^${month}-` }, ...only }).lean(),
    Invoice.aggregate([
      { $match: { businessId, clientCreatedAt: inMonth } },
      {
        $group: {
          _id: { staff: '$cashierId', day: dayOf('$clientCreatedAt') },
          bills: { $sum: { $cond: [{ $eq: ['$status', 'completed'] }, 1, 0] } },
          sales: { $sum: { $cond: [{ $eq: ['$status', 'completed'] }, '$grandTotal', 0] } },
        },
      },
    ]),
    ActivityLog.aggregate([
      { $match: { businessId, action: 'USER_LOGIN', createdAt: inMonth } },
      { $group: { _id: { staff: '$userId', day: dayOf('$createdAt') } } },
    ]),
  ]);
  return { staff, entries, marks, bills, logins };
}

function buildRow(member, month, { entries, marks, bills, logins }) {
  const isMine = (id) => String(id) === String(member._id);
  const myBills = bills.filter((b) => isMine(b._id.staff));
  const myEntries = entries.filter((e) => isMine(e.staffId));
  const rate = rateForMonth(member.salaryRates, month);
  return {
    staff: {
      _id: member._id,
      name: member.name,
      phone: member.phone,
      assignedCounter: member.assignedCounter,
      isActive: member.isActive,
      removed: Boolean(member.removed),
    },
    rate: rate && { type: rate.type, amount: rate.amount, from: rate.from },
    ...salaryFor({
      month,
      rate,
      marks: Object.fromEntries(marks.filter((a) => isMine(a.staffId)).map((a) => [a.day, a.status])),
      activeDays: [
        ...new Set([...myBills, ...logins.filter((l) => isMine(l._id.staff))].map((r) => r._id.day)),
      ],
      entries: myEntries,
    }),
    markedDays: marks.filter((a) => isMine(a.staffId)).map((a) => a.day),
    billCount: myBills.reduce((s, b) => s + b.bills, 0),
    salesTotal: round2(myBills.reduce((s, b) => s + b.sales, 0)),
    entries: myEntries,
  };
}

export async function getSalaryMonth(req, res, next) {
  try {
    const month = readMonth(req.query.month);
    const data = await loadMonth(req.businessId, month);
    const known = new Set(data.staff.map((s) => String(s._id)));

    // Staff added later have no salary for earlier months, unless something was recorded there
    const relevant = data.staff.filter(
      (s) =>
        indiaDay(s.createdAt).slice(0, 7) <= month ||
        rateForMonth(s.salaryRates, month) ||
        data.entries.some((e) => String(e.staffId) === String(s._id))
    );
    // Someone whose login was removed still shows in the months they were paid
    const removed = new Map();
    for (const e of data.entries) {
      if (!known.has(String(e.staffId))) {
        removed.set(String(e.staffId), { _id: e.staffId, name: e.staffName, isActive: false, removed: true });
      }
    }
    const rows = [...relevant, ...removed.values()].map((s) => {
      const row = buildRow(s, month, data);
      // Their salary went with the login, so what is still owed is unknown
      return s.removed ? { ...row, due: 0 } : row;
    });

    const total = (key) => round2(rows.reduce((s, r) => s + Number(r[key] || 0), 0));
    res.json({
      month,
      today: indiaDay(),
      rows,
      totals: {
        net: total('net'),
        paid: round2(total('paid') + total('advance')),
        due: round2(rows.reduce((s, r) => s + Math.max(0, r.due), 0)),
      },
    });
  } catch (err) {
    next(err);
  }
}

/** Sets the salary from `month` onwards, so earlier months keep what was agreed then. */
export async function setSalaryRate(req, res, next) {
  try {
    const { type, amount } = req.body || {};
    const month = readMonth(req.body?.month);
    if (!['monthly', 'daily'].includes(type)) throw badRequest('Choose monthly or daily salary');
    const value = round2(toAmount(amount, 'Salary'));
    if (value <= 0) throw badRequest('Enter a salary greater than 0');

    const staff = await findCashier(req);
    staff.salaryRates = [
      ...(staff.salaryRates || []).filter((r) => r.from !== month).map((r) => ({ from: r.from, type: r.type, amount: r.amount })),
      { from: month, type, amount: value },
    ].sort((a, b) => a.from.localeCompare(b.from));
    await staff.save();
    await log(req, 'SALARY_SET', `${staff.name}: ${rupees(value)} ${type} from ${month}`);
    res.json({ salaryRates: staff.salaryRates });
  } catch (err) {
    next(err);
  }
}

export async function markAttendance(req, res, next) {
  try {
    const day = String(req.body?.day || '');
    const status = String(req.body?.status || '');
    const isRealDay =
      /^\d{4}-\d{2}-\d{2}$/.test(day) && new Date(`${day}T00:00:00Z`).toJSON()?.slice(0, 10) === day;
    if (!isRealDay) throw badRequest('Invalid date');
    if (day > indiaDay()) throw badRequest('Attendance cannot be marked for a future day');
    if (!['present', 'half', 'absent', 'auto'].includes(status)) throw badRequest('Invalid attendance');

    const staff = await findCashier(req);
    const key = { businessId: req.businessId, staffId: staff._id, day };
    if (status === 'auto') await StaffAttendance.deleteOne(key);
    else await StaffAttendance.updateOne(key, { $set: { status } }, { upsert: true });
    res.json({ day, status });
  } catch (err) {
    next(err);
  }
}

export async function addSalaryEntry(req, res, next) {
  try {
    const { type, note = '', clientTxnId } = req.body || {};
    const month = readMonth(req.body?.month);
    const amount = round2(toAmount(req.body?.amount, 'Amount'));
    if (!ENTRY_TYPES.includes(type)) throw badRequest('Invalid salary entry');
    if (amount <= 0) throw badRequest('Enter an amount greater than 0');
    if (!clientTxnId) throw badRequest('Entry id is missing');
    const isMoney = type === 'payment' || type === 'advance';
    const mode = isMoney ? String(req.body?.mode || 'cash') : '';
    if (isMoney && !PAY_MODES.includes(mode)) throw badRequest('Choose cash, UPI or bank');

    const staff = await findCashier(req);
    const txnId = String(clientTxnId);
    const result = await runInTransaction(async (session) => {
      const done = await SalaryEntry.findOne({ businessId: req.businessId, clientTxnId: txnId }).session(session);
      if (done) return { entry: done, replayed: true };

      // Makes two payments at the same moment wait for each other, so both see the true due
      await User.updateOne({ _id: staff._id }, { $inc: { salaryVersion: 1 } }, { session });
      if (type === 'payment') {
        const data = await loadMonth(req.businessId, month, staff._id);
        const entries = await SalaryEntry.find({
          businessId: req.businessId,
          month,
          staffId: staff._id,
        }).session(session).lean();
        const { due, rate } = buildRow(data.staff[0], month, { ...data, entries });
        if (!rate) throw badRequest(`Set ${staff.name}'s salary first`);
        if (amount > Math.max(0, due)) {
          throw badRequest(`Only ${rupees(Math.max(0, due))} is due for this month. Use Advance to pay more.`);
        }
      }

      const [entry] = await SalaryEntry.create(
        [
          {
            businessId: req.businessId,
            staffId: staff._id,
            staffName: staff.name,
            clientTxnId: txnId,
            month,
            type,
            amount,
            mode,
            note: String(note),
            entryDate: indiaDay(),
            createdBy: req.user.name || 'Owner',
          },
        ],
        { session }
      );
      // Cash handed over leaves the drawer, so the cash book has to show it
      if (mode === 'cash') {
        await CashEntry.create(
          [
            {
              businessId: req.businessId,
              clientTxnId: `salary:${txnId}`,
              type: 'out',
              category: 'expense',
              amount,
              note: `Salary ${type === 'advance' ? 'advance' : 'paid'}: ${staff.name} (${month})`,
              counterCode: 'OWNER',
              createdBy: req.user.name || 'Owner',
              entryDate: indiaDay(),
            },
          ],
          { session }
        );
      }
      return { entry, replayed: false };
    });
    if (!result.replayed) {
      await log(req, `SALARY_${type.toUpperCase()}`, `${staff.name}: ${rupees(amount)} for ${month}`);
    }
    res.status(201).json({ entry: result.entry });
  } catch (err) {
    next(err);
  }
}

export async function deleteSalaryEntry(req, res, next) {
  try {
    if (!isObjectId(req.params.id)) throw badRequest('Invalid entry');
    const entry = await runInTransaction(async (session) => {
      const found = await SalaryEntry.findOneAndDelete(
        { _id: req.params.id, businessId: req.businessId },
        { session }
      );
      if (found) {
        await CashEntry.deleteOne(
          { businessId: req.businessId, clientTxnId: `salary:${found.clientTxnId}` },
          { session }
        );
      }
      return found;
    });
    if (entry) {
      await log(req, 'SALARY_ENTRY_DELETED', `${entry.staffName}: ${entry.type} ${rupees(entry.amount)} for ${entry.month}`);
    }
    res.json({ deleted: true });
  } catch (err) {
    next(err);
  }
}
