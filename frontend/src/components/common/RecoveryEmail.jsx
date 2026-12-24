import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useDispatch } from 'react-redux';
import { KeyRound, MailCheck } from 'lucide-react';
import { authApi } from '../../services/api';
import { showToast } from '../../store/uiSlice';
import { tr, useLang } from '../../utils/i18n';

const INPUT =
  'w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm focus:border-teal-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800';

/** What the server knows about this owner's password recovery; null until it answers. */
function useRecovery(enabled) {
  const [info, setInfo] = useState(null);
  useEffect(() => {
    if (enabled) authApi.recovery().then(({ data }) => setInfo(data)).catch(() => {});
  }, [enabled]);
  return [info, setInfo];
}

/** Dashboard reminder for an owner who could not reset a forgotten password. */
export function RecoveryReminder({ isOwner }) {
  const [info] = useRecovery(isOwner && Boolean(localStorage.getItem('sd_token')));
  if (!info?.emailReady || info.email || info.smsReady) return null;
  return (
    <Link
      to="/settings?tab=password"
      className="flex items-center gap-2 rounded-2xl border border-amber-200 bg-amber-50 p-3 text-sm font-semibold text-amber-900 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200"
    >
      <KeyRound className="h-4 w-4 shrink-0" />
      {tr('Add a recovery email, so you can get back in if you forget your password.')}
    </Link>
  );
}

/** Settings card: saves the email that receives password reset codes. Hidden until email is set up. */
export default function RecoveryEmail() {
  useLang();
  const dispatch = useDispatch();
  const [info, setInfo] = useRecovery(true);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [sentTo, setSentTo] = useState('');
  const [otp, setOtp] = useState('');
  const [busy, setBusy] = useState(false);

  if (!info?.emailReady) return null;

  async function submit(e) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      if (!sentTo) {
        const { data } = await authApi.askRecoveryEmail({ email, password });
        setSentTo(data.sentTo.join(', '));
        setPassword('');
      } else {
        const { data } = await authApi.confirmRecoveryEmail({ otp });
        setInfo({ ...info, email: data.email });
        setSentTo('');
        setEmail('');
        setOtp('');
        dispatch(showToast({ message: tr('Recovery email saved'), type: 'success' }));
      }
    } catch (err) {
      dispatch(
        showToast({ message: tr(err.response?.data?.message || 'Not saved. This needs the internet.'), type: 'error' })
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      onSubmit={submit}
      className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm space-y-3 dark:border-slate-800 dark:bg-slate-900"
    >
      <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
        <MailCheck className="h-4 w-4 text-teal-600" />
        {tr('Recovery email')}
      </h2>
      <p className="text-xs text-slate-500">
        {info.email
          ? tr('If you forget your password, a code goes to {0}.', info.email)
          : tr('If you forget your password, we send a code to this email.')}
      </p>
      {sentTo ? (
        <>
          <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">{tr('Code sent to {0}', sentTo)}</p>
          <input
            aria-label={tr('6-Digit OTP')}
            placeholder={tr('6-Digit OTP')}
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            required
            value={otp}
            onChange={(e) => setOtp(e.target.value)}
            className={INPUT}
          />
        </>
      ) : (
        <>
          <input
            type="email"
            aria-label={tr('Your email')}
            placeholder={info.email ? tr('New email') : tr('Your email')}
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className={INPUT}
          />
          <input
            type="password"
            aria-label={tr('Your SmartDukaan password')}
            placeholder={tr('Your SmartDukaan password')}
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className={INPUT}
          />
        </>
      )}
      <button
        type="submit"
        disabled={busy}
        className="w-full rounded-xl bg-teal-600 py-2.5 text-sm font-bold text-white hover:bg-teal-700 disabled:opacity-60"
      >
        {busy ? tr('Please wait...') : sentTo ? tr('Confirm') : tr('Send code')}
      </button>
      {sentTo && (
        <button type="button" onClick={() => setSentTo('')} className="w-full text-center text-xs font-semibold text-teal-600">
          {tr('Change email or send again')}
        </button>
      )}
    </form>
  );
}
