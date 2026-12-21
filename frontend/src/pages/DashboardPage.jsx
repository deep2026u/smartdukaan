import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useSelector } from 'react-redux';
import { motion } from 'framer-motion';
import {
  IndianRupee,
  Receipt,
  TrendingUp,
  AlertTriangle,
  Download,
  BookOpen,
  ArrowRight,
  Wallet,
  ShoppingCart,
  PackagePlus,
  Layers,
  Award,
  Monitor,
  Clock,
  RefreshCw,
  Plus,
  Trash2,
  X,
  CalendarDays,
} from 'lucide-react';
import { db, pullLatestFromCloud, syncPendingBillsToServer, dedupeCustomersAndBills } from '../services/db';
import { staffApi, cashApi } from '../services/api';
import { PRODUCT_CATEGORIES } from '../utils/demoData';
import { formatDateTime, formatINR } from '../utils/formatters';

export default function DashboardPage() {
  const user = useSelector((s) => s.auth.user);
  const [searchParams, setSearchParams] = useSearchParams();
  const isOwner = (user?.role || 'owner') === 'owner';
  const myCounter = String(user?.assignedCounter || 'C1').toUpperCase();

  const [bills, setBills] = useState([]);
  const [products, setProducts] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [udhaarTxns, setUdhaarTxns] = useState([]);
  const [cashEntries, setCashEntries] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem('sd_cash_entries') || '[]');
    } catch {
      return [];
    }
  });
  const [cashForm, setCashForm] = useState({ type: 'out', category: 'expense', amount: '', note: '' });
  const [cashModalOpen, setCashModalOpen] = useState(false);

  useEffect(() => {
    if (searchParams.get('openCash') === '1' && isOwner) {
      setCashModalOpen(true);
      searchParams.delete('openCash');
      setSearchParams(searchParams, { replace: true });
    }
  }, [searchParams, isOwner, setSearchParams]);
  const [savingCash, setSavingCash] = useState(false);
  const [staffCounters, setStaffCounters] = useState([]);
  const [selectedCounter, setSelectedCounter] = useState(() => (isOwner ? 'all' : myCounter));
  const [refreshing, setRefreshing] = useState(false);

  const effectiveCounter = isOwner ? selectedCounter : myCounter;

  async function loadDashboard() {
    setRefreshing(true);
    try {
      let staffRes = null;
      let cashRes = null;
      if (navigator.onLine && localStorage.getItem('sd_token')) {
        await syncPendingBillsToServer().catch(() => {});
        const [, sRes, cRes] = await Promise.all([
          pullLatestFromCloud().catch(() => {}),
          staffApi.list().catch(() => null),
          cashApi.list().catch(() => null),
        ]);
        staffRes = sRes;
        cashRes = cRes;
      }
      await dedupeCustomersAndBills();
      const [b, p, c, u] = await Promise.all([
        db.bills.toArray(),
        db.products.toArray(),
        db.customers.toArray(),
        db.udhaarTransactions.toArray(),
      ]);
      setBills(b);
      setProducts(p);
      setCustomers(c);
      setUdhaarTxns(u);
      if (cashRes?.data?.entries) {
        setCashEntries(cashRes.data.entries);
        localStorage.setItem('sd_cash_entries', JSON.stringify(cashRes.data.entries));
      }
      if (staffRes?.data?.staff) {
        const codes = staffRes.data.staff
          .map((s) => String(s.assignedCounter || '').trim().toUpperCase())
          .filter(Boolean);
        setStaffCounters(codes);
      }
    } finally {
      setRefreshing(false);
    }
  }

  async function handleAddCashEntry(e) {
    e.preventDefault();
    const num = Number(cashForm.amount);
    if (!num || num <= 0) return;
    setSavingCash(true);
    try {
      const payload = {
        type: cashForm.type,
        category: cashForm.type === 'opening' ? 'opening_float' : cashForm.type === 'in' ? 'other_in' : 'expense',
        amount: num,
        note: cashForm.note.trim(),
        counterCode: selectedCounter === 'all' ? 'OWNER' : selectedCounter,
      };
      let created = {
        _id: `cash-${Date.now()}`,
        ...payload,
        createdAt: new Date().toISOString(),
      };
      if (navigator.onLine && localStorage.getItem('sd_token')) {
        const { data } = await cashApi.create(payload);
        if (data?.entry) created = data.entry;
      }
      const next = [created, ...cashEntries];
      setCashEntries(next);
      localStorage.setItem('sd_cash_entries', JSON.stringify(next));
      setCashForm({ type: 'out', category: 'expense', amount: '', note: '' });
    } finally {
      setSavingCash(false);
    }
  }

  async function handleDeleteCashEntry(id) {
    if (navigator.onLine && localStorage.getItem('sd_token') && !String(id).startsWith('cash-')) {
      await cashApi.remove(id).catch(() => {});
    }
    const next = cashEntries.filter((c) => c._id !== id);
    setCashEntries(next);
    localStorage.setItem('sd_cash_entries', JSON.stringify(next));
  }

  useEffect(() => {
    loadDashboard();
  }, []);

  const counterList = useMemo(() => {
    const set = new Set(['OWNER', ...staffCounters]);
    for (const b of bills) {
      const code = b.counterCode || b.invoiceNumber?.split('-')[1];
      if (code) set.add(code);
    }
    return Array.from(set);
  }, [bills, staffCounters]);

  const counterBreakdown = useMemo(() => {
    const map = new Map();
    for (const code of counterList) {
      map.set(code, { code, bills: 0, sales: 0, cash: 0, upi: 0, cashIn: 0, cashOut: 0, netCash: 0 });
    }
    for (const b of bills) {
      if (b.status === 'returned' || b.status === 'cancelled') continue;
      const code = b.counterCode || b.invoiceNumber?.split('-')[1] || 'C1';
      const prev = map.get(code) || { code, bills: 0, sales: 0, cash: 0, upi: 0, cashIn: 0, cashOut: 0, netCash: 0 };
      prev.bills += 1;
      prev.sales += Number(b.grandTotal || 0);
      prev.cash += Number(b.payment?.cashAmount || 0);
      prev.upi += Number(b.payment?.upiAmount || 0);
      map.set(code, prev);
    }
    for (const ce of cashEntries) {
      const code = ce.counterCode || 'OWNER';
      const prev = map.get(code) || { code, bills: 0, sales: 0, cash: 0, upi: 0, cashIn: 0, cashOut: 0, netCash: 0 };
      if (ce.type === 'out') prev.cashOut += Number(ce.amount || 0);
      else prev.cashIn += Number(ce.amount || 0);
      map.set(code, prev);
    }
    return Array.from(map.values()).map((c) => ({
      ...c,
      netCash: Math.round((c.cash + c.cashIn - c.cashOut) * 100) / 100,
    }));
  }, [bills, counterList, cashEntries]);

  const analytics = useMemo(() => {
    const activeBills = bills.filter((b) => {
      if (b.status === 'returned' || b.status === 'cancelled') return false;
      if (effectiveCounter === 'all') return true;
      const code = b.counterCode || b.invoiceNumber?.split('-')[1] || 'C1';
      return code === effectiveCounter;
    });

    const todayStr = new Date().toISOString().slice(0, 10);
    const todayBills = activeBills.filter((b) => b.createdAt?.slice(0, 10) === todayStr);

    const todaySales = todayBills.reduce((s, b) => s + (b.grandTotal || 0), 0);
    const totalSales = activeBills.reduce((s, b) => s + (b.grandTotal || 0), 0);
    const totalGst = activeBills.reduce((s, b) => s + (b.gstTotal || 0), 0);

    const udhaarCashCollected =
      effectiveCounter === 'all'
        ? udhaarTxns
            .filter((t) => t.type === 'payment' && t.mode === 'cash')
            .reduce((s, t) => s + Number(t.amount || 0), 0)
        : 0;
    const udhaarUpiCollected =
      effectiveCounter === 'all'
        ? udhaarTxns
            .filter((t) => t.type === 'payment' && t.mode === 'upi')
            .reduce((s, t) => s + Number(t.amount || 0), 0)
        : 0;

    const cashTotal =
      activeBills.reduce((s, b) => s + (b.payment?.cashAmount || 0), 0) + udhaarCashCollected;
    const scopedCashEntries =
      effectiveCounter === 'all'
        ? cashEntries
        : cashEntries.filter((e) => (e.counterCode || 'OWNER') === effectiveCounter);
    const cashIn = isOwner
      ? scopedCashEntries
          .filter((e) => e.type === 'in' || e.type === 'opening')
          .reduce((s, e) => s + Number(e.amount || 0), 0)
      : 0;
    const cashOut = isOwner
      ? scopedCashEntries
          .filter((e) => e.type === 'out')
          .reduce((s, e) => s + Number(e.amount || 0), 0)
      : 0;
    const netCashInDrawer = Math.round((cashTotal + cashIn - cashOut) * 100) / 100;
    const upiTotal =
      activeBills.reduce((s, b) => s + (b.payment?.upiAmount || 0), 0) + udhaarUpiCollected;
    const cardTotal = activeBills.reduce((s, b) => s + (b.payment?.cardAmount || 0), 0);
    const udhaarBillTotal = activeBills.reduce((s, b) => s + (b.payment?.udhaarAmount || 0), 0);
    const totalUdhaarDue = customers.reduce(
      (s, c) => s + Math.max(0, Number(c.udhaarBalance || 0)),
      0
    );
    const pendingUdhaarCount = customers.filter(
      (c) => Number(c.udhaarBalance || 0) > 0
    ).length;

    const productMap = new Map();
    for (const p of products) {
      if (p.id) productMap.set(p.id, p);
      if (p._id) productMap.set(p._id, p);
    }
    let estProfit = 0;
    let missingCostCount = 0;
    const itemStats = new Map();
    const catRevenue = new Map();

    for (const bill of activeBills) {
      for (const item of bill.items || []) {
        const prod = productMap.get(item.productId);
        const hasRealCost = prod && Number(prod.purchasePrice) > 0;
        if (!hasRealCost) missingCostCount += 1;
        const unitCost = hasRealCost
          ? Number(prod.purchasePrice)
          : Number(item.sellingPrice || 0) * 0.85;
        const qtyEquivalent = item.isLoose ? (item.weightGrams || 0) / 1000 : item.qty || 0;
        estProfit += (item.lineTotal || 0) - unitCost * qtyEquivalent;

        const prev = itemStats.get(item.name) || { name: item.name, revenue: 0, count: 0 };
        prev.revenue += item.lineTotal || 0;
        prev.count += item.isLoose ? 1 : item.qty || 1;
        itemStats.set(item.name, prev);

        const catId = prod?.category || 'staples';
        catRevenue.set(catId, (catRevenue.get(catId) || 0) + (item.lineTotal || 0));
      }
    }

    const topProducts = Array.from(itemStats.values())
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 5);

    const categorySales = PRODUCT_CATEGORIES.filter((c) => c.id !== 'all')
      .map((c) => ({
        id: c.id,
        label: c.labelEn,
        revenue: Math.round(catRevenue.get(c.id) || 0),
      }))
      .sort((a, b) => b.revenue - a.revenue);
    const maxCatRev = Math.max(1, ...categorySales.map((c) => c.revenue));

    const lowStock = products.filter(
      (p) => Number(p.stock) <= Number(p.lowStockThreshold || 10)
    );

    const days = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const iso = d.toISOString().slice(0, 10);
      const daySales = activeBills
        .filter((b) => b.createdAt?.slice(0, 10) === iso)
        .reduce((s, b) => s + (b.grandTotal || 0), 0);
      days.push({
        label: d.toLocaleDateString('en-IN', { weekday: 'short' }),
        sales: Math.round(daySales),
      });
    }
    const maxDaySales = Math.max(1, ...days.map((d) => d.sales));
    const weekTotal = days.reduce((s, d) => s + d.sales, 0);
    const payDenominator = Math.max(1, cashTotal + upiTotal + cardTotal + udhaarBillTotal);

    const recentBills = [...activeBills]
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
      .slice(0, 5);

    // Day-by-day Sales & Profit History
    const dayMap = new Map();
    for (const bill of activeBills) {
      const iso = (bill.createdAt || '').slice(0, 10);
      if (!iso) continue;
      const entry = dayMap.get(iso) || {
        date: iso,
        bills: 0,
        sales: 0,
        grossProfit: 0,
        expenses: 0,
      };
      entry.bills += 1;
      entry.sales += Number(bill.grandTotal || 0);
      for (const item of bill.items || []) {
        const prod = productMap.get(item.productId);
        const unitCost =
          prod && Number(prod.purchasePrice) > 0
            ? Number(prod.purchasePrice)
            : Number(item.sellingPrice || 0) * 0.85;
        const qtyEq = item.isLoose ? Number(item.weightGrams || 0) / 1000 : Number(item.qty || 0);
        entry.grossProfit += Number(item.lineTotal || 0) - unitCost * qtyEq;
      }
      dayMap.set(iso, entry);
    }
    for (const ce of scopedCashEntries) {
      if (ce.type !== 'out') continue;
      const iso = (ce.entryDate || ce.createdAt || '').slice(0, 10);
      if (!iso) continue;
      const entry = dayMap.get(iso) || {
        date: iso,
        bills: 0,
        sales: 0,
        grossProfit: 0,
        expenses: 0,
      };
      entry.expenses += Number(ce.amount || 0);
      dayMap.set(iso, entry);
    }
    const dailyHistory = Array.from(dayMap.values())
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, 15)
      .map((d) => ({
        ...d,
        sales: Math.round(d.sales * 100) / 100,
        grossProfit: Math.max(0, Math.round(d.grossProfit * 100) / 100),
        expenses: Math.round(d.expenses * 100) / 100,
        netProfit: Math.round((Math.max(0, d.grossProfit) - d.expenses) * 100) / 100,
      }));

    return {
      todaySales,
      todayBillCount: todayBills.length,
      totalSales,
      totalBills: activeBills.length,
      totalGst,
      estProfit: Math.max(0, Math.round(estProfit)),
      missingCostCount,
      cashTotal,
      cashIn,
      cashOut,
      netCashInDrawer,
      upiTotal,
      cardTotal,
      udhaarBillTotal,
      payDenominator,
      totalUdhaarDue,
      pendingUdhaarCount,
      topProducts,
      categorySales,
      maxCatRev,
      lowStock,
      days,
      maxDaySales,
      weekTotal,
      recentBills,
      dailyHistory,
    };
  }, [bills, products, customers, udhaarTxns, cashEntries, effectiveCounter, isOwner]);

  function handleExportCsv() {
    const header = 'InvoiceNo,Counter,Date,Customer,PaymentMode,Subtotal,Discount,GST,GrandTotal,Status\n';
    const rows = bills
      .map((b) =>
        [
          b.invoiceNumber,
          b.counterCode || b.invoiceNumber?.split('-')[1] || 'C1',
          b.createdAt,
          `"${b.customer?.name || 'Walk-in'}"`,
          b.payment?.mode || '',
          b.subtotal,
          (b.itemDiscountTotal || 0) + (b.billDiscountAmount || 0),
          b.gstTotal || 0,
          b.grandTotal,
          b.status || 'completed',
        ].join(',')
      )
      .join('\n');
    const blob = new Blob([header + rows], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `smartdukaan-sales-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  // Build SVG polyline points for the 7-day sales area chart
  const chartW = 560;
  const chartH = 140;
  const padX = 24;
  const padY = 16;
  const points = analytics.days.map((d, idx) => {
    const x = padX + (idx * (chartW - padX * 2)) / 6;
    const y =
      analytics.weekTotal > 0
        ? chartH - padY - ((d.sales / analytics.maxDaySales) * (chartH - padY * 2))
        : chartH - padY;
    return { x, y, ...d };
  });
  const linePath = points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' ');
  const areaPath = `${linePath} L ${points[points.length - 1].x} ${chartH - padY} L ${points[0].x} ${chartH - padY} Z`;

  return (
    <div className="p-4 sm:p-6 max-w-6xl mx-auto space-y-5">
      {/* Executive Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white">
            Today&apos;s Store Overview
          </h1>
          <p className="text-xs sm:text-sm text-slate-500">
            Real-time sales, counter collections, profit &amp; inventory health
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {isOwner && (
            <button
              type="button"
              onClick={() => setCashModalOpen(true)}
              className="flex items-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs font-bold text-amber-800 shadow-xs hover:bg-amber-100 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300"
            >
              <Wallet className="h-3.5 w-3.5" />
              Cash &amp; Expenses
            </button>
          )}
          <button
            type="button"
            onClick={loadDashboard}
            disabled={refreshing}
            className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 shadow-xs hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            <RefreshCw className={`h-3.5 w-3.5 text-teal-600 ${refreshing ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 shadow-xs hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            <Download className="h-4 w-4 text-teal-600" />
            Export CSV
          </button>
          <Link
            to="/pos"
            className="flex items-center gap-1.5 rounded-xl bg-teal-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-teal-700 transition"
          >
            <ShoppingCart className="h-4 w-4" />
            New POS Bill
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      </div>

      {/* Counter Filter Strip (Only shown when shop has multiple counters) */}
      {isOwner ? (
        counterList.length > 1 && (
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
            <button
              type="button"
              onClick={() => setSelectedCounter('all')}
              className={`whitespace-nowrap rounded-xl px-3.5 py-1.5 text-xs font-bold transition cursor-pointer ${
                selectedCounter === 'all'
                  ? 'bg-slate-900 text-white shadow-xs dark:bg-teal-600'
                  : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300'
              }`}
            >
              All Counters ({bills.filter((b) => b.status !== 'returned' && b.status !== 'cancelled').length})
            </button>
            {counterList.map((code) => (
              <button
                key={code}
                type="button"
                onClick={() => setSelectedCounter(code)}
                className={`whitespace-nowrap rounded-xl px-3.5 py-1.5 text-xs font-bold transition cursor-pointer ${
                  selectedCounter === code
                    ? 'bg-teal-600 text-white shadow-xs'
                    : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300'
                }`}
              >
                {code === 'OWNER' ? 'Owner (Main)' : `Counter ${code}`}
              </button>
            ))}
          </div>
        )
      ) : (
        <div className="inline-flex items-center gap-2 rounded-xl bg-teal-50 border border-teal-200 px-3.5 py-1.5 text-xs font-bold text-teal-800 dark:bg-teal-950/40 dark:border-teal-900 dark:text-teal-300">
          <Monitor className="h-3.5 w-3.5" />
          Counter {myCounter} Summary
        </div>
      )}

      {/* Primary KPI Grid */}
      <motion.div
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5"
      >
        <div className="group rounded-2xl border border-slate-200/80 bg-white p-4.5 shadow-xs hover:shadow-md hover:border-emerald-300/80 transition-all dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-start justify-between">
            <div>
              <p className="text-xs font-semibold text-slate-500">
                {isOwner ? 'Total Sales' : "Today's Sales"}
              </p>
              <p className="mt-1.5 text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white">
                {formatINR(isOwner ? analytics.totalSales : analytics.todaySales)}
              </p>
            </div>
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-50 to-teal-100 text-emerald-600 ring-1 ring-emerald-200/60 dark:from-emerald-950/60 dark:to-teal-900/40 dark:ring-emerald-800/40">
              <IndianRupee className="h-5 w-5" />
            </div>
          </div>
          <p className="mt-2.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Today: <strong className="text-slate-700 dark:text-slate-200">{formatINR(analytics.todaySales)}</strong> ({analytics.todayBillCount}) • {analytics.totalBills} total
          </p>
        </div>

        {isOwner ? (
          <div className="group rounded-2xl border border-slate-200/80 bg-white p-4.5 shadow-xs hover:shadow-md hover:border-teal-300/80 transition-all dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-start justify-between">
              <div>
                <p className="text-xs font-semibold text-slate-500">Est. Gross Profit</p>
                <p className="mt-1.5 text-2xl font-extrabold tracking-tight text-emerald-600">
                  {formatINR(analytics.estProfit)}
                </p>
              </div>
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-teal-50 to-emerald-100 text-teal-600 ring-1 ring-teal-200/60 dark:from-teal-950/60 dark:to-emerald-900/40 dark:ring-teal-800/40">
                <TrendingUp className="h-5 w-5" />
              </div>
            </div>
            <p className="mt-2.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
              {analytics.missingCostCount > 0
                ? `Purchase cost missing on ${analytics.missingCostCount} item(s) (15% est.)`
                : 'Based on actual purchase price'}
            </p>
          </div>
        ) : (
          <div className="group rounded-2xl border border-slate-200/80 bg-white p-4.5 shadow-xs hover:shadow-md transition-all dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-start justify-between">
              <div>
                <p className="text-xs font-semibold text-slate-500">Cash Collected</p>
                <p className="mt-1.5 text-2xl font-extrabold tracking-tight text-emerald-600">
                  {formatINR(analytics.cashTotal)}
                </p>
              </div>
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-50 text-teal-600 dark:bg-teal-950/60">
                <Wallet className="h-5 w-5" />
              </div>
            </div>
            <p className="mt-2.5 text-[11px] font-medium text-slate-400">
              Counter {myCounter} cash sales
            </p>
          </div>
        )}

        {isOwner ? (
          <button
            type="button"
            onClick={() => setCashModalOpen(true)}
            className="text-left group rounded-2xl border border-slate-200/80 bg-white p-4.5 shadow-xs hover:shadow-md hover:border-indigo-300/80 transition-all cursor-pointer dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex items-start justify-between">
              <div>
                <p className="text-xs font-semibold text-slate-500">Net Cash in Drawer</p>
                <p className="mt-1.5 text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white">
                  {formatINR(analytics.netCashInDrawer)}
                </p>
              </div>
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-50 to-sky-100 text-indigo-600 ring-1 ring-indigo-200/60 dark:from-indigo-950/60 dark:to-sky-900/40 dark:ring-indigo-800/40">
                <Wallet className="h-5 w-5" />
              </div>
            </div>
            <p className="mt-2.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
              In {formatINR(analytics.cashIn)} + Cash {formatINR(analytics.cashTotal)} − Exp{' '}
              <strong className="text-rose-600">{formatINR(analytics.cashOut)}</strong>
            </p>
          </button>
        ) : (
          <div className="group rounded-2xl border border-slate-200/80 bg-white p-4.5 shadow-xs hover:shadow-md transition-all dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-start justify-between">
              <div>
                <p className="text-xs font-semibold text-slate-500">UPI Collections</p>
                <p className="mt-1.5 text-2xl font-extrabold tracking-tight text-teal-600">
                  {formatINR(analytics.upiTotal)}
                </p>
              </div>
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60">
                <Receipt className="h-5 w-5" />
              </div>
            </div>
            <p className="mt-2.5 text-[11px] font-medium text-slate-400">
              Counter {myCounter} UPI sales
            </p>
          </div>
        )}

        <Link
          to="/customers"
          className="group rounded-2xl border border-slate-200/80 bg-white p-4.5 shadow-xs hover:shadow-md hover:border-amber-400 transition-all dark:border-slate-800 dark:bg-slate-900"
        >
          <div className="flex items-start justify-between">
            <div>
              <p className="text-xs font-semibold text-slate-500">Pending Udhaar</p>
              <p className="mt-1.5 text-2xl font-extrabold tracking-tight text-amber-600">
                {formatINR(analytics.totalUdhaarDue)}
              </p>
            </div>
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-amber-50 to-orange-100 text-amber-600 ring-1 ring-amber-200/60 dark:from-amber-950/60 dark:to-orange-900/40 dark:ring-amber-800/40">
              <BookOpen className="h-5 w-5" />
            </div>
          </div>
          <p className="mt-2.5 text-[11px] font-bold text-teal-600">
            {analytics.pendingUdhaarCount} customer(s) • Open Khata →
          </p>
        </Link>
      </motion.div>

      {/* Sales Overview SVG Area Chart + Payment Mode Split */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between mb-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                Sales Overview (Last 7 Days)
              </h2>
              <p className="text-xs text-slate-400">
                7-Day Total: <strong className="text-teal-600">{formatINR(analytics.weekTotal)}</strong>
              </p>
            </div>
            <span className="rounded-lg bg-teal-50 px-2.5 py-1 text-[11px] font-bold text-teal-700 dark:bg-teal-950/50 dark:text-teal-300">
              {selectedCounter === 'all'
                ? 'All Counters'
                : selectedCounter === 'OWNER'
                  ? 'Owner (Main)'
                  : `Counter ${selectedCounter}`}
            </span>
          </div>

          <div className="w-full overflow-hidden">
            <svg viewBox={`0 0 ${chartW} ${chartH}`} className="w-full h-40">
              <defs>
                <linearGradient id="sdAreaGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#0D9F83" stopOpacity="0.28" />
                  <stop offset="100%" stopColor="#0D9F83" stopOpacity="0.02" />
                </linearGradient>
              </defs>
              {[0.25, 0.5, 0.75, 1].map((ratio) => {
                const y = padY + ratio * (chartH - padY * 2);
                return (
                  <line
                    key={ratio}
                    x1={padX}
                    y1={y}
                    x2={chartW - padX}
                    y2={y}
                    stroke="#e2e8f0"
                    strokeDasharray="3 3"
                    strokeWidth="1"
                  />
                );
              })}
              <path d={areaPath} fill="url(#sdAreaGrad)" />
              <path
                d={linePath}
                fill="none"
                stroke="#0d9488"
                strokeWidth="3"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              {points.map((p, idx) => (
                <g key={idx}>
                  <circle cx={p.x} cy={p.y} r="4.5" fill="#ffffff" stroke="#0d9488" strokeWidth="2.5" />
                  {p.sales > 0 && (
                    <text
                      x={p.x}
                      y={p.y - 10}
                      textAnchor="middle"
                      fontSize="10"
                      fontWeight="700"
                      fill="#0f766e"
                    >
                      {formatINR(p.sales)}
                    </text>
                  )}
                </g>
              ))}
            </svg>
            <div className="flex justify-between px-4 text-[11px] font-semibold text-slate-400">
              {analytics.days.map((d, idx) => (
                <span key={idx}>{d.label}</span>
              ))}
            </div>
          </div>
        </div>

        {/* Payment Mode Split */}
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs space-y-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Wallet className="h-4 w-4 text-teal-600" />
              Payment Mode Split
            </h2>
            {isOwner && (
              <button
                type="button"
                onClick={() => setCashModalOpen(true)}
                className="text-[11px] font-bold text-teal-600 hover:underline"
              >
                Manage Expenses →
              </button>
            )}
          </div>

          <div className="h-2.5 w-full rounded-full bg-slate-100 overflow-hidden flex dark:bg-slate-800">
            <div
              className="bg-emerald-500 h-full"
              style={{
                width: `${(Math.max(0, analytics.netCashInDrawer) / Math.max(1, Math.max(0, analytics.netCashInDrawer) + analytics.upiTotal + analytics.cardTotal + analytics.udhaarBillTotal)) * 100}%`,
              }}
            />
            <div
              className="bg-teal-600 h-full"
              style={{
                width: `${(analytics.upiTotal / Math.max(1, Math.max(0, analytics.netCashInDrawer) + analytics.upiTotal + analytics.cardTotal + analytics.udhaarBillTotal)) * 100}%`,
              }}
            />
            <div
              className="bg-indigo-500 h-full"
              style={{
                width: `${(analytics.cardTotal / Math.max(1, Math.max(0, analytics.netCashInDrawer) + analytics.upiTotal + analytics.cardTotal + analytics.udhaarBillTotal)) * 100}%`,
              }}
            />
            <div
              className="bg-amber-500 h-full"
              style={{
                width: `${(analytics.udhaarBillTotal / Math.max(1, Math.max(0, analytics.netCashInDrawer) + analytics.upiTotal + analytics.cardTotal + analytics.udhaarBillTotal)) * 100}%`,
              }}
            />
          </div>

          <div className="space-y-2.5 text-xs">
            <div className="flex items-center justify-between rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60">
              <span className="font-semibold text-slate-600 dark:text-slate-300 flex items-center gap-2">
                <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
                {isOwner ? 'Cash in Drawer' : 'Cash Collected'}
              </span>
              <span className="text-sm font-extrabold text-slate-900 dark:text-white">
                {formatINR(analytics.netCashInDrawer)}
              </span>
            </div>
            <div className="flex items-center justify-between rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60">
              <span className="font-semibold text-slate-600 dark:text-slate-300 flex items-center gap-2">
                <span className="h-2.5 w-2.5 rounded-full bg-teal-600" />
                UPI Collections
              </span>
              <span className="text-sm font-extrabold text-teal-600">
                {formatINR(analytics.upiTotal)}
              </span>
            </div>
            <div className="flex items-center justify-between rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60">
              <span className="font-semibold text-slate-600 dark:text-slate-300 flex items-center gap-2">
                <span className="h-2.5 w-2.5 rounded-full bg-indigo-500" />
                Card Payments
              </span>
              <span className="text-sm font-extrabold text-indigo-600">
                {formatINR(analytics.cardTotal)}
              </span>
            </div>
            <div className="flex items-center justify-between rounded-xl bg-amber-50/70 p-3 dark:bg-amber-950/30">
              <span className="font-semibold text-amber-800 dark:text-amber-300 flex items-center gap-2">
                <span className="h-2.5 w-2.5 rounded-full bg-amber-500" />
                Udhaar Credit Bills
              </span>
              <span className="text-sm font-extrabold text-amber-600">
                {formatINR(analytics.udhaarBillTotal)}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Counter-Wise Bills & Cash Breakdown (Owner Only) */}
      {isOwner && (
      <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Monitor className="h-4 w-4 text-teal-600" />
            Counter-Wise Sales &amp; Cash Breakdown
          </h2>
          <Link to="/bills" className="text-xs font-bold text-teal-600 hover:underline">
            Manage All Bills →
          </Link>
        </div>
        <div
          className={`grid gap-3 ${
            counterBreakdown.length === 1
              ? 'grid-cols-1'
              : counterBreakdown.length === 2
                ? 'grid-cols-1 sm:grid-cols-2'
                : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3'
          }`}
        >
          {counterBreakdown.map((c) => {
            const active = selectedCounter === c.code;
            const netCollection = Math.round((c.netCash + c.upi) * 100) / 100;
            return (
              <button
                key={c.code}
                type="button"
                onClick={() => setSelectedCounter(active ? 'all' : c.code)}
                className={`text-left rounded-2xl border p-4 transition ${
                  active
                    ? 'border-teal-500 bg-teal-50/50 ring-1 ring-teal-500/30 dark:bg-teal-950/30'
                    : 'border-slate-100 bg-slate-50/80 hover:border-teal-300 dark:border-slate-800 dark:bg-slate-800/60'
                }`}
              >
                <div className="flex items-center justify-between mb-3">
                  <span
                    className={`rounded-lg px-2.5 py-0.5 text-xs font-extrabold text-white ${
                      c.code === 'OWNER' ? 'bg-slate-900 dark:bg-teal-700' : 'bg-teal-600'
                    }`}
                  >
                    {c.code === 'OWNER' ? 'Owner (Main)' : `Counter ${c.code}`}
                  </span>
                  <span className="text-xs font-semibold text-slate-500">{c.bills} bills</span>
                </div>

                {counterBreakdown.length === 1 ? (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="rounded-xl bg-white p-3 border border-slate-100 dark:bg-slate-900 dark:border-slate-800">
                      <p className="text-[11px] font-semibold text-slate-500">Gross Sales</p>
                      <p className="text-lg font-extrabold text-slate-900 dark:text-white mt-0.5">
                        {formatINR(c.sales)}
                      </p>
                    </div>
                    <div className="rounded-xl bg-white p-3 border border-slate-100 dark:bg-slate-900 dark:border-slate-800">
                      <p className="text-[11px] font-semibold text-slate-500">Net Cash</p>
                      <p className="text-lg font-extrabold text-emerald-600 mt-0.5">
                        {formatINR(c.netCash)}
                      </p>
                    </div>
                    <div className="rounded-xl bg-white p-3 border border-slate-100 dark:bg-slate-900 dark:border-slate-800">
                      <p className="text-[11px] font-semibold text-slate-500">UPI</p>
                      <p className="text-lg font-extrabold text-teal-600 mt-0.5">
                        {formatINR(c.upi)}
                      </p>
                    </div>
                    <div className="rounded-xl bg-white p-3 border border-slate-100 dark:bg-slate-900 dark:border-slate-800">
                      <p className="text-[11px] font-semibold text-slate-500">Expenses / Out</p>
                      <p className="text-lg font-extrabold text-rose-600 mt-0.5">
                        -{formatINR(c.cashOut)}
                      </p>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    <div className="flex items-baseline justify-between">
                      <p className="text-xl font-extrabold text-slate-900 dark:text-white">
                        {formatINR(netCollection)}
                      </p>
                      <span className="text-[11px] font-semibold text-slate-400">
                        Sales: {formatINR(c.sales)}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500">
                      Net Cash: <strong>{formatINR(c.netCash)}</strong> • UPI:{' '}
                      <strong className="text-teal-600">{formatINR(c.upi)}</strong>
                      {c.cashOut > 0 ? (
                        <span className="text-rose-600"> • Exp: -{formatINR(c.cashOut)}</span>
                      ) : null}
                    </p>
                  </div>
                )}
              </button>
            );
          })}
        </div>
      </div>
      )}

      {/* Day-by-Day Sales & Profit (Owner Only — shown above Recent Transactions) */}
      {isOwner && (
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between mb-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <CalendarDays className="h-4 w-4 text-teal-600" />
                Day-by-Day Sales &amp; Profit
              </h2>
              <p className="text-xs text-slate-400">
                Daily revenue, gross profit, and expenses
              </p>
            </div>
            <Link to="/bills" className="text-xs font-bold text-teal-600 hover:underline">
              Full History →
            </Link>
          </div>
          {analytics.dailyHistory.length === 0 ? (
            <p className="text-xs text-slate-400 py-6 text-center">
              No daily sales recorded yet.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-100 text-[11px] font-bold uppercase text-slate-400 dark:border-slate-800">
                    <th className="pb-2 pr-3">Date</th>
                    <th className="pb-2 px-3">Bills</th>
                    <th className="pb-2 px-3">Day Sales</th>
                    <th className="pb-2 px-3">Est. Profit</th>
                    <th className="pb-2 px-3">Expenses</th>
                    <th className="pb-2 pl-3 text-right">Net Profit</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {analytics.dailyHistory.slice(0, 7).map((d) => (
                    <tr key={d.date} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="py-2.5 pr-3 font-bold text-slate-800 dark:text-slate-200 whitespace-nowrap">
                        {new Date(d.date + 'T00:00:00').toLocaleDateString('en-IN', {
                          day: '2-digit',
                          month: 'short',
                          year: 'numeric',
                        })}
                      </td>
                      <td className="py-2.5 px-3 text-slate-500">{d.bills}</td>
                      <td className="py-2.5 px-3 font-extrabold text-slate-900 dark:text-white">
                        {formatINR(d.sales)}
                      </td>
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
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Bottom Row: Recent Transactions, Top Products, Inventory Alerts & Category Mix */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Recent Transactions */}
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Clock className="h-4 w-4 text-teal-600" />
              Recent Transactions
            </h2>
            <Link to="/bills" className="text-xs font-bold text-teal-600 hover:underline">
              View All →
            </Link>
          </div>
          {analytics.recentBills.length === 0 ? (
            <p className="text-xs text-slate-400 py-8 text-center">
              No transactions yet for this counter.
            </p>
          ) : (
            <div className="space-y-2.5">
              {analytics.recentBills.map((b) => (
                <div
                  key={b.id}
                  className="flex items-center justify-between rounded-xl bg-slate-50/90 px-3.5 py-2.5 text-xs dark:bg-slate-800/60"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-bold text-slate-900 dark:text-white">
                        {b.invoiceNumber}
                      </span>
                      <span className="rounded bg-teal-100 px-1.5 py-0.5 text-[10px] font-bold text-teal-800 dark:bg-teal-950/60 dark:text-teal-300">
                        {b.counterCode || 'C1'}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-400 truncate mt-0.5">
                      {b.customer?.name || 'Walk-in'} • {formatDateTime(b.createdAt)}
                    </p>
                  </div>
                  <div className="text-right shrink-0 pl-2">
                    <p className="font-extrabold text-slate-900 dark:text-white">
                      {formatINR(b.grandTotal)}
                    </p>
                    <p className="text-[10px] font-bold uppercase text-emerald-600">
                      {b.payment?.mode}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Low Stock Alerts */}
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-amber-500" />
              Inventory Alerts ({analytics.lowStock.length})
            </h2>
            <Link to="/inventory" className="text-xs font-bold text-teal-600 hover:underline">
              Manage Inventory →
            </Link>
          </div>
          {analytics.lowStock.length === 0 ? (
            <p className="text-xs text-slate-400 py-8 text-center">
              All products are well stocked!
            </p>
          ) : (
            <div className="space-y-2.5">
              {analytics.lowStock.slice(0, 5).map((p) => {
                const isCritical = Number(p.stock) <= 3;
                return (
                  <div
                    key={p.id}
                    className={`flex items-center justify-between rounded-xl px-3.5 py-2.5 text-xs ${
                      isCritical
                        ? 'bg-rose-50/80 dark:bg-rose-950/30'
                        : 'bg-amber-50/80 dark:bg-amber-950/30'
                    }`}
                  >
                    <span className="font-bold text-slate-800 dark:text-slate-100 truncate pr-2">
                      {p.emoji} {p.name}
                    </span>
                    <span
                      className={`rounded-lg px-2.5 py-1 text-[11px] font-extrabold shrink-0 ${
                        isCritical
                          ? 'bg-rose-100 text-rose-700 dark:bg-rose-900/60 dark:text-rose-300'
                          : 'bg-amber-100 text-amber-800 dark:bg-amber-900/60 dark:text-amber-200'
                      }`}
                    >
                      {p.stock} {p.unit} left
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Top Selling Products */}
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white mb-3 flex items-center gap-2">
            <Award className="h-4 w-4 text-teal-600" />
            Top-Selling Products
          </h2>
          {analytics.topProducts.length === 0 ? (
            <p className="text-xs text-slate-400 py-8 text-center">No sales recorded yet.</p>
          ) : (
            <div className="space-y-2.5">
              {analytics.topProducts.map((tp, idx) => (
                <div
                  key={tp.name}
                  className="flex items-center justify-between rounded-xl bg-slate-50/90 px-3.5 py-2.5 text-xs dark:bg-slate-800/60"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-teal-50 text-[11px] font-extrabold text-teal-700 dark:bg-teal-950/60 dark:text-teal-300 shrink-0">
                      {idx + 1}
                    </span>
                    <span className="font-bold text-slate-800 dark:text-slate-100 truncate">
                      {tp.name}
                    </span>
                  </div>
                  <span className="font-extrabold text-teal-600 shrink-0 pl-2">
                    {formatINR(tp.revenue)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Grocery Category Sales */}
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white mb-3 flex items-center gap-2">
            <Layers className="h-4 w-4 text-teal-600" />
            Grocery Category Mix
          </h2>
          <div className="space-y-2.5">
            {analytics.categorySales.map((cat) => (
              <div key={cat.id} className="space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="font-semibold text-slate-700 dark:text-slate-300">
                    {cat.label}
                  </span>
                  <span className="font-bold text-slate-900 dark:text-white">
                    {formatINR(cat.revenue)}
                  </span>
                </div>
                <div className="h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-teal-600 transition-all duration-500"
                    style={{
                      width: `${cat.revenue > 0 ? Math.max(8, (cat.revenue / analytics.maxCatRev) * 100) : 0}%`,
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Cash Drawer & Shop Expenses Modal (Owner Only) */}
      {isOwner && cashModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4">
          <div className="w-full max-w-lg rounded-3xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-800 dark:bg-slate-900 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                  <Wallet className="h-4 w-4 text-teal-600" />
                  Cash Drawer &amp; Shop Expenses
                </h3>
                <p className="text-xs text-slate-500">
                  Net Cash in Drawer: <strong className="text-emerald-600">{formatINR(analytics.netCashInDrawer)}</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCashModalOpen(false)}
                className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-2 text-xs">
              <div className="rounded-xl bg-slate-50 p-2.5 dark:bg-slate-800">
                <p className="text-[10px] text-slate-500">Cash Sales</p>
                <p className="font-extrabold text-slate-900 dark:text-white">{formatINR(analytics.cashTotal)}</p>
              </div>
              <div className="rounded-xl bg-emerald-50 p-2.5 dark:bg-emerald-950/40">
                <p className="text-[10px] text-emerald-700 dark:text-emerald-300">+ Cash In/Float</p>
                <p className="font-extrabold text-emerald-700 dark:text-emerald-300">{formatINR(analytics.cashIn)}</p>
              </div>
              <div className="rounded-xl bg-rose-50 p-2.5 dark:bg-rose-950/40">
                <p className="text-[10px] text-rose-700 dark:text-rose-300">- Expenses</p>
                <p className="font-extrabold text-rose-600">{formatINR(analytics.cashOut)}</p>
              </div>
            </div>

            <form onSubmit={handleAddCashEntry} className="space-y-2.5">
              <div className="grid grid-cols-2 gap-2.5">
                <select
                  value={cashForm.type}
                  onChange={(e) => setCashForm({ ...cashForm, type: e.target.value })}
                  className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs font-bold dark:border-slate-700 dark:bg-slate-800"
                >
                  <option value="out">Expense / Cash Out (-)</option>
                  <option value="in">Cash In (+)</option>
                  <option value="opening">Opening Float (+)</option>
                </select>
                <input
                  type="number"
                  min="1"
                  required
                  value={cashForm.amount}
                  onChange={(e) => setCashForm({ ...cashForm, amount: e.target.value })}
                  placeholder="Amount (₹) *"
                  className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs font-semibold dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={cashForm.note}
                  onChange={(e) => setCashForm({ ...cashForm, note: e.target.value })}
                  placeholder="Note (e.g. Electricity, Tea, Supplier)"
                  className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs dark:border-slate-700 dark:bg-slate-800"
                />
                <button
                  type="submit"
                  disabled={savingCash}
                  className="inline-flex items-center gap-1 rounded-xl bg-teal-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-teal-700 disabled:opacity-50"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Save
                </button>
              </div>
            </form>

            {cashEntries.length > 0 && (
              <div className="space-y-2 max-h-52 overflow-y-auto pr-1">
                <p className="text-[11px] font-bold text-slate-400 uppercase">Recent Cash Entries</p>
                {cashEntries.slice(0, 12).map((ce) => (
                  <div
                    key={ce._id}
                    className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50/70 px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-800/40"
                  >
                    <div className="min-w-0 pr-2">
                      <p className="font-bold text-slate-800 dark:text-slate-100 truncate">
                        {ce.note || (ce.type === 'out' ? 'Shop Expense' : ce.type === 'opening' ? 'Opening Float' : 'Cash In')}
                      </p>
                      <p className="text-[10px] text-slate-400">{formatDateTime(ce.createdAt)}</p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className={`font-extrabold ${ce.type === 'out' ? 'text-rose-600' : 'text-emerald-600'}`}>
                        {ce.type === 'out' ? '-' : '+'}
                        {formatINR(ce.amount)}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleDeleteCashEntry(ce._id)}
                        className="text-slate-400 hover:text-rose-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
