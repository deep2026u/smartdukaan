import { useState } from 'react';
import { X, Upload, Download, CheckCircle2 } from 'lucide-react';
import { SAMPLE_CSV_TEMPLATE, parseCsvProducts, formatINR } from '../../utils/formatters';

export default function BulkImportModal({ onClose, onImport }) {
  const [previewRows, setPreviewRows] = useState([]);
  const [fileName, setFileName] = useState('');

  const handleDownloadSample = () => {
    const blob = new Blob([SAMPLE_CSV_TEMPLATE], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'smartdukaan_sample_products.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleFileChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFileName(file.name);
    const reader = new FileReader();
    reader.onload = (ev) => {
      const parsed = parseCsvProducts(String(ev.target?.result || ''));
      setPreviewRows(parsed);
    };
    reader.readAsText(file);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div className="w-full max-w-2xl rounded-2xl bg-white p-5 sm:p-6 shadow-xl dark:bg-slate-900">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h3 className="text-lg font-bold text-slate-900 dark:text-white">
              Bulk CSV Product Import
            </h3>
            <p className="text-xs text-slate-500">
              Upload a CSV file to add or update hundreds of grocery items at once
            </p>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed border-slate-300 bg-slate-50 p-4 dark:border-slate-700 dark:bg-slate-800/50">
          <label className="flex items-center gap-2 rounded-xl bg-teal-700 px-4 py-2.5 text-xs font-bold text-white cursor-pointer hover:bg-teal-800">
            <Upload className="h-4 w-4" />
            <span>{fileName ? fileName : 'Choose CSV File'}</span>
            <input type="file" accept=".csv,text/csv" onChange={handleFileChange} className="hidden" />
          </label>

          <button
            type="button"
            onClick={handleDownloadSample}
            className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            <Download className="h-4 w-4 text-teal-600" />
            <span>Download Sample CSV</span>
          </button>
        </div>

        {previewRows.length > 0 && (
          <div className="mt-4">
            <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 mb-2 flex items-center gap-1.5">
              <CheckCircle2 className="h-4 w-4" />
              <span>Ready to import {previewRows.length} products</span>
            </p>
            <div className="max-h-56 overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-700">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-500 dark:bg-slate-800">
                  <tr>
                    <th className="px-3 py-2">Name</th>
                    <th className="px-3 py-2">Barcode</th>
                    <th className="px-3 py-2">Price</th>
                    <th className="px-3 py-2">Stock</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {previewRows.map((r) => (
                    <tr key={r.id}>
                      <td className="px-3 py-2 font-semibold text-slate-800 dark:text-slate-200">
                        {r.name}
                      </td>
                      <td className="px-3 py-2 text-slate-500">{r.barcode}</td>
                      <td className="px-3 py-2 font-bold">{formatINR(r.sellingPrice)}</td>
                      <td className="px-3 py-2">
                        {r.stock} {r.unit}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-600 dark:border-slate-700 dark:text-slate-300"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={previewRows.length === 0}
            onClick={() => onImport(previewRows)}
            className="rounded-xl bg-teal-700 px-5 py-2 text-sm font-bold text-white hover:bg-teal-800 disabled:opacity-50"
          >
            Import {previewRows.length || ''} Products
          </button>
        </div>
      </div>
    </div>
  );
}
