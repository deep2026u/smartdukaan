import { useEffect, useState } from 'react';
import { Settings, Save } from 'lucide-react';
import { superAdminApi } from '../services/adminApi';
import { errorText } from './csv';

const INPUT = 'w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-800';
const FIELDS = [
  ['supportPhone', 'Support phone (WhatsApp)', 'tel', {}],
  ['supportEmail', 'Support email', 'email', {}],
  ['defaultTrialDays', 'Free trial (days)', 'number', { min: 0, max: 365, required: true }],
  ['planGraceDays', 'Extra days after a plan ends', 'number', { min: 0, max: 60, required: true }],
  ['sessionTimeoutHours', 'Super admin stays signed in (hours)', 'number', { min: 1, max: 72, required: true }],
];
const SWITCHES = [
  ['showSupportContact', 'Show the support phone and email to shops, also on the sign-in page'],
  ['stopWhenPlanEnds', 'Stop new bills when a trial or plan and its extra days are over'],
  ['allowNewRegistrations', 'Allow new shop registrations'],
  ['requireShopApproval', 'New shops wait for your approval before they can sign in'],
];

export default function AdminSettingsPage() {
  const [form, setForm] = useState(null);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    superAdminApi
      .getSettings()
      .then(({ data }) => setForm(data.settings))
      .catch(() => setError('Could not load settings. Refresh the page.'));
  }, []);

  async function handleSave(e) {
    e.preventDefault();
    setError('');
    try {
      const { data } = await superAdminApi.updateSettings(form);
      setForm(data.settings);
      setSaved(true);
      setTimeout(() => setSaved(false), 2500);
    } catch (err) {
      setError(errorText(err, 'Not saved. Please try again.'));
    }
  }

  if (!form) return <p className="text-xs text-slate-500 p-6">{error || 'Loading platform settings...'}</p>;

  return (
    <div className="space-y-5 max-w-3xl mx-auto">
      <div>
        <h1 className="text-xl sm:text-2xl font-extrabold text-[#172B3A] dark:text-white flex items-center gap-2">
          <Settings className="h-6 w-6 text-[#0D9F83]" /> Platform Settings
        </h1>
        <p className="text-xs text-slate-500">Support contact, free trial, new shops and what happens when a plan ends</p>
      </div>

      <form onSubmit={handleSave} className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          {FIELDS.map(([field, label, type, rules]) => (
            <label key={field} className="space-y-1">
              <span className="font-bold text-slate-600 dark:text-slate-300">{label}</span>
              <input type={type} {...rules} value={form[field] ?? ''} onChange={(e) => setForm({ ...form, [field]: e.target.value })} className={INPUT} />
            </label>
          ))}
        </div>

        <div className="flex flex-col gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
          {SWITCHES.map(([field, label]) => (
            <label key={field} className="flex items-center gap-2 font-semibold">
              <input type="checkbox" checked={Boolean(form[field])} onChange={(e) => setForm({ ...form, [field]: e.target.checked })} />
              {label}
            </label>
          ))}
        </div>
        {error && <p role="alert" className="text-xs font-bold text-rose-600">{error}</p>}

        <button type="submit" className="inline-flex items-center gap-1.5 rounded-xl bg-[#064E43] px-5 py-2.5 text-xs font-bold text-white hover:bg-[#0D9F83]">
          <Save className="h-4 w-4" />
          {saved ? 'Saved!' : 'Save Platform Settings'}
        </button>
      </form>
    </div>
  );
}
