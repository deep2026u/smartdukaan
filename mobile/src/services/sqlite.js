import * as SQLite from 'expo-sqlite';
import { DEFAULT_SHOP } from '../utils/demoData';

let dbInstance = null;

export async function getDb() {
  if (dbInstance) return dbInstance;
  dbInstance = await SQLite.openDatabaseAsync('smartdukaan.db');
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
  `);
  // Safe column migrations for existing installs
  try {
    await dbInstance.execAsync('ALTER TABLE products ADD COLUMN nameHi TEXT DEFAULT ""');
  } catch {}
  try {
    await dbInstance.execAsync('ALTER TABLE products ADD COLUMN hsnCode TEXT DEFAULT ""');
  } catch {}
  try {
    await dbInstance.execAsync('ALTER TABLE products ADD COLUMN imageUrl TEXT DEFAULT ""');
  } catch {}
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

export const sqliteDb = {
  async getShop() {
    const db = await getDb();
    const row = await db.getFirstAsync('SELECT dataJson FROM shop_profile WHERE id = ?', ['shop-1']);
    if (!row) {
      await db.runAsync('INSERT OR REPLACE INTO shop_profile (id, dataJson) VALUES (?, ?)', [
        'shop-1',
        JSON.stringify({ ...DEFAULT_SHOP, invoiceSeq: 1 }),
      ]);
      return { ...DEFAULT_SHOP, invoiceSeq: 1 };
    }
    return JSON.parse(row.dataJson);
  },

  async saveShop(shop) {
    const db = await getDb();
    await db.runAsync('INSERT OR REPLACE INTO shop_profile (id, dataJson) VALUES (?, ?)', [
      'shop-1',
      JSON.stringify(shop),
    ]);
  },

  async getProducts(limit = 200) {
    const db = await getDb();
    const rows = await db.getAllAsync('SELECT * FROM products ORDER BY rowid DESC LIMIT ?', [limit]);
    return rows.map(mapProductRow);
  },

  async findByBarcode(code) {
    const db = await getDb();
    const row = await db.getFirstAsync(
      'SELECT * FROM products WHERE barcode = ? OR LOWER(sku) = LOWER(?) LIMIT 1',
      [code, code]
    );
    return row ? mapProductRow(row) : null;
  },

  async searchProducts(query, category = 'all', limit = 60) {
    const db = await getDb();
    const q = `%${query.trim()}%`;
    const params = [];
    let sql = 'SELECT * FROM products WHERE 1=1';
    if (category && category !== 'all') {
      sql += ' AND category = ?';
      params.push(category);
    }
    if (query.trim()) {
      sql += ' AND (name LIKE ? OR sku LIKE ? OR barcode LIKE ?)';
      params.push(q, q, q);
    }
    sql += ' ORDER BY rowid DESC LIMIT ?';
    params.push(limit);
    const rows = await db.getAllAsync(sql, params);
    return rows.map(mapProductRow);
  },

  async upsertProduct(p) {
    const db = await getDb();
    await db.runAsync(
      `INSERT OR REPLACE INTO products
       (id, _id, name, nameHi, sku, barcode, category, purchasePrice, sellingPrice, mrp, gstPercent, hsnCode, stock, lowStockThreshold, unit, isLoose, emoji, imageUrl)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        p.id,
        p._id || null,
        p.name,
        p.nameHi || '',
        p.sku || '',
        p.barcode || '',
        p.category || 'staples',
        Number(p.purchasePrice || 0),
        Number(p.sellingPrice || 0),
        Number(p.mrp || p.sellingPrice || 0),
        Number(p.gstPercent || 0),
        p.hsnCode || '',
        Number(p.stock || 0),
        Number(p.lowStockThreshold || 10),
        p.unit || 'packet',
        p.isLoose ? 1 : 0,
        p.emoji || '📦',
        p.imageUrl || '',
      ]
    );
  },

  async bulkUpsertProducts(products = []) {
    if (!products.length) return;
    const db = await getDb();
    await db.withTransactionAsync(async () => {
      for (const p of products) {
        await db.runAsync(
          `INSERT OR REPLACE INTO products
           (id, _id, name, nameHi, sku, barcode, category, purchasePrice, sellingPrice, mrp, gstPercent, hsnCode, stock, lowStockThreshold, unit, isLoose, emoji, imageUrl)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            p.id,
            p._id || null,
            p.name,
            p.nameHi || '',
            p.sku || '',
            p.barcode || '',
            p.category || 'staples',
            Number(p.purchasePrice || 0),
            Number(p.sellingPrice || 0),
            Number(p.mrp || p.sellingPrice || 0),
            Number(p.gstPercent || 0),
            p.hsnCode || '',
            Number(p.stock || 0),
            Number(p.lowStockThreshold || 10),
            p.unit || 'packet',
            p.isLoose ? 1 : 0,
            p.emoji || '📦',
            p.imageUrl || '',
          ]
        );
      }
    });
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
    await db.runAsync('DELETE FROM products WHERE id = ? OR _id = ?', [id, id]);
  },

  async getBills(limit = 200) {
    const db = await getDb();
    const rows = await db.getAllAsync('SELECT * FROM bills ORDER BY createdAt DESC LIMIT ?', [limit]);
    return rows.map(mapBillRow);
  },

  async getPendingBills() {
    const db = await getDb();
    const rows = await db.getAllAsync("SELECT * FROM bills WHERE syncStatus = 'pending'");
    return rows.map(mapBillRow);
  },

  async upsertBill(b) {
    const db = await getDb();
    await db.runAsync(
      `INSERT OR REPLACE INTO bills
       (id, clientTxnId, invoiceNumber, createdAt, customerJson, itemsJson, subtotal, gstTotal, grandTotal, paymentJson, status, syncStatus, syncedAt)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        b.id,
        b.clientTxnId,
        b.invoiceNumber,
        b.createdAt,
        JSON.stringify(b.customer || {}),
        JSON.stringify(b.items || []),
        Number(b.subtotal || 0),
        Number(b.gstTotal || 0),
        Number(b.grandTotal || 0),
        JSON.stringify(b.payment || {}),
        b.status || 'completed',
        b.syncStatus || 'pending',
        b.syncedAt || null,
      ]
    );
  },

  async markBillsSynced(clientTxnIds, syncedAt) {
    if (!clientTxnIds.length) return;
    const db = await getDb();
    for (const txnId of clientTxnIds) {
      await db.runAsync(
        "UPDATE bills SET syncStatus = 'synced', syncedAt = ? WHERE clientTxnId = ?",
        [syncedAt, txnId]
      );
    }
  },

  async getCustomers() {
    const db = await getDb();
    return db.getAllAsync('SELECT * FROM customers ORDER BY udhaarBalance DESC');
  },

  async upsertCustomer(c) {
    const db = await getDb();
    if (c.phone) {
      await db.runAsync('DELETE FROM customers WHERE phone = ? AND id != ?', [c.phone, c.id]);
    }
    await db.runAsync(
      `INSERT OR REPLACE INTO customers (id, _id, name, phone, udhaarBalance, createdAt)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [c.id, c._id || null, c.name, c.phone, Number(c.udhaarBalance || 0), c.createdAt || new Date().toISOString()]
    );
  },

  async getUdhaarTxns() {
    const db = await getDb();
    return db.getAllAsync('SELECT * FROM udhaar_txns ORDER BY createdAt DESC LIMIT 200');
  },

  async insertUdhaarTxn(tx) {
    const db = await getDb();
    await db.runAsync(
      `INSERT OR REPLACE INTO udhaar_txns (id, customerId, type, amount, mode, note, createdAt)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [tx.id, tx.customerId, tx.type, Number(tx.amount), tx.mode || 'cash', tx.note || '', tx.createdAt]
    );
  },

  async clearAllLocal() {
    const db = await getDb();
    await db.execAsync(`
      DELETE FROM products;
      DELETE FROM bills;
      DELETE FROM customers;
      DELETE FROM udhaar_txns;
    `);
  },
};
