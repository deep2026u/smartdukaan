import { useEffect, useMemo, useRef, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { Link } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Search,
  ScanBarcode,
  Zap,
  Plus,
  Minus,
  Trash2,
  Clock,
  ShoppingBag,
  ChevronUp,
  X,
  Percent,
  Scale,
  Tag,
} from 'lucide-react';
import {
  countPending,
  createLocalBill,
  db,
  queueChange,
  syncPendingBillsToServer,
  uploadNow,
} from '../services/db';
import { lookupExternalBarcode } from '../services/barcodeLookup';
import { PRODUCT_CATEGORIES } from '../utils/demoData';
import { formatINR, quantityText } from '../utils/formatters';
import { t, tr } from '../utils/i18n';
import { planState, productsLeft } from '../utils/plan';
import { paymentApi } from '../services/api';
import { refreshShop } from '../services/shopUpdates';
import {
  addPackedItem,
  addLooseItem,
  addManualItem,
  addCarryBag,
  setItemQty,
  updateItemQty,
  updateLooseWeight,
  setItemDiscount,
  removeItem,
  setBillDiscount,
  setCustomer,
  setUpiQr,
  clearCart,
  restoreHeldBill,
} from '../store/posSlice';
import { computeCartTotals, itemQuantity } from '../utils/billMath';
import { setPendingSyncCount, showToast } from '../store/uiSlice';
import BarcodeScannerModal from '../components/pos/BarcodeScannerModal';
import LooseWeightModal from '../components/pos/LooseWeightModal';
import ManualItemModal from '../components/pos/ManualItemModal';
import HeldBillsModal from '../components/pos/HeldBillsModal';
import CheckoutModal from '../components/pos/CheckoutModal';
import InvoiceModal from '../components/pos/InvoiceModal';
import ProductFormModal from '../components/products/ProductFormModal';

function findProducts(products, category, text) {
  const q = text.trim().toLowerCase();
  return products.filter((p) => {
    if (category !== 'all' && p.category !== category) return false;
    return !q || [p.name, p.nameHi, p.sku, p.barcode].some((field) => field && field.toLowerCase().includes(q));
  });
}

/** Number of pieces, which can be typed. An empty box goes back to the old number. */
function QtyInput({ value, onChange }) {
  const [text, setText] = useState(null); // null: not being typed in
  return (
    <input
      type="number"
      inputMode="numeric"
      min={1}
      value={text ?? value}
      aria-label={tr('Quantity')}
      onFocus={(e) => {
        setText(String(value));
        e.target.select();
      }}
      onChange={(e) => {
        setText(e.target.value);
        onChange(e.target.value);
      }}
      onBlur={() => setText(null)}
      onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
      className="w-12 bg-transparent text-center text-xs font-extrabold focus:outline-none"
    />
  );
}

const SCAN_KEY_GAP_MS = 60; // a scanner types much faster than a person

