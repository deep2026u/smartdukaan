import * as SQLite from 'expo-sqlite';
import { DEFAULT_SHOP } from '../utils/demoData';

let dbPromise = null;

/** Every caller shares one open database, even when several ask for it at the same moment. */
export function getDb() {
  if (!dbPromise) {
    dbPromise = openDb().catch((err) => {
      dbPromise = null;
      throw err;
    });
  }
  return dbPromise;
}

async function openDb() {
  const dbInstance = await SQLite.openDatabaseAsync('smartdukaan.db');
  await dbInstance.execAsync(`
    PRAGMA journal_mode = WAL;

    CREATE TABLE IF NOT EXISTS products (
      id TEXT PRIMARY KEY NOT NULL,
      _id TEXT,
      name TEXT NOT NULL,
      nameHi TEXT DEFAULT '',
      sku TEXT,
      barcode TEXT,
      category TEXT DEFAULT 'staples',
      purchasePrice REAL DEFAULT 0,
      sellingPrice REAL NOT NULL,
      mrp REAL DEFAULT 0,
      gstPercent REAL DEFAULT 0,
      hsnCode TEXT DEFAULT '',
      stock REAL DEFAULT 0,
      lowStockThreshold REAL DEFAULT 10,
      unit TEXT DEFAULT 'packet',
      isLoose INTEGER DEFAULT 0,
      emoji TEXT DEFAULT '📦',
      imageUrl TEXT DEFAULT ''
    );
    CREATE INDEX IF NOT EXISTS idx_products_barcode ON products(barcode);
    CREATE INDEX IF NOT EXISTS idx_products_sku ON products(sku);
    CREATE INDEX IF NOT EXISTS idx_products_name ON products(name);

    CREATE TABLE IF NOT EXISTS bills (
      id TEXT PRIMARY KEY NOT NULL,
      clientTxnId TEXT UNIQUE NOT NULL,
      invoiceNumber TEXT NOT NULL,
      createdAt TEXT NOT NULL,
      customerJson TEXT,
      itemsJson TEXT,
      subtotal REAL DEFAULT 0,
      gstTotal REAL DEFAULT 0,
      grandTotal REAL DEFAULT 0,
      paymentJson TEXT,
      status TEXT DEFAULT 'completed',
      syncStatus TEXT DEFAULT 'pending',
      syncedAt TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_bills_sync ON bills(syncStatus);
    CREATE INDEX IF NOT EXISTS idx_bills_created ON bills(createdAt DESC);

    CREATE TABLE IF NOT EXISTS customers (
      id TEXT PRIMARY KEY NOT NULL,
      _id TEXT,
      name TEXT NOT NULL,
      phone TEXT UNIQUE NOT NULL,
      udhaarBalance REAL DEFAULT 0,
      createdAt TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_customers_phone ON customers(phone);

    CREATE TABLE IF NOT EXISTS udhaar_txns (
      id TEXT PRIMARY KEY NOT NULL,
      customerId TEXT NOT NULL,
      type TEXT NOT NULL,
      amount REAL NOT NULL,
      mode TEXT DEFAULT 'cash',
      note TEXT DEFAULT '',
      createdAt TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS shop_profile (
      id TEXT PRIMARY KEY NOT NULL,
      dataJson TEXT NOT NULL
    );

    -- Changes made on this phone that the server has not confirmed yet
    CREATE TABLE IF NOT EXISTS outbox (
      seq INTEGER PRIMARY KEY AUTOINCREMENT,
      kind TEXT NOT NULL,
      payloadJson TEXT NOT NULL,
      effectJson TEXT,
      status TEXT DEFAULT 'pending',
      error TEXT DEFAULT '',
      createdAt TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS meta (
      key TEXT PRIMARY KEY NOT NULL,
      valueJson TEXT NOT NULL
    );
  `);
  // Columns added after the first release; the call fails harmlessly when one already exists
  for (const column of [
    "products ADD COLUMN nameHi TEXT DEFAULT ''",
    "products ADD COLUMN hsnCode TEXT DEFAULT ''",
    "products ADD COLUMN imageUrl TEXT DEFAULT ''",
    'bills ADD COLUMN dataJson TEXT',
    'udhaar_txns ADD COLUMN _id TEXT',
    'udhaar_txns ADD COLUMN clientTxnId TEXT',
    'udhaar_txns ADD COLUMN counterCode TEXT',
  ]) {
    try {
      await dbInstance.execAsync(`ALTER TABLE ${column}`);
    } catch {
      // already there
    }
  }
  return dbInstance;
}

function mapProductRow(r) {
  return {
    ...r,
    isLoose: Boolean(r.isLoose),
  };
}

