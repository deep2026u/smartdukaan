import { create } from 'zustand';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { sqliteDb } from '../services/sqlite';
import { mobileApi } from '../services/api';
import { DEFAULT_SHOP } from '../utils/demoData';
import { generateInvoiceNumber } from '../utils/formatters';

const SESSION_KEY = 'sd_mob_session';
const TOKEN_KEY = 'sd_mob_token';
const CASH_KEY = 'sd_mob_cash_entries';

export const useAppStore = create((set, get) => ({
  ready: false,
  user: null,
  shop: DEFAULT_SHOP,
  products: [],
  bills: [],
  customers: [],
  udhaarTxns: [],
  cashEntries: [],

  async init() {
    try {
      const [rawSession, rawCash] = await Promise.all([
        AsyncStorage.getItem(SESSION_KEY),
        AsyncStorage.getItem(CASH_KEY),
      ]);
      const user = rawSession ? JSON.parse(rawSession) : null;
      const cashEntries = rawCash ? JSON.parse(rawCash) : [];
      const [shop, products, bills, customers, udhaarTxns] = await Promise.all([
        sqliteDb.getShop(),
        sqliteDb.getProducts(200),
        sqliteDb.getBills(200),
        sqliteDb.getCustomers(),
        sqliteDb.getUdhaarTxns(),
      ]);
      set({ ready: true, user, shop, products, bills, customers, udhaarTxns, cashEntries });
    } catch {
      set({ ready: true });
    }
  },

  async reloadFromSqlite() {
    const [shop, products, bills, customers, udhaarTxns] = await Promise.all([
      sqliteDb.getShop(),
      sqliteDb.getProducts(200),
      sqliteDb.getBills(200),
      sqliteDb.getCustomers(),
      sqliteDb.getUdhaarTxns(),
    ]);
    set({ shop, products, bills, customers, udhaarTxns });
  },

  async register({ ownerName, shopName, phone, gstin = '', password }) {
    const { data } = await mobileApi.register({
      ownerName: ownerName.trim(),
      shopName: shopName.trim(),
      phone: phone.trim(),
      gstin: gstin.trim().toUpperCase(),
      password,
    });
    await sqliteDb.clearAllLocal();
    return data;
  },

  async login({ phone, password }) {
    const { data } = await mobileApi.login({ phone: phone.trim(), password });
    await AsyncStorage.setItem(TOKEN_KEY, data.token);
    await AsyncStorage.setItem(SESSION_KEY, JSON.stringify(data.user));
    await sqliteDb.clearAllLocal();

    const cloudShop = { ...DEFAULT_SHOP, ...data.shop };
    await sqliteDb.saveShop(cloudShop);

    try {
      await get().pullLatestFromCloud();
    } catch {
      // ignore offline hydrate error
    }

    await get().reloadFromSqlite();
    set({ user: data.user, shop: cloudShop });
    return data;
  },

  async logout() {
    await AsyncStorage.removeItem(TOKEN_KEY);
    await AsyncStorage.removeItem(SESSION_KEY);
    set({ user: null });
  },

  async pullLatestFromCloud() {
    const token = await AsyncStorage.getItem(TOKEN_KEY);
    if (!token) return false;

    const [shopRes, prodRes, billRes, custRes, cashRes] = await Promise.all([
      mobileApi.getShopProfile(),
      mobileApi.listProducts({ limit: 500 }),
      mobileApi.listBills(),
      mobileApi.listCustomers(),
      mobileApi.listCashEntries().catch(() => null),
    ]);

    if (shopRes.data?.shop) {
      await sqliteDb.saveShop({ ...DEFAULT_SHOP, ...shopRes.data.shop });
    }
    for (const p of prodRes.data?.items || []) {
      await sqliteDb.upsertProduct({ ...p, id: p.clientId || p._id });
    }
    for (const b of billRes.data?.bills || []) {
      await sqliteDb.upsertBill({
        ...b,
        id: b._id,
        createdAt: b.clientCreatedAt || b.createdAt,
        syncStatus: 'synced',
      });
    }
    for (const c of custRes.data?.customers || []) {
      await sqliteDb.upsertCustomer({ ...c, id: c._id });
    }
    if (cashRes?.data?.entries) {
      await AsyncStorage.setItem(CASH_KEY, JSON.stringify(cashRes.data.entries));
      set({ cashEntries: cashRes.data.entries });
    }
    await get().reloadFromSqlite();
    return true;
  },

  async addCashEntry({ type, amount, note = '' }) {
    const num = Number(amount);
    if (!num || num <= 0) return null;
    const { shop, cashEntries } = get();
    const payload = {
      type,
      category: type === 'opening' ? 'opening_float' : type === 'in' ? 'other_in' : 'expense',
      amount: num,
      note: String(note || '').trim(),
      counterCode: shop?.counterPrefix || 'OWNER',
    };
    let created = {
      _id: `cash-${Date.now()}`,
      ...payload,
      createdAt: new Date().toISOString(),
    };
    const token = await AsyncStorage.getItem(TOKEN_KEY);
    if (token) {
      try {
        const { data } = await mobileApi.createCashEntry(payload);
        if (data?.entry) created = data.entry;
      } catch {
        // save locally if offline
      }
    }
    const next = [created, ...(cashEntries || [])];
    await AsyncStorage.setItem(CASH_KEY, JSON.stringify(next));
    set({ cashEntries: next });
    return created;
  },

  async deleteCashEntry(id) {
    const { cashEntries } = get();
    const token = await AsyncStorage.getItem(TOKEN_KEY);
    if (token && !String(id).startsWith('cash-')) {
      await mobileApi.deleteCashEntry(id).catch(() => {});
    }
    const next = (cashEntries || []).filter((e) => e._id !== id);
    await AsyncStorage.setItem(CASH_KEY, JSON.stringify(next));
    set({ cashEntries: next });
  },

  async saveProduct(product) {
    const saved = { ...product, clientId: product.id };
    const token = await AsyncStorage.getItem(TOKEN_KEY);
    if (token) {
      try {
        const { data } = await mobileApi.saveProduct(saved);
        if (data?.product?._id) saved._id = data.product._id;
      } catch {
        // works offline in SQLite
      }
    }
    await sqliteDb.upsertProduct(saved);
    await get().reloadFromSqlite();
    return saved;
  },

  async deleteProduct(product) {
    const token = await AsyncStorage.getItem(TOKEN_KEY);
    if (token && (product?._id || /^[0-9a-fA-F]{24}$/.test(String(product?.id || '')))) {
      try {
        await mobileApi.deleteProduct(product._id || product.id);
      } catch {
        // delete locally anyway
      }
    }
    await sqliteDb.deleteProduct(product.id);
    await get().reloadFromSqlite();
  },

  async bulkSaveProducts(productsList = []) {
    if (!productsList.length) return { savedCount: 0, syncedToCloud: false };
    const now = Date.now();
    const prepared = productsList.map((p, idx) => {
      const id = p.id || `prod-${now}-${idx}-${Math.random().toString(36).slice(2, 6)}`;
      const sellingPrice = Number(p.sellingPrice || 0);
      const isLoose = Boolean(p.isLoose);
      return {
        id,
        clientId: id,
        name: String(p.name || '').trim(),
        nameHi: String(p.nameHi || '').trim(),
        sku: String(p.sku || `SKU-${String(now + idx).slice(-5)}`).trim(),
        barcode: String(p.barcode || '').trim(),
        category: p.category || (isLoose ? 'loose' : 'staples'),
        purchasePrice:
          p.purchasePrice !== undefined && p.purchasePrice !== ''
            ? Number(p.purchasePrice)
            : Math.round(sellingPrice * 0.85),
        sellingPrice,
        mrp: p.mrp !== undefined && p.mrp !== '' ? Number(p.mrp) : sellingPrice,
        gstPercent: Number(p.gstPercent || 0),
        hsnCode: String(p.hsnCode || '').trim(),
        stock: Number(p.stock || 0),
        lowStockThreshold: Number(p.lowStockThreshold || 10),
        unit: p.unit || (isLoose ? 'kg' : 'packet'),
        isLoose,
        emoji: p.emoji || (isLoose ? '⚖️' : '📦'),
      };
    });

    let syncedToCloud = false;
    const token = await AsyncStorage.getItem(TOKEN_KEY);
    if (token) {
      try {
        const { data } = await mobileApi.bulkImportProducts(prepared);
        const inserted = data?.products || [];
        const byClientId = new Map(inserted.map((doc) => [doc.clientId, doc._id]));
        for (let i = 0; i < prepared.length; i += 1) {
          const matchedId = byClientId.get(prepared[i].clientId) || inserted[i]?._id;
          if (matchedId) prepared[i]._id = matchedId;
        }
        syncedToCloud = true;
      } catch {
        // Save locally offline; user can pull/sync when back online
      }
    }

    await sqliteDb.bulkUpsertProducts(prepared);
    await get().reloadFromSqlite();
    return { savedCount: prepared.length, syncedToCloud };
  },

  async findProductByBarcode(code) {
    return sqliteDb.findByBarcode(code);
  },

  async createBill({ items, customer, payment, subtotal, gstTotal, grandTotal }) {
    const { shop, products, customers } = get();
    const seq = Number(shop?.invoiceSeq || 1);
    const prefix = shop?.counterPrefix || 'C1';
    const invoiceNumber = generateInvoiceNumber(prefix, seq);
    const now = new Date().toISOString();

    const bill = {
      id: `bill-${Date.now()}`,
      clientTxnId: `txn-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      invoiceNumber,
      counterCode: prefix,
      createdAt: now,
      customer,
      items,
      subtotal,
      gstTotal,
      grandTotal,
      payment,
      status: 'completed',
      syncStatus: 'pending',
      syncedAt: null,
    };

    // 1. Save locally to SQLite first (offline-safe)
    await sqliteDb.upsertBill(bill);

    // 2. Deduct stock in SQLite
    for (const item of items) {
      if (item.isManual) continue;
      const prod = products.find((p) => p.id === item.productId);
      if (prod) {
        const deduct = item.isLoose ? (item.weightGrams || 0) / 1000 : item.qty || 0;
        const nextStock = Math.max(0, Math.round((Number(prod.stock) - deduct) * 100) / 100);
        await sqliteDb.updateProductStock(prod.id, nextStock);
      }
    }

    // 3. Save/upsert customer in SQLite on every bill (and update Udhaar if credit bill)
    const rawPhone = String(customer?.phone || '').replace(/\D/g, '');
    if (rawPhone.length >= 10) {
      const cleanPhone = rawPhone.slice(-10);
      const isUdhaar = payment.mode === 'udhaar';
      const existing = customers.find((c) => c.phone === cleanPhone);
      const custId = existing?.id || `cust-${Date.now()}`;
      const nextBal = isUdhaar
        ? existing
          ? Math.round((Number(existing.udhaarBalance || 0) + grandTotal) * 100) / 100
          : grandTotal
        : Number(existing?.udhaarBalance || 0);

      await sqliteDb.upsertCustomer({
        id: custId,
        _id: existing?._id,
        name: customer.name?.trim() || existing?.name || 'Customer',
        phone: cleanPhone,
        udhaarBalance: nextBal,
        createdAt: existing?.createdAt || now,
      });

      if (isUdhaar) {
        await sqliteDb.insertUdhaarTxn({
          id: `udh-${Date.now()}`,
          customerId: custId,
          type: 'credit',
          amount: grandTotal,
          mode: 'udhaar',
          note: `Bill ${invoiceNumber}`,
          createdAt: now,
        });
      }
    }

    await sqliteDb.saveShop({ ...shop, invoiceSeq: seq + 1 });

    // 4. Push to MongoDB and mark synced ONLY if backend confirms
    const token = await AsyncStorage.getItem(TOKEN_KEY);
    if (token) {
      try {
        await mobileApi.syncBills([bill]);
        const syncedAt = new Date().toISOString();
        await sqliteDb.markBillsSynced([bill.clientTxnId], syncedAt);
        bill.syncStatus = 'synced';
        bill.syncedAt = syncedAt;
      } catch {
        // Remains 'pending' in SQLite
      }
    }

    await get().reloadFromSqlite();
    return bill;
  },

  async collectUdhaar({ customer, receivedAmount, mode, overpayAction }) {
    const due = Number(customer.udhaarBalance || 0);
    const received = Number(receivedAmount) || 0;
    const extra = Math.max(0, Math.round((received - due) * 100) / 100);
    const isOverpay = extra > 0;
    const now = new Date().toISOString();

    let recordedAmt = received;
    let nextBal = Math.round((due - received) * 100) / 100;
    let note = `Udhaar received (${mode.toUpperCase()})`;

    if (isOverpay && overpayAction === 'return_change') {
      recordedAmt = due;
      nextBal = 0;
      note = `Received ₹${received}, Settled ₹${due}, Returned ₹${extra} change`;
    } else if (isOverpay && overpayAction === 'keep_advance') {
      recordedAmt = received;
      nextBal = -extra;
      note = `Received ₹${received} (Settled ₹${due} + ₹${extra} Advance)`;
    }

    await sqliteDb.upsertCustomer({ ...customer, udhaarBalance: nextBal });
    await sqliteDb.insertUdhaarTxn({
      id: `udh-${Date.now()}`,
      customerId: customer.id,
      type: 'payment',
      amount: recordedAmt,
      mode,
      note,
      createdAt: now,
    });

    const token = await AsyncStorage.getItem(TOKEN_KEY);
    if (token && (customer._id || /^[0-9a-fA-F]{24}$/.test(customer.id))) {
      try {
        await mobileApi.collectUdhaar(customer._id || customer.id, {
          receivedAmount: received,
          mode,
          overpayAction,
          note,
        });
      } catch {
        // offline fallback
      }
    }

    await get().reloadFromSqlite();
    return { recordedAmt, extra, isOverpay };
  },

  async addCustomer({ name, phone, openingBalance = 0 }) {
    const cleanPhone = phone.replace(/\D/g, '').slice(-10);
    const now = new Date().toISOString();
    let cust = {
      id: `cust-${Date.now()}`,
      name: name.trim(),
      phone: cleanPhone,
      udhaarBalance: Number(openingBalance) || 0,
      createdAt: now,
    };

    const token = await AsyncStorage.getItem(TOKEN_KEY);
    if (token) {
      try {
        const { data } = await mobileApi.createCustomer(cust);
        if (data?.customer?._id) {
          cust = { ...data.customer, id: data.customer._id };
        }
      } catch {
        // offline fallback
      }
    }

    await sqliteDb.upsertCustomer(cust);
    await get().reloadFromSqlite();
    return cust;
  },

  async syncPendingBills() {
    const token = await AsyncStorage.getItem(TOKEN_KEY);
    if (!token) return 0;

    const pending = await sqliteDb.getPendingBills();
    if (pending.length > 0) {
      const { data } = await mobileApi.syncBills(pending);
      await sqliteDb.markBillsSynced(data.syncedIds || [], new Date().toISOString());
    }
    await get().pullLatestFromCloud();
    return pending.length;
  },

  async returnBill(bill, reason = 'Customer return') {
    if (!bill || bill.status === 'returned' || bill.status === 'cancelled') return null;
    const { products, customers } = get();
    const now = new Date().toISOString();
    const updatedBill = {
      ...bill,
      status: 'returned',
      returnReason: reason,
      returnedAt: now,
    };
    await sqliteDb.upsertBill(updatedBill);

    // Restore stock locally in SQLite
    for (const item of bill.items || []) {
      if (item.isManual || !item.productId) continue;
      const prod = products.find((p) => p.id === item.productId || p._id === item.productId);
      if (prod) {
        const restore = item.isLoose ? (item.weightGrams || 0) / 1000 : item.qty || 0;
        const nextStock = Math.round((Number(prod.stock || 0) + restore) * 100) / 100;
        await sqliteDb.updateProductStock(prod.id, nextStock);
      }
    }

    // Reverse Udhaar locally if credit bill
    if (bill.payment?.mode === 'udhaar' && bill.customer?.phone) {
      const cleanPhone = bill.customer.phone.replace(/\D/g, '').slice(-10);
      const cust = customers.find((c) => c.phone === cleanPhone);
      if (cust) {
        const nextBal = Math.round((Number(cust.udhaarBalance || 0) - Number(bill.grandTotal || 0)) * 100) / 100;
        await sqliteDb.upsertCustomer({ ...cust, udhaarBalance: nextBal });
        await sqliteDb.insertUdhaarTxn({
          id: `udh-ret-${Date.now()}`,
          customerId: cust.id,
          type: 'payment',
          amount: bill.grandTotal,
          mode: 'return_reversal',
          note: `Bill ${bill.invoiceNumber} returned`,
          createdAt: now,
        });
      }
    }

    const token = await AsyncStorage.getItem(TOKEN_KEY);
    if (token) {
      try {
        await mobileApi.returnBill(bill._id || bill.clientTxnId || bill.id, {
          status: 'returned',
          reason,
        });
      } catch {
        // offline fallback
      }
    }

    await get().reloadFromSqlite();
    return updatedBill;
  },
}));
