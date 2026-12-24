import axios from 'axios';
import AsyncStorage from '@react-native-async-storage/async-storage';

export const TOKEN_KEY = 'sd_mob_token';
export const SESSION_KEY = 'sd_mob_session';

const BASE_URL =
  process.env.EXPO_PUBLIC_API_URL || 'https://smartdukaan-backend.vercel.app/api';

export const api = axios.create({
  baseURL: BASE_URL,
  timeout: 45000,
});

api.interceptors.request.use(async (config) => {
  const token = await AsyncStorage.getItem(TOKEN_KEY);
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

let onSessionEnded = () => {};
/** Registers what to do when the server no longer accepts this session. */
export function setSessionEndedHandler(handler) {
  onSessionEnded = handler;
}

api.interceptors.response.use(
  (res) => res,
  async (err) => {
    const { status, data } = err.response || {};
    const sentToken = String(err.config?.headers?.Authorization || '').slice(7);
    const ended = status === 401 || (status === 403 && String(data?.code || '').startsWith('SHOP_'));
    if (ended && !changingPassword && sentToken && sentToken === (await AsyncStorage.getItem(TOKEN_KEY))) {
      await onSessionEnded(data?.message || 'Your session has expired. Please sign in again.');
    }
    return Promise.reject(err);
  }
);

/**
 * Changes the owner's password and keeps this device signed in with the new token. Until that
 * arrives, a background request refused with the old one must not sign the owner out.
 */
let changingPassword = false;
export async function changePassword(payload) {
  changingPassword = true;
  try {
    const { data } = await api.post('/auth/change-password', payload);
    await AsyncStorage.setItem(TOKEN_KEY, data.token);
  } finally {
    changingPassword = false;
  }
}

export const mobileApi = {
  me: () => api.get('/auth/me'),
  register: (payload) => api.post('/auth/register', payload),
  login: (payload) => api.post('/auth/login', payload),
  forgotPassword: (payload) => api.post('/auth/forgot-password', payload),
  resetPassword: (payload) => api.post('/auth/reset-password', payload),
  recovery: () => api.get('/auth/recovery-email'),
  askRecoveryEmail: (payload) => api.post('/auth/recovery-email', payload),
  confirmRecoveryEmail: (payload) => api.post('/auth/recovery-email/confirm', payload),
  registerDevice: (deviceId, timeout) => api.post('/shop/device', { deviceId }, timeout ? { timeout } : undefined),
  getShopProfile: () => api.get('/shop/profile'),
  updateShopProfile: (payload) => api.put('/shop/profile', payload),
  getSubscription: () => api.get('/subscription'),
  requestPlan: (payload) => api.post('/subscription/upgrade', payload),
  listProducts: (params) => api.get('/products', { params }),
  saveProduct: (product) =>
    product._id ? api.put(`/products/${product._id}`, product) : api.post('/products', product),
  deleteProduct: (id) => api.delete(`/products/${encodeURIComponent(id)}`),
  bulkImportProducts: (products) => api.post('/products/bulk-import', { products }),
  listBills: (params) => api.get('/bills', { params }),
  syncBills: (bills) => api.post('/bills/sync', { bills }),
  returnBill: (id, payload) => api.post(`/bills/${encodeURIComponent(id)}/return`, payload),
  startQr: (payload) => api.post('/payments/qr', payload, { timeout: 15000 }),
  getQr: (ref) => api.get(`/payments/qr/${ref}`, { timeout: 15000 }),
  closeQr: (ref) => api.post(`/payments/qr/${ref}/close`, undefined, { timeout: 10000 }),
  listCustomers: () => api.get('/customers'),
  listUdhaarTransactions: () => api.get('/customers/udhaar-transactions'),
  createCustomer: (payload) => api.post('/customers', payload),
  collectUdhaar: (id, payload) => api.post(`/customers/${id}/udhaar-payment`, payload),
  listSuppliers: () => api.get('/inventory/suppliers'),
  createSupplier: (payload) => api.post('/inventory/suppliers', payload),
  listMovements: () => api.get('/inventory/movements'),
  adjustStock: (payload) => api.post('/inventory/adjust', payload),
  listCashEntries: () => api.get('/cash'),
  createCashEntry: (payload) => api.post('/cash', payload),
  deleteCashEntry: (id) => api.delete(`/cash/${id}`),
  listStaff: () => api.get('/staff'),
  createStaff: (payload) => api.post('/staff', payload),
  updateStaff: (id, payload) => api.put(`/staff/${id}`, payload),
  deleteStaff: (id) => api.delete(`/staff/${id}`),
  salaryMonth: (month) => api.get('/salary', { params: { month } }),
  setSalary: (staffId, payload) => api.put(`/salary/${staffId}/rate`, payload),
  markAttendance: (staffId, payload) => api.put(`/salary/${staffId}/attendance`, payload),
  addSalaryEntry: (staffId, payload) => api.post(`/salary/${staffId}/entries`, payload),
  deleteSalaryEntry: (id) => api.delete(`/salary/entries/${id}`),
};
