import { useEffect, useMemo, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import {
  Search,
  Plus,
  FileSpreadsheet,
  Edit3,
  Trash2,
  AlertTriangle,
  Package,
  Camera,
} from 'lucide-react';
import { db, pullLatestFromCloud } from '../services/db';
import { productApi } from '../services/api';
import { PRODUCT_CATEGORIES } from '../utils/demoData';
import { formatINR } from '../utils/formatters';
import { t } from '../utils/i18n';
import { showToast } from '../store/uiSlice';
import ProductFormModal from '../components/products/ProductFormModal';
import CsvImportModal from '../components/products/CsvImportModal';
import ScanPageImportModal from '../components/products/ScanPageImportModal';
import Pagination from '../components/common/Pagination';

const PRODUCTS_PER_PAGE = 12;

export default function ProductsPage() {
  const dispatch = useDispatch();
  const lang = useSelector((s) => s.ui.lang);

  const [products, setProducts] = useState([]);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('all');
  const [stockFilter, setStockFilter] = useState('all'); // 'all' | 'low'
  const [page, setPage] = useState(1);

  const [formOpen, setFormOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState(null);
  const [csvOpen, setCsvOpen] = useState(false);
  const [scanPageOpen, setScanPageOpen] = useState(false);

  async function loadProducts(shouldPull = false) {
    const all = await db.products.toArray();
    setProducts(all);
    if (shouldPull && navigator.onLine && localStorage.getItem('sd_token')) {
      const res = await pullLatestFromCloud().catch(() => null);
      if (res?.pulled) {
        const fresh = await db.products.toArray();
        setProducts(fresh);
      }
    }
  }

  useEffect(() => {
    loadProducts(true);
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (category !== 'all' && p.category !== category) return false;
      if (stockFilter === 'low' && p.stock > (p.lowStockThreshold || 10)) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        (p.nameHi && p.nameHi.toLowerCase().includes(q)) ||
        (p.sku && p.sku.toLowerCase().includes(q)) ||
        (p.barcode && p.barcode.toLowerCase().includes(q))
      );
    });
  }, [products, category, stockFilter, search]);

  const lowStockCount = useMemo(
    () => products.filter((p) => p.stock <= (p.lowStockThreshold || 10)).length,
    [products]
  );

  useEffect(() => {
    setPage(1);
  }, [search, category, stockFilter]);

  const paginatedProducts = useMemo(() => {
    const totalPages = Math.max(1, Math.ceil(filtered.length / PRODUCTS_PER_PAGE));
    const safePage = Math.min(page, totalPages);
    return filtered.slice((safePage - 1) * PRODUCTS_PER_PAGE, safePage * PRODUCTS_PER_PAGE);
  }, [filtered, page]);

  async function handleSaveProduct(product) {
    let saved = { ...product, clientId: product.id };
    if (localStorage.getItem('sd_token')) {
      try {
        const { data } = await productApi.save(saved);
        if (data?.product?._id) {
          saved._id = data.product._id;
        }
      } catch {
        // Saved locally in IndexedDB; will work offline
      }
    }
    await db.products.put(saved);
    await loadProducts();
    dispatch(showToast({ message: `Saved ${product.name}`, type: 'success' }));
  }

  async function handleDeleteProduct(product) {
    await db.products.delete(product.id);
    if (localStorage.getItem('sd_token') && product._id) {
      try {
        await productApi.remove(product._id);
      } catch {
        // ignore network error
      }
    }
    await loadProducts();
    dispatch(showToast({ message: `Deleted ${product.name}`, type: 'info' }));
  }

  async function handleBulkImport(rows) {
    const withClientId = rows.map((r) => ({ ...r, clientId: r.id }));
    await db.products.bulkPut(withClientId);
    if (localStorage.getItem('sd_token')) {
      try {
        await productApi.bulkImport(withClientId);
      } catch {
        // ignore network error
      }
    }
    await loadProducts();
    dispatch(showToast({ message: `Imported ${rows.length} products`, type: 'success' }));
  }

  return (
    <div className="p-4 sm:p-6 max-w-6xl mx-auto space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
            <Package className="h-6 w-6 text-teal-600" />
            {t(lang, 'products')} ({products.length})
          </h1>
          <p className="text-xs sm:text-sm text-slate-500">
            Manage kirana catalog, barcodes, GST rates, and offline stock
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => setScanPageOpen(true)}
            className="flex items-center gap-1.5 rounded-2xl border border-teal-200 bg-teal-50 px-4 py-2.5 text-xs font-bold text-teal-700 shadow-sm hover:bg-teal-100 dark:border-teal-800 dark:bg-teal-950/40 dark:text-teal-300"
          >
            <Camera className="h-4 w-4" />
            Scan Page
          </button>
          <button
            type="button"
            onClick={() => setCsvOpen(true)}
            className="flex items-center gap-1.5 rounded-2xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-bold text-slate-700 shadow-sm hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
            {t(lang, 'bulkImport')}
          </button>
          <button
            type="button"
            onClick={() => {
              setEditingProduct(null);
              setFormOpen(true);
            }}
            className="flex items-center gap-1.5 rounded-2xl bg-teal-600 px-4 py-2.5 text-xs font-bold text-white shadow-md hover:bg-teal-700"
          >
            <Plus className="h-4 w-4" />
            {t(lang, 'addProduct')}
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="absolute left-3.5 top-3 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by product name, SKU or barcode..."
            className="w-full rounded-2xl border border-slate-200 bg-white py-2.5 pl-10 pr-4 text-sm focus:border-teal-500 focus:outline-none dark:border-slate-800 dark:bg-slate-900"
          />
        </div>
        <select
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          className="rounded-2xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs font-bold text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
        >
          {PRODUCT_CATEGORIES.map((c) => (
            <option key={c.id} value={c.id}>
              {lang === 'hi' ? c.labelHi : c.labelEn}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={() => setStockFilter(stockFilter === 'all' ? 'low' : 'all')}
          className={`flex items-center gap-1.5 rounded-2xl border px-4 py-2.5 text-xs font-bold transition ${
            stockFilter === 'low'
              ? 'border-amber-500 bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
              : 'border-slate-200 bg-white text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200'
          }`}
        >
          <AlertTriangle className="h-4 w-4 text-amber-500" />
          {t(lang, 'lowStock')} ({lowStockCount})
        </button>
      </div>

      {/* Product List */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
        {paginatedProducts.map((p) => {
          const isLow = p.stock <= (p.lowStockThreshold || 10);
          return (
            <div
              key={p.id}
              className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3 min-w-0">
                  {p.imageUrl ? (
                    <img
                      src={p.imageUrl}
                      alt={p.name}
                      className="h-11 w-11 rounded-xl object-cover shrink-0 border border-slate-100 dark:border-slate-800"
                    />
                  ) : (
                    <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-slate-50 text-2xl shrink-0 dark:bg-slate-800">
                      {p.emoji || '📦'}
                    </span>
                  )}
                  <div className="min-w-0">
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white truncate">
                      {lang === 'hi' ? p.nameHi || p.name : p.name}
                    </h3>
                    <p className="text-[11px] font-mono text-slate-400 mt-0.5">
                      {p.sku} • {p.barcode}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setEditingProduct(p);
                      setFormOpen(true);
                    }}
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-teal-600 dark:hover:bg-slate-800"
                  >
                    <Edit3 className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteProduct(p)}
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>

              <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs">
                <div>
                  <span className="text-base font-extrabold text-teal-600 dark:text-teal-400">
                    {formatINR(p.sellingPrice)}
                  </span>
                  {p.mrp > p.sellingPrice && (
                    <span className="ml-1.5 text-slate-400 line-through">
                      {formatINR(p.mrp)}
                    </span>
                  )}
                  <span className="ml-2 text-[11px] text-slate-400">GST {p.gstPercent}%</span>
                </div>
                <span
                  className={`rounded-lg px-2 py-1 text-[11px] font-bold ${
                    isLow
                      ? 'bg-rose-50 text-rose-600 dark:bg-rose-950/50 dark:text-rose-300'
                      : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                  }`}
                >
                  {p.stock} {p.unit}
                </span>
              </div>
            </div>
          );
        })}
      </div>

      <Pagination
        page={page}
        totalItems={filtered.length}
        pageSize={PRODUCTS_PER_PAGE}
        onPageChange={setPage}
      />

      <ProductFormModal
        isOpen={formOpen}
        onClose={() => setFormOpen(false)}
        initialProduct={editingProduct}
        onSave={handleSaveProduct}
      />

      <CsvImportModal
        isOpen={csvOpen}
        onClose={() => setCsvOpen(false)}
        onImport={handleBulkImport}
      />

      <ScanPageImportModal
        isOpen={scanPageOpen}
        onClose={() => setScanPageOpen(false)}
        onImport={handleBulkImport}
      />
    </div>
  );
}
