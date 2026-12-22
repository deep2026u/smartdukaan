import { useEffect, useState } from 'react';
import { Layers, Plus, X } from 'lucide-react';
import { superAdminApi } from '../services/adminApi';
import { formatINR } from '../utils/formatters';

const EMPTY_PLAN = {
  code: '',
  name: '',
  monthlyPrice: 0,
  annualPrice: 0,
  trialDays: 14,
  maxStaff: 2,
  maxCounters: 1,
  maxProducts: 500,
  features: '',
  isActive: true,
};

export default function AdminSubscriptionsPage() {
  const [plans, setPlans] = useState([]);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(EMPTY_PLAN);

  async function loadPlans() {
    const { data } = await superAdminApi.listPlans();
    setPlans(data.plans || []);
  }

  useEffect(() => {
    loadPlans();
  }, []);

  function openEdit(p) {
    setEditing(p);
    setForm({
      ...p,
      features: (p.features || []).join(', '),
    });
  }

  async function handleSave(e) {
    e.preventDefault();
    await superAdminApi.upsertPlan(form);
    setEditing(null);
    setForm(EMPTY_PLAN);
    loadPlans();
  }

  return (
    <div className="space-y-5 max-w-6xl mx-auto">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-[#172B3A] dark:text-white">
            Subscription Plans
          </h1>
          <p className="text-xs text-slate-500">Configure FREE, BASIC, PREMIUM, and ENTERPRISE pricing & limits</p>
        </div>
        <button
          type="button"
          onClick={() => {
            setEditing('new');
            setForm(EMPTY_PLAN);
          }}
          className="inline-flex items-center gap-1.5 rounded-xl bg-[#064E43] px-4 py-2 text-xs font-bold text-white hover:bg-[#0D9F83]"
        >
          <Plus className="h-4 w-4" />
          New Plan
        </button>
      </div>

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
              <p className="text-[11px] text-slate-500">Annual: {formatINR(p.annualPrice)} • Trial: {p.trialDays} days</p>
              <div className="pt-2 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-600 dark:text-slate-300 space-y-1">
                <p>Max Staff: <strong>{p.maxStaff}</strong></p>
                <p>Max Counters: <strong>{p.maxCounters}</strong></p>
                <p>Max Products: <strong>{p.maxProducts}</strong></p>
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
              <input required value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} placeholder="Code (e.g. BASIC)" className="rounded-xl border border-slate-200 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800" />
              <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Plan Name" className="rounded-xl border border-slate-200 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800" />
              <input type="number" value={form.monthlyPrice} onChange={(e) => setForm({ ...form, monthlyPrice: e.target.value })} placeholder="Monthly ₹" className="rounded-xl border border-slate-200 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800" />
              <input type="number" value={form.annualPrice} onChange={(e) => setForm({ ...form, annualPrice: e.target.value })} placeholder="Annual ₹" className="rounded-xl border border-slate-200 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800" />
              <input type="number" value={form.trialDays} onChange={(e) => setForm({ ...form, trialDays: e.target.value })} placeholder="Trial Days" className="rounded-xl border border-slate-200 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800" />
              <input type="number" value={form.maxStaff} onChange={(e) => setForm({ ...form, maxStaff: e.target.value })} placeholder="Max Staff" className="rounded-xl border border-slate-200 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800" />
              <input type="number" value={form.maxCounters} onChange={(e) => setForm({ ...form, maxCounters: e.target.value })} placeholder="Max Counters" className="rounded-xl border border-slate-200 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800" />
              <input type="number" value={form.maxProducts} onChange={(e) => setForm({ ...form, maxProducts: e.target.value })} placeholder="Max Products" className="rounded-xl border border-slate-200 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800" />
            </div>
            <input value={form.features} onChange={(e) => setForm({ ...form, features: e.target.value })} placeholder="Features (comma separated)" className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800" />
            <button type="submit" className="w-full rounded-xl bg-[#064E43] py-2.5 text-xs font-bold text-white hover:bg-[#0D9F83]">
              Save Plan
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
