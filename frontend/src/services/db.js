import Dexie from 'dexie';
import { billApi, productApi, customerApi, shopApi } from './api';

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
  await db.transaction(
    'rw',
    db.products,
    db.bills,
    db.heldBills,
    db.customers,
    db.udhaarTransactions,
    async () => {
      await db.products.clear();
      await db.bills.clear();
      await db.heldBills.clear();
      await db.customers.clear();
      await db.udhaarTransactions.clear();
    }
  );
}

/**
 * Cancels or returns a bill, restoring inventory stock and reversing Udhaar if applicable.
 */
export async function returnOrCancelBill(billId, status = 'returned', reason = 'Customer return') {
  const bill = await db.bills.get(billId);
  if (!bill || bill.status === 'returned' || bill.status === 'cancelled') return null;

  const now = new Date().toISOString();
  await db.transaction(
    'rw',
    db.bills,
    db.products,
    db.customers,
    db.udhaarTransactions,
    async () => {
      await db.bills.update(billId, {
        status,
        returnReason: reason,
        returnedAt: now,
      });

      for (const item of bill.items || []) {
        if (item.isManual || !item.productId) continue;
        let prod = await db.products.get(item.productId);
        if (!prod) {
          prod = await db.products.filter((p) => p._id === item.productId || p.clientId === item.productId).first();
        }
        if (prod) {
          const restore = item.isLoose ? (item.weightGrams || 0) / 1000 : item.qty || 0;
          await db.products.update(prod.id, {
            stock: Math.round((Number(prod.stock || 0) + restore) * 100) / 100,
          });
        }
      }

      if (bill.payment?.mode === 'udhaar' && bill.customer?.phone) {
        const cust = await db.customers.where('phone').equals(bill.customer.phone).first();
        if (cust) {
          const nextBal = Math.max(
            0,
            Math.round((Number(cust.udhaarBalance || 0) - Number(bill.grandTotal || 0)) * 100) / 100
          );
          await db.customers.update(cust.id, { udhaarBalance: nextBal });
          await db.udhaarTransactions.put({
            id: `udh-ret-${Date.now()}`,
            customerId: cust.id,
            type: 'payment',
            amount: bill.grandTotal,
            mode: 'return_reversal',
            note: `Bill ${bill.invoiceNumber} ${status}`,
            createdAt: now,
          });
        }
      }
    }
  );
  return { ...bill, status, returnReason: reason, returnedAt: now };
}

/**
 * Pulls latest shop profile, products, bills, and customers from MongoDB into IndexedDB.
 */
export async function pullLatestFromCloud() {
  if (!navigator.onLine || !localStorage.getItem('sd_token')) {
    return { pulled: false };
  }

  const [shopRes, prodRes, billRes, custRes, udhRes] = await Promise.all([
    shopApi.getProfile(),
    productApi.list({ limit: 500 }),
    billApi.list(),
    customerApi.list(),
    customerApi.listUdhaarTransactions().catch(() => null),
  ]);

  if (shopRes.data?.shop) {
    await db.shopProfile.put({ ...DEFAULT_SHOP, ...shopRes.data.shop, id: 'shop-demo-1' });
  }
  if (Array.isArray(prodRes.data?.items)) {
    const mappedProds = prodRes.data.items.map((p) => ({ ...p, id: p.clientId || p._id }));
    await db.products.bulkPut(mappedProds);
  }
  if (Array.isArray(billRes.data?.bills)) {
    await db.transaction('rw', db.bills, async () => {
      for (const b of billRes.data.bills) {
        const matches = await db.bills
          .filter(
            (x) =>
              (b.clientTxnId && x.clientTxnId === b.clientTxnId) ||
              (b._id && (x._id === b._id || x.id === b._id))
          )
          .toArray();
        const keepId = matches.find((m) => m.id === b._id)?.id || matches[0]?.id || b._id;
        const extraIds = matches.map((m) => m.id).filter((id) => id !== keepId);
        if (extraIds.length) {
          await db.bills.bulkDelete(extraIds);
        }
        await db.bills.put({
          ...b,
          id: keepId,
          _id: b._id,
          createdAt: b.clientCreatedAt || b.createdAt,
          syncStatus: 'synced',
        });
      }
    });
  }
  if (Array.isArray(custRes.data?.customers)) {
    await db.transaction('rw', db.customers, async () => {
      const localCusts = await db.customers.toArray();
      const cloudPhones = new Set();
      for (const c of custRes.data.customers) {
        const cleanPhone = String(c.phone || '').replace(/\D/g, '').slice(-10);
        if (cleanPhone) cloudPhones.add(cleanPhone);
      }
      // Remove any local/stale customer rows with matching phone (e.g. cust-*) so cloud _id is the single source of truth
      const toDelete = localCusts
        .filter((lc) => {
          const lp = String(lc.phone || '').replace(/\D/g, '').slice(-10);
          return lp && cloudPhones.has(lp);
        })
        .map((lc) => lc.id);
      if (toDelete.length) {
        await db.customers.bulkDelete(toDelete);
      }
      const mappedCusts = custRes.data.customers.map((c) => ({ ...c, id: c._id }));
      await db.customers.bulkPut(mappedCusts);
    });
  }

  if (Array.isArray(udhRes?.data?.transactions)) {
    await db.transaction('rw', db.udhaarTransactions, async () => {
      const localTxns = await db.udhaarTransactions.toArray();
      const cloudTxns = udhRes.data.transactions.map((t) => ({
        ...t,
        id: t._id,
        _id: t._id,
        customerId: String(t.customerId || ''),
      }));
      // Remove temporary local udh-* rows that match a cloud transaction so payments never double-count
      const toDelete = localTxns
        .filter((lt) => {
          if (lt._id && cloudTxns.some((ct) => ct._id === lt._id)) return false;
          if (!String(lt.id || '').startsWith('udh-')) return false;
          return cloudTxns.some(
            (ct) =>
              ct.customerId === String(lt.customerId || '') &&
              ct.type === lt.type &&
              Math.abs(Number(ct.amount || 0) - Number(lt.amount || 0)) < 0.01 &&
              String(ct.mode || '').toLowerCase() === String(lt.mode || '').toLowerCase()
          );
        })
        .map((lt) => lt.id);
      if (toDelete.length) {
        await db.udhaarTransactions.bulkDelete(toDelete);
      }
      await db.udhaarTransactions.bulkPut(cloudTxns);
    });
  }

  return { pulled: true, shop: shopRes.data?.shop || null };
}
/**
 * Idempotent batch sync of pending offline bills to the backend API (keyed by clientTxnId).
 */
export async function syncPendingBillsToServer() {
  if (!navigator.onLine) {
    return { syncedCount: 0, offline: true };
  }
  const pending = await db.bills.where('syncStatus').equals('pending').toArray();
  if (pending.length === 0) {
    return { syncedCount: 0, offline: false };
  }

  const token = localStorage.getItem('sd_token');
  if (token) {
    await billApi.syncBatch(pending);
  }

  const now = new Date().toISOString();
  await db.transaction('rw', db.bills, async () => {
    for (const bill of pending) {
      await db.bills.update(bill.id, {
        syncStatus: 'synced',
        syncedAt: now,
      });
    }
  });
  return { syncedCount: pending.length, offline: false };
}
