import { motion, AnimatePresence } from 'framer-motion';
import { Clock, Trash2, Play, X } from 'lucide-react';
import { formatDateTime, formatINR } from '../../utils/formatters';
import { tr, useLang } from '../../utils/i18n';

export default function HeldBillsModal({ isOpen, onClose, heldBills, onResume, onDelete }) {
  useLang();
  if (!isOpen) return null;

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-sm p-0 sm:p-4">
        <motion.div
          initial={{ opacity: 0, y: 36 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 36 }}
          className="w-full max-w-md rounded-t-3xl sm:rounded-3xl bg-white p-5 shadow-2xl dark:bg-slate-900 border border-slate-200 dark:border-slate-800 max-h-[80vh] flex flex-col"
        >
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-50 text-amber-600 dark:bg-amber-950/60">
                <Clock className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  {tr('Held Bills ({0})', heldBills.length)}
                </h3>
                <p className="text-xs text-slate-500">{tr('Continue a bill you paused')}</p>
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

          <div className="flex-1 overflow-y-auto space-y-2.5">
            {heldBills.length === 0 ? (
              <div className="py-10 text-center text-sm text-slate-400">
                {tr('No held bills right now.')}
              </div>
            ) : (
              heldBills.map((hb) => (
                <div
                  key={hb.id}
                  className="flex items-center justify-between rounded-2xl border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-800 dark:bg-slate-800/60"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-slate-900 dark:text-white truncate">
                      {hb.label || tr('Walk-in customer')}
                    </p>
                    <p className="text-xs text-slate-500">
                      {tr('{0} items • {1}', hb.items?.length || 0, formatINR(hb.grandTotal))}
                    </p>
                    <p className="text-xs text-slate-400 mt-0.5">
                      {formatDateTime(hb.createdAt)}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => onDelete(hb.id)}
                      className="rounded-xl p-2 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                      title={tr('Delete')}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onResume(hb)}
                      className="flex items-center gap-1 rounded-xl bg-teal-600 px-3 py-2 text-xs font-bold text-white hover:bg-teal-700"
                    >
                      <Play className="h-3.5 w-3.5" />
                      {tr('Continue')}
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
