import { create } from 'zustand';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { sqliteDb } from '../services/sqlite';
import { SESSION_KEY, TOKEN_KEY, mobileApi, setSessionEndedHandler } from '../services/api';
import * as sync from '../services/sync';
import { counterOf, isOwnerUser, visibleBills } from '../utils/access';
import { DEFAULT_SHOP } from '../utils/demoData';
import { Alert } from '../utils/dialogs';
import { loadLang } from '../utils/i18n';
import { cleanPhone, toNumber } from '../utils/formatters';
import { barcodeVariants } from '../utils/products';

const BILLS_IN_MEMORY = 3000;

function reportRefused() {
  const [message] = sync.takeRefused();
  if (message) Alert.alert('Not accepted by the server', message);
}

/** Asks first, because signing in again needs the password. */
export async function confirmLogout() {
  const waiting = await sync.countPending();
  Alert.alert(
    'Sign Out?',
    waiting > 0
      ? `${waiting} item(s) are not uploaded yet. They stay on this phone and upload when you sign in again.`
      : 'You will need your mobile number and password to sign in again.',
    [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Sign Out', style: 'destructive', onPress: () => useAppStore.getState().logout() },
    ]
  );
}

export const useAppStore = create((set, get) => ({
  ready: false,
  user: null,
  shop: DEFAULT_SHOP,
  products: [],
  bills: [],
  customers: [],
  udhaarTxns: [],
  cashEntries: [],
  pendingCount: 0,

  async init() {
    setSessionEndedHandler(async (message) => {
      if (!get().user) return;
      await get().logout(); // unsynced work stays on the phone for the next sign-in
      Alert.alert('Signed out', message);
    });
    await loadLang();
    try {
      await get().reloadFromSqlite();
      set({ user: await sync.signedInUser() });
    } catch (err) {
      Alert.alert('Could not open saved data', `Please restart the app. (${err.message})`);
    }
    set({ ready: true });
    get().refreshInBackground();
  },

  /** Screens get only what the signed-in person may see: staff, their own counter's bills and no cash book. */
  async reloadFromSqlite() {
    const [user, shop, products, bills, customers, udhaarTxns, cashEntries, pendingCount] =
      await Promise.all([
        sync.signedInUser(),
        sqliteDb.getShop(),
        sqliteDb.getProducts(),
        sqliteDb.getBills(BILLS_IN_MEMORY),
        sqliteDb.getCustomers(),
        sqliteDb.getUdhaarTxns(),
        sync.loadCashEntries(),
        sync.countPending(),
      ]);
    set({
      shop,
      products,
      bills: user ? visibleBills(bills, user) : [],
      customers,
      udhaarTxns,
      cashEntries: user && isOwnerUser(user) ? cashEntries : [],
      pendingCount,
    });
  },

  async register({ ownerName, shopName, phone, gstin = '', password }) {
    const { data } = await mobileApi.register({
      ownerName: ownerName.trim(),
      shopName: shopName.trim(),
      phone: phone.trim(),
      gstin: gstin.trim().toUpperCase(),
      password,
    });
    return data;
  },

  /** Returns false when the person chose to keep another shop's unsynced data instead. */
  async login({ phone, password, confirmDiscard }) {
    const { data } = await mobileApi.login({ phone: phone.trim(), password });
    if (!(await sync.prepareDeviceForShop(data.shop?.businessId, confirmDiscard))) return false;
    await AsyncStorage.setItem(TOKEN_KEY, data.token);
    await AsyncStorage.setItem(SESSION_KEY, JSON.stringify(data.user));
    await sqliteDb.atomic(() => sqliteDb.saveShop({ ...DEFAULT_SHOP, ...data.shop }));

    // Load the shop's data, but let a slow connection finish it in the background
    await Promise.race([
      get().pullLatestFromCloud().catch(() => {}),
      new Promise((resolve) => setTimeout(resolve, 10000)),
    ]);
    await get().reloadFromSqlite();
    set({ user: data.user });
    return true;
  },

  async logout() {
    await AsyncStorage.multiRemove([TOKEN_KEY, SESSION_KEY]);
    set({ user: null });
  },

  /** Uploads pending work, then loads the latest data. Rejects when the server is unreachable. */
  async pullLatestFromCloud() {
    try {
      const pulled = await sync.pullFromCloud(get().reloadFromSqlite);
      if (pulled && isOwnerUser(await sync.signedInUser())) await sync.loadCashEntries({ refresh: true });
      return pulled;
    } finally {
      await get().reloadFromSqlite();
      reportRefused();
    }
  },

  /** On start, on return to the app, and every minute while something is waiting. */
  async refreshInBackground({ onlyIfPending = false } = {}) {
    if (!(await AsyncStorage.getItem(TOKEN_KEY))) return;
    if (onlyIfPending) {
      if ((await sync.countPending()) === 0) return;
      await sync.uploadPending().catch(() => {});
      await get().reloadFromSqlite();
      reportRefused();
      return;
    }
    // Picks up a counter or permission the owner changed since this person signed in
    const me = (await mobileApi.me().catch(() => null))?.data?.user;
    if (me && get().user) {
      const { _id, name, phone, role, assignedCounter, permissions, businessId } = me;
      const user = { id: _id, name, phone, role, assignedCounter, permissions, businessId };
      await AsyncStorage.setItem(SESSION_KEY, JSON.stringify(user));
      set({ user });
    }
    await get().pullLatestFromCloud().catch(() => {});
  },

  /** Asks the server for the shop as it is now, for example right after it renewed its plan. */
  async refreshShop() {
    const token = await AsyncStorage.getItem(TOKEN_KEY);
    if (!token) return get().shop;
    const { data } = await mobileApi.getShopProfile();
    if ((await AsyncStorage.getItem(TOKEN_KEY)) !== token) return get().shop;
    const shop = { ...DEFAULT_SHOP, ...data.shop };
    await sqliteDb.atomic(() => sqliteDb.saveShop(shop));
    set({ shop });
    return shop;
  },

  async updateShopProfile(payload) {
    const { data } = await mobileApi.updateShopProfile(payload);
    const shop = { ...DEFAULT_SHOP, ...data.shop };
    await sqliteDb.atomic(() => sqliteDb.saveShop(shop));
    set({ shop });
    return shop;
  },

  /** Shows a local change at once and uploads it; tells the user if the server refuses it. */
  async finishChange() {
    await get().reloadFromSqlite();
    const problem = await sync.uploadNow();
    if (problem) await get().pullLatestFromCloud().catch(() => {});
    else await get().reloadFromSqlite();
    if (problem) Alert.alert('Not accepted by the server', problem);
    return !problem;
  },

  async addCashEntry({ type, amount, note = '' }) {
    const num = Number(amount);
    await sync.saveCashEntry({
      type,
      amount: num,
      note: String(note || '').trim(),
      counterCode: counterOf(get().user),
    });
    await get().finishChange();
    await sync.loadCashEntries({ refresh: true });
    await get().reloadFromSqlite();
  },

  async deleteCashEntry(entry) {
    await sync.removeCashEntry(entry);
    await get().finishChange();
    await sync.loadCashEntries({ refresh: true });
    await get().reloadFromSqlite();
  },

  async saveProduct(product) {
    await sync.saveLocalProduct(product);
    get().finishChange();
  },

  async deleteProduct(product) {
    await sync.deleteLocalProduct(product);
    get().finishChange();
  },

  async bulkSaveProducts(productsList = []) {
    if (!productsList.length) return { savedCount: 0, syncedToCloud: false };
    const now = Date.now();
    const prepared = productsList.map((p, idx) => {
      const id = p.id || `prod-${now}-${idx}-${Math.random().toString(36).slice(2, 6)}`;
      const amount = (value) => toNumber(value) || 0; // unreadable text must not be stored
      const sellingPrice = amount(p.sellingPrice);
      const isLoose = Boolean(p.isLoose);
      return {
        id,
        clientId: id,
        name: String(p.name || '').trim(),
        nameHi: String(p.nameHi || '').trim(),
        sku: String(p.sku || `SKU-${String(now + idx).slice(-8)}`).trim(),
        barcode: String(p.barcode || '').trim(),
        category: p.category || (isLoose ? 'loose' : 'staples'),
        purchasePrice: amount(p.purchasePrice),
        sellingPrice,
        mrp: amount(p.mrp) || sellingPrice,
        gstPercent: amount(p.gstPercent),
        hsnCode: String(p.hsnCode || '').trim(),
        stock: amount(p.stock),
        lowStockThreshold: p.lowStockThreshold === undefined || p.lowStockThreshold === '' ? 10 : amount(p.lowStockThreshold),
        unit: p.unit || (isLoose ? 'kg' : 'packet'),
        isLoose,
        emoji: p.emoji || (isLoose ? '⚖️' : '📦'),
      };
    });

    await sync.saveLocalProducts(prepared);
    await get().finishChange();
    return { savedCount: prepared.length, syncedToCloud: (await sync.countPending()) === 0 };
  },

  async findProductByBarcode(code) {
    for (const variant of barcodeVariants(code)) {
      const product = await sqliteDb.findByBarcode(variant);
      if (product) return product;
    }
    return null;
  },

  /** Resolves as soon as the bill is safely on the phone; the upload runs behind the receipt. */
  async createBill(details) {
    const bill = await sync.saveNewBill({ ...details, counterCode: counterOf(get().user) });
    get().finishChange();
    return bill;
  },

  async returnBill(bill, reason = 'Customer return') {
    const updated = await sync.saveBillReturn(bill.clientTxnId, reason);
    get().finishChange();
    return updated;
  },

  /** Takes back some items. Returns { refund, back }, or null when nothing could be returned. */
  async returnItems(bill, lines, reason = 'Customer return') {
    const done = await sync.saveItemReturn(bill.clientTxnId, lines, reason);
    get().finishChange();
    return done;
  },

  async collectUdhaar({ customer, receivedAmount, mode, overpayAction }) {
    const result = await sync.saveUdhaarPayment({
      customer,
      received: Math.round(Number(receivedAmount) * 100) / 100,
      mode,
      overpayAction,
      counterCode: counterOf(get().user),
    });
    get().finishChange();
    return result;
  },

  async addCustomer({ name, phone }) {
    const cust = await sync.saveNewCustomer({ name: name.trim(), phone: cleanPhone(phone) });
    get().finishChange();
    return cust;
  },

  async adjustStock(details) {
    await sync.saveStockChange(details);
    return get().finishChange();
  },

  async addSupplier(supplier) {
    await sync.saveSupplier(supplier);
    return get().finishChange();
  },

  /** For the Sync button. Rejects when the server cannot be reached. */
  async syncPendingBills() {
    const before = await sync.countPending();
    const { failed } = await sync.uploadPending();
    sync.takeRefused(); // the caller shows these
    await get().pullLatestFromCloud();
    return { sent: Math.max(0, before - (await sync.countPending())), problem: failed[0]?.message };
  },
}));
