import { useEffect } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { AnimatePresence, motion } from 'framer-motion';
import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react';
import { clearToast } from '../../store/uiSlice';
import { tr } from '../../utils/i18n';

export default function Toast() {
  const dispatch = useDispatch();
  const toast = useSelector((s) => s.ui.toast);

  useEffect(() => {
    if (!toast || toast.type === 'error') return; // a problem stays until it is closed
    const timer = setTimeout(() => dispatch(clearToast()), 5000);
    return () => clearTimeout(timer);
  }, [toast, dispatch]);

  const iconMap = {
    success: <CheckCircle2 className="h-5 w-5 text-emerald-500 shrink-0" />,
    error: <AlertCircle className="h-5 w-5 text-rose-500 shrink-0" />,
    info: <Info className="h-5 w-5 text-teal-500 shrink-0" />,
  };

  return (
    <AnimatePresence>
      {toast && (
        <motion.div
          key={toast.id}
          initial={{ opacity: 0, y: -16, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: -16, scale: 0.96 }}
          className="fixed top-[72px] right-4 left-4 sm:left-auto z-[100] flex items-center gap-3 rounded-2xl border border-slate-200 bg-white/95 px-4 py-3 shadow-xl backdrop-blur-md dark:border-slate-800 dark:bg-slate-900/95 max-w-sm"
        >
          {iconMap[toast.type] || iconMap.info}
          <p className="text-sm font-medium text-slate-800 dark:text-slate-100">
            {tr(toast.message)}
          </p>
          <button
            type="button"
            onClick={() => dispatch(clearToast())}
            title={tr('Close')}
            className="ml-1 rounded-lg p-1 ml-auto text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
