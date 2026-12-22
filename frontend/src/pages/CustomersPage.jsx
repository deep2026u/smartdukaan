import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Users,
  Search,
  Plus,
  MessageCircle,
  IndianRupee,
  BookOpen,
  History,
  X,
  ArrowDownLeft,
  ArrowUpRight,
} from 'lucide-react';
import { db, dedupeCustomersAndBills, pullLatestFromCloud } from '../services/db';
import { customerApi } from '../services/api';
import { formatDateTime, formatINR } from '../utils/formatters';
import { showToast } from '../store/uiSlice';
import Pagination from '../components/common/Pagination';

const CUSTOMERS_PER_PAGE = 10;

export default function CustomersPage() {
  const dispatch = useDispatch();
  const [searchParams] = useSearchParams();
  const shop = useSelector((s) => s.auth.shop);
  const lang = useSelector((s) => s.ui.lang);

  const [customers, setCustomers] = useState([]);
  const [bills, setBills] = useState([]);
  const [udhaarTxns, setUdhaarTxns] = useState([]);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState(() => {
    const t = searchParams.get('tab');
    return t === 'khata' || t === 'regular' || t === 'udhaar' ? t : 'udhaar';
  });

  useEffect(() => {
    const t = searchParams.get('tab');
    if (t === 'khata' || t === 'regular' || t === 'udhaar') {
      setFilter(t);
    }
  }, [searchParams]);
  const [page, setPage] = useState(1);

  const [addOpen, setAddOpen] = useState(false);
  const [newCust, setNewCust] = useState({ name: '', phone: '', udhaarBalance: '' });

  const [payCustomer, setPayCustomer] = useState(null);
  const [payAmount, setPayAmount] = useState('');
  const [payMode, setPayMode] = useState('cash');
  const [payNote, setPayNote] = useState('');
  const [overpayAction, setOverpayAction] = useState('return_change'); // 'return_change' | 'keep_advance'

  const [ledgerCustomer, setLedgerCustomer] = useState(null);
  const [ledgerTxns, setLedgerTxns] = useState([]);

  async function loadCustomers(shouldPull = false) {
    await dedupeCustomersAndBills();
    const [all, allBills, allTxns] = await Promise.all([
      db.customers.toArray(),
      db.bills.toArray(),
      db.udhaarTransactions.toArray(),
    ]);
    all.sort((a, b) => (b.udhaarBalance || 0) - (a.udhaarBalance || 0));
    setCustomers(all);
    setBills(allBills);
    setUdhaarTxns(allTxns);

    if (shouldPull && navigator.onLine && localStorage.getItem('sd_token')) {
      const res = await pullLatestFromCloud().catch(() => null);
      if (res?.pulled) {
        await dedupeCustomersAndBills();
        const [fresh, freshBills, freshTxns] = await Promise.all([
          db.customers.toArray(),
          db.bills.toArray(),
          db.udhaarTransactions.toArray(),
        ]);
        fresh.sort((a, b) => (b.udhaarBalance || 0) - (a.udhaarBalance || 0));
        setCustomers(fresh);
        setBills(freshBills);
        setUdhaarTxns(freshTxns);
      }
    }
  }

  useEffect(() => {
    loadCustomers(true);
  }, []);

  const {
    udhaarPhoneSet,
    udhaarCustIdSet,
    billCountByPhone,
    creditByPhone,
    spentByPhone,
    paidByCustId,
  } = useMemo(() => {
    const phoneSet = new Set();
    const idSet = new Set();
    const counts = new Map();
    const credits = new Map();
    const spent = new Map();
    const paid = new Map();
    for (const b of bills) {
      if (b.status === 'returned' || b.status === 'cancelled') continue;
      const p = String(b.customer?.phone || '').replace(/\D/g, '').slice(-10);
      if (p) {
        counts.set(p, (counts.get(p) || 0) + 1);
        spent.set(p, (spent.get(p) || 0) + Number(b.grandTotal || 0));
      }
      const udhAmt =
        b.payment?.mode === 'udhaar'
          ? Number(b.payment?.udhaarAmount ?? b.grandTotal ?? 0)
          : Number(b.payment?.udhaarAmount || 0);
      if (p && udhAmt > 0) {
        phoneSet.add(p);
        credits.set(p, (credits.get(p) || 0) + udhAmt);
      }
    }
    for (const tx of udhaarTxns) {
      if (tx.customerId) {
        idSet.add(tx.customerId);
        if (tx.type === 'payment') {
          paid.set(tx.customerId, (paid.get(tx.customerId) || 0) + Number(tx.amount || 0));
        }
      }
    }
    return {
      udhaarPhoneSet: phoneSet,
      udhaarCustIdSet: idSet,
      billCountByPhone: counts,
      creditByPhone: credits,
      spentByPhone: spent,
      paidByCustId: paid,
    };
  }, [bills, udhaarTxns]);

  const stats = useMemo(() => {
    const totalUdhaar = customers.reduce(
      (sum, c) => sum + Math.max(0, Number(c.udhaarBalance || 0)),
      0
    );
    const pendingCount = customers.filter((c) => Number(c.udhaarBalance || 0) > 0).length;
    const khataCount = customers.filter((c) => {
      const p = String(c.phone || '').replace(/\D/g, '').slice(-10);
      return (
        Number(c.udhaarBalance || 0) !== 0 ||
        udhaarPhoneSet.has(p) ||
        udhaarCustIdSet.has(c.id) ||
        udhaarCustIdSet.has(c._id)
      );
    }).length;
    const regularCount = customers.filter((c) => {
      const p = String(c.phone || '').replace(/\D/g, '').slice(-10);
      return Number(c.udhaarBalance || 0) === 0 && !udhaarPhoneSet.has(p) && (billCountByPhone.get(p) || 0) >= 2;
    }).length;
    return { totalUdhaar, pendingCount, khataCount, regularCount };
  }, [customers, udhaarPhoneSet, udhaarCustIdSet, billCountByPhone]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return customers.filter((c) => {
      const p = String(c.phone || '').replace(/\D/g, '').slice(-10);
      const bal = Number(c.udhaarBalance || 0);
      const isKhata =
        bal !== 0 ||
        udhaarPhoneSet.has(p) ||
        udhaarCustIdSet.has(c.id) ||
        udhaarCustIdSet.has(c._id);
      const isRegular = bal === 0 && !udhaarPhoneSet.has(p) && (billCountByPhone.get(p) || 0) >= 2;

      if (filter === 'udhaar' && bal <= 0) return false;
      if (filter === 'khata' && !isKhata) return false;
      if (filter === 'regular' && !isRegular) return false;
      if (!q) return true;
      return c.name?.toLowerCase().includes(q) || c.phone?.includes(q);
    });
  }, [customers, search, filter, udhaarPhoneSet, udhaarCustIdSet, billCountByPhone]);

  useEffect(() => {
    setPage(1);
  }, [search, filter]);

  const paginatedCustomers = useMemo(() => {
    const totalPages = Math.max(1, Math.ceil(filtered.length / CUSTOMERS_PER_PAGE));
    const safePage = Math.min(page, totalPages);
    return filtered.slice((safePage - 1) * CUSTOMERS_PER_PAGE, safePage * CUSTOMERS_PER_PAGE);
  }, [filtered, page]);

  async function handleAddCustomer(e) {
    e.preventDefault();
    const cleanPhone = newCust.phone.replace(/\D/g, '').slice(-10);
    if (!newCust.name.trim() || cleanPhone.length < 10) {
      dispatch(showToast({ message: 'Enter valid name and 10-digit mobile', type: 'error' }));
      return;
    }
    const existing = await db.customers.where('phone').equals(cleanPhone).first();
    if (existing) {
      dispatch(showToast({ message: 'Customer with this mobile already exists', type: 'error' }));
      return;
    }
    const now = new Date().toISOString();
    const opening = Math.max(0, Number(newCust.udhaarBalance) || 0);
    let id = `cust-${Date.now()}`;
    let mongoId = null;
    if (localStorage.getItem('sd_token')) {
      try {
        const { data } = await customerApi.create({
          name: newCust.name.trim(),
          phone: cleanPhone,
          udhaarBalance: opening,
        });
        if (data?.customer?._id) {
          mongoId = data.customer._id;
          id = mongoId;
        }
      } catch {
        // offline fallback
      }
    }
    await db.transaction('rw', db.customers, db.udhaarTransactions, async () => {
      await db.customers.put({
        id,
        _id: mongoId,
        name: newCust.name.trim(),
        phone: cleanPhone,
        udhaarBalance: opening,
        createdAt: now,
      });
      if (opening > 0) {
        await db.udhaarTransactions.put({
          id: `udh-${Date.now()}`,
          customerId: id,
          type: 'credit',
          amount: opening,
          mode: 'opening',
          note: 'Opening balance',
          createdAt: now,
        });
      }
    });
    setNewCust({ name: '', phone: '', udhaarBalance: '' });
    setAddOpen(false);
    await loadCustomers();
    dispatch(showToast({ message: 'Customer added!', type: 'success' }));
  }

  async function handleRecordPayment(e) {
    e.preventDefault();
    if (!payCustomer) return;
    const due = Number(payCustomer.udhaarBalance || 0);
    const received = Number(payAmount) || 0;
    if (received <= 0) return;

    const now = new Date().toISOString();
    const extra = Math.max(0, Math.round((received - due) * 100) / 100);
    const isOverpay = extra > 0;

    let recordedAmt = received;
    let nextBal = Math.round((due - received) * 100) / 100;
    let defaultNote = `Udhaar received (${payMode.toUpperCase()})`;

    if (isOverpay && overpayAction === 'return_change') {
      recordedAmt = due;
      nextBal = 0;
      defaultNote = `Received ${formatINR(received)}, Settled ${formatINR(due)}, Returned ${formatINR(extra)} change`;
    } else if (isOverpay && overpayAction === 'keep_advance') {
      recordedAmt = received;
      nextBal = -extra;
      defaultNote = `Received ${formatINR(received)} (Settled ${formatINR(due)} + ${formatINR(extra)} Advance Jama)`;
    }

    const localTxnId = `udh-${Date.now()}`;
    await db.transaction('rw', db.customers, db.udhaarTransactions, async () => {
      await db.customers.update(payCustomer.id, { udhaarBalance: nextBal });
      await db.udhaarTransactions.put({
        id: localTxnId,
        customerId: String(payCustomer._id || payCustomer.id),
        type: 'payment',
        amount: recordedAmt,
        mode: payMode,
        note: payNote.trim() || defaultNote,
        createdAt: now,
      });
    });

    if (localStorage.getItem('sd_token') && (payCustomer._id || /^[0-9a-fA-F]{24}$/.test(payCustomer.id))) {
      try {
        const { data } = await customerApi.collectUdhaar(payCustomer._id || payCustomer.id, {
          receivedAmount: received,
          mode: payMode,
          overpayAction,
          note: payNote.trim() || defaultNote,
        });
        if (data?.transaction?._id) {
          await db.transaction('rw', db.udhaarTransactions, async () => {
            await db.udhaarTransactions.delete(localTxnId);
            await db.udhaarTransactions.put({
              ...data.transaction,
              id: data.transaction._id,
              _id: data.transaction._id,
              customerId: String(data.transaction.customerId || payCustomer._id || payCustomer.id),
            });
          });
        }
      } catch {
        // offline fallback
      }
    }

    setPayCustomer(null);
    setPayAmount('');
    setPayNote('');
    setOverpayAction('return_change');
    await loadCustomers();
    dispatch(
      showToast({
        message:
          isOverpay && overpayAction === 'return_change'
            ? `Settled ${formatINR(due)}! Return ${formatINR(extra)} change.`
            : `Recorded ${formatINR(recordedAmt)} payment!`,
        type: 'success',
      })
    );
  }

  async function openLedger(cust) {
    const txns = await db.udhaarTransactions.where('customerId').equals(cust.id).toArray();
    txns.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    setLedgerTxns(txns);
    setLedgerCustomer(cust);
  }

  function buildReminderUrl(cust) {
    const shopName = shop?.name || 'SmartDukaan Store';
    const text =
      lang === 'hi'
        ? `नमस्ते ${cust.name} जी,\n${shopName} पर आपका बकाया उधार *${formatINR(
            cust.udhaarBalance
          )}* है। कृपया सुविधा अनुसार भुगतान करें। धन्यवाद 🙏`
        : `Namaste ${cust.name},\nThis is a friendly reminder from *${shopName}* regarding your pending Udhaar balance of *${formatINR(
            cust.udhaarBalance
          )}*. Kindly settle at your convenience. Thank you! 🙏`;
    return `https://wa.me/91${cust.phone}?text=${encodeURIComponent(text)}`;
  }

  return (
    <div className="p-4 sm:p-6 max-w-6xl mx-auto space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
            <BookOpen className="h-6 w-6 text-teal-600" />
            Customers & Udhaar Khata
          </h1>
          <p className="text-xs sm:text-sm text-slate-500">
            Track customer credit balances, record payments, and send WhatsApp reminders
          </p>
        </div>

        <button
          type="button"
          onClick={() => setAddOpen(true)}
          className="flex items-center justify-center gap-1.5 rounded-2xl bg-teal-600 px-4 py-2.5 text-xs font-bold text-white shadow-md hover:bg-teal-700"
        >
          <Plus className="h-4 w-4" />
          Add Customer
        </button>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs font-semibold text-slate-500 flex items-center gap-1">
            <IndianRupee className="h-3.5 w-3.5 text-amber-500" />
            Total Udhaar Receivable
          </p>
          <p className="mt-1 text-2xl font-extrabold text-amber-600">
            {formatINR(stats.totalUdhaar)}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs font-semibold text-slate-500 flex items-center gap-1">
            <Users className="h-3.5 w-3.5 text-teal-600" />
            Udhaar Khata Accounts
          </p>
          <p className="mt-1 text-2xl font-extrabold text-slate-900 dark:text-white">
            {stats.khataCount}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs font-semibold text-slate-500">Pending Udhaar Accounts</p>
          <p className="mt-1 text-2xl font-extrabold text-slate-900 dark:text-white">
            {stats.pendingCount}
          </p>
        </div>
      </div>

      {/* Search & Filter */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="absolute left-3.5 top-3 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search customer by name or mobile..."
            className="w-full rounded-2xl border border-slate-200 bg-white py-2.5 pl-10 pr-4 text-sm focus:border-teal-500 focus:outline-none dark:border-slate-800 dark:bg-slate-900"
          />
        </div>
        <div className="flex gap-2 flex-wrap">
          {[
            { id: 'udhaar', label: `Pending Udhaar (${stats.pendingCount})` },
            { id: 'khata', label: `Udhaar History (${stats.khataCount})` },
            { id: 'regular', label: `Regular (${stats.regularCount})` },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`rounded-2xl px-4 py-2.5 text-xs font-bold transition cursor-pointer ${
                filter === tab.id
                  ? 'bg-slate-900 text-white dark:bg-teal-600'
                  : 'bg-white border border-slate-200 text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Customers List */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {paginatedCustomers.map((c) => {
          const bal = Number(c.udhaarBalance || 0);
          const hasDue = bal > 0;
          const pKey = String(c.phone || '').replace(/\D/g, '').slice(-10);
          const totalCredit = creditByPhone.get(pKey) || 0;
          const paidTxnSum = Math.max(paidByCustId.get(c.id) || 0, paidByCustId.get(c._id) || 0);
          const settledAmt = Math.max(paidTxnSum, Math.max(0, totalCredit - Math.max(0, bal)));
          const totalSpent = spentByPhone.get(pKey) || 0;
          const billCount = billCountByPhone.get(pKey) || 0;

          const label = hasDue
            ? 'Udhaar Due'
            : bal < 0
              ? 'Advance (Jama)'
              : settledAmt > 0
                ? 'Settled (Paid)'
                : billCount > 0
                  ? `Total Spent (${billCount} bill${billCount === 1 ? '' : 's'})`
                  : 'Account Settled';
          const displayAmount = hasDue
            ? bal
            : bal < 0
              ? Math.abs(bal)
              : settledAmt > 0
                ? settledAmt
                : totalSpent;

          return (
            <div
              key={c.id}
              className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm flex flex-col justify-between gap-3 dark:border-slate-800 dark:bg-slate-900"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">{c.name}</h3>
                  <p className="text-xs font-mono text-slate-500">+91 {c.phone}</p>
                </div>
                <div className="text-right">
                  <p className="text-[11px] font-semibold text-slate-400">{label}</p>
                  <p
                    className={`text-lg font-extrabold ${
                      hasDue ? 'text-amber-600' : 'text-emerald-600'
                    }`}
                  >
                    {formatINR(displayAmount)}
                  </p>
                </div>
              </div>

              {(totalCredit > 0 || settledAmt > 0) && (
                <div className="grid grid-cols-3 gap-2 rounded-xl bg-slate-50 px-3 py-2 text-center text-[11px] dark:bg-slate-800/60">
                  <div>
                    <p className="font-semibold text-slate-400">Total Udhaar</p>
                    <p className="font-extrabold text-slate-800 dark:text-slate-100">
                      {formatINR(Math.max(totalCredit, settledAmt + Math.max(0, bal)))}
                    </p>
                  </div>
                  <div>
                    <p className="font-semibold text-emerald-600/80">Paid</p>
                    <p className="font-extrabold text-emerald-600">{formatINR(settledAmt)}</p>
                  </div>
                  <div>
                    <p className="font-semibold text-amber-600/80">Remaining</p>
                    <p className="font-extrabold text-amber-600">
                      {formatINR(Math.max(0, bal))}
                    </p>
                  </div>
                </div>
              )}

              {hasDue && (
                <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <a
                    href={buildReminderUrl(c)}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center gap-1 rounded-xl bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-950/50 dark:text-emerald-300"
                  >
                    <MessageCircle className="h-3.5 w-3.5" />
                    Remind
                  </a>
                  <button
                    type="button"
                    onClick={() => {
                      setPayCustomer(c);
                      setPayAmount(String(c.udhaarBalance));
                    }}
                    className="rounded-xl bg-teal-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-teal-700 cursor-pointer"
                  >
                    Collect ₹
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>

      <Pagination
        page={page}
        totalItems={filtered.length}
        pageSize={CUSTOMERS_PER_PAGE}
        onPageChange={setPage}
      />

      {/* Add Customer Modal */}
      <AnimatePresence>
        {addOpen && (
          <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-sm p-0 sm:p-4">
            <motion.div
              initial={{ opacity: 0, y: 36 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 36 }}
              className="w-full max-w-md rounded-t-3xl sm:rounded-3xl bg-white p-5 shadow-2xl dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
            >
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-base font-bold">Add Customer</h3>
                <button
                  type="button"
                  onClick={() => setAddOpen(false)}
                  className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              <form onSubmit={handleAddCustomer} className="space-y-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Customer Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={newCust.name}
                    onChange={(e) => setNewCust({ ...newCust, name: e.target.value })}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    10-Digit Mobile Number *
                  </label>
                  <input
                    type="tel"
                    required
                    value={newCust.phone}
                    onChange={(e) => setNewCust({ ...newCust, phone: e.target.value })}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Opening Udhaar Balance (₹, Optional)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={newCust.udhaarBalance}
                    onChange={(e) => setNewCust({ ...newCust, udhaarBalance: e.target.value })}
                    placeholder="0"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
                <button
                  type="submit"
                  className="w-full rounded-2xl bg-teal-600 py-3 text-sm font-bold text-white hover:bg-teal-700"
                >
                  Save Customer
                </button>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Collect Payment Modal */}
      <AnimatePresence>
        {payCustomer && (
          <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-sm p-0 sm:p-4">
            <motion.div
              initial={{ opacity: 0, y: 36 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 36 }}
              className="w-full max-w-md rounded-t-3xl sm:rounded-3xl bg-white p-5 shadow-2xl dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
            >
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h3 className="text-base font-bold">Collect Udhaar Payment</h3>
                  <p className="text-xs text-slate-500">
                    {payCustomer.name} • Due: {formatINR(payCustomer.udhaarBalance)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setPayCustomer(null)}
                  className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              <form onSubmit={handleRecordPayment} className="space-y-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Amount Received (₹) *
                  </label>
                  <input
                    type="number"
                    required
                    min={1}
                    step="0.5"
                    value={payAmount}
                    onChange={(e) => setPayAmount(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-lg font-extrabold dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>

                {Number(payAmount) > Number(payCustomer.udhaarBalance || 0) && (
                  <div className="rounded-2xl border border-amber-200 bg-amber-50 p-3 space-y-2 dark:border-amber-900 dark:bg-amber-950/30">
                    <p className="text-xs font-bold text-amber-900 dark:text-amber-200">
                      Extra Received:{' '}
                      {formatINR(
                        Math.round(
                          (Number(payAmount) - Number(payCustomer.udhaarBalance || 0)) * 100
                        ) / 100
                      )}
                    </p>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => setOverpayAction('return_change')}
                        className={`rounded-xl py-2 px-2 text-[11px] font-bold border transition ${
                          overpayAction === 'return_change'
                            ? 'border-teal-600 bg-teal-600 text-white'
                            : 'border-amber-200 bg-white text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
                        }`}
                      >
                        Return Change
                      </button>
                      <button
                        type="button"
                        onClick={() => setOverpayAction('keep_advance')}
                        className={`rounded-xl py-2 px-2 text-[11px] font-bold border transition ${
                          overpayAction === 'keep_advance'
                            ? 'border-emerald-600 bg-emerald-600 text-white'
                            : 'border-amber-200 bg-white text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
                        }`}
                      >
                        Keep as Advance
                      </button>
                    </div>
                  </div>
                )}
                <div className="grid grid-cols-2 gap-2">
                  {['cash', 'upi'].map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setPayMode(m)}
                      className={`rounded-xl py-2.5 text-xs font-bold uppercase border ${
                        payMode === m
                          ? 'border-teal-600 bg-teal-600 text-white'
                          : 'border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>
                <input
                  type="text"
                  value={payNote}
                  onChange={(e) => setPayNote(e.target.value)}
                  placeholder="Note (Optional)"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs dark:border-slate-700 dark:bg-slate-800"
                />
                <button
                  type="submit"
                  className="w-full rounded-2xl bg-emerald-600 py-3 text-sm font-bold text-white hover:bg-emerald-700"
                >
                  Record Payment (Jama)
                </button>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Customer Ledger Modal */}
      <AnimatePresence>
        {ledgerCustomer && (
          <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-sm p-0 sm:p-4">
            <motion.div
              initial={{ opacity: 0, y: 36 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 36 }}
              className="w-full max-w-md rounded-t-3xl sm:rounded-3xl bg-white p-5 shadow-2xl dark:bg-slate-900 border border-slate-200 dark:border-slate-800 max-h-[82vh] flex flex-col"
            >
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h3 className="text-base font-bold">{ledgerCustomer.name} — Khata</h3>
                  <p className="text-xs text-slate-500">
                    Current Balance: {formatINR(ledgerCustomer.udhaarBalance)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setLedgerCustomer(null)}
                  className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto space-y-2">
                {ledgerTxns.length === 0 ? (
                  <p className="py-8 text-center text-xs text-slate-400">No transactions yet.</p>
                ) : (
                  ledgerTxns.map((tx) => (
                    <div
                      key={tx.id}
                      className="flex items-center justify-between rounded-2xl border border-slate-100 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-800/60"
                    >
                      <div className="flex items-center gap-2.5">
                        <div
                          className={`flex h-8 w-8 items-center justify-center rounded-xl ${
                            tx.type === 'payment'
                              ? 'bg-emerald-100 text-emerald-700'
                              : 'bg-amber-100 text-amber-700'
                          }`}
                        >
                          {tx.type === 'payment' ? (
                            <ArrowDownLeft className="h-4 w-4" />
                          ) : (
                            <ArrowUpRight className="h-4 w-4" />
                          )}
                        </div>
                        <div>
                          <p className="text-xs font-bold text-slate-900 dark:text-white">
                            {tx.note || (tx.type === 'payment' ? 'Payment Received' : 'Udhaar Bill')}
                          </p>
                          <p className="text-[11px] text-slate-400">
                            {formatDateTime(tx.createdAt)}
                          </p>
                        </div>
                      </div>
                      <span
                        className={`text-sm font-extrabold ${
                          tx.type === 'payment' ? 'text-emerald-600' : 'text-amber-600'
                        }`}
                      >
                        {tx.type === 'payment' ? '-' : '+'}
                        {formatINR(tx.amount)}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
