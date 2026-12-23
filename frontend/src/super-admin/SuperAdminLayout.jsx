import { useEffect, useState, useRef } from 'react';
import { NavLink, Outlet, useLocation, useNavigate, useOutletContext } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import {
  ShieldCheck,
  LayoutDashboard,
  Store,
  Users,
  Layers,
  CreditCard,
  LifeBuoy,
  Megaphone,
  ScrollText,
  Settings,
  LogOut,
  Menu,
  X,
  Sun,
  Moon,
  ChevronRight,
  Search,
} from 'lucide-react';
import { toggleTheme } from '../store/uiSlice';
import { ADMIN_TOKEN_KEY, superAdminAuth, superAdminApi } from '../services/adminApi';

const NAV_GROUPS = [
  {
    title: 'Overview',
    items: [
      { to: '/super-admin/dashboard', label: 'Dashboard', icon: LayoutDashboard },
    ],
  },
  {
    title: 'Tenants',
    items: [
      { to: '/super-admin/shops', label: 'All Shops', icon: Store, waiting: 'shops' },
      { to: '/super-admin/users', label: 'Owners & Staff', icon: Users },
    ],
  },
  {
    title: 'Monetization',
    items: [
      { to: '/super-admin/subscriptions', label: 'Subscriptions & Plans', icon: Layers },
      { to: '/super-admin/payments', label: 'Payments', icon: CreditCard, waiting: 'payments' },
    ],
  },
  {
    title: 'Operations',
    items: [
      { to: '/super-admin/support', label: 'Support Tickets', icon: LifeBuoy, waiting: 'tickets' },
      { to: '/super-admin/announcements', label: 'Announcements', icon: Megaphone },
    ],
  },
  {
    title: 'Platform',
    items: [
      { to: '/super-admin/audit-logs', label: 'Audit Logs', icon: ScrollText },
      { to: '/super-admin/settings', label: 'Platform Settings', icon: Settings },
    ],
  },
];

