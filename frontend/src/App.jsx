import { useEffect, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import { db, ensureSeeded, syncPendingBillsToServer, pullLatestFromCloud } from './services/db';
import { setShopProfile } from './store/authSlice';
import { setOnlineStatus, setPendingSyncCount, showToast } from './store/uiSlice';
import AppLayout from './layouts/AppLayout';
import LoginPage from './pages/LoginPage';
import SetupWizardPage from './pages/SetupWizardPage';
import PosBillingPage from './pages/PosBillingPage';
import DashboardPage from './pages/DashboardPage';
import ProductsPage from './pages/ProductsPage';
import InventoryPage from './pages/InventoryPage';
import CustomersPage from './pages/CustomersPage';
import CustomerDirectoryPage from './pages/CustomerDirectoryPage';
import BillsPage from './pages/BillsPage';
import StaffPage from './pages/StaffPage';
import SettingsPage from './pages/SettingsPage';
import Toast from './components/common/Toast';
import SuperAdminLoginPage from './super-admin/SuperAdminLoginPage';
import SuperAdminGuard from './super-admin/SuperAdminGuard';
import SuperAdminLayout from './super-admin/SuperAdminLayout';
import SuperAdminDashboardPage from './super-admin/SuperAdminDashboardPage';
import AdminShopsPage from './super-admin/AdminShopsPage';
import AdminShopDetailsPage from './super-admin/AdminShopDetailsPage';
import AdminUsersPage from './super-admin/AdminUsersPage';
import AdminSubscriptionsPage from './super-admin/AdminSubscriptionsPage';
import AdminPaymentsPage from './super-admin/AdminPaymentsPage';
import AdminSupportPage from './super-admin/AdminSupportPage';
import AdminAnnouncementsPage from './super-admin/AdminAnnouncementsPage';
import AdminAuditLogsPage from './super-admin/AdminAuditLogsPage';
import AdminSettingsPage from './super-admin/AdminSettingsPage';

function ProtectedRoute({ children }) {
  const isAuthenticated = useSelector((s) => s.auth.isAuthenticated);
  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }
  return children;
}

function OwnerRoute({ children }) {
  const user = useSelector((s) => s.auth.user);
  if ((user?.role || 'owner') !== 'owner') {
    return <Navigate to="/pos" replace />;
  }
  return children;
}

function PermissionRoute({ permKey, children }) {
  const user = useSelector((s) => s.auth.user);
  const isOwner = (user?.role || 'owner') === 'owner';
  if (isOwner || user?.permissions?.[permKey]) {
    return children;
  }
  return <Navigate to="/pos" replace />;
}

function RoleHomeRedirect() {
  const user = useSelector((s) => s.auth.user);
  const isOwner = (user?.role || 'owner') === 'owner';
  return <Navigate to={isOwner ? '/dashboard' : '/pos'} replace />;
}

export default function App() {
  const dispatch = useDispatch();
  const theme = useSelector((s) => s.ui.theme);
  const [ready, setReady] = useState(false);

  // Sync dark mode class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [theme]);

  // Seed Dexie & listen for online/offline events
  useEffect(() => {
    async function init() {
      await ensureSeeded();
      if (navigator.onLine && localStorage.getItem('sd_token')) {
        await syncPendingBillsToServer().catch(() => {});
      }
      const shop = await db.shopProfile.get('shop-demo-1');
      if (shop) dispatch(setShopProfile(shop));
      const pending = await db.bills.where('syncStatus').equals('pending').count();
      dispatch(setPendingSyncCount(pending));
      setReady(true);
    }
    init();

    async function handleOnline() {
      dispatch(setOnlineStatus(true));
      const res = await syncPendingBillsToServer();
      await pullLatestFromCloud().catch(() => {});
      const remaining = await db.bills.where('syncStatus').equals('pending').count();
      dispatch(setPendingSyncCount(remaining));
      if (res.syncedCount > 0) {
        dispatch(
          showToast({
            message: `Back online! Synced ${res.syncedCount} offline bill(s).`,
            type: 'success',
          })
        );
      }
    }

    function handleOffline() {
      dispatch(setOnlineStatus(false));
      dispatch(showToast({ message: 'Offline mode active. Bills will save locally.', type: 'info' }));
    }

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [dispatch]);

  if (!ready) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950">
        <div className="text-center space-y-2">
          <div className="h-10 w-10 mx-auto rounded-2xl bg-teal-600 animate-pulse" />
          <p className="text-sm font-bold text-slate-600 dark:text-slate-300">
            Loading SmartDukaan POS...
          </p>
        </div>
      </div>
    );
  }

  return (
    <BrowserRouter>
      <Toast />
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/super-admin/login" element={<SuperAdminLoginPage />} />
        <Route path="/super-admin" element={<SuperAdminGuard />}>
          <Route element={<SuperAdminLayout />}>
            <Route index element={<Navigate to="/super-admin/dashboard" replace />} />
            <Route path="dashboard" element={<SuperAdminDashboardPage />} />
            <Route path="shops" element={<AdminShopsPage />} />
            <Route path="shops/:businessId" element={<AdminShopDetailsPage />} />
            <Route path="users" element={<AdminUsersPage />} />
            <Route path="subscriptions" element={<AdminSubscriptionsPage />} />
            <Route path="payments" element={<AdminPaymentsPage />} />
            <Route path="support" element={<AdminSupportPage />} />
            <Route path="announcements" element={<AdminAnnouncementsPage />} />
            <Route path="audit-logs" element={<AdminAuditLogsPage />} />
            <Route path="settings" element={<AdminSettingsPage />} />
          </Route>
        </Route>
        <Route
          path="/setup"
          element={
            <ProtectedRoute>
              <SetupWizardPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/"
          element={
            <ProtectedRoute>
              <AppLayout />
            </ProtectedRoute>
          }
        >
          <Route index element={<RoleHomeRedirect />} />
          <Route
            path="dashboard"
            element={
              <PermissionRoute permKey="canViewReports">
                <DashboardPage />
              </PermissionRoute>
            }
          />
          <Route path="pos" element={<PosBillingPage />} />
          <Route
            path="products"
            element={
              <PermissionRoute permKey="canManageProducts">
                <ProductsPage />
              </PermissionRoute>
            }
          />
          <Route
            path="inventory"
            element={
              <PermissionRoute permKey="canManageProducts">
                <InventoryPage />
              </PermissionRoute>
            }
          />
          <Route
            path="all-customers"
            element={
              <PermissionRoute permKey="canManageUdhaar">
                <CustomerDirectoryPage />
              </PermissionRoute>
            }
          />
          <Route
            path="customers"
            element={
              <PermissionRoute permKey="canManageUdhaar">
                <CustomersPage />
              </PermissionRoute>
            }
          />
          <Route path="bills" element={<BillsPage />} />
          <Route
            path="staff"
            element={
              <OwnerRoute>
                <StaffPage />
              </OwnerRoute>
            }
          />
          <Route
            path="settings"
            element={
              <OwnerRoute>
                <SettingsPage />
              </OwnerRoute>
            }
          />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}
