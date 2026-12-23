import { useEffect, useState } from 'react';
import { Layers, Plus, X } from 'lucide-react';
import { superAdminApi } from '../services/adminApi';
import { formatINR } from '../utils/formatters';

const EMPTY_PLAN = {
  code: '',
  name: '',
  monthlyPrice: 0,
  annualPrice: 0,
  maxStaff: 2,
  maxCounters: 1,
  maxProducts: 500,
  features: '',
  isActive: true,
};

const PRICE_FIELDS = [
  ['monthlyPrice', 'Monthly price (₹)', '0.01'],
  ['annualPrice', 'Yearly price (₹)', '0.01'],
];
const LIMIT_FIELDS = [
  ['maxStaff', 'Max staff', '1'],
  ['maxCounters', 'Max counters', '1'],
  ['maxProducts', 'Max products', '1'],
];
const INPUT =
  'w-full rounded-xl border border-slate-200 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800 disabled:opacity-60';

export default function AdminSubscriptionsPage() {
  const [plans, setPlans] = useState([]);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(EMPTY_PLAN);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  async function loadPlans() {
    try {
      const { data } = await superAdminApi.listPlans();
      setPlans(data.plans || []);
      setError('');
    } catch (err) {
      setError(err.response?.data?.message || 'Could not load plans. Check your internet.');
    }
  }

  useEffect(() => {
    loadPlans();
  }, []);

  function openEdit(p) {
    setEditing(p);
    setError('');
    setForm({
      ...p,
      features: (p.features || []).join(', '),
    });
  }

  async function handleSave(e) {
    e.preventDefault();
    setSaving(true);
    try {
      await superAdminApi.upsertPlan({ ...form, isNew: editing === 'new' });
      setEditing(null);
      setForm(EMPTY_PLAN);
      loadPlans();
    } catch (err) {
      setError(err.response?.data?.message || 'Plan not saved. Please try again.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-5 max-w-6xl mx-auto">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-[#172B3A] dark:text-white">
            Subscription Plans
          </h1>
          <p className="text-xs text-slate-500">Shop owners see these names and prices in Settings → Plan. A new price applies to new requests and renewals.</p>
        </div>
        <button
          type="button"
          onClick={() => {
            setEditing('new');
            setError('');
            setForm(EMPTY_PLAN);
          }}
          className="inline-flex items-center gap-1.5 rounded-xl bg-[#064E43] px-4 py-2 text-xs font-bold text-white hover:bg-[#0D9F83]"
        >
          <Plus className="h-4 w-4" />
          New Plan
        </button>
      </div>

      {error && !editing && <p className="text-xs font-bold text-rose-600">{error}</p>}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {plans.map((p) => (
          <div
            key={p.code}
            className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs flex flex-col justify-between gap-4 dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="rounded-md bg-[#064E43]/10 px-2 py-0.5 text-[10px] font-extrabold text-[#064E43] dark:text-[#0D9F83]">
                  {p.code}
                </span>
                <span className={`text-[10px] font-bold ${p.isActive ? 'text-emerald-600' : 'text-slate-400'}`}>
                  {p.isActive ? 'ACTIVE' : 'DISABLED'}
                </span>
              </div>
              <h2 className="text-base font-extrabold text-[#172B3A] dark:text-white">{p.name}</h2>
              <p className="text-2xl font-extrabold text-[#0D9F83]">
                {formatINR(p.monthlyPrice)}
                <span className="text-xs font-medium text-slate-400"> / mo</span>
              </p>
              <p className="text-[11px] text-slate-500">Yearly: {p.annualPrice > 0 ? formatINR(p.annualPrice) : 'not sold'}</p>
              <div className="pt-2 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-600 dark:text-slate-300 space-y-1">
                <p>Max Staff: <strong>{p.maxStaff || 'no limit'}</strong></p>
                <p>Max Counters: <strong>{p.maxCounters || 'no limit'}</strong></p>
                <p>Max Products: <strong>{p.maxProducts || 'no limit'}</strong></p>
                {(p.features || []).map((f) => (
                  <p key={f} className="text-slate-500">• {f}</p>
                ))}
              </div>
            </div>
            <button
              type="button"
              onClick={() => openEdit(p)}
              className="w-full rounded-xl border border-slate-200 py-2 text-xs font-bold hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
            >
              Edit Plan
            </button>
          </div>
        ))}
      </div>

      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <form onSubmit={handleSave} className="w-full max-w-md rounded-2xl bg-white p-5 space-y-3 shadow-2xl dark:bg-slate-900">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-extrabold flex items-center gap-2">
                <Layers className="h-4 w-4 text-[#0D9F83]" />
                {editing === 'new' ? 'Create Plan' : `Edit ${editing.code}`}
              </h3>
              <button type="button" onClick={() => setEditing(null)}><X className="h-4 w-4" /></button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1 text-[11px] font-bold text-slate-500">
                Code
                <input required disabled={editing !== 'new'} value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })} placeholder="e.g. GOLD" className={INPUT} />
              </label>
              <label className="space-y-1 text-[11px] font-bold text-slate-500">
                Name shown to shops
                <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className={INPUT} />
              </label>
              {[...PRICE_FIELDS, ...LIMIT_FIELDS].map(([field, label, step]) => (
                <label key={field} className="space-y-1 text-[11px] font-bold text-slate-500">
                  {label}
                  <input required type="number" min="0" step={step} value={form[field]} onChange={(e) => setForm({ ...form, [field]: e.target.value })} className={INPUT} />
                </label>
              ))}
            </div>
            <label className="block space-y-1 text-[11px] font-bold text-slate-500">
              Features (comma separated)
              <input value={form.features} onChange={(e) => setForm({ ...form, features: e.target.value })} className={INPUT} />
            </label>
            <label className="flex items-center gap-2 text-xs font-bold">
              <input type="checkbox" checked={form.isActive} onChange={(e) => setForm({ ...form, isActive: e.target.checked })} />
              Shops can buy this plan
            </label>
            <p className="text-[11px] text-slate-500">
              Price 0 means not sold for that period. A limit of 0 means no limit. Lowering a limit does not remove what a shop already has; it only stops adding more. Free trial length is in Platform Settings.
            </p>
            {error && <p role="alert" className="text-xs font-bold text-rose-600">{error}</p>}
            <button type="submit" disabled={saving} className="w-full rounded-xl bg-[#064E43] py-2.5 text-xs font-bold text-white hover:bg-[#0D9F83] disabled:opacity-50">
              {saving ? 'Saving...' : 'Save Plan'}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
