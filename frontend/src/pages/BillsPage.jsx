import { useEffect, useMemo, useState } from 'react';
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
} from 'lucide-react';
import { db, syncPendingBillsToServer, pullLatestFromCloud, returnOrCancelBill } from '../services/db';
import { billApi } from '../services/api';
import { formatDateTime, formatINR, buildWhatsAppBillUrl } from '../utils/formatters';
import { setIsSyncing, setPendingSyncCount, showToast } from '../store/uiSlice';
import InvoiceModal from '../components/pos/InvoiceModal';

export default function BillsPage() {
  const dispatch = useDispatch();
  const { isOnline, isSyncing } = useSelector((s) => s.ui);
  const shop = useSelector((s) => s.auth.shop);

  const [bills, setBills] = useState([]);
  const [filter, setFilter] = useState('all'); // 'all' | 'pending' | 'synced'
  const [counterFilter, setCounterFilter] = useState('all');
  const [selectedBill, setSelectedBill] = useState(null);

  async function loadBills(shouldPull = false) {
    if (shouldPull && navigator.onLine && localStorage.getItem('sd_token')) {
      await pullLatestFromCloud().catch(() => {});
    }
    const all = await db.bills.orderBy('createdAt').reverse().toArray();
    setBills(all);
    const pending = all.filter((b) => b.syncStatus === 'pending').length;
    dispatch(setPendingSyncCount(pending));
  }

  useEffect(() => {
    loadBills(true);
  }, []);

  const stats = useMemo(() => {
    const scoped = bills.filter((b) => {
      if (counterFilter === 'all') return true;
      const code = b.counterCode || b.invoiceNumber?.split('-')[1] || 'C1';
      return code === counterFilter;
    });
    const activeBills = scoped.filter(
      (b) => b.status !== 'returned' && b.status !== 'cancelled'
    );
    const totalSales = activeBills.reduce((sum, b) => sum + (b.grandTotal || 0), 0);
    const cashTotal = activeBills.reduce((sum, b) => sum + (b.payment?.cashAmount || 0), 0);
    const upiTotal = activeBills.reduce((sum, b) => sum + (b.payment?.upiAmount || 0), 0);
    const pendingCount = scoped.filter((b) => b.syncStatus === 'pending').length;
    return { totalSales, totalCount: activeBills.length, cashTotal, upiTotal, pendingCount };
  }, [bills, counterFilter]);

  async function handleReturnBill(bill) {
    const updated = await returnOrCancelBill(bill.id, 'returned', 'Customer return');
    if (updated) {
      if (localStorage.getItem('sd_token') && (bill._id || /^[0-9a-fA-F]{24}$/.test(bill.id))) {
        try {
          await billApi.returnBill(bill._id || bill.id, {
            status: 'returned',
            reason: 'Customer return',
          });
        } catch {
          // ignore network error
        }
      }
      setSelectedBill(updated);
      await loadBills();
      dispatch(
        showToast({
          message: `Bill ${bill.invoiceNumber} marked as returned & stock restored.`,
          type: 'info',
        })
      );
    }
  }

  const counters = useMemo(() => {
    const s = new Set(bills.map((b) => b.counterCode || b.invoiceNumber?.split('-')[1] || 'C1'));
    return Array.from(s).sort();
  }, [bills]);

  const filteredBills = useMemo(() => {
    return bills.filter((b) => {
      if (filter !== 'all' && b.syncStatus !== filter) return false;
      if (counterFilter !== 'all') {
        const code = b.counterCode || b.invoiceNumber?.split('-')[1] || 'C1';
        if (code !== counterFilter) return false;
      }
      return true;
    });
  }, [bills, filter, counterFilter]);

  async function handleSyncNow() {
    if (!isOnline) {
      dispatch(showToast({ message: 'You are currently offline.', type: 'info' }));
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
              ? `Synced ${res.syncedCount} bill(s) & refreshed all counters!`
              : 'Synced & refreshed all counters!',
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
            Bills & Offline Sync
          </h1>
          <p className="text-xs sm:text-sm text-slate-500">
            All bills are saved locally in IndexedDB and synced idempotently by transaction ID
          </p>
        </div>

        <button
          type="button"
          onClick={handleSyncNow}
          disabled={isSyncing}
          className="flex items-center justify-center gap-2 rounded-2xl bg-teal-600 px-4 py-2.5 text-xs font-bold text-white shadow-md hover:bg-teal-700 disabled:opacity-50"
        >
          <RefreshCw className={`h-4 w-4 ${isSyncing ? 'animate-spin' : ''}`} />
          Sync Pending ({stats.pendingCount})
        </button>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs font-semibold text-slate-500 flex items-center gap-1">
            <IndianRupee className="h-3.5 w-3.5 text-teal-600" />
            Total Sales
          </p>
          <p className="mt-1 text-xl font-extrabold text-slate-900 dark:text-white">
            {formatINR(stats.totalSales)}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs font-semibold text-slate-500 flex items-center gap-1">
            <FileText className="h-3.5 w-3.5 text-slate-500" />
            Total Bills
          </p>
          <p className="mt-1 text-xl font-extrabold text-slate-900 dark:text-white">
            {stats.totalCount}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs font-semibold text-slate-500">Cash / UPI</p>
          <p className="mt-1 text-sm font-extrabold text-slate-900 dark:text-white">
            {formatINR(stats.cashTotal)} <span className="text-slate-400">/</span>{' '}
            <span className="text-teal-600">{formatINR(stats.upiTotal)}</span>
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs font-semibold text-slate-500">Pending Sync</p>
          <p
            className={`mt-1 text-xl font-extrabold ${
              stats.pendingCount > 0 ? 'text-amber-500' : 'text-emerald-600'
            }`}
          >
            {stats.pendingCount}
          </p>
        </div>
      </div>

      {/* Filter Tabs & Counter Filter */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {[
            { id: 'all', label: `All (${bills.length})` },
            { id: 'pending', label: `Pending Sync (${stats.pendingCount})` },
            { id: 'synced', label: `Synced (${bills.length - stats.pendingCount})` },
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

        {counters.length > 0 && (
          <select
            value={counterFilter}
            onChange={(e) => setCounterFilter(e.target.value)}
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
          >
            <option value="all">All Counters</option>
            {counters.map((c) => (
              <option key={c} value={c}>
                Counter {c}
              </option>
            ))}
          </select>
        )}
      </div>

      {/* Bills List */}
      <div className="space-y-2.5">
        {filteredBills.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 py-12 text-center text-sm text-slate-400 dark:border-slate-800">
            No bills in this view.
          </div>
        ) : (
          filteredBills.map((bill) => (
            <div
              key={bill.id}
              className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900"
            >
              <div className="space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-sm font-extrabold text-slate-900 dark:text-white font-mono">
                    {bill.invoiceNumber}
                  </span>
                  <span className="rounded-md bg-teal-50 px-2 py-0.5 text-[10px] font-bold text-teal-700 dark:bg-teal-950/60 dark:text-teal-300">
                    {bill.counterCode || bill.invoiceNumber?.split('-')[1] || 'C1'}
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${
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
                    {bill.syncStatus === 'synced' ? 'Synced' : 'Pending Sync'}
                  </span>
                  <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-bold uppercase text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                    {bill.payment?.mode}
                  </span>
                  {(bill.status === 'returned' || bill.status === 'cancelled') && (
                    <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold uppercase text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">
                      {bill.status}
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-500">
                  {bill.customer?.name || 'Walk-in Customer'} • {bill.items?.length || 0} items •{' '}
                  {formatDateTime(bill.createdAt)}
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
                    title="Share on WhatsApp"
                  >
                    <MessageCircle className="h-4 w-4" />
                  </a>
                  <button
                    type="button"
                    onClick={() => setSelectedBill(bill)}
                    className="flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    View
                  </button>
                </div>
              </div>
            </div>
          ))
        )}
      </div>

      <InvoiceModal
        bill={selectedBill}
        shop={shop}
        onClose={() => setSelectedBill(null)}
        onReturnBill={handleReturnBill}
      />
    </div>
  );
}
