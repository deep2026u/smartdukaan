import { useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Store, Phone, Lock, User, ArrowRight, KeyRound, Eye, EyeOff } from 'lucide-react';
import { loginSuccess, setShopProfile } from '../store/authSlice';
import { showToast, toggleLang } from '../store/uiSlice';
import { db, DEFAULT_SHOP, clearAllLocalData } from '../services/db';
import { authApi, productApi, billApi, customerApi } from '../services/api';

export default function LoginPage() {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const lang = useSelector((s) => s.ui.lang);

  const [mode, setMode] = useState('login'); // 'login' | 'register' | 'forgot'
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [ownerName, setOwnerName] = useState('');
  const [shopName, setShopName] = useState('');
  const [gstin, setGstin] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [resetSent, setResetSent] = useState(false);
  const [resetOtp, setResetOtp] = useState('');
  const [devOtpHint, setDevOtpHint] = useState('');
  const [newPassword, setNewPassword] = useState('');

  async function finishAuth(user, isNewShop = false) {
    let shop = await db.shopProfile.get('shop-demo-1');
    if (!shop) {
      shop = { ...DEFAULT_SHOP };
      await db.shopProfile.put(shop);
    }
    if (isNewShop && shopName.trim()) {
      shop = { ...shop, name: shopName.trim(), phone: phone.trim(), setupCompleted: false };
      await db.shopProfile.put(shop);
    }
    dispatch(setShopProfile(shop));
    dispatch(loginSuccess({ user }));
    dispatch(showToast({ message: `Welcome, ${user.name}!`, type: 'success' }));
    const isOwner = (user.role || 'owner') === 'owner';
    navigate(shop.setupCompleted ? (isOwner ? '/dashboard' : '/pos') : '/setup');
  }

  async function handleSubmit(e) {
    e.preventDefault();
    if (mode === 'forgot') {
      if (!resetSent) {
        try {
          const { data } = await authApi.forgotPassword({ phone });
          setResetSent(true);
          setDevOtpHint(data?.devOtp || '');
          dispatch(showToast({ message: data?.message || 'OTP sent!', type: 'success' }));
        } catch (err) {
          dispatch(
            showToast({
              message: err.response?.data?.message || 'Could not send reset OTP',
              type: 'error',
            })
          );
        }
        return;
      }

      try {
        const { data } = await authApi.resetPassword({
          phone,
          otp: resetOtp,
          newPassword,
        });
        setResetSent(false);
        setResetOtp('');
        setDevOtpHint('');
        setNewPassword('');
        setPassword('');
        setMode('login');
        dispatch(showToast({ message: data?.message || 'Password updated!', type: 'success' }));
      } catch (err) {
        dispatch(
          showToast({
            message: err.response?.data?.message || 'Invalid OTP or password',
            type: 'error',
          })
        );
      }
      return;
    }

    if (mode === 'register') {
      const cleanPhone = phone.replace(/\D/g, '').slice(-10);
      const cleanGstin = gstin.trim().toUpperCase();
      if (!ownerName.trim() || !shopName.trim() || !cleanPhone || !password) {
        dispatch(showToast({ message: 'Please fill all required fields', type: 'error' }));
        return;
      }
      if (!/^\d{10}$/.test(cleanPhone)) {
        dispatch(showToast({ message: 'Enter a valid 10-digit mobile number', type: 'error' }));
        return;
      }
      if (password.length < 6) {
        dispatch(showToast({ message: 'Password must be at least 6 characters', type: 'error' }));
        return;
      }
      if (
        cleanGstin &&
        !/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/.test(cleanGstin)
      ) {
        dispatch(showToast({ message: 'Invalid 15-character GSTIN format', type: 'error' }));
        return;
      }
      try {
        const { data } = await authApi.register({
          ownerName: ownerName.trim(),
          shopName: shopName.trim(),
          phone: cleanPhone,
          gstin: cleanGstin,
          password,
        });
        await clearAllLocalData();
        if (data?.token) {
          localStorage.setItem('sd_token', data.token);
        }
        const registeredShop = {
          ...DEFAULT_SHOP,
          ...(data?.shop || {}),
          id: 'shop-demo-1',
          name: shopName.trim(),
          phone: cleanPhone,
          gstin: cleanGstin,
          setupCompleted: false,
        };
        await db.shopProfile.put(registeredShop);
        dispatch(setShopProfile(registeredShop));
        dispatch(
          loginSuccess({
            user: data?.user || {
              id: 'user-owner-1',
              name: ownerName.trim(),
              phone: cleanPhone,
              role: 'owner',
            },
          })
        );
        dispatch(
          showToast({
            message: 'Account created! Complete your shop details to finish registration.',
            type: 'success',
          })
        );
        navigate('/setup');
        return;
      } catch (err) {
        if (err.response?.data?.message) {
          dispatch(showToast({ message: err.response.data.message, type: 'error' }));
          return;
        }
        // Backend unreachable -> offline local fallback -> continue to setup wizard
        localStorage.removeItem('sd_token');
        await clearAllLocalData();
        const localShop = {
          ...DEFAULT_SHOP,
          id: 'shop-demo-1',
          name: shopName.trim(),
          phone: cleanPhone,
          gstin: cleanGstin,
          setupCompleted: false,
        };
        await db.shopProfile.put(localShop);
        dispatch(setShopProfile(localShop));
        dispatch(
          loginSuccess({
            user: {
              id: 'user-owner-local',
              name: ownerName.trim(),
              phone: cleanPhone,
              role: 'owner',
            },
          })
        );
        dispatch(
          showToast({
            message: 'Shop created locally! Complete your shop setup next.',
            type: 'success',
          })
        );
        navigate('/setup');
        return;
      }
    }

    // Login mode
    try {
      const { data } = await authApi.login({ phone: phone.trim(), password });
      localStorage.setItem('sd_token', data.token);
      await clearAllLocalData();
      const cloudShop = { ...DEFAULT_SHOP, ...data.shop, id: 'shop-demo-1' };
      await db.shopProfile.put(cloudShop);
      try {
        const [prodRes, billRes, custRes] = await Promise.all([
          productApi.list({ limit: 500 }),
          billApi.list(),
          customerApi.list(),
        ]);
        if (prodRes.data?.items?.length) {
          await db.products.clear();
          const mappedProds = prodRes.data.items.map((p) => ({ ...p, id: p.clientId || p._id }));
          await db.products.bulkPut(mappedProds);
        }
        if (billRes.data?.bills?.length) {
          const mappedBills = billRes.data.bills.map((b) => ({
            ...b,
            id: b._id,
            createdAt: b.clientCreatedAt || b.createdAt,
            syncStatus: 'synced',
          }));
          await db.bills.bulkPut(mappedBills);
        }
        if (custRes.data?.customers?.length) {
          const mappedCusts = custRes.data.customers.map((c) => ({ ...c, id: c._id }));
          await db.customers.bulkPut(mappedCusts);
        }
      } catch {
        // ignore hydrate error
      }
      dispatch(setShopProfile(cloudShop));
      dispatch(loginSuccess({ user: data.user }));
      dispatch(showToast({ message: `Signed in to ${cloudShop.name}`, type: 'success' }));
      const isOwner = (data.user?.role || 'owner') === 'owner';
      navigate(cloudShop.setupCompleted ? (isOwner ? '/dashboard' : '/pos') : '/setup');
    } catch (err) {
      if (err.response?.status === 401) {
        dispatch(showToast({ message: err.response.data?.message || 'Invalid credentials', type: 'error' }));
        return;
      }
      localStorage.removeItem('sd_token');
      finishAuth({
        id: 'user-owner-1',
        name: 'Rajesh Gupta',
        phone: phone.trim() || '9876543210',
        role: 'owner',
      });
    }
  }

  function quickDemoLogin(role) {
    localStorage.removeItem('sd_token');
    finishAuth({
      id: role === 'owner' ? 'user-owner-1' : 'user-cashier-1',
      name: role === 'owner' ? 'Rajesh Gupta (Owner)' : 'Amit Kumar (Cashier)',
      phone: role === 'owner' ? '9876543210' : '9811002233',
      role,
    });
  }

  return (
    <div className="min-h-screen flex flex-col justify-center bg-gradient-to-br from-slate-50 via-teal-50/40 to-slate-100 px-4 py-8 dark:from-slate-950 dark:via-slate-900 dark:to-slate-950">
      <div className="mx-auto w-full max-w-md">
        <div className="flex items-center justify-between mb-6">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-teal-600 text-white shadow-md">
              <Store className="h-6 w-6" />
            </div>
            <div>
              <h1 className="text-xl font-extrabold tracking-tight text-slate-900 dark:text-white">
                SmartDukaan POS
              </h1>
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                {lang === 'hi' ? 'तेज़ ऑफ़लाइन किराना बिलिंग' : 'Fast Offline-First Kirana Billing'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => dispatch(toggleLang())}
            className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 shadow-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            {lang === 'en' ? 'हिन्दी' : 'English'}
          </button>
        </div>

        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          className="rounded-3xl border border-slate-200/80 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900"
        >
          {/* Mode Tabs */}
          {mode !== 'forgot' && (
            <div className="grid grid-cols-2 gap-1.5 rounded-2xl bg-slate-100 p-1 mb-6 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => setMode('login')}
                className={`rounded-xl py-2 text-sm font-semibold transition ${
                  mode === 'login'
                    ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {lang === 'hi' ? 'लॉगिन' : 'Login'}
              </button>
              <button
                type="button"
                onClick={() => setMode('register')}
                className={`rounded-xl py-2 text-sm font-semibold transition ${
                  mode === 'register'
                    ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {lang === 'hi' ? 'नया रजिस्टर' : 'Register Shop'}
              </button>
            </div>
          )}

          {mode === 'forgot' ? (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="flex items-center gap-2 text-slate-900 dark:text-white font-bold text-lg">
                <KeyRound className="h-5 w-5 text-teal-600" />
                Reset Password
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Enter your registered mobile number to receive a password reset OTP.
              </p>
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                  Mobile Number
                </label>
                <div className="relative">
                  <Phone className="absolute left-3.5 top-3 h-4 w-4 text-slate-400" />
                  <input
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-10 pr-4 text-sm font-medium focus:border-teal-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                    placeholder="10-digit mobile number"
                  />
                </div>
              </div>
              {resetSent && (
                <div className="space-y-3">
                  {devOtpHint && (
                    <p className="rounded-xl bg-emerald-50 p-3 text-xs font-medium text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
                      Dev OTP: <strong className="font-mono">{devOtpHint}</strong> (valid 10 mins)
                    </p>
                  )}
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                      6-Digit OTP
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={6}
                      value={resetOtp}
                      onChange={(e) => setResetOtp(e.target.value)}
                      placeholder="123456"
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm font-mono focus:border-teal-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                      New Password (min 6 chars)
                    </label>
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="••••••••"
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm focus:border-teal-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                    />
                  </div>
                </div>
              )}
              <button
                type="submit"
                className="w-full rounded-xl bg-teal-600 py-3 text-sm font-bold text-white shadow-sm hover:bg-teal-700 transition"
              >
                {resetSent ? 'Verify OTP & Reset Password' : 'Send Reset OTP'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setResetSent(false);
                  setResetOtp('');
                  setDevOtpHint('');
                  setMode('login');
                }}
                className="w-full text-center text-xs font-semibold text-teal-600 hover:underline"
              >
                Back to Login
              </button>
            </form>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              {mode === 'register' && (
                <>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                      Owner Name
                    </label>
                    <div className="relative">
                      <User className="absolute left-3.5 top-3 h-4 w-4 text-slate-400" />
                      <input
                        type="text"
                        value={ownerName}
                        onChange={(e) => setOwnerName(e.target.value)}
                        placeholder="e.g. Rajesh Gupta"
                        className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-10 pr-4 text-sm focus:border-teal-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                      Shop / Kirana Name
                    </label>
                    <div className="relative">
                      <Store className="absolute left-3.5 top-3 h-4 w-4 text-slate-400" />
                      <input
                        type="text"
                        value={shopName}
                        onChange={(e) => setShopName(e.target.value)}
                        placeholder="e.g. Shri Ganesh Kirana"
                        className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-10 pr-4 text-sm focus:border-teal-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                      GSTIN (Optional — Unique per shop)
                    </label>
                    <input
                      type="text"
                      maxLength={15}
                      value={gstin}
                      onChange={(e) => setGstin(e.target.value.toUpperCase())}
                      placeholder="22AAAAA0000A1Z5"
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm uppercase font-mono focus:border-teal-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                    />
                  </div>
                </>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                  Mobile Number
                </label>
                <div className="relative">
                  <Phone className="absolute left-3.5 top-3 h-4 w-4 text-slate-400" />
                  <input
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="9876543210"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-10 pr-4 text-sm font-medium focus:border-teal-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Password / PIN
                  </label>
                  {mode === 'login' && (
                    <button
                      type="button"
                      onClick={() => setMode('forgot')}
                      className="text-xs font-semibold text-teal-600 hover:underline"
                    >
                      Forgot?
                    </button>
                  )}
                </div>
                <div className="relative">
                  <Lock className="absolute left-3.5 top-3 h-4 w-4 text-slate-400" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-10 pr-10 text-sm font-medium focus:border-teal-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-3 top-2.5 rounded-lg p-0.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                className="w-full flex items-center justify-center gap-2 rounded-xl bg-teal-600 py-3.5 text-sm font-bold text-white shadow-md hover:bg-teal-700 active:scale-[0.99] transition"
              >
                {mode === 'login' ? 'Sign In to POS' : 'Create Shop & Continue'}
                <ArrowRight className="h-4 w-4" />
              </button>
            </form>
          )}
        </motion.div>
      </div>
    </div>
  );
}