function mapBillRow(r) {
  return {
    ...JSON.parse(r.dataJson || '{}'), // everything the columns below do not cover
    id: r.id,
    clientTxnId: r.clientTxnId,
    invoiceNumber: r.invoiceNumber,
    createdAt: r.createdAt,
    customer: JSON.parse(r.customerJson || '{}'),
    items: JSON.parse(r.itemsJson || '[]'),
    subtotal: r.subtotal,
    gstTotal: r.gstTotal,
    grandTotal: r.grandTotal,
    payment: JSON.parse(r.paymentJson || '{}'),
    status: r.status,
    syncStatus: r.syncStatus,
    syncedAt: r.syncedAt,
  };
}

function mapOutboxRow(r) {
  return {
    seq: r.seq,
    kind: r.kind,
    payload: JSON.parse(r.payloadJson),
    effect: r.effectJson ? JSON.parse(r.effectJson) : null,
    status: r.status,
    error: r.error,
    createdAt: r.createdAt,
  };
}

const UPSERT_PRODUCT = `
  INSERT INTO products
    (id, _id, name, nameHi, sku, barcode, category, purchasePrice, sellingPrice, mrp, gstPercent, hsnCode, stock, lowStockThreshold, unit, isLoose, emoji, imageUrl)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  ON CONFLICT(id) DO UPDATE SET
    _id = excluded._id, name = excluded.name, nameHi = excluded.nameHi, sku = excluded.sku,
    barcode = excluded.barcode, category = excluded.category, purchasePrice = excluded.purchasePrice,
    sellingPrice = excluded.sellingPrice, mrp = excluded.mrp, gstPercent = excluded.gstPercent,
    hsnCode = excluded.hsnCode, stock = excluded.stock, lowStockThreshold = excluded.lowStockThreshold,
    unit = excluded.unit, isLoose = excluded.isLoose, emoji = excluded.emoji, imageUrl = excluded.imageUrl`;

let queue = Promise.resolve();

