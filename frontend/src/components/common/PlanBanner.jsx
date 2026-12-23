import { Link } from 'react-router-dom';
import { AlertTriangle } from 'lucide-react';
import { formatPlanDate, planState } from '../../utils/plan';
import { tr, useLang } from '../../utils/i18n';

/** Tells the shop in time that its plan is ending, and why billing has stopped once it has. */
export default function PlanBanner({ shop, isOwner }) {
  useLang();
  const state = planState(shop);
  if (!state || (!isOwner && state !== 'ended')) return null;
  const { endsAt, stopsAt } = shop.planAccess;
  const text = {
    soon: () => tr('Your plan ends on {0}.', formatPlanDate(endsAt)),
    grace: () => tr('Your plan has ended. New bills will stop on {0}.', formatPlanDate(stopsAt)),
    ended: () =>
      isOwner
        ? tr('Your plan has ended, so new bills are stopped. Your data is safe.')
        : tr('The shop plan has ended, so new bills are stopped. Please tell the owner.'),
  }[state]();
  return (
    <div
      role="status"
      className={`flex flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-2.5 text-sm font-semibold sm:px-6 ${
        state === 'ended' ? 'bg-rose-600 text-white' : 'bg-amber-100 text-amber-950'
      }`}
    >
      <AlertTriangle className="h-4 w-4 shrink-0" />
      <span className="min-w-0 flex-1 basis-48">{text}</span>
      {isOwner && (
        <Link to="/settings?tab=account" className="rounded-xl bg-white px-3 py-1.5 text-xs font-bold text-slate-900 shadow-sm">
          {tr('See plans')}
        </Link>
      )}
    </div>
  );
}
