import { useEffect, useRef, useState } from 'react';
import { useDispatch } from 'react-redux';
import { Plus, Trash2, Wallet } from 'lucide-react';
import {
  addCashEntry,
  db,
  deleteCashEntry,
  loadCashEntries,
  pullLatestFromCloud,
  uploadNow,
} from '../services/db';
import { cashInDrawer, isLiveBill, isUdhaarPayment, moneyReceived } from '../utils/cash';
import { formatDateTime, formatINR } from '../utils/formatters';
import { showToast } from '../store/uiSlice';
import { useAutoRefresh } from '../utils/useAutoRefresh';
import { tr, useLang } from '../utils/i18n';

const EMPTY = { type: 'out', amount: '', note: '' };

export default function ExpensesPage() {
  useLang();
  const dispatch = useDispatch();
  const [entries, setEntries] = useState([]);
  const [cashReceived, setCashReceived] = useState(0);
  const [form, setForm] = useState(EMPTY);
  const [saving, setSaving] = useState(false);
  const [shown, setShown] = useState(20);

  const lastLoad = useRef(0);

  async function load(pull = false) {
    const id = ++lastLoad.current;
    if (pull) await pullLatestFromCloud().catch(() => {});
    const [bills, txns, cash] = await Promise.all([
      db.bills.toArray(),
      db.udhaarTransactions.toArray(),
      loadCashEntries({ online: pull }),
    ]);
    if (id !== lastLoad.current) return; // a newer load has started
    setCashReceived(moneyReceived(bills.filter(isLiveBill), txns.filter(isUdhaarPayment)).cash);
    setEntries(cash);
  }

  useEffect(() => {
    load().then(() => load(true));
  }, []);
  useAutoRefresh(() => load(true));

  async function handleSave(e) {
    e.preventDefault();
    const amount = Number(form.amount);
    if (!(amount > 0) || saving) return;
    setSaving(true);
    try {
      await addCashEntry({
        type: form.type,
        category: { out: 'expense', in: 'other_in', opening: 'opening_float' }[form.type],
        amount,
        note: form.note.trim(),
        counterCode: 'OWNER',
      });
      const problem = await uploadNow();
      dispatch(
        showToast(problem ? { message: problem, type: 'error' } : { message: tr('Saved'), type: 'success' })
      );
      setForm(EMPTY);
      await load(true);
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(entry) {
    if (!window.confirm(tr('Delete this {0} entry?', formatINR(entry.amount)))) return;
    await deleteCashEntry(entry);
    const problem = await uploadNow();
    if (problem) dispatch(showToast({ message: problem, type: 'error' }));
    await load(true);
  }

  const drawer = cashInDrawer(cashReceived, entries);
  const field =
    'w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-semibold focus:border-teal-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800';

  return (
    <div className="p-4 sm:p-6 max-w-5xl mx-auto space-y-5">
      <div>
        <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
          <Wallet className="h-6 w-6 text-teal-600" />
          {tr('Cash & Expenses')}
        </h1>
        <p className="text-sm text-slate-500">{tr('Write down money you spend, and see how much cash the shop should have')}</p>
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <p className="text-sm font-semibold text-slate-500">{tr('Cash in drawer')}</p>
        <p className="mt-1 text-3xl font-extrabold text-slate-900 dark:text-white">{formatINR(drawer.net)}</p>
        <div className="mt-3 grid grid-cols-1 sm:grid-cols-3 gap-2 text-sm">
          <p className="rounded-xl bg-slate-50 px-3 py-2 dark:bg-slate-800">
            <span className="text-slate-500">{tr('Cash from customers')}</span>
            <strong className="block text-slate-900 dark:text-white">{formatINR(cashReceived)}</strong>
          </p>
          <p className="rounded-xl bg-emerald-50 px-3 py-2 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">
            <span>{tr('Cash put in')}</span>
            <strong className="block">+ {formatINR(drawer.cashIn)}</strong>
          </p>
          <p className="rounded-xl bg-rose-50 px-3 py-2 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300">
            <span>{tr('Spent or taken out')}</span>
            <strong className="block">- {formatINR(drawer.cashOut)}</strong>
          </p>
        </div>
      </div>

      <form
        onSubmit={handleSave}
        className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3 dark:border-slate-800 dark:bg-slate-900"
      >
        <h2 className="text-base font-bold text-slate-900 dark:text-white">{tr('Add an entry')}</h2>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          {[
            { id: 'out', label: tr('Money spent') },
            { id: 'in', label: tr('Cash put in') },
            { id: 'opening', label: tr('Opening cash') },
          ].map((o) => (
            <button
              key={o.id}
              type="button"
              onClick={() => setForm({ ...form, type: o.id })}
              className={`rounded-xl border px-3 py-2.5 text-sm font-bold transition ${
                form.type === o.id
                  ? 'border-teal-600 bg-teal-600 text-white'
                  : 'border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
              }`}
            >
              {o.label}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-[180px_1fr_auto] gap-2">
          <input
            type="number"
            min="0.01"
            step="0.01"
            required
            value={form.amount}
            onChange={(e) => setForm({ ...form, amount: e.target.value })}
            placeholder={tr('Amount (₹) *')}
            className={field}
          />
          <input
            type="text"
            value={form.note}
            onChange={(e) => setForm({ ...form, note: e.target.value })}
            placeholder={tr('What for? e.g. electricity, tea, rent')}
            className={field}
          />
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-teal-600 px-6 py-2.5 text-sm font-bold text-white hover:bg-teal-700 disabled:opacity-50"
          >
            <Plus className="h-4 w-4" />
            {tr('Save')}
          </button>
        </div>
      </form>

      <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <h2 className="text-base font-bold text-slate-900 dark:text-white mb-2">{tr('All entries')}</h2>
        {entries.length === 0 ? (
          <p className="py-6 text-center text-sm text-slate-500">
            {tr('Nothing here yet. Add your first expense above.')}
          </p>
        ) : (
          entries.slice(0, shown).map((entry) => (
            <div
              key={entry._id}
              className="flex items-center justify-between gap-3 border-t border-slate-100 py-3 dark:border-slate-800"
            >
              <div className="min-w-0">
                <p className="text-sm font-bold text-slate-800 dark:text-slate-100 truncate">
                  {entry.note ||
                    (entry.type === 'out' ? tr('Money spent') : entry.type === 'opening' ? tr('Opening cash') : tr('Cash put in'))}
                </p>
                <p className="text-xs text-slate-500">{formatDateTime(entry.createdAt)}</p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className={`text-sm font-extrabold ${entry.type === 'out' ? 'text-rose-600' : 'text-emerald-600'}`}>
                  {entry.type === 'out' ? '-' : '+'} {formatINR(entry.amount)}
                </span>
                <button
                  type="button"
                  title={tr('Delete')}
                  onClick={() => handleDelete(entry)}
                  className="rounded-lg p-2 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>
          ))
        )}
        {entries.length > shown && (
          <button
            type="button"
            onClick={() => setShown(shown + 20)}
            className="mt-2 w-full rounded-xl border border-slate-200 py-2.5 text-sm font-bold text-slate-600 dark:border-slate-700 dark:text-slate-300"
          >
            {tr('Show more')}
          </button>
        )}
      </div>
    </div>
  );
}
