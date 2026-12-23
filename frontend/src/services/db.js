import Dexie from 'dexie';
import {
  billApi,
  cashApi,
  customerApi,
  inventoryApi,
  productApi,
  shopApi,
} from './api';
import { billCounter, counterOf, isOwnerUser } from '../utils/access';
import { itemQuantity, refundOf, takeItemsOff, udhaarOnBill } from '../utils/billMath';
import { cleanPhone, generateInvoiceNumber, localDay, round2, round3 } from '../utils/formatters';

export const db = new Dexie('SmartDukaanPOS');

db.version(1).stores({
  products: 'id, barcode, sku, category, name, stock',
  bills: 'id, clientTxnId, invoiceNumber, createdAt, syncStatus',
  heldBills: 'id, createdAt',
  shopProfile: 'id',
  meta: 'key',
});

db.version(2).stores({
  products: 'id, barcode, sku, category, name, stock',
  bills: 'id, clientTxnId, invoiceNumber, createdAt, syncStatus, status',
  heldBills: 'id, createdAt',
  shopProfile: 'id',
  customers: 'id, phone, name, udhaarBalance',
  udhaarTransactions: 'id, customerId, createdAt, type',
  meta: 'key',
});

db.version(3).stores({
  products: 'id, barcode, sku, category, name, stock',
  bills: 'id, clientTxnId, invoiceNumber, createdAt, syncStatus, status',
  heldBills: 'id, createdAt',
  shopProfile: 'id',
  customers: 'id, phone, name, udhaarBalance',
  udhaarTransactions: 'id, customerId, createdAt, type',
  suppliers: 'id, name, phone',
  stockMovements: 'id, productId, type, expiryDate, createdAt',
  meta: 'key',
});

// v4: changes made on this device that the server has not confirmed yet
db.version(4).stores({
  outbox: '++seq, kind, status',
});

export const SHOP_ROW_ID = 'shop-demo-1';
const CASH_CACHE_KEY = 'sd_cash_entries';
const BILL_HISTORY_DAYS = 92;
const BILLS_PER_BATCH = 20;

