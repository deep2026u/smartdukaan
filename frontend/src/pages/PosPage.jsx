import { useEffect, useMemo, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import {
  Search,
  ScanBarcode,
  PlusCircle,
  PauseCircle,
  Trash2,
  Plus,
  Minus,
  ShoppingCart,
  Tag,
  ChevronUp,
  ChevronDown,
  Clock,
} from 'lucide-react';
import {
  addToCart,
  updateQty,
  updateItemDiscount,
  removeCartItem,
  setBillDiscount,
  clearCart,
  holdCurrentBill,
  resumeHeldBill,
  deleteHeldBill,
  selectCartTotals,
} from '../features/cart/cartSlice';
import { loadProducts, deductLocalStock } from '../features/products/productsSlice';
import { incrementInvoiceSeq } from '../features/auth/authSlice';
import { showToast } from '../features/ui/uiSlice';
import { PRODUCT_CATEGORIES } from '../utils/demoData';
import { formatINR, generateInvoiceNumber } from '../utils/formatters';
import { t } from '../utils/i18n';
import { db } from '../services/db';
import LooseWeightModal from '../components/pos/LooseWeightModal';
import ManualItemModal from '../components/pos/ManualItemModal';
import ScannerModal from '../components/pos/ScannerModal';
import CheckoutModal from '../components/pos/CheckoutModal';
import InvoiceModal from '../components/pos/InvoiceModal';

export default function PosPage() {
  const dispatch = useDispatch();
  const { items: products } = useSelector((s) => s.products);
  const { items: cartItems, billDiscount, heldBills, customer } = useSelector((s) => s.cart);
  const totals = useSelector(selectCartTotals);
  const { language, isOnline } = useSelector((s) => s.ui);
  const { shop } = useSelector((s) => s.auth);

  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('all');
  const [looseProduct, setLooseProduct] = useState(null);
  const [manualOpen, setManualOpen] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [heldOpen, setHeldOpen] = useState(false);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [generatedBill, setGeneratedBill] = useState(null);
  const [mobileCartOpen, setMobileCartOpen] = useState(false);

  useEffect(() => {
    if (products.length === 0) {
      dispatch(loadProducts());
    }
  }, [dispatch, products.length]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      const matchCat = category === 'all' || p.category === category;
      if (!matchCat) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        (p.nameHi && p.nameHi.toLowerCase().includes(q)) ||
        (p.barcode && p.barcode.includes(q)) ||
        (p.sku && p.sku.toLowerCase().includes(q))
      );
    });
  }, [products, search, category]);

  const handleProductTap = (product) => {
    if (product.isLoose) {
      setLooseProduct(product);
      return;
    }
    dispatch(addToCart(product));
  };

  const handleBarcodeDetected = (code) => {
    const found = products.find((p) => p.barcode === code || p.sku === code);
    setScannerOpen(false);
    if (!found) {
      dispatch(showToast({ message: `No item found for barcode ${code}`, type: 'error' }));
      return;
    }
    if (found.isLoose) {
      setLooseProduct(found);
    } else {
      dispatch(addToCart(found));
      dispatch(showToast({ message: `Added ${found.name}` }));
    }
  };

  const handleCompleteCheckout = async ({ payment, customer: cust }) => {
    const clientTxnId = crypto.randomUUID ? crypto.randomUUID() : `txn-${Date.now()}`;
    const invoiceNumber = generateInvoiceNumber(shop.counterPrefix, shop.invoiceSeq || 1);

    const billRecord = {
      clientTxnId,
      invoiceNumber,
      businessId: shop.businessId,
      counterId: shop.counterPrefix,
      items: cartItems,
      subtotal: totals.subtotal,
      itemDiscountTotal: totals.itemDiscountTotal,
      billDiscountAmount: totals.billDiscountAmount,
      gstTotal: totals.gstTotal,
      grandTotal: totals.grandTotal,
      payment,
      customer: cust,
      isOfflineCreated: !isOnline,
      syncStatus: isOnline ? 'synced' : 'pending',
      createdAt: new Date().toISOString(),
    };

    await db.bills.put(billRecord);
    if (!isOnline) {
      await db.syncQueue.add({
        clientTxnId,
        status: 'pending',
        createdAt: billRecord.createdAt,
      });
    }

    dispatch(deductLocalStock(cartItems));
    dispatch(incrementInvoiceSeq());
    dispatch(clearCart());
    setCheckoutOpen(false);
    setMobileCartOpen(false);
    setGeneratedBill(billRecord);
    dispatch(
      showToast({
        message: isOnline
          ? `Bill ${invoiceNumber} saved!`
          : `Saved offline (${invoiceNumber}) — queued for sync`,
      })
    );
  };

  const renderCartContent = () => (
    <div className="flex flex-col h-full">
      {/* Cart Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-slate-100 dark:border-slate-800">
        <div className="flex items-center gap-2">
          <ShoppingCart className="h-5 w-5 text-teal-700 dark:text-teal-400" />
          <h2 className="text-base font-bold text-slate-900 dark:text-white">
            {t(language, 'cart')}
          </h2>
          <span className="rounded-full bg-teal-50 px-2 py-0.5 text-xs font-bold text-teal-800 dark:bg-teal-950 dark:text-teal-300">
            {totals.itemCount}
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          {cartItems.length > 0 && (
            <>
              <button
                onClick={() => {
                  dispatch(holdCurrentBill());
                  dispatch(showToast({ message: 'Bill put on hold', type: 'info' }));
                }}
                className="flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300"
              >
                <PauseCircle className="h-3.5 w-3.5" />
                <span>{t(language, 'holdBill')}</span>
              </button>
              <button
                onClick={() => dispatch(clearCart())}
                className="rounded-lg p-1.5 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                title={t(language, 'clearCart')}
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </>
          )}
        </div>
      </div>

      {/* Cart Items */}
      <div className="flex-1 overflow-y-auto p-3 space-y-2">
        {cartItems.length === 0 ? (
          <div className="h-full min-h-[200px] flex flex-col items-center justify-center text-center p-6 text-slate-400">
            <ShoppingCart className="h-10 w-10 mb-2 opacity-40" />
            <p className="text-sm font-medium">{t(language, 'emptyCart')}</p>
          </div>
        ) : (
          cartItems.map((item) => (
            <div
              key={item.lineId}
              className="rounded-xl border border-slate-100 bg-slate-50/80 p-3 dark:border-slate-800 dark:bg-slate-800/60"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                    {language === 'hi' && item.nameHi ? item.nameHi : item.name}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {item.isLoose
                      ? `${formatINR(item.sellingPrice)}/kg`
                      : `${formatINR(item.sellingPrice)} / ${item.unit}`}
                  </p>
                </div>
                <p className="text-sm font-bold text-slate-900 dark:text-white shrink-0">
                  {formatINR(item.lineTotal)}
                </p>
              </div>

              <div className="mt-2.5 flex items-center justify-between gap-2">
                {/* Qty Stepper */}
                <div className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white p-0.5 dark:border-slate-700 dark:bg-slate-900">
                  <button
                    onClick={() => dispatch(updateQty({ lineId: item.lineId, delta: -1 }))}
                    className="h-7 w-7 flex items-center justify-center rounded-md text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                  >
                    <Minus className="h-3.5 w-3.5" />
                  </button>
                  <span className="min-w-[44px] text-center text-xs font-bold text-slate-900 dark:text-white">
                    {item.isLoose
                      ? item.weightGrams >= 1000
                        ? `${(item.weightGrams / 1000).toFixed(2)}kg`
                        : `${item.weightGrams}g`
                      : item.qty}
                  </span>
                  <button
                    onClick={() => dispatch(updateQty({ lineId: item.lineId, delta: 1 }))}
                    className="h-7 w-7 flex items-center justify-center rounded-md text-teal-700 hover:bg-teal-50 dark:text-teal-400 dark:hover:bg-slate-800"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                </div>

                {/* Item Discount */}
                <div className="flex items-center gap-1.5">
                  <div className="flex items-center rounded-lg border border-slate-200 bg-white px-2 py-1 dark:border-slate-700 dark:bg-slate-900">
                    <Tag className="h-3 w-3 text-slate-400 mr-1" />
                    <span className="text-[11px] text-slate-400 mr-0.5">-₹</span>
                    <input
                      type="number"
                      min="0"
                      value={item.discountAmount || ''}
                      onChange={(e) =>
                        dispatch(
                          updateItemDiscount({
                            lineId: item.lineId,
                            discountAmount: e.target.value,
                          })
                        )
                      }
                      placeholder="0"
                      className="w-10 text-xs font-semibold outline-none bg-transparent text-slate-800 dark:text-slate-100"
                    />
                  </div>
                  <button
                    onClick={() => dispatch(removeCartItem(item.lineId))}
                    className="p-1 text-slate-400 hover:text-rose-500"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Cart Footer & Totals */}
      <div className="border-t border-slate-200 bg-white p-4 space-y-3 dark:border-slate-800 dark:bg-slate-900">
        {/* Bill Discount */}
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="font-semibold text-slate-500">{t(language, 'billDiscount')}</span>
          <div className="flex items-center gap-1">
            <select
              value={billDiscount.type}
              onChange={(e) =>
                dispatch(setBillDiscount({ ...billDiscount, type: e.target.value }))
              }
              className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-semibold dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            >
              <option value="flat">₹ Flat</option>
              <option value="percent">% Off</option>
            </select>
            <input
              type="number"
              min="0"
              value={billDiscount.value || ''}
              onChange={(e) =>
                dispatch(setBillDiscount({ ...billDiscount, value: e.target.value }))
              }
              placeholder="0"
              className="w-16 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-right text-xs font-bold outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </div>
        </div>

        <div className="space-y-1 text-xs text-slate-500 dark:text-slate-400">
          <div className="flex justify-between">
            <span>{t(language, 'subtotal')}</span>
            <span className="font-semibold text-slate-800 dark:text-slate-200">
              {formatINR(totals.subtotal)}
            </span>
          </div>
          {totals.billDiscountAmount > 0 && (
            <div className="flex justify-between text-emerald-600">
              <span>{t(language, 'billDiscount')}</span>
              <span>-{formatINR(totals.billDiscountAmount)}</span>
            </div>
          )}
          <div className="flex justify-between">
            <span>{t(language, 'gstIncluded')}</span>
            <span>{formatINR(totals.gstTotal)}</span>
          </div>
        </div>

        <button
          type="button"
          disabled={cartItems.length === 0}
          onClick={() => setCheckoutOpen(true)}
          className="w-full flex items-center justify-between rounded-xl bg-teal-700 px-5 py-3.5 text-white shadow-sm hover:bg-teal-800 active:scale-[0.99] disabled:opacity-50 transition"
        >
          <span className="text-sm font-bold">{t(language, 'checkout')}</span>
          <span className="text-lg font-extrabold">{formatINR(totals.grandTotal)}</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex-1 flex flex-col lg:flex-row h-[calc(100vh-53px)] overflow-hidden">
      {/* Left: Product Discovery & Grid */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Search & Quick Action Bar */}
        <div className="p-3 sm:p-4 bg-white border-b border-slate-200 space-y-3 dark:bg-slate-900 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="absolute left-3.5 top-3 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t(language, 'searchPlaceholder')}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-10 pr-4 text-sm outline-none focus:border-teal-600 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>

            <button
              type="button"
              onClick={() => setScannerOpen(true)}
              className="flex items-center gap-1.5 rounded-xl bg-teal-700 px-3.5 py-2.5 text-xs sm:text-sm font-semibold text-white hover:bg-teal-800 shrink-0"
            >
              <ScanBarcode className="h-4 w-4" />
              <span className="hidden sm:inline">{t(language, 'scanBarcode')}</span>
            </button>

            <button
              type="button"
              onClick={() => setManualOpen(true)}
              className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs sm:text-sm font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 shrink-0"
            >
              <PlusCircle className="h-4 w-4 text-teal-600" />
              <span className="hidden md:inline">{t(language, 'manualEntry')}</span>
            </button>

            {heldBills.length > 0 && (
              <button
                type="button"
                onClick={() => setHeldOpen(true)}
                className="relative flex items-center gap-1 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs font-bold text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300 shrink-0"
              >
                <Clock className="h-4 w-4" />
                <span className="hidden sm:inline">{t(language, 'heldBills')}</span>
                <span className="rounded-full bg-amber-600 text-white px-1.5 text-[10px]">
                  {heldBills.length}
                </span>
              </button>
            )}
          </div>

          {/* Category Filter Pills */}
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
            {PRODUCT_CATEGORIES.map((cat) => (
              <button
                key={cat.id}
                onClick={() => setCategory(cat.id)}
                className={`whitespace-nowrap rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                  category === cat.id
                    ? 'bg-slate-900 text-white dark:bg-teal-600'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'
                }`}
              >
                {language === 'hi' ? cat.labelHi : cat.labelEn}
              </button>
            ))}
          </div>
        </div>

        {/* Product Grid */}
        <div className="flex-1 overflow-y-auto p-3 sm:p-4 pb-24 lg:pb-4">
          <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-2.5 sm:gap-3">
            {filteredProducts.map((product) => (
              <button
                key={product.id}
                type="button"
                onClick={() => handleProductTap(product)}
                className="group relative flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-3 text-left shadow-xs hover:border-teal-500 hover:shadow-md active:scale-[0.98] transition dark:border-slate-800 dark:bg-slate-900"
              >
                <div>
                  <div className="flex items-start justify-between gap-1">
                    <div className="h-10 w-10 rounded-xl bg-slate-100 flex items-center justify-center text-xl dark:bg-slate-800">
                      {product.emoji || '📦'}
                    </div>
                    {product.isLoose ? (
                      <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:bg-amber-900/50 dark:text-amber-300">
                        {t(language, 'looseItem')}
                      </span>
                    ) : product.stock <= (product.lowStockThreshold || 10) ? (
                      <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-700 dark:bg-rose-950 dark:text-rose-300">
                        {product.stock} left
                      </span>
                    ) : null}
                  </div>

                  <h3 className="mt-2.5 text-xs sm:text-sm font-bold text-slate-900 dark:text-white line-clamp-2 leading-snug">
                    {language === 'hi' && product.nameHi ? product.nameHi : product.name}
                  </h3>
                </div>

                <div className="mt-3 flex items-end justify-between">
                  <div>
                    <p className="text-sm sm:text-base font-extrabold text-teal-700 dark:text-teal-400">
                      {formatINR(product.sellingPrice)}
                      <span className="text-[10px] font-medium text-slate-400">
                        /{product.isLoose ? 'kg' : product.unit}
                      </span>
                    </p>
                    {product.mrp > product.sellingPrice && (
                      <p className="text-[10px] text-slate-400 line-through">
                        MRP {formatINR(product.mrp)}
                      </p>
                    )}
                  </div>
                  <div className="h-7 w-7 rounded-lg bg-teal-50 text-teal-700 flex items-center justify-center group-hover:bg-teal-700 group-hover:text-white transition dark:bg-teal-950 dark:text-teal-300">
                    <Plus className="h-4 w-4" />
                  </div>
                </div>
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Desktop Right Cart Panel */}
      <aside className="hidden lg:flex lg:w-96 flex-col border-l border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        {renderCartContent()}
      </aside>

      {/* Mobile Sticky Bottom Cart Bar */}
      {cartItems.length > 0 && !mobileCartOpen && (
        <div className="lg:hidden fixed bottom-16 inset-x-3 z-30">
          <button
            onClick={() => setMobileCartOpen(true)}
            className="w-full flex items-center justify-between rounded-2xl bg-teal-700 px-4 py-3 text-white shadow-lg"
          >
            <div className="flex items-center gap-2.5">
              <div className="h-8 w-8 rounded-xl bg-white/15 flex items-center justify-center">
                <ShoppingCart className="h-4 w-4" />
              </div>
              <div className="text-left">
                <p className="text-xs font-medium text-teal-100">
                  {totals.itemCount} {totals.itemCount === 1 ? 'item' : 'items'} in bill
                </p>
                <p className="text-sm font-extrabold">{formatINR(totals.grandTotal)}</p>
              </div>
            </div>
            <div className="flex items-center gap-1 text-xs font-bold">
              <span>View Bill</span>
              <ChevronUp className="h-4 w-4" />
            </div>
          </button>
        </div>
      )}

      {/* Mobile Slide-Up Cart Drawer */}
      {mobileCartOpen && (
        <div className="lg:hidden fixed inset-0 z-40 flex flex-col bg-black/50">
          <div className="mt-12 flex-1 flex flex-col rounded-t-2xl bg-white dark:bg-slate-900 overflow-hidden">
            <button
              onClick={() => setMobileCartOpen(false)}
              className="flex items-center justify-center gap-1 py-2 text-xs font-semibold text-slate-500 border-b border-slate-100 dark:border-slate-800"
            >
              <ChevronDown className="h-4 w-4" />
              <span>Minimize Bill</span>
            </button>
            <div className="flex-1 overflow-hidden">{renderCartContent()}</div>
          </div>
        </div>
      )}

      {/* Modals */}
      {looseProduct && (
        <LooseWeightModal
          product={looseProduct}
          onClose={() => setLooseProduct(null)}
          onConfirm={(weighted) => {
            dispatch(addToCart(weighted));
            setLooseProduct(null);
          }}
        />
      )}

      {manualOpen && (
        <ManualItemModal
          onClose={() => setManualOpen(false)}
          onAdd={(item) => dispatch(addToCart(item))}
        />
      )}

      {scannerOpen && (
        <ScannerModal
          onClose={() => setScannerOpen(false)}
          onDetected={handleBarcodeDetected}
        />
      )}

      {checkoutOpen && (
        <CheckoutModal
          totals={totals}
          shop={shop}
          initialCustomer={customer}
          onClose={() => setCheckoutOpen(false)}
          onComplete={handleCompleteCheckout}
        />
      )}

      {generatedBill && (
        <InvoiceModal
          bill={generatedBill}
          shop={shop}
          onClose={() => setGeneratedBill(null)}
          onNewBill={() => setGeneratedBill(null)}
        />
      )}

      {/* Held Bills Drawer */}
      {heldOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl dark:bg-slate-900">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Held Bills ({heldBills.length})
              </h3>
              <button
                onClick={() => setHeldOpen(false)}
                className="text-xs font-semibold text-slate-500"
              >
                Close
              </button>
            </div>
            <div className="space-y-2.5 max-h-80 overflow-y-auto">
              {heldBills.map((h) => (
                <div
                  key={h.id}
                  className="flex items-center justify-between rounded-xl border border-slate-200 p-3 dark:border-slate-700"
                >
                  <div>
                    <p className="text-sm font-bold text-slate-900 dark:text-white">{h.label}</p>
                    <p className="text-xs text-slate-500">{h.items.length} items</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => {
                        dispatch(resumeHeldBill(h.id));
                        setHeldOpen(false);
                      }}
                      className="rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-bold text-white"
                    >
                      Resume
                    </button>
                    <button
                      onClick={() => dispatch(deleteHeldBill(h.id))}
                      className="p-1.5 text-rose-500"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
