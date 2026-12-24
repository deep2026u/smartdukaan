import { useState, useEffect } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { useSearchParams } from 'react-router-dom';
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
  KeyRound,
  ShieldCheck,
  Database,
  CheckCircle2,
  Users,
} from 'lucide-react';
import {
  DEFAULT_SHOP,
  clearAllLocalData,
  countPending,
  db,
  pullLatestFromCloud,
} from '../services/db';
import { shopApi, staffApi } from '../services/api';
import { setShopProfile } from '../store/authSlice';
import { setLang, setTheme, showToast } from '../store/uiSlice';
import { localDay } from '../utils/formatters';
import { gstOptions } from '../utils/gst';
import SupportContact from '../components/common/SupportContact';
import PlanPanel from '../components/common/PlanPanel';
import ChangePassword from '../components/common/ChangePassword';
import RecoveryEmail from '../components/common/RecoveryEmail';
import RazorpayCard from '../components/settings/RazorpayCard';
import { PrinterGuide, UpiGuide } from '../components/settings/SetupGuides';
import { tr } from '../utils/i18n';


const UPI_ID = /^[\w.-]+@[a-z][a-z0-9.-]*$/i;

const TABS = [
  { id: 'shop', label: 'Shop & UPI', icon: Store },
  { id: 'invoice', label: 'Printer', icon: Printer },
  { id: 'gst', label: 'GST', icon: Percent },
  { id: 'cashier_access', label: 'Cashiers', icon: Users },
  { id: 'password', label: 'Password', icon: KeyRound },
  { id: 'account', label: 'Plan', icon: ShieldCheck },
  { id: 'backup', label: 'Backup', icon: Database },
];

