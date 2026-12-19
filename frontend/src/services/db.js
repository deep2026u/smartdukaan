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

  const [shopRes, prodRes, billRes, custRes] = await Promise.all([
    shopApi.getProfile(),
    productApi.list({ limit: 500 }),
    billApi.list(),
    customerApi.list(),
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
        const existing = b.clientTxnId
          ? await db.bills.where('clientTxnId').equals(b.clientTxnId).first()
          : null;
        await db.bills.put({
          ...b,
          id: existing?.id || b._id,
          _id: b._id,
          createdAt: b.clientCreatedAt || b.createdAt,
          syncStatus: 'synced',
        });
      }
    });
  }
  if (Array.isArray(custRes.data?.customers)) {
    const mappedCusts = custRes.data.customers.map((c) => ({ ...c, id: c._id }));
    await db.customers.bulkPut(mappedCusts);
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
