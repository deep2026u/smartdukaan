import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Store, Users, CreditCard, ScrollText } from 'lucide-react';
import { superAdminApi } from '../services/adminApi';
import { formatDateTime, formatINR } from '../utils/formatters';
import { errorText } from './csv';
import { shopState } from './AdminShopsPage';

export default function AdminShopDetailsPage() {
  const { businessId } = useParams();
  const [data, setData] = useState(null);
  const [planCode, setPlanCode] = useState('basic');
  const [durationDays, setDurationDays] = useState(30);
  const [saving, setSaving] = useState(false);
  const [plans, setPlans] = useState([]);
  const [message, setMessage] = useState('');

  async function load() {
    try {
      const res = await superAdminApi.getShopDetails(businessId);
      setData(res.data);
      setPlanCode(res.data.shop?.plan || 'basic');
    } catch (err) {
      setMessage(errorText(err, 'Could not load this shop. Check your internet.'));
    }
  }

  useEffect(() => {
    load();
    superAdminApi
      .listPlans()
      .then(({ data: d }) => setPlans(d.plans || []))
      .catch(() => setMessage('Could not load plans. Refresh the page.'));
  }, [businessId]);

  async function handleAssignPlan(e) {
    e.preventDefault();
    setSaving(true);
    setMessage('');
    try {
      await superAdminApi.assignSubscription(businessId, {
        planCode,
        durationDays: Number(durationDays) || 30,
      });
      await load();
      setMessage('Plan updated.');
    } catch (err) {
      setMessage(err.response?.data?.message || 'Plan not updated. Please try again.');
    } finally {
      setSaving(false);
    }
  }

  async function setStatus(status) {
    if (!window.confirm(`${status === 'active' ? 'Let this shop sign in' : 'Stop this shop and sign everyone out'}?`)) return;
    setMessage('');
    try {
      await superAdminApi.updateShopStatus(businessId, { status });
      window.dispatchEvent(new Event('sd:admin-changed'));
      await load();
    } catch (err) {
      setMessage(errorText(err, 'Not saved. Please try again.'));
    }
  }

  if (!data) {
    return <p className="text-xs text-slate-500 p-6">{message || 'Loading shop details...'}</p>;
  }

  const { shop, owner, staffCount, payments, auditLogs, access, usage } = data;
  const state = shopState(shop);
  const blocked = ['suspended', 'pending'].includes(state);
  const uses = [
    ['Staff', usage.staff, access.limits.maxStaff],
    ['Counters', usage.counters, access.limits.maxCounters],
    ['Products', usage.products, access.limits.maxProducts],
  ];

  return (
    <div className="space-y-5 max-w-6xl mx-auto">
      <Link
        to="/super-admin/shops"
        className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0D9F83] hover:underline"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to All Shops
      </Link>

      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-extrabold text-[#172B3A] dark:text-white flex items-center gap-2">
              <Store className="h-5 w-5 text-[#0D9F83]" />
              {shop.name}
            </h1>
            <p className="text-xs text-slate-500 mt-0.5">
              ID: {shop.businessId} • Registered {formatDateTime(shop.createdAt)}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 self-start">
            <span className={`rounded-full px-3 py-1 text-xs font-extrabold uppercase ${state === 'active' ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'}`}>
              {access.planName} • {{ pending: 'waiting for approval', expired: 'plan ended' }[state] || state}
            </span>
            {blocked && (
              <button type="button" onClick={() => setStatus('active')} className="rounded-lg bg-emerald-600 px-3 py-1.5 text-[11px] font-bold text-white">
                {state === 'pending' ? 'Approve' : 'Activate'}
              </button>
            )}
            {state !== 'suspended' && (
              <button type="button" onClick={() => setStatus('suspended')} className="rounded-lg bg-rose-50 px-3 py-1.5 text-[11px] font-bold text-rose-700">
                {state === 'pending' ? 'Reject' : 'Suspend'}
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mt-4 pt-4 border-t border-slate-100 dark:border-slate-800 text-xs">
          <div>
            <p className="font-bold text-slate-400 uppercase text-[10px]">Owner</p>
            <p className="font-bold text-[#172B3A] dark:text-white mt-0.5">{owner?.name || '—'}</p>
            <p className="text-slate-500">{owner?.phone || shop.phone}</p>
            <p className="text-slate-500">{owner?.email || shop.email || '—'}</p>
          </div>
          <div>
            <p className="font-bold text-slate-400 uppercase text-[10px]">Business & GST</p>
            <p className="mt-0.5">{shop.address || '—'}</p>
            <p className="text-slate-500">{[shop.city, shop.stateName].filter(Boolean).join(', ') || '—'}</p>
            <p className="font-mono text-slate-600 mt-0.5">GSTIN: {shop.gstin || 'Not registered'}</p>
          </div>
          <div>
            <p className="font-bold text-slate-400 uppercase text-[10px]">Team & Access</p>
            <p className="mt-0.5 flex items-center gap-1 font-bold">
              <Users className="h-3.5 w-3.5 text-[#0D9F83]" /> {staffCount} Cashier(s)
            </p>
            <p className="text-slate-500">
              Plan ends: {access.endsAt ? formatDateTime(access.endsAt) : 'no end date'}
            </p>
            {access.stopsAt && state === 'expired' && (
              <p className="font-bold text-rose-600">
                {new Date(access.stopsAt) > new Date() ? `New bills stop ${formatDateTime(access.stopsAt)}` : 'New bills are stopped'}
              </p>
            )}
            {uses.map(([label, used, limit]) => (
              <p key={label} className={limit && used > limit ? 'font-bold text-rose-600' : 'text-slate-500'}>
                {label}: {used} {limit ? `of ${limit}` : '(no limit)'}
              </p>
            ))}
          </div>
        </div>
      </div>

      {/* Manage Subscription */}
      <form
        onSubmit={handleAssignPlan}
        className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900 space-y-3"
      >
        <h2 className="text-sm font-bold flex items-center gap-2">
          <CreditCard className="h-4 w-4 text-[#0D9F83]" />
          Manage Subscription Plan
        </h2>
        <div className="flex flex-wrap gap-2 items-center">
          <select
            value={planCode}
            onChange={(e) => setPlanCode(e.target.value)}
            className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold dark:border-slate-700 dark:bg-slate-800"
          >
            <option value="trial">Free trial</option>
            {plans.map((p) => (
              <option key={p.code} value={p.code.toLowerCase()}>
                {p.name} ({formatINR(p.monthlyPrice)}/mo, {formatINR(p.annualPrice)}/yr)
              </option>
            ))}
          </select>
          <input
            type="number"
            min="1"
            value={durationDays}
            onChange={(e) => setDurationDays(e.target.value)}
            aria-label="Days from today"
            className="w-28 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold dark:border-slate-700 dark:bg-slate-800"
          />
          <button
            type="submit"
            disabled={saving}
            className="rounded-xl bg-[#064E43] px-4 py-2 text-xs font-bold text-white hover:bg-[#0D9F83] disabled:opacity-50"
          >
            {saving ? 'Saving...' : 'Update Subscription'}
          </button>
        </div>
        <p className="text-[11px] text-slate-500">
          Gives this plan for the number of days from today, without recording any money. It does not lift a suspension. To record a payment, ask the
          owner to choose the plan in Settings → Plan, then press Payment Received on the Payments page.
        </p>
        {message && <p role="status" className="text-xs font-bold text-[#0D9F83]">{message}</p>}
      </form>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <h2 className="text-sm font-bold mb-3">Payment History</h2>
          {payments.length === 0 ? (
            <p className="text-xs text-slate-400">No subscription payments yet.</p>
          ) : (
            <div className="space-y-2">
              {payments.map((p) => (
                <div key={p._id} className="flex justify-between text-xs border-b border-slate-100 pb-2 dark:border-slate-800">
                  <div>
                    <p className="font-mono font-bold">{p.txnId}</p>
                    <p className="text-[11px] text-slate-400">{p.planCode} • {p.status}</p>
                  </div>
                  <p className="font-extrabold text-[#064E43] dark:text-[#0D9F83]">{formatINR(p.amount)}</p>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <h2 className="text-sm font-bold mb-3 flex items-center gap-2">
            <ScrollText className="h-4 w-4 text-[#0D9F83]" />
            Audit History
          </h2>
          {auditLogs.length === 0 ? (
            <p className="text-xs text-slate-400">No admin actions recorded yet.</p>
          ) : (
            <div className="space-y-2">
              {auditLogs.map((l) => (
                <div key={l._id} className="text-xs border-b border-slate-100 pb-2 dark:border-slate-800">
                  <p className="font-bold">{l.action}</p>
                  <p className="text-slate-500">{l.details}</p>
                  <p className="text-[10px] text-slate-400">{formatDateTime(l.createdAt)}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
