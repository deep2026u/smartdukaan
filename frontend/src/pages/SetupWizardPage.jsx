import { useState, useEffect } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Store, Receipt, CheckCircle2, ArrowRight, ArrowLeft, Sparkles } from 'lucide-react';
import { db, DEFAULT_SHOP } from '../services/db';
import { shopApi } from '../services/api';
import { setShopProfile, logout } from '../store/authSlice';
import { setLang, showToast } from '../store/uiSlice';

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
      dispatch(showToast({ message: 'Shop Name is required', type: 'error' }));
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
        upiId: form.upiId.trim(),
        counterPrefix: form.counterPrefix.trim().toUpperCase() || 'C1',
        setupCompleted: true,
      };
      await db.shopProfile.put(updatedShop);
      if (localStorage.getItem('sd_token')) {
        try {
          await shopApi.updateProfile(updatedShop);
        } catch {
          // ignore offline error
        }
      }
      dispatch(setShopProfile(updatedShop));
      dispatch(setLang(form.lang));
      dispatch(logout());
      dispatch(
        showToast({
          message: 'Registration complete! Please sign in with your mobile & password.',
          type: 'success',
        })
      );
      navigate('/login', { replace: true });
    } finally {
      setSaving(false);
    }
  }

  function handleNextStep() {
    if (step === 1 && !form.name.trim()) {
      dispatch(showToast({ message: 'Please enter your Shop Name', type: 'error' }));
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
            <span>Shop Registration Setup</span>
            <span>Step {step} of 3</span>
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
                  <h2 className="text-lg font-bold text-slate-900 dark:text-white">Shop Profile</h2>
                  <p className="text-xs text-slate-500">Printed on your customer invoices & WhatsApp bills</p>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Shop Name *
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
                  Shop Address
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
                    Contact Phone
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
                    GSTIN (Optional)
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
                  <h2 className="text-lg font-bold text-slate-900 dark:text-white">Billing & UPI Settings</h2>
                  <p className="text-xs text-slate-500">Configure your UPI QR and preferred POS language</p>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Shop UPI ID (for dynamic QR on checkout)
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
                  POS Language
                </label>
                <select
                  value={form.lang}
                  onChange={(e) => setForm({ ...form, lang: e.target.value })}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm font-medium focus:border-teal-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                >
                  <option value="en">English</option>
                  <option value="hi">हिन्दी (Hindi)</option>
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
                  Shop Registration Complete!
                </h2>
                <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                  Your shop profile and billing settings are saved. Sign in next to open your Dashboard.
                </p>
              </div>
              <div className="rounded-2xl bg-slate-50 p-4 text-left text-xs space-y-1.5 dark:bg-slate-800">
                <p><span className="font-semibold">Shop:</span> {form.name}</p>
                <p><span className="font-semibold">Phone:</span> {form.phone || 'Not set'}</p>
                <p><span className="font-semibold">Address:</span> {form.address || 'Not set'}</p>
                <p><span className="font-semibold">GSTIN:</span> {form.gstin || 'Unregistered / Exempt'}</p>
                <p><span className="font-semibold">UPI ID:</span> {form.upiId || 'Not set'}</p>
                <p><span className="font-semibold">POS Language:</span> {form.lang === 'hi' ? 'हिन्दी (Hindi)' : 'English'}</p>
                <p className="flex items-center gap-1 text-teal-600 font-semibold pt-1">
                  <Sparkles className="h-3.5 w-3.5" /> Offline-first billing enabled
                </p>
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
                Back
              </button>
            ) : (
              <button
                type="button"
                onClick={completeSetup}
                className="text-xs font-semibold text-slate-400 hover:text-slate-600"
              >
                Skip setup
              </button>
            )}

            {step < 3 ? (
              <button
                type="button"
                onClick={handleNextStep}
                className="flex items-center gap-2 rounded-xl bg-teal-600 px-6 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-teal-700"
              >
                Continue
                <ArrowRight className="h-4 w-4" />
              </button>
            ) : (
              <button
                type="button"
                disabled={saving}
                onClick={completeSetup}
                className="flex items-center gap-2 rounded-xl bg-emerald-600 px-6 py-3 text-sm font-bold text-white shadow-md hover:bg-emerald-700 disabled:opacity-60"
              >
                {saving ? 'Saving...' : 'Complete & Go to Login'}
                <ArrowRight className="h-4 w-4" />
              </button>
            )}
          </div>
        </motion.div>
      </div>
    </div>
  );
}
