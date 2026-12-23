import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Search, Download, Eye, Ban, CheckCircle2 } from 'lucide-react';
import { superAdminApi } from '../services/adminApi';
import { formatDateTime } from '../utils/formatters';
import Pagination from '../components/common/Pagination';
import { downloadCsv, errorText, loadAll } from './csv';

/** One word for where the shop stands. The plan's end date counts, not only the saved status. */
export const shopState = (s) =>
  s.planOver && !['suspended', 'pending'].includes(s.subscriptionStatus) ? 'expired' : s.subscriptionStatus;

const LABEL = { pending: 'waiting for approval', expired: 'plan ended' };

const STATUS_BADGE = {
  active: 'bg-emerald-50 text-emerald-700',
  trial: 'bg-sky-50 text-sky-700',
  suspended: 'bg-rose-50 text-rose-700',
  expired: 'bg-amber-50 text-amber-700',
  pending: 'bg-slate-100 text-slate-600',
  cancelled: 'bg-slate-100 text-slate-500',
};

export default function AdminShopsPage() {
  const [items, setItems] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [params] = useSearchParams();
  const [status, setStatus] = useState(params.get('status') || '');
  const [error, setError] = useState('');
  const [plan, setPlan] = useState('');
  const [loading, setLoading] = useState(false);
  const [plans, setPlans] = useState([]);

  useEffect(() => {
    superAdminApi.listPlans().then(({ data }) => setPlans(data.plans || [])).catch(() => {});
  }, []);

  async function loadShops(targetPage = page) {
    setLoading(true);
    try {
      const { data } = await superAdminApi.listShops({
        page: targetPage,
        limit: 15,
        search,
        status,
        plan,
      });
      setItems(data.items || []);
      setTotal(data.total || 0);
      setError('');
    } catch (err) {
      setError(errorText(err, 'Could not load shops. Check your internet.'));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const t = setTimeout(() => loadShops(page), 200);
    return () => clearTimeout(t);
  }, [page, search, status, plan]);

  async function setShopStatus(shop, next) {
    const question = {
      suspended:
        shop.subscriptionStatus === 'pending'
          ? `Reject ${shop.name}? They will not be able to sign in.`
          : `Suspend ${shop.name}? Everyone in this shop is signed out. Their data is kept.`,
      active:
        shop.subscriptionStatus === 'pending'
          ? `Approve ${shop.name}? They can sign in, and their free trial starts now.`
          : `Reactivate ${shop.name}?`,
    }[next];
    if (!window.confirm(question)) return;
    try {
      await superAdminApi.updateShopStatus(shop.businessId, { status: next });
      window.dispatchEvent(new Event('sd:admin-changed'));
    } catch (err) {
      window.alert(errorText(err, 'Not saved. Please try again.'));
    }
    loadShops(page);
  }

  async function exportCsv() {
    try {
      const all = await loadAll((paging) => superAdminApi.listShops({ ...paging, search, status, plan }));
      downloadCsv(
        'smartdukaan-shops.csv',
        ['Shop Name', 'Owner', 'Mobile', 'Email', 'City', 'State', 'GSTIN', 'Plan', 'Status', 'Registered'],
        all.map((s) => [
          s.name,
          s.ownerName,
          s.ownerPhone,
          s.ownerEmail,
          s.city,
          s.stateName,
          s.gstin,
          s.plan,
          LABEL[shopState(s)] || shopState(s),
          s.createdAt,
        ])
      );
    } catch (err) {
      setError(errorText(err, 'Could not export. Please try again.'));
    }
  }

  return (
    <div className="space-y-4 max-w-7xl mx-auto">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-[#172B3A] dark:text-white">
            All Registered Shops ({total})
          </h1>
          <p className="text-xs text-slate-500">Manage tenant status, subscriptions, and compliance</p>
        </div>
        <button
          type="button"
          onClick={exportCsv}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
        >
          <Download className="h-3.5 w-3.5" />
          Export CSV
        </button>
      </div>

      <div className="flex flex-col sm:flex-row gap-2">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setPage(1);
              setSearch(e.target.value);
            }}
            placeholder="Search shop name, phone, email, city, or state..."
            className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-9 pr-3 text-xs dark:border-slate-700 dark:bg-slate-900"
          />
        </div>
        <select
          value={status}
          onChange={(e) => {
            setPage(1);
            setStatus(e.target.value);
          }}
          className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold dark:border-slate-700 dark:bg-slate-900"
        >
          <option value="">All Status</option>
          <option value="active">Active</option>
          <option value="suspended">Suspended</option>
          <option value="expired">Plan ended</option>
          <option value="pending">Waiting for approval</option>
        </select>
        <select
          value={plan}
          onChange={(e) => {
            setPage(1);
            setPlan(e.target.value);
          }}
          className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold dark:border-slate-700 dark:bg-slate-900"
        >
          <option value="">All Plans</option>
          <option value="trial">Trial</option>
          {plans.map((p) => (
            <option key={p.code} value={p.code.toLowerCase()}>{p.name}</option>
          ))}
        </select>
      </div>

      {error && <p role="alert" className="text-xs font-bold text-rose-600">{error}</p>}

      <div className="rounded-2xl border border-slate-200 bg-white overflow-x-auto shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-100 bg-slate-50/70 text-[11px] font-bold uppercase text-slate-500 dark:border-slate-800 dark:bg-slate-800/40">
            <tr>
              <th className="px-4 py-3">Shop</th>
              <th className="px-4 py-3">Owner</th>
              <th className="px-4 py-3">City / State</th>
              <th className="px-4 py-3">GST</th>
              <th className="px-4 py-3">Plan</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Registered</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {loading && items.length === 0 ? (
              <tr><td colSpan="8" className="py-10 text-center text-slate-400">Loading shops...</td></tr>
            ) : items.length === 0 ? (
              <tr><td colSpan="8" className="py-10 text-center text-slate-400">No shops found.</td></tr>
            ) : (
              items.map((s) => (
                <tr key={s.businessId} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40">
                  <td className="px-4 py-3 font-bold text-[#172B3A] dark:text-white">{s.name}</td>
                  <td className="px-4 py-3">
                    <div className="font-semibold">{s.ownerName}</div>
                    <div className="text-[11px] text-slate-400">{s.ownerPhone}</div>
                  </td>
                  <td className="px-4 py-3 text-slate-500">
                    {[s.city, s.stateName].filter(Boolean).join(', ') || '—'}
                  </td>
                  <td className="px-4 py-3">{s.gstin ? 'Registered' : 'No'}</td>
                  <td className="px-4 py-3 uppercase font-bold text-[#064E43] dark:text-[#0D9F83]">{s.plan}</td>
                  <td className="px-4 py-3">
                    <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase ${STATUS_BADGE[shopState(s)] || 'bg-slate-100'}`}>
                      {LABEL[shopState(s)] || shopState(s)}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-slate-500 whitespace-nowrap">{formatDateTime(s.createdAt)}</td>
                  <td className="px-4 py-3 text-right whitespace-nowrap space-x-1.5">
                    <Link
                      to={`/super-admin/shops/${s.businessId}`}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-bold hover:bg-slate-50 dark:border-slate-700"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      View
                    </Link>
                    {['suspended', 'pending'].includes(s.subscriptionStatus) && (
                      <button
                        type="button"
                        onClick={() => setShopStatus(s, 'active')}
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-700"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        {s.subscriptionStatus === 'pending' ? 'Approve' : 'Activate'}
                      </button>
                    )}
                    {s.subscriptionStatus !== 'suspended' && (
                      <button
                        type="button"
                        onClick={() => setShopStatus(s, 'suspended')}
                        className="inline-flex items-center gap-1 rounded-lg bg-rose-50 px-2.5 py-1 text-[11px] font-bold text-rose-700"
                      >
                        <Ban className="h-3.5 w-3.5" />
                        {s.subscriptionStatus === 'pending' ? 'Reject' : 'Suspend'}
                      </button>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <Pagination page={page} totalItems={total} pageSize={15} onPageChange={setPage} />
    </div>
  );
}