export default function SuperAdminLayout() {
  const { admin } = useOutletContext() || {};
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const location = useLocation();
  const theme = useSelector((s) => s.ui.theme);

  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState(null);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);

  const searchDebounceRef = useRef(null);
  const latestSearch = useRef('');

  // Shops to approve, payments to confirm and tickets to answer
  const [waiting, setWaiting] = useState({});
  useEffect(() => {
    const load = () =>
      superAdminApi
        .getWaiting()
        .then(({ data }) => setWaiting(data))
        .catch(() => {});
    load();
    const timer = setInterval(load, 60000);
    window.addEventListener('sd:admin-changed', load);
    return () => {
      clearInterval(timer);
      window.removeEventListener('sd:admin-changed', load);
    };
  }, [location.pathname]);

  async function handleSearch(q) {
    setSearchQuery(q);
    latestSearch.current = q;
    if (!q.trim()) {
      setSearchResults(null);
      setSearchOpen(false);
      return;
    }
    setSearchLoading(true);
    try {
      const res = await superAdminApi.globalSearch(q, 10);
      if (latestSearch.current !== q) return; // a newer search is already running
      setSearchResults(res.data);
      setSearchOpen(true);
    } catch {
      setSearchResults(null);
      setSearchOpen(false);
    } finally {
      setSearchLoading(false);
    }
  }

  function clearSearch() {
    latestSearch.current = '';
    clearTimeout(searchDebounceRef.current);
    setSearchQuery('');
    setSearchResults(null);
    setSearchOpen(false);
  }

  const allItems = NAV_GROUPS.flatMap((g) => g.items);
  const activeItem = allItems.find((i) => location.pathname.startsWith(i.to));

  async function handleLogout() {
    try {
      await superAdminAuth.logout();
    } catch {
      // ignore
    }
    localStorage.removeItem(ADMIN_TOKEN_KEY);
    navigate('/super-admin/login', { replace: true });
  }

  function renderSidebar(isCollapsed, onNavigate) {
    return (
      <div className="flex h-full flex-col bg-[#064E43] text-white select-none border-r border-white/10">
        <div
          className={`flex h-16 items-center gap-3 px-4 border-b border-white/10 shrink-0 ${isCollapsed ? 'justify-center px-2' : ''
            }`}
        >
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#0D9F83] text-white shrink-0">
            <ShieldCheck className="h-5 w-5" />
          </div>
          {!isCollapsed && (
            <div className="min-w-0">
              <h1 className="text-sm font-extrabold tracking-tight truncate">SmartDukaan</h1>
              <span className="inline-block rounded-full bg-emerald-400/20 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-emerald-200">
                Super Admin
              </span>
            </div>
          )}
        </div>

        <nav className="flex-1 min-h-0 px-3 py-4 space-y-5 overflow-y-auto">
          {NAV_GROUPS.map((group) => (
            <div key={group.title} className="space-y-1">
              {!isCollapsed && (
                <p className="px-3 pb-1 text-[10px] font-bold uppercase tracking-widest text-emerald-200/45">
                  {group.title}
                </p>
              )}
              {group.items.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    onClick={onNavigate}
                    title={isCollapsed ? item.label : undefined}
                    className={({ isActive }) =>
                      `flex items-center gap-3 rounded-xl px-3 py-2.5 text-[13px] font-semibold transition ${isCollapsed ? 'justify-center px-2' : ''
                      } ${isActive
                        ? 'bg-[#0D9F83] text-white shadow-sm'
                        : 'text-emerald-100/80 hover:bg-white/10 hover:text-white'
                      }`
                    }
                  >
                    <Icon className="h-[18px] w-[18px] shrink-0" />
                    {!isCollapsed && <span className="truncate">{item.label}</span>}
                    {waiting[item.waiting] > 0 && (
                      <span className="ml-auto rounded-full bg-amber-400 px-2 py-0.5 text-[11px] font-extrabold text-slate-900">
                        {waiting[item.waiting]}
                      </span>
                    )}
                  </NavLink>
                );
              })}
            </div>
          ))}
        </nav>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen bg-[#F7F9FA] text-[#172B3A] dark:bg-slate-950 dark:text-slate-100">
      <aside
        className={`hidden md:block md:fixed md:inset-y-0 z-30 transition-all duration-200 ${collapsed ? 'md:w-20' : 'md:w-64'
          }`}
      >
        {renderSidebar(collapsed)}
      </aside>

      {mobileOpen && (
        <div className="md:hidden fixed inset-0 z-50 flex">
          <div
            onClick={() => setMobileOpen(false)}
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs"
          />
          <div className="relative w-64 max-w-[80vw] h-full z-10 shadow-2xl">
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              className="absolute top-4 right-3 z-20 rounded-lg p-1.5 text-emerald-100 hover:bg-white/10"
            >
              <X className="h-5 w-5" />
            </button>
            {renderSidebar(false, () => setMobileOpen(false))}
          </div>
        </div>
      )}

      <div
        className={`flex-1 flex flex-col min-w-0 transition-all duration-200 ${collapsed ? 'md:pl-20' : 'md:pl-64'
          }`}
      >
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between bg-white border-b border-slate-200 px-3 sm:px-6 dark:bg-slate-900 dark:border-slate-800">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setCollapsed((c) => !c)}
              className="hidden md:flex h-9 w-9 items-center justify-center rounded-xl text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <Menu className="h-5 w-5" />
            </button>
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="md:hidden flex h-9 w-9 items-center justify-center rounded-xl text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <Menu className="h-5 w-5" />
            </button>
          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-400 truncate">
              <span className="hidden sm:inline">Super Admin</span>
              <ChevronRight className="hidden sm:inline h-3.5 w-3.5" />
              <span className="text-[#172B3A] dark:text-white font-bold">
                {activeItem?.label || 'Panel'}
              </span>
            </div>

            {/* Global Search */}
            <div className="hidden md:flex items-center gap-2 shrink-0">
              <div className="relative">
                <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => {
                    const q = e.target.value;
                    setSearchQuery(q);
                    if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current);
                    searchDebounceRef.current = setTimeout(() => handleSearch(q), 250);
                  }}
                  onFocus={() => setSearchOpen(!!searchQuery.trim())}
                  placeholder="Search shops, owners, payments..."
                  className="w-64 rounded-xl border border-slate-200 bg-white px-3 pl-10 py-2 text-xs focus:border-[#0D9F83] focus:outline-none focus:ring-1 focus:ring-[#0D9F83] dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
                {searchQuery.trim() && (
                  <button
                    type="button"
                    onClick={clearSearch}
                    className="absolute right-2 top-2.5 text-slate-400 hover:text-slate-600"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
                {searchLoading && <span className="absolute right-8 top-3 text-[10px] text-slate-400 animate-pulse">Searching…</span>}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => dispatch(toggleTheme())}
              className="flex h-8 w-8 items-center justify-center rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4 text-amber-400" /> : <Moon className="h-4 w-4" />}
            </button>
            <div className="hidden sm:flex items-center gap-2 pl-2 border-l border-slate-200 dark:border-slate-700">
              <div className="flex h-8 w-8 items-center justify-center rounded-full bg-[#064E43] text-xs font-extrabold text-white">
                {(admin?.name || 'A')[0].toUpperCase()}
              </div>
              <div className="hidden lg:block leading-tight">
                <p className="text-xs font-bold text-[#172B3A] dark:text-white">
                  {admin?.name || 'Super Admin'}
                </p>
                <p className="text-[10px] text-slate-400">{admin?.email}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 rounded-xl bg-rose-50 border border-rose-200 px-2.5 py-1.5 text-[11px] font-bold text-rose-700 hover:bg-rose-600 hover:text-white transition dark:bg-rose-950/40 dark:border-rose-900 dark:text-rose-300"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Logout</span>
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6">
          <Outlet context={{ admin }} />
        </main>
      </div>

      {/* Global Search Results Panel */}
      {searchOpen && searchResults && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center pt-16 p-4 sm:p-0"
          onClick={() => setSearchOpen(false)}
        >
          <div
            className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm"
          />
          <div
            className="relative z-10 w-full max-w-3xl max-h-[85vh] overflow-y-auto rounded-3xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 dark:border-slate-800">
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                Search results for "{searchQuery}"
              </h2>
              <button
                type="button"
                onClick={clearSearch}
                className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="p-6 space-y-6">
              {searchLoading ? (
                <div className="flex flex-col items-center justify-center py-12">
                  <div className="h-8 w-8 rounded-full border-4 border-[#0D9F83] border-t-transparent rounded-full animate-spin" />
                  <p className="mt-3 text-xs text-slate-500">Searching…</p>
                </div>
              ) : (
                <>
                  {(!searchResults.shops?.length &&
                    !searchResults.users?.length &&
                    !searchResults.payments?.length) && (
                    <div className="flex flex-col items-center justify-center py-12 text-center">
                      <div className="h-12 w-12 rounded-full bg-slate-100 flex items-center justify-center dark:bg-slate-800">
                        <Search className="h-6 w-6 text-slate-400" />
                      </div>
                      <p className="mt-3 text-sm font-semibold text-slate-700 dark:text-slate-200">
                        No results found
                      </p>
                      <p className="mt-1 text-xs text-slate-500">
                        Try searching by shop name, owner, mobile, email, or transaction ID
                      </p>
                    </div>
                  )}

                  {searchResults.shops?.length > 0 && (
                    <section>
                      <h3 className="px-4 mb-2 text-xs font-bold uppercase tracking-wider text-slate-400">
                        Shops
                      </h3>
                      <div className="space-y-2">
                        {searchResults.shops.map((s) => (
                          <a
                            key={s.id}
                            href={s.link}
                            onClick={() => setSearchOpen(false)}
                            className="flex items-center justify-between px-4 py-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800"
                          >
                            <div>
                              <p className="font-semibold text-slate-900 dark:text-white">{s.title}</p>
                              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                {s.subtitle}
                              </p>
                            </div>
                            <div className="text-right hidden sm:block">
                              <span className="text-xs font-bold text-[#0D9F83]">View Shop</span>
                            </div>
                          </a>
                        ))}
                      </div>
                    </section>
                  )}

                  {searchResults.users?.length > 0 && (
                    <section>
                      <h3 className="px-4 mb-2 text-xs font-bold uppercase tracking-wider text-slate-400">
                        Owners & Cashiers
                      </h3>
                      <div className="space-y-2">
                        {searchResults.users.map((u) => (
                          <a
                            key={u.id}
                            href={u.link}
                            onClick={() => setSearchOpen(false)}
                            className="flex items-center justify-between px-4 py-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800"
                          >
                            <div>
                              <p className="font-semibold text-slate-900 dark:text-white">{u.title}</p>
                              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                {u.subtitle}
                              </p>
                            </div>
                            <div className="text-right hidden sm:block">
                              <span className="text-xs font-bold text-[#0D9F83]">View User</span>
                            </div>
                          </a>
                        ))}
                      </div>
                    </section>
                  )}

                  {searchResults.payments?.length > 0 && (
                    <section>
                      <h3 className="px-4 mb-2 text-xs font-bold uppercase tracking-wider text-slate-400">
                        Payments
                      </h3>
                      <div className="space-y-2">
                        {searchResults.payments.map((p) => (
                          <a
                            key={p.id}
                            href={p.link}
                            onClick={() => setSearchOpen(false)}
                            className="flex items-center justify-between px-4 py-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800"
                          >
                            <div>
                              <p className="font-semibold text-slate-900 dark:text-white">{p.title}</p>
                              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                {p.subtitle}
                              </p>
                            </div>
                            <div className="text-right hidden sm:block">
                              <span className="text-xs font-bold text-[#0D9F83]">View Payment</span>
                            </div>
                          </a>
                        ))}
                      </div>
                    </section>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
