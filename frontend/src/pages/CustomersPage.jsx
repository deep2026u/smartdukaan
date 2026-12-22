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
  RotateCcw,
} from 'lucide-react';
import {
  db,
  dedupeCustomersAndBills,
  newTxnId,
  pullLatestFromCloud,
  queueChange,
  uploadNow,
} from '../services/db';
import { cleanPhone, formatDateTime, formatDay, formatINR, round2 } from '../utils/formatters';
import { showToast } from '../store/uiSlice';
import Pagination from '../components/common/Pagination';
import InvoiceModal from '../components/pos/InvoiceModal';
import { counterOf, isOwnerUser, udhaarCustomerIds, visibleBills } from '../utils/access';
import { isLiveBill, payModeLabel } from '../utils/cash';
import { buildKhata } from '../utils/udhaar';
import { useAutoRefresh } from '../utils/useAutoRefresh';
import { tr } from '../utils/i18n';

const CUSTOMERS_PER_PAGE = 10;
const TABS = ['khata', 'udhaar', 'regular'];
const EMPTY_KHATA = { taken: 0, paid: 0, given: [], entries: [] };

/** "Rice 2 kg, Milk 1 pcs" for a bill. */
function itemsText(bill) {
  return (bill?.items || [])
    .map((i) =>
      i.isLoose
        ? `${i.name} ${i.weightGrams >= 1000 ? `${round2(i.weightGrams / 1000)} kg` : `${i.weightGrams} g`}`
        : `${i.name} × ${i.qty}`
    )
    .join(', ');
}

function entryTitle(entry) {
  if (entry.kind === 'returned') return tr('Bill returned');
  if (entry.kind === 'paid') return tr('Paid: {0}', tr(payModeLabel(entry.mode)));
  if (entry.bill) return tr('Bill {0}', entry.bill.invoiceNumber);
  return entry.mode === 'opening' ? tr('Old balance') : entry.note || tr('Udhaar given');
}

/** Whether Udhaar given is cleared: "Paid", "₹50 left" or "Returned". */
function LeftBadge({ entry }) {
  const tone = entry.left > 0
    ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
    : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300';
  return (
    <span className={`inline-block rounded-md px-1.5 py-0.5 text-xs font-bold ${tone}`}>
      {entry.returned ? tr('Returned') : entry.left > 0 ? tr('{0} left', formatINR(entry.left)) : tr('Paid')}
    </span>
  );
}

function KhataTotals({ account, balance }) {
  return (
    <div className="grid grid-cols-3 gap-1 rounded-xl bg-slate-50 px-2 py-2 text-center text-xs sm:gap-2 sm:px-3 dark:bg-slate-800/60">
      <div>
        <p className="font-semibold text-slate-500">{tr('Total Udhaar')}</p>
        <p className="font-extrabold text-slate-800 dark:text-slate-100">{formatINR(account.taken)}</p>
      </div>
      <div>
        <p className="font-semibold text-emerald-600">{tr('Paid')}</p>
        <p className="font-extrabold text-emerald-600">{formatINR(account.paid)}</p>
      </div>
      <div>
        <p className="font-semibold text-amber-600">{tr('Left')}</p>
        <p className="font-extrabold text-amber-600">{formatINR(Math.max(0, balance))}</p>
      </div>
    </div>
  );
}

