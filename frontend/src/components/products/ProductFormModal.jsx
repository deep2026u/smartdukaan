import { useState, useEffect } from 'react';
import { useSelector } from 'react-redux';
import { motion, AnimatePresence } from 'framer-motion';
import { X, Package, Sparkles, Loader2, Upload, Trash2, ChevronDown } from 'lucide-react';
import { PRODUCT_CATEGORIES } from '../../utils/demoData';
import { lookupExternalBarcode } from '../../services/barcodeLookup';
import { isOwnerUser } from '../../utils/access';
import { tr, useLang } from '../../utils/i18n';
import { gstOptions } from '../../utils/gst';

function compressImageToDataUrl(file, maxSize = 200) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, maxSize / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', 0.78));
      };
      img.onerror = reject;
      img.src = reader.result;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

const EMPTY_FORM = {
  name: '',
  nameHi: '',
  sku: '',
  barcode: '',
  category: 'staples',
  purchasePrice: '',
  sellingPrice: '',
  mrp: '',
  gstPercent: 0,
  hsnCode: '',
  stock: '',
  lowStockThreshold: 10,
  unit: 'packet',
  isLoose: false,
  emoji: '📦',
  imageUrl: '',
};

const INPUT =
  'w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm focus:border-teal-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800';

function Field({ label, children }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">{label}</span>
      {children}
    </label>
  );
}

