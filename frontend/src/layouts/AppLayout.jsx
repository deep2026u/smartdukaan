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

  const navGroups = [
    {
      title: lang === 'hi' ? 'ऑपरेशंस' : 'Operations',
      items: [
        ...(isOwner || perms.canViewReports
          ? [{ to: '/dashboard', label: lang === 'hi' ? 'डैशबोर्ड' : 'Dashboard', icon: LayoutDashboard }]
          : []),
        { to: '/pos', label: t(lang, 'pos'), icon: ShoppingCart },
      ],
    },
    {
      title: lang === 'hi' ? 'स्टॉक व खाता' : 'Inventory & Khata',
      items: [
        ...(isOwner || perms.canManageProducts
          ? [
            { to: '/products', label: t(lang, 'products'), icon: Package },
            { to: '/inventory', label: lang === 'hi' ? 'स्टॉक व सप्लायर' : 'Stock & Suppliers', icon: Boxes },
          ]
          : []),
        ...(isOwner || perms.canManageUdhaar
          ? [{ to: '/customers', label: lang === 'hi' ? 'उधार खाता' : 'Udhaar', icon: BookOpen }]
          : []),
      ],
    },
    {
      title: lang === 'hi' ? 'बिल व एडमिन' : 'Records & Admin',
      items: [
        { to: '/bills', label: t(lang, 'bills'), icon: ReceiptText, badge: pendingSyncCount },
        ...(isOwner ? [{ to: '/staff', label: lang === 'hi' ? 'स्टाफ' : 'Staff', icon: Users }] : []),
        ...(isOwner ? [{ to: '/settings', label: t(lang, 'settings'), icon: Settings }] : []),
      ],
    },
  ].filter((g) => g.items.length > 0);

  const navItems = navGroups.flatMap((g) => g.items);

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
        <div className="flex h-full flex-col bg-gradient-to-b from-[#063b36] via-[#053430] to-[#042824] text-white select-none border-r border-white/10">
          {/* Brand Logo */}
          <div
            className={`flex items-center gap-3 px-4 h-16 border-b border-white/10 shrink-0 ${isCollapsed ? 'justify-center px-2' : ''
              }`}
          >
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-400 to-teal-600 text-white shadow-md shadow-emerald-950/40 ring-1 ring-white/20 shrink-0">
                <Store className="h-5 w-5" />
              </div>
              {!isCollapsed && (
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <h1 className="text-sm font-extrabold tracking-tight text-white truncate">
                          {t(lang, 'appName')}
                        </h1>
                        <span className="rounded bg-emerald-400/20 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-emerald-200">
                          POS
                        </span>
                      </div>
                      <p className="text-[11px] text-emerald-200/75 truncate">
                        {shop?.name || 'SmartDukaan Store'}
                      </p>
                    </div>
          )}
                </div>

                {/* Grouped Nav Links */}
                <nav className="flex-1 min-h-0 px-3 py-4 space-y-5 overflow-y-auto">
                  {navGroups.map((group) => (
                    <div key={group.title} className="space-y-1">
                      {!isCollapsed && (
                        <p className="px-3 pb-1 text-[10px] font-bold uppercase tracking-widest text-emerald-200/45">
                          {group.title}
                        </p>
                      )}
                      <div className="space-y-1">
                        {group.items.map((item) => {
                          const Icon = item.icon;
                          return (
                            <NavLink
                              key={item.to}
                              to={item.to}
                              onClick={onNavigate}
                              title={isCollapsed ? item.label : undefined}
                              className={({ isActive }) =>
                                `group relative flex items-center justify-between rounded-xl px-3 py-2.5 text-[13px] font-semibold transition-all duration-150 cursor-pointer ${isCollapsed ? 'justify-center px-2' : ''
                                } ${isActive
                                  ? 'bg-emerald-500 text-white shadow-lg shadow-emerald-950/40 ring-1 ring-white/15'
                                  : 'text-emerald-100/80 hover:bg-white/8 hover:text-white'
                                }`
                              }
                            >
                              {({ isActive }) => (
                                <>
                                  {isActive && !isCollapsed && (
                                    <span className="absolute left-0 top-2 bottom-2 w-1 rounded-r-full bg-white" />
                                  )}
                                  <span className="flex items-center gap-3 min-w-0">
                                    <Icon
                                      className={`h-[18px] w-[18px] shrink-0 transition-transform duration-150 ${isActive ? 'text-white' : 'text-emerald-300/80 group-hover:text-white'
                                        }`}
                                    />
                                    {!isCollapsed && <span className="truncate">{item.label}</span>}
                                  </span>
                                  {!isCollapsed && item.badge > 0 && (
                                    <span className="rounded-full bg-amber-400 px-2 py-0.5 text-[10px] font-extrabold text-slate-900 shrink-0 shadow-xs">
                                      {item.badge}
                                    </span>
                                  )}
                                </>
                              )}
                            </NavLink>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </nav>

                {/* Bottom Store Profile & Logout */}
                  <div className="p-3 space-y-2 border-t border-white/10 bg-black/10 shrink-0">
                    {!isCollapsed && (
                          <div className="flex items-center gap-2.5 rounded-xl bg-white/8 px-3 py-2.5 ring-1 ring-white/10">
                            <div className="flex h-8 w-8 items-center justify-center rounded-full bg-gradient-to-br from-amber-300 to-amber-500 text-xs font-extrabold text-slate-900 shrink-0 shadow-xs">
                              {(user?.name || 'O')[0].toUpperCase()}
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="text-xs font-bold text-white truncate">
                                {user?.name || 'Shop Owner'}
                              </p>
                              <div className="flex items-center gap-1.5 mt-0.5">
                                <span
                                  className={`h-1.5 w-1.5 rounded-full ${isOnline ? 'bg-emerald-400' : 'bg-amber-400'
                                    }`}
                                />
                                <p className="text-[10px] text-emerald-200/80 truncate">
                                  {isOwner ? 'Owner' : `Counter ${user?.assignedCounter || 'C1'}`} •{' '}
                                  {isOnline ? 'Online' : 'Offline'}
                                </p>
                              </div>
                            </div>
                          </div>
          )}
                          <button
                            type="button"
                            onClick={handleLogout}
                            title={isCollapsed ? t(lang, 'logout') : undefined}
                            className="w-full flex items-center justify-center gap-2 rounded-xl bg-white/5 px-3 py-2.5 text-xs font-semibold text-rose-200 hover:bg-rose-500/20 hover:text-white transition cursor-pointer"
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
                          <div className="hidden lg:flex items-center gap-2.5 text-xs font-medium text-emerald-100/85">
                            <span>{nowStr}</span>
                            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-1 text-[11px] font-semibold">
                              {isOnline ? (
                                <Wifi className="h-3.5 w-3.5 text-emerald-400" />
                              ) : (
                                <WifiOff className="h-3.5 w-3.5 text-amber-400" />
                              )}
                              {isOnline ? t(lang, 'online') : t(lang, 'offline')}
                            </span>
                            <button
                              type="button"
                              onClick={handleManualSync}
                              title="Sync bills & refresh cloud data"
                              className="inline-flex items-center gap-1 rounded-full bg-white/10 px-2.5 py-1 text-[11px] font-semibold text-emerald-100 hover:bg-white/20 transition"
                            >
                              <RefreshCw className={`h-3 w-3 ${isSyncing ? 'animate-spin' : ''}`} />
                              {pendingSyncCount > 0 ? `Sync (${pendingSyncCount})` : 'Sync'}
                            </button>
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
