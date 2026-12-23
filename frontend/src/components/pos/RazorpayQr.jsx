import { useState } from 'react';
import { CheckCircle2, Loader2, QrCode } from 'lucide-react';
import { formatINR } from '../../utils/formatters';
import { tr } from '../../utils/i18n';

const BUTTON =
  'inline-flex items-center justify-center gap-2 rounded-xl bg-teal-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-teal-700 disabled:opacity-50';

/** The QR for one amount. The bill finishes by itself when it is paid. */
export function RazorpayQr({ amount, view, problem, busy, buttonText, onShow }) {
  const [badImage, setBadImage] = useState('');
  const mine = view && Math.abs(view.amount - amount) < 0.005 ? view : null;

  if (mine?.status === 'paid') {
    return (
      <p className="flex items-center justify-center gap-2 rounded-xl bg-emerald-50 px-3 py-4 text-sm font-bold text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
        <CheckCircle2 className="h-5 w-5" />
        {tr('{0} received', formatINR(amount))}
      </p>
    );
  }
  if (mine?.status === 'open') {
    return (
      <div className="flex flex-col items-center gap-2 text-center" aria-live="polite">
        {mine.test && (
          <p className="rounded-lg bg-rose-600 px-3 py-1 text-xs font-bold text-white">
            {tr('TEST: no real money will come')}
          </p>
        )}
        {badImage === mine.imageUrl ? (
          <a href={mine.imageUrl} target="_blank" rel="noreferrer" className={BUTTON}>
            {tr('Open the QR')}
          </a>
        ) : (
          <img
            src={mine.imageUrl}
            alt={tr('Payment QR')}
            onError={() => setBadImage(mine.imageUrl)}
            className="max-h-[52vh] w-64 rounded-2xl border border-slate-200 bg-white object-contain"
          />
        )}
        <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
          {tr('Scan with GPay / PhonePe / Paytm')} • {formatINR(amount)}
        </p>
        <p className="flex items-center gap-2 text-xs font-bold text-teal-700 dark:text-teal-300">
          <Loader2 className="h-4 w-4 animate-spin" />
          {tr('Waiting for the payment. The bill will finish by itself.')}
        </p>
        {problem && <p className="text-xs font-semibold text-rose-600 dark:text-rose-400">{tr(problem)}</p>}
      </div>
    );
  }
  const expired = mine?.status === 'closed';
  return (
    <div className="flex flex-col items-center gap-2 py-2 text-center">
      {expired && <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">{tr('This QR has expired.')}</p>}
      {busy || !(expired || buttonText) ? (
        <p className="flex items-center gap-2 py-6 text-xs font-bold text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin" />
          {tr('Making the QR...')}
        </p>
      ) : (
        <button type="button" onClick={onShow} className={BUTTON}>
          <QrCode className="h-4 w-4" />
          {expired ? tr('Make a new QR') : buttonText}
        </button>
      )}
    </div>
  );
}

/** Money came for this bill, but the bill has changed since the QR was made. */
export function PaidOtherAmount({ paid, total, onUse, onDismiss }) {
  const rest = Math.round((total - paid) * 100) / 100;
  return (
    <div className="space-y-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 dark:border-amber-800 dark:bg-amber-950/40">
      <p className="text-sm font-bold text-amber-900 dark:text-amber-200">
        {tr('{0} has already come by UPI for this bill.', formatINR(paid))}
      </p>
      <p className="text-xs font-semibold text-amber-900 dark:text-amber-200">
        {rest >= 0
          ? tr('The bill is now {0}.', formatINR(total))
          : tr('The bill is now {0}. Add the items back, or return the money from the Razorpay website.', formatINR(total))}
      </p>
      <div className="flex flex-wrap gap-2">
        {rest >= 0 && (
          <button type="button" onClick={() => onUse(rest)} className={BUTTON}>
            <CheckCircle2 className="h-4 w-4" />
            {rest === 0 ? tr('Use it for this bill') : tr('{0} more taken in cash. Finish Bill', formatINR(rest))}
          </button>
        )}
        <button
          type="button"
          onClick={onDismiss}
          className="rounded-xl border border-amber-400 px-4 py-2.5 text-xs font-bold text-amber-900 dark:text-amber-200"
        >
          {tr('It is not for this bill')}
        </button>
      </div>
      <p className="text-xs text-amber-900/80 dark:text-amber-200/80">
        {tr('Money without a bill is listed for the owner in Settings → Shop & UPI.')}
      </p>
    </div>
  );
}
