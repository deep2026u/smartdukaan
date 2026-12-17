import AsyncStorage from '@react-native-async-storage/async-storage';
import { DEFAULT_SHOP } from '../utils/demoData';

const KEYS = {
  PRODUCTS: 'sd_mob_products',
  BILLS: 'sd_mob_bills',
  CUSTOMERS: 'sd_mob_customers',
  UDHAAR_TXNS: 'sd_mob_udhaar_txns',
  SHOP: 'sd_mob_shop',
  SESSION: 'sd_mob_session',
};

function createDemoBills() {
  const now = Date.now();
  return [
    {
      id: 'bill-demo-1',
      clientTxnId: 'txn-demo-0001',
      invoiceNumber: 'SD-C1-2026-0001',
      createdAt: new Date(now - 3600 * 1000 * 3).toISOString(),
      customer: { name: 'Ramesh Verma', phone: '9811223344' },
      items: [
        {
          productId: 'prod-1',
          name: 'Aashirvaad Chakki Atta 5kg',
          unit: 'packet',
          isLoose: false,
          qty: 1,
          sellingPrice: 245,
          gstPercent: 0,
          lineTotal: 245,
        },
        {
          productId: 'prod-2',
          name: 'Tata Salt Iodized 1kg',
          unit: 'packet',
          isLoose: false,
          qty: 2,
          sellingPrice: 27,
          gstPercent: 0,
          lineTotal: 54,
        },
      ],
      subtotal: 299,
      gstTotal: 0,
      grandTotal: 299,
      payment: { mode: 'upi', status: 'paid', cashAmount: 0, upiAmount: 299, cardAmount: 0 },
      status: 'completed',
      syncStatus: 'synced',
    },
    {
      id: 'bill-demo-2',
      clientTxnId: 'txn-demo-0002',
      invoiceNumber: 'SD-C1-2026-0002',
      createdAt: new Date(now - 3600 * 1000 * 1.5).toISOString(),
      customer: { name: 'Sunita Devi', phone: '9899112233' },
      items: [
        {
          productId: 'prod-5',
          name: 'Amul Taaza Milk 500ml',
          unit: 'packet',
          isLoose: false,
          qty: 3,
          sellingPrice: 28,
          gstPercent: 0,
          lineTotal: 84,
        },
      ],
      subtotal: 84,
      gstTotal: 0,
      grandTotal: 84,
      payment: { mode: 'cash', status: 'paid', cashAmount: 84, upiAmount: 0, cardAmount: 0 },
      status: 'completed',
      syncStatus: 'pending',
    },
  ];
}

function createDemoCustomers() {
  const now = Date.now();
  return [
    {
      id: 'cust-1',
      name: 'Vikram Singh',
      phone: '9811998877',
      udhaarBalance: 450,
      createdAt: new Date(now - 86400 * 1000 * 5).toISOString(),
    },
    {
      id: 'cust-2',
      name: 'Kavita Sharma',
      phone: '9899445566',
      udhaarBalance: 185,
      createdAt: new Date(now - 86400 * 1000 * 2).toISOString(),
    },
  ];
}

async function readJson(key, fallback) {
  const raw = await AsyncStorage.getItem(key);
  if (!raw) return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export async function ensureSeeded() {
  const [prods, bills, custs, shop] = await Promise.all([
    readJson(KEYS.PRODUCTS, null),
    readJson(KEYS.BILLS, null),
    readJson(KEYS.CUSTOMERS, null),
    readJson(KEYS.SHOP, null),
  ]);

  if (!prods) await AsyncStorage.setItem(KEYS.PRODUCTS, JSON.stringify([]));
  if (!bills) await AsyncStorage.setItem(KEYS.BILLS, JSON.stringify([]));
  if (!custs) await AsyncStorage.setItem(KEYS.CUSTOMERS, JSON.stringify([]));
  if (!shop) await AsyncStorage.setItem(KEYS.SHOP, JSON.stringify({ ...DEFAULT_SHOP, invoiceSeq: 1 }));
}

export const storage = {
  getProducts: () => readJson(KEYS.PRODUCTS, []),
  saveProducts: (list) => AsyncStorage.setItem(KEYS.PRODUCTS, JSON.stringify(list)),
  getBills: () => readJson(KEYS.BILLS, []),
  saveBills: (list) => AsyncStorage.setItem(KEYS.BILLS, JSON.stringify(list)),
  getCustomers: () => readJson(KEYS.CUSTOMERS, []),
  saveCustomers: (list) => AsyncStorage.setItem(KEYS.CUSTOMERS, JSON.stringify(list)),
  getUdhaarTxns: () => readJson(KEYS.UDHAAR_TXNS, []),
  saveUdhaarTxns: (list) => AsyncStorage.setItem(KEYS.UDHAAR_TXNS, JSON.stringify(list)),
  getShop: () => readJson(KEYS.SHOP, DEFAULT_SHOP),
  saveShop: (shop) => AsyncStorage.setItem(KEYS.SHOP, JSON.stringify(shop)),
  getSession: () => readJson(KEYS.SESSION, null),
  saveSession: (user) => AsyncStorage.setItem(KEYS.SESSION, JSON.stringify(user)),
  clearSession: () => AsyncStorage.removeItem(KEYS.SESSION),
};
