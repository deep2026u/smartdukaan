import { useEffect, useState } from 'react';
import { Megaphone, Send } from 'lucide-react';
import { superAdminApi } from '../services/adminApi';
import { formatDateTime } from '../utils/formatters';

export default function AdminAnnouncementsPage() {
  const [items, setItems] = useState([]);
  const [form, setForm] = useState({
    title: '',
    message: '',
    targetType: 'all',
    targetValue: '',
  });

  async function load() {
    const { data } = await superAdminApi.listAnnouncements();
    setItems(data.announcements || []);
  }

  useEffect(() => {
    load();
  }, []);

  async function handleSubmit(e) {
    e.preventDefault();
    await superAdminApi.createAnnouncement(form);
    setForm({ title: '', message: '', targetType: 'all', targetValue: '' });
    load();
  }

  return (
    <div className="space-y-5 max-w-5xl mx-auto">
      <div>
        <h1 className="text-xl sm:text-2xl font-extrabold text-[#172B3A] dark:text-white flex items-center gap-2">
          <Megaphone className="h-6 w-6 text-[#0D9F83]" /> Announcements & Notifications
        </h1>
        <p className="text-xs text-slate-500">Broadcast updates to all shops, specific plans, or locations</p>
      </div>

      <form onSubmit={handleSubmit} className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <input required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Announcement title *" className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800" />
        <textarea required rows={3} value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} placeholder="Write your message to shop owners... *" className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800" />
        <div className="flex flex-wrap gap-2">
          <select value={form.targetType} onChange={(e) => setForm({ ...form, targetType: e.target.value })} className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold dark:border-slate-700 dark:bg-slate-800">
            <option value="all">All Shops</option>
            <option value="plan">Specific Plan</option>
            <option value="location">Specific State/City</option>
          </select>
          {form.targetType !== 'all' && (
            <input value={form.targetValue} onChange={(e) => setForm({ ...form, targetValue: e.target.value })} placeholder={form.targetType === 'plan' ? 'e.g. basic' : 'e.g. Maharashtra'} className="rounded-xl border border-slate-200 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800" />
          )}
          <button type="submit" className="inline-flex items-center gap-1.5 rounded-xl bg-[#064E43] px-4 py-2 text-xs font-bold text-white hover:bg-[#0D9F83]">
            <Send className="h-3.5 w-3.5" /> Send Announcement
          </button>
        </div>
      </form>

      <div className="rounded-2xl border border-slate-200 bg-white divide-y divide-slate-100 dark:border-slate-800 dark:bg-slate-900 dark:divide-slate-800">
        {items.length === 0 ? (
          <p className="py-10 text-center text-xs text-slate-400">No announcements sent yet.</p>
        ) : (
          items.map((a) => (
            <div key={a._id} className="p-4 text-xs space-y-1">
              <div className="flex justify-between gap-2">
                <p className="font-extrabold text-sm">{a.title}</p>
                <span className="text-[11px] text-slate-400">{formatDateTime(a.createdAt)}</span>
              </div>
              <p className="text-slate-600 dark:text-slate-300">{a.message}</p>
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