/** One line of the khata. Udhaar from a bill lists its items and opens the bill. */
function KhataEntry({ entry, onViewBill }) {
  const given = entry.kind === 'given';
  const Icon = given ? ArrowUpRight : entry.kind === 'paid' ? ArrowDownLeft : RotateCcw;
  // Notes the app writes itself only repeat the title
  const ownNote = !given && !/^(Udhaar received \(|Bill )/.test(entry.note) ? entry.note : '';
  return (
    <div className="flex items-start gap-2.5 rounded-2xl border border-slate-100 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-800/60">
      <div
        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${
          given ? 'bg-amber-100 text-amber-700' : 'bg-emerald-100 text-emerald-700'
        }`}
      >
        <Icon className="h-4 w-4" />
      </div>
      <div className="min-w-0 flex-1">
        <p className="break-words text-sm font-bold text-slate-900 dark:text-white">{entryTitle(entry)}</p>
        <p className="text-xs text-slate-500">{formatDateTime(entry.createdAt)}</p>
        {entry.bill && <p className="mt-1 break-words text-xs text-slate-600 dark:text-slate-300">{itemsText(entry.bill)}</p>}
        {ownNote && <p className="mt-1 break-words text-xs text-slate-600 dark:text-slate-300">{ownNote}</p>}
        {entry.bill && (
          <button
            type="button"
            onClick={() => onViewBill(entry.bill)}
            className="mt-1 py-1 text-xs font-bold text-teal-600"
          >
            {tr('View bill')}
          </button>
        )}
      </div>
      <div className="shrink-0 text-right">
        <p className={`text-sm font-extrabold ${given ? 'text-amber-600' : 'text-emerald-600'}`}>
          {given ? '+' : '-'}
          {formatINR(entry.amount)}
        </p>
        {given && <LeftBadge entry={entry} />}
      </div>
    </div>
  );
}

export default function CustomersPage() {
  const dispatch = useDispatch();
  const [searchParams] = useSearchParams();
  const { shop, user } = useSelector((s) => s.auth);
  const isOwner = isOwnerUser(user);
  const myCounter = counterOf(user);
  const lang = useSelector((s) => s.ui.lang);

  const [customers, setCustomers] = useState([]);
  const [allBills, setAllBills] = useState([]);
  const bills = useMemo(() => visibleBills(allBills, user), [allBills, user]);
  const [udhaarTxns, setUdhaarTxns] = useState([]);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState(() => {
    const t = searchParams.get('tab');
    return TABS.includes(t) ? t : 'khata';
  });

  useEffect(() => {
    const t = searchParams.get('tab');
    if (TABS.includes(t)) setFilter(t);
  }, [searchParams]);
  const [page, setPage] = useState(1);

  const [addOpen, setAddOpen] = useState(false);
  const [newCust, setNewCust] = useState({ name: '', phone: '', udhaarBalance: '' });

  const [payCustomer, setPayCustomer] = useState(null);
  const [payAmount, setPayAmount] = useState('');
  const [payMode, setPayMode] = useState('cash');
  const [payNote, setPayNote] = useState('');
  const [overpayAction, setOverpayAction] = useState('return_change'); // 'return_change' | 'keep_advance'

  const [ledgerId, setLedgerId] = useState(null);
  const [selectedBill, setSelectedBill] = useState(null);

  async function readDevice() {
    await dedupeCustomersAndBills();
    const [all, savedBills, allTxns] = await Promise.all([
      db.customers.toArray(),
      db.bills.toArray(),
      db.udhaarTransactions.toArray(),
    ]);
    setCustomers(all);
    setAllBills(savedBills);
    setUdhaarTxns(allTxns);
  }

  async function loadCustomers(shouldPull = false) {
    await readDevice();
    if (shouldPull && navigator.onLine && localStorage.getItem('sd_token')) {
      const res = await pullLatestFromCloud().catch(() => null);
      if (res?.pulled) await readDevice();
    }
  }

  useEffect(() => {
    loadCustomers(true);
  }, []);
  // Udhaar given or collected on another counter appears without reloading the page
  useAutoRefresh(() => loadCustomers(true));

  const khata = useMemo(() => buildKhata(customers, bills, udhaarTxns), [customers, bills, udhaarTxns]);

  // Every customer with what the lists need, those who owe most first, then the latest Udhaar
  const rows = useMemo(() => {
    const bought = new Map();
    for (const b of bills) {
      const phone = cleanPhone(b.customer?.phone);
      if (!phone || !isLiveBill(b)) continue;
      const old = bought.get(phone) || { count: 0, spent: 0 };
      bought.set(phone, { count: old.count + 1, spent: old.spent + Number(b.grandTotal || 0) });
    }
    const myCustomers = isOwner ? null : udhaarCustomerIds(myCounter, customers, bills, udhaarTxns);
    return customers
      .map((c) => {
        const balance = Number(c.udhaarBalance || 0);
        const account = khata.get(c.id) || EMPTY_KHATA;
        const { count, spent } = bought.get(cleanPhone(c.phone)) || { count: 0, spent: 0 };
        const tookUdhaar = balance !== 0 || account.taken > 0 || account.paid > 0;
        const isMine = isOwner || count > 0 || myCustomers.has(String(c.id));
        return { c, balance, account, count, spent, tookUdhaar, isMine, isRegular: !tookUdhaar && count >= 2 };
      })
      .sort(
        (a, b) =>
          Math.max(0, b.balance) - Math.max(0, a.balance) ||
          new Date(b.account.given[0]?.createdAt || 0) - new Date(a.account.given[0]?.createdAt || 0)
      );
  }, [customers, bills, udhaarTxns, khata, isOwner, myCounter]);

  const stats = useMemo(() => {
    const mine = rows.filter((r) => r.isMine);
    const owing = mine.filter((r) => r.balance > 0);
    return {
      totalUdhaar: owing.reduce((sum, r) => sum + r.balance, 0),
      pendingCount: owing.length,
      khataCount: mine.filter((r) => r.tookUdhaar).length,
      regularCount: mine.filter((r) => r.isRegular).length,
    };
  }, [rows]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (filter === 'udhaar' && r.balance <= 0) return false;
      if (filter === 'khata' && !r.tookUdhaar) return false;
      if (filter === 'regular' && !r.isRegular) return false;
      // Staff find customers of other counters by searching, because Udhaar can be paid at any counter
      if (!q) return r.isMine;
      return r.c.name?.toLowerCase().includes(q) || r.c.phone?.includes(q);
    });
  }, [rows, search, filter]);

  const ledger = rows.find((r) => r.c.id === ledgerId);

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
      dispatch(showToast({ message: tr('Enter the name and a 10-digit mobile number'), type: 'error' }));
      return;
    }
    const existing = await db.customers.where('phone').equals(cleanPhone).first();
    if (existing) {
      dispatch(showToast({ message: tr('This mobile number is already saved'), type: 'error' }));
      return;
    }
    const now = new Date().toISOString();
    const opening = round2(Math.max(0, Number(newCust.udhaarBalance) || 0));
    const clientTxnId = newTxnId('open');
    const id = newTxnId('cust');
    const name = newCust.name.trim();
    await db.transaction('rw', db.customers, db.udhaarTransactions, async () => {
      await db.customers.put({ id, name, phone: cleanPhone, udhaarBalance: opening, createdAt: now });
      if (opening > 0) {
        await db.udhaarTransactions.put({
          id: newTxnId('udh'),
          clientTxnId,
          customerId: id,
          type: 'credit',
          amount: opening,
          mode: 'opening',
          counterCode: myCounter,
          note: 'Opening balance',
          createdAt: now,
        });
      }
    });
    await queueChange(
      'customerCreate',
      { name, phone: cleanPhone, udhaarBalance: opening, clientTxnId, counterCode: myCounter },
      { udhaar: { phone: cleanPhone, delta: opening } }
    );
    setNewCust({ name: '', phone: '', udhaarBalance: '' });
    setAddOpen(false);
    if (!isOwner && opening > 0) setSearch(cleanPhone);
    const problem = await uploadNow();
    await loadCustomers(true);
    dispatch(
      showToast(problem ? { message: problem, type: 'error' } : { message: tr('Customer saved'), type: 'success' })
    );
  }

  async function handleRecordPayment(e) {
    e.preventDefault();
    if (!payCustomer) return;
    const balance = Number(payCustomer.udhaarBalance || 0);
    const due = Math.max(0, balance);
    const received = round2(Number(payAmount) || 0);
    if (received <= 0) return;

    const extra = round2(Math.max(0, received - due));
    const isOverpay = extra > 0;
    const keepAdvance = isOverpay && overpayAction === 'keep_advance';
    if (due === 0 && !keepAdvance) {
      dispatch(showToast({ message: tr('This customer has no Udhaar to pay'), type: 'error' }));
      return;
    }

    const recordedAmt = isOverpay && !keepAdvance ? due : received;
    let defaultNote = `Udhaar received (${payMode.toUpperCase()})`;
    if (keepAdvance) {
      defaultNote = `Received ${formatINR(received)} (Settled ${formatINR(due)} + ${formatINR(extra)} Advance Jama)`;
    } else if (isOverpay) {
      defaultNote = `Received ${formatINR(received)}, Settled ${formatINR(due)}, Returned ${formatINR(extra)} change`;
    }
    const note = payNote.trim() || defaultNote;
    const clientTxnId = newTxnId('pay');
    const paidAt = new Date().toISOString();

    await db.transaction('rw', db.customers, db.udhaarTransactions, async () => {
      await db.customers.update(payCustomer.id, { udhaarBalance: round2(balance - recordedAmt) });
      await db.udhaarTransactions.put({
        id: newTxnId('udh'),
        clientTxnId,
        customerId: payCustomer.id,
        type: 'payment',
        amount: recordedAmt,
        mode: payMode,
        counterCode: myCounter,
        note,
        createdAt: paidAt,
      });
    });
    await queueChange(
      'udhaarPayment',
      {
        phone: payCustomer.phone,
        receivedAmount: received,
        mode: payMode,
        overpayAction,
        note,
        clientTxnId,
        paidAt,
        counterCode: myCounter,
      },
      { udhaar: { phone: payCustomer.phone, delta: -recordedAmt } }
    );

    setPayCustomer(null);
    setPayAmount('');
    setPayNote('');
    setOverpayAction('return_change');
    const problem = await uploadNow();
    await loadCustomers(Boolean(problem));
    if (problem) {
      dispatch(showToast({ message: tr('Payment not saved: {0}', problem), type: 'error' }));
      return;
    }
    dispatch(
      showToast({
        message:
          isOverpay && overpayAction === 'return_change'
            ? tr('{0} received. Give back {1}.', formatINR(due), formatINR(extra))
            : tr('{0} received and saved', formatINR(recordedAmt)),
        type: 'success',
      })
    );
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

  const actionsFor = (c) => (
    <>
      <button
        type="button"
        onClick={() => setLedgerId(c.id)}
        className="flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
      >
        <History className="h-3.5 w-3.5" />
        {tr('See khata')}
      </button>
      {Number(c.udhaarBalance || 0) > 0 && (
        <>
        <a
          href={buildReminderUrl(c)}
          target="_blank"
          rel="noreferrer"
          className="flex items-center gap-1 rounded-xl bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-950/50 dark:text-emerald-300"
        >
          <MessageCircle className="h-3.5 w-3.5" />
          {tr('Send reminder')}
        </a>
        <button
          type="button"
          onClick={() => {
            setPayCustomer(c);
            setPayAmount(String(c.udhaarBalance));
          }}
          className="rounded-xl bg-teal-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-teal-700 cursor-pointer"
        >
          {tr('Collect')}
        </button>
        </>
      )}
    </>
  );

  return (
    <div className="p-4 sm:p-6 max-w-6xl mx-auto space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
            <BookOpen className="h-6 w-6 text-teal-600" />
            {tr('Udhaar')}
          </h1>
          <p className="text-xs sm:text-sm text-slate-500">
            {isOwner
              ? tr('Who has to pay you, and how much')
              : tr('Customers of your counter ({0}). To collect from anyone else, search their name or mobile.', myCounter)}
          </p>
        </div>

        <button
          type="button"
          onClick={() => setAddOpen(true)}
          className="flex items-center justify-center gap-1.5 rounded-2xl bg-teal-600 px-4 py-2.5 text-xs font-bold text-white shadow-md hover:bg-teal-700"
        >
          <Plus className="h-4 w-4" />
          {tr('Add Customer')}
        </button>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        <div className="col-span-2 sm:col-span-1 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs font-semibold text-slate-500 flex items-center gap-1">
            <IndianRupee className="h-3.5 w-3.5 text-amber-500" />
            {tr('Udhaar to collect')}
          </p>
          <p className="mt-1 text-2xl font-extrabold text-amber-600">
            {formatINR(stats.totalUdhaar)}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs font-semibold text-slate-500 flex items-center gap-1">
            <Users className="h-3.5 w-3.5 text-teal-600" />
            {tr('Customers who took Udhaar')}
          </p>
          <p className="mt-1 text-2xl font-extrabold text-slate-900 dark:text-white">
            {stats.khataCount}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs font-semibold text-slate-500">{tr('Customers who still have to pay')}</p>
          <p className="mt-1 text-2xl font-extrabold text-slate-900 dark:text-white">
            {stats.pendingCount}
          </p>
        </div>
      </div>

      {/* Search & Filter */}
      <div className="flex flex-col lg:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="absolute left-3.5 top-3 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={tr('Customer name or mobile')}
            className="w-full rounded-2xl border border-slate-200 bg-white py-2.5 pl-10 pr-4 text-sm focus:border-teal-500 focus:outline-none dark:border-slate-800 dark:bg-slate-900"
          />
        </div>
        <div className="flex gap-2 flex-wrap">
          {[
            { id: 'khata', label: tr('All Udhaar ({0})', stats.khataCount) },
            { id: 'udhaar', label: tr('To collect ({0})', stats.pendingCount) },
            { id: 'regular', label: tr('Regular ({0})', stats.regularCount) },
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

      {/* Customers: a table on wide screens */}
      {paginatedCustomers.length > 0 && (
        <div className="hidden overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm lg:block dark:border-slate-800 dark:bg-slate-900">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs font-bold text-slate-500 dark:bg-slate-800/60 dark:text-slate-400">
              <tr>
                <th scope="col" className="px-4 py-3">{tr('Customer')}</th>
                <th scope="col" className="px-3 py-3">{filter === 'regular' ? tr('Bills') : tr('Last Udhaar')}</th>
                <th scope="col" className="px-3 py-3 text-right">{tr('Total Udhaar')}</th>
                <th scope="col" className="px-3 py-3 text-right">{tr('Paid')}</th>
                <th scope="col" className="px-3 py-3 text-right">{tr('Left')}</th>
                <th scope="col" className="px-3 py-3">{tr('Status')}</th>
                <th scope="col" className="px-4 py-3">
                  <span className="sr-only">{tr('Actions')}</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {paginatedCustomers.map(({ c, balance, account, count, spent, tookUdhaar }) => {
                const last = account.given[0];
                return (
                  <tr key={c.id} className="align-top hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-3">
                      <p className="break-words font-bold text-slate-900 dark:text-white">{c.name}</p>
                      <p className="whitespace-nowrap font-mono text-xs text-slate-500">+91 {c.phone}</p>
                    </td>
                    <td className="px-3 py-3">
                      {last ? (
                        <>
                          <p className="font-semibold text-slate-800 dark:text-slate-100">
                            {formatDay(last.createdAt)} • {formatINR(last.amount)}
                          </p>
                          <p className="text-xs text-slate-500">{entryTitle(last)}</p>
                          {last.bill && <p className="line-clamp-2 text-xs text-slate-500">{itemsText(last.bill)}</p>}
                          {account.given.length > 1 && (
                            <p className="text-xs font-semibold text-teal-600">
                              {tr('{0} more in khata', account.given.length - 1)}
                            </p>
                          )}
                        </>
                      ) : count > 0 ? (
                        <span className="text-slate-600 dark:text-slate-300">
                          {tr('Bills: {0}', count)} • {formatINR(spent)}
                        </span>
                      ) : (
                        '–'
                      )}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-right font-bold text-slate-900 dark:text-white">
                      {formatINR(account.taken)}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-right font-bold text-emerald-600">
                      {formatINR(account.paid)}
                    </td>
                    <td
                      className={`whitespace-nowrap px-3 py-3 text-right font-extrabold ${
                        balance > 0 ? 'text-amber-600' : 'text-slate-400'
                      }`}
                    >
                      {formatINR(Math.max(0, balance))}
                    </td>
                    <td className="px-3 py-3">
                      <span
                        className={`inline-block rounded-md px-2 py-0.5 text-xs font-bold ${
                          balance > 0
                            ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                            : tookUdhaar
                              ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                              : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                        }`}
                      >
                        {balance > 0
                          ? tr('To collect')
                          : balance < 0
                            ? tr('Advance: {0}', formatINR(-balance))
                            : tookUdhaar
                              ? tr('Paid in full')
                              : tr('No Udhaar')}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap justify-end gap-2">{actionsFor(c)}</div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* The same customers as cards on phones and tablets */}
      <div className="grid grid-cols-1 gap-3 lg:hidden">
        {paginatedCustomers.map(({ c, balance: bal, account, count: billCount, spent, tookUdhaar }) => {
          const hasDue = bal > 0;
          const label = hasDue
            ? tr('To collect')
            : bal < 0
              ? tr('Advance (Jama)')
              : tookUdhaar
                ? tr('Paid in full')
                : billCount > 0
                  ? tr('Bought for ({0} bills)', billCount)
                  : tr('Nothing to pay');
          const displayAmount = bal !== 0 ? Math.abs(bal) : tookUdhaar ? account.paid : spent;

          return (
            <div
              key={c.id}
              className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm flex flex-col gap-3 dark:border-slate-800 dark:bg-slate-900"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="break-words text-base font-bold text-slate-900 dark:text-white">{c.name}</h3>
                  <p className="text-xs font-mono text-slate-500">+91 {c.phone}</p>
                </div>
                <div className="shrink-0 text-right">
                  <p className="text-xs font-semibold text-slate-500">{label}</p>
                  <p
                    className={`text-lg font-extrabold ${
                      hasDue ? 'text-amber-600' : 'text-emerald-600'
                    }`}
                  >
                    {formatINR(displayAmount)}
                  </p>
                </div>
              </div>

              {tookUdhaar && <KhataTotals account={account} balance={bal} />}

              {account.given.length > 0 && (
                <div>
                  <p className="text-xs font-bold text-slate-500">{tr('Udhaar taken')}</p>
                  {account.given.slice(0, 2).map((e) => (
                    <div
                      key={e.id}
                      className="flex items-start justify-between gap-3 border-b border-slate-100 py-2 last:border-b-0 dark:border-slate-800"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                          {formatDay(e.createdAt)} • {entryTitle(e)}
                        </p>
                        {e.bill && <p className="truncate text-xs text-slate-500">{itemsText(e.bill)}</p>}
                      </div>
                      <div className="shrink-0 text-right">
                        <p className="text-sm font-extrabold text-slate-900 dark:text-white">{formatINR(e.amount)}</p>
                        <LeftBadge entry={e} />
                      </div>
                    </div>
                  ))}
                  {account.given.length > 2 && (
                    <p className="text-xs text-slate-500">{tr('{0} more in khata', account.given.length - 2)}</p>
                  )}
                </div>
              )}

              <div className="mt-auto flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                {actionsFor(c)}
              </div>
            </div>
          );
        })}
      </div>

      {filtered.length === 0 && (
        <div className="rounded-2xl border border-dashed border-slate-300 py-12 text-center text-sm text-slate-500 dark:border-slate-700">
          {search.trim()
            ? tr('No customer found.')
            : filter === 'udhaar'
              ? tr('No Udhaar to collect. When you make a bill on Udhaar, the customer shows here.')
              : tr('No customers here yet.')}
        </div>
      )}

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
                <h3 className="text-base font-bold">{tr('Add Customer')}</h3>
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
                    {tr('Customer Name *')}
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
                    {tr('Mobile Number (10-digit) *')}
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
                    {tr('Old Udhaar, if any (₹)')}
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
                  {tr('Save Customer')}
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
                  <h3 className="text-base font-bold">{tr('Collect Udhaar')}</h3>
                  <p className="text-xs text-slate-500">
                    {tr('{0} has to pay {1}', payCustomer.name, formatINR(payCustomer.udhaarBalance))}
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
                    {tr('Money received (₹) *')}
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
                      {tr('Extra money: {0}', formatINR(
                        Math.round(
                          (Number(payAmount) - Number(payCustomer.udhaarBalance || 0)) * 100
                        ) / 100
                      ))}
                    </p>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => setOverpayAction('return_change')}
                        className={`rounded-xl py-2 px-2 text-xs font-bold border transition ${
                          overpayAction === 'return_change'
                            ? 'border-teal-600 bg-teal-600 text-white'
                            : 'border-amber-200 bg-white text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
                        }`}
                      >
                        {tr('Give it back')}
                      </button>
                      <button
                        type="button"
                        onClick={() => setOverpayAction('keep_advance')}
                        className={`rounded-xl py-2 px-2 text-xs font-bold border transition ${
                          overpayAction === 'keep_advance'
                            ? 'border-emerald-600 bg-emerald-600 text-white'
                            : 'border-amber-200 bg-white text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
                        }`}
                      >
                        {tr('Keep as advance')}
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
                      className={`rounded-xl py-2.5 text-xs font-bold border ${
                        payMode === m
                          ? 'border-teal-600 bg-teal-600 text-white'
                          : 'border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                      }`}
                    >
                      {tr(payModeLabel(m))}
                    </button>
                  ))}
                </div>
                <input
                  type="text"
                  value={payNote}
                  onChange={(e) => setPayNote(e.target.value)}
                  placeholder={tr('Note (Optional)')}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs dark:border-slate-700 dark:bg-slate-800"
                />
                <button
                  type="submit"
                  className="w-full rounded-2xl bg-emerald-600 py-3 text-sm font-bold text-white hover:bg-emerald-700"
                >
                  {tr('Save payment')}
                </button>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Customer Ledger Modal */}
      <AnimatePresence>
        {ledger && (
          <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-sm p-0 sm:p-4">
            <motion.div
              initial={{ opacity: 0, y: 36 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 36 }}
              role="dialog"
              aria-label={tr('{0}: khata', ledger.c.name)}
              className="w-full max-w-lg rounded-t-3xl sm:rounded-3xl bg-white p-4 sm:p-5 shadow-2xl dark:bg-slate-900 border border-slate-200 dark:border-slate-800 max-h-[88vh] flex flex-col gap-3"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="break-words text-base font-bold">{tr('{0}: khata', ledger.c.name)}</h3>
                  <p className="text-xs text-slate-500">
                    {ledger.balance < 0
                      ? tr('Advance with you: {0}', formatINR(-ledger.balance))
                      : tr('To pay now: {0}', formatINR(ledger.balance))}
                  </p>
                </div>
                <button
                  type="button"
                  aria-label={tr('Close')}
                  onClick={() => setLedgerId(null)}
                  className="shrink-0 rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              <KhataTotals account={ledger.account} balance={ledger.balance} />

              <div className="flex-1 overflow-y-auto space-y-2">
                {ledger.account.entries.length === 0 ? (
                  <p className="py-8 text-center text-xs text-slate-500">{tr('Nothing here yet.')}</p>
                ) : (
                  ledger.account.entries.map((e) => <KhataEntry key={e.id} entry={e} onViewBill={setSelectedBill} />)
                )}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <InvoiceModal bill={selectedBill} shop={shop} onClose={() => setSelectedBill(null)} />
    </div>
  );
}
