import axios from 'axios';
import AsyncStorage from '@react-native-async-storage/async-storage';

const BASE_URL =
  process.env.EXPO_PUBLIC_API_URL || 'https://smartdukaan-backend.vercel.app/api';

export const api = axios.create({
  baseURL: BASE_URL,
  timeout: 45000,
});

api.interceptors.request.use(async (config) => {
  const token = await AsyncStorage.getItem('sd_mob_token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

export const mobileApi = {
  register: (payload) => api.post('/auth/register', payload),
  login: (payload) => api.post('/auth/login', payload),
  forgotPassword: (payload) => api.post('/auth/forgot-password', payload),
  resetPassword: (payload) => api.post('/auth/reset-password', payload),
  getShopProfile: () => api.get('/shop/profile'),
  listProducts: (params) => api.get('/products', { params }),
  saveProduct: (product) =>
    product._id ? api.put(`/products/${product._id}`, product) : api.post('/products', product),
  deleteProduct: (id) => api.delete(`/products/${id}`),
  bulkImportProducts: (products) => api.post('/products/bulk-import', { products }),
  listBills: () => api.get('/bills'),
  syncBills: (bills) => api.post('/bills/sync', { bills }),
  returnBill: (id, payload) => api.post(`/bills/${id}/return`, payload),
  listCustomers: () => api.get('/customers'),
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
};
