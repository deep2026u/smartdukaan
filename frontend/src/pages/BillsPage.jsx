import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import {
  ReceiptText,
  RefreshCw,
  CheckCircle2,
  Clock,
  IndianRupee,
  FileText,
  MessageCircle,
  Eye,
  CalendarDays,
  Printer,
  Search,
  X,
} from 'lucide-react';
import {
  countPending,
  db,
  dedupeCustomersAndBills,
  loadCashEntries,
  pullLatestFromCloud,
  returnBillItems,
  returnOrCancelBill,
  syncPendingBillsToServer,
  uploadNow,
} from '../services/db';
import { customerName, buildWhatsAppBillUrl, formatDateTime, formatINR, localDay, round2 } from '../utils/formatters';
import { setIsSyncing, setPendingSyncCount, showToast } from '../store/uiSlice';
import { useAutoRefresh } from '../utils/useAutoRefresh';
import InvoiceModal from '../components/pos/InvoiceModal';
import ReturnItemsModal from '../components/pos/ReturnItemsModal';
import Pagination from '../components/common/Pagination';
import { billCounter, counterOf, isOwnerUser, paymentsAtCounter, udhaarCustomerIds, visibleBills } from '../utils/access';
import { billProfit, indexProducts, itemProfit } from '../utils/billMath';
import { isUdhaarPayment, paidOnBill, payModeLabel, udhaarGiven } from '../utils/cash';
import { tr, useLang } from '../utils/i18n';

const BILLS_PER_PAGE = 10;

