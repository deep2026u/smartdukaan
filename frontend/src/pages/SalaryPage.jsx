import { useEffect, useRef, useState } from 'react';
import { useDispatch } from 'react-redux';
import { CalendarDays, ChevronLeft, ChevronRight, Pencil, Trash2, Wallet, X } from 'lucide-react';
import { salaryApi } from '../services/api';
import { newTxnId } from '../services/db';
import { showToast } from '../store/uiSlice';
import { formatINR, localDay } from '../utils/formatters';
import { useAutoRefresh } from '../utils/useAutoRefresh';
import { tr, useLang } from '../utils/i18n';

const ACTIONS = [
  { type: 'payment', label: 'Pay Salary' },
  { type: 'advance', label: 'Advance' },
  { type: 'bonus', label: 'Bonus' },
  { type: 'deduction', label: 'Cut money' },
];
const ENTRY_LABEL = { payment: 'Salary paid', advance: 'Advance', bonus: 'Bonus', deduction: 'Deduction' };
const NEXT_MARK = { auto: 'present', present: 'half', half: 'absent', absent: 'auto' };
const DAY_STYLE = {
  present: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300',
  half: 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300',
  absent: 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300',
};
const CARD = 'rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900';
const INPUT =
  'w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm focus:border-teal-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white';

function shiftMonth(month, by) {
  const [y, m] = month.split('-').map(Number);
  return localDay(new Date(y, m - 1 + by, 1)).slice(0, 7);
}
const monthName = (month) =>
  new Date(`${month}-01T00:00:00`).toLocaleDateString(tr('en-IN'), { month: 'long', year: 'numeric' });

function Line({ label, value, strong = false, tone = '' }) {
  return (
    <div className={`flex justify-between gap-3 ${strong ? 'border-t border-slate-200 pt-1.5 font-extrabold text-slate-900 dark:border-slate-700 dark:text-white' : 'text-slate-600 dark:text-slate-300'}`}>
      <span>{label}</span>
      <span className={`whitespace-nowrap font-semibold ${tone}`}>{value}</span>
    </div>
  );
}

