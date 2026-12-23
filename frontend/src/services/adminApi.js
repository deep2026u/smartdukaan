import axios from 'axios';

const BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';

export const ADMIN_TOKEN_KEY = 'sd_admin_token';

export const adminApi = axios.create({
  baseURL: `${BASE_URL}/admin`,
  timeout: 45000,
});

adminApi.interceptors.request.use((config) => {
  const token = localStorage.getItem(ADMIN_TOKEN_KEY);
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

adminApi.interceptors.response.use(
  (res) => res,
  (err) => {
    if (err.response?.status === 401 && !err.config?.url?.includes('/auth/login')) {
      localStorage.removeItem(ADMIN_TOKEN_KEY);
      if (
        window.location.pathname.startsWith('/super-admin') &&
        !window.location.pathname.includes('/login')
      ) {
        window.location.href = '/super-admin/login';
      }
    }
    return Promise.reject(err);
  }
);

export const superAdminAuth = {
  login: (payload) => adminApi.post('/auth/login', payload),
  me: () => adminApi.get('/auth/me'),
  logout: () => adminApi.post('/auth/logout'),
};

export const superAdminApi = {
  getWaiting: () => adminApi.get('/waiting'),
  getDashboard: (params) => adminApi.get('/dashboard', { params }),
  globalSearch: (q, limit = 10) => adminApi.get('/search', { params: { q, limit } }),
  listShops: (params) => adminApi.get('/shops', { params }),
  getShopDetails: (businessId) => adminApi.get(`/shops/${businessId}`),
  updateShopStatus: (businessId, payload) => adminApi.patch(`/shops/${businessId}/status`, payload),
  assignSubscription: (businessId, payload) => adminApi.post(`/shops/${businessId}/subscription`, payload),
  listUsers: (params) => adminApi.get('/users', { params }),
  resetUserPassword: (id) => adminApi.post(`/users/${id}/reset-password`),
  updateUserStatus: (id, payload) => adminApi.patch(`/users/${id}/status`, payload),
  listPlans: () => adminApi.get('/plans'),
  upsertPlan: (payload) => adminApi.post('/plans', payload),
  listPayments: (params) => adminApi.get('/payments', { params }),
  updatePaymentStatus: (id, payload) => adminApi.patch(`/payments/${id}/status`, payload),
  listTickets: (params) => adminApi.get('/tickets', { params }),
  updateTicket: (id, payload) => adminApi.patch(`/tickets/${id}`, payload),
  listAnnouncements: () => adminApi.get('/announcements'),
  createAnnouncement: (payload) => adminApi.post('/announcements', payload),
  deleteAnnouncement: (id) => adminApi.delete(`/announcements/${id}`),
  listAuditLogs: (params) => adminApi.get('/audit-logs', { params }),
  getSettings: () => adminApi.get('/settings'),
  updateSettings: (payload) => adminApi.put('/settings', payload),
};
