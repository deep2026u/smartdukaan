import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { LifeBuoy, Send } from 'lucide-react';
import { superAdminApi } from '../services/adminApi';
import { formatDateTime } from '../utils/formatters';
import { errorText } from './csv';

const LABEL = { open: 'needs answer', in_progress: 'in progress', waiting: 'answered' };
const PRIORITIES = ['low', 'medium', 'high', 'urgent'];

export default function AdminSupportPage() {
  const [tickets, setTickets] = useState([]);
  const [selected, setSelected] = useState(null);
  const [reply, setReply] = useState('');
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');

  async function loadTickets() {
    try {
      const { data } = await superAdminApi.listTickets({ status });
      setTickets(data.tickets || []);
      // Show an answer the owner sent while this ticket was open here
      setSelected((now) => data.tickets.find((t) => t._id === now?._id) || now);
      setError('');
    } catch (err) {
      setError(errorText(err, 'Could not load tickets. Check your internet.'));
    }
  }

  useEffect(() => {
    loadTickets();
    const timer = setInterval(loadTickets, 60000);
    return () => clearInterval(timer);
  }, [status]);

  async function handleUpdate(changes) {
    if (!selected) return;
    try {
      const { data } = await superAdminApi.updateTicket(selected._id, changes);
      if (changes.reply) setReply('');
      setSelected(data.ticket);
      window.dispatchEvent(new Event('sd:admin-changed'));
      loadTickets();
    } catch (err) {
      setError(errorText(err, 'Not saved. Please try again.'));
    }
  }

  return (
    <div className="space-y-4 max-w-7xl mx-auto">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-[#172B3A] dark:text-white flex items-center gap-2">
            <LifeBuoy className="h-6 w-6 text-[#0D9F83]" /> Support Tickets
          </h1>
          <p className="text-xs text-slate-500">Owners write from Help in their web app and read your answer there</p>
        </div>
        <select value={status} onChange={(e) => setStatus(e.target.value)} className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold dark:border-slate-700 dark:bg-slate-900">
          <option value="">All Status</option>
          <option value="open">Needs answer</option>
          <option value="in_progress">In Progress</option>
          <option value="waiting">Answered</option>
          <option value="resolved">Resolved</option>
          <option value="closed">Closed</option>
        </select>
      </div>

      {error && <p role="alert" className="text-xs font-bold text-rose-600">{error}</p>}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="rounded-2xl border border-slate-200 bg-white divide-y divide-slate-100 dark:border-slate-800 dark:bg-slate-900 dark:divide-slate-800">
          {tickets.length === 0 ? (
            <p className="py-12 text-center text-xs text-slate-400">No support tickets yet.</p>
          ) : (
            tickets.map((t) => (
              <button
                key={t._id}
                type="button"
                onClick={() => { setSelected(t); setReply(''); }}
                className={`w-full text-left p-4 hover:bg-slate-50 dark:hover:bg-slate-800/50 ${selected?._id === t._id ? 'bg-teal-50/50 dark:bg-teal-950/30' : ''}`}
              >
                <div className="flex justify-between text-xs">
                  <span className="font-mono font-bold text-[#064E43] dark:text-[#0D9F83]">{t.ticketId}</span>
                  <span className="uppercase text-[10px] font-bold text-slate-500">{LABEL[t.status] || t.status}</span>
                </div>
                <p className="font-bold text-sm mt-1 truncate">{t.subject}</p>
                <p className="text-[11px] text-slate-400">{t.shopName}</p>
              </button>
            ))
          )}
        </div>

        <div className="lg:col-span-2 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          {!selected ? (
            <p className="py-12 text-center text-xs text-slate-400">Select a ticket to view details and reply.</p>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
                <div>
                  <h2 className="font-extrabold text-base">{selected.subject}</h2>
                  <p className="text-xs text-slate-500">
                    <Link to={`/super-admin/shops/${selected.businessId}`} className="font-bold text-[#0D9F83] hover:underline">{selected.shopName}</Link> • {selected.ownerName} • {formatDateTime(selected.createdAt)}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <select aria-label="Priority" value={selected.priority} onChange={(e) => handleUpdate({ priority: e.target.value })} className="rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-bold capitalize dark:border-slate-700 dark:bg-slate-800">
                    {PRIORITIES.map((p) => <option key={p} value={p}>{p}</option>)}
                  </select>
                  {['in_progress', 'resolved', 'closed'].filter((st) => st !== selected.status).map((st) => (
                    <button key={st} type="button" onClick={() => handleUpdate({ status: st })} className="rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-bold capitalize hover:bg-slate-50 dark:border-slate-700">
                      Mark {st.replace('_', ' ')}
                    </button>
                  ))}
                </div>
              </div>
              <p className="whitespace-pre-line break-words text-xs text-slate-600 dark:text-slate-300">{selected.description}</p>
              <div className="space-y-2 max-h-60 overflow-y-auto">
                {(selected.replies || []).map((r, i) => (
                  <div key={i} className="rounded-xl bg-[#F7F9FA] p-3 text-xs dark:bg-slate-800">
                    <p className="font-bold">{r.senderName} ({r.senderRole === 'owner' ? 'owner' : 'you'}) <span className="text-[10px] text-slate-400">• {formatDateTime(r.createdAt)}</span></p>
                    <p className="mt-0.5 whitespace-pre-line break-words">{r.message}</p>
                  </div>
                ))}
              </div>
              <div className="flex gap-2">
                <input value={reply} maxLength={2000} onChange={(e) => setReply(e.target.value)} placeholder="Write reply..." className="flex-1 rounded-xl border border-slate-200 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800" />
                <button type="button" disabled={!reply.trim()} onClick={() => handleUpdate({ reply: reply.trim() })} className="disabled:opacity-50 inline-flex items-center gap-1 rounded-xl bg-[#064E43] px-4 py-2 text-xs font-bold text-white hover:bg-[#0D9F83]">
                  <Send className="h-3.5 w-3.5" /> Reply
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