export default function BillsPage() {
  useLang();
  const dispatch = useDispatch();
  const [searchParams] = useSearchParams();
  const { isOnline, isSyncing } = useSelector((s) => s.ui);
  const { shop, user } = useSelector((s) => s.auth);

  const isOwner = isOwnerUser(user);
  const myCounter = counterOf(user);
  const showUdhaar = isOwner || Boolean(user?.permissions?.canManageUdhaar);

  const [allBills, setAllBills] = useState([]);
  const bills = useMemo(() => visibleBills(allBills, user), [allBills, user]);
  const [products, setProducts] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [udhaarTxns, setUdhaarTxns] = useState([]);
  const [cashEntries, setCashEntries] = useState([]);
  const [filter, setFilter] = useState(() => {
    const t = searchParams.get('tab');
    return t === 'daily' || t === 'pending' || t === 'synced' ? t : 'all';
  });

  useEffect(() => {
    const t = searchParams.get('tab');
    if (t === 'daily' || t === 'pending' || t === 'synced' || t === 'all') {
      setFilter(t);
    }
  }, [searchParams]);
  const [counterFilter, setCounterFilter] = useState('all'); // staff have no choice: always their own
  const [payFilter, setPayFilter] = useState(() => {
    const way = searchParams.get('pay');
    return ['cash', 'upi', 'card', 'udhaar'].includes(way) ? way : 'all';
  });
  const [dateFilter, setDateFilter] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [selectedBill, setSelectedBill] = useState(null);
  const [returningBill, setReturningBill] = useState(null);
  const [reportMode, setReportMode] = useState('day'); // 'day' | 'month'
  const [reportDate, setReportDate] = useState(() => localDay(new Date()));
  const [reportMonth, setReportMonth] = useState(() => localDay(new Date()).slice(0, 7));

  async function loadBills(shouldPull = false) {
    if (shouldPull && navigator.onLine && localStorage.getItem('sd_token')) {
      await pullLatestFromCloud().catch(() => {});
    }
    if (isOwner) setCashEntries(await loadCashEntries({ online: shouldPull }));
    await dedupeCustomersAndBills();
    const [all, prods, custs, txns] = await Promise.all([
      db.bills.orderBy('createdAt').reverse().toArray(),
      db.products.toArray(),
      db.customers.toArray(),
      db.udhaarTransactions.toArray(),
    ]);
    setAllBills(all);
    setProducts(prods);
    setCustomers(custs);
    setUdhaarTxns(txns);
    dispatch(setPendingSyncCount(await countPending()));
  }

  useEffect(() => {
    // Show the bills on this device at once; the network can take its time
    loadBills().then(() => loadBills(true));
  }, []);
  // Udhaar collected or bills made on another counter appear without reloading the page
  useAutoRefresh(() => loadBills(true));

  const stats = useMemo(() => {
    const scoped = bills.filter((b) => {
      if (counterFilter === 'all') return true;
      return billCounter(b) === counterFilter;
    });
    const activeBills = scoped.filter(
      (b) => b.status !== 'returned' && b.status !== 'cancelled'
    );
    const totalSales = activeBills.reduce((sum, b) => sum + (b.grandTotal || 0), 0);
    const gstTotal = activeBills.reduce((sum, b) => sum + (b.gstTotal || 0), 0);

    // Udhaar of one counter: the customers who took it there, and the payments taken there
    const counter = isOwner ? counterFilter : myCounter;
    const customerIds = counter === 'all' ? null : udhaarCustomerIds(counter, customers, activeBills, udhaarTxns);
    const paymentTxns = customerIds
      ? paymentsAtCounter(counter, udhaarTxns, customerIds)
      : udhaarTxns.filter(isUdhaarPayment);
    const udhaarCashCollected = paymentTxns
      .filter((t) => String(t.mode || '').toLowerCase() === 'cash')
      .reduce((s, t) => s + Number(t.amount || 0), 0);
    const udhaarUpiCollected = paymentTxns
      .filter((t) => String(t.mode || '').toLowerCase() === 'upi')
      .reduce((s, t) => s + Number(t.amount || 0), 0);
    const udhaarOtherCollected = paymentTxns
      .filter((t) => {
        const m = String(t.mode || '').toLowerCase();
        return m !== 'cash' && m !== 'upi';
      })
      .reduce((s, t) => s + Number(t.amount || 0), 0);

    // Udhaar collected on today (or on dateFilter if owner picked a specific day)
    const todayIso = localDay(new Date());
    const targetDayIso = dateFilter || todayIso;
    const udhaarCollectedTargetDay = paymentTxns
      .filter((t) => localDay(t.createdAt) === targetDayIso)
      .reduce((s, t) => s + Number(t.amount || 0), 0);

    const udhaarBilledTotal = activeBills.reduce((sum, b) => sum + udhaarGiven(b), 0);

    // Actual remaining Udhaar balance from customers (scoped to counter when filtered)
    const relevantCustomers = customerIds ? customers.filter((c) => customerIds.has(String(c.id))) : customers;

    const pendingUdhaarDue = Math.max(
      0,
      Math.round(
        relevantCustomers.reduce((s, c) => s + Math.max(0, Number(c.udhaarBalance || 0)), 0) * 100
      ) / 100
    );
    const pendingUdhaarCount = relevantCustomers.filter(
      (c) => Number(c.udhaarBalance || 0) > 0
    ).length;

    // Only recorded payments count. Guessing the rest from balances showed money nobody had paid.
    const udhaarCollectedTotal = round2(
      udhaarCashCollected + udhaarUpiCollected + udhaarOtherCollected
    );
    const cashTotal =
      activeBills.reduce((sum, b) => sum + paidOnBill(b, 'cash'), 0) + udhaarCashCollected;
    const upiTotal =
      activeBills.reduce((sum, b) => sum + paidOnBill(b, 'upi'), 0) + udhaarUpiCollected;
    const pendingCount = scoped.filter((b) => b.syncStatus === 'pending').length;

    return {
      totalSales,
      gstTotal: Math.round(gstTotal * 100) / 100,
      totalCount: activeBills.length,
      cashTotal,
      upiTotal,
      udhaarCashCollected,
      udhaarUpiCollected,
      udhaarTotal: pendingUdhaarDue,
      udhaarCount: pendingUdhaarCount,
      udhaarBilledTotal,
      udhaarCollectedTotal,
      udhaarCollectedTargetDay,
      targetDayIso,
      isCustomDay: Boolean(dateFilter),
      pendingCount,
    };
  }, [bills, counterFilter, customers, udhaarTxns, dateFilter, isOwner, myCounter]);

  const customerBalanceByPhone = useMemo(() => {
    const map = new Map();
    for (const c of customers) {
      const p = String(c.phone || '').replace(/\D/g, '').slice(-10);
      if (p) map.set(p, Number(c.udhaarBalance || 0));
    }
    return map;
  }, [customers]);

  async function handleReturnBill(bill) {
    if (!isOwner && user?.permissions?.canBill === false) {
      dispatch(showToast({ message: tr('Billing is turned off for your login.'), type: 'error' }));
      return;
    }
    const question = tr('Return bill {0} for {1}? Stock goes back and any Udhaar on it is removed. This cannot be undone.', bill.invoiceNumber, formatINR(bill.grandTotal));
    if (!window.confirm(question)) return;
    const updated = await returnOrCancelBill(bill.id, 'returned', 'Customer return');
    if (!updated) return;
    setSelectedBill(updated);
    const problem = await uploadNow();
    await loadBills();
    dispatch(
      showToast(
        problem
          ? { message: problem, type: 'error' }
          : {
              message: tr('Bill {0} returned. The stock is back.', bill.invoiceNumber),
              type: 'info',
            }
      )
    );
  }

  async function handleReturnItems(lines) {
    if (!isOwner && user?.permissions?.canBill === false) {
      dispatch(showToast({ message: tr('Billing is turned off for your login.'), type: 'error' }));
      return;
    }
    const done = await returnBillItems(returningBill.id, lines);
    setReturningBill(null);
    if (!done) {
      dispatch(showToast({ message: tr('Nothing was returned. Please open the bill again.'), type: 'error' }));
      await loadBills();
      return;
    }
    setSelectedBill(done.bill);
    const problem = await uploadNow();
    await loadBills();
    const { udhaar, cash, upi, card } = done.back;
    const parts = [
      udhaar > 0 && tr('{0} taken off Udhaar', formatINR(udhaar)),
      cash > 0 && tr('give back {0} in cash', formatINR(cash)),
      upi > 0 && tr('give back {0} by UPI', formatINR(upi)),
      card > 0 && tr('give back {0} on card', formatINR(card)),
    ].filter(Boolean);
    dispatch(
      showToast(
        problem
          ? { message: problem, type: 'error' }
          : { message: `${tr('Items returned.')} ${parts.join(', ')}`, type: 'success' }
      )
    );
  }

  const counters = useMemo(() => {
    const s = new Set(bills.map(billCounter));
    return Array.from(s).sort();
  }, [bills]);

  const filteredBills = useMemo(() => {
    const q = search.trim().toLowerCase();
    return bills.filter((b) => {
      if (filter !== 'all' && filter !== 'daily' && b.syncStatus !== filter) return false;
      if (counterFilter !== 'all' && billCounter(b) !== counterFilter) return false;
      if (payFilter !== 'all' && paidOnBill(b, payFilter) <= 0) return false;
      if (dateFilter && localDay(b.createdAt) !== dateFilter) return false;
      if (q) {
        const inv = (b.invoiceNumber || '').toLowerCase();
        const cname = (b.customer?.name || '').toLowerCase();
        const cphone = (b.customer?.phone || '').toLowerCase();
        if (!inv.includes(q) && !cname.includes(q) && !cphone.includes(q)) return false;
      }
      return true;
    });
  }, [bills, filter, counterFilter, payFilter, dateFilter, search]);

  useEffect(() => {
    setPage(1);
  }, [filter, counterFilter, payFilter, dateFilter, search]);

  const paginatedBills = useMemo(() => {
    const totalPages = Math.max(1, Math.ceil(filteredBills.length / BILLS_PER_PAGE));
    const safePage = Math.min(page, totalPages);
    return filteredBills.slice((safePage - 1) * BILLS_PER_PAGE, safePage * BILLS_PER_PAGE);
  }, [filteredBills, page]);

  const dailyHistory = useMemo(() => {
    const productMap = indexProducts(products);
    const dayMap = new Map();
    for (const bill of bills) {
      if (bill.status === 'returned' || bill.status === 'cancelled') continue;
      if (counterFilter !== 'all' && billCounter(bill) !== counterFilter) continue;
      const iso = localDay(bill.createdAt);
      if (!iso) continue;
      const entry = dayMap.get(iso) || { date: iso, bills: 0, sales: 0, grossProfit: 0, expenses: 0 };
      entry.bills += 1;
      entry.sales += Number(bill.grandTotal || 0);
      entry.grossProfit += billProfit(bill, productMap);
      dayMap.set(iso, entry);
    }
    for (const ce of cashEntries) {
      if (ce.type !== 'out') continue;
      if (counterFilter !== 'all' && (ce.counterCode || 'OWNER') !== counterFilter) continue;
      const iso = localDay(ce.entryDate || ce.createdAt);
      if (!iso) continue;
      const entry = dayMap.get(iso) || { date: iso, bills: 0, sales: 0, grossProfit: 0, expenses: 0 };
      entry.expenses += Number(ce.amount || 0);
      dayMap.set(iso, entry);
    }
    return Array.from(dayMap.values())
      .sort((a, b) => b.date.localeCompare(a.date))
      .map((d) => ({
        ...d,
        sales: Math.round(d.sales * 100) / 100,
        grossProfit: Math.round(d.grossProfit * 100) / 100,
        expenses: Math.round(d.expenses * 100) / 100,
        netProfit: Math.round((d.grossProfit - d.expenses) * 100) / 100,
      }));
  }, [bills, products, cashEntries, counterFilter]);

  const periodReport = useMemo(() => {
    const productMap = indexProducts(products);
    const targetPrefix = reportMode === 'day' ? reportDate : reportMonth;
    const matchedBills = bills.filter((b) => {
      if (b.status === 'returned' || b.status === 'cancelled') return false;
      if (counterFilter !== 'all' && billCounter(b) !== counterFilter) return false;
      return localDay(b.createdAt).slice(0, targetPrefix.length) === targetPrefix;
    });

    let totalSales = 0;
    let cashSales = 0;
    let upiSales = 0;
    let udhaarSales = 0;
    let grossProfit = 0;
    let totalUnits = 0;
    const prodAgg = new Map();

    for (const b of matchedBills) {
      totalSales += Number(b.grandTotal || 0);
      cashSales += paidOnBill(b, 'cash');
      upiSales += paidOnBill(b, 'upi');
      udhaarSales += paidOnBill(b, 'udhaar');
      grossProfit += billProfit(b, productMap);
      for (const item of b.items || []) {
        const profit = itemProfit(b, item, productMap);
        totalUnits += item.isLoose ? 1 : Number(item.qty || 1);

        const prev = prodAgg.get(item.name) || {
          name: item.name,
          qty: 0,
          grams: 0,
          isLoose: Boolean(item.isLoose),
          unit: item.unit || 'pcs',
          sales: 0,
          profit: 0,
        };
        if (item.isLoose) prev.grams += Number(item.weightGrams || 0);
        else prev.qty += Number(item.qty || 1);
        prev.sales += Number(item.lineTotal || 0);
        prev.profit += profit;
        prodAgg.set(item.name, prev);
      }
    }

    const expenses = cashEntries
      .filter((ce) => {
        if (ce.type !== 'out') return false;
        if (counterFilter !== 'all' && (ce.counterCode || 'OWNER') !== counterFilter) return false;
        return localDay(ce.entryDate || ce.createdAt).slice(0, targetPrefix.length) === targetPrefix;
      })
      .reduce((s, ce) => s + Number(ce.amount || 0), 0);

    const periodLabel =
      reportMode === 'day'
        ? new Date(`${reportDate}T00:00:00`).toLocaleDateString('en-IN', {
            day: '2-digit',
            month: 'short',
            year: 'numeric',
          })
        : new Date(`${reportMonth}-01T00:00:00`).toLocaleDateString('en-IN', {
            month: 'long',
            year: 'numeric',
          });

    const productRows = Array.from(prodAgg.values())
      .sort((a, b) => b.sales - a.sales)
      .map((r) => ({
        ...r,
        qtyLabel: r.isLoose
          ? r.grams >= 1000
            ? `${(r.grams / 1000).toFixed(2)} kg`
            : `${r.grams} g`
          : `${r.qty} ${r.unit}`,
        sales: Math.round(r.sales * 100) / 100,
        profit: Math.round(r.profit * 100) / 100,
      }));

    const cleanGross = Math.round(grossProfit * 100) / 100;
    const cleanExp = Math.round(expenses * 100) / 100;
    return {
      periodLabel,
      billCount: matchedBills.length,
      totalUnits,
      totalSales: Math.round(totalSales * 100) / 100,
      cashSales: Math.round(cashSales * 100) / 100,
      upiSales: Math.round(upiSales * 100) / 100,
      udhaarSales: Math.round(udhaarSales * 100) / 100,
      grossProfit: cleanGross,
      expenses: cleanExp,
      netProfit: Math.round((cleanGross - cleanExp) * 100) / 100,
      productRows,
    };
  }, [bills, products, cashEntries, counterFilter, reportMode, reportDate, reportMonth]);

  function buildPeriodWhatsAppUrl() {
    const lines = [
      `*${shop?.name || 'SmartDukaan Store'} — ${reportMode === 'day' ? 'Daily' : 'Monthly'} Sales ${isOwner ? '& Profit ' : ''}Report*`,
      shop?.gstin ? `GSTIN: ${shop.gstin}` : null,
      `Period: *${periodReport.periodLabel}*`,
      !isOwner ? `Counter: ${myCounter}` : counterFilter !== 'all' ? `Counter: ${counterFilter}` : 'All Counters',
      `--------------------------------`,
      `Total Bills: *${periodReport.billCount}*`,
      `Products Sold: *${periodReport.totalUnits}*`,
      `Total Sales: *${formatINR(periodReport.totalSales)}*`,
      `Cash: ${formatINR(periodReport.cashSales)} | UPI: ${formatINR(periodReport.upiSales)} | Udhaar: ${formatINR(periodReport.udhaarSales)}`,
      isOwner ? `Est. Gross Profit: *${formatINR(periodReport.grossProfit)}*` : null,
      isOwner && periodReport.expenses > 0 ? `Shop Expenses: -${formatINR(periodReport.expenses)}` : null,
      isOwner ? `*Net Profit: ${formatINR(periodReport.netProfit)}*` : null,
      periodReport.productRows.length > 0 ? `--------------------------------` : null,
      ...periodReport.productRows
        .slice(0, 12)
        .map((p) => `• ${p.name} (${p.qtyLabel}) — ${formatINR(p.sales)}${isOwner ? ` | Profit: ${formatINR(p.profit)}` : ''}`),
    ]
      .filter(Boolean)
      .join('\n');
    return `https://wa.me/?text=${encodeURIComponent(lines)}`;
  }

  function handlePrintPeriodPdf() {
    const w = window.open('', '_blank', 'width=820,height=900');
    if (!w) return;
    const rowsHtml = periodReport.productRows
      .map(
        (p) => `<tr>
          <td style="padding:6px 8px;border-bottom:1px solid #e2e8f0">${p.name}</td>
          <td style="padding:6px 8px;border-bottom:1px solid #e2e8f0">${p.qtyLabel}</td>
          <td style="padding:6px 8px;border-bottom:1px solid #e2e8f0;text-align:right">${formatINR(p.sales)}</td>
          ${isOwner ? `<td style="padding:6px 8px;border-bottom:1px solid #e2e8f0;text-align:right;color:#059669;font-weight:700">${formatINR(p.profit)}</td>` : ''}
        </tr>`
      )
      .join('');
    w.document.write(`<!doctype html><html><head><title>${shop?.name || 'SmartDukaan'} Report</title></head>
      <body style="font-family:system-ui,sans-serif;padding:24px;color:#0f172a">
        <h2 style="margin:0">${shop?.name || 'SmartDukaan Store'}</h2>
        <p style="margin:4px 0 12px;color:#64748b;font-size:13px">${shop?.address || ''} ${shop?.gstin ? `• GSTIN: ${shop.gstin}` : ''}</p>
        <h3 style="margin:0 0 8px">${reportMode === 'day' ? 'Daily' : 'Monthly'} Sales ${isOwner ? '& Profit ' : ''}Report — ${periodReport.periodLabel}${isOwner ? '' : ` (Counter ${myCounter})`}</h3>
        <div style="display:flex;gap:12px;flex-wrap:wrap;margin:12px 0 18px">
          <div style="border:1px solid #e2e8f0;border-radius:10px;padding:10px 14px"><small>Total Bills</small><br/><strong>${periodReport.billCount}</strong></div>
          <div style="border:1px solid #e2e8f0;border-radius:10px;padding:10px 14px"><small>Products Sold</small><br/><strong>${periodReport.totalUnits}</strong></div>
          <div style="border:1px solid #e2e8f0;border-radius:10px;padding:10px 14px"><small>Total Sales</small><br/><strong>${formatINR(periodReport.totalSales)}</strong></div>
          ${isOwner ? `<div style="border:1px solid #e2e8f0;border-radius:10px;padding:10px 14px"><small>Est. Profit</small><br/><strong style="color:#0d9488">${formatINR(periodReport.grossProfit)}</strong></div>
          <div style="border:1px solid #e2e8f0;border-radius:10px;padding:10px 14px"><small>Expenses</small><br/><strong style="color:#dc2626">-${formatINR(periodReport.expenses)}</strong></div>
          <div style="border:1px solid #0d9488;border-radius:10px;padding:10px 14px"><small>Net Profit</small><br/><strong style="color:#059669">${formatINR(periodReport.netProfit)}</strong></div>` : ''}
        </div>
        <table style="width:100%;border-collapse:collapse;font-size:13px">
          <thead><tr style="background:#f8fafc;text-align:left">
            <th style="padding:8px">Product</th><th style="padding:8px">Qty Sold</th><th style="padding:8px;text-align:right">Sales (₹)</th>${isOwner ? '<th style="padding:8px;text-align:right">Est. Profit (₹)</th>' : ''}
          </tr></thead>
          <tbody>${rowsHtml || '<tr><td colspan="4" style="padding:16px;text-align:center;color:#94a3b8">No items sold in this period</td></tr>'}</tbody>
        </table>
      </body></html>`);
    w.document.close();
    w.focus();
    w.print();
  }

  async function handleSyncNow() {
    if (!isOnline) {
      dispatch(showToast({ message: tr('No internet right now.'), type: 'info' }));
      return;
    }
    dispatch(setIsSyncing(true));
    try {
      const res = await syncPendingBillsToServer();
      await pullLatestFromCloud().catch(() => {});
      await loadBills(false);
      dispatch(
        showToast({
          message:
            res.syncedCount > 0
              ? tr('{0} bill(s) uploaded', res.syncedCount)
              : tr('Everything is up to date'),
          type: 'success',
        })
      );
    } finally {
      dispatch(setIsSyncing(false));
    }
  }

  return (
    <div className="p-4 sm:p-6 max-w-6xl mx-auto space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
            <ReceiptText className="h-6 w-6 text-teal-600" />
            {tr('Bills')}
          </h1>
          <p className="text-xs sm:text-sm text-slate-500">
            {isOwner
              ? tr('All your bills, and what you sold each day')
              : tr('Only the bills of your counter ({0})', myCounter)}
          </p>
        </div>

        <button
          type="button"
          onClick={handleSyncNow}
          disabled={isSyncing}
          className="flex items-center justify-center gap-2 rounded-2xl bg-teal-600 px-4 py-2.5 text-xs font-bold text-white shadow-md hover:bg-teal-700 disabled:opacity-50"
        >
          <RefreshCw className={`h-4 w-4 ${isSyncing ? 'animate-spin' : ''}`} />
          {tr('Upload now ({0})', stats.pendingCount)}
        </button>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs font-semibold text-slate-500 flex items-center gap-1">
            <IndianRupee className="h-3.5 w-3.5 text-teal-600" />
            {tr('Total Sales')}
          </p>
          <p className="mt-1 text-xl font-extrabold text-slate-900 dark:text-white">
            {formatINR(stats.totalSales)}
          </p>
          <p className="mt-0.5 text-xs font-medium text-slate-400">
            {tr('GST in this: {0}', formatINR(stats.gstTotal))}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs font-semibold text-slate-500 flex items-center gap-1">
            <FileText className="h-3.5 w-3.5 text-slate-500" />
            {tr('Number of bills')}
          </p>
          <p className="mt-1 text-xl font-extrabold text-slate-900 dark:text-white">
            {stats.totalCount}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs font-semibold text-slate-500">{tr('Cash / UPI received')}</p>
          <p className="mt-1 text-sm font-extrabold text-slate-900 dark:text-white">
            {formatINR(stats.cashTotal)} <span className="text-slate-400">/</span>{' '}
            <span className="text-teal-600">{formatINR(stats.upiTotal)}</span>
          </p>
          {showUdhaar && stats.udhaarCashCollected > 0 && (
            <p className="mt-0.5 text-xs font-medium text-emerald-600">
              {tr('with {0} Udhaar paid in cash', formatINR(stats.udhaarCashCollected))}
            </p>
          )}
          {showUdhaar && stats.udhaarUpiCollected > 0 && (
            <p className="mt-0.5 text-xs font-medium text-teal-600">
              {tr('with {0} Udhaar paid by UPI', formatINR(stats.udhaarUpiCollected))}
            </p>
          )}
        </div>
        {showUdhaar && (
        <>
        <div
          className={`rounded-2xl border p-4 ${
            stats.udhaarTotal > 0
              ? 'border-amber-200 bg-amber-50/50 dark:border-amber-900/50 dark:bg-amber-950/20'
              : 'border-emerald-200 bg-emerald-50/50 dark:border-emerald-900/50 dark:bg-emerald-950/20'
          }`}
        >
          <p
            className={`text-xs font-semibold ${
              stats.udhaarTotal > 0
                ? 'text-amber-700 dark:text-amber-300'
                : 'text-emerald-700 dark:text-emerald-300'
            }`}
          >
            {tr('Udhaar to collect ({0})', stats.udhaarCount)}
          </p>
          <p
            className={`mt-1 text-xl font-extrabold ${
              stats.udhaarTotal > 0
                ? 'text-amber-600 dark:text-amber-400'
                : 'text-emerald-600 dark:text-emerald-400'
            }`}
          >
            {formatINR(stats.udhaarTotal)}
          </p>
          {isOwner && stats.udhaarBilledTotal > 0 && (
            <p className="mt-0.5 text-xs font-medium text-slate-500">
              {tr('Given: {0} • Paid: {1}', formatINR(stats.udhaarBilledTotal), formatINR(stats.udhaarCollectedTotal))}
            </p>
          )}
        </div>
        <div className="col-span-2 sm:col-span-1 rounded-2xl border border-emerald-200 bg-emerald-50/50 p-4 dark:border-emerald-900/50 dark:bg-emerald-950/20">
          <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">
            {stats.isCustomDay
              ? tr('Udhaar Collected ({0})', new Date(stats.targetDayIso + 'T00:00:00').toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }))
              : tr('Udhaar Collected Today')}
          </p>
          <p className="mt-1 text-xl font-extrabold text-emerald-600 dark:text-emerald-400">
            {formatINR(stats.udhaarCollectedTargetDay)}
          </p>
          <p className="mt-0.5 text-xs font-medium text-slate-500">
            {tr('Collected till now: {0}', formatINR(stats.udhaarCollectedTotal))}
          </p>
        </div>
        </>
        )}
      </div>

      {/* Filter Tabs & Counter Filter */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 flex-wrap">
          {[
            { id: 'all', label: tr('All ({0})', bills.length) },
            { id: 'pending', label: tr('Not uploaded yet ({0})', stats.pendingCount) },
            { id: 'synced', label: tr('Uploaded ({0})', bills.length - stats.pendingCount) },
            { id: 'daily', label: tr('Sales by day') },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`rounded-xl px-3.5 py-2 text-xs font-bold transition ${
                filter === tab.id
                  ? 'bg-slate-900 text-white dark:bg-teal-600'
                  : 'bg-white border border-slate-200 text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 flex-wrap w-full sm:w-auto">
          {filter !== 'daily' && (
            <>
              <div className="relative flex-1 sm:w-56">
                <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={tr('Bill number, name or mobile')}
                  className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-8 pr-8 text-xs font-medium text-slate-800 placeholder:text-slate-400 focus:border-teal-500 focus:outline-none dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100"
                />
                {search && (
                  <button
                    type="button"
                    onClick={() => setSearch('')}
                    className="absolute right-2.5 top-2 text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
              <div className="relative flex items-center">
                <input
                  type="date"
                  value={dateFilter}
                  onChange={(e) => setDateFilter(e.target.value)}
                  title={tr('Choose a date')}
                  className="rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-bold text-slate-700 focus:border-teal-500 focus:outline-none dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
                />
                {dateFilter && (
                  <button
                    type="button"
                    onClick={() => setDateFilter('')}
                    title={tr('Show all dates')}
                    className="ml-1 rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer dark:hover:bg-slate-800"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </>
          )}
          {filter !== 'daily' && (
            <select
              value={payFilter}
              onChange={(e) => setPayFilter(e.target.value)}
              aria-label={tr('How the customer paid')}
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
            >
              <option value="all">{tr('All payments')}</option>
              <option value="cash">{tr('Cash')}</option>
              <option value="upi">{tr('UPI / Online')}</option>
              <option value="card">{tr('Card')}</option>
              <option value="udhaar">{tr('Udhaar')}</option>
            </select>
          )}
          {isOwner && counters.length > 0 && (
            <select
              value={counterFilter}
              onChange={(e) => setCounterFilter(e.target.value)}
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
            >
              <option value="all">{tr('All counters')}</option>
              {counters.map((c) => (
                <option key={c} value={c}>
                  {tr('Counter {0}', c)}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      {/* Daily Sales & Profit History OR Bills List */}
      {filter === 'daily' ? (
        <div className="space-y-4">
          {/* Period Report Card (Whole Day / 1 Month + PDF & WhatsApp) */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900 space-y-4">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div className="flex items-center gap-2 flex-wrap">
                <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-1 dark:border-slate-700 dark:bg-slate-800">
                  <button
                    type="button"
                    onClick={() => setReportMode('day')}
                    className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                      reportMode === 'day'
                        ? 'bg-teal-600 text-white'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {tr('One day')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setReportMode('month')}
                    className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                      reportMode === 'month'
                        ? 'bg-teal-600 text-white'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {tr('One month')}
                  </button>
                </div>

                {reportMode === 'day' ? (
                  <input
                    type="date"
                    value={reportDate}
                    onChange={(e) => setReportDate(e.target.value)}
                    className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-bold dark:border-slate-700 dark:bg-slate-800"
                  />
                ) : (
                  <input
                    type="month"
                    value={reportMonth}
                    onChange={(e) => setReportMonth(e.target.value)}
                    className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-bold dark:border-slate-700 dark:bg-slate-800"
                  />
                )}
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={handlePrintPeriodPdf}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  <Printer className="h-3.5 w-3.5 text-teal-600" />
                  {tr('Print or save PDF')}
                </button>
                <a
                  href={buildPeriodWhatsAppUrl()}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-700"
                >
                  <MessageCircle className="h-3.5 w-3.5" />
                  {tr('Send on WhatsApp')}
                </a>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 text-xs">
              <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60">
                <p className="text-xs text-slate-500">{tr('Bills')}</p>
                <p className="text-base font-extrabold text-slate-900 dark:text-white">{periodReport.billCount}</p>
              </div>
              <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60">
                <p className="text-xs text-slate-500">{tr('Items sold')}</p>
                <p className="text-base font-extrabold text-slate-900 dark:text-white">{periodReport.totalUnits}</p>
              </div>
              <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60">
                <p className="text-xs text-slate-500">{tr('Total Sales')}</p>
                <p className="text-base font-extrabold text-slate-900 dark:text-white">{formatINR(periodReport.totalSales)}</p>
              </div>
              {isOwner && (
              <>
              <div className="rounded-xl bg-teal-50 p-3 dark:bg-teal-950/40">
                <p className="text-xs text-teal-700 dark:text-teal-300">{tr('Profit (estimate)')}</p>
                <p className="text-base font-extrabold text-teal-600">{formatINR(periodReport.grossProfit)}</p>
              </div>
              <div className="rounded-xl bg-rose-50 p-3 dark:bg-rose-950/40">
                <p className="text-xs text-rose-700 dark:text-rose-300">{tr('Expenses')}</p>
                <p className="text-base font-extrabold text-rose-600">-{formatINR(periodReport.expenses)}</p>
              </div>
              <div className="rounded-xl bg-emerald-50 p-3 dark:bg-emerald-950/40">
                <p className="text-xs text-emerald-700 dark:text-emerald-300">{tr('Profit after expenses')}</p>
                <p className="text-base font-extrabold text-emerald-600">{formatINR(periodReport.netProfit)}</p>
              </div>
              </>
              )}
            </div>

            {periodReport.productRows.length > 0 && (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-100 text-xs font-bold text-slate-400 dark:border-slate-800">
                      <th className="py-2 pr-3">{tr('Items sold ({0})', periodReport.periodLabel)}</th>
                      <th className="py-2 px-3">{tr('Quantity')}</th>
                      <th className="py-2 px-3">{tr('Total Sales')}</th>
                      {isOwner && <th className="py-2 pl-3 text-right">{tr('Profit (estimate)')}</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                    {periodReport.productRows.map((pr) => (
                      <tr key={pr.name}>
                        <td className="py-2 pr-3 font-bold text-slate-800 dark:text-slate-100">{pr.name}</td>
                        <td className="py-2 px-3 text-slate-500 font-semibold">{pr.qtyLabel}</td>
                        <td className="py-2 px-3 font-extrabold text-slate-900 dark:text-white">{formatINR(pr.sales)}</td>
                        {isOwner && (
                          <td className="py-2 pl-3 text-right font-bold text-emerald-600">{formatINR(pr.profit)}</td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between mb-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <CalendarDays className="h-4 w-4 text-teal-600" />
                {tr('Sales by day')}
              </h2>
              <p className="text-xs text-slate-400">{isOwner ? tr('Sales, profit and expenses for each day') : tr('Sales of your counter for each day')}</p>
            </div>
            <span className="text-xs font-bold text-slate-400">{tr('{0} days', dailyHistory.length)}</span>
          </div>
          {dailyHistory.length === 0 ? (
            <p className="text-xs text-slate-400 py-8 text-center">{tr('No sales yet.')}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-100 text-xs font-bold text-slate-400 dark:border-slate-800">
                    <th className="py-2 pr-3">{tr('Date')}</th>
                    <th className="py-2 px-3">{tr('Bills')}</th>
                    <th className="py-2 px-3">{tr('Sales')}</th>
                    {isOwner && (
                      <>
                        <th className="py-2 px-3">{tr('Profit (estimate)')}</th>
                        <th className="py-2 px-3">{tr('Expenses')}</th>
                        <th className="py-2 pl-3 text-right">{tr('Profit after expenses')}</th>
                      </>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                  {dailyHistory.map((d) => (
                    <tr key={d.date} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                      <td className="py-2.5 pr-3 font-bold text-slate-800 dark:text-slate-100 whitespace-nowrap">
                        {new Date(`${d.date}T00:00:00`).toLocaleDateString('en-IN', {
                          day: '2-digit',
                          month: 'short',
                          year: 'numeric',
                        })}
                      </td>
                      <td className="py-2.5 px-3 font-semibold text-slate-500">{d.bills}</td>
                      <td className="py-2.5 px-3 font-extrabold text-slate-900 dark:text-white">
                        {formatINR(d.sales)}
                      </td>
                      {isOwner && (
                      <>
                      <td className="py-2.5 px-3 font-bold text-teal-600">
                        {formatINR(d.grossProfit)}
                      </td>
                      <td className="py-2.5 px-3 font-semibold text-rose-600">
                        {d.expenses > 0 ? `-${formatINR(d.expenses)}` : '—'}
                      </td>
                      <td
                        className={`py-2.5 pl-3 text-right font-extrabold ${
                          d.netProfit >= 0 ? 'text-emerald-600' : 'text-rose-600'
                        }`}
                      >
                        {formatINR(d.netProfit)}
                      </td>
                      </>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
        </div>
      ) : (
      <div className="space-y-2.5">
        {filteredBills.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 py-12 text-center text-sm text-slate-400 dark:border-slate-800">
            {tr('No bills here.')}
          </div>
        ) : (
          paginatedBills.map((bill) => (
            <div
              key={bill.id}
              className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900"
            >
              <div className="space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-sm font-extrabold text-slate-900 dark:text-white font-mono">
                    {bill.invoiceNumber}
                  </span>
                  {isOwner && bill.priceAlert && (
                    <span className="rounded-md bg-rose-50 px-2 py-0.5 text-xs font-bold text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">
                      {tr('Sold below your price')}
                    </span>
                  )}
                  {bill.returns?.length > 0 && (
                    <span className="rounded-md bg-amber-50 px-2 py-0.5 text-xs font-bold text-amber-800 dark:bg-amber-950/50 dark:text-amber-300">
                      {tr('Some items returned')}
                    </span>
                  )}
                  <span className="rounded-md bg-teal-50 px-2 py-0.5 text-xs font-bold text-teal-700 dark:bg-teal-950/60 dark:text-teal-300">
                    {billCounter(bill)}
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-bold ${
                      bill.syncStatus === 'synced'
                        ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                        : 'bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300'
                    }`}
                  >
                    {bill.syncStatus === 'synced' ? (
                      <CheckCircle2 className="h-3 w-3" />
                    ) : (
                      <Clock className="h-3 w-3" />
                    )}
                    {bill.syncStatus === 'synced' ? tr('Uploaded') : tr('Not uploaded yet')}
                  </span>
                  {bill.payment?.mode === 'udhaar' && bill.status !== 'returned' && bill.status !== 'cancelled' ? (
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-bold ${
                        (() => {
                          const p = String(bill.customer?.phone || '').replace(/\D/g, '').slice(-10);
                          const bal = customerBalanceByPhone.get(p);
                          return p && bal !== undefined && bal <= 0
                            ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                            : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300';
                        })()
                      }`}
                    >
                      {(function () {
                        const p = String(bill.customer?.phone || '').replace(/\D/g, '').slice(-10);
                        const bal = customerBalanceByPhone.get(p);
                        return p && bal !== undefined && bal <= 0
                          ? tr('Udhaar Paid')
                          : tr('Udhaar not paid');
                      })()}
                    </span>
                  ) : (
                    <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-bold uppercase text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                      {tr(payModeLabel(bill.payment?.mode))}
                    </span>
                  )}
                  {(bill.status === 'returned' || bill.status === 'cancelled') && (
                    <span className="rounded-full bg-rose-100 px-2 py-0.5 text-xs font-bold uppercase text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">
                      {tr('Returned')}
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-500">
                  {tr('{0} • {1} items • {2}', customerName(bill) || tr('Walk-in customer'), bill.items?.length || 0, formatDateTime(bill.createdAt))}
                </p>
              </div>

              <div className="flex items-center justify-between sm:justify-end gap-3">
                <span className="text-lg font-extrabold text-teal-600 dark:text-teal-400">
                  {formatINR(bill.grandTotal)}
                </span>
                <div className="flex items-center gap-1.5">
                  <a
                    href={buildWhatsAppBillUrl(bill, shop)}
                    target="_blank"
                    rel="noreferrer"
                    className="rounded-xl bg-emerald-50 p-2 text-emerald-600 hover:bg-emerald-100 dark:bg-emerald-950/50 dark:text-emerald-300"
                    title={tr('Send on WhatsApp')}
                  >
                    <MessageCircle className="h-4 w-4" />
                  </a>
                  <button
                    type="button"
                    onClick={() => setSelectedBill(bill)}
                    className="flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    {tr('View')}
                  </button>
                </div>
              </div>
            </div>
          ))
        )}
        <Pagination
          page={page}
          totalItems={filteredBills.length}
          pageSize={BILLS_PER_PAGE}
          onPageChange={setPage}
        />
      </div>
      )}

      <InvoiceModal
        bill={selectedBill}
        shop={shop}
        onClose={() => setSelectedBill(null)}
        onReturnBill={handleReturnBill}
        onReturnItems={setReturningBill}
      />
      {returningBill && (
        <ReturnItemsModal
          bill={returningBill}
          onClose={() => setReturningBill(null)}
          onConfirm={handleReturnItems}
        />
      )}
    </div>
  );
}
