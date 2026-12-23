import AsyncStorage from '@react-native-async-storage/async-storage';
import { sqliteDb as store } from './sqlite';
import { SESSION_KEY, TOKEN_KEY, mobileApi } from './api';
import { billCounter, counterOf, isOwnerUser } from '../utils/access';
import { DEFAULT_SHOP } from '../utils/demoData';
import { itemQuantity, refundOf, takeItemsOff, udhaarOnBill } from '../utils/billMath';
import { cleanPhone, generateInvoiceNumber, localDay, round2, round3 } from '../utils/formatters';

/*
 * Everything is saved on the phone first and uploaded afterwards, in the order it was made.
 * Each record carries a clientTxnId, so the server recognises anything sent twice.
 * The web app does the same in frontend/src/services/db.js; keep the rules in step.
 */

const CASH_KEY = 'sd_mob_cash_entries';
const BILL_HISTORY_DAYS = 92;
const BILLS_PER_BATCH = 20;

export const newTxnId = (prefix) =>
  `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
export const isClosed = (bill) => bill.status === 'returned' || bill.status === 'cancelled';
const isOnServer = (bill) => Boolean(bill.syncedAt || bill._id);
/** Items that came back after the bill was uploaded, and that the server has not heard of yet. */
const unsentReturns = (bill) => (isOnServer(bill) ? (bill.returns || []).slice(bill.returnsSent || 0) : []);

// Raised whenever local or server data changes, so a pull can tell its answer is out of date
let localVersion = 0;

/** One all-or-nothing change to the data on this phone. */
async function change(task) {
  return store.atomic(async () => {
    const result = await task();
    localVersion += 1; // before the next atomic step can look at it
    return result;
  });
}

async function pendingWork() {
  const [bills, outbox] = await Promise.all([store.getPendingBills(), store.getOutbox()]);
  return { bills, changes: outbox.filter((c) => c.status === 'pending') };
}

/** The person signed in on this phone, or null. */
export async function signedInUser() {
  try {
    return JSON.parse(await AsyncStorage.getItem(SESSION_KEY));
  } catch {
    return null;
  }
}

export async function countPending() {
  const { bills, changes } = await pendingWork();
  return bills.length + changes.length;
}

/**
 * Gets local data ready for the shop that is signing in.
 * Same shop: everything stays, including work not uploaded yet.
 * Different shop: the old data is removed. If some of it was never uploaded,
 * confirmDiscard(count, shopName) decides; answering false cancels the sign-in.
 */
export async function prepareDeviceForShop(businessId, confirmDiscard) {
  const current = await store.getShop();
  if (businessId && current.businessId === businessId) return true;
  const pending = await countPending();
  if (pending > 0 && !(await confirmDiscard(pending, current.name || 'another shop'))) return false;
  await change(() => store.clearAllLocal());
  await AsyncStorage.removeItem(CASH_KEY);
  return true;
}

/* ---------------------------- Local changes ---------------------------- */

async function moveLocalStock(items, direction) {
  for (const item of items || []) {
    if (item.isManual || !item.productId) continue;
    const prod = await store.getProduct(item.productId);
    if (!prod) continue;
    const next = Number(prod.stock || 0) + itemQuantity(item) * direction;
    await store.updateProductStock(prod.id, round3(next));
  }
}

const DEVICE_KEY = 'sd_mob_device_id';

/** Gets this phone's own number in the shop, which keeps its bill numbers apart from other devices'. */
async function ensureDeviceNo(timeout) {
  if ((await store.getMeta('deviceNo')) || !(await AsyncStorage.getItem(TOKEN_KEY))) return;
  let id = await AsyncStorage.getItem(DEVICE_KEY);
  if (!id) {
    id = newTxnId('phone');
    await AsyncStorage.setItem(DEVICE_KEY, id);
  }
  const res = await mobileApi.registerDevice(id, timeout).catch(() => null);
  if (res?.data?.deviceNo) await store.atomic(() => store.setMeta('deviceNo', res.data.deviceNo));
}

/**
 * C1D2-26-0001 is counter C1 on device 2; GST allows at most 16 characters. Until the server has
 * given a device number, phones use their older series ("C1M", "OWM").
 */
async function nextInvoiceNumber(counterCode) {
  const deviceNo = await store.getMeta('deviceNo');
  if (deviceNo) {
    const counter = counterCode === 'OWNER' ? 'OW' : counterCode.toUpperCase().replace(/[^A-Z0-9]/g, '') || 'C1';
    const own = `${counter.slice(0, 6 - String(deviceNo).length)}D${deviceNo}`;
    const thisYear = new Date().getFullYear();
    const head = `${own}-${String(thisYear).slice(2)}-`;
    const { invoiceSeqs } = await store.getShop();
    const last = Math.max(await store.highestInvoiceSeq(head), Number(invoiceSeqs?.[thisYear]?.[own] || 0));
    return `${head}${String(last + 1).padStart(4, '0')}`;
  }
  const base = counterCode === 'OWNER' ? 'OW' : counterCode.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const series = `${base || 'C1'}M`;
  const year = new Date().getFullYear();
  const shop = await store.getShop();
  const used = Math.max(
    await store.highestInvoiceSeq(`SD-${series}-${year}-`),
    Number(shop.invoiceSeqs?.[year]?.[series] || 0)
  );
  return generateInvoiceNumber(series, used + 1);
}

/** Saves a finished bill with its stock, customer and Udhaar changes. */
export async function saveNewBill({ counterCode, customer, payment, totals }) {
  await ensureDeviceNo(3000);
  return change(async () => {
    const items = [];
    for (const item of totals.items) {
      // Profit must not change when the purchase price does
      const cost = item.isManual ? 0 : Number((await store.getProduct(item.productId))?.purchasePrice || 0);
      items.push(cost > 0 ? { ...item, costPrice: cost } : item);
    }
    const createdAt = new Date().toISOString();
    const phone = cleanPhone(customer?.phone);
    const name = String(customer?.name || '').trim();
    const bill = {
      id: newTxnId('bill'),
      clientTxnId: newTxnId('txn'),
      invoiceNumber: await nextInvoiceNumber(counterCode),
      counterCode,
      createdAt,
      customer: { name, phone },
      items,
      subtotal: totals.subtotal,
      itemDiscountTotal: totals.itemDiscountTotal,
      billDiscountAmount: totals.billDiscountAmount,
      gstTotal: totals.gstTotal,
      gstMode: totals.gstMode,
      roundOff: totals.roundOff,
      grandTotal: totals.grandTotal,
      payment,
      status: 'completed',
      syncStatus: 'pending',
      syncedAt: null,
    };
    await store.putBill(bill);
    await moveLocalStock(items, -1);

    if (phone) {
      const credit = round2(udhaarOnBill(bill));
      const existing = await store.getCustomerByPhone(phone);
      const cust = {
        ...(existing || { id: newTxnId('cust'), phone, createdAt }),
        name: name || existing?.name || 'Customer',
        udhaarBalance: round2(Number(existing?.udhaarBalance || 0) + credit),
      };
      await store.putCustomer(cust);
      if (credit > 0) {
        await store.putUdhaarTxn({
          id: newTxnId('udh'),
          clientTxnId: `bill:${bill.clientTxnId}`,
          customerId: cust.id,
          type: 'credit',
          amount: credit,
          mode: 'udhaar',
          counterCode,
          note: `Bill ${bill.invoiceNumber}`,
          createdAt,
        });
      }
    }
    return bill;
  });
}

/** Marks a bill returned. It goes back to 'pending' so the return is uploaded too. */
export function saveBillReturn(clientTxnId, reason) {
  return change(async () => {
    const bill = await store.getBillByTxn(clientTxnId);
    if (!bill || isClosed(bill)) return null;
    const returnedAt = new Date().toISOString();
    const updated = {
      ...bill,
      status: 'returned',
      returnReason: reason,
      returnedAt,
      syncStatus: 'pending',
    };
    await store.putBill(updated);
    await moveLocalStock(bill.items, 1);

    const credit = round2(udhaarOnBill(bill));
    const phone = cleanPhone(bill.customer?.phone);
    const cust = credit > 0 && phone ? await store.getCustomerByPhone(phone) : null;
    if (cust) {
      await store.putCustomer({
        ...cust,
        udhaarBalance: round2(Number(cust.udhaarBalance || 0) - credit),
      });
      await store.putUdhaarTxn({
        id: newTxnId('udh-ret'),
        clientTxnId: `return:${bill.clientTxnId}`,
        customerId: cust.id,
        type: 'payment',
        amount: credit,
        mode: 'return_reversal',
        counterCode: bill.counterCode,
        note: `Bill ${bill.invoiceNumber} returned`,
        createdAt: returnedAt,
      });
    }
    return updated;
  });
}

/**
 * Takes some items back: they leave the bill, go into stock, and their price comes off the Udhaar
 * first and is then given back. `lines` are { productId, sellingPrice, qty or weightGrams }.
 * Returns { refund, back }, or null when nothing could be returned.
 */
export async function saveItemReturn(clientTxnId, lines, reason) {
  const before = await store.getBillByTxn(clientTxnId);
  if (!before || isClosed(before)) return null;
  if (takeItemsOff(before, lines)?.all) {
    const back = refundOf(before);
    return (await saveBillReturn(clientTxnId, reason)) && { refund: before.grandTotal, back };
  }
  return change(async () => {
    const bill = await store.getBillByTxn(clientTxnId);
    const result = isClosed(bill) ? null : takeItemsOff(bill, lines);
    if (!result || result.all) return null;
    const { items, refund, back } = result;
    const entry = { returnId: newTxnId('ret'), items, refund, back, reason, at: new Date().toISOString() };
    await store.putBill({
      ...bill,
      ...result.changes,
      returns: [...(bill.returns || []), entry],
      syncStatus: 'pending',
    });
    await moveLocalStock(items, 1);

    const phone = cleanPhone(bill.customer?.phone);
    const cust = back.udhaar > 0 && phone ? await store.getCustomerByPhone(phone) : null;
    if (cust) {
      await store.putCustomer({ ...cust, udhaarBalance: round2(Number(cust.udhaarBalance || 0) - back.udhaar) });
      const given = isOnServer(bill)
        ? null
        : (await store.getUdhaarTxns()).find((t) => t.clientTxnId === `bill:${clientTxnId}` && !t._id);
      // Not uploaded yet: the server will only ever see the smaller Udhaar
      if (given) await store.putUdhaarTxn({ ...given, amount: round2(given.amount - back.udhaar) });
      else {
        await store.putUdhaarTxn({
          id: newTxnId('udh-ret'),
          clientTxnId: `return:${clientTxnId}:${entry.returnId}`,
          customerId: cust.id,
          type: 'payment',
          amount: back.udhaar,
          mode: 'return_reversal',
          counterCode: bill.counterCode,
          note: `Items returned from bill ${bill.invoiceNumber}`,
          createdAt: entry.at,
        });
      }
    }
    return { refund, back };
  });
}

export function saveUdhaarPayment({ customer, received, mode, overpayAction, counterCode }) {
  return change(async () => {
    const phone = cleanPhone(customer.phone);
    const cust = (await store.getCustomerByPhone(phone)) || customer;
    const due = Math.max(0, Number(cust.udhaarBalance || 0));
    const extra = round2(Math.max(0, received - due));
    const keepAdvance = extra > 0 && overpayAction === 'keep_advance';
    const recordedAmt = extra > 0 && !keepAdvance ? due : received;
    if (recordedAmt <= 0) throw new Error('This customer has no pending Udhaar.');

    let note = `Udhaar received (${mode.toUpperCase()})`;
    if (keepAdvance) note = `Received ₹${received} (Settled ₹${due} + ₹${extra} Advance)`;
    else if (extra > 0) note = `Received ₹${received}, Settled ₹${due}, Returned ₹${extra} change`;

    const clientTxnId = newTxnId('pay');
    const paidAt = new Date().toISOString();
    await store.putCustomer({
      ...cust,
      udhaarBalance: round2(Number(cust.udhaarBalance || 0) - recordedAmt),
    });
    await store.putUdhaarTxn({
      id: clientTxnId,
      clientTxnId,
      customerId: cust.id,
      type: 'payment',
      amount: recordedAmt,
      mode,
      counterCode,
      note,
      createdAt: paidAt,
    });
    await store.addOutbox({
      kind: 'udhaarPayment',
      payload: { phone, receivedAmount: received, mode, overpayAction, note, clientTxnId, paidAt, counterCode },
      effect: { udhaar: { phone, delta: -recordedAmt } },
    });
    return { recordedAmt, extra, isOverpay: extra > 0 };
  });
}

export function saveNewCustomer({ name, phone }) {
  return change(async () => {
    const existing = await store.getCustomerByPhone(phone);
    if (existing) throw new Error(`${existing.name} already uses this mobile number.`);
    const cust = {
      id: newTxnId('cust'),
      name,
      phone,
      udhaarBalance: 0,
      createdAt: new Date().toISOString(),
    };
    await store.putCustomer(cust);
    await store.addOutbox({
      kind: 'customerCreate',
      payload: { name, phone, udhaarBalance: 0, clientTxnId: newTxnId('open') },
    });
    return cust;
  });
}

export function saveLocalProduct(product) {
  return change(async () => {
    const saved = { ...product, clientId: product.id };
    const before = await store.getProduct(product.id);
    await store.putProducts([saved]);
    const payload = { ...saved };
    // Editing a price must not undo what other counters sold meanwhile
    if (before?._id && Number(before.stock) === Number(saved.stock)) delete payload.stock;
    // Staff do not see purchase prices, so an empty one must not erase the real one
    if (!payload.purchasePrice && !isOwnerUser(await signedInUser())) delete payload.purchasePrice;
    await store.addOutbox({ kind: 'productSave', payload });
    return saved;
  });
}

export function saveLocalProducts(products) {
  return change(async () => {
    await store.putProducts(products);
    for (let i = 0; i < products.length; i += 500) {
      await store.addOutbox({ kind: 'productBulk', payload: { products: products.slice(i, i + 500) } });
    }
  });
}

export function deleteLocalProduct(product) {
  return change(async () => {
    await store.deleteProduct(product.id);
    await store.addOutbox({ kind: 'productDelete', payload: { id: product._id || product.id } });
  });
}

export function saveStockChange({ productId, type, quantity, batchNo, expiryDate, note }) {
  return change(async () => {
    const prod = await store.getProduct(productId);
    if (!prod) throw new Error('This product no longer exists.');
    const delta = type === 'purchase' || type === 'adjustment' ? quantity : -quantity;
    await store.updateProductStock(
      prod.id,
      // Goods taken out stop at zero; goods coming in first fill what was sold without stock
      Math.max(delta > 0 ? -Infinity : Math.min(0, Number(prod.stock || 0)), round3(Number(prod.stock || 0) + delta))
    );
    await store.addOutbox({
      kind: 'stockAdjust',
      payload: {
        productId: prod._id || prod.id,
        type,
        quantity,
        batchNo,
        expiryDate: expiryDate || null,
        note,
        clientTxnId: newTxnId('mov'),
      },
      effect: { stock: { productId: prod.id, delta } },
    });
  });
}

export function saveSupplier(supplier) {
  return change(() =>
    store.addOutbox({ kind: 'supplierCreate', payload: { ...supplier, clientTxnId: newTxnId('sup') } })
  );
}

/* -------------------------------- Upload -------------------------------- */

/** Servers before December 2026 find a customer only by _id, and one added here has none until the next pull. */
async function serverCustomerId(phone) {
  const local = await store.getCustomerByPhone(phone);
  if (local?._id) return local._id;
  const { data } = await mobileApi.listCustomers();
  return data.customers.find((c) => cleanPhone(c.phone) === phone)?._id || phone;
}

const SENDERS = {
  productSave: (p) => mobileApi.saveProduct(p),
  productBulk: (p) => mobileApi.bulkImportProducts(p.products),
  productDelete: (p) => mobileApi.deleteProduct(p.id),
  customerCreate: (p) => mobileApi.createCustomer({ ...p, merge: true }),
  udhaarPayment: async ({ phone, ...body }) => mobileApi.collectUdhaar(await serverCustomerId(phone), body),
  supplierCreate: (p) => mobileApi.createSupplier(p),
  // App versions before 1.2.0 saved 'damage', which older servers do not know
  stockAdjust: (p) => mobileApi.adjustStock({ ...p, type: p.type === 'damage' ? 'damaged' : p.type }),
  cashCreate: (p) => mobileApi.createCashEntry(p),
  cashDelete: (p) => mobileApi.deleteCashEntry(p.id),
};

let refused = [];

/** What the server refused for good since the last call, so background uploads can tell the user too. */
export function takeRefused() {
  const list = refused;
  refused = [];
  return list;
}

/** Worth trying again later: no connection, signed out, shop on hold, or a server problem. */
function isTemporary(err) {
  const status = err.response?.status;
  if (!status || status === 401 || status === 408 || status === 429 || status >= 500) return true;
  return status === 403 && String(err.response.data?.code || '').startsWith('SHOP_');
}

/**
 * Uploads bills and returns. Servers before December 2026 answer without `failed` and take no
 * notice of a return in here, so a bill is always sent as sold first and its return after that.
 */
async function postBills(bills) {
  const isReturnedOffline = (b) => isClosed(b) && !isOnServer(b);
  const { data } = await mobileApi.syncBills(
    bills.map((b) => (isReturnedOffline(b) ? { ...b, status: 'completed' } : b))
  );
  const saved = bills.filter((b) => (data.syncedIds || []).includes(b.clientTxnId));

  if (Array.isArray(data.failed)) {
    const returned = saved.filter(isReturnedOffline);
    if (returned.length === 0) return data;
    const second = (await mobileApi.syncBills(returned)).data;
    const notReturned = new Set(second.failed.map((f) => f.clientTxnId));
    return {
      syncedIds: data.syncedIds.filter((id) => !notReturned.has(id)),
      failed: [...data.failed, ...second.failed],
    };
  }
  for (const b of saved.filter(isClosed)) {
    await mobileApi.returnBill(b.clientTxnId, { status: b.status, reason: b.returnReason }).catch((err) => {
      if (err.response?.status !== 400) throw err; // 400: it was returned before
    });
  }
  return data;
}

async function sendBills(bills) {
  let data;
  try {
    data = await postBills(bills);
  } catch (err) {
    data = err.response?.data;
    if (!Array.isArray(data?.failed)) {
      // e.g. billing permission removed: keep the bills, let other changes through
      if (!isTemporary(err)) return { synced: 0, failed: [{ message: data?.message }], stop: false };
      throw err;
    }
  }

  const syncedIds = new Set(data.syncedIds || []);
  const errors = new Map((data.failed || []).map((f) => [f.clientTxnId, f.message]));
  const syncedAt = new Date().toISOString();
  await change(async () => {
    for (const sent of bills) {
      const now = await store.getBillByTxn(sent.clientTxnId);
      if (!now) continue;
      if (syncedIds.has(sent.clientTxnId)) {
        // Returned while this upload was running: the return still has to go out
        const sentReturns = (sent.returns || []).length;
        const done = now.status === sent.status && (now.returns || []).length === sentReturns;
        await store.putBill({
          ...now,
          syncedAt,
          returnsSent: sentReturns,
          syncError: '',
          syncStatus: done ? 'synced' : 'pending',
        });
      } else if (errors.has(sent.clientTxnId)) {
        await store.putBill({ ...now, syncError: errors.get(sent.clientTxnId) });
      }
    }
  });
  return {
    synced: syncedIds.size,
    failed: data.failed || [],
    stop: (data.failed || []).some((f) => f.retry),
  };
}

async function runUpload() {
  const result = { syncedCount: 0, failed: [] };
  if (!(await AsyncStorage.getItem(TOKEN_KEY))) return result;

  const { bills, changes } = await pendingWork();
  // Order matters: a new product must exist before its bill, and a bill before its payment
  const steps = [
    ...bills.map((bill) => ({
      at: isOnServer(bill) ? bill.returnedAt || unsentReturns(bill)[0]?.at || bill.createdAt : bill.createdAt,
      bill,
    })),
    ...changes.map((item) => ({ at: item.createdAt, item })),
  ].sort((a, b) => String(a.at).localeCompare(String(b.at)) || (a.item?.seq || 0) - (b.item?.seq || 0));

  for (let i = 0; i < steps.length; ) {
    if (steps[i].bill) {
      const batch = [];
      while (steps[i]?.bill && batch.length < BILLS_PER_BATCH) {
        batch.push(steps[i].bill);
        i += 1;
      }
      const sent = await sendBills(batch);
      result.syncedCount += sent.synced;
      result.failed.push(...sent.failed);
      if (sent.stop) break;
      continue;
    }

    const { item } = steps[i];
    i += 1;
    try {
      await SENDERS[item.kind](item.payload);
      await change(() => store.deleteOutbox(item.seq));
    } catch (err) {
      if (isTemporary(err)) throw err;
      // The server refused it for good. Keep a record, stop retrying, and tell the user.
      const message = err.response?.data?.message || 'Change was not accepted';
      await change(() => store.rejectOutbox(item.seq, message));
      result.failed.push({ message });
      refused.push(message);
    }
  }
  return result;
}

let uploadInFlight = null;

/** Uploads pending work. Safe to repeat. Rejects when the server cannot be reached. */
export function uploadPending() {
  if (!uploadInFlight) {
    uploadInFlight = runUpload().finally(() => {
      uploadInFlight = null;
    });
  }
  return uploadInFlight;
}

/** Uploads right after a user action. Resolves to a message to show, or null when all is well. */
export async function uploadNow() {
  try {
    // An upload already running may have started before this change was saved
    if (uploadInFlight) await uploadInFlight.catch(() => {});
    const { failed } = await uploadPending();
    const missed = takeRefused(); // also what the upload before this one could not send
    return failed.length ? failed[0].message || 'The server did not accept this.' : missed[0] || null;
  } catch {
    return null; // stays queued and is retried
  }
}

/* ------------------------------- Download ------------------------------- */

async function fetchAllProducts() {
  const all = [];
  let afterId = '';
  for (;;) {
    const { data } = await mobileApi.listProducts({ limit: 1000, afterId });
    all.push(...data.items);
    if (!data.hasMore) return all;
    afterId = data.items[data.items.length - 1]._id;
  }
}

/** What pending work has already changed on this phone but the server's numbers do not include. */
async function pendingEffects() {
  const { bills, changes } = await pendingWork();
  const stock = new Map();
  const udhaar = new Map();
  const txnIds = new Set();
  const savedProducts = new Set();
  const deletedProducts = new Set();
  const add = (map, key, n) => key && map.set(String(key), (map.get(String(key)) || 0) + n);

  for (const bill of bills) {
    const known = isOnServer(bill);
    const sign = !known && !isClosed(bill) ? -1 : known && isClosed(bill) ? 1 : 0;
    txnIds.add(`bill:${bill.clientTxnId}`).add(`return:${bill.clientTxnId}`);
    for (const r of unsentReturns(bill)) {
      txnIds.add(`return:${bill.clientTxnId}:${r.returnId}`);
      for (const item of r.items) if (!item.isManual) add(stock, item.productId, itemQuantity(item));
      add(udhaar, cleanPhone(bill.customer?.phone), -Number(r.back?.udhaar || 0));
    }
    if (!sign) continue;
    for (const item of bill.items || []) {
      if (!item.isManual) add(stock, item.productId, sign * itemQuantity(item));
    }
    add(udhaar, cleanPhone(bill.customer?.phone), -sign * udhaarOnBill(bill));
  }
  for (const { kind, payload, effect } of changes) {
    if (payload.clientTxnId) txnIds.add(payload.clientTxnId);
    if (effect?.stock) add(stock, effect.stock.productId, effect.stock.delta);
    if (effect?.udhaar) add(udhaar, effect.udhaar.phone, effect.udhaar.delta);
    if (kind === 'productSave') savedProducts.add(payload.id);
    if (kind === 'productBulk') payload.products.forEach((p) => savedProducts.add(p.id));
    if (kind === 'productDelete') deletedProducts.add(payload.id);
  }
  return { stock, udhaar, txnIds, savedProducts, deletedProducts };
}

const PRODUCT_FIELDS = [
  '_id', 'name', 'nameHi', 'sku', 'barcode', 'category', 'purchasePrice', 'sellingPrice', 'mrp',
  'gstPercent', 'hsnCode', 'stock', 'lowStockThreshold', 'unit', 'isLoose', 'emoji', 'imageUrl',
];
const isSame = (a, b, fields) => fields.every((f) => (a[f] || '') === (b[f] || ''));

async function saveCloudProducts(cloud, pending) {
  const local = new Map((await store.getProducts()).map((p) => [p.id, p]));
  const cloudIds = new Set();
  const changed = [];
  for (const p of cloud) {
    const id = p.clientId || p._id;
    cloudIds.add(id);
    if (pending.deletedProducts.has(id) || pending.deletedProducts.has(p._id)) continue;
    if (pending.savedProducts.has(id)) continue; // our newer edit is on its way
    const delta = (pending.stock.get(id) || 0) + (id === p._id ? 0 : pending.stock.get(p._id) || 0);
    // Staff are not sent purchase prices; keep the owner's when both use this phone
    const purchasePrice = p.purchasePrice ?? local.get(id)?.purchasePrice;
    const row = { ...p, id, purchasePrice, stock: round3(Number(p.stock || 0) + delta) };
    // Writing only what changed keeps billing responsive with thousands of products
    if (!local.has(id) || !isSame(local.get(id), row, PRODUCT_FIELDS)) changed.push(row);
  }
  await store.putProducts(changed);

  const tried = new Set((await store.getOutbox()).map((c) => c.payload.id));
  for (const p of local.values()) {
    if (cloudIds.has(p.id) || pending.savedProducts.has(p.id)) continue;
    // Has an _id but is gone from the server: deleted on another device.
    // No _id: saved offline by app 1.0.0, which never uploaded it.
    if (p._id) await store.deleteProduct(p.id);
    else if (!tried.has(p.id)) {
      await store.addOutbox({ kind: 'productSave', payload: { ...p, clientId: p.id } });
    }
  }
}

async function saveCloudCustomers(cloudCustomers, cloudTxns, pending) {
  const localByPhone = new Map((await store.getCustomers()).map((c) => [cleanPhone(c.phone), c]));
  const newIdOf = new Map();
  for (const c of cloudCustomers) {
    const phone = cleanPhone(c.phone);
    const local = localByPhone.get(phone);
    const row = {
      ...c,
      id: c._id,
      phone,
      udhaarBalance: round2(Number(c.udhaarBalance || 0) + (pending.udhaar.get(phone) || 0)),
    };
    if (local && local.id !== c._id) newIdOf.set(local.id, c._id);
    if (!local || !isSame(local, row, ['id', '_id', 'name', 'udhaarBalance'])) await store.putCustomer(row);
  }

  if (!cloudTxns) return;
  const localTxns = await store.getUdhaarTxns();
  const known = new Set(localTxns.map((t) => t.id));
  for (const t of cloudTxns) {
    // Udhaar entries never change once made
    if (!known.has(t._id)) await store.putUdhaarTxn({ ...t, id: t._id, customerId: String(t.customerId || '') });
  }
  for (const t of localTxns) {
    if (t._id) continue;
    // Entries without a clientTxnId come from app 1.0.0 and are replaced by the server's copy
    if (!t.clientTxnId || !pending.txnIds.has(t.clientTxnId)) await store.deleteUdhaarTxn(t.id);
    else if (newIdOf.has(t.customerId)) {
      await store.putUdhaarTxn({ ...t, customerId: newIdOf.get(t.customerId) });
    }
  }
}

async function saveCloudBills(cloudBills) {
  for (const b of cloudBills) {
    const local = await store.getBillByTxn(b.clientTxnId);
    // Returned here, not uploaded yet: keep our version
    const hasUnsent = local?.syncStatus === 'pending' && (isClosed(local) || unsentReturns(local).length > 0);
    if (hasUnsent && !isClosed(b)) continue;
    await store.putBill({
      ...b,
      id: local?.id || b._id,
      createdAt: b.clientCreatedAt || b.createdAt,
      syncStatus: 'synced',
      syncedAt: b.syncedAt || b.updatedAt || b.createdAt,
      returnsSent: (b.returns || []).length,
    });
  }
}

/** Fetches only bills changed since the last pull; the first pull brings recent history. */
async function pullBills(isCurrent) {
  const user = await signedInUser();
  const counter = counterOf(user);
  const isMine = (b) =>
    isOwnerUser(user) || billCounter(b) === counter || b.invoiceNumber?.startsWith(`SD-${counter}M-`);
  // Staff get fewer bills than the owner, so on a shared phone each keeps their own place
  const key = isOwnerUser(user) ? 'billsSince' : `billsSince:${counter}`;
  const savedSince = await store.getMeta(key);
  let cursor = {
    // Two minutes of overlap covers bills that were still being saved during the last pull
    since: new Date(
      savedSince ? new Date(savedSince).getTime() - 120000 : Date.now() - BILL_HISTORY_DAYS * 86400000
    ).toISOString(),
    afterId: '',
  };
  for (;;) {
    const { data } = await mobileApi.listBills({ ...cursor, limit: 200 });
    if (!(await isCurrent())) return;
    await change(async () => {
      await saveCloudBills(data.bills.filter(isMine)); // servers before December 2026 send every counter
      if (data.cursor) await store.setMeta(key, data.cursor.since);
    });
    if (!data.hasMore) return;
    cursor = data.cursor;
  }
}

async function runPull(onProgress) {
  const token = await AsyncStorage.getItem(TOKEN_KEY);
  if (!token) return false;
  // Someone may sign out, or into another shop, while a slow request is running
  const isCurrent = async () => (await AsyncStorage.getItem(TOKEN_KEY)) === token;

  await ensureDeviceNo();
  await uploadPending().catch(() => {});

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const startedAt = localVersion;
    const [shopRes, cloudProducts, custRes, udhRes] = await Promise.all([
      mobileApi.getShopProfile(),
      fetchAllProducts(),
      mobileApi.listCustomers(),
      mobileApi.listUdhaarTransactions().catch(() => null),
    ]);
    if (!(await isCurrent())) return false;
    const applied = await store.atomic(async () => {
      await store.saveShop({ ...DEFAULT_SHOP, ...shopRes.data.shop });
      // A sale made or uploaded meanwhile makes these numbers stale: ask again
      if (localVersion !== startedAt) return false;
      const pending = await pendingEffects();
      await saveCloudProducts(cloudProducts, pending);
      await saveCloudCustomers(custRes.data.customers, udhRes?.data?.transactions, pending);
      return true;
    });
    if (applied) break;
  }
  await onProgress?.(); // products can be sold before the bill history arrives
  await pullBills(isCurrent);
  return true;
}

let pullInFlight = null;

/** Uploads pending work, then refreshes shop, products, customers and bills from the server. */
export function pullFromCloud(onProgress) {
  if (!pullInFlight) {
    pullInFlight = runPull(onProgress).finally(() => {
      pullInFlight = null;
    });
  }
  return pullInFlight;
}

/* ------------------------------- Cash book ------------------------------- */

export function saveCashEntry({ type, amount, note, counterCode }) {
  return change(() =>
    store.addOutbox({
      kind: 'cashCreate',
      payload: {
        type,
        category: type === 'opening' ? 'opening_float' : type === 'in' ? 'other_in' : 'expense',
        amount,
        note,
        counterCode,
        entryDate: localDay(),
        clientTxnId: newTxnId('cash'),
      },
    })
  );
}

export function removeCashEntry(entry) {
  return change(() =>
    entry.outboxSeq
      ? store.deleteOutbox(entry.outboxSeq) // never left this phone
      : store.addOutbox({ kind: 'cashDelete', payload: { id: entry._id } })
  );
}

/** Cash entries from the server (or the last copy of them) plus those waiting to upload. */
export async function loadCashEntries({ refresh = false } = {}) {
  let cloud = [];
  try {
    cloud = JSON.parse(await AsyncStorage.getItem(CASH_KEY)) || [];
  } catch {
    // unreadable copy: start empty
  }
  if (refresh) {
    const res = await mobileApi.listCashEntries().catch(() => null);
    if (res?.data?.entries) {
      cloud = res.data.entries;
      await AsyncStorage.setItem(CASH_KEY, JSON.stringify(cloud));
    }
  }
  const { changes } = await pendingWork();
  const deleted = new Set(changes.filter((c) => c.kind === 'cashDelete').map((c) => c.payload.id));
  const added = changes
    .filter((c) => c.kind === 'cashCreate')
    .map((c) => ({ ...c.payload, _id: c.payload.clientTxnId, outboxSeq: c.seq, createdAt: c.createdAt }))
    .reverse();
  return [...added, ...cloud.filter((e) => !deleted.has(e._id))];
}
