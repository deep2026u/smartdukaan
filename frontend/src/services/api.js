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

export const authApi = {
  register: (payload) => api.post('/auth/register', payload),
  login: (payload) => api.post('/auth/login', payload),
  forgotPassword: (payload) => api.post('/auth/forgot-password', payload),
  resetPassword: (payload) => api.post('/auth/reset-password', payload),
  me: () => api.get('/auth/me'),
};

export const shopApi = {
  getProfile: () => api.get('/shop/profile'),
  updateProfile: (payload) => api.put('/shop/profile', payload),
};

export const productApi = {
  list: (params) => api.get('/products', { params }),
  save: (product) =>
    product._id ? api.put(`/products/${product._id}`, product) : api.post('/products', product),
  remove: (id) => api.delete(`/products/${id}`),
  bulkImport: (products) => api.post('/products/bulk-import', { products }),
};

export const billApi = {
  list: () => api.get('/bills'),
  syncBatch: (bills) => api.post('/bills/sync', { bills }),
  returnBill: (id, payload) => api.post(`/bills/${id}/return`, payload),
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

export const subscriptionApi = {
  get: () => api.get('/subscription'),
  upgrade: (payload) => api.post('/subscription/upgrade', payload),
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
