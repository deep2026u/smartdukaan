import { useState } from 'react';
import { Megaphone, Send } from 'lucide-react';
import { supportApi } from '../../services/api';
import { formatDateTime } from '../../utils/formatters';
import { tr } from '../../utils/i18n';

const STATUS = {
  open: 'Sent',
  in_progress: 'Being looked at',
  waiting: 'Answered',
  resolved: 'Solved',
  closed: 'Closed',
};
const INPUT =
  'w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800';
const EMPTY = { subject: '', description: '' };

/** Messages from SmartDukaan, and the owner's own requests for help with the answers. */
export default function SupportInbox({ inbox, reload }) {
  const [form, setForm] = useState(EMPTY);
  const [replies, setReplies] = useState({});
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState(null);

  async function send(action, done) {
    setBusy(true);
    setNote(null);
    try {
      await action();
      done();
      setNote({ ok: true, text: tr('Sent. The answer will show here.') });
      await reload().catch(() => {});
    } catch (err) {
      setNote({ ok: false, text: tr(err.response?.data?.message || 'Not sent. Check your internet and try again.') });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      {inbox.announcements.length > 0 && (
        <section className="space-y-2">
          <h3 className="text-sm font-extrabold">{tr('Messages from SmartDukaan')}</h3>
          {inbox.announcements.map((a) => (
            <div key={a._id} className="rounded-2xl bg-teal-50 p-3 text-sm dark:bg-teal-950/40">
              <p className="flex items-center gap-1.5 font-bold">
                <Megaphone className="h-4 w-4 shrink-0 text-teal-600" />
                {a.title}
              </p>
              <p className="mt-1 whitespace-pre-line break-words text-slate-700 dark:text-slate-300">{a.message}</p>
              <p className="mt-1 text-xs text-slate-500">{formatDateTime(a.createdAt)}</p>
            </div>
          ))}
        </section>
      )}

      <section className="space-y-2">
        <h3 className="text-sm font-extrabold">{tr('Ask SmartDukaan for help')}</h3>
        {inbox.tickets.map((t) => (
          <details key={t._id} className="rounded-2xl border border-slate-200 p-3 text-sm dark:border-slate-700">
            <summary className="cursor-pointer font-bold">
              {t.subject}{' '}
              <span className="ml-1 rounded-full bg-slate-100 px-2 py-0.5 text-xs font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                {tr(STATUS[t.status] || t.status)}
              </span>
            </summary>
            <p className="mt-2 whitespace-pre-line break-words text-slate-700 dark:text-slate-300">{t.description}</p>
            {t.replies.map((r, i) => (
              <div
                key={i}
                className={`mt-2 rounded-xl p-2.5 ${
                  r.senderRole === 'owner' ? 'bg-slate-100 dark:bg-slate-800' : 'bg-teal-50 dark:bg-teal-950/40'
                }`}
              >
                <p className="text-xs font-bold">
                  {r.senderRole === 'owner' ? tr('You') : tr('SmartDukaan')} • {formatDateTime(r.createdAt)}
                </p>
                <p className="whitespace-pre-line break-words">{r.message}</p>
              </div>
            ))}
            <form
              className="mt-2 flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                send(
                  () => supportApi.reply(t._id, replies[t._id]),
                  () => setReplies((all) => ({ ...all, [t._id]: '' }))
                );
              }}
            >
              <input
                required
                maxLength={2000}
                value={replies[t._id] || ''}
                onChange={(e) => setReplies({ ...replies, [t._id]: e.target.value })}
                placeholder={tr('Write a reply')}
                className={INPUT}
              />
              <button type="submit" disabled={busy} title={tr('Send')} className="rounded-xl bg-teal-600 px-3 text-white disabled:opacity-50">
                <Send className="h-4 w-4" />
              </button>
            </form>
          </details>
        ))}
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            send(() => supportApi.create(form), () => setForm(EMPTY));
          }}
        >
          <input
            required
            maxLength={120}
            value={form.subject}
            onChange={(e) => setForm({ ...form, subject: e.target.value })}
            placeholder={tr('What is the problem? e.g. Printer not working')}
            className={INPUT}
          />
          <textarea
            required
            rows={3}
            maxLength={2000}
            value={form.description}
            onChange={(e) => setForm({ ...form, description: e.target.value })}
            placeholder={tr('Tell us what happened')}
            className={INPUT}
          />
          <button type="submit" disabled={busy} className="w-full rounded-xl bg-teal-600 py-2.5 text-sm font-bold text-white hover:bg-teal-700 disabled:opacity-50">
            {busy ? tr('Sending…') : tr('Send')}
          </button>
        </form>
        {note && (
          <p role="status" className={`text-xs font-bold ${note.ok ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-600'}`}>
            {note.text}
          </p>
        )}
      </section>
    </div>
  );
}
