import { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { FileSpreadsheet, Upload, X, CheckCircle2, Download } from 'lucide-react';
import { SAMPLE_CSV_TEMPLATE, parseCsvProducts, formatINR } from '../../utils/formatters';
import { tr, useLang } from '../../utils/i18n';

export default function CsvImportModal({ isOpen, onClose, onImport }) {
  useLang();
  const [csvText, setCsvText] = useState(SAMPLE_CSV_TEMPLATE);
  const parsed = parseCsvProducts(csvText);

  if (!isOpen) return null;

  function handleFileChange(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      if (typeof ev.target?.result === 'string') {
        setCsvText(ev.target.result);
      }
    };
    reader.readAsText(file);
  }

  function downloadSample() {
    const blob = new Blob([SAMPLE_CSV_TEMPLATE], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'smartdukaan_sample_products.csv';
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-sm p-0 sm:p-4">
        <motion.div
          initial={{ opacity: 0, y: 36 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 36 }}
          className="w-full max-w-2xl rounded-t-3xl sm:rounded-3xl bg-white p-5 shadow-2xl dark:bg-slate-900 border border-slate-200 dark:border-slate-800 max-h-[90vh] flex flex-col"
        >
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60">
                <FileSpreadsheet className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  {tr('Add products from Excel')}
                </h3>
                <p className="text-xs text-slate-500">{tr('In Excel, save your list as CSV and choose it here')}</p>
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

          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
              <Upload className="h-4 w-4 text-teal-600" />
              {tr('Choose file')}
              <input type="file" accept=".csv,text/csv" onChange={handleFileChange} className="hidden" />
            </label>
            <button
              type="button"
              onClick={downloadSample}
              className="inline-flex items-center gap-1.5 text-xs font-bold text-teal-600 hover:underline"
            >
              <Download className="h-3.5 w-3.5" />
              {tr('Download sample file')}
            </button>
          </div>

          <textarea
            rows={5}
            value={csvText}
            onChange={(e) => setCsvText(e.target.value)}
            className="w-full rounded-2xl border border-slate-200 bg-slate-50 p-3 font-mono text-xs focus:border-teal-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800"
          />

          <div className="mt-3 flex-1 overflow-y-auto">
            <p className="text-xs font-bold text-slate-600 dark:text-slate-300 mb-2">
              {tr('{0} products found', parsed.length)}
            </p>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-500 dark:bg-slate-800">
                  <tr>
                    <th className="px-3 py-2">{tr('Name')}</th>
                    <th className="px-3 py-2">{tr('Item code')}</th>
                    <th className="px-3 py-2">{tr('Price')}</th>
                    <th className="px-3 py-2">{tr('Stock')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {parsed.slice(0, 6).map((row) => (
                    <tr key={row.id}>
                      <td className="px-3 py-2 font-semibold">{row.name}</td>
                      <td className="px-3 py-2 font-mono text-slate-500">{row.sku}</td>
                      <td className="px-3 py-2 font-bold text-teal-600">{formatINR(row.sellingPrice)}</td>
                      <td className="px-3 py-2">{row.stock} {row.unit}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="mt-4 flex gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 rounded-2xl border border-slate-200 py-3 text-sm font-bold text-slate-600 dark:border-slate-700 dark:text-slate-300"
            >
              {tr('Cancel')}
            </button>
            <button
              type="button"
              disabled={parsed.length === 0}
              onClick={() => {
                onImport(parsed);
                onClose();
              }}
              className="flex-1 flex items-center justify-center gap-2 rounded-2xl bg-teal-600 py-3 text-sm font-bold text-white shadow-md hover:bg-teal-700 disabled:opacity-40"
            >
              <CheckCircle2 className="h-4 w-4" />
              {tr('Add {0} products', parsed.length)}
            </button>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
