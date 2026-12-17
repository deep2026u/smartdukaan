import { useEffect, useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ShoppingCart,
  Package,
  Boxes,
  ReceiptText,
  Settings,
  LayoutDashboard,
  BookOpen,
  Users,
  Wifi,
  WifiOff,
  RefreshCw,
  Sun,
  Moon,
  Languages,
  LogOut,
  Store,
  Menu,
  X,
  Bell,
  HelpCircle,
} from 'lucide-react';
import {
  toggleTheme,
  toggleLang,
  setIsSyncing,
  setPendingSyncCount,
  showToast,
} from '../store/uiSlice';
import { syncPendingBillsToServer, pullLatestFromCloud, db } from '../services/db';
import { setShopProfile, logout } from '../store/authSlice';
import { t } from '../utils/i18n';

export default function AppLayout() {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const { theme, lang, isOnline, pendingSyncCount, isSyncing } = useSelector((s) => s.ui);
  const { user, shop } = useSelector((s) => s.auth);

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [nowStr, setNowStr] = useState(() =>
    new Date().toLocaleString('en-IN', {
      weekday: 'long',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    })
  );

  useEffect(() => {
    const timer = setInterval(() => {
      setNowStr(
        new Date().toLocaleString('en-IN', {
          weekday: 'long',
          day: 'numeric',
          month: 'short',
          year: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        })
      );
    }, 30000);
    return () => clearInterval(timer);
  }, []);

  const isOwner = (user?.role || 'owner') === 'owner';
  const perms = user?.permissions || {};

  const navItems = [
    ...(isOwner || perms.canViewReports
      ? [{ to: '/dashboard', label: lang === 'hi' ? 'डैशबोर्ड' : 'Dashboard', icon: LayoutDashboard }]
      : []),
    { to: '/pos', label: t(lang, 'pos'), icon: ShoppingCart },
    ...(isOwner || perms.canManageProducts
      ? [
          { to: '/products', label: t(lang, 'products'), icon: Package },
          { to: '/inventory', label: lang === 'hi' ? 'स्टॉक व सप्लायर' : 'Stock & Suppliers', icon: Boxes },
        ]
      : []),
    ...(isOwner || perms.canManageUdhaar
      ? [{ to: '/customers', label: lang === 'hi' ? 'उधार खाता' : 'Udhaar', icon: BookOpen }]
      : []),
    { to: '/bills', label: t(lang, 'bills'), icon: ReceiptText, badge: pendingSyncCount },
    ...(isOwner ? [{ to: '/staff', label: lang === 'hi' ? 'स्टाफ' : 'Staff', icon: Users }] : []),
    ...(isOwner ? [{ to: '/settings', label: t(lang, 'settings'), icon: Settings }] : []),
  ];

  async function handleManualSync() {
    if (!isOnline) {
      dispatch(
        showToast({
          message:
            lang === 'hi'
              ? 'इंटरनेट उपलब्ध नहीं है'
              : 'You are offline. Bills will sync automatically when online.',
          type: 'info',
        })
      );
      return;
    }
    dispatch(setIsSyncing(true));
    try {
      const res = await syncPendingBillsToServer();
      const pullRes = await pullLatestFromCloud();
      if (pullRes?.shop) {
        dispatch(setShopProfile({ ...shop, ...pullRes.shop, id: 'shop-demo-1' }));
      }
      const remaining = await db.bills.where('syncStatus').equals('pending').count();
      dispatch(setPendingSyncCount(remaining));
      dispatch(
        showToast({
          message:
            res.syncedCount > 0
              ? `Synced ${res.syncedCount} bill(s) & refreshed cloud data`
              : pullRes?.pulled
                ? 'Cloud data refreshed (2-way sync complete)'
                : lang === 'hi'
                  ? 'सभी बिल पहले से सिंक हैं'
                  : 'All bills are already synced',
          type: 'success',
        })
      );
    } finally {
      dispatch(setIsSyncing(false));
    }
  }

  function handleLogout() {
    dispatch(logout());
    navigate('/login');
  }

  function renderSidebarBody(isCollapsed = false, onNavigate = undefined) {
    return (
      <div className="flex h-full flex-col bg-[#063b36] text-white select-none">
        {/* Brand Logo */}
        <div
          className={`flex items-center gap-3 px-4 h-16 border-b border-white/10 ${isCollapsed ? 'justify-center' : ''
            }`}
        >
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500 text-white shadow-sm shrink-0">
            <Store className="h-5 w-5" />
          </div>
          {!isCollapsed && (
            <div className="min-w-0">
              <h1 className="text-base font-extrabold tracking-tight text-white truncate">
                {t(lang, 'appName')}
              </h1>
              <p className="text-[11px] text-emerald-200/80 truncate">
                {shop?.name || 'SmartDukaan POS'}
              </p>
            </div>
          )}
        </div>

        {/* Nav Links */}
        <nav className="flex-1 px-3 py-4 space-y-1.5 overflow-y-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                onClick={onNavigate}
                title={isCollapsed ? item.label : undefined}
                className={({ isActive }) =>
                  `flex items-center justify-between rounded-xl px-3.5 py-2.5 text-sm font-semibold transition ${isCollapsed ? 'justify-center px-2' : ''
                  } ${isActive
                    ? 'bg-[#10b981] text-white shadow-md shadow-emerald-950/30'
                    : 'text-emerald-100/80 hover:bg-white/10 hover:text-white'
                  }`
                }
              >
                <span className="flex items-center gap-3">
                  <Icon className="h-5 w-5 shrink-0" />
                  {!isCollapsed && <span>{item.label}</span>}
                </span>
                {!isCollapsed && item.badge > 0 && (
                  <span className="rounded-full bg-amber-400 px-2 py-0.5 text-[10px] font-extrabold text-slate-900">
                    {item.badge}
                  </span>
                )}
              </NavLink>
            );
          })}
        </nav>

        {/* Bottom Support / Sync Card + Logout */}
        <div className="p-3 space-y-2.5 border-t border-white/10">
          {!isCollapsed && (
            <div className="rounded-2xl bg-white/10 p-3.5 space-y-2.5">
              <div className="flex items-start gap-2">
                <HelpCircle className="h-4 w-4 text-emerald-300 shrink-0 mt-0.5" />
                <div>
                  <p className="text-xs font-bold text-white">
                    {isOnline ? 'Cloud Sync Ready' : 'Offline Mode Active'}
                  </p>
                  <p className="text-[11px] text-emerald-100/75 leading-snug mt-0.5">
                    {pendingSyncCount > 0
                      ? `${pendingSyncCount} bill(s) waiting to sync.`
                      : 'All bills & stock are up to date.'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleManualSync}
                className="w-full flex items-center justify-center gap-1.5 rounded-xl bg-[#10b981] py-2 text-xs font-bold text-white hover:bg-emerald-400 transition"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
                {pendingSyncCount > 0 ? `Sync (${pendingSyncCount})` : 'Sync Now'}
              </button>
              <a
                href={`https://wa.me/919876543210?text=${encodeURIComponent(
                  `Hi SmartDukaan Support, need help with shop: ${shop?.name || 'My Store'}`
                )}`}
                target="_blank"
                rel="noreferrer"
                className="block w-full text-center text-[11px] font-semibold text-emerald-200 hover:text-white pt-0.5"
              >
                WhatsApp Support →
              </a>
            </div>
          )}

          <button
            type="button"
            onClick={handleLogout}
            className={`w-full flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold text-rose-200 hover:bg-rose-500/20 hover:text-white transition ${isCollapsed ? 'justify-center' : 'justify-center'
              }`}
          >
            <LogOut className="h-4 w-4 shrink-0" />
            {!isCollapsed && <span>{t(lang, 'logout')}</span>}
          </button>
        </div>
      </div>
    );
  }

  const sidebarWidthClass = sidebarCollapsed ? 'md:w-20' : 'md:w-60';
  const contentPadClass = sidebarCollapsed ? 'md:pl-20' : 'md:pl-60';

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* Desktop Fixed Dark-Emerald Sidebar */}
      <aside
        className={`hidden md:block md:fixed md:inset-y-0 z-30 transition-all duration-200 ${sidebarWidthClass}`}
      >
        {renderSidebarBody(sidebarCollapsed)}
      </aside>

      {/* Mobile Slide-Over Drawer */}
      <AnimatePresence>
        {mobileDrawerOpen && (
          <div className="md:hidden fixed inset-0 z-50 flex">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setMobileDrawerOpen(false)}
              className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs"
            />
            <motion.div
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ type: 'spring', damping: 28, stiffness: 320 }}
              className="relative w-64 max-w-[80vw] h-full z-10 shadow-2xl"
            >
              <button
                type="button"
                onClick={() => setMobileDrawerOpen(false)}
                className="absolute top-4 right-3 z-20 rounded-lg p-1.5 text-emerald-100 hover:bg-white/10"
              >
                <X className="h-5 w-5" />
              </button>
              {renderSidebarBody(false, () => setMobileDrawerOpen(false))}
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Main Content Wrapper */}
      <div className={`flex-1 flex flex-col min-w-0 transition-all duration-200 ${contentPadClass}`}>
        {/* Top Deep-Emerald Header Bar (Desktop + Mobile) */}
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between bg-[#063b36] px-3 sm:px-6 text-white shadow-sm border-b border-white/10">
          <div className="flex items-center gap-3 min-w-0">
            {/* Desktop Collapse Toggle */}
            <button
              type="button"
              onClick={() => setSidebarCollapsed((c) => !c)}
              className="hidden md:flex h-9 w-9 items-center justify-center rounded-xl text-emerald-100 hover:bg-white/10 transition"
              title="Toggle sidebar"
            >
              <Menu className="h-5 w-5" />
            </button>

            {/* Mobile Drawer Toggle */}
            <button
              type="button"
              onClick={() => setMobileDrawerOpen(true)}
              className="md:hidden flex h-9 w-9 items-center justify-center rounded-xl text-emerald-100 hover:bg-white/10 transition"
              title="Open menu"
            >
              <Menu className="h-5 w-5" />
            </button>

            <div className="min-w-0">
              <p className="text-sm sm:text-base font-bold text-white truncate">
                Welcome back, {user?.name?.split(' ')[0] || 'Owner'}!
              </p>
              <p className="text-[11px] text-emerald-200/80 truncate md:hidden">
                {shop?.name || 'SmartDukaan'} •{' '}
                {(user?.role || 'owner') === 'owner'
                  ? 'Owner'
                  : `Counter ${user?.assignedCounter || 'C1'}`}
              </p>
            </div>
          </div>

          {/* Center Date & Time (Desktop) */}
          <div className="hidden lg:flex items-center gap-3 text-xs font-medium text-emerald-100/85">
            <span>{nowStr}</span>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-1 text-[11px] font-semibold">
              {isOnline ? (
                <Wifi className="h-3.5 w-3.5 text-emerald-400" />
              ) : (
                <WifiOff className="h-3.5 w-3.5 text-amber-400" />
              )}
              {isOnline ? t(lang, 'online') : t(lang, 'offline')}
            </span>
          </div>

          {/* Right Controls & User Profile */}
          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => dispatch(toggleLang())}
              className="flex items-center gap-1 rounded-xl bg-white/10 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-white/20 transition"
              title="Switch language"
            >
              <Languages className="h-3.5 w-3.5 text-emerald-300" />
              <span className="hidden sm:inline">{lang === 'en' ? 'हिन्दी' : 'EN'}</span>
            </button>

            <button
              type="button"
              onClick={() => dispatch(toggleTheme())}
              className="flex h-8 w-8 items-center justify-center rounded-xl bg-white/10 text-white hover:bg-white/20 transition"
              title="Toggle theme"
            >
              {theme === 'dark' ? (
                <Sun className="h-4 w-4 text-amber-300" />
              ) : (
                <Moon className="h-4 w-4 text-emerald-200" />
              )}
            </button>

            <button
              type="button"
              onClick={handleManualSync}
              className="relative flex h-8 w-8 items-center justify-center rounded-xl bg-white/10 text-white hover:bg-white/20 transition"
              title="Sync notifications"
            >
              <Bell className="h-4 w-4 text-emerald-100" />
              {pendingSyncCount > 0 && (
                <span className="absolute -top-1 -right-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-rose-500 px-1 text-[9px] font-bold text-white">
                  {pendingSyncCount}
                </span>
              )}
            </button>

            <div className="hidden sm:flex items-center gap-2.5 pl-2 border-l border-white/15">
              <div className="flex h-8 w-8 items-center justify-center rounded-full bg-amber-400 text-xs font-extrabold text-slate-900">
                {(user?.name || 'R').charAt(0).toUpperCase()}
              </div>
              <div className="hidden xl:block leading-tight">
                <p className="text-xs font-bold text-white truncate max-w-[120px]">
                  {user?.name || 'Owner'}
                </p>
                <p className="text-[10px] text-emerald-200/80 capitalize">
                  {(user?.role || 'owner') === 'owner'
                    ? 'Owner'
                    : `Cashier • ${user?.assignedCounter || 'C1'}`}
                </p>
              </div>
            </div>
          </div>
        </header>

        {/* Main Page Outlet */}
        <main className="flex-1 pb-20 md:pb-4">
          <Outlet />
        </main>

        {/* Mobile Bottom Navigation */}
        <nav className="md:hidden fixed bottom-0 inset-x-0 z-30 flex items-center justify-around border-t border-slate-200 bg-white/95 py-1.5 backdrop-blur-md dark:border-slate-800 dark:bg-slate-900/95">
          {navItems.slice(0, 5).map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) =>
                  `relative flex flex-col items-center gap-0.5 rounded-xl px-2.5 py-1.5 text-[10px] font-bold transition ${isActive
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-slate-500 dark:text-slate-400'
                  }`
                }
              >
                <Icon className="h-5 w-5" />
                <span>{item.label}</span>
                {item.badge > 0 && (
                  <span className="absolute top-1 right-1.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-amber-500 px-1 text-[9px] font-bold text-white">
                    {item.badge}
                  </span>
                )}
              </NavLink>
            );
          })}
        </nav>
      </div>
    </div>
  );
}
