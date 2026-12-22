import { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Scale, X } from 'lucide-react';
import { formatINR } from '../../utils/formatters';
import { tr, useLang } from '../../utils/i18n';

const QUICK_WEIGHTS = [
  { label: '100g', grams: 100 },
  { label: '250g', grams: 250 },
  { label: '500g', grams: 500 },
  { label: '1 kg', grams: 1000 },
  { label: '2 kg', grams: 2000 },
  { label: '5 kg', grams: 5000 },
];

export default function LooseWeightModal({ product, onClose, onConfirm }) {
  useLang();
  const [grams, setGrams] = useState(500);

  useEffect(() => {
    if (product) {
      setGrams(product.initialGrams || 500);
    }
  }, [product]);

  if (!product) return null;

  const calculatedPrice = ((Number(grams) || 0) / 1000) * Number(product.sellingPrice || 0);
  const availKg = Number(product.stock || 0);
  const exceedsStock = availKg <= 0 || Number(grams) / 1000 > availKg;

  function handleSubmit(e) {
    e.preventDefault();
    if (!grams || grams <= 0 || exceedsStock) return;
    onConfirm(product, Number(grams));
    onClose();
  }

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-sm p-0 sm:p-4">
        <motion.div
          initial={{ opacity: 0, y: 36 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 36 }}
          className="w-full max-w-md rounded-t-3xl sm:rounded-3xl bg-white p-5 shadow-2xl dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
        >
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-50 text-amber-600 dark:bg-amber-950/60">
                <Scale className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  {product.emoji} {product.name}
                </h3>
                <p className="text-xs font-medium text-slate-500">
                  {tr('Price: {0} / kg', formatINR(product.sellingPrice))}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl p-2 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            {/* Quick Weight Chips */}
            <div className="grid grid-cols-3 gap-2">
              {QUICK_WEIGHTS.map((w) => (
                <button
                  key={w.grams}
                  type="button"
                  onClick={() => setGrams(w.grams)}
                  className={`rounded-2xl py-3 text-sm font-bold border transition ${
                    Number(grams) === w.grams
                      ? 'border-teal-600 bg-teal-600 text-white shadow-sm'
                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                  }`}
                >
                  {w.label}
                </button>
              ))}
            </div>

            {/* Custom Weight Input */}
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                {tr('Weight in grams')}
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={10}
                  step={10}
                  value={grams}
                  onChange={(e) => setGrams(e.target.value)}
                  className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-base font-bold focus:border-teal-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                />
                <span className="rounded-xl bg-slate-100 px-4 py-3 text-sm font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                  {tr('grams')}
                </span>
              </div>
            </div>

            {/* Live Price Preview */}
            <div className="flex items-center justify-between rounded-2xl bg-teal-50 px-4 py-3 dark:bg-teal-950/40">
              <span className="text-sm font-semibold text-teal-800 dark:text-teal-200">
                {tr('Price for {0}', grams >= 1000 ? tr('{0} kg', (grams / 1000).toFixed(2)) : `${grams} g`)}
              </span>
              <span className="text-xl font-extrabold text-teal-700 dark:text-teal-300">
                {formatINR(Math.round(calculatedPrice * 100) / 100)}
              </span>
            </div>

            <button
              type="submit"
              className="w-full rounded-2xl bg-teal-600 py-3.5 text-sm font-bold text-white shadow-md hover:bg-teal-700 active:scale-[0.99] transition"
            >
              {tr('Add to Bill')}
            </button>
          </form>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
