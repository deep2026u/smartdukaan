import AsyncStorage from '@react-native-async-storage/async-storage';
import { DEFAULT_SHOP } from '../utils/demoData';

// Browser twin of sqlite.js, used by `expo start --web`. Keep the two interfaces identical.
const KEYS = {
  PRODUCTS: 'sd_mob_products',
  BILLS: 'sd_mob_bills',
  CUSTOMERS: 'sd_mob_customers',
  UDHAAR_TXNS: 'sd_mob_udhaar_txns',
  OUTBOX: 'sd_mob_outbox',
  META: 'sd_mob_meta',
  SHOP: 'sd_mob_shop',
};

async function read(key, fallback) {
  try {
    return JSON.parse(await AsyncStorage.getItem(key)) ?? fallback;
  } catch {
    return fallback;
  }
}
const write = (key, value) => AsyncStorage.setItem(key, JSON.stringify(value));

/** Replaces the rows `isSame` matches with `row`, keeping the position of the first match. */
async function put(key, row, isSame) {
  const list = await read(key, []);
  const at = list.findIndex(isSame);
  if (at < 0) await write(key, [row, ...list]);
  else await write(key, list.map((r, i) => (i === at ? row : r)).filter((r) => r === row || !isSame(r)));
}
async function remove(key, isGone) {
  await write(key, (await read(key, [])).filter((r) => !isGone(r)));
}
const newestFirst = (a, b) => String(b.createdAt).localeCompare(String(a.createdAt));

let queue = Promise.resolve();

export const sqliteDb = {
  atomic(task) {
    const run = queue.then(task);
    queue = run.catch(() => {});
    return run;
  },

  getShop: () => read(KEYS.SHOP, { ...DEFAULT_SHOP }),
  saveShop: (shop) => write(KEYS.SHOP, shop),

  async getMeta(key) {
    return (await read(KEYS.META, {}))[key] ?? null;
  },
  async setMeta(key, value) {
    await write(KEYS.META, { ...(await read(KEYS.META, {})), [key]: value });
  },

  getProducts: () => read(KEYS.PRODUCTS, []),
  async getProduct(id) {
    return (await read(KEYS.PRODUCTS, [])).find((p) => p.id === id || p._id === id) || null;
  },
  async findByBarcode(code) {
    const clean = String(code || '').trim().toLowerCase();
    if (!clean) return null;
    const list = await read(KEYS.PRODUCTS, []);
    return list.find((p) => p.barcode?.toLowerCase() === clean || p.sku?.toLowerCase() === clean) || null;
  },
  async putProducts(products) {
    const rows = new Map(products.map((p) => [p.id, p]));
    const list = (await read(KEYS.PRODUCTS, [])).map((p) => {
      const next = rows.get(p.id) || p;
      rows.delete(p.id);
      return next;
    });
    await write(KEYS.PRODUCTS, [...[...rows.values()].reverse(), ...list]);
  },
  async updateProductStock(id, nextStock) {
    const stock = Math.max(0, Number(nextStock) || 0);
    const list = await read(KEYS.PRODUCTS, []);
    await write(KEYS.PRODUCTS, list.map((p) => (p.id === id ? { ...p, stock } : p)));
  },
  deleteProduct: (id) => remove(KEYS.PRODUCTS, (p) => p.id === id),

  async getBills(limit) {
    return (await read(KEYS.BILLS, [])).sort(newestFirst).slice(0, limit);
  },
  async getBillByTxn(clientTxnId) {
    return (await read(KEYS.BILLS, [])).find((b) => b.clientTxnId === clientTxnId) || null;
  },
  async getPendingBills() {
    const list = await read(KEYS.BILLS, []);
    return list.filter((b) => b.syncStatus === 'pending').sort((a, b) => newestFirst(b, a));
  },
  async highestInvoiceSeq(head) {
    return (await read(KEYS.BILLS, [])).reduce(
      (max, { invoiceNumber = '' }) =>
        invoiceNumber.startsWith(head) ? Math.max(max, Number(invoiceNumber.slice(head.length)) || 0) : max,
      0
    );
  },
  putBill: (bill) =>
    put(KEYS.BILLS, bill, (b) => b.id === bill.id || b.clientTxnId === bill.clientTxnId),

  async getCustomers() {
    return (await read(KEYS.CUSTOMERS, [])).sort((a, b) => (b.udhaarBalance || 0) - (a.udhaarBalance || 0));
  },
  async getCustomerByPhone(phone) {
    return (await read(KEYS.CUSTOMERS, [])).find((c) => c.phone === phone) || null;
  },
  putCustomer: (cust) => put(KEYS.CUSTOMERS, cust, (c) => c.id === cust.id || c.phone === cust.phone),

  async getUdhaarTxns() {
    return (await read(KEYS.UDHAAR_TXNS, [])).sort(newestFirst);
  },
  putUdhaarTxn: (tx) => put(KEYS.UDHAAR_TXNS, tx, (t) => t.id === tx.id),
  deleteUdhaarTxn: (id) => remove(KEYS.UDHAAR_TXNS, (t) => t.id === id),

  getOutbox: () => read(KEYS.OUTBOX, []),
  async addOutbox({ kind, payload, effect = null }) {
    const list = await read(KEYS.OUTBOX, []);
    // The last number used is remembered, so a sent change's number is never given out again
    const seq = Number((await this.getMeta('outboxSeq')) || 0) + 1;
    await this.setMeta('outboxSeq', seq);
    const createdAt = new Date().toISOString();
    await write(KEYS.OUTBOX, [...list, { seq, kind, payload, effect, status: 'pending', error: '', createdAt }]);
  },
  async rejectOutbox(seq, error) {
    const list = await read(KEYS.OUTBOX, []);
    await write(KEYS.OUTBOX, list.map((c) => (c.seq === seq ? { ...c, status: 'rejected', error } : c)));
  },
  deleteOutbox: (seq) => remove(KEYS.OUTBOX, (c) => c.seq === seq),

  async clearAllLocal() {
    await Promise.all(Object.values(KEYS).map((key) => AsyncStorage.removeItem(key)));
  },
};
