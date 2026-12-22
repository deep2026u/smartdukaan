import { useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Zap, X, Scale, Package, Plus } from 'lucide-react';
import { formatINR } from '../../utils/formatters';
import { gstOptions } from '../../utils/gst';
import { tr, useLang } from '../../utils/i18n';

const QUICK_WEIGHTS = [
  { label: '100g', value: 100, unit: 'g' },
  { label: '250g', value: 250, unit: 'g' },
  { label: '500g', value: 500, unit: 'g' },
  { label: '1kg', value: 1, unit: 'kg' },
];

export default function ManualItemModal({
  isOpen,
  onClose,
  onAdd,
  products = [],
  onSelectCatalogProduct,
}) {
  useLang();
  const [name, setName] = useState('');
  const [itemType, setItemType] = useState('packed'); // 'packed' | 'loose'
  const [price, setPrice] = useState('');
  const [qty, setQty] = useState(1);
  const [weightValue, setWeightValue] = useState(500);
  const [weightUnit, setWeightUnit] = useState('g'); // 'g' | 'kg'
  const [gstPercent, setGstPercent] = useState(0);
  const [showSuggestions, setShowSuggestions] = useState(true);

  const relatedProducts = useMemo(() => {
    const q = name.trim().toLowerCase();
    if (!q || !showSuggestions) return [];
    return products
      .filter(
        (p) =>
          p.name?.toLowerCase().includes(q) ||
          p.nameHi?.toLowerCase().includes(q) ||
          p.sku?.toLowerCase().includes(q) ||
          p.barcode?.toLowerCase().includes(q)
      )
      .slice(0, 4);
  }, [name, products, showSuggestions]);

  if (!isOpen) return null;

  const weightGrams =
    itemType === 'loose'
      ? weightUnit === 'kg'
        ? (Number(weightValue) || 0) * 1000
        : Number(weightValue) || 0
      : 0;

  const calculatedTotal =
    itemType === 'loose'
      ? Math.round(((weightGrams / 1000) * (Number(price) || 0)) * 100) / 100
      : Math.round(((Number(qty) || 1) * (Number(price) || 0)) * 100) / 100;

  function resetForm() {
    setName('');
    setItemType('packed');
    setPrice('');
    setQty(1);
    setWeightValue(500);
    setWeightUnit('g');
    setGstPercent(0);
    setShowSuggestions(true);
  }

  function handleFillFromProduct(product) {
    setName(product.name);
    setPrice(String(product.sellingPrice));
    setGstPercent(Number(product.gstPercent || 0));
    if (product.isLoose) {
      setItemType('loose');
      setWeightValue(500);
      setWeightUnit('g');
    } else {
      setItemType('packed');
      setQty(1);
    }
    setShowSuggestions(false);
  }

  function handleSubmit(e) {
    e.preventDefault();
    if (!name.trim() || !price || Number(price) <= 0) return;
    if (itemType === 'loose' && weightGrams <= 0) return;

    onAdd({
      name: name.trim(),
      sellingPrice: Number(price),
      qty: itemType === 'packed' ? Number(qty) || 1 : 1,
      gstPercent: Number(gstPercent) || 0,
      isLoose: itemType === 'loose',
      weightGrams,
      unit: itemType === 'loose' ? 'kg' : 'pcs',
    });
    resetForm();
    onClose();
  }

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-sm p-0 sm:p-4">
        <motion.div
          initial={{ opacity: 0, y: 36 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 36 }}
          className="w-full max-w-md rounded-t-3xl sm:rounded-3xl bg-white p-5 shadow-2xl dark:bg-slate-900 border border-slate-200 dark:border-slate-800 max-h-[90vh] overflow-y-auto"
        >
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-teal-50 text-teal-600 dark:bg-teal-950/60">
                <Zap className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  {tr('Quick Item')}
                </h3>
                <p className="text-xs text-slate-500">
                  {tr('Add something that is not in your product list')}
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

          <form onSubmit={handleSubmit} className="space-y-3.5">
            {/* Item Type Toggle: Packed vs Loose Weight */}
            <div className="grid grid-cols-2 gap-1.5 rounded-2xl bg-slate-100 p-1 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => setItemType('packed')}
                className={`flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-bold transition ${
                  itemType === 'packed'
                    ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <Package className="h-3.5 w-3.5" />
                {tr('By piece')}
              </button>
              <button
                type="button"
                onClick={() => setItemType('loose')}
                className={`flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-bold transition ${
                  itemType === 'loose'
                    ? 'bg-white text-amber-700 shadow-sm dark:bg-slate-900 dark:text-amber-300'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <Scale className="h-3.5 w-3.5" />
                {tr('By weight')}
              </button>
            </div>

            {/* Item Name + Related Catalog Suggestions */}
            <div className="relative">
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                {tr('Item Name *')}
              </label>
              <input
                type="text"
                required
                autoFocus
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  setShowSuggestions(true);
                }}
                placeholder={
                  itemType === 'loose'
                    ? tr('e.g. Toor Dal, Sugar, Basmati Rice')
                    : tr('e.g. Tata Tea Gold, Fresh Coriander')
                }
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm focus:border-teal-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800"
              />

              {/* Related Catalog Items */}
              {relatedProducts.length > 0 && (
                <div className="mt-2 rounded-2xl border border-teal-200 bg-teal-50/50 p-2 space-y-1 dark:border-teal-900/60 dark:bg-teal-950/20">
                  <p className="px-2 text-xs font-bold uppercase tracking-wider text-teal-700 dark:text-teal-300">
                    {tr('Already in your products')}
                  </p>
                  {relatedProducts.map((p) => (
                    <div
                      key={p.id}
                      className="flex items-center justify-between gap-2 rounded-xl bg-white px-2.5 py-2 shadow-xs border border-slate-100 dark:bg-slate-900 dark:border-slate-800"
                    >
                      <button
                        type="button"
                        onClick={() => handleFillFromProduct(p)}
                        className="flex-1 text-left min-w-0"
                      >
                        <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                          {p.emoji || '📦'} {p.name}
                        </p>
                        <p className="text-xs text-slate-500">
                          {tr('{0}{1} • Stock: {2}', formatINR(p.sellingPrice), p.isLoose ? '/kg' : `/${p.unit}`, p.stock)}
                        </p>
                      </button>
                      {onSelectCatalogProduct && (
                        <button
                          type="button"
                          onClick={() => {
                            resetForm();
                            onClose();
                            onSelectCatalogProduct(p);
                          }}
                          className="flex items-center gap-1 rounded-lg bg-teal-600 px-2.5 py-1.5 text-xs font-bold text-white hover:bg-teal-700 shrink-0"
                        >
                          <Plus className="h-3 w-3" />
                          {tr('Add')}
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {itemType === 'packed' ? (
              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    {tr('Price (₹) *')}
                  </label>
                  <input
                    type="number"
                    required
                    min={0.5}
                    step="0.5"
                    value={price}
                    onChange={(e) => setPrice(e.target.value)}
                    placeholder="20"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-bold focus:border-teal-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    {tr('Quantity')}
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={qty}
                    onChange={(e) => setQty(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-bold focus:border-teal-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    {tr('GST %')}
                  </label>
                  <select
                    value={gstPercent}
                    onChange={(e) => setGstPercent(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2.5 text-sm font-semibold focus:border-teal-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                  >
                    {gstOptions(gstPercent).map((rate) => (
                      <option key={rate} value={rate}>
                        {rate}%
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                {/* Quick Weight Chips */}
                <div className="grid grid-cols-4 gap-1.5">
                  {QUICK_WEIGHTS.map((w) => {
                    const isActive =
                      Number(weightValue) === w.value && weightUnit === w.unit;
                    return (
                      <button
                        key={w.label}
                        type="button"
                        onClick={() => {
                          setWeightValue(w.value);
                          setWeightUnit(w.unit);
                        }}
                        className={`rounded-xl py-2 text-xs font-bold border transition ${
                          isActive
                            ? 'border-teal-600 bg-teal-600 text-white'
                            : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                        }`}
                      >
                        {w.label}
                      </button>
                    );
                  })}
                </div>

                <div className="grid grid-cols-12 gap-2">
                  <div className="col-span-4">
                    <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                      {tr('Price for 1 kg (₹) *')}
                    </label>
                    <input
                      type="number"
                      required
                      min={1}
                      step="0.5"
                      value={price}
                      onChange={(e) => setPrice(e.target.value)}
                      placeholder="120"
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-bold focus:border-teal-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                    />
                  </div>
                  <div className="col-span-5">
                    <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                      {tr('Weight')}
                    </label>
                    <div className="flex">
                      <input
                        type="number"
                        required
                        min={0.01}
                        step={weightUnit === 'kg' ? '0.05' : '10'}
                        value={weightValue}
                        onChange={(e) => setWeightValue(e.target.value)}
                        className="w-full rounded-l-xl border border-r-0 border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-bold focus:border-teal-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                      />
                      <select
                        value={weightUnit}
                        onChange={(e) => {
                          const nextUnit = e.target.value;
                          if (nextUnit === 'kg' && weightUnit === 'g') {
                            setWeightValue(Math.max(0.05, Number(weightValue || 0) / 1000));
                          } else if (nextUnit === 'g' && weightUnit === 'kg') {
                            setWeightValue(Math.round(Number(weightValue || 0) * 1000));
                          }
                          setWeightUnit(nextUnit);
                        }}
                        className="rounded-r-xl border border-slate-200 bg-slate-100 px-2 py-2.5 text-xs font-bold text-slate-700 dark:border-slate-700 dark:bg-slate-700 dark:text-slate-200"
                      >
                        <option value="g">g</option>
                        <option value="kg">{tr('kg')}</option>
                      </select>
                    </div>
                  </div>
                  <div className="col-span-3">
                    <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                      {tr('GST %')}
                    </label>
                    <select
                      value={gstPercent}
                      onChange={(e) => setGstPercent(Number(e.target.value))}
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 px-2 py-2.5 text-sm font-semibold focus:border-teal-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                    >
                      {gstOptions(gstPercent).map((rate) => (
                        <option key={rate} value={rate}>
                          {rate}%
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>
            )}

            {/* Live Calculated Total Preview */}
            {Number(price) > 0 && (
              <div className="flex items-center justify-between rounded-2xl bg-teal-50 px-4 py-2.5 dark:bg-teal-950/40">
                <span className="text-xs font-semibold text-teal-800 dark:text-teal-200">
                  {tr('Total{0}', itemType === 'loose' &&
                    ` (${weightGrams >= 1000 ? `${(weightGrams / 1000).toFixed(2)} kg` : `${weightGrams} g`})`)}
                </span>
                <span className="text-base font-extrabold text-teal-700 dark:text-teal-300">
                  {formatINR(calculatedTotal)}
                </span>
              </div>
            )}

            <button
              type="submit"
              className="w-full rounded-2xl bg-teal-600 py-3.5 text-sm font-bold text-white shadow-md hover:bg-teal-700 transition mt-2"
            >
              {tr('Add to Bill')}
            </button>
          </form>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
