import { useEffect, useState } from 'react';
import { Search, Download } from 'lucide-react';
import { superAdminApi } from '../services/adminApi';
import { formatDateTime, formatINR } from '../utils/formatters';
import Pagination from '../components/common/Pagination';

const BADGE = {
  successful: 'bg-emerald-50 text-emerald-700',
  pending: 'bg-amber-50 text-amber-700',
  failed: 'bg-rose-50 text-rose-700',
  refunded: 'bg-slate-100 text-slate-600',
};

export default function AdminPaymentsPage() {
  const [items, setItems] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');

  async function loadPayments(targetPage = page) {
    const { data } = await superAdminApi.listPayments({ page: targetPage, limit: 20, search, status });
    setItems(data.items || []);
    setTotal(data.total || 0);
  }

  useEffect(() => {
    const t = setTimeout(() => loadPayments(page), 200);
    return () => clearTimeout(t);
  }, [page, search, status]);

  async function markRefunded(p) {
    if (!window.confirm(`Mark ${p.txnId} (${formatINR(p.amount)}) as refunded?`)) return;
    await superAdminApi.updatePaymentStatus(p._id, { status: 'refunded' });
    loadPayments(page);
  }

  async function setPaymentStatus(p, next) {
    const question =
      next === 'successful'
        ? `Confirm you received ${formatINR(p.amount)} from ${p.shopName}? Their ${p.planCode} plan starts now.`
        : `Reject the ${p.planCode} request from ${p.shopName}?`;
    if (!window.confirm(question)) return;
    try {
      await superAdminApi.updatePaymentStatus(p._id, { status: next });
    } catch (err) {
      window.alert(err.response?.data?.message || 'Could not update this payment.');
    }
    loadPayments(page);
  }

  function exportCsv() {
    const headers = ['Txn ID', 'Shop', 'Owner', 'Plan', 'Amount', 'Method', 'Status', 'Date'];
    const rows = items.map((p) => [p.txnId, p.shopName, p.ownerName, p.planCode, p.amount, p.method, p.status, p.createdAt]);
    const csv = [headers, ...rows].map((r) => r.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'smartdukaan-payments.csv';
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-4 max-w-7xl mx-auto">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-[#172B3A] dark:text-white">
            Payments & Transactions ({total})
          </h1>
          <p className="text-xs text-slate-500">Platform subscription transactions, refunds, and CSV exports</p>
        </div>
        <button type="button" onClick={exportCsv} className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold dark:border-slate-700 dark:bg-slate-900">
          <Download className="h-3.5 w-3.5" /> Export CSV
        </button>
      </div>

      <div className="flex flex-col sm:flex-row gap-2">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input value={search} onChange={(e) => { setPage(1); setSearch(e.target.value); }} placeholder="Search txn ID, shop, owner, gateway ref..." className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-9 pr-3 text-xs dark:border-slate-700 dark:bg-slate-900" />
        </div>
        <select value={status} onChange={(e) => { setPage(1); setStatus(e.target.value); }} className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold dark:border-slate-700 dark:bg-slate-900">
          <option value="">All Status</option>
          <option value="successful">Successful</option>
          <option value="pending">Pending</option>
          <option value="failed">Failed</option>
          <option value="refunded">Refunded</option>
        </select>
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white overflow-x-auto shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-100 bg-slate-50/70 text-[11px] font-bold uppercase text-slate-500 dark:border-slate-800 dark:bg-slate-800/40">
            <tr>
              <th className="px-4 py-3">Txn ID</th>
              <th className="px-4 py-3">Shop</th>
              <th className="px-4 py-3">Plan</th>
              <th className="px-4 py-3">Amount</th>
              <th className="px-4 py-3">Method</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Date</th>
              <th className="px-4 py-3 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {items.length === 0 ? (
              <tr><td colSpan="8" className="py-10 text-center text-slate-400">No subscription payments recorded yet.</td></tr>
            ) : (
              items.map((p) => (
                <tr key={p._id}>
                  <td className="px-4 py-3 font-mono font-bold">{p.txnId}</td>
                  <td className="px-4 py-3">{p.shopName}</td>
                  <td className="px-4 py-3 font-bold">{p.planCode}</td>
                  <td className="px-4 py-3 font-extrabold text-[#064E43] dark:text-[#0D9F83]">{formatINR(p.amount)}</td>
                  <td className="px-4 py-3 uppercase">{p.method}</td>
                  <td className="px-4 py-3"><span className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase ${BADGE[p.status] || 'bg-slate-100'}`}>{p.status}</span></td>
                  <td className="px-4 py-3 text-slate-500">{formatDateTime(p.paidAt || p.createdAt)}</td>
                  <td className="px-4 py-3 text-right">
                    {p.status === 'pending' && (
                      <span className="inline-flex gap-1.5 whitespace-nowrap">
                        <button type="button" onClick={() => setPaymentStatus(p, 'successful')} className="rounded-lg bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-700">
                          Payment Received
                        </button>
                        <button type="button" onClick={() => setPaymentStatus(p, 'failed')} className="rounded-lg bg-rose-50 px-2.5 py-1 text-[11px] font-bold text-rose-700">
                          Reject
                        </button>
                      </span>
                    )}
                    {p.status === 'successful' && (
                      <button type="button" onClick={() => markRefunded(p)} className="rounded-lg bg-slate-100 px-2.5 py-1 text-[11px] font-bold hover:bg-slate-200 dark:bg-slate-800">
                        Refund
                      </button>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      <Pagination page={page} totalItems={total} pageSize={20} onPageChange={setPage} />
    </div>
  );
}
