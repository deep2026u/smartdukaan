import { useMemo, useState } from 'react';
import { Minus, Plus, RotateCcw, X } from 'lucide-react';
import { itemQuantity, refundOf, takeItemsOff } from '../../utils/billMath';
import { formatINR, quantityText } from '../../utils/formatters';
import { tr, useLang } from '../../utils/i18n';

const WAYS = { udhaar: 'Take off Udhaar', cash: 'Give back in cash', upi: 'Give back by UPI', card: 'Give back on card' };

/** Chooses which items of a bill come back, and shows the money to give back before saving. */
export default function ReturnItemsModal({ bill, onClose, onConfirm }) {
  useLang();
  const [amounts, setAmounts] = useState({}); // by position on the bill: pieces, or grams for loose items
  const [saving, setSaving] = useState(false);

  const lines = useMemo(
    () =>
      bill.items
        .map((item, i) => ({
          productId: item.productId,
          sellingPrice: item.sellingPrice,
          [item.isLoose ? 'weightGrams' : 'qty']: Number(amounts[i]) || 0,
        }))
        .filter((l) => (l.qty || l.weightGrams) > 0),
    [bill, amounts]
  );
  const result = takeItemsOff(bill, lines);
  const refund = result?.all ? bill.grandTotal : result?.refund || 0;
  const back = result?.all ? refundOf(bill) : result?.back || {};

  const set = (i, value, max) =>
    setAmounts((a) => ({ ...a, [i]: value === '' ? '' : Math.min(max, Math.max(0, Number(value) || 0)) }));

  async function confirm() {
    if (!result || saving) return;
    setSaving(true);
    try {
      await onConfirm(lines);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-slate-950/70 p-0 sm:p-4">
      <div className="flex max-h-[90vh] w-full max-w-md flex-col rounded-t-3xl sm:rounded-3xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-3 flex items-center justify-between">
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-white">{tr('Which items came back?')}</h3>
            <p className="text-xs text-slate-500">{bill.invoiceNumber}</p>
          </div>
          <button type="button" onClick={onClose} title={tr('Close')} className="rounded-xl p-2 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-2 overflow-y-auto">
          {bill.items.map((item, i) => {
            const max = item.isLoose ? Number(item.weightGrams) : Number(item.qty);
            const value = amounts[i] ?? 0;
            const step = item.isLoose ? Math.min(max, 250) : 1;
            if (!(itemQuantity(item) > 0)) return null;
            return (
              <div key={i} className="flex items-center justify-between gap-3 rounded-2xl bg-slate-50 p-3 dark:bg-slate-800/60">
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold text-slate-900 dark:text-white">{item.name}</p>
                  <p className="text-xs text-slate-500">
                    {tr('Sold: {0}', quantityText(item))} • {formatINR(item.lineTotal)}
                  </p>
                </div>
                <div className="flex shrink-0 items-center rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900">
                  <button type="button" title={tr('Less')} onClick={() => set(i, Number(value) - step, max)} className="p-2.5">
                    <Minus className="h-4 w-4" />
                  </button>
                  <input
                    type="number"
                    min={0}
                    max={max}
                    step="any"
                    value={value}
                    aria-label={item.name}
                    onFocus={(e) => e.target.select()}
                    onChange={(e) => set(i, e.target.value, max)}
                    className="w-16 bg-transparent py-1.5 text-center text-sm font-extrabold focus:outline-none"
                  />
                  {item.isLoose && <span className="text-xs text-slate-500">g</span>}
                  <button type="button" title={tr('More')} onClick={() => set(i, Number(value) + step, max)} className="p-2.5">
                    <Plus className="h-4 w-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        <div className="mt-3 space-y-1 rounded-2xl bg-teal-50 px-4 py-3 dark:bg-teal-950/40">
          <div className="flex justify-between text-base font-extrabold text-teal-800 dark:text-teal-200">
            <span>{tr('To give back')}</span>
            <span>{formatINR(refund)}</span>
          </div>
          {Object.keys(WAYS).map((way) =>
            back[way] > 0 ? (
              <div key={way} className="flex justify-between text-xs font-semibold text-slate-600 dark:text-slate-300">
                <span>{tr(WAYS[way])}</span>
                <span>{formatINR(back[way])}</span>
              </div>
            ) : null
          )}
        </div>
        <button
          type="button"
          disabled={!result || saving}
          onClick={confirm}
          className="mt-3 flex w-full items-center justify-center gap-2 rounded-2xl bg-rose-600 py-3.5 text-sm font-bold text-white hover:bg-rose-700 disabled:opacity-50"
        >
          <RotateCcw className="h-4 w-4" />
          {tr('Return these items')}
        </button>
      </div>
    </div>
  );
}
