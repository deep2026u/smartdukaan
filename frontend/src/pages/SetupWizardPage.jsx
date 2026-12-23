import { useState, useEffect } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Store, Receipt, CheckCircle2, ArrowRight, ArrowLeft, Sparkles } from 'lucide-react';
import { db, DEFAULT_SHOP } from '../services/db';
import { shopApi } from '../services/api';
import { setShopProfile, logout } from '../store/authSlice';
import { setLang, showToast } from '../store/uiSlice';
import { tr } from '../utils/i18n';

export default function SetupWizardPage() {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const existingShop = useSelector((s) => s.auth.shop);
  const currentLang = useSelector((s) => s.ui.lang);

  const [step, setStep] = useState(1);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    name: existingShop?.name || '',
    address: existingShop?.address || '',
    phone: existingShop?.phone || '',
    gstin: existingShop?.gstin || '',
    upiId: existingShop?.upiId || '',
    counterPrefix: existingShop?.counterPrefix || 'C1',
    lang: currentLang,
  });

  useEffect(() => {
    if (existingShop) {
      setForm((prev) => ({
        ...prev,
        name: existingShop.name || prev.name,
        address: existingShop.address || '',
        phone: existingShop.phone || prev.phone,
        gstin: existingShop.gstin || '',
        upiId: existingShop.upiId || '',
        counterPrefix: existingShop.counterPrefix || 'C1',
      }));
    }
  }, [existingShop]);

  async function completeSetup() {
    if (!form.name.trim()) {
      dispatch(showToast({ message: tr('Enter your shop name'), type: 'error' }));
      setStep(1);
      return;
    }
    setSaving(true);
    try {
      const updatedShop = {
        ...(existingShop || DEFAULT_SHOP),
        id: 'shop-demo-1',
        name: form.name.trim(),
        address: form.address.trim(),
        phone: form.phone.trim(),
        gstin: form.gstin.trim().toUpperCase(),
        gstEnabled: Boolean(form.gstin.trim()),
        upiId: form.upiId.trim(),
        counterPrefix: form.counterPrefix.trim().toUpperCase() || 'C1',
        setupCompleted: true,
      };
      // Saved on the server first: a rejected GSTIN or mobile must be fixed here, not lost
      await shopApi.updateProfile(updatedShop);
      await db.shopProfile.put(updatedShop);
      dispatch(setShopProfile(updatedShop));
      dispatch(setLang(form.lang));
      dispatch(logout());
      dispatch(
        showToast({
          message: tr('Your shop is ready. Now sign in.'),
          type: 'success',
        })
      );
      navigate('/login', { replace: true });
    } catch (err) {
      dispatch(
        showToast({
          message:
            err.response?.data?.message || tr('Not saved. Check your internet and try again.'),
          type: 'error',
        })
      );
    } finally {
      setSaving(false);
    }
  }

  function handleNextStep() {
    if (step === 1 && !form.name.trim()) {
      dispatch(showToast({ message: tr('Enter your shop name'), type: 'error' }));
      return;
    }
    setStep((s) => Math.min(3, s + 1));
  }

  return (
    <div className="min-h-screen bg-slate-50 px-4 py-8 flex items-center justify-center dark:bg-slate-950">
      <div className="w-full max-w-lg">
        {/* Progress Header */}
        <div className="mb-6">
          <div className="flex items-center justify-between text-xs font-bold uppercase tracking-wider text-teal-600 mb-2">
            <span>{tr('Your new shop')}</span>
            <span>{tr('Step {0} of 3', step)}</span>
          </div>
          <div className="h-2 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
            <div
              className="h-full bg-teal-600 transition-all duration-300"
              style={{ width: `${(step / 3) * 100}%` }}
            />
          </div>
        </div>

        <motion.div
          key={step}
          initial={{ opacity: 0, x: 12 }}
          animate={{ opacity: 1, x: 0 }}
          className="rounded-3xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900"
        >
          {step === 1 && (
            <div className="space-y-4">
              <div className="flex items-center gap-3 mb-2">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-50 text-teal-600 dark:bg-teal-950/60">
                  <Store className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-lg font-bold text-slate-900 dark:text-white">{tr('Shop details')}</h2>
                  <p className="text-xs text-slate-500">{tr('This is printed on your bills')}</p>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  {tr('Shop Name *')}
                </label>
                <input
                  type="text"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm focus:border-teal-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  {tr('Shop Address')}
                </label>
                <textarea
                  rows={2}
                  value={form.address}
                  onChange={(e) => setForm({ ...form, address: e.target.value })}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm focus:border-teal-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    {tr('Shop mobile number')}
                  </label>
                  <input
                    type="tel"
                    value={form.phone}
                    onChange={(e) => setForm({ ...form, phone: e.target.value })}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm focus:border-teal-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    {tr('GSTIN (Optional)')}
                  </label>
                  <input
                    type="text"
                    value={form.gstin}
                    onChange={(e) => setForm({ ...form, gstin: e.target.value })}
                    placeholder="22AAAAA0000A1Z5"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm uppercase focus:border-teal-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              <div className="flex items-center gap-3 mb-2">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-50 text-teal-600 dark:bg-teal-950/60">
                  <Receipt className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-lg font-bold text-slate-900 dark:text-white">{tr('UPI and language')}</h2>
                  <p className="text-xs text-slate-500">{tr('You can change these later in Settings')}</p>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  {tr('UPI ID (to show the payment QR)')}
                </label>
                <input
                  type="text"
                  value={form.upiId}
                  onChange={(e) => setForm({ ...form, upiId: e.target.value })}
                  placeholder="yourshop@okicici"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm focus:border-teal-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  {tr('Language')}
                </label>
                <select
                  value={form.lang}
                  onChange={(e) => setForm({ ...form, lang: e.target.value })}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm font-medium focus:border-teal-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                >
                  <option value="en">{tr('English')}</option>
                  <option value="hi">{tr('हिन्दी (Hindi)')}</option>
                </select>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="text-center py-4 space-y-4">
              <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-emerald-100 text-emerald-600 dark:bg-emerald-950/60">
                <CheckCircle2 className="h-9 w-9" />
              </div>
              <div>
                <h2 className="text-xl font-extrabold text-slate-900 dark:text-white">
                  {tr('Your shop is ready')}
                </h2>
                <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                  {tr('Check the details, then sign in.')}
                </p>
              </div>
              <div className="rounded-2xl bg-slate-50 p-4 text-left text-xs space-y-1.5 dark:bg-slate-800">
                <p><span className="font-semibold">{tr('Shop:')}</span> {form.name}</p>
                <p><span className="font-semibold">{tr('Phone:')}</span> {form.phone || tr('Not added')}</p>
                <p><span className="font-semibold">{tr('Address:')}</span> {form.address || tr('Not added')}</p>
                <p><span className="font-semibold">{tr('GSTIN:')}</span> {form.gstin || tr('Not added')}</p>
                <p><span className="font-semibold">{tr('UPI ID:')}</span> {form.upiId || tr('Not added')}</p>
                <p><span className="font-semibold">{tr('Language:')}</span> {form.lang === 'hi' ? 'हिन्दी (Hindi)' : 'English'}</p>
              </div>
            </div>
          )}

          {/* Footer Actions */}
          <div className="mt-6 flex items-center justify-between gap-3">
            {step > 1 ? (
              <button
                type="button"
                onClick={() => setStep(step - 1)}
                className="flex items-center gap-1.5 rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <ArrowLeft className="h-4 w-4" />
                {tr('Back')}
              </button>
            ) : (
              <button
                type="button"
                onClick={completeSetup}
                className="text-xs font-semibold text-slate-400 hover:text-slate-600"
              >
                {tr('Skip')}
              </button>
            )}

            {step < 3 ? (
              <button
                type="button"
                onClick={handleNextStep}
                className="flex items-center gap-2 rounded-xl bg-teal-600 px-6 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-teal-700"
              >
                {tr('Continue')}
                <ArrowRight className="h-4 w-4" />
              </button>
            ) : (
              <button
                type="button"
                disabled={saving}
                onClick={completeSetup}
                className="flex items-center gap-2 rounded-xl bg-emerald-600 px-6 py-3 text-sm font-bold text-white shadow-md hover:bg-emerald-700 disabled:opacity-60"
              >
                {saving ? tr('Saving...') : tr('Go to sign in')}
                <ArrowRight className="h-4 w-4" />
              </button>
            )}
          </div>
        </motion.div>
      </div>
    </div>
  );
}
