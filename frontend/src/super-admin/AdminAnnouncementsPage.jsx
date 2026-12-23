import { useEffect, useState } from 'react';
import { Megaphone, Send, Trash2 } from 'lucide-react';
import { superAdminApi } from '../services/adminApi';
import { formatDateTime } from '../utils/formatters';
import { errorText } from './csv';

const HINT = { location: 'State or city, e.g. Pune', shops: 'Shop IDs, separated by commas' };

export default function AdminAnnouncementsPage() {
  const [items, setItems] = useState([]);
  const [plans, setPlans] = useState([]);
  const [note, setNote] = useState(null);
  const [sending, setSending] = useState(false);
  const [form, setForm] = useState({
    title: '',
    message: '',
    targetType: 'all',
    targetValue: '',
  });

  async function load() {
    try {
      const { data } = await superAdminApi.listAnnouncements();
      setItems(data.announcements || []);
    } catch (err) {
      setNote({ ok: false, text: errorText(err, 'Could not load announcements. Check your internet.') });
    }
  }

  useEffect(() => {
    load();
    superAdminApi.listPlans().then(({ data }) => setPlans(data.plans || [])).catch(() => {});
  }, []);

  async function handleSubmit(e) {
    e.preventDefault();
    setSending(true);
    setNote(null);
    try {
      const { data } = await superAdminApi.createAnnouncement(form);
      setForm({ title: '', message: '', targetType: 'all', targetValue: '' });
      setNote({ ok: true, text: `Sent to ${data.announcement.sentCount} shop(s).` });
      load();
    } catch (err) {
      setNote({ ok: false, text: errorText(err, 'Not sent. Please try again.') });
    } finally {
      setSending(false);
    }
  }

  async function remove(a) {
    if (!window.confirm(`Remove "${a.title}"? Shop owners will no longer see it.`)) return;
    try {
      await superAdminApi.deleteAnnouncement(a._id);
    } catch (err) {
      setNote({ ok: false, text: errorText(err, 'Not removed. Please try again.') });
    }
    load();
  }

  return (
    <div className="space-y-5 max-w-5xl mx-auto">
      <div>
        <h1 className="text-xl sm:text-2xl font-extrabold text-[#172B3A] dark:text-white flex items-center gap-2">
          <Megaphone className="h-6 w-6 text-[#0D9F83]" /> Announcements & Notifications
        </h1>
        <p className="text-xs text-slate-500">Shop owners see these under Help in their web app for 60 days, with a red number until they open it</p>
      </div>

      <form onSubmit={handleSubmit} className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <input required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Announcement title *" className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800" />
        <textarea required rows={3} value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} placeholder="Write your message to shop owners... *" className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800" />
        <div className="flex flex-wrap gap-2">
          <select value={form.targetType} onChange={(e) => setForm({ ...form, targetType: e.target.value, targetValue: '' })} className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold dark:border-slate-700 dark:bg-slate-800">
            <option value="all">All Shops</option>
            <option value="plan">Specific Plan</option>
            <option value="location">Specific State/City</option>
            <option value="shops">Specific Shops</option>
          </select>
          {form.targetType === 'plan' && (
            <select required aria-label="Plan" value={form.targetValue} onChange={(e) => setForm({ ...form, targetValue: e.target.value })} className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold dark:border-slate-700 dark:bg-slate-800">
              <option value="">Choose a plan</option>
              <option value="trial">Free trial</option>
              {plans.map((p) => (
                <option key={p.code} value={p.code.toLowerCase()}>{p.name}</option>
              ))}
            </select>
          )}
          {HINT[form.targetType] && (
            <input required value={form.targetValue} onChange={(e) => setForm({ ...form, targetValue: e.target.value })} placeholder={HINT[form.targetType]} className="min-w-56 rounded-xl border border-slate-200 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800" />
          )}
          <button type="submit" disabled={sending} className="disabled:opacity-50 inline-flex items-center gap-1.5 rounded-xl bg-[#064E43] px-4 py-2 text-xs font-bold text-white hover:bg-[#0D9F83]">
            <Send className="h-3.5 w-3.5" /> Send Announcement
          </button>
        </div>
        {note && <p role="status" className={`text-xs font-bold ${note.ok ? 'text-[#0D9F83]' : 'text-rose-600'}`}>{note.text}</p>}
      </form>

      <div className="rounded-2xl border border-slate-200 bg-white divide-y divide-slate-100 dark:border-slate-800 dark:bg-slate-900 dark:divide-slate-800">
        {items.length === 0 ? (
          <p className="py-10 text-center text-xs text-slate-400">No announcements sent yet.</p>
        ) : (
          items.map((a) => (
            <div key={a._id} className="p-4 text-xs space-y-1">
              <div className="flex justify-between gap-2">
                <p className="font-extrabold text-sm">{a.title}</p>
                <span className="flex shrink-0 items-center gap-2 text-[11px] text-slate-400">
                  {formatDateTime(a.createdAt)}
                  <button type="button" title="Remove" onClick={() => remove(a)} className="rounded-lg p-1 text-rose-600 hover:bg-rose-50">
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </span>
              </div>
              <p className="whitespace-pre-line break-words text-slate-600 dark:text-slate-300">{a.message}</p>
              <p className="text-[11px] text-[#0D9F83] font-semibold">
                Target: {a.targetType} {a.targetValue ? `(${a.targetValue})` : ''} • {a.sentCount} shop(s)
              </p>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