function AttendanceGrid({ row, month, today, onMark }) {
  const [y, m] = month.split('-').map(Number);
  const total = new Date(y, m, 0).getDate();
  return (
    <div className="space-y-2 border-t border-slate-100 pt-3 dark:border-slate-800">
      <p className="text-xs text-slate-500">
        {tr('Days with a login or a bill show as present. Tap a day to change it: present → half day → absent → automatic. Days you set yourself have a border.')}
      </p>
      <div className="grid grid-cols-7 gap-1.5 sm:grid-cols-10">
        {Array.from({ length: total }, (_, i) => {
          const day = `${month}-${String(i + 1).padStart(2, '0')}`;
          const status = row.days[day];
          const isMarked = row.markedDays.includes(day);
          return (
            <button
              key={day}
              type="button"
              disabled={day > today}
              aria-label={`${day}: ${status || 'no record'}`}
              onClick={() => onMark(day, NEXT_MARK[isMarked ? status : 'auto'])}
              className={`rounded-lg border-2 py-1.5 text-center text-xs font-bold disabled:opacity-35 ${
                isMarked ? 'border-slate-500 dark:border-slate-300' : 'border-transparent'
              } ${DAY_STYLE[status] || 'bg-slate-100 text-slate-500 dark:bg-slate-800'}`}
            >
              {i + 1}
              <span className="block text-xs font-semibold">
                {{ present: 'P', half: '½', absent: 'A' }[status] || '–'}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export default function SalaryPage() {
  useLang();
  const dispatch = useDispatch();
  const [month, setMonth] = useState(() => localDay(new Date()).slice(0, 7));
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [openId, setOpenId] = useState('');
  const [form, setForm] = useState(null); // { kind: 'rate' | 'entry', row, ... }
  const [saving, setSaving] = useState(false);
  const busy = useRef(false);
  const shownMonth = useRef(month);

  async function load() {
    const wanted = shownMonth.current;
    try {
      const res = await salaryApi.month(wanted);
      if (wanted !== shownMonth.current) return; // the owner moved to another month meanwhile
      setData(res.data);
      setError('');
    } catch (err) {
      if (wanted !== shownMonth.current) return;
      setError(err.response?.data?.message || tr('Salary needs the internet. Please try again.'));
    }
  }

  useEffect(() => {
    shownMonth.current = month;
    load();
  }, [month]);
  useAutoRefresh(load);

  /** Runs one change at a time, then shows the recalculated month. */
  async function save(change, message) {
    if (busy.current) return false;
    busy.current = true;
    setSaving(true);
    try {
      await change();
      if (message) dispatch(showToast({ message, type: 'success' }));
      return true;
    } catch (err) {
      dispatch(
        showToast({
          message: err.response?.data?.message || tr('Not saved. Check your internet and try again.'),
          type: 'error',
        })
      );
      return false;
    } finally {
      await load();
      busy.current = false;
      setSaving(false);
    }
  }

  function openRate(row) {
    setForm({ kind: 'rate', row, type: row.rate?.type || 'monthly', amount: row.rate?.amount || '' });
  }

  function openEntry(row, type) {
    setForm({
      kind: 'entry',
      row,
      type,
      amount: type === 'payment' && row.due > 0 ? row.due : '',
      mode: 'cash',
      note: '',
      clientTxnId: newTxnId('sal'), // the same id is used if the owner presses Save again
    });
  }

  async function handleSubmit(e) {
    e.preventDefault();
    const { kind, row, type, amount, mode, note, clientTxnId } = form;
    const isMoney = type === 'payment' || type === 'advance';
    const saved = await (kind === 'rate'
      ? save(() => salaryApi.setRate(row.staff._id, { type, amount, month }), tr('Salary saved for {0}', row.staff.name))
      : save(
          () =>
            salaryApi.addEntry(row.staff._id, {
              month, type, amount, note, clientTxnId, ...(isMoney ? { mode } : {}),
            }),
          tr('{0} saved for {1}', tr(ENTRY_LABEL[type]), row.staff.name)
        ));
    if (saved) setForm(null);
  }

  function handleRemove(row, entry) {
    const cashNote = entry.mode === 'cash' ? ` ${tr('Its entry in Cash & Expenses is removed too.')}` : '';
    if (!window.confirm(tr('Delete {0} of {1} for {2}?{3}', tr(ENTRY_LABEL[entry.type]), formatINR(entry.amount), row.staff.name, cashNote))) return;
    save(() => salaryApi.removeEntry(entry._id), tr('Entry deleted'));
  }

  const isReady = data?.month === month;

  return (
    <div className="mx-auto max-w-5xl space-y-5 p-4 sm:p-6">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-extrabold text-slate-900 sm:text-2xl dark:text-white">
            <Wallet className="h-6 w-6 text-teal-600" />
            {tr('Staff Salary')}
          </h1>
          <p className="text-xs text-slate-500 sm:text-sm">{tr('What each cashier earned, was paid, and is still to get')}</p>
        </div>
        <div className="flex items-center gap-1">
          <button type="button" aria-label={tr('Previous month')} onClick={() => setMonth(shiftMonth(month, -1))} className={`${CARD} p-2.5`}>
            <ChevronLeft className="h-4 w-4" />
          </button>
          <span className={`${CARD} min-w-40 px-4 py-2 text-center text-sm font-bold text-slate-900 dark:text-white`}>
            {monthName(month)}
          </span>
          <button type="button" aria-label={tr('Next month')} onClick={() => setMonth(shiftMonth(month, 1))} className={`${CARD} p-2.5`}>
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </div>

      {error && (
        <p role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 p-3 text-xs font-semibold text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300">
          {error}
        </p>
      )}
      {!isReady && !error && <p className="py-10 text-center text-xs text-slate-400">{tr('Please wait...')}</p>}

      {isReady && (
        <>
          <div className="grid grid-cols-3 gap-3">
            {[
              ['Total salary', data.totals.net, 'text-slate-900 dark:text-white'],
              ['Paid', data.totals.paid, 'text-emerald-600'],
              ['Still to pay', data.totals.due, data.totals.due > 0 ? 'text-amber-600' : 'text-emerald-600'],
            ].map(([label, value, tone]) => (
              <div key={label} className={`${CARD} p-3.5`}>
                <p className="text-xs font-semibold text-slate-500">{tr(label)}</p>
                <p className={`text-lg font-extrabold sm:text-2xl ${tone}`}>{formatINR(value)}</p>
              </div>
            ))}
          </div>

          {data.rows.length === 0 && (
            <p className={`${CARD} py-10 text-center text-xs text-slate-500`}>
              {tr('No cashiers for this month. Add them under Staff.')}
            </p>
          )}

          <div className="grid gap-4 lg:grid-cols-2">
            {data.rows.map((row) => {
              const { staff, rate } = row;
              const isDaily = rate?.type === 'daily';
              return (
                <section key={staff._id} aria-label={staff.name} className={`${CARD} space-y-3 self-start p-4`}>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h2 className="text-sm font-bold text-slate-900 dark:text-white">{staff.name}</h2>
                      <p className="text-xs text-slate-500">
                        {staff.removed
                          ? tr('This person was removed. Only payments are shown.')
                          : tr('Counter {0} • {1} {2} • {3} sales{4}', staff.assignedCounter, row.billCount, row.billCount === 1 ? 'bill' : 'bills', formatINR(row.salesTotal), staff.isActive ? '' : ` ${tr('• Stopped')}`)}
                      </p>
                    </div>
                    {!staff.removed && (
                      <button
                        type="button"
                        onClick={() => openRate(row)}
                        className="flex shrink-0 items-center gap-1 rounded-xl border border-slate-200 px-2.5 py-1.5 text-xs font-bold text-teal-700 dark:border-slate-700 dark:text-teal-300"
                      >
                        <Pencil className="h-3 w-3" />
                        {rate ? `${formatINR(rate.amount)}/${isDaily ? 'day' : 'month'}` : tr('Set salary')}
                      </button>
                    )}
                  </div>

                  <div className="space-y-1.5 text-xs">
                    {rate && (
                      <>
                        <Line
                          label={isDaily ? tr('{0} days{1} × {2}', row.present, row.half ? ` ${tr('+ {0} half', row.half)}` : '', formatINR(row.perDay)) : tr('Monthly salary')}
                          value={formatINR(row.base)}
                        />
                        {row.absentCut > 0 && (
                          <Line
                            label={tr('Absent {0}{1} ({2}/day)', row.absent, row.half ? tr(', half days {0}', row.half) : '', formatINR(row.perDay))}
                            value={`-${formatINR(row.absentCut)}`}
                            tone="text-rose-600"
                          />
                        )}
                      </>
                    )}
                    {row.bonus > 0 && <Line label={tr('Bonus')} value={`+${formatINR(row.bonus)}`} tone="text-emerald-600" />}
                    {row.deduction > 0 && <Line label={tr('Money cut')} value={`-${formatINR(row.deduction)}`} tone="text-rose-600" />}
                    {!staff.removed && <Line label={tr('Salary for the month')} value={formatINR(row.net)} strong />}
                    {row.advance > 0 && <Line label={tr('Advance given')} value={`-${formatINR(row.advance)}`} />}
                    {row.paid > 0 && <Line label={tr('Paid')} value={`-${formatINR(row.paid)}`} />}
                    {!staff.removed && (
                      <Line
                        label={row.due < 0 ? tr('Paid extra') : tr('Still to pay')}
                        value={formatINR(Math.abs(row.due))}
                        strong
                        tone={row.due > 0 ? 'text-amber-600' : 'text-emerald-600'}
                      />
                    )}
                  </div>

                  {!staff.removed && (
                    <div className="flex flex-wrap gap-1.5">
                      {ACTIONS.map(({ type, label }) => (
                        <button
                          key={type}
                          type="button"
                          disabled={type === 'payment' && row.due <= 0}
                          onClick={() => openEntry(row, type)}
                          className={`rounded-xl px-3 py-2 text-xs font-bold disabled:opacity-40 ${
                            type === 'payment'
                              ? 'bg-teal-600 text-white hover:bg-teal-700'
                              : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200'
                          }`}
                        >
                          {tr(label)}
                        </button>
                      ))}
                      <button
                        type="button"
                        aria-expanded={openId === staff._id}
                        onClick={() => setOpenId(openId === staff._id ? '' : staff._id)}
                        className="flex items-center gap-1 rounded-xl bg-slate-100 px-3 py-2 text-xs font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-200"
                      >
                        <CalendarDays className="h-3.5 w-3.5" />
                        {tr('Attendance')}
                      </button>
                    </div>
                  )}

                  {openId === staff._id && (
                    <AttendanceGrid
                      row={row}
                      month={month}
                      today={data.today}
                      onMark={(day, status) => save(() => salaryApi.markDay(staff._id, { day, status }))}
                    />
                  )}

                  {row.entries.length > 0 && (
                    <ul className="divide-y divide-slate-100 border-t border-slate-100 text-xs dark:divide-slate-800 dark:border-slate-800">
                      {row.entries.map((entry) => (
                        <li key={entry._id} className="flex items-center justify-between gap-2 py-2">
                          <span className="min-w-0 text-slate-600 dark:text-slate-300">
                            <strong>{tr(ENTRY_LABEL[entry.type])}</strong>
                            {entry.mode && ` (${entry.mode === 'bank' ? 'Bank' : entry.mode.toUpperCase()})`} • {entry.entryDate}
                            {entry.note && ` • ${entry.note}`}
                          </span>
                          <span className="flex shrink-0 items-center gap-2 font-bold text-slate-900 dark:text-white">
                            {formatINR(entry.amount)}
                            <button type="button" aria-label={tr('Delete {0}', tr(ENTRY_LABEL[entry.type]))} onClick={() => handleRemove(row, entry)} className="p-1 text-slate-400 hover:text-rose-600">
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              );
            })}
          </div>
        </>
      )}

      {form && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <form
            onSubmit={handleSubmit}
            role="dialog"
            aria-modal="true"
            aria-label={form.kind === 'rate' ? tr('Set salary') : tr(ENTRY_LABEL[form.type])}
            className="w-full max-w-sm space-y-3 rounded-3xl bg-white p-5 shadow-2xl dark:bg-slate-900"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                {form.kind === 'rate' ? tr('Set salary') : tr(ENTRY_LABEL[form.type])}: {form.row.staff.name}
              </h2>
              <button type="button" aria-label={tr('Close')} onClick={() => setForm(null)} className="text-slate-400">
                <X className="h-5 w-5" />
              </button>
            </div>

            {form.kind === 'rate' && (
              <select aria-label={tr('Salary type')} value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })} className={INPUT}>
                <option value="monthly">{tr('Per month (cut for days marked absent)')}</option>
                <option value="daily">{tr('Per day worked')}</option>
              </select>
            )}
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
              {tr('Amount (₹)')}
              <input
                type="number"
                min="0.01"
                step="0.01"
                required
                autoFocus
                value={form.amount}
                onChange={(e) => setForm({ ...form, amount: e.target.value })}
                className={`${INPUT} mt-1`}
              />
            </label>
            {(form.type === 'payment' || form.type === 'advance') && (
              <>
                <select aria-label={tr('Paid by')} value={form.mode} onChange={(e) => setForm({ ...form, mode: e.target.value })} className={INPUT}>
                  <option value="cash">{tr('Cash from drawer')}</option>
                  <option value="upi">{tr('UPI')}</option>
                  <option value="bank">{tr('Bank transfer')}</option>
                </select>
                {form.mode === 'cash' && (
                  <p className="text-xs text-slate-500">{tr('This is also added to Cash & Expenses.')}</p>
                )}
              </>
            )}
            {form.kind === 'entry' && (
              <input
                type="text"
                maxLength={200}
                value={form.note}
                onChange={(e) => setForm({ ...form, note: e.target.value })}
                placeholder={tr('Note (Optional)')}
                className={INPUT}
              />
            )}
            {form.kind === 'rate' && (
              <p className="text-xs text-slate-500">
                {tr('Applies from {0} onwards. Earlier months do not change.', monthName(month))}
              </p>
            )}
            <button type="submit" disabled={saving} className="w-full rounded-2xl bg-teal-600 py-3 text-sm font-bold text-white hover:bg-teal-700 disabled:opacity-60">
              {saving ? tr('Saving...') : tr('Save')}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
