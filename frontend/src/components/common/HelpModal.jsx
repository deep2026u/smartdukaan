import { useState } from 'react';
import { ChevronDown, X } from 'lucide-react';
import { useSelector } from 'react-redux';
import { isOwnerUser } from '../../utils/access';
import { tr, useLang } from '../../utils/i18n';
import SupportContact from './SupportContact';
import SupportInbox from './SupportInbox';

const TOPICS = [
  {
    q: 'How do I make a bill?',
    a: 'Open New Bill. Tap the products, or scan the barcode. Tap Take Payment, choose Cash, UPI or Udhaar, and finish.',
  },
  {
    q: 'How do I add a product?',
    a: 'Open Products and tap Add Product. Name, selling price and stock are enough. Add the purchase price too, to see your profit.',
    ownerOnly: true,
  },
  {
    q: 'How do I collect Udhaar?',
    a: 'Open Udhaar, find the customer and tap Collect. Enter the amount received and choose Cash or UPI.',
    needs: 'canManageUdhaar',
  },
  {
    q: 'A customer returned the goods',
    a: 'Open Bills, tap View on that bill, then Return Bill. Stock goes back and any Udhaar on it is removed. This cannot be undone.',
  },
  {
    q: 'New stock has come',
    a: 'Open Stock and tap Add Stock. Choose the product and enter how many came.',
    needs: 'canManageProducts',
  },
  {
    q: 'The internet is not working',
    a: 'Keep making bills. They are saved on this device and sent by themselves when the internet is back. Do not clear the browser data before that.',
  },
];

export default function HelpModal({ shop, inbox, reloadInbox, startOnMessages, onClose }) {
  useLang();
  const [open, setOpen] = useState(startOnMessages ? -1 : 0);
  const user = useSelector((s) => s.auth.user);
  const topics = TOPICS.filter(
    (t) => isOwnerUser(user) || (!t.ownerOnly && (!t.needs || user?.permissions?.[t.needs]))
  );
  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-white p-5 text-slate-900 shadow-2xl dark:bg-slate-900 dark:text-white"
      >
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-lg font-extrabold">{tr('Help')}</h2>
          <button type="button" onClick={onClose} title={tr('Close')} className="rounded-xl p-2 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800">
            <X className="h-5 w-5" />
          </button>
        </div>
        {startOnMessages && (
          <div className="mb-4">
            <SupportInbox inbox={inbox} reload={reloadInbox} />
          </div>
        )}
        {topics.map((topic, i) => (
          <div key={topic.q} className="border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              aria-expanded={open === i}
              onClick={() => setOpen(open === i ? -1 : i)}
              className="flex w-full items-center justify-between gap-3 py-3.5 text-left text-sm font-bold"
            >
              {tr(topic.q)}
              <ChevronDown className={`h-4 w-4 shrink-0 text-slate-400 transition ${open === i ? 'rotate-180' : ''}`} />
            </button>
            {open === i && <p className="pb-4 text-sm text-slate-600 dark:text-slate-300">{tr(topic.a)}</p>}
          </div>
        ))}
        <div className="mt-3 space-y-4 border-t border-slate-100 pt-4 dark:border-slate-800">
          {!startOnMessages && isOwnerUser(user) && localStorage.getItem('sd_token') && <SupportInbox inbox={inbox} reload={reloadInbox} />}
          {isOwnerUser(user) && <SupportContact shop={shop} />}
        </div>
      </div>
    </div>
  );
}