export default function ProductFormModal({
  isOpen,
  onClose,
  initialProduct,
  onSave,
  submitLabel = tr('Save Product'),
}) {
  const [form, setForm] = useState(EMPTY_FORM);
  const [lookingUp, setLookingUp] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const lang = useLang();
  const isOwner = isOwnerUser(useSelector((s) => s.auth.user));

  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });

  useEffect(() => {
    setMoreOpen(false);
    if (initialProduct) {
      setForm({ ...EMPTY_FORM, ...initialProduct });
    } else {
      setForm(EMPTY_FORM);
    }
  }, [initialProduct, isOpen]);

  if (!isOpen) return null;

  async function handleLookupBarcode() {
    if (!form.barcode?.trim()) return;
    setLookingUp(true);
    const info = await lookupExternalBarcode(form.barcode);
    setLookingUp(false);
    if (info) {
      setForm((prev) => ({
        ...prev,
        name: prev.name || info.name,
        category: info.category || prev.category,
        imageUrl: prev.imageUrl || info.imageUrl || '',
      }));
    }
  }

  async function handleImageUpload(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressImageToDataUrl(file);
      setForm((prev) => ({ ...prev, imageUrl: compressed }));
    } catch {
      // ignore invalid image
    }
  }

  function handleSubmit(e) {
    e.preventDefault();
    if (!form.name.trim() || !form.sellingPrice) return;

    onSave({
      ...form,
      id: form.id || `prod-${Date.now()}`,
      name: form.name.trim(),
      nameHi: form.nameHi.trim() || form.name.trim(),
      sku: form.sku.trim() || `SKU-${Date.now().toString().slice(-5)}`,
      barcode: form.barcode.trim(),
      purchasePrice: Number(form.purchasePrice) || 0,
      sellingPrice: Number(form.sellingPrice) || 0,
      mrp: Number(form.mrp) || Number(form.sellingPrice) || 0,
      gstPercent: Number(form.gstPercent) || 0,
      stock: Number(form.stock) || 0,
      lowStockThreshold: Number(form.lowStockThreshold) || 10,
    });
    onClose();
  }

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-sm p-0 sm:p-4">
        <motion.div
          initial={{ opacity: 0, y: 36 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 36 }}
          className="w-full max-w-lg rounded-t-3xl sm:rounded-3xl bg-white p-5 shadow-2xl dark:bg-slate-900 border border-slate-200 dark:border-slate-800 max-h-[90vh] overflow-y-auto"
        >
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-teal-50 text-teal-600 dark:bg-teal-950/60">
                <Package className="h-5 w-5" />
              </div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                {initialProduct ? tr('Edit Product') : tr('Add New Product')}
              </h3>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl p-2 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-3">
            <Field label={tr('Product Name *')}>
              <input
                type="text"
                required
                value={form.name}
                onChange={set('name')}
                placeholder={tr('e.g. Tata Salt 1kg')}
                className={INPUT}
              />
            </Field>

            <div className="grid grid-cols-2 gap-3">
              <Field label={tr('Selling Price (₹) *')}>
                <input
                  type="number"
                  required
                  min={0}
                  step="any"
                  value={form.sellingPrice}
                  onChange={set('sellingPrice')}
                  className={`${INPUT} font-bold`}
                />
              </Field>
              {isOwner && (
                <Field label={tr('Purchase Price (₹)')}>
                  <input
                    type="number"
                    min={0}
                    step="any"
                    value={form.purchasePrice}
                    onChange={set('purchasePrice')}
                    placeholder={tr('To see your profit')}
                    className={INPUT}
                  />
                </Field>
              )}
              <Field label={tr('Stock you have now *')}>
                <input
                  type="number"
                  required
                  min={0}
                  step="any"
                  value={form.stock}
                  onChange={set('stock')}
                  className={INPUT}
                />
              </Field>
              <Field label={tr('Unit')}>
                <select value={form.unit} onChange={set('unit')} className={INPUT}>
                  {[...new Set(['packet', 'pcs', 'kg', 'g', 'litre', form.unit])].map((unit) => (
                    <option key={unit} value={unit}>
                      {tr(unit)}
                    </option>
                  ))}
                </select>
              </Field>
            </div>

            <label className="flex items-center gap-2.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={form.isLoose}
                onChange={(e) =>
                  setForm({ ...form, isLoose: e.target.checked, unit: e.target.checked ? 'kg' : form.unit })
                }
                className="h-5 w-5 rounded border-slate-300 text-teal-600 focus:ring-teal-500"
              />
              <span className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                {tr('Sold loose by weight (price per kg)')}
              </span>
            </label>

            <button
              type="button"
              aria-expanded={moreOpen}
              onClick={() => setMoreOpen(!moreOpen)}
              className="flex w-full items-center justify-between rounded-xl bg-slate-100 px-3 py-2.5 text-sm font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              {tr('More details: photo, barcode, MRP, GST')}
              <ChevronDown className={`h-4 w-4 transition ${moreOpen ? 'rotate-180' : ''}`} />
            </button>

            {moreOpen && (
              <div className="space-y-3">
                {/* Product Image Upload / URL */}
                <div className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-slate-50/70 p-2.5 dark:border-slate-800 dark:bg-slate-800/50">
                  {form.imageUrl ? (
                    <img
                      src={form.imageUrl}
                      alt={tr('Photo')}
                      className="h-12 w-12 rounded-xl object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                    />
                  ) : (
                    <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-white text-2xl border border-slate-200 dark:bg-slate-900 dark:border-slate-700 shrink-0">
                      {form.emoji || '📦'}
                    </span>
                  )}
                  <div className="flex-1 min-w-0 space-y-1.5">
                    <div className="flex items-center gap-2">
                      <label className="inline-flex items-center gap-1 rounded-lg bg-teal-600 px-2.5 py-1 text-xs font-bold text-white hover:bg-teal-700 cursor-pointer">
                        <Upload className="h-3 w-3" />
                        {tr('Add photo')}
                        <input
                          type="file"
                          accept="image/*"
                          capture="environment"
                          onChange={handleImageUpload}
                          className="hidden"
                        />
                      </label>
                      {form.imageUrl && (
                        <button
                          type="button"
                          onClick={() => setForm({ ...form, imageUrl: '' })}
                          className="inline-flex items-center gap-1 rounded-lg bg-rose-50 px-2 py-1 text-xs font-bold text-rose-600 hover:bg-rose-100 dark:bg-rose-950/40"
                        >
                          <Trash2 className="h-3 w-3" />
                          {tr('Remove')}
                        </button>
                      )}
                    </div>
                    <input
                      type="url"
                      value={form.imageUrl.startsWith('data:') ? '' : form.imageUrl}
                      onChange={(e) => setForm({ ...form, imageUrl: e.target.value })}
                      placeholder={tr('Or paste a photo link')}
                      className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs focus:border-teal-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <Field label={tr('Barcode')}>
                    <div className="flex gap-1">
                      <input type="text" value={form.barcode} onChange={set('barcode')} className={`${INPUT} min-w-0`} />
                      <button
                        type="button"
                        onClick={handleLookupBarcode}
                        disabled={lookingUp}
                        title={tr('Fill the name from the barcode')}
                        className="shrink-0 rounded-xl border border-teal-200 bg-teal-50 px-2.5 text-teal-700 hover:bg-teal-100 dark:border-teal-800 dark:bg-teal-950/50 dark:text-teal-300"
                      >
                        {lookingUp ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                      </button>
                    </div>
                  </Field>
                  <Field label={tr('Type of product')}>
                    <select value={form.category} onChange={set('category')} className={INPUT}>
                      {PRODUCT_CATEGORIES.filter((c) => c.id !== 'all').map((c) => (
                        <option key={c.id} value={c.id}>
                          {lang === 'hi' ? c.labelHi : c.labelEn}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label={tr('MRP (₹)')}>
                    <input type="number" min={0} step="any" value={form.mrp} onChange={set('mrp')} className={INPUT} />
                  </Field>
                  <Field label={tr('Name in Hindi')}>
                    <input type="text" value={form.nameHi} onChange={set('nameHi')} placeholder={tr('टाटा नमक 1kg')} className={INPUT} />
                  </Field>
                  <Field label={tr('GST %')}>
                    <select
                      value={form.gstPercent}
                      onChange={(e) => setForm({ ...form, gstPercent: Number(e.target.value) })}
                      className={INPUT}
                    >
                      {gstOptions(form.gstPercent).map((rate) => (
                        <option key={rate} value={rate}>
                          {rate}%
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label={tr('GST item code (HSN)')}>
                    <input type="text" value={form.hsnCode} onChange={set('hsnCode')} placeholder="e.g. 1101" className={INPUT} />
                  </Field>
                  <Field label={tr('Warn me when stock is below')}>
                    <input
                      type="number"
                      min={0}
                      step="any"
                      value={form.lowStockThreshold}
                      onChange={set('lowStockThreshold')}
                      className={INPUT}
                    />
                  </Field>
                  <Field label={tr('Your own item code')}>
                    <input type="text" value={form.sku} onChange={set('sku')} className={INPUT} />
                  </Field>
                </div>
              </div>
            )}

            <div className="pt-3 flex gap-2.5">
              <button
                type="button"
                onClick={onClose}
                className="flex-1 rounded-2xl border border-slate-200 py-3 text-sm font-bold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                {tr('Cancel')}
              </button>
              <button
                type="submit"
                className="flex-1 rounded-2xl bg-teal-600 py-3 text-sm font-bold text-white shadow-md hover:bg-teal-700"
              >
                {submitLabel}
              </button>
            </div>
          </form>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
