import { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { createWorker } from 'tesseract.js';
import {
  X,
  Camera,
  Upload,
  Loader2,
  Plus,
  Trash2,
  CheckCircle2,
  FileText,
} from 'lucide-react';
import { tr, useLang } from '../../utils/i18n';

const IGNORE_KEYWORDS = /^(total|subtotal|grand total|gst|cgst|sgst|tax|date|bill|invoice|phone|mob|thank|discount|balance|mrp|qty|rate|item|particulars|sr\.?no)/i;

function parseOcrLinesToProducts(rawText) {
  const lines = String(rawText || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length >= 3);

  const parsed = [];
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (IGNORE_KEYWORDS.test(line)) continue;

    // Extract numbers (prices/quantities), ignoring 10+ digit barcodes/phones first
    const barcodeMatch = line.match(/\b\d{8,14}\b/);
    const barcode = barcodeMatch ? barcodeMatch[0] : '';
    const lineNoBarcode = barcode ? line.replace(barcode, ' ') : line;

    // Strip leading serial number like "1." or "12)"
    const cleaned = lineNoBarcode.replace(/^\d{1,3}[.)\-:]\s+/, '').trim();
    const numMatches = [...cleaned.matchAll(/(?:₹|rs\.?\s*)?(\d+(?:\.\d{1,2})?)/gi)]
      .map((m) => Number(m[1]))
      .filter((n) => n > 0 && n < 100000);

    // Product name = text before the first standalone price/qty number (keep weights like 1kg, 500g)
    const namePart = cleaned
      .replace(/(?:₹|rs\.?)\s*\d+(?:\.\d{1,2})?/gi, ' ')
      .replace(/\s+\d+(?:\.\d{1,2})?(?:\s+\d+(?:\.\d{1,2})?)*\s*$/, '')
      .replace(/\s{2,}/g, ' ')
      .trim();

    if (!namePart || namePart.length < 2 || !/[a-zA-Z\u0900-\u097F]/.test(namePart)) continue;

    let sellingPrice = 0;
    let stock = 20;
    if (numMatches.length === 1) {
      sellingPrice = numMatches[0];
    } else if (numMatches.length >= 2) {
      // Heuristic: last number is price/amount or larger value; if qty + rate, handle cleanly
      const last = numMatches[numMatches.length - 1];
      const prev = numMatches[numMatches.length - 2];
      sellingPrice = last;
      if (prev <= 500 && Number.isInteger(prev)) {
        stock = prev;
      }
    }

    const isLoose = /\b(loose|dal|atta|rice|sugar|chawal|besan|sooji|poha)\b/i.test(namePart);
    parsed.push({
      key: `ocr-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 5)}`,
      name: namePart,
      barcode,
      sellingPrice: sellingPrice > 0 ? String(sellingPrice) : '',
      purchasePrice: sellingPrice > 0 ? String(Math.round(sellingPrice * 0.85)) : '',
      mrp: sellingPrice > 0 ? String(sellingPrice) : '',
      stock: String(stock),
      gstPercent: '0',
      isLoose,
    });
  }
  return parsed;
}