export default function PosBillingPage() {
  const dispatch = useDispatch();
  const lang = useSelector((s) => s.ui.lang);
  const shop = useSelector((s) => s.auth.shop);
  const user = useSelector((s) => s.auth.user);
  const pos = useSelector((s) => s.pos);

  const [products, setProducts] = useState([]);
  const [heldBills, setHeldBills] = useState([]);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [category, setCategory] = useState('all');
  const [visibleCount, setVisibleCount] = useState(60);

  // Modals & Mobile Cart Sheet
  const [scannerOpen, setScannerOpen] = useState(false);
  const [manualOpen, setManualOpen] = useState(false);
  const [heldOpen, setHeldOpen] = useState(false);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [mobileCartOpen, setMobileCartOpen] = useState(false);
  const [looseProduct, setLooseProduct] = useState(null);
  const [editingLineId, setEditingLineId] = useState(null);
  const [completedBill, setCompletedBill] = useState(null);
  const [editingItemDiscId, setEditingItemDiscId] = useState(null);
  const [scannedNewProduct, setScannedNewProduct] = useState(null);
  const savingBill = useRef(false);

  const canManageProducts =
    (user?.role || 'owner') === 'owner' || Boolean(user?.permissions?.canManageProducts);
  const canBill = (user?.role || 'owner') === 'owner' || user?.permissions?.canBill !== false;

  async function loadData() {
    const [allProds, allHeld] = await Promise.all([
      db.products.toArray(),
      db.heldBills.orderBy('createdAt').reverse().toArray(),
    ]);
    setProducts(allProds);
    setHeldBills(allHeld);
  }

  useEffect(() => {
    loadData();
    window.addEventListener('sd:data-updated', loadData);
    return () => window.removeEventListener('sd:data-updated', loadData);
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search);
      setVisibleCount(60);
    }, 120);
    return () => clearTimeout(timer);
  }, [search]);

  const totals = useMemo(
    () => computeCartTotals(pos, shop),
    [pos, shop]
  );

  const filteredProducts = useMemo(
    () => findProducts(products, category, debouncedSearch),
    [products, category, debouncedSearch]
  );

  /** Says that more is being sold than the stock shows. The sale goes on: the goods are on the counter. */
  function warnStock(product, wanted) {
    const avail = Number(product.stock || 0);
    if (wanted <= avail) return false;
    dispatch(
      showToast({
        message: tr('{0}: stock shows only {1}. Added to the bill; correct the stock later.', product.name, Math.max(0, avail)),
        type: 'info',
      })
    );
    return true;
  }

  /** Returns 'added', 'warned' (added, with a stock warning) or '' when the weight is still to be asked. */
  function handleProductTap(product) {
    if (product.isLoose) {
      setEditingLineId(null);
      setLooseProduct(product);
      return '';
    }
    const existing = pos.items.find((i) => i.productId === product.id && !i.isLoose);
    dispatch(addPackedItem(product));
    return warnStock(product, (existing?.qty || 0) + 1) ? 'warned' : 'added';
  }

  function stockProblem(item) {
    if (item.isManual) return '';
    const prod = products.find((p) => p.id === item.productId);
    const avail = Number(prod?.stock || 0);
    return prod && itemQuantity(item) > avail ? tr('Stock shows only {0}', Math.max(0, avail)) : '';
  }

  /** False when the plan has ended. Asks the server first, in case the shop has just renewed. */
  async function planAllowsBilling() {
    if (planState(shop) !== 'ended') return true;
    const fresh = await refreshShop(dispatch).catch(() => null);
    if (fresh && planState(fresh) !== 'ended') return true;
    dispatch(
      showToast({
        message:
          (user?.role || 'owner') === 'owner'
            ? tr('Your plan has ended. Choose a plan in Settings → Plan to continue.')
            : tr('The shop plan has ended, so new bills are stopped. Please tell the owner.'),
        type: 'error',
      })
    );
    return false;
  }

  async function handleOpenCheckout() {
    if (!canBill) {
      dispatch(
        showToast({ message: tr('Billing is turned off for your login. Ask the shop owner.'), type: 'error' })
      );
      return;
    }
    if (!(await planAllowsBilling())) return;
    setCheckoutOpen(true);
  }

  async function handleBarcodeDetected(code) {
    const clean = code.trim();
    const match =
      (await db.products.where('barcode').equals(clean).first()) ||
      products.find((p) => p.sku?.toLowerCase() === clean.toLowerCase());

    if (!match) {
      dispatch(showToast({ message: tr('New barcode {0}. Looking for its name...', clean), type: 'info' }));
      const external = await lookupExternalBarcode(clean);
      setScannedNewProduct({
        barcode: clean,
        name: external?.name || '',
        category: external?.category || 'staples',
        unit: external?.unit || 'packet',
      });
      return;
    }
    if (handleProductTap(match) !== 'added') return;
    dispatch(
      showToast({
        message: tr('Added {0} ({1})', lang === 'hi' ? match.nameHi || match.name : match.name, formatINR(match.sellingPrice)),
        type: 'success',
      })
    );
  }

  async function handleSaveScannedProduct(product) {
    if (productsLeft(shop, await db.products.count()) < 1) {
      dispatch(
        showToast({
          message: tr('Your plan allows {0} products. Choose a bigger plan in Settings → Plan.', shop.planAccess.limits.maxProducts),
          type: 'error',
        })
      );
      return;
    }
    const saved = { ...product, clientId: product.id };
    await db.products.put(saved);
    await queueChange('productSave', saved);
    await loadData();
    const problem = await uploadNow();
    if (problem) {
      dispatch(showToast({ message: problem, type: 'error' }));
      return;
    }
    dispatch(
      showToast({
        message: tr('{0} saved. Scan it again to add it to the bill.', saved.name),
        type: 'success',
      })
    );
  }

  function handleSearchKeyDown(e) {
    if (e.key === 'Enter' && search.trim()) {
      const q = search.trim().toLowerCase();
      const exactBarcode = products.find((p) => p.barcode?.toLowerCase() === q || p.sku?.toLowerCase() === q);
      // The list on screen follows the typing a moment later, so look again for what is typed now
      const found = findProducts(products, category, search);
      if (exactBarcode) {
        handleProductTap(exactBarcode);
        setSearch('');
      } else if (found.length === 1) {
        handleProductTap(found[0]);
        setSearch('');
      } else if (/^\d{6,14}$/.test(search.trim())) {
        handleBarcodeDetected(search.trim());
        setSearch('');
      }
    }
  }

  // A USB or Bluetooth scanner works like a keyboard. This hears it when no box is selected.
  const onScan = useRef(null);
  const busy =
    scannerOpen || manualOpen || heldOpen || checkoutOpen || looseProduct || completedBill || scannedNewProduct;
  useEffect(() => {
    onScan.current = busy ? null : handleBarcodeDetected;
  });
  useEffect(() => {
    let typed = '';
    let lastAt = 0;
    function onKeyDown(e) {
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.ctrlKey || e.altKey || e.metaKey) return;
      if (e.timeStamp - lastAt > SCAN_KEY_GAP_MS) typed = '';
      lastAt = e.timeStamp;
      if (e.key === 'Enter' && typed.length >= 4) {
        e.preventDefault(); // or it would press the button used last
        e.stopPropagation();
        onScan.current?.(typed);
        typed = '';
      } else if (e.key.length === 1) typed += e.key;
    }
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, []);

  async function handleHoldBill() {
    if (pos.items.length === 0) return;
    const heldRecord = {
      id: `held-${Date.now()}`,
      createdAt: new Date().toISOString(),
      label: pos.customer?.name || tr('Bill ({0} items)', pos.items.length),
      items: pos.items,
      billDiscountType: pos.billDiscountType,
      billDiscountValue: pos.billDiscountValue,
      customer: pos.customer,
      upiQr: pos.upiQr || null,
      grandTotal: totals.grandTotal,
    };
    await db.heldBills.put(heldRecord);
    dispatch(clearCart());
    setMobileCartOpen(false);
    await loadData();
    dispatch(showToast({ message: tr('Bill kept aside'), type: 'info' }));
  }

  async function handleResumeHeld(held) {
    // Park what is in the cart now instead of throwing it away
    if (pos.items.length > 0) await handleHoldBill();
    await db.heldBills.delete(held.id);
    dispatch(restoreHeldBill(held));
    setHeldOpen(false);
    await loadData();
    dispatch(showToast({ message: tr('Bill opened again'), type: 'success' }));
  }

  /** Nobody should pay the QR of a bill that was thrown away. If they just did, the owner sees it in Settings. */
  const dropQr = (upiQr) => {
    if (upiQr) paymentApi.closeQr(upiQr.ref).catch(() => {});
  };

  async function handleDeleteHeld(id) {
    dropQr((await db.heldBills.get(id))?.upiQr);
    await db.heldBills.delete(id);
    await loadData();
  }

  async function handleCompleteBill(payment) {
    // A double tap must not make two bills
    if (savingBill.current) return;
    savingBill.current = true;
    try {
      if (!(await planAllowsBilling())) return;
      const bill = await createLocalBill({
        totals,
        customer: pos.customer,
        payment,
        counterCode: (user?.role || 'owner') === 'owner' ? 'OWNER' : user?.assignedCounter || 'C1',
      });
      dispatch(clearCart());
      setCheckoutOpen(false);
      setMobileCartOpen(false);
      setCompletedBill(bill);
      dispatch(setPendingSyncCount(await countPending()));
      await loadData();
      uploadBill(bill);
    } catch (err) {
      console.error(err);
      dispatch(
        showToast({ message: tr('The bill was not saved. Please try again.'), type: 'error' })
      );
    } finally {
      savingBill.current = false;
    }
  }

  /** Runs behind the receipt so the next customer never waits for the network. */
  async function uploadBill(bill) {
    await syncPendingBillsToServer().catch(() => {});
    const saved = await db.bills.get(bill.id);
    if (saved?.syncStatus === 'synced') {
      setCompletedBill((shown) => (shown?.id === bill.id ? saved : shown));
    }
    dispatch(setPendingSyncCount(await countPending()));
  }

  // Reusable Cart Panel Content (Desktop Sidebar & Mobile Sheet)
  function renderCartContent() {
    return (
      <div className="flex flex-col h-full bg-white dark:bg-slate-900">
        {/* Cart Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <ShoppingBag className="h-5 w-5 text-teal-600" />
            <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">
              {t(lang, 'cart')} ({pos.items.length})
            </h2>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setHeldOpen(true)}
              className="relative flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <Clock className="h-3.5 w-3.5 text-amber-500" />
              {t(lang, 'heldBills')}
              {heldBills.length > 0 && (
                <span className="ml-0.5 rounded-full bg-amber-500 px-1.5 text-xs text-white">
                  {heldBills.length}
                </span>
              )}
            </button>
            {pos.items.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  if (!window.confirm(tr('Remove all items from this bill?'))) return;
                  dropQr(pos.upiQr);
                  dispatch(clearCart());
                }}
                className="rounded-xl p-1.5 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                title={t(lang, 'clearCart')}
              >
                <Trash2 className="h-4 w-4" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setMobileCartOpen(false)}
              className="lg:hidden rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Cart Items */}
        <div className="flex-1 overflow-y-auto px-4 py-3 space-y-2.5">
          {totals.items.length === 0 ? (
            <div className="h-full min-h-[200px] flex flex-col items-center justify-center text-center text-slate-400 px-6">
              <ShoppingBag className="h-12 w-12 mb-3 text-slate-300 dark:text-slate-700" />
              <p className="text-sm font-medium">{t(lang, 'emptyCart')}</p>
            </div>
          ) : (
            totals.items.map((item) => (
              <div
                key={item.lineId}
                className="rounded-2xl border border-slate-100 bg-slate-50/80 p-3 dark:border-slate-800 dark:bg-slate-800/50"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold text-slate-900 dark:text-white leading-snug">
                      {item.emoji} {lang === 'hi' ? item.nameHi || item.name : item.name}
                    </p>
                    <div className="flex items-center gap-1 text-xs text-slate-500 mt-0.5">
                      <span>{formatINR(item.sellingPrice)} / {item.isLoose ? 'kg' : item.unit}</span>
                      {item.itemDiscount > 0 && (
                        <span className="text-emerald-600 dark:text-emerald-400">-₹{item.itemDiscount}</span>
                      )}
                      {item.gstPercent > 0 && (
                        <span>{'• '}{tr('GST {0}%', item.gstPercent)}</span>
                      )}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-sm font-extrabold text-slate-900 dark:text-white">
                      {formatINR(item.lineTotal)}
                    </p>
                    <p className="text-xs text-slate-500">
                      {item.qty > 1 ? `×${item.qty}` : ''}
                      {item.itemDiscount > 0 && ` ${tr('• Discount: -₹{0}', item.itemDiscount)}`}
                      {item.gstAmount > 0 && ` ${tr('• GST: ₹{0}', item.gstAmount)}`}
                    </p>
                  </div>
                </div>

                <div className="mt-2.5 flex items-center justify-between gap-2">
                  {item.isLoose ? (
                    <button
                      type="button"
                      onClick={() => {
                        const prod = products.find((p) => p.id === item.productId) || {
                          id: item.productId,
                          name: item.name,
                          sellingPrice: item.sellingPrice,
                          emoji: item.emoji,
                        };
                        setEditingLineId(item.lineId);
                        setLooseProduct({ ...prod, initialGrams: item.weightGrams });
                      }}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-amber-100 px-3 py-1.5 text-xs font-bold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
                    >
                      <Scale className="h-3.5 w-3.5" />
                      {quantityText(item)}
                    </button>
                  ) : (
                    <div className="inline-flex items-center rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900">
                      <button
                        type="button"
                        onClick={() => dispatch(updateItemQty({ lineId: item.lineId, delta: -1 }))}
                        className="p-2 text-slate-600 hover:text-rose-600 dark:text-slate-300"
                      >
                        <Minus className="h-3.5 w-3.5" />
                      </button>
                      <QtyInput
                        value={item.qty}
                        onChange={(qty) => dispatch(setItemQty({ lineId: item.lineId, qty }))}
                      />
                      <button
                        type="button"
                        onClick={() => dispatch(updateItemQty({ lineId: item.lineId, delta: 1 }))}
                        className="p-2 text-slate-600 hover:text-teal-600 dark:text-slate-300"
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        setEditingItemDiscId(
                          editingItemDiscId === item.lineId ? null : item.lineId
                        )
                      }
                      className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold ${
                        item.itemDiscount > 0
                          ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                          : 'text-slate-500 hover:bg-slate-200/70 dark:hover:bg-slate-700'
                      }`}
                    >
                      <Tag className="h-3 w-3" />
                      {item.itemDiscount > 0 ? `-₹${item.itemDiscount}` : tr('Discount')}
                    </button>
                    <button
                      type="button"
                      onClick={() => dispatch(removeItem(item.lineId))}
                      className="rounded-lg p-1.5 text-slate-400 hover:text-rose-500"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {stockProblem(item) && (
                  <p className="mt-1.5 text-xs font-semibold text-amber-700 dark:text-amber-400">{stockProblem(item)}</p>
                )}

                {editingItemDiscId === item.lineId && (
                  <div className="mt-2 flex items-center gap-2 pt-2 border-t border-slate-200 dark:border-slate-700">
                    <span className="text-xs font-semibold text-slate-500">{tr('Discount (₹):')}</span>
                    <input
                      type="number"
                      min={0}
                      value={item.itemDiscount || ''}
                      onChange={(e) =>
                        dispatch(
                          setItemDiscount({ lineId: item.lineId, discount: e.target.value })
                        )
                      }
                      className="w-24 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-bold dark:border-slate-700 dark:bg-slate-900"
                      placeholder="0"
                    />
                  </div>
                )}
              </div>
            ))
          )}
        </div>

        {/* Cart Summary & Actions */}
        <div className="border-t border-slate-200 bg-slate-50/80 p-4 space-y-3 dark:border-slate-800 dark:bg-slate-900">
          {/* Quick Carry Bag Charge (₹5 / ₹10) */}
          <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-white px-3 py-2 dark:border-slate-800 dark:bg-slate-800/70">
            <span className="text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
              <ShoppingBag className="h-3.5 w-3.5 text-teal-600" />
              {tr('Carry Bag')}
            </span>
            <div className="flex items-center gap-1.5">
              {[5, 10].map((bagPrice) => (
                <button
                  key={bagPrice}
                  type="button"
                  onClick={() => dispatch(addCarryBag(bagPrice))}
                  className="rounded-lg border border-teal-200 bg-teal-50 px-2.5 py-1 text-xs font-extrabold text-teal-700 hover:bg-teal-100 active:scale-95 transition dark:border-teal-800 dark:bg-teal-950/60 dark:text-teal-300"
                >
                  + ₹{bagPrice}
                </button>
              ))}
            </div>
          </div>

          {/* Bill Discount Input */}
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-600 dark:text-slate-300 flex items-center gap-1">
              <Percent className="h-3.5 w-3.5 text-teal-600" />
              {t(lang, 'billDiscount')}
            </span>
            <div className="flex items-center gap-1.5">
              <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 dark:border-slate-700 dark:bg-slate-800">
                {['flat', 'percent'].map((type) => (
                  <button
                    key={type}
                    type="button"
                    onClick={() =>
                      dispatch(setBillDiscount({ type, value: pos.billDiscountValue }))
                    }
                    className={`rounded-md px-2 py-0.5 text-xs font-bold ${
                      pos.billDiscountType === type
                        ? 'bg-teal-600 text-white'
                        : 'text-slate-500'
                    }`}
                  >
                    {type === 'flat' ? '₹' : '%'}
                  </button>
                ))}
              </div>
              <input
                type="number"
                min={0}
                value={pos.billDiscountValue || ''}
                onChange={(e) =>
                  dispatch(
                    setBillDiscount({ type: pos.billDiscountType, value: e.target.value })
                  )
                }
                placeholder="0"
                className="w-20 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-right text-xs font-bold focus:border-teal-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
          </div>

          <div className="space-y-1 text-xs">
            <div className="flex justify-between text-slate-500">
              <span>{t(lang, 'subtotal')}</span>
              <span>{formatINR(totals.subtotal)}</span>
            </div>
            {(totals.itemDiscountTotal > 0 || totals.billDiscountAmount > 0) && (
              <div className="flex justify-between text-emerald-600 font-semibold">
                <span>{tr('Total Discount')}</span>
                <span>-{formatINR(totals.itemDiscountTotal + totals.billDiscountAmount)}</span>
              </div>
            )}
            {totals.gstTotal > 0 && (
              <div className="flex justify-between text-slate-400">
                <span>{t(lang, 'gstIncluded')}</span>
                <span>{formatINR(totals.gstTotal)}</span>
              </div>
            )}
            {totals.roundOff !== 0 && (
              <div className="flex justify-between text-slate-400">
                <span>{tr('Round off')}</span>
                <span>{formatINR(totals.roundOff)}</span>
              </div>
            )}
            <div className="flex justify-between text-base font-extrabold text-slate-900 dark:text-white pt-1.5 border-t border-slate-200 dark:border-slate-800">
              <span>{t(lang, 'grandTotal')}</span>
              <span className="text-teal-600 dark:text-teal-400">{formatINR(totals.grandTotal)}</span>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              disabled={pos.items.length === 0}
              onClick={handleHoldBill}
              className="rounded-2xl border border-slate-200 bg-white py-3 text-xs font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              {t(lang, 'holdBill')}
            </button>
            <button
              type="button"
              disabled={pos.items.length === 0}
              onClick={handleOpenCheckout}
              className="col-span-2 rounded-2xl bg-teal-600 py-3 text-sm font-extrabold text-white shadow-md hover:bg-teal-700 disabled:opacity-40 active:scale-[0.99] transition"
            >
              {t(lang, 'checkout')} • {formatINR(totals.grandTotal)}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-[calc(100vh-64px)] overflow-hidden">
      {/* Left: Catalog & Search */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Top Search & Action Bar */}
        <div className="p-3 sm:p-4 bg-white border-b border-slate-200 dark:bg-slate-900 dark:border-slate-800 space-y-3">
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="absolute left-3.5 top-3 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={handleSearchKeyDown}
                placeholder={t(lang, 'searchPlaceholder')}
                className="w-full rounded-2xl border border-slate-200 bg-slate-50 py-2.5 pl-10 pr-9 text-sm font-medium focus:border-teal-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  className="absolute right-3 top-2.5 text-slate-400 hover:text-slate-600"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => setScannerOpen(true)}
              className="flex items-center gap-1.5 rounded-2xl bg-teal-600 px-3.5 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-teal-700 shrink-0"
            >
              <ScanBarcode className="h-4 w-4" />
              <span className="hidden sm:inline">{t(lang, 'scanBarcode')}</span>
            </button>

            <button
              type="button"
              onClick={() => setManualOpen(true)}
              className="flex items-center gap-1.5 rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 shrink-0"
            >
              <Zap className="h-4 w-4 text-amber-500" />
              <span className="hidden sm:inline">{t(lang, 'manualEntry')}</span>
            </button>
          </div>

          {/* Category Filter Pills */}
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
            {PRODUCT_CATEGORIES.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setCategory(cat.id)}
                className={`whitespace-nowrap rounded-xl px-3.5 py-1.5 text-xs font-bold transition ${
                  category === cat.id
                    ? 'bg-slate-900 text-white dark:bg-teal-600'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'
                }`}
              >
                {lang === 'hi' ? cat.labelHi : cat.labelEn}
              </button>
            ))}
          </div>
        </div>

        {/* Product Grid */}
        <div className="flex-1 overflow-y-auto p-3 sm:p-4 pb-28 lg:pb-4">
          {filteredProducts.length === 0 ? (
            <div className="py-16 text-center text-slate-400">
              {products.length === 0 ? (
                <>
                  <p className="text-sm font-semibold text-slate-600 dark:text-slate-300">
                    {tr('You have not added any products yet.')}
                  </p>
                  {canManageProducts ? (
                    <Link
                      to="/products"
                      className="mt-3 inline-block rounded-xl bg-teal-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-teal-700"
                    >
                      {tr('Add Product')}
                    </Link>
                  ) : (
                    <p className="text-sm">{tr('Ask the shop owner to add products.')}</p>
                  )}
                </>
              ) : (
                <p className="text-sm font-medium">{tr('No product found. Check the name, or use Quick Item.')}</p>
              )}
            </div>
          ) : (
            <>
            <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-2.5 sm:gap-3">
              {filteredProducts.slice(0, visibleCount).map((product) => {
                const isLow = product.stock <= (product.lowStockThreshold || 10);
                const cartItem = pos.items.find((i) => i.productId === product.id);
                const mrpSave =
                  product.mrp > product.sellingPrice
                    ? Math.round(product.mrp - product.sellingPrice)
                    : 0;
                return (
                  <motion.button
                    key={product.id}
                    type="button"
                    whileTap={{ scale: 0.96 }}
                    onClick={() => handleProductTap(product)}
                    className={`group relative flex flex-col justify-between rounded-2xl border p-3 text-left shadow-sm hover:shadow-md transition dark:bg-slate-900 ${
                      cartItem
                        ? 'border-teal-500 bg-teal-50/30 ring-1 ring-teal-500/30 dark:border-teal-500 dark:bg-teal-950/20'
                        : 'border-slate-200/80 bg-white hover:border-teal-400 dark:border-slate-800'
                    }`}
                  >
                    {cartItem && (
                      <span className="absolute -top-2 -right-2 z-10 rounded-full bg-teal-600 px-2 py-0.5 text-xs font-extrabold text-white shadow-sm">
                        {cartItem.isLoose
                          ? quantityText(cartItem)
                          : tr('{0} in bill', cartItem.qty)}
                      </span>
                    )}
                    <div>
                      <div className="flex items-start justify-between gap-2 mb-2">
                        {product.imageUrl ? (
                          <img
                            src={product.imageUrl}
                            alt={product.name}
                            className="h-11 w-11 rounded-xl object-cover ring-1 ring-slate-100 dark:ring-slate-700"
                          />
                        ) : (
                          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-slate-50 text-2xl ring-1 ring-slate-100 dark:bg-slate-800 dark:ring-slate-700">
                            {product.emoji || '📦'}
                          </span>
                        )}
                        <div className="flex flex-col items-end gap-1">
                          {product.isLoose && (
                            <span className="rounded-md bg-amber-100 px-1.5 py-0.5 text-xs font-bold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                              {t(lang, 'looseItem')}
                            </span>
                          )}
                          <span
                            className={`rounded-md px-1.5 py-0.5 text-xs font-semibold ${
                              isLow
                                ? 'bg-rose-50 text-rose-600 dark:bg-rose-950/50 dark:text-rose-300'
                                : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
                            }`}
                          >
                            {product.stock} {tr(product.unit || '')}
                          </span>
                          {mrpSave > 0 && (
                            <span className="rounded-md bg-emerald-50 px-1.5 py-0.5 text-xs font-bold text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
                              {tr('₹{0} off', mrpSave)}
                            </span>
                          )}
                        </div>
                      </div>

                      <h3 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white line-clamp-2 leading-snug">
                        {lang === 'hi' ? product.nameHi || product.name : product.name}
                      </h3>
                    </div>

                    <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-2 dark:border-slate-700 dark:bg-slate-800/50">
                      <div className="flex items-baseline justify-between gap-1">
                        <span className="text-sm sm:text-base font-extrabold text-teal-600 dark:text-teal-400">
                          {formatINR(product.sellingPrice)}
                        </span>
                        {product.isLoose && (
                          <span className="text-xs font-semibold text-slate-400">{tr('/kg')}</span>
                        )}
                        {product.mrp > product.sellingPrice && (
                          <span className="ml-1 text-xs text-slate-400 line-through">
                            M.R.P. {formatINR(product.mrp)}
                          </span>
                        )}
                      </div>
                      {product.mrp > product.sellingPrice && (
                        <div className="flex justify-between mt-0.5">
                          <span className="text-xs text-emerald-600 font-bold dark:text-emerald-400">
                            {tr('₹{0} below MRP', Math.round(product.mrp - product.sellingPrice))}
                          </span>
                          {shop?.gstEnabled && (
                            <span className="text-xs text-slate-500">{tr('GST {0}%', product.gstPercent || 0)}</span>
                          )}
                        </div>
                      )}
                      {shop?.gstEnabled && !(product.mrp > product.sellingPrice) && (
                        <div className="flex justify-between mt-0.5">
                          {shop?.gstEnabled && (
                            <span className="text-xs text-slate-500">{tr('GST {0}%', product.gstPercent || 0)}</span>
                          )}
                        </div>
                      )}
                    </div>
                    <span className="flex h-7 w-7 items-center justify-center rounded-xl bg-teal-50 text-teal-600 group-hover:bg-teal-600 group-hover:text-white transition dark:bg-teal-950/60 dark:text-teal-300">
                      <Plus className="h-4 w-4" />
                    </span>
                  </motion.button>
                );
              })}
            </div>
            {filteredProducts.length > visibleCount && (
              <div className="mt-4 text-center">
                <button
                  type="button"
                  onClick={() => setVisibleCount((c) => c + 60)}
                  className="rounded-2xl border border-slate-200 bg-white px-5 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                >
                  {tr('Show more ({0} left)', filteredProducts.length - visibleCount)}
                </button>
              </div>
            )}
            </>
          )}
        </div>
      </div>

      {/* Desktop Right Cart Panel */}
      <aside className="hidden lg:flex lg:w-[390px] xl:w-[420px] flex-col border-l border-slate-200 dark:border-slate-800 shrink-0">
        {renderCartContent()}
      </aside>

      {/* Mobile Sticky Bottom Cart Bar (One-Hand Billing) */}
      <div className="lg:hidden fixed bottom-16 inset-x-3 z-20">
        <button
          type="button"
          onClick={() => setMobileCartOpen(true)}
          className="w-full flex items-center justify-between rounded-2xl bg-slate-900 px-4 py-3 text-white shadow-xl dark:bg-teal-600"
        >
          <div className="flex items-center gap-2.5">
            <span className="flex h-7 min-w-[28px] items-center justify-center rounded-lg bg-teal-500 px-1.5 text-xs font-extrabold text-white dark:bg-slate-900">
              {pos.items.length}
            </span>
            <div className="text-left">
              <p className="text-xs font-bold">
                {pos.items.length === 0 ? t(lang, 'cart') : tr('{0} items in bill', pos.items.length)}
              </p>
              <p className="text-xs text-slate-300">{tr('Tap to see the bill')}</p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="text-base font-extrabold">{formatINR(totals.grandTotal)}</span>
            <ChevronUp className="h-4 w-4" />
          </div>
        </button>
      </div>

      {/* Mobile Slide-Up Cart Sheet */}
      <AnimatePresence>
        {mobileCartOpen && (
          <div className="lg:hidden fixed inset-0 z-50 flex flex-col justify-end bg-slate-950/60 backdrop-blur-sm">
            <motion.div
              initial={{ y: '100%' }}
              animate={{ y: 0 }}
              exit={{ y: '100%' }}
              transition={{ type: 'spring', damping: 28, stiffness: 300 }}
              className="h-[88vh] w-full rounded-t-3xl overflow-hidden shadow-2xl"
            >
              {renderCartContent()}
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Modals */}
      <BarcodeScannerModal
        isOpen={scannerOpen}
        onClose={() => setScannerOpen(false)}
        onDetected={handleBarcodeDetected}
        sampleProducts={products}
      />

      <LooseWeightModal
        product={looseProduct}
        onClose={() => {
          setLooseProduct(null);
          setEditingLineId(null);
        }}
        onConfirm={(prod, grams) => {
          if (editingLineId) {
            dispatch(updateLooseWeight({ lineId: editingLineId, weightGrams: grams }));
          } else {
            dispatch(addLooseItem({ product: prod, weightGrams: grams }));
          }
        }}
      />

      <ManualItemModal
        isOpen={manualOpen}
        onClose={() => setManualOpen(false)}
        onAdd={(item) => dispatch(addManualItem(item))}
        products={products}
        onSelectCatalogProduct={handleProductTap}
      />

      <HeldBillsModal
        isOpen={heldOpen}
        onClose={() => setHeldOpen(false)}
        heldBills={heldBills}
        onResume={handleResumeHeld}
        onDelete={handleDeleteHeld}
      />

      <CheckoutModal
        isOpen={checkoutOpen}
        onClose={() => setCheckoutOpen(false)}
        totals={totals}
        shop={shop}
        customer={pos.customer}
        onCustomerChange={(patch) => dispatch(setCustomer(patch))}
        onCompleteBill={handleCompleteBill}
        upiQr={pos.upiQr || null}
        onUpiQrChange={(qr) => dispatch(setUpiQr(qr))}
      />

      <InvoiceModal
        bill={completedBill}
        shop={shop}
        onClose={() => setCompletedBill(null)}
        onNewBill={() => setCompletedBill(null)}
      />

      <ProductFormModal
        isOpen={Boolean(scannedNewProduct)}
        onClose={() => setScannedNewProduct(null)}
        initialProduct={scannedNewProduct}
        onSave={handleSaveScannedProduct}
        submitLabel={tr('Save to Products')}
      />
    </div>
  );
}