export const sqliteDb = {
  /**
   * Runs `task` as one database transaction, after any earlier one has finished.
   * All writes go through here, so a sale and a cloud refresh can never mix half-way.
   * Do not call it from inside another `atomic` task.
   */
  atomic(task) {
    const run = queue.then(async () => {
      const db = await getDb();
      let result;
      await db.withTransactionAsync(async () => {
        result = await task();
      });
      return result;
    });
    queue = run.catch(() => {});
    return run;
  },

  async getShop() {
    const db = await getDb();
    const row = await db.getFirstAsync('SELECT dataJson FROM shop_profile WHERE id = ?', ['shop-1']);
    return row ? JSON.parse(row.dataJson) : { ...DEFAULT_SHOP };
  },

  async saveShop(shop) {
    const db = await getDb();
    await db.runAsync('INSERT OR REPLACE INTO shop_profile (id, dataJson) VALUES (?, ?)', [
      'shop-1',
      JSON.stringify(shop),
    ]);
  },

  async getMeta(key) {
    const db = await getDb();
    const row = await db.getFirstAsync('SELECT valueJson FROM meta WHERE key = ?', [key]);
    return row ? JSON.parse(row.valueJson) : null;
  },

  async setMeta(key, value) {
    const db = await getDb();
    await db.runAsync('INSERT OR REPLACE INTO meta (key, valueJson) VALUES (?, ?)', [
      key,
      JSON.stringify(value),
    ]);
  },

  async getProducts() {
    const db = await getDb();
    const rows = await db.getAllAsync('SELECT * FROM products ORDER BY rowid DESC');
    return rows.map(mapProductRow);
  },

  async getProduct(id) {
    const db = await getDb();
    const row = await db.getFirstAsync('SELECT * FROM products WHERE id = ? OR _id = ? LIMIT 1', [id, id]);
    return row ? mapProductRow(row) : null;
  },

  async findByBarcode(code) {
    const db = await getDb();
    const clean = String(code || '').trim();
    if (!clean) return null;
    const row = await db.getFirstAsync(
      'SELECT * FROM products WHERE barcode = ? OR LOWER(sku) = LOWER(?) LIMIT 1',
      [clean, clean]
    );
    return row ? mapProductRow(row) : null;
  },

  async putProducts(products) {
    const db = await getDb();
    for (const p of products) {
      await db.runAsync(UPSERT_PRODUCT, [
        p.id,
        p._id || null,
        p.name,
        p.nameHi || '',
        p.sku || '',
        p.barcode || '',
        p.category || 'staples',
        Number(p.purchasePrice || 0),
        Number(p.sellingPrice || 0),
        Number(p.mrp ?? p.sellingPrice ?? 0),
        Number(p.gstPercent || 0),
        p.hsnCode || '',
        Number(p.stock || 0),
        Number(p.lowStockThreshold ?? 10),
        p.unit || 'packet',
        p.isLoose ? 1 : 0,
        p.emoji || '📦',
        p.imageUrl || '',
      ]);
    }
  },

  async updateProductStock(id, nextStock) {
    const db = await getDb();
    await db.runAsync('UPDATE products SET stock = ? WHERE id = ?', [
      Math.max(0, Number(nextStock) || 0),
      id,
    ]);
  },

  async deleteProduct(id) {
    const db = await getDb();
    await db.runAsync('DELETE FROM products WHERE id = ?', [id]);
  },

  async getBills(limit) {
    const db = await getDb();
    const rows = await db.getAllAsync('SELECT * FROM bills ORDER BY createdAt DESC LIMIT ?', [limit]);
    return rows.map(mapBillRow);
  },

  async getBillByTxn(clientTxnId) {
    const db = await getDb();
    const row = await db.getFirstAsync('SELECT * FROM bills WHERE clientTxnId = ?', [clientTxnId]);
    return row ? mapBillRow(row) : null;
  },

  async getPendingBills() {
    const db = await getDb();
    const rows = await db.getAllAsync("SELECT * FROM bills WHERE syncStatus = 'pending' ORDER BY createdAt");
    return rows.map(mapBillRow);
  },

  /** Highest number used on this phone for invoice numbers starting with `head`. */
  async highestInvoiceSeq(head) {
    const db = await getDb();
    const row = await db.getFirstAsync(
      `SELECT MAX(CAST(SUBSTR(invoiceNumber, ?) AS INTEGER)) AS seq
       FROM bills WHERE SUBSTR(invoiceNumber, 1, ?) = ?`,
      [head.length + 1, head.length, head]
    );
    return Number(row?.seq || 0);
  },

  async putBill(b) {
    const db = await getDb();
    const { customer, items, payment, ...rest } = b;
    await db.runAsync(
      `INSERT OR REPLACE INTO bills
       (id, clientTxnId, invoiceNumber, createdAt, customerJson, itemsJson, subtotal, gstTotal, grandTotal, paymentJson, status, syncStatus, syncedAt, dataJson)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        b.id,
        b.clientTxnId,
        b.invoiceNumber,
        b.createdAt,
        JSON.stringify(customer || {}),
        JSON.stringify(items || []),
        Number(b.subtotal || 0),
        Number(b.gstTotal || 0),
        Number(b.grandTotal || 0),
        JSON.stringify(payment || {}),
        b.status || 'completed',
        b.syncStatus || 'pending',
        b.syncedAt || null,
        JSON.stringify(rest),
      ]
    );
  },

  async getCustomers() {
    const db = await getDb();
    return db.getAllAsync('SELECT * FROM customers ORDER BY udhaarBalance DESC');
  },

  async getCustomerByPhone(phone) {
    const db = await getDb();
    return db.getFirstAsync('SELECT * FROM customers WHERE phone = ?', [phone]);
  },

  async putCustomer(c) {
    const db = await getDb();
    await db.runAsync('DELETE FROM customers WHERE phone = ? AND id != ?', [c.phone, c.id]);
    await db.runAsync(
      `INSERT OR REPLACE INTO customers (id, _id, name, phone, udhaarBalance, createdAt)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [c.id, c._id || null, c.name, c.phone, Number(c.udhaarBalance || 0), c.createdAt || new Date().toISOString()]
    );
  },

  async getUdhaarTxns() {
    const db = await getDb();
    return db.getAllAsync('SELECT * FROM udhaar_txns ORDER BY createdAt DESC');
  },

  async putUdhaarTxn(tx) {
    const db = await getDb();
    await db.runAsync(
      `INSERT OR REPLACE INTO udhaar_txns (id, _id, clientTxnId, customerId, type, amount, mode, counterCode, note, createdAt)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        tx.id,
        tx._id || null,
        tx.clientTxnId || null,
        tx.customerId,
        tx.type,
        Number(tx.amount),
        tx.mode || 'cash',
        tx.counterCode || null,
        tx.note || '',
        tx.createdAt,
      ]
    );
  },

  async deleteUdhaarTxn(id) {
    const db = await getDb();
    await db.runAsync('DELETE FROM udhaar_txns WHERE id = ?', [id]);
  },

  /** Queued changes, oldest first, including ones the server refused. */
  async getOutbox() {
    const db = await getDb();
    return (await db.getAllAsync('SELECT * FROM outbox ORDER BY seq')).map(mapOutboxRow);
  },

  async addOutbox({ kind, payload, effect = null }) {
    const db = await getDb();
    await db.runAsync(
      'INSERT INTO outbox (kind, payloadJson, effectJson, createdAt) VALUES (?, ?, ?, ?)',
      [kind, JSON.stringify(payload), effect ? JSON.stringify(effect) : null, new Date().toISOString()]
    );
  },

  async rejectOutbox(seq, error) {
    const db = await getDb();
    await db.runAsync("UPDATE outbox SET status = 'rejected', error = ? WHERE seq = ?", [error, seq]);
  },

  async deleteOutbox(seq) {
    const db = await getDb();
    await db.runAsync('DELETE FROM outbox WHERE seq = ?', [seq]);
  },

  async clearAllLocal() {
    const db = await getDb();
    await db.execAsync(`
      DELETE FROM products;
      DELETE FROM bills;
      DELETE FROM customers;
      DELETE FROM udhaar_txns;
      DELETE FROM outbox;
      DELETE FROM meta;
      DELETE FROM shop_profile;
    `);
  },
};
