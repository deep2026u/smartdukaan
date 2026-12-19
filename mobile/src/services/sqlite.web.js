import AsyncStorage from '@react-native-async-storage/async-storage';
import { DEFAULT_SHOP } from '../utils/demoData';

const KEYS = {
  PRODUCTS: 'sd_mob_products',
  BILLS: 'sd_mob_bills',
  CUSTOMERS: 'sd_mob_customers',
  UDHAAR_TXNS: 'sd_mob_udhaar_txns',
  SHOP: 'sd_mob_shop',
};

async function readJson(key, fallback) {
  const raw = await AsyncStorage.getItem(key);
  if (!raw) return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export const sqliteDb = {
  async getShop() {
    const shop = await readJson(KEYS.SHOP, null);
    if (!shop) {
      const initial = { ...DEFAULT_SHOP, invoiceSeq: 1 };
      await AsyncStorage.setItem(KEYS.SHOP, JSON.stringify(initial));
      return initial;
    }
    return shop;
  },

  async saveShop(shop) {
    await AsyncStorage.setItem(KEYS.SHOP, JSON.stringify(shop));
  },

  async getProducts(limit = 200) {
    const list = await readJson(KEYS.PRODUCTS, []);
    return list.slice(0, limit);
  },

  async findByBarcode(code) {
    const list = await readJson(KEYS.PRODUCTS, []);
    const clean = String(code || '').trim().toLowerCase();
    return list.find((p) => p.barcode === code || p.sku?.toLowerCase() === clean) || null;
  },

  async searchProducts(query, category = 'all', limit = 60) {
    const list = await readJson(KEYS.PRODUCTS, []);
    const q = query.trim().toLowerCase();
    return list
      .filter((p) => {
        if (category !== 'all' && p.category !== category) return false;
        if (!q) return true;
        return (
          p.name?.toLowerCase().includes(q) ||
          p.sku?.toLowerCase().includes(q) ||
          p.barcode?.toLowerCase().includes(q)
        );
      })
      .slice(0, limit);
  },

  async upsertProduct(p) {
    const list = await readJson(KEYS.PRODUCTS, []);
    const idx = list.findIndex((item) => item.id === p.id);
    if (idx >= 0) list[idx] = p;
    else list.unshift(p);
    await AsyncStorage.setItem(KEYS.PRODUCTS, JSON.stringify(list));
  },

  async bulkUpsertProducts(products = []) {
    if (!products.length) return;
    const list = await readJson(KEYS.PRODUCTS, []);
    const byId = new Map(list.map((item) => [item.id, item]));
    for (const p of products) {
      byId.set(p.id, p);
    }
    await AsyncStorage.setItem(KEYS.PRODUCTS, JSON.stringify(Array.from(byId.values())));
  },

  async updateProductStock(id, nextStock) {
    const list = await readJson(KEYS.PRODUCTS, []);
    const next = list.map((p) =>
      p.id === id ? { ...p, stock: Math.max(0, Number(nextStock) || 0) } : p
    );
    await AsyncStorage.setItem(KEYS.PRODUCTS, JSON.stringify(next));
  },

  async deleteProduct(id) {
    const list = await readJson(KEYS.PRODUCTS, []);
    const next = list.filter((p) => p.id !== id && p._id !== id);
    await AsyncStorage.setItem(KEYS.PRODUCTS, JSON.stringify(next));
  },

  async getBills(limit = 200) {
    const list = await readJson(KEYS.BILLS, []);
    return list.slice(0, limit);
  },

  async getPendingBills() {
    const list = await readJson(KEYS.BILLS, []);
    return list.filter((b) => b.syncStatus === 'pending');
  },

  async upsertBill(b) {
    const list = await readJson(KEYS.BILLS, []);
    const idx = list.findIndex((item) => item.clientTxnId === b.clientTxnId || item.id === b.id);
    if (idx >= 0) list[idx] = b;
    else list.unshift(b);
    await AsyncStorage.setItem(KEYS.BILLS, JSON.stringify(list));
  },

  async markBillsSynced(clientTxnIds, syncedAt) {
    if (!clientTxnIds.length) return;
    const set = new Set(clientTxnIds);
    const list = await readJson(KEYS.BILLS, []);
    const next = list.map((b) =>
      set.has(b.clientTxnId) ? { ...b, syncStatus: 'synced', syncedAt } : b
    );
    await AsyncStorage.setItem(KEYS.BILLS, JSON.stringify(next));
  },

  async getCustomers() {
    const list = await readJson(KEYS.CUSTOMERS, []);
    return [...list].sort((a, b) => (b.udhaarBalance || 0) - (a.udhaarBalance || 0));
  },

  async upsertCustomer(c) {
    const list = await readJson(KEYS.CUSTOMERS, []);
    const idx = list.findIndex((item) => item.id === c.id || item.phone === c.phone);
    if (idx >= 0) list[idx] = c;
    else list.unshift(c);
    await AsyncStorage.setItem(KEYS.CUSTOMERS, JSON.stringify(list));
  },

  async getUdhaarTxns() {
    return readJson(KEYS.UDHAAR_TXNS, []);
  },

  async insertUdhaarTxn(tx) {
    const list = await readJson(KEYS.UDHAAR_TXNS, []);
    list.unshift(tx);
    await AsyncStorage.setItem(KEYS.UDHAAR_TXNS, JSON.stringify(list));
  },

  async clearAllLocal() {
    await Promise.all([
      AsyncStorage.setItem(KEYS.PRODUCTS, JSON.stringify([])),
      AsyncStorage.setItem(KEYS.BILLS, JSON.stringify([])),
      AsyncStorage.setItem(KEYS.CUSTOMERS, JSON.stringify([])),
      AsyncStorage.setItem(KEYS.UDHAAR_TXNS, JSON.stringify([])),
    ]);
  },
};
