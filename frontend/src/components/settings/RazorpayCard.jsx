import { useCallback, useEffect, useState } from 'react';
import { useDispatch } from 'react-redux';
import { CheckCircle2 } from 'lucide-react';
import { paymentApi } from '../../services/api';
import { razorpayProblem } from '../../services/razorpayQr';
import { refreshShop } from '../../services/shopUpdates';
import { showToast } from '../../store/uiSlice';
import { formatDateTime, formatINR } from '../../utils/formatters';
import { tr } from '../../utils/i18n';

const STEPS = [
  'Open razorpay.com and make an account for your shop. Finish the KYC with your PAN and bank account. The money goes to that bank account.',
  'In Razorpay, ask Support to turn on "QR Codes" for your account. Without it the QR cannot be made.',
  'In Razorpay, open Account & Settings, then API Keys, and generate a Live key.',
  'Copy the Key ID and the Key Secret into the boxes here and tap Turn on. Razorpay shows the secret only once.',
  'Make a bill of ₹1, choose UPI QR and pay it. The bill should finish by itself.',
];

const INPUT =
  'w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm font-mono dark:border-slate-700 dark:bg-slate-800';

/** Owner only: the shop's own Razorpay keys, and money that came without a bill. */
export default function RazorpayCard() {
  const dispatch = useDispatch();
  const [account, setAccount] = useState(null);
  const [unbilled, setUnbilled] = useState([]);
  const [form, setForm] = useState({ keyId: '', keySecret: '' });
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const { data } = await paymentApi.getAccount();
      setAccount(data.razorpay);
      setError('');
      const list = await paymentApi.listUnbilled();
      setUnbilled(list.data.payments);
    } catch (err) {
      setError(err?.response ? razorpayProblem(err) : 'Connect to the internet to see this.');
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function run(work, done) {
    setBusy(true);
    setError('');
    try {
      const { data } = await work();
      setAccount(data.razorpay);
      setForm({ keyId: '', keySecret: '' });
      setEditing(false);
      await refreshShop(dispatch).catch(() => {});
      dispatch(showToast({ message: tr(done), type: 'success' }));
    } catch (err) {
      const { code, message } = err?.response?.data || {};
      setError(code === 'RAZORPAY_KEYS' ? message : razorpayProblem(err));
    } finally {
      setBusy(false);
    }
  }

  function handleSave(e) {
    e.preventDefault();
    run(() => paymentApi.saveAccount(form), 'UPI payments will now confirm by themselves');
  }

  function handleOff() {
    if (!window.confirm(tr('Turn off Razorpay? UPI payments will need the confirm button again.'))) return;
    run(() => paymentApi.removeAccount(), 'Razorpay is off');
  }

  async function handleSettle(payment) {
    if (!window.confirm(tr('Remove {0} from this list? Do this after you made the bill or returned the money.', formatINR(payment.amount)))) return;
    try {
      await paymentApi.settleUnbilled(payment.ref);
      setUnbilled((list) => list.filter((p) => p.ref !== payment.ref));
    } catch (err) {
      setError(razorpayProblem(err));
    }
  }

  const showForm = account && (!account.on || editing);

  return (
    <section className="space-y-4 rounded-3xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
      <div>
        <h2 className="text-sm font-bold text-slate-900 dark:text-white">
          {tr('Bills that finish by themselves after UPI payment (Razorpay)')}
        </h2>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
          {tr('You do not have to use this. Razorpay takes a fee from each payment (usually 2% + GST) and sends the money to your bank later, not at once. Without it, your UPI ID above keeps working free of charge.')}
        </p>
      </div>

      {account?.on && (
        <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-emerald-50 px-4 py-3 dark:bg-emerald-950/40">
          <CheckCircle2 className="h-5 w-5 text-emerald-600" />
          <p className="flex-1 text-sm font-bold text-emerald-800 dark:text-emerald-200">
            {tr('Razorpay is on. Key ending {0}', account.keyEnd)}
          </p>
          <button type="button" disabled={busy} onClick={() => setEditing((v) => !v)} className="rounded-xl border border-emerald-600 px-3 py-2 text-xs font-bold text-emerald-800 dark:text-emerald-200">
            {tr('Change keys')}
          </button>
          <button type="button" disabled={busy} onClick={handleOff} className="rounded-xl border border-rose-500 px-3 py-2 text-xs font-bold text-rose-600 dark:text-rose-400">
            {tr('Turn off')}
          </button>
        </div>
      )}
      {account?.on && account.test && (
        <p className="rounded-2xl bg-rose-600 px-4 py-3 text-sm font-bold text-white">
          {tr('These are TEST keys. Bills will finish, but no real money comes. Put in the Live keys before you sell.')}
        </p>
      )}

      {showForm && (
        <div className="grid gap-5 md:grid-cols-2">
          <ol className="list-decimal space-y-2 pl-5 text-sm text-slate-700 dark:text-slate-200">
            {STEPS.map((step) => (
              <li key={step}>{tr(step)}</li>
            ))}
          </ol>
          <form onSubmit={handleSave} className="space-y-3" autoComplete="off">
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
              Key ID
              <input
                type="text"
                value={form.keyId}
                placeholder="rzp_live_..."
                autoCapitalize="none"
                autoComplete="off"
                spellCheck={false}
                onChange={(e) => setForm({ ...form, keyId: e.target.value })}
                className={`mt-1 ${INPUT}`}
              />
            </label>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
              Key Secret
              <input
                type="password"
                value={form.keySecret}
                autoComplete="new-password"
                onChange={(e) => setForm({ ...form, keySecret: e.target.value })}
                className={`mt-1 ${INPUT}`}
              />
            </label>
            <p className="text-xs text-slate-500">
              {tr('The secret is kept locked on the server and is never shown again. Do not send it to anyone.')}
            </p>
            <button
              type="submit"
              disabled={busy || !form.keyId.trim() || !form.keySecret.trim()}
              className="rounded-2xl bg-teal-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-teal-700 disabled:opacity-50"
            >
              {busy ? tr('Checking with Razorpay...') : tr('Turn on')}
            </button>
          </form>
        </div>
      )}
      {error && <p className="text-sm font-semibold text-rose-600 dark:text-rose-400">{tr(error)}</p>}

      {unbilled.length > 0 && (
        <div className="space-y-2 rounded-2xl border border-amber-300 bg-amber-50 p-4 dark:border-amber-800 dark:bg-amber-950/40">
          <h3 className="text-sm font-bold text-amber-900 dark:text-amber-200">{tr('Money that came without a bill')}</h3>
          <p className="text-xs text-amber-900 dark:text-amber-200">
            {tr('Make the bill, or return the money from the Razorpay website. Then remove it from here.')}
          </p>
          {unbilled.map((p) => (
            <div key={p.ref} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white px-3 py-2 text-xs dark:bg-slate-900">
              <span className="font-bold">
                {formatINR(p.amount)}
                {p.test && ` (${tr('Test')})`}
              </span>
              <span>{formatDateTime(p.paidAt)}</span>
              <span>{p.counterCode}</span>
              <span className="font-mono text-slate-500">{p.paymentId}</span>
              <button type="button" onClick={() => handleSettle(p)} className="font-bold text-teal-700 dark:text-teal-300">
                {tr('Done')}
              </button>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
