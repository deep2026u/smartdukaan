import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Boxes,
  Truck,
  Plus,
  AlertTriangle,
  ArrowUpCircle,
  ArrowDownCircle,
  History,
  X,
} from 'lucide-react';
import {
  db,
  newTxnId,
  pullLatestFromCloud,
  queueChange,
  refreshRows,
  uploadNow,
} from '../services/db';
import { inventoryApi } from '../services/api';
import { isOwnerUser } from '../utils/access';
import { formatDateTime, formatINR, round3 } from '../utils/formatters';
import { showToast } from '../store/uiSlice';
import { tr, useLang } from '../utils/i18n';

export default function InventoryPage() {
  useLang();
  const dispatch = useDispatch();
  const [searchParams] = useSearchParams();
  const isOwner = isOwnerUser(useSelector((s) => s.auth.user));
  const isCloud = Boolean(localStorage.getItem('sd_token'));

  const [tab, setTab] = useState(() => {
    const t = searchParams.get('tab');
    return t === 'suppliers' || t === 'expiry' || t === 'movements' ? t : 'movements';
  });

  useEffect(() => {
    const t = searchParams.get('tab');
    if (t === 'suppliers' || t === 'expiry' || t === 'movements') {
      setTab(t);
    }
  }, [searchParams]);
  const [products, setProducts] = useState([]);
  const [suppliers, setSuppliers] = useState([]);
  const [movements, setMovements] = useState([]);

  const [supModal, setSupModal] = useState(false);
  const [supForm, setSupForm] = useState({ name: '', phone: '', gstin: '', address: '' });

  const [stockModal, setStockModal] = useState(false);
  const [stockForm, setStockForm] = useState({
    productId: '',
    type: 'purchase', // 'purchase' | 'damaged' | 'expired' | 'adjustment'
    quantity: '',
    unitCost: '',
    batchNo: '',
    expiryDate: '',
    supplierId: '',
    note: '',
  });

  async function loadAll() {
    const [prods, localSups, localMovs] = await Promise.all([
      db.products.toArray(),
      db.suppliers.toArray(),
      db.stockMovements.orderBy('createdAt').reverse().toArray(),
    ]);
    setProducts(prods);
    setSuppliers(localSups);
    setMovements(localMovs);

    if (isCloud && navigator.onLine) {
      try {
        const [, supRes, movRes] = await Promise.all([
          pullLatestFromCloud().catch(() => null),
          inventoryApi.listSuppliers(),
          inventoryApi.listMovements(),
        ]);
        const freshProds = await db.products.toArray();
        setProducts(freshProds);
        await refreshRows(db.suppliers, supRes.data.suppliers);
        await refreshRows(db.stockMovements, movRes.data.movements);
        setSuppliers(await db.suppliers.toArray());
        setMovements(await db.stockMovements.orderBy('createdAt').reverse().toArray());
      } catch {
        // offline fallback
      }
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  const expiringSoon = useMemo(() => {
    const cutoff = Date.now() + 30 * 24 * 60 * 60 * 1000;
    return movements.filter(
      (m) => m.expiryDate && new Date(m.expiryDate).getTime() <= cutoff
    );
  }, [movements]);

  async function handleAddSupplier(e) {
    e.preventDefault();
    if (!supForm.name.trim()) return;
    const clientTxnId = newTxnId('sup');
    const rec = {
      ...supForm,
      clientTxnId,
      name: supForm.name.trim(),
      gstin: supForm.gstin.trim().toUpperCase(),
    };
    await db.suppliers.put({ ...rec, id: clientTxnId, createdAt: new Date().toISOString() });
    await queueChange('supplierCreate', rec);
    setSupForm({ name: '', phone: '', gstin: '', address: '' });
    setSupModal(false);
    const problem = await uploadNow();
    await loadAll();
    dispatch(showToast(problem ? { message: problem, type: 'error' } : { message: tr('Supplier saved'), type: 'success' }));
  }

  async function handleStockSubmit(e) {
    e.preventDefault();
    const prod = products.find((p) => p.id === stockForm.productId);
    const qty = Number(stockForm.quantity);
    if (!prod || !qty || qty <= 0) {
      dispatch(showToast({ message: tr('Choose a product and enter the quantity'), type: 'error' }));
      return;
    }

    const sup = suppliers.find((s) => s.id === stockForm.supplierId);
    const delta = stockForm.type === 'purchase' || stockForm.type === 'adjustment' ? qty : -qty;
    const unitCost = Number(stockForm.unitCost) || 0;
    const clientTxnId = newTxnId('mov');
    const change = {
      clientTxnId,
      productId: prod._id || prod.id,
      productName: prod.name,
      type: stockForm.type,
      unitCost: isOwner ? unitCost || prod.purchasePrice || 0 : 0,
      batchNo: stockForm.batchNo.trim(),
      expiryDate: stockForm.expiryDate || null,
      supplierId: sup?.id || '',
      supplierName: sup?.name || '',
      note: stockForm.note.trim(),
    };

    await db.products.update(prod.id, {
      // Goods taken out stop at zero; goods coming in first fill what was sold without stock
      stock: Math.max(delta > 0 ? -Infinity : Math.min(0, Number(prod.stock || 0)), round3(Number(prod.stock || 0) + delta)),
      ...(stockForm.type === 'purchase' && unitCost > 0 ? { purchasePrice: unitCost } : {}),
    });
    await db.stockMovements.put({
      ...change,
      id: clientTxnId,
      quantityDelta: delta,
      createdAt: new Date().toISOString(),
    });
    await queueChange(
      'stockAdjust',
      { ...change, quantity: qty },
      { stock: { productId: prod.id, delta } }
    );
    setStockModal(false);
    setStockForm({
      productId: '',
      type: 'purchase',
      quantity: '',
      unitCost: '',
      batchNo: '',
      expiryDate: '',
      supplierId: '',
      note: '',
    });
    const problem = await uploadNow();
    await loadAll();
    dispatch(
      showToast(
        problem
          ? { message: problem, type: 'error' }
          : { message: tr('Stock updated for {0}', prod.name), type: 'success' }
      )
    );
  }

  return (
    <div className="p-4 sm:p-6 max-w-6xl mx-auto space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
            <Boxes className="h-6 w-6 text-teal-600" />
            {tr('Stock')}
          </h1>
          <p className="text-xs sm:text-sm text-slate-500">
            {tr('Add new stock, and remove damaged or expired goods')}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setSupModal(true)}
            className="flex items-center gap-1.5 rounded-2xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-bold text-slate-700 shadow-xs hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            <Truck className="h-4 w-4 text-teal-600" />
            {tr('Add Supplier')}
          </button>
          <button
            type="button"
            onClick={() => setStockModal(true)}
            className="flex items-center gap-1.5 rounded-2xl bg-teal-600 px-4 py-2.5 text-xs font-bold text-white shadow-md hover:bg-teal-700"
          >
            <Plus className="h-4 w-4" />
            {tr('Add Stock')}
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
        {[
          { id: 'movements', label: tr('History ({0})', movements.length), icon: History },
          { id: 'expiry', label: tr('Expiring soon ({0})', expiringSoon.length), icon: AlertTriangle },
          { id: 'suppliers', label: tr('Suppliers ({0})', suppliers.length), icon: Truck },
        ].map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`flex items-center gap-1.5 whitespace-nowrap rounded-2xl px-4 py-2.5 text-xs font-bold transition ${
                tab === t.id
                  ? 'bg-slate-900 text-white dark:bg-teal-600'
                  : 'bg-white border border-slate-200 text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300'
              }`}
            >
              <Icon className="h-4 w-4" />
              {t.label}
            </button>
          );
        })}
      </div>

      {tab === 'movements' && (
        <div className="space-y-2.5">
          {movements.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 py-12 text-center text-sm text-slate-400 dark:border-slate-800">
              {tr('Nothing here yet. When new goods come, tap Add Stock.')}
            </div>
          ) : (
            movements.map((m) => (
              <div
                key={m.id}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
              >
                <div className="flex items-start gap-3">
                  {m.quantityDelta >= 0 ? (
                    <ArrowUpCircle className="h-5 w-5 text-emerald-600 shrink-0 mt-0.5" />
                  ) : (
                    <ArrowDownCircle className="h-5 w-5 text-rose-500 shrink-0 mt-0.5" />
                  )}
                  <div>
                    <p className="text-sm font-bold text-slate-900 dark:text-white">
                      {m.productName}
                    </p>
                    <p className="text-xs text-slate-500">
                      <span className="uppercase font-semibold">{m.type}</span>
                      {m.supplierName ? ` • ${m.supplierName}` : ''}
                      {m.batchNo ? ` ${tr('• Batch {0}', m.batchNo)}` : ''}
                      {m.expiryDate ? ` ${tr('• Expires: {0}', String(m.expiryDate).slice(0, 10))}` : ''}
                    </p>
                  </div>
                </div>
                <div className="text-right">
                  <p
                    className={`text-sm font-extrabold ${
                      m.quantityDelta >= 0 ? 'text-emerald-600' : 'text-rose-600'
                    }`}
                  >
                    {m.quantityDelta >= 0 ? `+${m.quantityDelta}` : m.quantityDelta}
                  </p>
                  <p className="text-xs text-slate-400">{formatDateTime(m.createdAt)}</p>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {tab === 'expiry' && (
        <div className="space-y-2.5">
          {expiringSoon.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 py-12 text-center text-sm text-slate-400 dark:border-slate-800">
              {tr('Nothing expires in the next 30 days.')}
            </div>
          ) : (
            expiringSoon.map((m) => (
              <div
                key={m.id}
                className="flex items-center justify-between rounded-2xl border border-amber-200 bg-amber-50/70 p-4 dark:border-amber-900 dark:bg-amber-950/30"
              >
                <div>
                  <p className="text-sm font-bold text-slate-900 dark:text-white">{m.productName}</p>
                  <p className="text-xs text-amber-800 dark:text-amber-300">
                    {tr('Batch: {0} • Quantity: {1}', m.batchNo || 'N/A', m.quantityDelta)}
                  </p>
                </div>
                <span className="rounded-xl bg-amber-100 px-3 py-1 text-xs font-extrabold text-amber-900 dark:bg-amber-900/60 dark:text-amber-200">
                  {tr('Expires: {0}', String(m.expiryDate).slice(0, 10))}
                </span>
              </div>
            ))
          )}
        </div>
      )}

      {tab === 'suppliers' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {suppliers.length === 0 ? (
            <div className="md:col-span-2 rounded-2xl border border-dashed border-slate-300 py-12 text-center text-sm text-slate-400 dark:border-slate-800">
              {tr('No suppliers yet.')}
            </div>
          ) : (
            suppliers.map((s) => (
              <div
                key={s.id}
                className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
              >
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">{s.name}</h3>
                {s.phone && <p className="text-xs font-mono text-slate-500 mt-0.5">{s.phone}</p>}
                {s.gstin && <p className="text-xs font-mono text-teal-600 mt-0.5">{tr('GSTIN: {0}', s.gstin)}</p>}
                {s.address && <p className="text-xs text-slate-400 mt-1">{s.address}</p>}
              </div>
            ))
          )}
        </div>
      )}

      {/* Add Supplier Modal */}
      <AnimatePresence>
        {supModal && (
          <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-sm p-0 sm:p-4">
            <motion.div
              initial={{ opacity: 0, y: 36 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 36 }}
              className="w-full max-w-md rounded-t-3xl sm:rounded-3xl bg-white p-5 shadow-2xl dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
            >
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-base font-bold">{tr('Add Supplier')}</h3>
                <button type="button" onClick={() => setSupModal(false)} className="p-1.5 text-slate-400">
                  <X className="h-5 w-5" />
                </button>
              </div>
              <form onSubmit={handleAddSupplier} className="space-y-3">
                <input
                  type="text"
                  required
                  value={supForm.name}
                  onChange={(e) => setSupForm({ ...supForm, name: e.target.value })}
                  placeholder={tr('Supplier Name *')}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800"
                />
                <input
                  type="tel"
                  value={supForm.phone}
                  onChange={(e) => setSupForm({ ...supForm, phone: e.target.value })}
                  placeholder={tr('Mobile Number')}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800"
                />
                <input
                  type="text"
                  value={supForm.gstin}
                  onChange={(e) => setSupForm({ ...supForm, gstin: e.target.value })}
                  placeholder={tr('Supplier GSTIN (Optional)')}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm uppercase dark:border-slate-700 dark:bg-slate-800"
                />
                <input
                  type="text"
                  value={supForm.address}
                  onChange={(e) => setSupForm({ ...supForm, address: e.target.value })}
                  placeholder={tr('Address')}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800"
                />
                <button
                  type="submit"
                  className="w-full rounded-2xl bg-teal-600 py-3 text-sm font-bold text-white hover:bg-teal-700"
                >
                  {tr('Save Supplier')}
                </button>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Purchase / Stock Adjustment Modal */}
      <AnimatePresence>
        {stockModal && (
          <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-sm p-0 sm:p-4">
            <motion.div
              initial={{ opacity: 0, y: 36 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 36 }}
              className="w-full max-w-md rounded-t-3xl sm:rounded-3xl bg-white p-5 shadow-2xl dark:bg-slate-900 border border-slate-200 dark:border-slate-800 max-h-[90vh] overflow-y-auto"
            >
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-base font-bold">{tr('Change Stock')}</h3>
                <button type="button" onClick={() => setStockModal(false)} className="p-1.5 text-slate-400">
                  <X className="h-5 w-5" />
                </button>
              </div>
              <form onSubmit={handleStockSubmit} className="space-y-3">
                <select
                  required
                  value={stockForm.productId}
                  onChange={(e) => setStockForm({ ...stockForm, productId: e.target.value })}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800"
                >
                  <option value="">{tr('Choose product *')}</option>
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {tr('{0} (Stock: {1} {2} • {3})', p.name, p.stock, p.unit, formatINR(p.sellingPrice))}
                    </option>
                  ))}
                </select>

                <div className="grid grid-cols-2 gap-2">
                  {[
                    { id: 'purchase', label: tr('+ New stock came') },
                    { id: 'damaged', label: tr('- Damaged goods') },
                    { id: 'expired', label: tr('- Expired goods') },
                    { id: 'adjustment', label: tr('+ Counted more') },
                  ].map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setStockForm({ ...stockForm, type: t.id })}
                      className={`rounded-xl py-2 text-xs font-bold border ${
                        stockForm.type === t.id
                          ? 'border-teal-600 bg-teal-600 text-white'
                          : 'border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <input
                    type="number"
                    required
                    min={0.1}
                    step="0.1"
                    value={stockForm.quantity}
                    onChange={(e) => setStockForm({ ...stockForm, quantity: e.target.value })}
                    placeholder={tr('Quantity *')}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-bold dark:border-slate-700 dark:bg-slate-800"
                  />
                  {isOwner && stockForm.type === 'purchase' && (
                    <input
                      type="number"
                      min={0}
                      step="0.5"
                      value={stockForm.unitCost}
                      onChange={(e) => setStockForm({ ...stockForm, unitCost: e.target.value })}
                      placeholder={tr('Purchase price for one (₹)')}
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800"
                    />
                  )}
                </div>

                {stockForm.type === 'purchase' && (
                  <>
                    <select
                      value={stockForm.supplierId}
                      onChange={(e) => setStockForm({ ...stockForm, supplierId: e.target.value })}
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800"
                    >
                      <option value="">{tr('Supplier (Optional)')}</option>
                      {suppliers.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                    <div className="grid grid-cols-2 gap-2.5">
                      <input
                        type="text"
                        value={stockForm.batchNo}
                        onChange={(e) => setStockForm({ ...stockForm, batchNo: e.target.value })}
                        placeholder={tr('Batch number')}
                        className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs dark:border-slate-700 dark:bg-slate-800"
                      />
                      <input
                        type="date"
                        value={stockForm.expiryDate}
                        onChange={(e) => setStockForm({ ...stockForm, expiryDate: e.target.value })}
                        className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs dark:border-slate-700 dark:bg-slate-800"
                      />
                    </div>
                  </>
                )}

                <button
                  type="submit"
                  className="w-full rounded-2xl bg-teal-600 py-3 text-sm font-bold text-white hover:bg-teal-700"
                >
                  {tr('Save')}
                </button>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
