import { useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import { AnimatePresence, motion } from 'framer-motion';
import {
  BookOpen,
  Boxes,
  CircleHelp,
  IndianRupee,
  Languages,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Package,
  ReceiptText,
  RefreshCw,
  Settings,
  ShoppingCart,
  Store,
  Sun,
  UserCog,
  Users,
  Wallet,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import {
  toggleTheme,
  toggleLang,
  setIsSyncing,
  setPendingSyncCount,
  showToast,
} from '../store/uiSlice';
import { countPending, pullLatestFromCloud, syncPendingBillsToServer } from '../services/db';
import { setShopProfile, logout } from '../store/authSlice';
import { tr } from '../utils/i18n';
import HelpModal from '../components/common/HelpModal';
import PlanBanner from '../components/common/PlanBanner';
import { useShopUpdates } from '../services/shopUpdates';

export default function AppLayout() {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const { theme, lang, isOnline, pendingSyncCount, isSyncing } = useSelector((s) => s.ui);
  const { user, shop } = useSelector((s) => s.auth);

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [help, setHelp] = useState(null); // { messages } while open
  const isOwner = (user?.role || 'owner') === 'owner';
  const perms = user?.permissions || {};
  const { inbox, unread, markSeen, loadInbox } = useShopUpdates({ shop, isOwner, isOnline });

  const can = (key) => isOwner || Boolean(perms[key]);
  const link = {
    home: { to: '/dashboard', label: tr('Dashboard'), icon: LayoutDashboard, show: can('canViewReports') },
    bill: { to: '/pos', label: tr('New Bill'), icon: ShoppingCart, show: true },
    bills: { to: '/bills', label: tr('Bills'), icon: ReceiptText, badge: pendingSyncCount, show: true },
    udhaar: { to: '/customers', label: tr('Udhaar'), icon: BookOpen, show: can('canManageUdhaar') },
    customers: { to: '/all-customers', label: tr('Customers'), icon: Users, show: can('canManageUdhaar') },
    products: { to: '/products', label: tr('Products'), icon: Package, show: can('canManageProducts') },
    stock: { to: '/inventory', label: tr('Stock'), icon: Boxes, show: can('canManageProducts') },
    expenses: { to: '/expenses', label: tr('Cash & Expenses'), icon: Wallet, show: isOwner },
    staff: { to: '/staff', label: tr('Staff'), icon: UserCog, show: isOwner },
    salary: { to: '/salary', label: tr('Staff Salary'), icon: IndianRupee, show: isOwner },
    settings: { to: '/settings', label: tr('Settings'), icon: Settings, show: isOwner },
  };
  const navGroups = [
    { title: tr('Every day'), items: [link.home, link.bill, link.bills, link.udhaar] },
    { title: tr('Shop'), items: [link.products, link.stock, link.customers, link.expenses] },
    { title: tr('Manage'), items: [link.staff, link.salary, link.settings] },
  ]
    .map((g) => ({ ...g, items: g.items.filter((i) => i.show) }))
    .filter((g) => g.items.length > 0);
  const bottomItems = [link.home, link.bill, link.udhaar, link.bills].filter((i) => i.show);

  async function handleManualSync() {
    if (!isOnline) {
      dispatch(showToast({ message: tr('No internet. Your bills are safe and will be sent when it is back.'), type: 'info' }));
      return;
    }
    dispatch(setIsSyncing(true));
    try {
      const res = await syncPendingBillsToServer();
      const pullRes = await pullLatestFromCloud();
      if (pullRes?.shop) {
        dispatch(setShopProfile(pullRes.shop));
      }
      if (res.failed.length > 0) {
        dispatch(
          showToast({
            message: tr('{0} not uploaded: {1}', res.failed.length, res.failed[0].message || tr('please check Bills')),
            type: 'error',
          })
        );
        return;
      }
      dispatch(
        showToast({
          message:
            res.syncedCount > 0
              ? tr('{0} bill(s) uploaded', res.syncedCount)
              : pullRes?.pulled
                ? tr('Everything is up to date')
                : tr('All bills are already uploaded'),
          type: 'success',
        })
      );
    } catch {
      dispatch(
        showToast({
          message: tr('Could not connect. Your data is safe on this device and will be sent later.'),
          type: 'error',
        })
      );
    } finally {
      dispatch(setPendingSyncCount(await countPending()));
      dispatch(setIsSyncing(false));
    }
  }

  function handleLogout() {
    dispatch(logout());
    navigate('/login');
  }

  function renderSidebarBody(isCollapsed = false, onNavigate = undefined) {
    return (
        <div className="flex h-full flex-col bg-gradient-to-b from-[#064E43] via-[#05443A] to-[#04362E] text-white select-none border-r border-white/10">
          {/* Brand Logo */}
          <div
            className={`flex items-center gap-3 px-4 h-16 border-b border-white/10 shrink-0 ${isCollapsed ? 'justify-center px-2' : ''
              }`}
          >
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-[#0D9F83] to-teal-600 text-white shadow-md shadow-emerald-950/40 ring-1 ring-white/20 shrink-0">
                <Store className="h-5 w-5" />
              </div>
              {!isCollapsed && (
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <h1 className="text-sm font-extrabold tracking-tight text-white truncate">
                          {tr('SmartDukaan')}
                        </h1>
                        <span className="rounded-full border border-emerald-400/40 bg-emerald-400/15 px-1.5 py-0.5 text-xs font-bold tracking-wider text-emerald-200">
                          {isOwner ? tr('Owner') : tr('Staff')}
                        </span>
                      </div>
                      <p className="text-xs text-emerald-200/75 truncate">
                        {shop?.name || tr('SmartDukaan Store')}
                      </p>
                    </div>
          )}
                </div>

                {/* Grouped Nav Links */}
                <nav className="flex-1 min-h-0 px-3 py-4 space-y-5 overflow-y-auto">
                  {navGroups.map((group) => (
                    <div key={group.title} className="space-y-1">
                      {!isCollapsed && (
                        <p className="px-3 pb-1 text-xs font-bold uppercase tracking-widest text-emerald-200/45">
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
                                  ? 'bg-[#0D9F83] text-white shadow-lg shadow-emerald-950/40 ring-1 ring-white/15'
                                  : 'text-emerald-100/80 hover:bg-white/8 hover:text-white'
                                }`
                              }
                            >
                              {({ isActive }) => (
                                <>
                                  <span className="flex items-center gap-3 min-w-0">
                                    <Icon
                                      className={`h-[18px] w-[18px] shrink-0 transition-transform duration-150 ${isActive ? 'text-white' : 'text-emerald-300/80 group-hover:text-white'
                                        }`}
                                    />
                                    {!isCollapsed && <span className="truncate">{item.label}</span>}
                                  </span>
                                  {!isCollapsed && item.badge > 0 && (
                                    <span className="rounded-full bg-amber-400 px-2 py-0.5 text-xs font-extrabold text-slate-900 shrink-0 shadow-xs">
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

                {/* Phones have no room for these in the header */}
                {onNavigate && (
                  <div className="border-t border-white/10 p-3 space-y-1 text-[13px] font-semibold text-emerald-100/90">
                    <button
                      type="button"
                      onClick={() => dispatch(toggleTheme())}
                      className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 hover:bg-white/10"
                    >
                      {theme === 'dark' ? <Sun className="h-[18px] w-[18px]" /> : <Moon className="h-[18px] w-[18px]" />}
                      {theme === 'dark' ? tr('Light screen') : tr('Dark screen')}
                    </button>
                    <button
                      type="button"
                      onClick={handleLogout}
                      className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-rose-200 hover:bg-white/10"
                    >
                      <LogOut className="h-[18px] w-[18px]" />
                      {tr('Logout')}
                    </button>
                  </div>
                )}
                      </div>
                    );
  }

                    const sidebarWidthClass = sidebarCollapsed ? 'md:w-20' : 'md:w-60';
                    const contentPadClass = sidebarCollapsed ? 'md:pl-20' : 'md:pl-60';

                    return (
                    <div className="flex min-h-screen bg-[#F7F9FA] text-slate-900 dark:bg-slate-950 dark:text-slate-100">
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
                        <header className="sticky top-0 z-20 flex h-16 items-center justify-between bg-[#064E43] px-3 sm:px-6 text-white shadow-sm border-b border-white/10">
                          <div className="flex items-center gap-3 min-w-0">
                            {/* Desktop Collapse Toggle */}
                            <button
                              type="button"
                              onClick={() => setSidebarCollapsed((c) => !c)}
                              className="hidden md:flex h-9 w-9 items-center justify-center rounded-xl text-emerald-100 hover:bg-white/10 transition"
                              title={tr('Menu')}
                            >
                              <Menu className="h-5 w-5" />
                            </button>

                            {/* Mobile Drawer Toggle */}
                            <button
                              type="button"
                              onClick={() => setMobileDrawerOpen(true)}
                              className="md:hidden flex h-9 w-9 items-center justify-center rounded-xl text-emerald-100 hover:bg-white/10 transition"
                              title={tr('Menu')}
                            >
                              <Menu className="h-5 w-5" />
                            </button>

                            <div className="min-w-0">
                              <p className="text-sm sm:text-base font-bold text-white truncate">
                                {shop?.name || tr('SmartDukaan')}
                              </p>
                              <p className="text-xs text-emerald-200/80 truncate md:hidden">
                                {isOwner ? tr('Owner') : `${user?.name || ''} • ${tr('Counter')} ${user?.assignedCounter || 'C1'}`}
                              </p>
                            </div>
                          </div>

                          {/* Internet state, bills waiting, and "send now" in one button */}
                          <button
                            type="button"
                            onClick={handleManualSync}
                            disabled={isSyncing}
                            title={tr('Tap to upload bills and get the latest data')}
                            className={`ml-auto mr-2 inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold transition ${
                              isOnline && pendingSyncCount === 0
                                ? 'bg-white/10 text-emerald-100 hover:bg-white/20'
                                : 'bg-amber-400 text-slate-900 hover:bg-amber-300'
                            }`}
                          >
                            {isSyncing ? (
                              <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                            ) : isOnline ? (
                              <Wifi className="h-3.5 w-3.5" />
                            ) : (
                              <WifiOff className="h-3.5 w-3.5" />
                            )}
                            <span className={isOnline ? 'hidden sm:inline' : ''}>
                              {isOnline ? tr('Online') : tr('No internet')}
                            </span>
                            {pendingSyncCount > 0 && <span>{tr('{0} to upload', pendingSyncCount)}</span>}
                          </button>

                          {/* Right Controls & User Profile */}
                          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => dispatch(toggleLang())}
                              className="flex items-center gap-1 rounded-xl bg-white/10 px-2.5 py-1.5 text-xs font-bold text-white hover:bg-white/20 transition"
                              title={tr('हिन्दी / English')}
                            >
                              <Languages className="h-3.5 w-3.5 text-emerald-300" />
                              <span>{lang === 'en' ? 'हिन्दी' : 'EN'}</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => dispatch(toggleTheme())}
                              className="hidden sm:flex h-8 w-8 items-center justify-center rounded-xl bg-white/10 text-white hover:bg-white/20 transition"
                              title={tr('Light or dark screen')}
                            >
                              {theme === 'dark' ? (
                                <Sun className="h-4 w-4 text-amber-300" />
                              ) : (
                                <Moon className="h-4 w-4 text-emerald-200" />
                              )}
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                setHelp({ messages: unread > 0 });
                                markSeen();
                              }}
                              className="relative flex h-8 items-center gap-1 rounded-xl bg-white/10 px-2 text-xs font-bold text-white hover:bg-white/20 transition"
                              title={tr('Help')}
                            >
                              <CircleHelp className="h-4 w-4 text-emerald-100" />
                              <span className="hidden sm:inline">{tr('Help')}</span>
                              {unread > 0 && (
                                <span
                                  aria-label={tr('{0} new messages', unread)}
                                  className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-rose-500 px-1 text-[11px] font-extrabold"
                                >
                                  {unread}
                                </span>
                              )}
                            </button>

                            <div className="hidden sm:flex items-center gap-2.5 pl-2 border-l border-white/15">
                              <div className="flex h-8 w-8 items-center justify-center rounded-full bg-amber-400 text-xs font-extrabold text-slate-900">
                                {(user?.name || 'R').charAt(0).toUpperCase()}
                              </div>
                              <div className="hidden xl:block leading-tight">
                                <p className="text-xs font-bold text-white truncate max-w-[120px]">
                                  {user?.name || tr('Owner')}
                                </p>
                                <p className="text-xs text-emerald-200/80 capitalize">
                                  {(user?.role || 'owner') === 'owner'
                                    ? tr('Owner')
                                    : `${tr('Cashier')} • ${user?.assignedCounter || 'C1'}`}
                                </p>
                              </div>
                            </div>

                            <button
                              type="button"
                              onClick={handleLogout}
                              title={tr('Logout')}
                              className="hidden sm:inline-flex items-center gap-1.5 rounded-xl bg-rose-500/20 border border-rose-400/30 px-2.5 py-1.5 text-xs font-bold text-rose-100 hover:bg-rose-500 hover:text-white transition cursor-pointer"
                            >
                              <LogOut className="h-3.5 w-3.5 shrink-0" />
                              <span className="hidden sm:inline">{tr('Logout')}</span>
                            </button>
                          </div>
                        </header>

                        {/* Main Page Outlet */}
                        <PlanBanner shop={shop} isOwner={isOwner} />
                        <main className="flex-1 pb-20 md:pb-4">
                          <Outlet />
                        </main>

                        {/* Mobile Bottom Navigation */}
                        <nav className="md:hidden fixed bottom-0 inset-x-0 z-30 flex items-center justify-around border-t border-slate-200 bg-white/95 py-1.5 backdrop-blur-md dark:border-slate-800 dark:bg-slate-900/95">
                          {bottomItems.map((item) => {
                            const Icon = item.icon;
                            return (
                              <NavLink
                                key={item.to}
                                to={item.to}
                                className={({ isActive }) =>
                                  `relative flex flex-col items-center gap-0.5 rounded-xl px-2.5 py-1.5 text-xs font-bold transition ${isActive
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : 'text-slate-500 dark:text-slate-400'
                                  }`
                                }
                              >
                                <Icon className="h-5 w-5" />
                                <span>{item.label}</span>
                                {item.badge > 0 && (
                                  <span className="absolute top-1 right-1.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-amber-500 px-1 text-xs font-bold text-white">
                                    {item.badge}
                                  </span>
                                )}
                              </NavLink>
                            );
                          })}
                          <button
                            type="button"
                            onClick={() => setMobileDrawerOpen(true)}
                            className="flex flex-col items-center gap-0.5 rounded-xl px-2.5 py-1.5 text-xs font-bold text-slate-500 dark:text-slate-400"
                          >
                            <Menu className="h-5 w-5" />
                            <span>{tr('Menu')}</span>
                          </button>
                        </nav>
                        {help && (
                          <HelpModal
                            shop={shop}
                            inbox={inbox}
                            reloadInbox={loadInbox}
                            startOnMessages={help.messages}
                            onClose={() => setHelp(null)}
                          />
                        )}
                      </div>
                    </div>
                    );
}
