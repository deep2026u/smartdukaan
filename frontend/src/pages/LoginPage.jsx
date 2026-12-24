import { useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Store, Phone, Lock, User, ArrowRight, KeyRound, Eye, EyeOff } from 'lucide-react';
import { loginSuccess, setShopProfile } from '../store/authSlice';
import { showToast, toggleLang } from '../store/uiSlice';
import { DEFAULT_SHOP, SHOP_ROW_ID, db, prepareDeviceForShop, pullLatestFromCloud } from '../services/db';
import { authApi } from '../services/api';
import SupportContact from '../components/common/SupportContact';
import { tr } from '../utils/i18n';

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
  const [sentTo, setSentTo] = useState('');
  const [resetOtp, setResetOtp] = useState('');
  const [devOtpHint, setDevOtpHint] = useState('');
  const [newPassword, setNewPassword] = useState('');

  const [busy, setBusy] = useState(false);

  /** Asked only when another shop's unsynced work on this device would be lost. */
  function confirmDiscard(count, otherShop) {
    return window.confirm(
      tr('This device has {0} bills or changes of "{1}" that are not uploaded yet. Sign in to that shop first to save them.\n\nPress OK only if you want to DELETE them and continue.', count, otherShop)
    );
  }

  async function handleSubmit(e) {
    e.preventDefault();
    if (busy) return; // a double tap must not register twice
    setBusy(true);
    try {
      await submit();
    } finally {
      setBusy(false);
    }
  }

  async function sendCode() {
    try {
      const { data } = await authApi.forgotPassword({ phone });
      const to = (data.sentTo || []).join(', ');
      setResetSent(true);
      setSentTo(to);
      setDevOtpHint(data.devOtp || '');
      dispatch(showToast({ message: to ? tr('Code sent to {0}', to) : tr('OTP sent'), type: 'success' }));
    } catch (err) {
      dispatch(
        showToast({ message: tr(err.response?.data?.message || 'Could not send the OTP'), type: 'error' })
      );
    }
  }

  async function sendAgain() {
    if (busy) return;
    setBusy(true);
    await sendCode();
    setBusy(false);
  }

  async function submit() {
    if (mode === 'forgot') {
      if (!resetSent) return sendCode();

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
        dispatch(showToast({ message: tr(data?.message || 'Password changed'), type: 'success' }));
      } catch (err) {
        dispatch(
          showToast({
            message: tr(err.response?.data?.message || 'Wrong OTP or password'),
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
        dispatch(showToast({ message: tr('Fill in all boxes marked *'), type: 'error' }));
        return;
      }
      if (!/^\d{10}$/.test(cleanPhone)) {
        dispatch(showToast({ message: tr('Enter a valid 10-digit mobile number'), type: 'error' }));
        return;
      }
      if (password.length < 6) {
        dispatch(showToast({ message: tr('Password must be at least 6 characters'), type: 'error' }));
        return;
      }
      if (
        cleanGstin &&
        !/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/.test(cleanGstin)
      ) {
        dispatch(showToast({ message: tr('The GSTIN is not correct. It has 15 characters.'), type: 'error' }));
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
        if (data?.pendingApproval) {
          setMode('login');
          setPassword('');
          dispatch(showToast({ message: data.message, type: 'success' }));
          return;
        }
        if (!(await prepareDeviceForShop(data.shop.businessId, confirmDiscard))) {
          setMode('login');
          dispatch(showToast({ message: tr('Shop created. Sign in when this device is free.'), type: 'info' }));
          return;
        }
        localStorage.setItem('sd_token', data.token);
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
            message: tr('Account created. Now fill in your shop details.'),
            type: 'success',
          })
        );
        navigate('/setup');
        return;
      } catch (err) {
        // A shop has to exist on the server, otherwise nobody could ever sign in to it again
        dispatch(
          showToast({
            message:
              err.response?.data?.message ||
              tr('Could not connect. A new shop needs the internet.'),
            type: 'error',
          })
        );
        return;
      }
    }

    // Login mode
    try {
      const { data } = await authApi.login({ phone: phone.trim(), password });
      if (!(await prepareDeviceForShop(data.shop?.businessId, confirmDiscard))) return;
      localStorage.setItem('sd_token', data.token);
      const cloudShop = { ...DEFAULT_SHOP, ...data.shop, id: SHOP_ROW_ID };
      await db.shopProfile.put(cloudShop);
      // Load the shop's data, but let a slow connection finish it in the background
      await Promise.race([
        pullLatestFromCloud().catch(() => {}),
        new Promise((resolve) => setTimeout(resolve, 10000)),
      ]);
      dispatch(setShopProfile((await db.shopProfile.get(SHOP_ROW_ID)) || cloudShop));
      dispatch(loginSuccess({ user: data.user }));
      dispatch(showToast({ message: tr('Signed in to {0}', cloudShop.name), type: 'success' }));
      const isOwner = (data.user?.role || 'owner') === 'owner';
      if (!isOwner) navigate('/pos'); // only the owner can complete shop setup
      else navigate(cloudShop.setupCompleted ? '/dashboard' : '/setup');
    } catch (err) {
      const msg =
        err.response?.data?.message ||
        tr('Could not connect. Check your internet.');
      dispatch(showToast({ message: msg, type: 'error' }));
    }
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
                {tr('SmartDukaan')}
              </h1>
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                {tr('Easy billing for your shop, even without internet')}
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
                {tr('Sign In')}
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
                {tr('New Shop')}
              </button>
            </div>
          )}

          {mode === 'forgot' ? (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="flex items-center gap-2 text-slate-900 dark:text-white font-bold text-lg">
                <KeyRound className="h-5 w-5 text-teal-600" />
                {tr('New password')}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {tr('Enter the mobile number you sign in with.')}
              </p>
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                  {tr('Mobile Number')}
                </label>
                <div className="relative">
                  <Phone className="absolute left-3.5 top-3 h-4 w-4 text-slate-400" />
                  <input
                    type="tel"
                    value={phone}
                    disabled={resetSent}
                    onChange={(e) => setPhone(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-10 pr-4 text-sm font-medium focus:border-teal-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                    placeholder={tr('10-digit mobile number')}
                  />
                </div>
              </div>
              {resetSent && (
                <div className="space-y-3">
                  {sentTo && (
                    <p className="rounded-xl bg-emerald-50 p-3 text-xs font-medium text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
                      {tr('Code sent to {0}', sentTo)} {tr('(works for 10 minutes)')}
                      <br />
                      {tr('Not there? Look in the spam folder too.')}
                    </p>
                  )}
                  {devOtpHint && (
                    <p className="rounded-xl bg-emerald-50 p-3 text-xs font-medium text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
                      {tr('Dev OTP:')}{' '}<strong className="font-mono">{devOtpHint}</strong>{' '}{tr('(works for 10 minutes)')}
                    </p>
                  )}
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                      {tr('6-Digit OTP')}
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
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
                      {tr('New password (6 letters or more)')}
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
                disabled={busy}
                className="w-full rounded-xl bg-teal-600 py-3 text-sm font-bold text-white shadow-sm hover:bg-teal-700 transition"
              >
                {busy ? tr('Please wait...') : resetSent ? tr('Save new password') : tr('Send OTP')}
              </button>
              {resetSent && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={sendAgain}
                  className="w-full text-center text-xs font-semibold text-teal-600 hover:underline disabled:opacity-60"
                >
                  {tr('Send a new code')}
                </button>
              )}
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
                {tr('Back to Login')}
              </button>
            </form>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              {mode === 'register' && (
                <>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                      {tr('Owner Name')}
                    </label>
                    <div className="relative">
                      <User className="absolute left-3.5 top-3 h-4 w-4 text-slate-400" />
                      <input
                        type="text"
                        value={ownerName}
                        onChange={(e) => setOwnerName(e.target.value)}
                        placeholder={tr('e.g. Rajesh Gupta')}
                        className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-10 pr-4 text-sm focus:border-teal-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                      {tr('Shop Name')}
                    </label>
                    <div className="relative">
                      <Store className="absolute left-3.5 top-3 h-4 w-4 text-slate-400" />
                      <input
                        type="text"
                        value={shopName}
                        onChange={(e) => setShopName(e.target.value)}
                        placeholder={tr('e.g. Shri Ganesh Kirana')}
                        className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-10 pr-4 text-sm focus:border-teal-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                      {tr('GSTIN (Optional)')}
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
                  {tr('Mobile Number')}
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
                    {tr('Password')}
                  </label>
                  {mode === 'login' && (
                    <button
                      type="button"
                      onClick={() => setMode('forgot')}
                      className="text-xs font-semibold text-teal-600 hover:underline"
                    >
                      {tr('Forgot password?')}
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
                    aria-label={showPassword ? tr('Hide password') : tr('Show password')}
                    className="absolute right-3 top-2.5 rounded-lg p-0.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={busy}
                className="w-full flex items-center justify-center gap-2 rounded-xl bg-teal-600 py-3.5 text-sm font-bold text-white shadow-md hover:bg-teal-700 active:scale-[0.99] transition disabled:opacity-60"
              >
                {busy ? tr('Please wait...') : mode === 'login' ? tr('Sign In') : tr('Create Shop')}
                <ArrowRight className="h-4 w-4" />
              </button>
            </form>
          )}
        </motion.div>
        <div className="mt-4">
          <SupportContact />
        </div>
      </div>
    </div>
  );
}
