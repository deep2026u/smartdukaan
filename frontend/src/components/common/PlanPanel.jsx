import { useEffect, useState } from 'react';
import { useDispatch } from 'react-redux';
import { Check, Sparkles } from 'lucide-react';
import { subscriptionApi } from '../../services/api';
import { showToast } from '../../store/uiSlice';
import { formatINR } from '../../utils/formatters';
import { formatPlanDate } from '../../utils/plan';
import { refreshShop } from '../../services/shopUpdates';
import { tr, useLang } from '../../utils/i18n';

const priceLabel = (amount, cycle) =>
  cycle === 'annual' ? tr('{0} a year', formatINR(amount)) : tr('{0} a month', formatINR(amount));

const PAYMENT_STATUS = { successful: 'Paid', failed: 'Not approved', refunded: 'Refunded' };

function statusLine(sub) {
  if (['expired', 'cancelled'].includes(sub.subscriptionStatus)) return tr('Ended');
  if (!sub.endsAt) return tr('Working');
  return new Date(sub.endsAt) > new Date() ? tr('{0} days left', sub.daysLeft) : tr('Ended');
}

/** The shop's plan and the plans it can buy. Names and prices are the ones the super admin saved. */
export default function PlanPanel({ isCloudConnected, children }) {
  useLang();
  const dispatch = useDispatch();
  const [sub, setSub] = useState(null);
  const [failed, setFailed] = useState(false);
  const [cycle, setCycle] = useState('monthly');
  const [sending, setSending] = useState('');

  async function load() {
    try {
      const { data } = await subscriptionApi.get();
      setSub(data);
      setFailed(false);
      refreshShop(dispatch).catch(() => {}); // the banner and billing follow the same plan
    } catch {
      setFailed(true);
    }
  }

  useEffect(() => {
    if (isCloudConnected) load();
  }, [isCloudConnected]);

  async function choose(plan, amount) {
    setSending(plan.id);
    try {
      await subscriptionApi.upgrade({ planId: plan.id, billingCycle: cycle, amount });
      dispatch(showToast({ message: tr('Request sent'), type: 'success' }));
    } catch (err) {
      dispatch(
        showToast({
          message: tr(err.response?.data?.message || 'Request not sent. Please try again.'),
          type: 'error',
        })
      );
    }
    await load();
    setSending('');
  }

  const sold = (c) => (sub?.plans || []).filter((p) => (c === 'annual' ? p.priceAnnual : p.priceMonthly) > 0);
  const pending = sub?.pendingRequest;

  return (
    <div className="rounded-3xl border border-teal-200 bg-gradient-to-br from-teal-50 to-emerald-50/50 p-5 shadow-sm space-y-3 dark:border-teal-900 dark:from-teal-950/40 dark:to-slate-900">
      {sub && (
        <div>
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-teal-600 px-3 py-1 text-xs font-bold text-white">
              <Sparkles className="h-3 w-3" />
              {tr(sub.planName)}
            </span>
            <span className="text-xs font-bold text-emerald-700 dark:text-emerald-300">
              {statusLine(sub)}
            </span>
          </div>
          {sub.endsAt && (
            <p className="mt-2 text-xs text-slate-600 dark:text-slate-300">
              {tr(new Date(sub.endsAt) > new Date() ? 'Ends on {0}' : 'Ended on {0}', formatPlanDate(sub.endsAt))}
              {sub.stopsAt && new Date(sub.stopsAt) > new Date() && new Date(sub.endsAt) <= new Date() && (
                <> • {tr('New bills stop on {0}', formatPlanDate(sub.stopsAt))}</>
              )}
            </p>
          )}
        </div>
      )}

      {children}

      {pending && (
        <div className="rounded-2xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
          <p className="font-bold">
            {tr('You asked for {0}', pending.planName)}: {priceLabel(pending.amount, pending.billingCycle)}
          </p>
          <p className="mt-0.5">{tr('It starts when SmartDukaan confirms your payment.')}</p>
        </div>
      )}

      {!isCloudConnected && (
        <p className="text-xs text-slate-600 dark:text-slate-300">{tr('Sign in to see plans and prices.')}</p>
      )}
      {isCloudConnected && !sub && (
        <div className="flex items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-300">
          <p>{failed ? tr('Could not load plans. Check your internet.') : tr('Loading plans…')}</p>
          {failed && (
            <button type="button" onClick={load} className="rounded-xl border border-teal-300 bg-white px-3 py-2 font-bold text-teal-800 dark:border-teal-800 dark:bg-slate-900 dark:text-teal-300">
              {tr('Try again')}
            </button>
          )}
        </div>
      )}

      {sub?.plans.length > 0 && (
        <div className="space-y-2">
          <div className="grid grid-cols-2 gap-1 rounded-xl bg-white/80 p-1 dark:bg-slate-900">
            {[
              ['monthly', 'Pay monthly'],
              ['annual', 'Pay yearly'],
            ].map(([id, label]) => (
              <button
                key={id}
                type="button"
                aria-pressed={cycle === id}
                onClick={() => setCycle(id)}
                className={`rounded-lg py-2 text-xs font-bold ${
                  cycle === id ? 'bg-teal-600 text-white' : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                {tr(label)}
              </button>
            ))}
          </div>

          {sold(cycle).length === 0 && (
            <p className="py-2 text-center text-xs text-slate-500">{tr('No plans for this choice.')}</p>
          )}
          {sold(cycle).map((plan) => {
            const amount = cycle === 'annual' ? plan.priceAnnual : plan.priceMonthly;
            const requested =
              pending?.planCode === plan.id.toUpperCase() &&
              pending.billingCycle === cycle &&
              pending.amount === amount;
            return (
              <div
                key={plan.id}
                className="rounded-2xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900"
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-slate-900 dark:text-white">{plan.name}</p>
                    <p className="text-sm font-extrabold text-teal-700 dark:text-teal-300">
                      {priceLabel(amount, cycle)}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={Boolean(sending) || requested}
                    onClick={() => choose(plan, amount)}
                    className="shrink-0 rounded-xl bg-teal-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-teal-700 disabled:opacity-50"
                  >
                    {sending === plan.id
                      ? tr('Sending…')
                      : requested
                        ? tr('Requested')
                        : plan.id === sub.plan
                          ? tr('Renew')
                          : tr('Choose')}
                  </button>
                </div>
                {plan.features.length > 0 && (
                  <ul className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                    {plan.features.map((f) => (
                      <li key={f} className="inline-flex items-center gap-1">
                        <Check className="h-3 w-3 text-teal-600" /> {f}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            );
          })}
        </div>
      )}

      {sub?.payments?.length > 0 && (
        <div className="space-y-1 text-xs">
          <p className="font-bold text-slate-900 dark:text-white">{tr('Your payments')}</p>
          {sub.payments.map((p) => (
            <div key={p._id} className="flex flex-wrap justify-between gap-x-3 rounded-xl bg-white/90 px-3 py-2 dark:bg-slate-900">
              <span className="text-slate-600 dark:text-slate-300">
                {p.planName}: {priceLabel(p.amount, p.billingCycle)}
              </span>
              <span className={`font-bold ${p.status === 'successful' ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-600'}`}>
                {tr(PAYMENT_STATUS[p.status])} • {formatPlanDate(p.refundedAt || p.paidAt || p.updatedAt)}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
