import { useEffect, useState } from 'react';
import { Settings, Save } from 'lucide-react';
import { superAdminApi } from '../services/adminApi';

export default function AdminSettingsPage() {
  const [form, setForm] = useState(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    superAdminApi.getSettings().then(({ data }) => setForm(data.settings));
  }, []);

  async function handleSave(e) {
    e.preventDefault();
    await superAdminApi.updateSettings(form);
    setSaved(true);
    setTimeout(() => setSaved(false), 2500);
  }

  if (!form) return <p className="text-xs text-slate-500 p-6">Loading platform settings...</p>;

  return (
    <div className="space-y-5 max-w-3xl mx-auto">
      <div>
        <h1 className="text-xl sm:text-2xl font-extrabold text-[#172B3A] dark:text-white flex items-center gap-2">
          <Settings className="h-6 w-6 text-[#0D9F83]" /> Platform Settings
        </h1>
        <p className="text-xs text-slate-500">Branding, registration policy, currency, and safe gateway configuration</p>
      </div>

      <form onSubmit={handleSave} className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <label className="space-y-1">
            <span className="font-bold text-slate-600">Platform Name</span>
            <input value={form.platformName || ''} onChange={(e) => setForm({ ...form, platformName: e.target.value })} className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-800" />
          </label>
          <label className="space-y-1">
            <span className="font-bold text-slate-600">Support Email</span>
            <input value={form.supportEmail || ''} onChange={(e) => setForm({ ...form, supportEmail: e.target.value })} className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-800" />
          </label>
          <label className="space-y-1">
            <span className="font-bold text-slate-600">Support Phone</span>
            <input value={form.supportPhone || ''} onChange={(e) => setForm({ ...form, supportPhone: e.target.value })} className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-800" />
          </label>
          <label className="space-y-1">
            <span className="font-bold text-slate-600">Default Trial Days</span>
            <input type="number" value={form.defaultTrialDays || 14} onChange={(e) => setForm({ ...form, defaultTrialDays: Number(e.target.value) })} className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-800" />
          </label>
          <label className="space-y-1">
            <span className="font-bold text-slate-600">Currency</span>
            <input value={form.currency || 'INR'} onChange={(e) => setForm({ ...form, currency: e.target.value })} className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-800" />
          </label>
          <label className="space-y-1">
            <span className="font-bold text-slate-600">Timezone</span>
            <input value={form.timezone || 'Asia/Kolkata'} onChange={(e) => setForm({ ...form, timezone: e.target.value })} className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-800" />
          </label>
        </div>

        <div className="flex flex-col gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
          <label className="flex items-center gap-2 font-semibold">
            <input type="checkbox" checked={Boolean(form.allowNewRegistrations)} onChange={(e) => setForm({ ...form, allowNewRegistrations: e.target.checked })} />
            Allow new shop registrations
          </label>
          <label className="flex items-center gap-2 font-semibold">
            <input type="checkbox" checked={Boolean(form.requireShopApproval)} onChange={(e) => setForm({ ...form, requireShopApproval: e.target.checked })} />
            Require Super Admin approval for new shops
          </label>
        </div>

        <button type="submit" className="inline-flex items-center gap-1.5 rounded-xl bg-[#064E43] px-5 py-2.5 text-xs font-bold text-white hover:bg-[#0D9F83]">
          <Save className="h-4 w-4" />
          {saved ? 'Saved!' : 'Save Platform Settings'}
        </button>
      </form>
    </div>
  );
}