export default function SettingsPage() {
  const dispatch = useDispatch();
  const shop = useSelector((s) => s.auth.shop);
  const user = useSelector((s) => s.auth.user);
  const { lang, theme } = useSelector((s) => s.ui);

  const [params, setParams] = useSearchParams();
  const activeTab = TABS.some((t) => t.id === params.get('tab')) ? params.get('tab') : 'shop';
  const setActiveTab = (tab) => setParams({ tab }, { replace: true });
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
    roundOffBills: true,
    gstEnabled: false,
    gstMode: 'inclusive',
    defaultGstPercent: 0,
    stateName: '',
    city: '',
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
        roundOffBills: s.roundOffBills ?? true,
        gstEnabled: s.gstEnabled ?? Boolean(s.gstin),
        gstMode: s.gstMode || 'inclusive',
        defaultGstPercent: s.defaultGstPercent ?? 0,
        stateName: s.stateName || '',
        city: s.city || '',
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
    const upiId = form.upiId.trim();
    if (upiId && upiId !== shop?.upiId && !UPI_ID.test(upiId)) {
      dispatch(showToast({ message: tr('Check the UPI ID. It looks like name@bank.'), type: 'error' }));
      return;
    }
    const updated = {
      ...(shop || DEFAULT_SHOP),
      ...form,
      upiId,
      gstin: form.gstin.toUpperCase(),
      counterPrefix: form.counterPrefix.toUpperCase() || 'C1',
    };
    if (isCloudConnected) {
      try {
        await shopApi.updateProfile(updated);
      } catch (err) {
        dispatch(
          showToast({
            message:
              err.response?.data?.message || tr('Not saved. This needs the internet.'),
            type: 'error',
          })
        );
        return;
      }
    }
    await db.shopProfile.put(updated);
    dispatch(setShopProfile(updated));
    dispatch(showToast({ message: tr('Saved'), type: 'success' }));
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
    a.download = `smartdukaan-backup-${localDay(new Date())}.json`;
    a.click();
    URL.revokeObjectURL(url);
    dispatch(showToast({ message: tr('Backup file saved'), type: 'success' }));
  }

  function handleRestoreBackup(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async (ev) => {
      try {
        const data = JSON.parse(String(ev.target?.result || '{}'));
        const backupShop = Array.isArray(data.shopProfile) ? data.shopProfile[0] : null;
        if (!Array.isArray(data.products) || !Array.isArray(data.bills)) throw new Error('Not a backup');
        if (shop?.businessId && backupShop?.businessId && backupShop.businessId !== shop.businessId) {
          dispatch(showToast({ message: tr('This backup is of another shop: "{0}"', backupShop.name), type: 'error' }));
          return;
        }
        const pending = await countPending();
        if (pending > 0) {
          dispatch(
            showToast({ message: tr('First upload your {0} waiting bills or changes.', pending), type: 'error' })
          );
          return;
        }
        if (!window.confirm(tr('Replace the data on this device with this backup?'))) return;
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
        dispatch(showToast({ message: tr('The backup is back on this device'), type: 'success' }));
      } catch {
        dispatch(showToast({ message: tr('This is not a SmartDukaan backup file'), type: 'error' }));
      }
    };
    reader.readAsText(file);
    e.target.value = ''; // lets the same file be chosen again
  }

  async function handleClearAll() {
    const pending = await countPending();
    const question =
      pending > 0
        ? tr('{0} bills or changes are NOT uploaded and will be lost forever. Delete anyway?', pending)
        : tr('Delete the data on this device? Uploaded bills stay safe online.');
    if (!window.confirm(question)) return;
    await clearAllLocalData();
    setCounts({ products: 0, bills: 0, customers: 0 });
    if (isCloudConnected) pullLatestFromCloud().catch(() => {});
    dispatch(
      showToast({
        message: tr('Data on this device deleted'),
        type: 'info',
      })
    );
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
            {tr('Settings')}
          </h1>
          <p className="text-xs sm:text-sm text-slate-500">
            {tr('Shop name, UPI, printer, GST and backup')}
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
              {tr(tab.label)}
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
              {tr('Shop details')}
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  {tr('Shop Name *')}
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
                  {tr('Shop mobile number')}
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
                {tr('Shop Address')}
              </label>
              <input
                type="text"
                value={form.address}
                onChange={(e) => setForm({ ...form, address: e.target.value })}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800"
              />
            </div>

            <div className="grid grid-cols-2 gap-3.5">
              {[
                ['city', 'City or village'],
                ['stateName', 'State'],
              ].map(([field, label]) => (
                <label key={field} className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
                  {tr(label)}
                  <input
                    type="text"
                    value={form[field]}
                    onChange={(e) => setForm({ ...form, [field]: e.target.value })}
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm font-normal dark:border-slate-700 dark:bg-slate-800"
                  />
                </label>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  {tr('GSTIN')}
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
                  {tr('UPI ID (to show the payment QR)')}
                </label>
                <input
                  type="text"
                  value={form.upiId}
                  placeholder="name@bank"
                  autoCapitalize="none"
                  autoCorrect="off"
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
              {tr('Save')}
            </button>
          </form>

          {/* Live UPI QR Preview Card */}
          <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm flex flex-col items-center justify-center text-center dark:border-slate-800 dark:bg-slate-900">
            <p className="text-xs font-bold uppercase tracking-wider text-teal-600 mb-3">
              {tr('Your payment QR')}
            </p>
            {hasUpi ? (
              <>
                <div className="rounded-2xl border border-slate-200 bg-white p-3 shadow-xs">
                  <QRCodeSVG value={upiPreviewUri} size={140} />
                </div>
                <p className="mt-3 text-sm font-bold text-slate-900 dark:text-white">
                  {form.name || tr('Your shop')}
                </p>
                <p className="text-xs font-mono text-slate-500 mt-0.5">{form.upiId}</p>
              </>
            ) : (
              <p className="text-xs text-slate-400 px-4 py-8">
                {tr('Enter your UPI ID and save to see your payment QR.')}
              </p>
            )}
          </div>
          <div className="space-y-5 lg:col-span-3">
            <UpiGuide automatic={Boolean(shop?.razorpayOn)} />
            <RazorpayCard />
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
              {tr('Printer and bill')}
            </h2>

            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                {tr('Paper size of your printer')}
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
                    {tr('{0} roll', sz)}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                {tr('Message at the end of the bill')}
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
                  {tr('Show GST details on the bill')}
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
                  {tr('Show how much the customer saved on MRP')}
                </span>
              </label>
              <label className="flex items-center gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.roundOffBills}
                  onChange={(e) => setForm({ ...form, roundOffBills: e.target.checked })}
                  className="h-4 w-4 rounded text-teal-600"
                />
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                  {tr('Round the bill total to whole rupees')}
                </span>
              </label>
            </div>

            <button
              type="submit"
              className="inline-flex items-center gap-2 rounded-2xl bg-teal-600 px-5 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-teal-700"
            >
              <Save className="h-4 w-4" />
              {tr('Save')}
            </button>
          </form>

          {/* Mini Receipt Preview */}
          <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <p className="text-xs font-bold uppercase tracking-wider text-teal-600 mb-3 text-center">
              {tr('Your bill will look like this ({0})', form.paperSize)}
            </p>
            <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-3.5 font-mono text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300">
              <p className="text-center font-bold uppercase">{form.name || tr('SmartDukaan')}</p>
              <p className="text-center text-xs text-slate-400">{tr('Ph: {0}', form.phone)}</p>
              {form.showGstinOnReceipt && form.gstin && (
                <p className="text-center text-xs">{tr('GSTIN: {0}', form.gstin)}</p>
              )}
              <div className="my-2 border-t border-b border-dashed border-slate-300 py-1.5 dark:border-slate-700">
                <div className="flex justify-between">
                  <span>{tr('Tata Salt 1kg x1')}</span>
                  <span>₹27</span>
                </div>
              </div>
              <div className="flex justify-between font-bold">
                <span>{tr('TOTAL')}</span>
                <span>₹27</span>
              </div>
              <p className="mt-3 text-center text-xs text-slate-500">{form.receiptFooter}</p>
            </div>
          </div>
          <div className="lg:col-span-3">
            <PrinterGuide shop={{ ...shop, ...form }} />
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
            {tr('GST')}
          </h2>

          <label className="flex items-center justify-between rounded-2xl bg-slate-50 p-3.5 cursor-pointer dark:bg-slate-800">
            <div>
              <p className="text-sm font-bold text-slate-900 dark:text-white">{tr('Make bills with GST')}</p>
              <p className="text-xs text-slate-500">
                {tr('Turn on only if your shop has a GST number')}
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
                {tr('Your selling prices')}
              </label>
              <select
                value={form.gstMode}
                onChange={(e) => setForm({ ...form, gstMode: e.target.value })}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="inclusive">{tr('Already include GST')}</option>
                <option value="exclusive">{tr('GST is added on top')}</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                {tr('Usual GST %')}
              </label>
              <select
                value={form.defaultGstPercent}
                onChange={(e) =>
                  setForm({ ...form, defaultGstPercent: Number(e.target.value) })
                }
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800"
              >
                {gstOptions(form.defaultGstPercent).map((rate) => (
                  <option key={rate} value={rate}>
                    {rate}%
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                {tr('State')}
              </label>
              <input
                type="text"
                value={form.stateName}
                onChange={(e) => setForm({ ...form, stateName: e.target.value })}
                placeholder={tr('e.g. Maharashtra, Delhi')}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
          </div>

          <button
            type="submit"
            className="inline-flex items-center gap-2 rounded-2xl bg-teal-600 px-5 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-teal-700"
          >
            <Save className="h-4 w-4" />
            {tr('Save')}
          </button>
        </form>
      )}

      {/* TAB 3B: Cashier Access & Permissions */}
      {activeTab === 'cashier_access' && (
        <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm space-y-4 dark:border-slate-800 dark:bg-slate-900">
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Users className="h-4 w-4 text-teal-600" />
              {tr('What each cashier can do')}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {tr('Turn each one on or off. It works on computer and phone.')}
            </p>
          </div>

          {!isCloudConnected ? (
            <p className="text-xs text-amber-600 font-semibold py-4">
              {tr('This needs the internet.')}
            </p>
          ) : loadingCashiers ? (
            <p className="text-xs text-slate-400 py-4">{tr('Please wait...')}</p>
          ) : cashiers.length === 0 ? (
            <p className="text-xs text-slate-400 py-6 text-center">
              {tr('No cashiers yet. Add one on the Staff page.')}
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
                      <p className="text-xs font-mono text-slate-500">
                        {tr('+91 {0} • Counter {1}', c.phone, c.assignedCounter || 'C1')}
                      </p>
                    </div>
                    <span
                      className={`rounded-lg px-2 py-0.5 text-xs font-bold uppercase ${
                        c.isActive
                          ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                          : 'bg-rose-100 text-rose-600'
                      }`}
                    >
                      {c.isActive ? tr('Working') : tr('Stopped')}
                    </span>
                  </div>

                  <div className="space-y-2 pt-2 border-t border-slate-200/70 dark:border-slate-700">
                    {[
                      { key: 'canManageProducts', label: tr('Products and stock') },
                      { key: 'canManageUdhaar', label: tr('Udhaar') },
                      { key: 'canViewReports', label: tr('See the Dashboard') },
                      { key: 'canBill', label: tr('Make bills') },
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
                                    message: tr('Saved for {0}', c.name),
                                    type: 'success',
                                  })
                                );
                              } catch (err) {
                                dispatch(
                                  showToast({
                                    message: err.response?.data?.message || tr('Not saved. Please try again.'),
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

      {/* Password */}
      {activeTab === 'password' && (
        <div className="grid grid-cols-1 md:grid-cols-2 items-start gap-5">
          {isCloudConnected ? (
            <>
              <ChangePassword />
              <RecoveryEmail />
            </>
          ) : (
            <p className="text-xs text-slate-500">{tr('This needs the internet.')}</p>
          )}
        </div>
      )}

      {/* Account & Plan */}
      {activeTab === 'account' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm space-y-3 dark:border-slate-800 dark:bg-slate-900">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              {tr('Your account')}
            </h2>
            <div className="space-y-2 text-xs">
              <div className="flex justify-between rounded-xl bg-slate-50 p-3 dark:bg-slate-800">
                <span className="text-slate-500">{tr('Name')}</span>
                <span className="font-bold text-slate-900 dark:text-white">{user?.name}</span>
              </div>
              <div className="flex justify-between rounded-xl bg-slate-50 p-3 dark:bg-slate-800">
                <span className="text-slate-500">{tr('Type')}</span>
                <span className="font-bold uppercase text-teal-600">{(user?.role || 'owner') === 'owner' ? tr('Owner') : tr('Cashier')}</span>
              </div>
              <div className="flex justify-between rounded-xl bg-slate-50 p-3 dark:bg-slate-800">
                <span className="text-slate-500">{tr('Shop ID')}</span>
                <span className="font-mono font-bold text-slate-900 dark:text-white">
                  {shop?.businessId || tr('LOCAL-DEMO')}
                </span>
              </div>
              <div className="flex justify-between rounded-xl bg-slate-50 p-3 dark:bg-slate-800">
                <span className="text-slate-500">{tr('Data')}</span>
                <span
                  className={`inline-flex items-center gap-1 font-bold ${
                    isCloudConnected ? 'text-emerald-600' : 'text-amber-600'
                  }`}
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {isCloudConnected ? tr('Saved online') : tr('Only on this device')}
                </span>
              </div>
            </div>
          </div>

          <PlanPanel isCloudConnected={isCloudConnected}>
            <p className="text-sm font-bold text-slate-900 dark:text-white">
              {tr('Your shop')}
            </p>
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-2xl bg-white/90 p-3 dark:bg-slate-900">
                <p className="text-lg font-extrabold text-teal-600">{counts.products}</p>
                <p className="text-xs font-semibold text-slate-500">{tr('Products')}</p>
              </div>
              <div className="rounded-2xl bg-white/90 p-3 dark:bg-slate-900">
                <p className="text-lg font-extrabold text-teal-600">{counts.bills}</p>
                <p className="text-xs font-semibold text-slate-500">{tr('Bills')}</p>
              </div>
              <div className="rounded-2xl bg-white/90 p-3 dark:bg-slate-900">
                <p className="text-lg font-extrabold text-teal-600">{counts.customers}</p>
                <p className="text-xs font-semibold text-slate-500">{tr('Customers')}</p>
              </div>
            </div>

            <SupportContact shop={shop} />
          </PlanPanel>
        </div>
      )}

      {/* TAB 5: Backup & Data */}
      {activeTab === 'backup' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm space-y-3 dark:border-slate-800 dark:bg-slate-900">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              {tr('Keep a copy')}
            </h2>
            <p className="text-xs text-slate-500">
              {tr('Save a copy of your products, bills and Udhaar, or bring back an old copy.')}
            </p>
            <button
              type="button"
              onClick={handleExportBackup}
              className="w-full flex items-center justify-center gap-2 rounded-2xl bg-teal-600 py-3 text-xs font-bold text-white hover:bg-teal-700"
            >
              <Download className="h-4 w-4" />
              {tr('Save a backup file')}
            </button>
            <label className="w-full flex cursor-pointer items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-slate-50 py-3 text-xs font-bold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
              <Upload className="h-4 w-4 text-teal-600" />
              {tr('Bring back a backup file')}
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
              {tr('Delete data on this device')}
            </h2>
            <p className="text-xs text-slate-500">
              {tr('Use this only before giving this device to someone else.')}
            </p>
            <button
              type="button"
              onClick={handleClearAll}
              className="w-full flex items-center justify-center gap-2 rounded-2xl border border-rose-200 bg-rose-50 py-3 text-xs font-bold text-rose-600 hover:bg-rose-100 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300"
            >
              <RotateCcw className="h-4 w-4" />
              {tr('Delete data')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
