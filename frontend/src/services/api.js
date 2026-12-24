import axios from 'axios';

const BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';

export const api = axios.create({
  baseURL: BASE_URL,
  timeout: 45000,
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('sd_token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

// A session the server no longer accepts ends here; App.jsx signs out and explains why.
// Unsynced bills stay on the device and upload after the next sign-in.
api.interceptors.response.use(
  (res) => res,
  (err) => {
    const { status, data } = err.response || {};
    const sentToken = String(err.config?.headers?.Authorization || '').slice(7);
    const ended = status === 401 || (status === 403 && String(data?.code || '').startsWith('SHOP_'));
    if (ended && !changingPassword && sentToken && sentToken === localStorage.getItem('sd_token')) {
      window.dispatchEvent(
        new CustomEvent('sd:session-ended', {
          detail: data?.message || 'Your session has expired. Please sign in again.',
        })
      );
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
    localStorage.setItem('sd_token', data.token);
  } finally {
    changingPassword = false;
  }
}

export const authApi = {
  register: (payload) => api.post('/auth/register', payload),
  login: (payload) => api.post('/auth/login', payload),
  forgotPassword: (payload) => api.post('/auth/forgot-password', payload),
  resetPassword: (payload) => api.post('/auth/reset-password', payload),
  me: () => api.get('/auth/me'),
  recovery: () => api.get('/auth/recovery-email'),
  askRecoveryEmail: (payload) => api.post('/auth/recovery-email', payload),
  confirmRecoveryEmail: (payload) => api.post('/auth/recovery-email/confirm', payload),
};

export const shopApi = {
  getProfile: () => api.get('/shop/profile'),
  registerDevice: (deviceId, timeout) =>
    api.post('/shop/device', { deviceId }, timeout ? { timeout } : undefined),
  updateProfile: (payload) => api.put('/shop/profile', payload),
};

export const productApi = {
  list: (params) => api.get('/products', { params }),
  save: (product) =>
    product._id ? api.put(`/products/${product._id}`, product) : api.post('/products', product),
  remove: (id) => api.delete(`/products/${encodeURIComponent(id)}`),
  bulkImport: (products) => api.post('/products/bulk-import', { products }),
};

export const billApi = {
  list: (params) => api.get('/bills', { params }),
  syncBatch: (bills) => api.post('/bills/sync', { bills }),
  returnBill: (id, payload) => api.post(`/bills/${id}/return`, payload),
};

export const paymentApi = {
  getAccount: () => api.get('/payments/razorpay'),
  saveAccount: (payload) => api.put('/payments/razorpay', payload),
  removeAccount: () => api.delete('/payments/razorpay'),
  listUnbilled: () => api.get('/payments/unbilled'),
  settleUnbilled: (ref) => api.post(`/payments/unbilled/${ref}/settle`),
  startQr: (payload) => api.post('/payments/qr', payload, { timeout: 15000 }),
  getQr: (ref) => api.get(`/payments/qr/${ref}`, { timeout: 15000 }),
  closeQr: (ref) => api.post(`/payments/qr/${ref}/close`, undefined, { timeout: 10000 }),
};

export const customerApi = {
  list: () => api.get('/customers'),
  listUdhaarTransactions: () => api.get('/customers/udhaar-transactions'),
  create: (payload) => api.post('/customers', payload),
  collectUdhaar: (id, payload) => api.post(`/customers/${id}/udhaar-payment`, payload),
  ledger: (id) => api.get(`/customers/${id}/ledger`),
};

export const staffApi = {
  list: () => api.get('/staff'),
  create: (payload) => api.post('/staff', payload),
  update: (id, payload) => api.put(`/staff/${id}`, payload),
  remove: (id) => api.delete(`/staff/${id}`),
  activity: () => api.get('/staff/activity'),
};

export const salaryApi = {
  month: (month) => api.get('/salary', { params: { month } }),
  setRate: (staffId, payload) => api.put(`/salary/${staffId}/rate`, payload),
  markDay: (staffId, payload) => api.put(`/salary/${staffId}/attendance`, payload),
  addEntry: (staffId, payload) => api.post(`/salary/${staffId}/entries`, payload),
  removeEntry: (id) => api.delete(`/salary/entries/${id}`),
};

export const subscriptionApi = {
  get: () => api.get('/subscription'),
  upgrade: (payload) => api.post('/subscription/upgrade', payload),
};

export const supportApi = {
  contact: () => api.get('/support/contact'),
  inbox: () => api.get('/support/inbox'),
  create: (payload) => api.post('/support/tickets', payload),
  reply: (id, message) => api.post(`/support/tickets/${id}/reply`, { message }),
};

export const inventoryApi = {
  listSuppliers: () => api.get('/inventory/suppliers'),
  createSupplier: (payload) => api.post('/inventory/suppliers', payload),
  listMovements: () => api.get('/inventory/movements'),
  adjustStock: (payload) => api.post('/inventory/adjust', payload),
};

export const cashApi = {
  list: () => api.get('/cash'),
  create: (payload) => api.post('/cash', payload),
  remove: (id) => api.delete(`/cash/${id}`),
};