export default function ScanPageImportModal({ isOpen, onClose, onImport }) {
  useLang();
  const [scanning, setScanning] = useState(false);
  const [progress, setProgress] = useState(0);
  const [previewUrl, setPreviewUrl] = useState('');
  const [rawText, setRawText] = useState('');
  const [showRaw, setShowRaw] = useState(false);
  const [rows, setRows] = useState([]);
  const [saving, setSaving] = useState(false);

  if (!isOpen) return null;

  async function handleImageSelected(e) {
    const file = e.target.files?.[0];
    if (!file) return;

    const objUrl = URL.createObjectURL(file);
    setPreviewUrl(objUrl);
    setScanning(true);
    setProgress(5);

    try {
      const worker = await createWorker('eng', 1, {
        logger: (m) => {
          if (m.status === 'recognizing text' && typeof m.progress === 'number') {
            setProgress(Math.max(10, Math.round(m.progress * 100)));
          }
        },
      });
      const {
        data: { text },
      } = await worker.recognize(file);
      await worker.terminate();

      setRawText(text || '');
      const extracted = parseOcrLinesToProducts(text);
      setRows(
        extracted.length > 0
          ? extracted
          : [
              {
                key: `ocr-${Date.now()}`,
                name: '',
                barcode: '',
                sellingPrice: '',
                purchasePrice: '',
                mrp: '',
                stock: '20',
                gstPercent: '0',
                isLoose: false,
              },
            ]
      );
      if (extracted.length === 0) setShowRaw(true);
    } catch {
      setShowRaw(true);
    } finally {
      setScanning(false);
      setProgress(0);
    }
  }

  function updateRow(key, field, value) {
    setRows((prev) => prev.map((r) => (r.key === key ? { ...r, [field]: value } : r)));
  }

  function addEmptyRow() {
    setRows((prev) => [
      ...prev,
      {
        key: `ocr-${Date.now()}-${prev.length}`,
        name: '',
        barcode: '',
        sellingPrice: '',
        purchasePrice: '',
        mrp: '',
        stock: '20',
        gstPercent: '0',
        isLoose: false,
      },
    ]);
  }

  function removeRow(key) {
    setRows((prev) => prev.filter((r) => r.key !== key));
  }

  const validRows = rows.filter((r) => r.name.trim() && Number(r.sellingPrice) > 0);

  async function handleConfirmImport() {
    if (validRows.length === 0) return;
    setSaving(true);
    try {
      const now = Date.now();
      const formatted = validRows.map((r, idx) => {
        const sell = Number(r.sellingPrice);
        const isLoose = Boolean(r.isLoose);
        return {
          id: `ocr-${now}-${idx}`,
          name: r.name.trim(),
          nameHi: r.name.trim(),
          sku: `SKU-${String(now + idx).slice(-5)}`,
          barcode: r.barcode.trim() || `${Math.floor(8900000000000 + Math.random() * 999999999)}`,
          category: isLoose ? 'loose' : 'staples',
          purchasePrice:
            r.purchasePrice !== '' ? Number(r.purchasePrice) : Math.round(sell * 0.85),
          sellingPrice: sell,
          mrp: r.mrp !== '' ? Number(r.mrp) : sell,
          gstPercent: Number(r.gstPercent || 0),
          hsnCode: '',
          stock: Number(r.stock || 0),
          lowStockThreshold: 10,
          unit: isLoose ? 'kg' : 'packet',
          isLoose,
          emoji: isLoose ? '⚖️' : '📦',
        };
      });
      await onImport(formatted);
      setRows([]);
      setRawText('');
      setPreviewUrl('');
      onClose();
    } finally {
      setSaving(false);
    }
  }

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-sm p-3 sm:p-4">
        <motion.div
          initial={{ opacity: 0, scale: 0.96 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.96 }}
          className="w-full max-w-3xl rounded-3xl bg-white p-5 shadow-2xl dark:bg-slate-900 border border-slate-200 dark:border-slate-800 max-h-[92vh] flex flex-col"
        >
          {/* Header */}
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2.5">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-50 text-teal-600 dark:bg-teal-950/60">
                <Camera className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                  {tr('Add products from a photo')}
                </h3>
                <p className="text-xs text-slate-500">
                  {tr('Check the names and prices before saving')}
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

          {/* Upload / Camera Capture Box */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 mb-3">
            <label className="flex-1 flex items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-teal-400 bg-teal-50/50 px-4 py-4 text-xs font-bold text-teal-800 hover:bg-teal-50 cursor-pointer dark:bg-teal-950/20 dark:text-teal-300">
              {scanning ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  {tr('Reading the photo... {0}%', progress)}
                </>
              ) : (
                <>
                  <Upload className="h-4 w-4" />
                  {tr('Take a photo of a printed bill or price list')}
                </>
              )}
              <input
                type="file"
                accept="image/*"
                capture="environment"
                onChange={handleImageSelected}
                disabled={scanning}
                className="hidden"
              />
            </label>

            {previewUrl && (
              <img
                src={previewUrl}
                alt={tr('Photo')}
                className="h-16 w-24 rounded-xl object-cover border border-slate-200 dark:border-slate-700 shrink-0"
              />
            )}
          </div>

          {/* Optional Raw OCR Text Toggle */}
          {rawText && (
            <div className="mb-3">
              <button
                type="button"
                onClick={() => setShowRaw((v) => !v)}
                className="inline-flex items-center gap-1.5 text-xs font-bold text-teal-600 hover:underline"
              >
                <FileText className="h-3.5 w-3.5" />
                {showRaw ? tr('Hide the text') : tr('Correct the text that was read')}
              </button>
              {showRaw && (
                <div className="mt-2 space-y-2">
                  <textarea
                    rows={4}
                    value={rawText}
                    onChange={(e) => setRawText(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-xs font-mono dark:border-slate-700 dark:bg-slate-800"
                  />
                  <button
                    type="button"
                    onClick={() => setRows(parseOcrLinesToProducts(rawText))}
                    className="rounded-xl bg-slate-800 px-3 py-1.5 text-xs font-bold text-white hover:bg-slate-700"
                  >
                    {tr('Find products again')}
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Editable Review List */}
          <div className="flex-1 overflow-y-auto space-y-2 pr-1">
            {rows.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500 dark:border-slate-800">
                {tr('Take a clear photo of a printed bill or price list, or tap')}{' '}
                <button
                  type="button"
                  onClick={addEmptyRow}
                  className="font-bold text-teal-600 underline"
                >
                  {tr('+ Add Row')}
                </button>
                .
              </div>
            ) : (
              rows.map((r, idx) => (
                <div
                  key={r.key}
                  className="grid grid-cols-12 gap-2 items-center rounded-2xl border border-slate-200 bg-slate-50/70 p-2.5 dark:border-slate-800 dark:bg-slate-800/40"
                >
                  <div className="col-span-12 sm:col-span-4">
                    <input
                      type="text"
                      value={r.name}
                      onChange={(e) => updateRow(r.key, 'name', e.target.value)}
                      placeholder={tr('#{0} Product Name *', idx + 1)}
                      className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-semibold dark:border-slate-700 dark:bg-slate-900"
                    />
                  </div>
                  <div className="col-span-4 sm:col-span-2">
                    <input
                      type="number"
                      value={r.sellingPrice}
                      onChange={(e) => updateRow(r.key, 'sellingPrice', e.target.value)}
                      placeholder={tr('Price ₹ *')}
                      className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-semibold dark:border-slate-700 dark:bg-slate-900"
                    />
                  </div>
                  <div className="col-span-4 sm:col-span-2">
                    <input
                      type="number"
                      value={r.stock}
                      onChange={(e) => updateRow(r.key, 'stock', e.target.value)}
                      placeholder={tr('Stock')}
                      className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-900"
                    />
                  </div>
                  <div className="col-span-4 sm:col-span-2">
                    <input
                      type="text"
                      value={r.barcode}
                      onChange={(e) => updateRow(r.key, 'barcode', e.target.value)}
                      placeholder={tr('Barcode')}
                      className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-mono dark:border-slate-700 dark:bg-slate-900"
                    />
                  </div>
                  <div className="col-span-8 sm:col-span-1 flex items-center justify-center">
                    <label className="flex items-center gap-1 text-xs font-bold text-slate-600 dark:text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={r.isLoose}
                        onChange={(e) => updateRow(r.key, 'isLoose', e.target.checked)}
                        className="rounded text-teal-600"
                      />
                      {tr('kg')}
                    </label>
                  </div>
                  <div className="col-span-4 sm:col-span-1 flex justify-end">
                    <button
                      type="button"
                      onClick={() => removeRow(r.key)}
                      className="rounded-lg p-1.5 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Footer */}
          <div className="mt-4 pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={addEmptyRow}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
            >
              <Plus className="h-4 w-4 text-teal-600" />
              {tr('Add Row')}
            </button>

            <button
              type="button"
              disabled={saving || validRows.length === 0}
              onClick={handleConfirmImport}
              className="inline-flex items-center gap-2 rounded-xl bg-teal-600 px-5 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-teal-700 disabled:opacity-50"
            >
              <CheckCircle2 className="h-4 w-4" />
              {saving ? tr('Saving...') : tr('Add {0} products', validRows.length)}
            </button>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
