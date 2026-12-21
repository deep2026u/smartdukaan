import { useState } from 'react';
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
} from 'lucide-react';
import { toggleTheme } from '../store/uiSlice';
import { ADMIN_TOKEN_KEY, superAdminAuth } from '../services/adminApi';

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
      { to: '/super-admin/shops', label: 'All Shops', icon: Store },
      { to: '/super-admin/users', label: 'Owners & Users', icon: Users },
    ],
  },
  {
    title: 'Monetization',
    items: [
      { to: '/super-admin/subscriptions', label: 'Subscriptions & Plans', icon: Layers },
      { to: '/super-admin/payments', label: 'Payments & Invoices', icon: CreditCard },
    ],
  },
  {
    title: 'Operations',
    items: [
      { to: '/super-admin/support', label: 'Support Tickets', icon: LifeBuoy },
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
          className={`flex h-16 items-center gap-3 px-4 border-b border-white/10 shrink-0 ${
            isCollapsed ? 'justify-center px-2' : ''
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
                      `flex items-center gap-3 rounded-xl px-3 py-2.5 text-[13px] font-semibold transition ${
                        isCollapsed ? 'justify-center px-2' : ''
                      } ${
                        isActive
                          ? 'bg-[#0D9F83] text-white shadow-sm'
                          : 'text-emerald-100/80 hover:bg-white/10 hover:text-white'
                      }`
                    }
                  >
                    <Icon className="h-[18px] w-[18px] shrink-0" />
                    {!isCollapsed && <span className="truncate">{item.label}</span>}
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
        className={`hidden md:block md:fixed md:inset-y-0 z-30 transition-all duration-200 ${
          collapsed ? 'md:w-20' : 'md:w-64'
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
        className={`flex-1 flex flex-col min-w-0 transition-all duration-200 ${
          collapsed ? 'md:pl-20' : 'md:pl-64'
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
    </div>
  );
}
