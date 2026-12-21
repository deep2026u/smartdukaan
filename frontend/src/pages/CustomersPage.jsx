import { useEffect, useMemo, useState } from 'react';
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

export default function CustomersPage() {
  const dispatch = useDispatch();
  const shop = useSelector((s) => s.auth.shop);
  const lang = useSelector((s) => s.ui.lang);

  const [customers, setCustomers] = useState([]);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('udhaar'); // 'udhaar' | 'all'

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
    const all = await db.customers.toArray();
    all.sort((a, b) => (b.udhaarBalance || 0) - (a.udhaarBalance || 0));
    setCustomers(all);

    if (shouldPull && navigator.onLine && localStorage.getItem('sd_token')) {
      const res = await pullLatestFromCloud().catch(() => null);
      if (res?.pulled) {
        await dedupeCustomersAndBills();
        const fresh = await db.customers.toArray();
        fresh.sort((a, b) => (b.udhaarBalance || 0) - (a.udhaarBalance || 0));
        setCustomers(fresh);
      }
    }
  }

  useEffect(() => {
    loadCustomers(true);
  }, []);

  const stats = useMemo(() => {
    const totalUdhaar = customers.reduce(
      (sum, c) => sum + Math.max(0, Number(c.udhaarBalance || 0)),
      0
    );
    const pendingCount = customers.filter((c) => Number(c.udhaarBalance || 0) > 0).length;
    return { totalUdhaar, pendingCount };
  }, [customers]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return customers.filter((c) => {
      if (filter === 'udhaar' && Number(c.udhaarBalance || 0) <= 0) return false;
      if (!q) return true;
      return c.name?.toLowerCase().includes(q) || c.phone?.includes(q);
    });
  }, [customers, search, filter]);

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

    await db.transaction('rw', db.customers, db.udhaarTransactions, async () => {
      await db.customers.update(payCustomer.id, { udhaarBalance: nextBal });
      await db.udhaarTransactions.put({
        id: `udh-${Date.now()}`,
        customerId: payCustomer.id,
        type: 'payment',
        amount: recordedAmt,
        mode: payMode,
        note: payNote.trim() || defaultNote,
        createdAt: now,
      });
    });

    if (localStorage.getItem('sd_token') && (payCustomer._id || /^[0-9a-fA-F]{24}$/.test(payCustomer.id))) {
      try {
        await customerApi.collectUdhaar(payCustomer._id || payCustomer.id, {
          receivedAmount: received,
          mode: payMode,
          overpayAction,
          note: payNote.trim() || defaultNote,
        });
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
            Total Customers
          </p>
          <p className="mt-1 text-2xl font-extrabold text-slate-900 dark:text-white">
            {customers.length}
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
        <div className="flex gap-2">
          {[
            { id: 'udhaar', label: `Pending Udhaar (${stats.pendingCount})` },
            { id: 'all', label: `All Customers (${customers.length})` },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`rounded-2xl px-4 py-2.5 text-xs font-bold transition ${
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
        {filtered.map((c) => {
          const hasDue = Number(c.udhaarBalance || 0) > 0;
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
                  <p className="text-[11px] font-semibold text-slate-400">
                    {hasDue
                      ? 'Udhaar Due'
                      : Number(c.udhaarBalance || 0) < 0
                        ? 'Advance (Jama)'
                        : 'Account Settled'}
                  </p>
                  <p
                    className={`text-lg font-extrabold ${
                      hasDue ? 'text-amber-600' : 'text-emerald-600'
                    }`}
                  >
                    {formatINR(Math.abs(c.udhaarBalance || 0))}
                  </p>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => openLedger(c)}
                  className="flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <History className="h-3.5 w-3.5" />
                  Khata History
                </button>

                <div className="flex items-center gap-1.5">
                  {hasDue && (
                    <>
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
                        className="rounded-xl bg-teal-600 px-3 py-2 text-xs font-bold text-white hover:bg-teal-700"
                      >
                        Collect ₹
                      </button>
                    </>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>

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
