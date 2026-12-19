import { useState, useEffect } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { QRCodeSVG } from 'qrcode.react';
import {
  Settings,
  Store,
  Save,
  Download,
  Upload,
  RotateCcw,
  Sun,
  Moon,
  Languages,
  Printer,
  Percent,
  ShieldCheck,
  Database,
  CheckCircle2,
  Sparkles,
  Users,
} from 'lucide-react';
import {
  db,
  DEFAULT_SHOP,
  clearAllLocalData,
} from '../services/db';
import { shopApi, subscriptionApi, staffApi } from '../services/api';
import { setShopProfile } from '../store/authSlice';
import { setLang, setTheme, showToast } from '../store/uiSlice';

const TABS = [
  { id: 'shop', label: 'Shop & UPI', icon: Store },
  { id: 'invoice', label: 'Invoice & Printer', icon: Printer },
  { id: 'gst', label: 'GST & Tax', icon: Percent },
  { id: 'cashier_access', label: 'Cashier Access', icon: Users },
  { id: 'account', label: 'Account & Plan', icon: ShieldCheck },
  { id: 'backup', label: 'Backup & Data', icon: Database },
];

export default function SettingsPage() {
  const dispatch = useDispatch();
  const shop = useSelector((s) => s.auth.shop);
  const user = useSelector((s) => s.auth.user);
  const { lang, theme } = useSelector((s) => s.ui);

  const [activeTab, setActiveTab] = useState('shop');
  const [counts, setCounts] = useState({ products: 0, bills: 0, customers: 0 });
  const [cashiers, setCashiers] = useState([]);
  const [loadingCashiers, setLoadingCashiers] = useState(false);
  const isCloudConnected = Boolean(localStorage.getItem('sd_token'));

  const [form, setForm] = useState({
    name: '',
    address: '',
    phone: '',
    gstin: '',
    upiId: '',
    counterPrefix: 'C1',
    paperSize: '80mm',
    receiptFooter: '',
    showGstinOnReceipt: true,
    showMrpSavings: true,
    gstEnabled: false,
    gstMode: 'inclusive',
    defaultGstPercent: 0,
    stateName: '',
  });

  useEffect(() => {
    function applyShopToForm(s) {
      if (!s) return;
      setForm({
        name: s.name || '',
        address: s.address || '',
        phone: s.phone || '',
        gstin: s.gstin || '',
        upiId: s.upiId || '',
        counterPrefix: s.counterPrefix || 'C1',
        paperSize: s.paperSize || '80mm',
        receiptFooter: s.receiptFooter || '',
        showGstinOnReceipt: s.showGstinOnReceipt ?? true,
        showMrpSavings: s.showMrpSavings ?? true,
        gstEnabled: s.gstEnabled ?? Boolean(s.gstin),
        gstMode: s.gstMode || 'inclusive',
        defaultGstPercent: s.defaultGstPercent ?? 0,
        stateName: s.stateName || '',
      });
    }

    applyShopToForm(shop);

    if (isCloudConnected) {
      setLoadingCashiers(true);
      staffApi
        .list()
        .then(({ data }) => {
          setCashiers((data?.staff || []).filter((m) => m.role !== 'owner'));
        })
        .catch(() => {})
        .finally(() => setLoadingCashiers(false));

      shopApi
        .getProfile()
        .then(async ({ data }) => {
          if (data?.shop) {
            const merged = { ...(shop || DEFAULT_SHOP), ...data.shop, id: 'shop-demo-1' };
            await db.shopProfile.put(merged);
            dispatch(setShopProfile(merged));
            applyShopToForm(merged);
          }
        })
        .catch(() => {});
    }

    Promise.all([db.products.count(), db.bills.count(), db.customers.count()]).then(
      ([p, b, c]) => setCounts({ products: p, bills: b, customers: c })
    );
  }, [shop?.businessId]);

  async function handleSaveSettings(e) {
    if (e) e.preventDefault();
    const updated = {
      ...(shop || DEFAULT_SHOP),
      ...form,
      gstin: form.gstin.toUpperCase(),
      counterPrefix: form.counterPrefix.toUpperCase() || 'C1',
    };
    await db.shopProfile.put(updated);
    if (isCloudConnected) {
      try {
        await shopApi.updateProfile(updated);
      } catch {
        // ignore offline error
      }
    }
    dispatch(setShopProfile(updated));
    dispatch(showToast({ message: 'Settings saved successfully!', type: 'success' }));
  }

  async function handleExportBackup() {
    const [products, bills, customers, udhaarTransactions, shopProfile] = await Promise.all([
      db.products.toArray(),
      db.bills.toArray(),
      db.customers.toArray(),
      db.udhaarTransactions.toArray(),
      db.shopProfile.toArray(),
    ]);
    const payload = JSON.stringify(
      {
        exportedAt: new Date().toISOString(),
        shopProfile,
        products,
        bills,
        customers,
        udhaarTransactions,
      },
      null,
      2
    );
    const blob = new Blob([payload], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `smartdukaan-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    dispatch(showToast({ message: 'Full JSON backup downloaded', type: 'success' }));
  }

  function handleRestoreBackup(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async (ev) => {
      try {
        const data = JSON.parse(String(ev.target?.result || '{}'));
        await db.transaction(
          'rw',
          db.products,
          db.bills,
          db.customers,
          db.udhaarTransactions,
          db.shopProfile,
          async () => {
            if (Array.isArray(data.products)) {
              await db.products.clear();
              await db.products.bulkPut(data.products);
            }
            if (Array.isArray(data.bills)) {
              await db.bills.clear();
              await db.bills.bulkPut(data.bills);
            }
            if (Array.isArray(data.customers)) {
              await db.customers.clear();
              await db.customers.bulkPut(data.customers);
            }
            if (Array.isArray(data.udhaarTransactions)) {
              await db.udhaarTransactions.clear();
              await db.udhaarTransactions.bulkPut(data.udhaarTransactions);
            }
            if (Array.isArray(data.shopProfile) && data.shopProfile[0]) {
              await db.shopProfile.put(data.shopProfile[0]);
              dispatch(setShopProfile(data.shopProfile[0]));
            }
          }
        );
        dispatch(showToast({ message: 'Backup restored successfully!', type: 'success' }));
      } catch {
        dispatch(showToast({ message: 'Invalid backup JSON file', type: 'error' }));
      }
    };
    reader.readAsText(file);
  }

  async function handleClearAll() {
    await clearAllLocalData();
    setCounts({ products: 0, bills: 0, customers: 0 });
    dispatch(
      showToast({
        message: 'All local store data cleared!',
        type: 'info',
      })
    );
  }

  async function handleUpgradePlan(planId) {
    if (!isCloudConnected) {
      dispatch(
        showToast({
          message: 'Sign in with a cloud shop account to upgrade your subscription.',
          type: 'info',
        })
      );
      return;
    }
    try {
      const { data } = await subscriptionApi.upgrade({ planId, billingCycle: 'monthly' });
      if (data?.shop) {
        const merged = { ...(shop || DEFAULT_SHOP), ...data.shop, id: 'shop-demo-1' };
        await db.shopProfile.put(merged);
        dispatch(setShopProfile(merged));
      }
      dispatch(showToast({ message: data?.message || 'Plan upgraded!', type: 'success' }));
    } catch (err) {
      dispatch(
        showToast({ message: err.response?.data?.message || 'Upgrade failed', type: 'error' })
      );
    }
  }

  const hasUpi = Boolean(form.upiId?.trim());
  const upiPreviewUri = hasUpi
    ? `upi://pay?pa=${encodeURIComponent(form.upiId.trim())}&pn=${encodeURIComponent(
        form.name || 'Store'
      )}&cu=INR`
    : '';

  return (
    <div className="p-4 sm:p-6 max-w-5xl mx-auto space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
            <Settings className="h-6 w-6 text-teal-600" />
            Shop & App Settings
          </h1>
          <p className="text-xs sm:text-sm text-slate-500">
            Configure store identity, UPI QR, thermal receipts, GST rules, and cloud backups
          </p>
        </div>

        {/* Language & Theme Quick Pills */}
        <div className="flex items-center gap-2">
          <div className="inline-flex items-center rounded-xl border border-slate-200 bg-white p-1 dark:border-slate-800 dark:bg-slate-900">
            <Languages className="h-3.5 w-3.5 text-teal-600 mx-2" />
            {['en', 'hi'].map((l) => (
              <button
                key={l}
                type="button"
                onClick={() => dispatch(setLang(l))}
                className={`rounded-lg px-2.5 py-1 text-xs font-bold transition ${
                  lang === l
                    ? 'bg-teal-600 text-white'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                {l === 'en' ? 'EN' : 'हिन्दी'}
              </button>
            ))}
          </div>

          <div className="inline-flex items-center rounded-xl border border-slate-200 bg-white p-1 dark:border-slate-800 dark:bg-slate-900">
            {[
              { id: 'light', icon: Sun },
              { id: 'dark', icon: Moon },
            ].map((th) => {
              const Icon = th.icon;
              return (
                <button
                  key={th.id}
                  type="button"
                  onClick={() => dispatch(setTheme(th.id))}
                  className={`rounded-lg p-1.5 transition ${
                    theme === th.id
                      ? 'bg-teal-600 text-white'
                      : 'text-slate-500 dark:text-slate-300'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Horizontal Settings Tabs */}
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
        {TABS.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`flex items-center gap-2 whitespace-nowrap rounded-2xl px-4 py-2.5 text-xs font-bold transition border ${
                active
                  ? 'border-teal-600 bg-teal-600 text-white shadow-sm'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300'
              }`}
            >
              <Icon className="h-4 w-4" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: Shop & UPI */}
      {activeTab === 'shop' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <form
            onSubmit={handleSaveSettings}
            className="lg:col-span-2 rounded-3xl border border-slate-200 bg-white p-5 shadow-sm space-y-4 dark:border-slate-800 dark:bg-slate-900"
          >
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              Store Details &amp; UPI
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Shop Name *
                </label>
                <input
                  type="text"
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Contact Phone
                </label>
                <input
                  type="tel"
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Shop Address
              </label>
              <input
                type="text"
                value={form.address}
                onChange={(e) => setForm({ ...form, address: e.target.value })}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  GSTIN
                </label>
                <input
                  type="text"
                  value={form.gstin}
                  onChange={(e) => setForm({ ...form, gstin: e.target.value })}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm uppercase font-mono dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  UPI ID (for Checkout QR)
                </label>
                <input
                  type="text"
                  value={form.upiId}
                  onChange={(e) => setForm({ ...form, upiId: e.target.value })}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
            </div>

            <button
              type="submit"
              className="inline-flex items-center gap-2 rounded-2xl bg-teal-600 px-5 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-teal-700"
            >
              <Save className="h-4 w-4" />
              Save Shop Profile
            </button>
          </form>

          {/* Live UPI QR Preview Card */}
          <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm flex flex-col items-center justify-center text-center dark:border-slate-800 dark:bg-slate-900">
            <p className="text-xs font-bold uppercase tracking-wider text-teal-600 mb-3">
              Live Shop UPI QR
            </p>
            {hasUpi ? (
              <>
                <div className="rounded-2xl border border-slate-200 bg-white p-3 shadow-xs">
                  <QRCodeSVG value={upiPreviewUri} size={140} />
                </div>
                <p className="mt-3 text-sm font-bold text-slate-900 dark:text-white">
                  {form.name || 'Your Store'}
                </p>
                <p className="text-xs font-mono text-slate-500 mt-0.5">{form.upiId}</p>
              </>
            ) : (
              <p className="text-xs text-slate-400 px-4 py-8">
                Enter your Shop UPI ID on the left and save to preview your live payment QR.
              </p>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: Invoice & Printer */}
      {activeTab === 'invoice' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <form
            onSubmit={handleSaveSettings}
            className="lg:col-span-2 rounded-3xl border border-slate-200 bg-white p-5 shadow-sm space-y-4 dark:border-slate-800 dark:bg-slate-900"
          >
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              Thermal Printer & Receipt Preferences
            </h2>

            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                Default Thermal Paper Width
              </label>
              <div className="grid grid-cols-2 gap-2.5 max-w-xs">
                {['80mm', '58mm'].map((sz) => (
                  <button
                    key={sz}
                    type="button"
                    onClick={() => setForm({ ...form, paperSize: sz })}
                    className={`rounded-xl border py-2.5 text-xs font-bold transition ${
                      form.paperSize === sz
                        ? 'border-teal-600 bg-teal-600 text-white'
                        : 'border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                    }`}
                  >
                    {sz} Thermal Roll
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Receipt Footer Greeting
              </label>
              <input
                type="text"
                value={form.receiptFooter}
                onChange={(e) => setForm({ ...form, receiptFooter: e.target.value })}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800"
              />
            </div>

            <div className="space-y-2.5 pt-1">
              <label className="flex items-center gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.showGstinOnReceipt}
                  onChange={(e) => setForm({ ...form, showGstinOnReceipt: e.target.checked })}
                  className="h-4 w-4 rounded text-teal-600"
                />
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Show GSTIN & HSN breakdown on customer receipt
                </span>
              </label>
              <label className="flex items-center gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.showMrpSavings}
                  onChange={(e) => setForm({ ...form, showMrpSavings: e.target.checked })}
                  className="h-4 w-4 rounded text-teal-600"
                />
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Print customer MRP savings line
                </span>
              </label>
            </div>

            <button
              type="submit"
              className="inline-flex items-center gap-2 rounded-2xl bg-teal-600 px-5 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-teal-700"
            >
              <Save className="h-4 w-4" />
              Save Printer Settings
            </button>
          </form>

          {/* Mini Receipt Preview */}
          <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <p className="text-xs font-bold uppercase tracking-wider text-teal-600 mb-3 text-center">
              Receipt Preview ({form.paperSize})
            </p>
            <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-3.5 font-mono text-[11px] text-slate-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300">
              <p className="text-center font-bold uppercase">{form.name || 'SmartDukaan'}</p>
              <p className="text-center text-[10px] text-slate-400">Ph: {form.phone}</p>
              {form.showGstinOnReceipt && form.gstin && (
                <p className="text-center text-[10px]">GSTIN: {form.gstin}</p>
              )}
              <div className="my-2 border-t border-b border-dashed border-slate-300 py-1.5 dark:border-slate-700">
                <div className="flex justify-between">
                  <span>Tata Salt 1kg x1</span>
                  <span>₹27</span>
                </div>
              </div>
              <div className="flex justify-between font-bold">
                <span>TOTAL</span>
                <span>₹27</span>
              </div>
              <p className="mt-3 text-center text-[10px] text-slate-500">{form.receiptFooter}</p>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: GST & Tax */}
      {activeTab === 'gst' && (
        <form
          onSubmit={handleSaveSettings}
          className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm space-y-4 max-w-2xl dark:border-slate-800 dark:bg-slate-900"
        >
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">
            Indian GST & Tax Configuration
          </h2>

          <label className="flex items-center justify-between rounded-2xl bg-slate-50 p-3.5 cursor-pointer dark:bg-slate-800">
            <div>
              <p className="text-sm font-bold text-slate-900 dark:text-white">Enable GST Billing</p>
              <p className="text-xs text-slate-500">
                Calculate GST & display HSN codes on invoices
              </p>
            </div>
            <input
              type="checkbox"
              checked={form.gstEnabled}
              onChange={(e) => setForm({ ...form, gstEnabled: e.target.checked })}
              className="h-5 w-5 rounded text-teal-600"
            />
          </label>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Pricing Mode
              </label>
              <select
                value={form.gstMode}
                onChange={(e) => setForm({ ...form, gstMode: e.target.value })}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="inclusive">GST Inclusive (MRP)</option>
                <option value="exclusive">GST Exclusive (+Tax)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Default Item GST %
              </label>
              <select
                value={form.defaultGstPercent}
                onChange={(e) =>
                  setForm({ ...form, defaultGstPercent: Number(e.target.value) })
                }
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800"
              >
                <option value={0}>0% (Exempt)</option>
                <option value={5}>5%</option>
                <option value={12}>12%</option>
                <option value={18}>18%</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Business State
              </label>
              <input
                type="text"
                value={form.stateName}
                onChange={(e) => setForm({ ...form, stateName: e.target.value })}
                placeholder="e.g. Maharashtra, Delhi"
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
          </div>

          <button
            type="submit"
            className="inline-flex items-center gap-2 rounded-2xl bg-teal-600 px-5 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-teal-700"
          >
            <Save className="h-4 w-4" />
            Save Tax Settings
          </button>
        </form>
      )}

      {/* TAB 3B: Cashier Access & Permissions */}
      {activeTab === 'cashier_access' && (
        <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm space-y-4 dark:border-slate-800 dark:bg-slate-900">
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Users className="h-4 w-4 text-teal-600" />
              Cashier Permissions (Stock, Udhaar, Dashboard)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Turn features ON or OFF per cashier. Changes apply on both Web &amp; Mobile App.
            </p>
          </div>

          {!isCloudConnected ? (
            <p className="text-xs text-amber-600 font-semibold py-4">
              Sign in online to manage cashier permissions.
            </p>
          ) : loadingCashiers ? (
            <p className="text-xs text-slate-400 py-4">Loading cashiers...</p>
          ) : cashiers.length === 0 ? (
            <p className="text-xs text-slate-400 py-6 text-center">
              No cashiers created yet. Add a cashier from the Staff page first.
            </p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {cashiers.map((c) => (
                <div
                  key={c._id}
                  className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 space-y-3 dark:border-slate-800 dark:bg-slate-800/40"
                >
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-sm font-bold text-slate-900 dark:text-white">{c.name}</p>
                      <p className="text-[11px] font-mono text-slate-500">
                        +91 {c.phone} • Counter {c.assignedCounter || 'C1'}
                      </p>
                    </div>
                    <span
                      className={`rounded-lg px-2 py-0.5 text-[10px] font-bold uppercase ${
                        c.isActive
                          ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                          : 'bg-rose-100 text-rose-600'
                      }`}
                    >
                      {c.isActive ? 'Active' : 'Disabled'}
                    </span>
                  </div>

                  <div className="space-y-2 pt-2 border-t border-slate-200/70 dark:border-slate-700">
                    {[
                      { key: 'canManageProducts', label: 'Stock & Products Access' },
                      { key: 'canManageUdhaar', label: 'Udhaar Khata Collection' },
                      { key: 'canViewReports', label: 'View Counter Dashboard' },
                      { key: 'canBill', label: 'POS Billing & Receipts' },
                    ].map((perm) => {
                      const on = Boolean(c.permissions?.[perm.key]);
                      return (
                        <div
                          key={perm.key}
                          className="flex items-center justify-between rounded-xl bg-white px-3 py-2 border border-slate-100 dark:bg-slate-900 dark:border-slate-800"
                        >
                          <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                            {perm.label}
                          </span>
                          <button
                            type="button"
                            onClick={async () => {
                              const nextPerms = {
                                canBill: c.permissions?.canBill ?? true,
                                canManageProducts: Boolean(c.permissions?.canManageProducts),
                                canViewReports: Boolean(c.permissions?.canViewReports),
                                canManageUdhaar: c.permissions?.canManageUdhaar ?? true,
                                [perm.key]: !on,
                              };
                              try {
                                await staffApi.update(c._id, { permissions: nextPerms });
                                setCashiers((prev) =>
                                  prev.map((item) =>
                                    item._id === c._id ? { ...item, permissions: nextPerms } : item
                                  )
                                );
                                dispatch(
                                  showToast({
                                    message: `${perm.label} ${!on ? 'enabled' : 'disabled'} for ${c.name}`,
                                    type: 'success',
                                  })
                                );
                              } catch (err) {
                                dispatch(
                                  showToast({
                                    message: err.response?.data?.message || 'Update failed',
                                    type: 'error',
                                  })
                                );
                              }
                            }}
                            className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
                              on ? 'bg-teal-600' : 'bg-slate-300 dark:bg-slate-700'
                            }`}
                          >
                            <span
                              className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                                on ? 'translate-x-6' : 'translate-x-1'
                              }`}
                            />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 4: Account & Plan */}
      {activeTab === 'account' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm space-y-3 dark:border-slate-800 dark:bg-slate-900">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              Active Account & Sync Status
            </h2>
            <div className="space-y-2 text-xs">
              <div className="flex justify-between rounded-xl bg-slate-50 p-3 dark:bg-slate-800">
                <span className="text-slate-500">Logged-in User</span>
                <span className="font-bold text-slate-900 dark:text-white">{user?.name}</span>
              </div>
              <div className="flex justify-between rounded-xl bg-slate-50 p-3 dark:bg-slate-800">
                <span className="text-slate-500">Role</span>
                <span className="font-bold uppercase text-teal-600">{user?.role || 'owner'}</span>
              </div>
              <div className="flex justify-between rounded-xl bg-slate-50 p-3 dark:bg-slate-800">
                <span className="text-slate-500">Business ID</span>
                <span className="font-mono font-bold text-slate-900 dark:text-white">
                  {shop?.businessId || 'LOCAL-DEMO'}
                </span>
              </div>
              <div className="flex justify-between rounded-xl bg-slate-50 p-3 dark:bg-slate-800">
                <span className="text-slate-500">Database Mode</span>
                <span
                  className={`inline-flex items-center gap-1 font-bold ${
                    isCloudConnected ? 'text-emerald-600' : 'text-amber-600'
                  }`}
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {isCloudConnected ? 'MongoDB Cloud Connected' : 'Offline Local Demo'}
                </span>
              </div>
            </div>
          </div>

          <div className="rounded-3xl border border-teal-200 bg-gradient-to-br from-teal-50 to-emerald-50/50 p-5 shadow-sm space-y-3 dark:border-teal-900 dark:from-teal-950/40 dark:to-slate-900">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-teal-600 px-3 py-1 text-[11px] font-bold text-white uppercase">
                <Sparkles className="h-3 w-3" />
                {shop?.plan === 'pro'
                  ? 'SmartDukaan Pro'
                  : shop?.plan === 'starter'
                    ? 'Kirana Starter'
                    : '14-Day Free Trial'}
              </span>
              <span className="text-xs font-bold text-emerald-700 dark:text-emerald-300 capitalize">
                {shop?.subscriptionStatus || 'Active'}
              </span>
            </div>
            <p className="text-sm font-bold text-slate-900 dark:text-white">
              Store Usage Summary
            </p>
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-2xl bg-white/90 p-3 dark:bg-slate-900">
                <p className="text-lg font-extrabold text-teal-600">{counts.products}</p>
                <p className="text-[11px] font-semibold text-slate-500">Products</p>
              </div>
              <div className="rounded-2xl bg-white/90 p-3 dark:bg-slate-900">
                <p className="text-lg font-extrabold text-teal-600">{counts.bills}</p>
                <p className="text-[11px] font-semibold text-slate-500">Bills</p>
              </div>
              <div className="rounded-2xl bg-white/90 p-3 dark:bg-slate-900">
                <p className="text-lg font-extrabold text-teal-600">{counts.customers}</p>
                <p className="text-[11px] font-semibold text-slate-500">Customers</p>
              </div>
            </div>

            {shop?.plan !== 'pro' && (
              <div className="grid grid-cols-2 gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => handleUpgradePlan('starter')}
                  className="rounded-xl border border-teal-300 bg-white py-2.5 text-xs font-bold text-teal-800 hover:bg-teal-50 dark:border-teal-800 dark:bg-slate-900 dark:text-teal-300"
                >
                  Starter ₹299/mo
                </button>
                <button
                  type="button"
                  onClick={() => handleUpgradePlan('pro')}
                  className="rounded-xl bg-teal-600 py-2.5 text-xs font-bold text-white hover:bg-teal-700"
                >
                  Upgrade Pro ₹599/mo
                </button>
              </div>
            )}

            <a
              href={`https://wa.me/919876543210?text=${encodeURIComponent(
                `Hi SmartDukaan Support, need help with ${shop?.name || 'my shop'} (${shop?.businessId || 'local'})`
              )}`}
              target="_blank"
              rel="noreferrer"
              className="block w-full text-center rounded-xl border border-emerald-300 bg-emerald-50 py-2 text-xs font-bold text-emerald-700 hover:bg-emerald-100 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300"
            >
              Contact WhatsApp Support
            </a>
          </div>
        </div>
      )}

      {/* TAB 5: Backup & Data */}
      {activeTab === 'backup' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm space-y-3 dark:border-slate-800 dark:bg-slate-900">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              Backup & Restore
            </h2>
            <p className="text-xs text-slate-500">
              Export your complete offline catalog, bills, and Udhaar Khata to a JSON file, or restore from a previous backup.
            </p>
            <button
              type="button"
              onClick={handleExportBackup}
              className="w-full flex items-center justify-center gap-2 rounded-2xl bg-teal-600 py-3 text-xs font-bold text-white hover:bg-teal-700"
            >
              <Download className="h-4 w-4" />
              Export Full JSON Backup
            </button>
            <label className="w-full flex cursor-pointer items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-slate-50 py-3 text-xs font-bold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
              <Upload className="h-4 w-4 text-teal-600" />
              Restore from JSON Backup
              <input
                type="file"
                accept=".json,application/json"
                onChange={handleRestoreBackup}
                className="hidden"
              />
            </label>
          </div>

          <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm space-y-3 dark:border-slate-800 dark:bg-slate-900">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              Local Cache Management
            </h2>
            <p className="text-xs text-slate-500">
              Clear locally cached products, bills, and customers on this device.
            </p>
            <button
              type="button"
              onClick={handleClearAll}
              className="w-full flex items-center justify-center gap-2 rounded-2xl border border-rose-200 bg-rose-50 py-3 text-xs font-bold text-rose-600 hover:bg-rose-100 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300"
            >
              <RotateCcw className="h-4 w-4" />
              Clear All Local Store Data
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