export const newTxnId = (prefix) =>
  `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
const isClosed = (bill) => bill.status === 'returned' || bill.status === 'cancelled';
/** True once the server has stored this bill, whatever happened to it on this device since. */
const isOnServer = (bill) => Boolean(bill.syncedAt || bill._id);
/** Items that came back after the bill was uploaded, and that the server has not heard of yet. */
const unsentReturns = (bill) => (isOnServer(bill) ? (bill.returns || []).slice(bill.returnsSent || 0) : []);

export const DEFAULT_SHOP = {
  id: 'shop-demo-1',
  businessId: '',
  name: '',
  address: '',
  phone: '',
  gstin: '',
  upiId: '',
  counterPrefix: 'C1',
  invoiceSeq: 1,
  setupCompleted: false,
  stateName: '',
  gstEnabled: false,
};

export async function ensureSeeded() {
  // Purge any previously seeded demo records once
  if (!localStorage.getItem('sd_demo_purged_v1')) {
    await db.transaction(
      'rw',
      db.products,
      db.bills,
      db.heldBills,
      db.customers,
      db.udhaarTransactions,
      async () => {
        const prods = await db.products.toArray();
        const demoProdIds = prods.filter((p) => p.id?.startsWith('prod-')).map((p) => p.id);
        if (demoProdIds.length) await db.products.bulkDelete(demoProdIds);

        const bills = await db.bills.toArray();
        const demoBillIds = bills.filter((b) => b.id?.startsWith('bill-demo-')).map((b) => b.id);
        if (demoBillIds.length) await db.bills.bulkDelete(demoBillIds);

        const custs = await db.customers.toArray();
        const demoCustIds = custs
          .filter((c) => ['cust-1', 'cust-2', 'cust-3'].includes(c.id))
          .map((c) => c.id);
        if (demoCustIds.length) await db.customers.bulkDelete(demoCustIds);

        const txns = await db.udhaarTransactions.toArray();
        const demoTxnIds = txns
          .filter((t) => ['udh-1', 'udh-2'].includes(t.id))
          .map((t) => t.id);
        if (demoTxnIds.length) await db.udhaarTransactions.bulkDelete(demoTxnIds);
      }
    );
    localStorage.setItem('sd_demo_purged_v1', '1');
  }

  const shopCount = await db.shopProfile.count();
  if (shopCount === 0) {
    await db.shopProfile.put(DEFAULT_SHOP);
  }

  await dedupeCustomersAndBills();
}

/**
 * Removes duplicate customer rows (by 10-digit phone) and duplicate bill rows (by clientTxnId / _id)
 * from IndexedDB, preferring cloud-backed records (_id).
 */
export async function dedupeCustomersAndBills() {
  await db.transaction('rw', db.customers, db.bills, async () => {
    const allCusts = await db.customers.toArray();
    const byPhone = new Map();
    const custIdsToDelete = [];
    for (const c of allCusts) {
      const phoneKey = String(c.phone || '').replace(/\D/g, '').slice(-10);
      if (!phoneKey) continue;
      const prev = byPhone.get(phoneKey);
      if (!prev) {
        byPhone.set(phoneKey, c);
      } else {
        // Prefer cloud record (_id present or id === _id) over local cust-* record
        const prevIsCloud = Boolean(prev._id && prev.id === prev._id);
        const currIsCloud = Boolean(c._id && c.id === c._id);
        if (currIsCloud && !prevIsCloud) {
          custIdsToDelete.push(prev.id);
          byPhone.set(phoneKey, c);
        } else {
          custIdsToDelete.push(c.id);
        }
      }
    }
    if (custIdsToDelete.length) {
      await db.customers.bulkDelete(custIdsToDelete);
    }

    const allBills = await db.bills.toArray();
    const byTxn = new Map();
    const billIdsToDelete = [];
    for (const b of allBills) {
      const key = b.clientTxnId || b._id || b.id;
      if (!key) continue;
      const prev = byTxn.get(key);
      if (!prev) {
        byTxn.set(key, b);
      } else {
        const prevSynced = prev.syncStatus === 'synced' || Boolean(prev._id);
        const currSynced = b.syncStatus === 'synced' || Boolean(b._id);
        if (currSynced && !prevSynced) {
          billIdsToDelete.push(prev.id);
          byTxn.set(key, b);
        } else {
          billIdsToDelete.push(b.id);
        }
      }
    }
    if (billIdsToDelete.length) {
      await db.bills.bulkDelete(billIdsToDelete);
    }
  });
}

export async function clearAllLocalData() {
  const tables = [
    db.products,
    db.bills,
    db.heldBills,
    db.customers,
    db.udhaarTransactions,
    db.suppliers,
    db.stockMovements,
    db.outbox,
    db.meta,
  ];
  await db.transaction('rw', tables, () => Promise.all(tables.map((table) => table.clear())));
  localStorage.removeItem(CASH_CACHE_KEY);
}

/** Bills and other changes on this device that the server does not have yet. */
export async function countPending() {
  const [bills, changes] = await Promise.all([
    db.bills.where('syncStatus').equals('pending').count(),
    db.outbox.where('status').equals('pending').count(),
  ]);
  return bills + changes;
}

/**
 * Gets local data ready for the shop that is signing in.
 * Same shop: everything stays, including bills not uploaded yet.
 * Different shop: the old shop's data is removed. If some of it was never uploaded,
 * confirmDiscard(count, shopName) decides; returning false cancels the sign-in.
 */
export async function prepareDeviceForShop(businessId, confirmDiscard) {
  const current = await db.shopProfile.get(SHOP_ROW_ID);
  if (businessId && current?.businessId === businessId) return true;
  const pending = await countPending();
  if (pending > 0 && !confirmDiscard(pending, current?.name || 'another shop')) return false;
  await clearAllLocalData();
  return true;
}

/* ------------------------------------------------------------------ */
/* Billing                                                            */
/* ------------------------------------------------------------------ */

async function findProduct(productId) {
  return (
    (await db.products.get(productId)) ||
    (await db.products.filter((p) => p._id === productId).first())
  );
}

async function moveLocalStock(items, direction) {
  for (const item of items || []) {
    if (item.isManual || !item.productId) continue;
    const prod = await findProduct(item.productId);
    if (!prod) continue;
    const next = Number(prod.stock || 0) + itemQuantity(item) * direction;
    await db.products.update(prod.id, { stock: round3(next) });
  }
}

function deviceId() {
  let id = localStorage.getItem('sd_device_id');
  if (!id) {
    id = newTxnId('web');
    localStorage.setItem('sd_device_id', id);
  }
  return id;
}

/** Gets this browser's own number in the shop, which keeps its bill numbers apart from other devices'. */
async function ensureDeviceNo(timeout) {
  if (await db.meta.get('deviceNo')) return;
  if (!navigator.onLine || !localStorage.getItem('sd_token')) return;
  const res = await shopApi.registerDevice(deviceId(), timeout).catch(() => null);
  if (res?.data?.deviceNo) await db.meta.put({ key: 'deviceNo', no: res.data.deviceNo });
}

/**
 * Next number in this device's series, above every number this device or the server has seen.
 * C1D2-26-0001 is counter C1 on device 2; GST allows at most 16 characters. Until the server has
 * given a device number, the older SD-C1-2026-0001 is used.
 */
async function nextInvoiceNumber(counterCode) {
  const counter = String(counterCode).toUpperCase().replace(/[^A-Z0-9]/g, '') || 'C1';
  const year = new Date().getFullYear();
  const deviceNo = (await db.meta.get('deviceNo'))?.no;
  const series = deviceNo
    ? `${(counter === 'OWNER' ? 'OW' : counter).slice(0, 6 - String(deviceNo).length)}D${deviceNo}`
    : counter;
  const head = deviceNo ? `${series}-${String(year).slice(2)}-` : `SD-${series}-${year}-`;
  const used = await db.bills.where('invoiceNumber').startsWith(head).keys();
  const shop = await db.shopProfile.get(SHOP_ROW_ID);
  const highest = used.reduce(
    (max, number) => Math.max(max, Number(String(number).slice(head.length)) || 0),
    Number(shop?.invoiceSeqs?.[year]?.[series] || 0)
  );
  return deviceNo ? `${head}${String(highest + 1).padStart(4, '0')}` : generateInvoiceNumber(series, highest + 1);
}

/** Saves a finished bill on this device, with its stock, customer and Udhaar changes. */
export async function createLocalBill({ totals, customer, payment, counterCode }) {
  const createdAt = new Date().toISOString();
  const phone = cleanPhone(customer?.phone);
  const name = String(customer?.name || '').trim();
  await ensureDeviceNo(3000);

  const bill = await db.transaction(
    'rw',
    [db.bills, db.products, db.shopProfile, db.customers, db.udhaarTransactions, db.meta],
    async () => {
      const items = [];
      for (const { availableStock, ...item } of totals.items) {
        // Profit must not change when the purchase price does
        const cost = item.isManual ? 0 : Number((await findProduct(item.productId))?.purchasePrice || 0);
        items.push(cost > 0 ? { ...item, costPrice: cost } : item);
      }
      const record = {
        id: newTxnId('bill'),
        clientTxnId: newTxnId('txn'),
        invoiceNumber: await nextInvoiceNumber(counterCode),
        counterCode,
        createdAt,
        customer: { name, phone: phone || String(customer?.phone || '').trim() },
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
      await db.bills.add(record);
      await moveLocalStock(record.items, -1);

      if (phone) {
        const credit = round2(udhaarOnBill(record));
        const existing = await db.customers.where('phone').equals(phone).first();
        const cust = {
          ...(existing || { id: newTxnId('cust'), phone, createdAt }),
          name: name && name !== 'Walk-in Customer' ? name : existing?.name || 'Customer',
          udhaarBalance: round2(Number(existing?.udhaarBalance || 0) + credit),
        };
        await db.customers.put(cust);
        if (credit > 0) {
          await db.udhaarTransactions.put({
            id: newTxnId('udh'),
            clientTxnId: `bill:${record.clientTxnId}`,
            customerId: cust.id,
            type: 'credit',
            amount: credit,
            mode: 'udhaar',
            counterCode,
            note: `Bill ${record.invoiceNumber}`,
            createdAt,
          });
        }
      }
      return record;
    }
  );
  localVersion += 1;
  return bill;
}

/**
 * Cancels or returns a bill, restoring inventory stock and reversing Udhaar if applicable.
 * The bill goes back to 'pending' so the return reaches the server on the next sync.
 */
export async function returnOrCancelBill(billId, status = 'returned', reason = 'Customer return') {
  const updated = await db.transaction(
    'rw',
    [db.bills, db.products, db.customers, db.udhaarTransactions],
    async () => {
      const bill = await db.bills.get(billId);
      if (!bill || isClosed(bill)) return null;
      const returnedAt = new Date().toISOString();
      const changes = { status, returnReason: reason, returnedAt, syncStatus: 'pending' };
      await db.bills.update(billId, changes);
      await moveLocalStock(bill.items, 1);

      const credit = round2(udhaarOnBill(bill));
      const phone = cleanPhone(bill.customer?.phone);
      const cust = credit > 0 && phone && (await db.customers.where('phone').equals(phone).first());
      if (cust) {
        await db.customers.update(cust.id, {
          udhaarBalance: round2(Number(cust.udhaarBalance || 0) - credit),
        });
        await db.udhaarTransactions.put({
          id: newTxnId('udh-ret'),
          clientTxnId: `return:${bill.clientTxnId}`,
          customerId: cust.id,
          type: 'payment',
          amount: credit,
          mode: 'return_reversal',
          counterCode: bill.counterCode,
          note: `Bill ${bill.invoiceNumber} ${status}`,
          createdAt: returnedAt,
        });
      }
      return { ...bill, ...changes };
    }
  );
  localVersion += 1;
  return updated;
}

/**
 * Takes some items back: they leave the bill, go into stock, and their price comes off the Udhaar
 * first and is then given back. `lines` are { productId, sellingPrice, qty or weightGrams }.
 * Returns { bill, refund, back }, or null when nothing could be returned.
 */
export async function returnBillItems(billId, lines, reason = 'Customer return') {
  const preview = await db.bills.get(billId);
  if (!preview || isClosed(preview)) return null;
  if (takeItemsOff(preview, lines)?.all) {
    const back = refundOf(preview);
    const bill = await returnOrCancelBill(billId, 'returned', reason);
    return bill && { bill, refund: preview.grandTotal, back };
  }
  const done = await db.transaction(
    'rw',
    [db.bills, db.products, db.customers, db.udhaarTransactions],
    async () => {
      const bill = await db.bills.get(billId);
      const result = isClosed(bill) ? null : takeItemsOff(bill, lines);
      if (!result || result.all) return null;
      const at = new Date().toISOString();
      const entry = {
        returnId: newTxnId('ret'),
        items: result.items,
        refund: result.refund,
        back: result.back,
        reason,
        at,
      };
      const updated = {
        ...bill,
        ...result.changes,
        returns: [...(bill.returns || []), entry],
        syncStatus: 'pending',
      };
      await db.bills.put(updated);
      await moveLocalStock(result.items, 1);

      const credit = result.back.udhaar;
      const phone = cleanPhone(bill.customer?.phone);
      const cust = credit > 0 && phone && (await db.customers.where('phone').equals(phone).first());
      if (cust) {
        await db.customers.update(cust.id, { udhaarBalance: round2(Number(cust.udhaarBalance || 0) - credit) });
        const givenTxn = `bill:${bill.clientTxnId}`;
        const given = isOnServer(bill)
          ? null
          : await db.udhaarTransactions.filter((t) => t.clientTxnId === givenTxn && !t._id).first();
        // Not uploaded yet: the server will only ever see the smaller Udhaar
        if (given) await db.udhaarTransactions.update(given.id, { amount: round2(given.amount - credit) });
        else {
          await db.udhaarTransactions.put({
            id: newTxnId('udh-ret'),
            clientTxnId: `return:${bill.clientTxnId}:${entry.returnId}`,
            customerId: cust.id,
            type: 'payment',
            amount: credit,
            mode: 'return_reversal',
            counterCode: bill.counterCode,
            note: `Items returned from bill ${bill.invoiceNumber}`,
            createdAt: at,
          });
        }
      }
      return { bill: updated, refund: result.refund, back: result.back };
    }
  );
  localVersion += 1;
  return done;
}

/* ------------------------------------------------------------------ */
/* Upload: everything made on this device goes out in the order made  */
/* ------------------------------------------------------------------ */

const SENDERS = {
  productSave: (p) => productApi.save(p),
  productBulk: (p) => productApi.bulkImport(p.products),
  productDelete: (p) => productApi.remove(p.id),
  customerCreate: (p) => customerApi.create({ ...p, merge: true }),
  udhaarPayment: ({ phone, ...body }) => customerApi.collectUdhaar(phone, body),
  supplierCreate: (p) => inventoryApi.createSupplier(p),
  stockAdjust: (p) => inventoryApi.adjustStock(p),
  cashCreate: (p) => cashApi.create(p),
  cashDelete: (p) => cashApi.remove(p.id),
};

// Raised whenever local or server data changes, so a pull can tell its answer is out of date
let localVersion = 0;

/**
 * Queues a change for the server. `effect` says what it already did locally, so that a pull
 * arriving before the upload does not undo it on screen:
 * { stock: { productId, delta } } or { udhaar: { phone, delta } }.
 */
export async function queueChange(kind, payload, effect = null) {
  await db.outbox.add({
    kind,
    payload,
    effect,
    status: 'pending',
    createdAt: new Date().toISOString(),
  });
  localVersion += 1;
  window.dispatchEvent(new Event('sd:pending-changed'));
}

/** Worth trying again later: no connection, signed out, shop on hold, or a server problem. */
function isTemporary(err) {
  const status = err.response?.status;
  if (!status || status === 401 || status === 408 || status === 429 || status >= 500) return true;
  return status === 403 && String(err.response.data?.code || '').startsWith('SHOP_');
}

async function sendBills(bills) {
  let data;
  try {
    ({ data } = await billApi.syncBatch(bills));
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
  // Raised before and after: a pull that sees these bills as uploaded must know its stock is old
  localVersion += 1;
  await db.transaction('rw', db.bills, async () => {
    for (const sent of bills) {
      if (syncedIds.has(sent.clientTxnId)) {
        const now = await db.bills.get(sent.id);
        // Returned while this upload was running: the return still has to go out
        const sentReturns = (sent.returns || []).length;
        const done = now?.status === sent.status && (now?.returns || []).length === sentReturns;
        await db.bills.update(sent.id, {
          syncedAt,
          returnsSent: sentReturns,
          syncError: '',
          ...(done ? { syncStatus: 'synced' } : {}),
        });
      } else if (errors.has(sent.clientTxnId)) {
        await db.bills.update(sent.id, { syncError: errors.get(sent.clientTxnId) });
      }
    }
  });
  localVersion += 1;
  return {
    synced: syncedIds.size,
    failed: data.failed || [],
    stop: (data.failed || []).some((f) => f.retry),
  };
}

async function runUpload() {
  const result = { syncedCount: 0, offline: false, failed: [] };
  if (!navigator.onLine) return { ...result, offline: true };
  if (!localStorage.getItem('sd_token')) return { ...result, signedOut: true };

  const [bills, changes] = await Promise.all([
    db.bills.where('syncStatus').equals('pending').toArray(),
    db.outbox.where('status').equals('pending').toArray(),
  ]);
  // Order matters: a new product must exist before its bill, and a bill before its payment
  const steps = [
    ...bills.map((bill) => ({
      at: isOnServer(bill) ? bill.returnedAt || unsentReturns(bill)[0]?.at || bill.createdAt : bill.createdAt,
      bill,
    })),
    ...changes.map((change) => ({ at: change.createdAt, change })),
  ].sort((a, b) => String(a.at).localeCompare(String(b.at)) || (a.change?.seq || 0) - (b.change?.seq || 0));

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

    const { change } = steps[i];
    i += 1;
    try {
      await SENDERS[change.kind](change.payload);
      await db.outbox.delete(change.seq);
    } catch (err) {
      if (isTemporary(err)) throw err;
      // The server refused it for good. Keep a record, stop retrying, and tell the user.
      const message = err.response?.data?.message || 'Change was not accepted';
      await db.outbox.update(change.seq, { status: 'rejected', error: message });
      result.failed.push({ message });
    }
    localVersion += 1;
  }
  return result;
}

let uploadInFlight = null;

/**
 * Uploads pending bills and changes. Safe to call at any time and to repeat: the server
 * recognises everything by id. Rejects when the server cannot be reached.
 */
export function syncPendingBillsToServer() {
  if (!uploadInFlight) {
    uploadInFlight = runUpload().finally(() => {
      uploadInFlight = null;
      window.dispatchEvent(new Event('sd:pending-changed'));
    });
  }
  return uploadInFlight;
}

/** Uploads right after a user action. Resolves to a message to show, or null when all is well. */
export async function uploadNow() {
  try {
    // An upload already running may have started before this change was queued
    if (uploadInFlight) await uploadInFlight.catch(() => {});
    const { failed } = await syncPendingBillsToServer();
    return failed[0]?.message || null;
  } catch {
    return null; // stays queued and is retried
  }
}

/* ------------------------------------------------------------------ */
/* Download                                                           */
/* ------------------------------------------------------------------ */

async function fetchAllProducts() {
  const all = [];
  let afterId = '';
  for (;;) {
    const { data } = await productApi.list({ limit: 1000, afterId });
    all.push(...data.items);
    if (!data.hasMore) return all;
    afterId = data.items[data.items.length - 1]._id;
  }
}

async function saveCloudBills(cloudBills) {
  await db.transaction('rw', db.bills, async () => {
    const localRows = await db.bills
      .where('clientTxnId')
      .anyOf(cloudBills.map((b) => b.clientTxnId))
      .toArray();
    const byTxn = new Map();
    for (const row of localRows) {
      byTxn.set(row.clientTxnId, [...(byTxn.get(row.clientTxnId) || []), row]);
    }
    for (const b of cloudBills) {
      const matches = byTxn.get(b.clientTxnId) || [];
      // Returned here, not uploaded yet: keep our version
      if (
        !isClosed(b) &&
        matches.some((m) => m.syncStatus === 'pending' && (isClosed(m) || unsentReturns(m).length > 0))
      ) {
        continue;
      }
      const id = matches[0]?.id || b._id;
      if (matches.length > 1) await db.bills.bulkDelete(matches.slice(1).map((m) => m.id));
      await db.bills.put({
        ...b,
        id,
        createdAt: b.clientCreatedAt || b.createdAt,
        syncStatus: 'synced',
        returnsSent: (b.returns || []).length,
      });
    }
  });
}

function signedInUser() {
  try {
    return JSON.parse(localStorage.getItem('sd_session'))?.user;
  } catch {
    return null;
  }
}

/** Fetches only bills changed since the last pull; the first pull brings recent history. */
async function pullBills(isCurrent) {
  const user = signedInUser();
  const counter = counterOf(user);
  const isMine = (b) =>
    isOwnerUser(user) || billCounter(b) === counter || b.invoiceNumber?.startsWith(`SD-${counter}-`);
  // Staff get fewer bills than the owner, so on a shared device each keeps their own place
  const key = isOwnerUser(user) ? 'billsCursor' : `billsCursor:${counter}`;
  const saved = await db.meta.get(key);
  let cursor = {
    // Two minutes of overlap covers bills that were still being saved during the last pull
    since: new Date(
      saved ? new Date(saved.since).getTime() - 120000 : Date.now() - BILL_HISTORY_DAYS * 86400000
    ).toISOString(),
    afterId: '',
  };
  for (;;) {
    const { data } = await billApi.list({ ...cursor, limit: 500 });
    if (!isCurrent()) return;
    await saveCloudBills(data.bills.filter(isMine)); // servers before December 2026 send every counter
    if (data.cursor) {
      cursor = data.cursor;
      await db.meta.put({ key, since: cursor.since });
    }
    if (!data.hasMore) return;
  }
}

/** What pending work has already changed locally but the server's numbers do not include. */
async function pendingEffects() {
  const [bills, changes] = await Promise.all([
    db.bills.where('syncStatus').equals('pending').toArray(),
    db.outbox.where('status').equals('pending').toArray(),
  ]);
  const stock = new Map();
  const udhaar = new Map();
  const txnIds = new Set();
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

  const savedProducts = new Set();
  const deletedProducts = new Set();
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

async function saveCloudProducts(cloud, pending) {
  const neverUploaded = await db.transaction('rw', db.products, async () => {
    const local = new Map((await db.products.toArray()).map((p) => [p.id, p]));
    const cloudIds = new Set();
    const rows = [];
    for (const p of cloud) {
      const id = p.clientId || p._id;
      cloudIds.add(id);
      if (pending.deletedProducts.has(id) || pending.deletedProducts.has(p._id)) continue;
      if (pending.savedProducts.has(id)) continue; // our newer edit is on its way
      const delta =
        (pending.stock.get(id) || 0) + (id === p._id ? 0 : pending.stock.get(p._id) || 0);
      // Staff are not sent purchase prices; keep the owner's when both use this device
      const purchasePrice = p.purchasePrice ?? local.get(id)?.purchasePrice;
      rows.push({ ...p, id, purchasePrice, stock: round3(Number(p.stock || 0) + delta) });
    }
    const missing = await db.products
      .filter((p) => !cloudIds.has(p.id) && !pending.savedProducts.has(p.id))
      .toArray();
    // Has an _id but is gone from the server: deleted on another device
    await db.products.bulkDelete(missing.filter((p) => p._id).map((p) => p.id));
    await db.products.bulkPut(rows);

    const orphans = missing.filter((p) => !p._id && !p.uploadQueued);
    for (const p of orphans) await db.products.update(p.id, { uploadQueued: true });
    return orphans;
  });
  // Saved offline by an older app version that never uploaded it
  for (const p of neverUploaded) await queueChange('productSave', { ...p, clientId: p.id });
}

async function saveCloudCustomers(cloudCustomers, cloudTxns, pending) {
  await db.transaction('rw', db.customers, db.udhaarTransactions, async () => {
    const localByPhone = new Map();
    for (const c of await db.customers.toArray()) {
      const phone = cleanPhone(c.phone);
      if (phone) localByPhone.set(phone, [...(localByPhone.get(phone) || []), c.id]);
    }
    const newIdOf = new Map();
    const rows = cloudCustomers.map((c) => {
      const phone = cleanPhone(c.phone);
      for (const id of localByPhone.get(phone) || []) {
        if (id !== c._id) newIdOf.set(id, c._id);
      }
      return {
        ...c,
        id: c._id,
        udhaarBalance: round2(Number(c.udhaarBalance || 0) + (pending.udhaar.get(phone) || 0)),
      };
    });
    await db.customers.bulkDelete([...newIdOf.keys()]);
    await db.customers.bulkPut(rows);

    if (!cloudTxns) return;
    const cloudRows = cloudTxns.map((t) => ({ ...t, id: t._id, customerId: String(t.customerId || '') }));
    for (const t of await db.udhaarTransactions.toArray()) {
      if (t._id) continue;
      const customerId = newIdOf.get(t.customerId) || t.customerId;
      const settled = t.clientTxnId
        ? !pending.txnIds.has(t.clientTxnId)
        : // Rows from older app versions carry no id to match on, so compare their contents
          cloudRows.some(
            (ct) =>
              ct.customerId === customerId &&
              ct.type === t.type &&
              Math.abs(Number(ct.amount || 0) - Number(t.amount || 0)) < 0.01 &&
              String(ct.mode || '').toLowerCase() === String(t.mode || '').toLowerCase()
          );
      if (settled) await db.udhaarTransactions.delete(t.id);
      else if (customerId !== t.customerId) await db.udhaarTransactions.update(t.id, { customerId });
    }
    await db.udhaarTransactions.bulkPut(cloudRows);
  });
}

async function runPull() {
  const token = localStorage.getItem('sd_token');
  if (!navigator.onLine || !token) return { pulled: false };
  // Someone may sign out, or into another shop, while a slow request is running
  const isCurrent = () => localStorage.getItem('sd_token') === token;

  await ensureDeviceNo();
  await syncPendingBillsToServer().catch(() => {});

  let shop = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const startedAt = localVersion;
    const [shopRes, cloudProducts, custRes, udhRes] = await Promise.all([
      shopApi.getProfile(),
      fetchAllProducts(),
      customerApi.list(),
      customerApi.listUdhaarTransactions().catch(() => null),
    ]);
    if (!isCurrent()) return { pulled: false };
    shop = { ...DEFAULT_SHOP, ...shopRes.data.shop, id: SHOP_ROW_ID };
    await db.shopProfile.put(shop);

    // A sale made or uploaded meanwhile makes these numbers stale: ask again
    if (localVersion !== startedAt) continue;
    const pending = await pendingEffects();
    if (localVersion !== startedAt) continue;
    await saveCloudProducts(cloudProducts, pending);
    await saveCloudCustomers(custRes.data.customers, udhRes?.data?.transactions, pending);
    if (localVersion !== startedAt) continue; // changed while saving
    // Open pages can show the new catalogue without waiting for the bill history
    window.dispatchEvent(new Event('sd:data-updated'));
    break;
  }
  await pullBills(isCurrent);
  return { pulled: true, shop };
}

let pullInFlight = null;

/** Uploads pending work, then refreshes shop, products, customers and bills from the cloud. */
export function pullLatestFromCloud() {
  if (!pullInFlight) {
    pullInFlight = runPull().finally(() => {
      pullInFlight = null;
    });
  }
  return pullInFlight;
}

/**
 * Replaces synced rows of a table with the server's list, keeping rows still waiting to upload.
 */
export async function refreshRows(table, cloudRows) {
  const { txnIds } = await pendingEffects();
  await db.transaction('rw', table, async () => {
    const stale = await table.filter((row) => row._id || !txnIds.has(row.clientTxnId)).primaryKeys();
    await table.bulkDelete(stale);
    await table.bulkPut(cloudRows.map((row) => ({ ...row, id: row._id })));
  });
}

/* ------------------------------------------------------------------ */
/* Cash book                                                          */
/* ------------------------------------------------------------------ */

export async function addCashEntry(entry) {
  await queueChange('cashCreate', {
    ...entry,
    entryDate: localDay(new Date()),
    clientTxnId: newTxnId('cash'),
  });
}

export async function deleteCashEntry(entry) {
  if (entry.outboxSeq) await db.outbox.delete(entry.outboxSeq); // never left this device
  else await queueChange('cashDelete', { id: entry._id });
}

/** Cash entries from the server (or the last copy of them) plus those waiting to upload. */
export async function loadCashEntries({ online = true } = {}) {
  let cloud = [];
  try {
    cloud = JSON.parse(localStorage.getItem(CASH_CACHE_KEY) || '[]');
  } catch {
    // unreadable cache: start empty
  }
  if (online && navigator.onLine && localStorage.getItem('sd_token')) {
    const res = await cashApi.list().catch(() => null);
    if (res?.data?.entries) {
      cloud = res.data.entries;
      localStorage.setItem(CASH_CACHE_KEY, JSON.stringify(cloud));
    }
  }
  const pending = await db.outbox.where('status').equals('pending').toArray();
  const deleted = new Set(pending.filter((c) => c.kind === 'cashDelete').map((c) => c.payload.id));
  // An entry can reach the server just before this device marks it as uploaded
  const uploaded = new Set(cloud.map((e) => e.clientTxnId));
  const added = pending
    .filter((c) => c.kind === 'cashCreate' && !uploaded.has(c.payload.clientTxnId))
    .map((c) => ({ ...c.payload, _id: c.payload.clientTxnId, outboxSeq: c.seq, createdAt: c.createdAt }))
    .reverse();
  return [...added, ...cloud.filter((e) => !deleted.has(e._id))];
}
