/**
 * End-to-end API tests against a real MongoDB.
 *   npm test                                    (local mongod on 27017)
 *   TEST_MONGO_URI=mongodb://... npm test       (another local server)
 * The database is wiped, so only a local server and a name ending in _test are accepted.
 */
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';

const URI = process.env.TEST_MONGO_URI || 'mongodb://127.0.0.1:27017/smartdukaan_test';
if (!/^mongodb:\/\/(127\.0\.0\.1|localhost):\d+\/\w+_test(\?|$)/.test(URI)) {
  throw new Error('TEST_MONGO_URI must be a local MongoDB with a database name ending in _test');
}
process.env.MONGO_URI = URI;
process.env.JWT_SECRET = 'test-secret';
process.env.ALLOW_DEV_OTP = 'true';
delete process.env.VERCEL;
delete process.env.NODE_ENV;

const { connectDB } = await import('../src/config/db.js');
const { createApp } = await import('../src/app.js');
const { getJwtSecret } = await import('../src/config/env.js');
const { default: User } = await import('../src/models/User.js');
const { default: Shop } = await import('../src/models/Shop.js');
const { default: Product } = await import('../src/models/Product.js');
const { default: Customer } = await import('../src/models/Customer.js');
const { default: Udhaar } = await import('../src/models/UdhaarTransaction.js');
const { findMissingUdhaar, restoreUdhaar } = await import('../src/utils/udhaarRepair.js');
const { takeItemsOff } = await import('../src/utils/billMath.js');
const { rateForMonth, salaryFor } = await import('../src/utils/salary.js');
const { default: Invoice } = await import('../src/models/Invoice.js');

let server;
let base;
let phoneSeq = 9000000001;

before(async () => {
  await connectDB();
  await mongoose.connection.dropDatabase();
  await Promise.all(Object.values(mongoose.models).map((m) => m.init().then(() => m.syncIndexes())));
  server = createApp().listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}/api`;
});

after(async () => {
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
  server.close();
});

async function call(method, path, { token, body } = {}) {
  const res = await fetch(base + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, data: await res.json() };
}

const nextPhone = () => String(phoneSeq++);

/** Registers a shop directly in the database's terms, avoiding the per-IP registration cap. */
async function newShop() {
  const phone = nextPhone();
  const businessId = `BIZ-T${phone}`;
  await Shop.create({ businessId, name: 'Test Shop', phone });
  await User.create({
    businessId,
    name: 'Owner',
    phone,
    passwordHash: await bcrypt.hash('secret1', 4),
    role: 'owner',
  });
  const { data } = await call('POST', '/auth/login', { body: { phone, password: 'secret1' } });
  return { phone, businessId, token: data.token };
}

async function newAdmin() {
  const email = `a${phoneSeq}@test.local`;
  await User.create({
    businessId: '__PLATFORM__',
    name: 'Admin',
    email,
    phone: nextPhone(),
    passwordHash: await bcrypt.hash('adminpass', 4),
    role: 'super_admin',
  });
  const { data } = await call('POST', '/admin/auth/login', { body: { email, password: 'adminpass' } });
  return data.token;
}

let txn = 0;
function bill(overrides = {}) {
  txn += 1;
  return {
    clientTxnId: `txn-${txn}`,
    invoiceNumber: `SD-C1-2026-${String(txn).padStart(4, '0')}`,
    items: [{ productId: 'p1', name: 'Dal', qty: 2, sellingPrice: 50, lineTotal: 100 }],
    subtotal: 100,
    grandTotal: 100,
    payment: { mode: 'cash', status: 'paid', cashAmount: 100 },
    customer: { name: 'Asha', phone: '9876500000' },
    createdAt: new Date().toISOString(),
    ...overrides,
  };
}
const udhaar = { mode: 'udhaar', status: 'credit', udhaarAmount: 100 };
const sync = (token, bills) => call('POST', '/bills/sync', { token, body: { bills } });
const addProduct = (token, extra = {}) =>
  call('POST', '/products', { token, body: { clientId: 'p1', name: 'Dal', sellingPrice: 50, stock: 10, ...extra } });

test('register, sign in, and reject duplicates and bad input', async () => {
  const phone = nextPhone();
  const body = { ownerName: 'Ravi', shopName: 'Ravi Kirana', phone, password: 'secret1' };
  assert.equal((await call('POST', '/auth/register', { body })).status, 201);
  assert.equal((await call('POST', '/auth/register', { body })).status, 409);
  assert.equal((await call('POST', '/auth/register', { body: { ...body, phone: '12' } })).status, 400);
  assert.equal((await call('POST', '/auth/login', { body: { phone, password: 'nope' } })).status, 401);
  assert.equal((await call('POST', '/auth/login', { body: { phone, password: { $ne: 1 } } })).status, 401);
  assert.equal((await call('POST', '/auth/login', { body: { phone, password: 'secret1' } })).status, 200);
});

test('repeated wrong passwords are blocked, even for the right one afterwards', async () => {
  const shop = await newShop();
  for (let i = 0; i < 10; i += 1) {
    await call('POST', '/auth/login', { body: { phone: shop.phone, password: 'bad' } });
  }
  const res = await call('POST', '/auth/login', { body: { phone: shop.phone, password: 'secret1' } });
  assert.equal(res.status, 429);
});

test('retrying a bill never repeats stock or udhaar', async () => {
  const { token, businessId } = await newShop();
  await addProduct(token);
  const b = bill({ payment: udhaar });
  await sync(token, [b]);
  const again = await sync(token, [b]);
  assert.deepEqual(again.data.syncedIds, [b.clientTxnId]);
  assert.equal((await Product.findOne({ businessId })).stock, 8);
  assert.equal((await Customer.findOne({ businessId })).udhaarBalance, 100);
  assert.equal(await Udhaar.countDocuments({ businessId }), 1);
});

test('the same bill sent twice at the same moment is saved once', async () => {
  const { token, businessId } = await newShop();
  await addProduct(token);
  const b = bill({ payment: udhaar });
  const results = await Promise.all([sync(token, [b]), sync(token, [b]), sync(token, [b])]);
  assert.ok(results.every((r) => r.status === 200), JSON.stringify(results));
  assert.equal(await Invoice.countDocuments({ businessId }), 1);
  assert.equal((await Product.findOne({ businessId })).stock, 8);
  assert.equal((await Customer.findOne({ businessId })).udhaarBalance, 100);
});

test('counters selling the same item together do not lose stock changes', async () => {
  const { token, businessId } = await newShop();
  await addProduct(token, { stock: 100 });
  const bills = Array.from({ length: 10 }, () => bill({ customer: {} }));
  const results = await Promise.all(bills.map((b) => sync(token, [b])));
  assert.ok(results.every((r) => r.status === 200), JSON.stringify(results));
  assert.equal((await Product.findOne({ businessId })).stock, 80);
});

test('one bad bill does not block the others, and total failure is not a 200', async () => {
  const { token } = await newShop();
  const good = bill();
  const bad = bill({ items: [] });
  const mixed = await sync(token, [bad, good]);
  assert.equal(mixed.status, 200);
  assert.deepEqual(mixed.data.syncedIds, [good.clientTxnId]);
  assert.equal(mixed.data.failed[0].clientTxnId, bad.clientTxnId);
  assert.equal((await sync(token, [bad])).status, 400);
  assert.equal((await sync(token, [bill({ grandTotal: 'abc' })])).status, 400);
});

test('returning a bill restores stock and udhaar exactly once', async () => {
  const { token, businessId } = await newShop();
  await addProduct(token);
  const b = bill({ payment: { mode: 'split', udhaarAmount: 40, cashAmount: 60 } });
  await sync(token, [b]);
  assert.equal((await Customer.findOne({ businessId })).udhaarBalance, 40);
  const results = await Promise.all(
    [1, 2].map(() => call('POST', `/bills/${b.clientTxnId}/return`, { token, body: {} }))
  );
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 400]);
  assert.equal((await Product.findOne({ businessId })).stock, 10);
  assert.equal((await Customer.findOne({ businessId })).udhaarBalance, 0);
});

test('returns made offline reach the server through sync', async () => {
  const { token, businessId } = await newShop();
  await addProduct(token);
  const b = bill({ payment: udhaar });
  await sync(token, [b]);
  await sync(token, [{ ...b, status: 'returned', returnReason: 'Damaged' }]);
  assert.equal((await Invoice.findOne({ businessId })).status, 'returned');
  assert.equal((await Product.findOne({ businessId })).stock, 10);
  assert.equal((await Customer.findOne({ businessId })).udhaarBalance, 0);

  await sync(token, [bill({ payment: udhaar, status: 'returned' })]);
  assert.equal((await Product.findOne({ businessId })).stock, 10);
  assert.equal((await Customer.findOne({ businessId })).udhaarBalance, 0);
});

test('loose items keep gram accuracy, and selling more than the stock is remembered', async () => {
  const { token, businessId } = await newShop();
  await addProduct(token, { stock: 1, isLoose: true });
  const loose = (g) => {
    const total = Math.round(g * 5) / 100;
    return bill({
      items: [{ productId: 'p1', name: 'Dal', isLoose: true, weightGrams: g, sellingPrice: 50, lineTotal: total }],
      subtotal: total,
      grandTotal: total,
      payment: { mode: 'cash', cashAmount: total },
    });
  };
  const stock = async () => (await Product.findOne({ businessId })).stock;
  await sync(token, [loose(125)]);
  assert.equal(await stock(), 0.875);
  const big = loose(5000);
  await sync(token, [big]);
  assert.equal(await stock(), -4.125);
  await call('POST', '/inventory/adjust', { token, body: { productId: 'p1', type: 'damaged', quantity: 1 } });
  assert.equal(await stock(), -4.125);
  await call('POST', '/inventory/adjust', { token, body: { productId: 'p1', type: 'purchase', quantity: 10 } });
  assert.equal(await stock(), 5.875);
  await call('POST', `/bills/${big.clientTxnId}/return`, { token, body: {} });
  assert.equal(await stock(), 10.875);
});

test('a bill whose numbers do not add up is refused', async () => {
  const { token } = await newShop();
  const refused = async (extra) => (await sync(token, [bill(extra)])).status;
  assert.equal(await refused({ grandTotal: 1, payment: { mode: 'cash', cashAmount: 1 } }), 400);
  assert.equal(await refused({ subtotal: 1, grandTotal: 1 }), 400);
  assert.equal(await refused({ payment: { mode: 'cash', cashAmount: 10 } }), 400);
  assert.equal(await refused({ roundOff: -50, grandTotal: 50 }), 400);
  assert.equal(await refused({ billDiscountAmount: 10.4, roundOff: 0.4, grandTotal: 90 }), 200);
  assert.equal(await refused({ gstTotal: 5, grandTotal: 105, payment: { mode: 'cash', cashAmount: 105 } }), 200);
});

async function hireCashier(token, assignedCounter = 'C1') {
  const phone = nextPhone();
  await call('POST', '/staff', {
    token,
    body: { name: 'Cashier', phone, password: 'pass12', assignedCounter, permissions: { canBill: true } },
  });
  return (await call('POST', '/auth/login', { body: { phone, password: 'pass12' } })).data.token;
}

test('staff bills stay on their own counter, and a price below the list is marked for the owner', async () => {
  const { token } = await newShop();
  await addProduct(token, { sellingPrice: 80, purchasePrice: 40 });
  const cashier = await hireCashier(token);
  const b = bill({ counterCode: 'OWNER' });
  await sync(cashier, [b]);
  const [own] = (await call('GET', '/bills', { token })).data.bills;
  assert.equal(own.counterCode, 'C1');
  assert.equal(own.priceAlert, true);
  assert.equal(own.items[0].costPrice, 40);
  const [theirs] = (await call('GET', '/bills', { token: cashier })).data.bills;
  assert.equal('costPrice' in theirs.items[0], false);
  assert.equal('priceAlert' in theirs, false);
});

test('a bill keeps the purchase price of the day it was made', async () => {
  const { token, businessId } = await newShop();
  await addProduct(token, { purchasePrice: 40 });
  await sync(token, [bill()]);
  await call('PUT', '/products/p1', { token, body: { purchasePrice: 49 } });
  assert.equal((await Invoice.findOne({ businessId })).items[0].costPrice, 40);
});

test('every device gets its own number, once', async () => {
  const { token } = await newShop();
  const ask = async (deviceId) => (await call('POST', '/shop/device', { token, body: { deviceId } })).data.deviceNo;
  const [a, again] = await Promise.all([ask('device-aaaa'), ask('device-aaaa')]);
  assert.equal(a, again);
  const b = await ask('device-bbbb');
  assert.notEqual(a, b);
  assert.equal(await ask('device-aaaa'), a);
  assert.equal((await call('POST', '/shop/device', { token, body: {} })).status, 400);

  await sync(token, [bill({ invoiceNumber: 'C1D2-26-0009' })]);
  const { shop } = (await call('GET', '/shop/profile', { token })).data;
  assert.equal(shop.invoiceSeqs[2026].C1D2, 9);
  assert.equal('devices' in shop, false);
});

test('some items of a bill can come back: money, stock and Udhaar follow, once', async () => {
  const { token, businessId } = await newShop();
  await addProduct(token);
  const b = bill({
    items: [
      { productId: 'p1', name: 'Dal', qty: 2, sellingPrice: 50, lineTotal: 100 },
      { productId: 'manual-1', name: 'Pen', qty: 1, sellingPrice: 20, lineTotal: 20, isManual: true },
    ],
    subtotal: 120,
    billDiscountAmount: 12,
    grandTotal: 108,
    payment: { mode: 'udhaar', status: 'credit', cashAmount: 78, udhaarAmount: 30 },
  });
  await sync(token, [b]);
  const back = {
    returnId: 'ret-1',
    items: [{ productId: 'p1', sellingPrice: 50, qty: 1 }],
    at: new Date().toISOString(),
  };
  const results = await Promise.all([1, 2].map(() => sync(token, [{ ...b, returns: [back] }])));
  assert.ok(results.every((r) => r.status === 200), JSON.stringify(results));

  let saved = await Invoice.findOne({ businessId });
  assert.equal(saved.grandTotal, 63); // 70 less 10%
  assert.equal(saved.billDiscountAmount, 7);
  assert.equal(saved.items[0].qty, 1);
  assert.equal(saved.returns.length, 1);
  assert.equal(saved.returns[0].refund, 45);
  assert.deepEqual([saved.payment.udhaarAmount, saved.payment.cashAmount, saved.payment.mode], [0, 63, 'cash']);
  assert.equal((await Product.findOne({ businessId })).stock, 9);
  assert.equal((await Customer.findOne({ businessId })).udhaarBalance, 0);

  // More than is left is ignored; then the whole rest comes back
  await sync(token, [{ ...b, returns: [{ ...back, returnId: 'ret-2', items: [{ productId: 'p9', sellingPrice: 1, qty: 1 }] }] }]);
  await sync(token, [{ ...b, status: 'returned' }]);
  saved = await Invoice.findOne({ businessId });
  assert.equal(saved.status, 'returned');
  assert.equal(saved.returns.length, 1);
  assert.equal((await Product.findOne({ businessId })).stock, 10);
  assert.equal((await Customer.findOne({ businessId })).udhaarBalance, 0);
});

test('returning items keeps GST, item discounts and weights right', () => {
  const inclusive = {
    items: [
      { productId: 'a', isLoose: true, weightGrams: 1500, sellingPrice: 40, lineTotal: 60, gstPercent: 0 },
      { productId: 'b', qty: 3, sellingPrice: 105, itemDiscount: 15, lineTotal: 300, gstPercent: 5 },
    ],
    subtotal: 375,
    itemDiscountTotal: 15,
    billDiscountAmount: 0,
    gstTotal: 14.29,
    grandTotal: 360,
    payment: { mode: 'upi', upiAmount: 360 },
  };
  const one = takeItemsOff(inclusive, [
    { productId: 'a', sellingPrice: 40, weightGrams: 500 },
    { productId: 'b', sellingPrice: 105, qty: 1 },
  ]);
  assert.equal(one.refund, 120);
  assert.equal(one.back.upi, 120);
  assert.equal(one.changes.gstTotal, 9.53);
  assert.equal(one.changes.items[0].weightGrams, 1000);
  assert.equal(one.changes.itemDiscountTotal, 10);

  const exclusive = {
    items: [{ productId: 'b', qty: 2, sellingPrice: 100, lineTotal: 210, gstPercent: 5 }],
    subtotal: 200,
    gstTotal: 10,
    grandTotal: 210,
    payment: { mode: 'udhaar' },
  };
  const half = takeItemsOff(exclusive, [{ productId: 'b', sellingPrice: 100, qty: 1 }]);
  assert.equal(half.refund, 105);
  assert.equal(half.back.udhaar, 105);
  assert.equal(half.changes.payment.udhaarAmount, 105);
  assert.deepEqual(takeItemsOff(exclusive, [{ productId: 'b', sellingPrice: 100, qty: 5 }]), { all: true });
  assert.equal(takeItemsOff(exclusive, [{ productId: 'x', qty: 5 }]), null);
});

test('udhaar payments: retry-safe, validated, change and advance', async () => {
  const { token } = await newShop();
  const { data } = await call('POST', '/customers', {
    token,
    body: { name: 'Mohan', phone: '9811111111', udhaarBalance: 500, clientTxnId: 'open-1' },
  });
  const id = data.customer._id;
  const pay = (body, who = id) => call('POST', `/customers/${who}/udhaar-payment`, { token, body });

  assert.equal((await pay({ receivedAmount: -5 })).status, 400);
  assert.equal((await pay({ receivedAmount: 'x' })).status, 400);
  const first = { receivedAmount: 200, mode: 'cash', clientTxnId: 'pay-1' };
  assert.equal((await pay(first, '9811111111')).data.customer.udhaarBalance, 300);
  assert.equal((await pay(first)).data.customer.udhaarBalance, 300);
  const change = await pay({ receivedAmount: 350 });
  assert.equal(change.data.customer.udhaarBalance, 0);
  assert.equal(change.data.transaction.amount, 300);
  assert.equal((await pay({ receivedAmount: 50 })).status, 400);
  assert.equal((await pay({ receivedAmount: 50, overpayAction: 'keep_advance' })).data.customer.udhaarBalance, -50);
});

test('an offline customer merges into one a bill already created', async () => {
  const { token } = await newShop();
  await sync(token, [bill({ customer: { name: 'Asha', phone: '9822222222' } })]);
  const body = { name: 'Asha', phone: '9822222222', udhaarBalance: 70, clientTxnId: 'open-2' };
  assert.equal((await call('POST', '/customers', { token, body })).status, 409);
  for (let i = 0; i < 2; i += 1) {
    const res = await call('POST', '/customers', { token, body: { ...body, merge: true } });
    assert.equal(res.data.customer.udhaarBalance, 70);
  }
});

test('one shop can never read or change another shop', async () => {
  const a = await newShop();
  const b = await newShop();
  const { data } = await addProduct(a.token);
  await sync(a.token, [bill()]);
  const id = data.product._id;
  assert.equal((await call('GET', '/products', { token: b.token })).data.items.length, 0);
  assert.equal((await call('GET', '/bills', { token: b.token })).data.bills.length, 0);
  assert.equal((await call('PUT', `/products/${id}`, { token: b.token, body: { sellingPrice: 1 } })).status, 404);
  await call('DELETE', `/products/${id}`, { token: b.token });
  const kept = await Product.findById(id);
  assert.equal(kept.sellingPrice, 50);
  await call('PUT', `/products/${id}`, { token: a.token, body: { businessId: b.businessId, name: 'Dal 2' } });
  assert.equal((await Product.findById(id)).businessId, a.businessId);
});

test('products: retry-safe create, literal search, validation, full paging', async () => {
  const { token, businessId } = await newShop();
  await addProduct(token);
  await addProduct(token);
  assert.equal(await Product.countDocuments({ businessId }), 1);
  assert.equal((await call('GET', '/products?search=(((', { token })).status, 200);
  assert.equal((await call('GET', '/products?limit=abc&page=-2', { token })).status, 200);
  assert.equal((await addProduct(token, { sellingPrice: 'abc' })).status, 400);
  assert.equal((await call('PUT', '/products/not-an-id', { token, body: { name: 'x' } })).status, 404);

  const rows = Array.from({ length: 25 }, (_, i) => ({ clientId: `b${i}`, name: `Item ${i}`, sellingPrice: 5 }));
  const imported = await call('POST', '/products/bulk-import', {
    token,
    body: { products: [...rows, { name: '', sellingPrice: 5 }] },
  });
  assert.equal(imported.data.importedCount, 25);
  assert.equal(imported.data.skipped.length, 1);

  const seen = new Set();
  let afterId = '';
  for (;;) {
    const { data } = await call('GET', `/products?limit=10&afterId=${afterId}`, { token });
    data.items.forEach((p) => seen.add(p._id));
    if (!data.hasMore) break;
    afterId = data.items[data.items.length - 1]._id;
  }
  assert.equal(seen.size, 26);
});

test('bills can be paged through completely by change time', async () => {
  const { token } = await newShop();
  await sync(token, Array.from({ length: 23 }, () => bill()));
  const seen = new Set();
  let cursor = { since: '2020-01-01T00:00:00.000Z', afterId: '' };
  for (;;) {
    const { data } = await call('GET', `/bills?since=${cursor.since}&afterId=${cursor.afterId}&limit=5`, { token });
    data.bills.forEach((b) => seen.add(b._id));
    if (!data.hasMore) break;
    cursor = data.cursor;
  }
  assert.equal(seen.size, 23);
});

test('the shop profile reports the last bill number per series', async () => {
  const { token } = await newShop();
  await sync(token, [bill({ invoiceNumber: 'SD-C1-2026-0009' }), bill({ invoiceNumber: 'SD-C1-2026-10001' })]);
  await sync(token, [bill({ invoiceNumber: 'SD-C1-2026-0003' }), bill({ invoiceNumber: 'SD-OWNER-2026-0004' })]);
  const { data } = await call('GET', '/shop/profile', { token });
  assert.deepEqual(data.shop.invoiceSeqs, { 2026: { C1: 10001, OWNER: 4 } });
});

test('stock movements accept both web and mobile 1.0.0 field names', async () => {
  const { token, businessId } = await newShop();
  const { data } = await addProduct(token);
  const adjust = (body) => call('POST', '/inventory/adjust', { token, body: { productId: data.product._id, ...body } });
  assert.equal((await adjust({ type: 'purchase', quantity: 5, unitCost: 30, clientTxnId: 'm1' })).status, 201);
  await adjust({ type: 'purchase', quantity: 5, unitCost: 30, clientTxnId: 'm1' });
  assert.equal((await adjust({ type: 'damage', qtyChange: 2, batchNumber: 'B1' })).status, 201);
  assert.equal((await adjust({ type: 'expired', quantity: 1, expiryDate: 'soon' })).status, 400);
  assert.equal((await adjust({ type: 'stolen', quantity: 1 })).status, 400);
  const p = await Product.findOne({ businessId });
  assert.equal(p.stock, 13);
  assert.equal(p.purchasePrice, 30);
});

test('cash entries: retry-safe and validated', async () => {
  const { token } = await newShop();
  const body = { type: 'out', amount: 40, clientTxnId: 'c1', entryDate: '2026-12-01' };
  await call('POST', '/cash', { token, body });
  await call('POST', '/cash', { token, body });
  assert.equal((await call('POST', '/cash', { token, body: { type: 'out', amount: 0 } })).status, 400);
  const { data } = await call('GET', '/cash', { token });
  assert.equal(data.entries.length, 1);
  assert.equal(data.entries[0].entryDate, '2026-12-01');
});

test('staff permissions, disabling and password changes apply immediately', async () => {
  const owner = await newShop();
  const phone = nextPhone();
  const permissions = { canBill: true, canManageUdhaar: false };
  const created = await call('POST', '/staff', {
    token: owner.token,
    body: { name: 'Amit', phone, password: '1234', permissions },
  });
  const id = created.data.staff._id;
  const signIn = async (password) =>
    (await call('POST', '/auth/login', { body: { phone, password } })).data.token;
  let token = await signIn('1234');

  assert.equal((await sync(token, [bill()])).status, 200);
  assert.equal((await call('GET', '/staff', { token })).status, 403);
  assert.equal((await call('GET', '/cash', { token })).status, 403);
  assert.equal((await call('POST', '/customers', { token, body: {} })).status, 403);

  const update = (body) => call('PUT', `/staff/${id}`, { token: owner.token, body });
  await update({ permissions: { canBill: false } });
  assert.equal((await sync(token, [bill()])).status, 403);
  await update({ password: '5678' });
  assert.equal((await call('GET', '/products', { token })).status, 401);
  token = await signIn('5678');
  await update({ isActive: false });
  assert.equal((await call('GET', '/products', { token })).status, 401);
});

test('a cashier gets only their own counter, and never purchase prices', async () => {
  const { token } = await newShop();
  await addProduct(token, { purchasePrice: 40 });
  const all = { canBill: true, canManageProducts: true, canViewReports: true, canManageUdhaar: true };
  const hire = async (assignedCounter, permissions) => {
    const phone = nextPhone();
    const made = await call('POST', '/staff', {
      token,
      body: { name: assignedCounter, phone, password: 'pass1', assignedCounter, permissions },
    });
    const { data } = await call('POST', '/auth/login', { body: { phone, password: 'pass1' } });
    return { id: made.data.staff?._id, token: data.token };
  };
  const c1 = await hire('C1', all);
  const c2 = await hire('C2', { ...all, canManageProducts: false, canManageUdhaar: false });

  const mine = bill({ counterCode: 'C1', payment: udhaar });
  const other = bill({ counterCode: 'C2' });
  const owners = bill({ counterCode: 'OWNER' });
  await sync(token, [mine, other, owners]);
  const seen = async (t, query = '') =>
    (await call('GET', `/bills${query}`, { token: t })).data.bills.map((b) => b.clientTxnId).sort();
  assert.equal((await seen(token)).length, 3);
  for (const query of ['', '?since=2020-01-01T00:00:00Z']) {
    assert.deepEqual(await seen(c1.token, query), [mine.clientTxnId]);
    assert.deepEqual(await seen(c2.token, query), [other.clientTxnId]);
  }

  assert.equal((await call('POST', `/bills/${other.clientTxnId}/return`, { token: c1.token, body: {} })).status, 403);
  assert.equal((await sync(c1.token, [{ ...other, status: 'returned' }])).status, 400);
  assert.equal((await call('POST', `/bills/${other.clientTxnId}/return`, { token: c2.token, body: {} })).status, 200);

  // Purchase prices: not sent, and not erased by an app that does not know them
  const products = (await call('GET', '/products?limit=10&afterId=', { token: c1.token })).data.items;
  assert.equal('purchasePrice' in products[0], false);
  const saved = await addProduct(c1.token, { sellingPrice: 55, purchasePrice: 0 });
  assert.equal('purchasePrice' in saved.data.product, false);
  const adjust = { productId: 'p1', type: 'purchase', quantity: 1, unitCost: 42 };
  const moved = await call('POST', '/inventory/adjust', { token, body: adjust });
  assert.equal(moved.data.product.purchasePrice, 42);
  const movements = (await call('GET', '/inventory/movements', { token: c1.token })).data.movements;
  assert.equal('unitCost' in movements[0], false);
  await addProduct(c1.token, { sellingPrice: 56 });
  const [real] = (await call('GET', '/products', { token })).data.items;
  assert.deepEqual([real.sellingPrice, real.purchasePrice], [56, 42]);
  for (const path of ['/inventory/suppliers', '/inventory/movements', '/subscription', '/staff', '/salary']) {
    assert.equal((await call('GET', path, { token: c2.token })).status, 403, path);
  }

  // Cash and Udhaar payments carry the counter that took them
  const cash = { type: 'out', amount: 10 };
  await call('POST', '/cash', { token, body: cash });
  const own = await call('POST', '/cash', { token: c1.token, body: { ...cash, counterCode: 'OWNER' } });
  assert.equal(own.data.entry.counterCode, 'C1');
  assert.equal((await call('GET', '/cash', { token: c1.token })).data.entries.length, 1);
  assert.equal((await call('GET', '/cash', { token })).data.entries.length, 2);
  const [customer] = (await call('GET', '/customers', { token: c1.token })).data.customers;
  const pay = (t, amount) =>
    call('POST', `/customers/${customer._id}/udhaar-payment`, { token: t, body: { receivedAmount: amount } });
  assert.equal((await pay(c1.token, 30)).data.transaction.counterCode, 'C1');
  assert.equal((await pay(token, 20)).data.transaction.counterCode, 'OWNER');
  const txns = async (t) => (await call('GET', '/customers/udhaar-transactions', { token: t })).data.transactions;
  assert.equal((await txns(c1.token)).length, 3);
  assert.equal((await txns(c2.token)).length, 0);

  // Moving someone to another counter applies to their next request
  await call('PUT', `/staff/${c1.id}`, { token, body: { assignedCounter: 'C2' } });
  assert.deepEqual(await seen(c1.token), [other.clientTxnId]);
});

test('forgot password: OTP works once, wrong guesses run out, no secrets leak', async () => {
  const { phone, token } = await newShop();
  const ask = async () => (await call('POST', '/auth/forgot-password', { body: { phone } })).data.devOtp;
  const reset = (otp) => call('POST', '/auth/reset-password', { body: { phone, otp, newPassword: 'newpass1' } });

  let otp = await ask();
  for (let i = 0; i < 5; i += 1) await reset('000000');
  assert.equal((await reset(otp)).status, 400);
  otp = await ask();
  assert.equal((await reset(otp)).status, 200);
  assert.equal((await reset(otp)).status, 400);
  assert.equal((await call('GET', '/products', { token })).status, 401);

  const { data } = await call('POST', '/auth/login', { body: { phone, password: 'newpass1' } });
  const me = await call('GET', '/auth/me', { token: data.token });
  assert.ok(!JSON.stringify(me.data).match(/passwordHash|resetOtp/));

  process.env.NODE_ENV = 'production';
  const live = await call('POST', '/auth/forgot-password', { body: { phone } });
  delete process.env.NODE_ENV;
  assert.equal(live.status, 503);
  assert.equal(live.data.devOtp, undefined);
});

test('super admin: suspend, reset password, approve plan, settings', async () => {
  const shop = await newShop();
  const admin = await newAdmin();
  const profile = () => call('GET', '/shop/profile', { token: shop.token });

  assert.equal((await call('GET', '/admin/shops', { token: shop.token })).status, 403);
  assert.equal((await call('GET', '/products', { token: admin })).status, 401);

  const status = (s) => call('PATCH', `/admin/shops/${shop.businessId}/status`, { token: admin, body: { status: s } });
  await status('suspended');
  assert.equal((await profile()).data.code, 'SHOP_SUSPENDED');
  await status('active');

  assert.equal((await call('POST', '/subscription/upgrade', { token: shop.token, body: { planId: 'pro' } })).status, 202);
  await call('POST', '/subscription/upgrade', { token: shop.token, body: { planId: 'starter' } });
  assert.equal((await profile()).data.shop.plan, 'trial');
  const payments = await call('GET', '/admin/payments?status=pending', { token: admin });
  const mine = payments.data.items.filter((p) => p.businessId === shop.businessId);
  assert.equal(mine.length, 1);
  await call('PATCH', `/admin/payments/${mine[0]._id}/status`, { token: admin, body: { status: 'successful' } });
  const live = (await profile()).data.shop;
  assert.equal(live.plan, 'basic');
  assert.ok(new Date(live.subscriptionEndsAt) > Date.now() + 29 * 86400000);

  const user = await User.findOne({ businessId: shop.businessId });
  const { data } = await call('POST', `/admin/users/${user._id}/reset-password`, { token: admin });
  assert.equal((await profile()).status, 401);
  const again = await call('POST', '/auth/login', { body: { phone: shop.phone, password: data.temporaryPassword } });
  assert.equal(again.status, 200);

  for (const path of ['/admin/users', '/admin/shops', `/admin/shops/${shop.businessId}`, '/admin/search?q=((']) {
    const res = await call('GET', path, { token: admin });
    assert.equal(res.status, 200, path);
    assert.ok(!JSON.stringify(res.data).match(/passwordHash|resetOtp/), path);
  }

  await call('PUT', '/admin/settings', { token: admin, body: { requireShopApproval: true, defaultTrialDays: 30 } });
  const phone = nextPhone();
  const body = { ownerName: 'New', shopName: 'New Shop', phone, password: 'secret1' };
  const pending = await call('POST', '/auth/register', { body });
  assert.equal(pending.data.pendingApproval, true);
  assert.equal(pending.data.token, undefined);
  assert.equal((await call('POST', '/auth/login', { body })).data.code, 'SHOP_PENDING');
  await call('PUT', '/admin/settings', { token: admin, body: { requireShopApproval: false, allowNewRegistrations: false } });
  assert.equal((await call('POST', '/auth/register', { body: { ...body, phone: nextPhone() } })).status, 403);
  await call('PUT', '/admin/settings', { token: admin, body: { allowNewRegistrations: true } });
});

test('plan prices flow from super admin to owner, payment, plan and income', async () => {
  const admin = await newAdmin();
  const DAY = 86400000;
  const asAdmin = (method, path, body) => call(method, `/admin${path}`, { token: admin, body });
  const income = async () => (await asAdmin('GET', '/dashboard')).data.kpis;
  const owner = (shop) => ({
    sub: async () => (await call('GET', '/subscription', { token: shop.token })).data,
    ask: (body) => call('POST', '/subscription/upgrade', { token: shop.token, body }),
  });
  const daysLeft = (sub) => Math.round((new Date(sub.endsAt) - Date.now()) / DAY);

  const shop = await newShop();
  const me = owner(shop);
  const before = await income();
  assert.deepEqual((await me.sub()).plans.map((p) => p.id), ['basic', 'premium', 'enterprise']);

  // A new price reaches the owner, and other saved values stay
  const saved = await asAdmin('PUT', '/plans/BASIC', { monthlyPrice: 349, annualPrice: 3490, name: 'Basic Plus' });
  assert.equal(saved.data.plan.maxStaff, 2);
  const basic = (await me.sub()).plans.find((p) => p.id === 'basic');
  assert.deepEqual([basic.name, basic.priceMonthly, basic.priceAnnual], ['Basic Plus', 349, 3490]);

  // Asking with an old price on screen is refused; the amount comes from the server
  const stale = await me.ask({ planId: 'basic', billingCycle: 'monthly', amount: 299 });
  assert.deepEqual([stale.status, stale.data.code], [409, 'PRICE_CHANGED']);
  assert.equal((await me.sub()).pendingRequest, null);
  assert.equal((await me.ask({ planId: 'starter' })).data.request.amount, 349);
  const { request } = (await me.ask({ planId: 'basic', billingCycle: 'annual', amount: 3490 })).data;
  assert.deepEqual([request.amount, request.planCode, request.billingCycle], [3490, 'BASIC', 'annual']);

  // A later price change leaves the open request alone
  await asAdmin('PUT', '/plans/BASIC', { monthlyPrice: 399, annualPrice: 3990 });
  assert.equal((await me.sub()).pendingRequest.amount, 3490);

  // The admin confirms exactly what is on their screen, once
  const setStatus = (id, body) => asAdmin('PATCH', `/payments/${id}/status`, body);
  assert.equal((await setStatus(request._id, { status: 'successful', amount: 349 })).status, 409);
  assert.equal((await me.sub()).plan, 'trial');
  const twice = await Promise.all([1, 2].map(() => setStatus(request._id, { status: 'successful', amount: 3490 })));
  assert.deepEqual(twice.map((r) => r.status), [200, 200]);
  let sub = await me.sub();
  assert.deepEqual([sub.plan, sub.planName, daysLeft(sub), sub.pendingRequest], ['basic', 'Basic Plus', 365, null]);
  let now = await income();
  assert.equal(now.totalRevenue - before.totalRevenue, 3490);
  assert.ok(Math.abs(now.mrr - before.mrr - 3490 / 12) <= 1);

  // Moving up keeps the value of the days left, not the days: 365 x 399 / 599 + 30
  const up = (await me.ask({ planId: 'premium', amount: 599 })).data.request;
  await setStatus(up._id, { status: 'successful' });
  sub = await me.sub();
  assert.deepEqual([sub.plan, daysLeft(sub)], ['premium', 273]);

  // A refund puts the earlier plan back and takes the money out of the income
  assert.equal((await setStatus(up._id, { status: 'refunded' })).status, 200);
  assert.equal((await setStatus(up._id, { status: 'successful' })).status, 409);
  sub = await me.sub();
  assert.deepEqual([sub.plan, daysLeft(sub)], ['basic', 365]);
  assert.equal((await income()).totalRevenue - before.totalRevenue, 3490);
  await setStatus(request._id, { status: 'refunded' });
  assert.equal((await me.sub()).plan, 'trial');
  now = await income();
  assert.deepEqual([now.totalRevenue, now.mrr], [before.totalRevenue, before.mrr]);

  // Plans that are off, free or not sold for that period cannot be requested
  await asAdmin('PUT', '/plans/BASIC', { isActive: false });
  assert.equal((await me.ask({ planId: 'basic' })).status, 400);
  assert.ok(!(await me.sub()).plans.some((p) => p.id === 'basic'));
  await asAdmin('PUT', '/plans/BASIC', { isActive: true, annualPrice: 0 });
  assert.equal((await me.ask({ planId: 'basic', billingCycle: 'annual' })).status, 400);
  assert.equal((await me.ask({ planId: 'free' })).status, 400);

  // A plan the super admin adds can be bought and given by hand
  const gold = { code: 'gold', name: 'Gold', monthlyPrice: 999, annualPrice: 9990, isNew: true };
  assert.equal((await asAdmin('POST', '/plans', gold)).status, 200);
  assert.equal((await asAdmin('POST', '/plans', gold)).status, 409);
  assert.equal((await asAdmin('POST', '/plans', { ...gold, code: 'pro' })).status, 400);
  assert.equal((await asAdmin('PUT', '/plans/GOLD', { monthlyPrice: '' })).status, 400);
  assert.equal((await asAdmin('PUT', '/plans/GOLD', { monthlyPrice: -5 })).status, 400);
  const other = await newShop();
  const paid = (await owner(other).ask({ planId: 'gold', amount: 999 })).data.request;
  await setStatus(paid._id, { status: 'successful' });
  assert.equal((await owner(other).sub()).planName, 'Gold');
  assert.equal((await income()).mrr - before.mrr, 999);

  const assign = (body) => asAdmin('POST', `/shops/${shop.businessId}/subscription`, body);
  assert.equal((await assign({ planCode: 'nothing' })).status, 400);
  await assign({ planCode: 'gold', billingCycle: 'annual' });
  assert.equal(daysLeft(await me.sub()), 365);
  assert.equal((await income()).mrr - before.mrr, 999);
  await assign({ planCode: 'trial', durationDays: 20 });
  sub = await me.sub();
  assert.deepEqual([sub.plan, daysLeft(sub)], ['trial', 20]);
});

test('an ended plan stops new bills, keeps old ones, and renewing lets everything through', async () => {
  const shop = await newShop();
  const admin = await newAdmin();
  const DAY = 86400000;
  const ago = (days) => new Date(Date.now() - days * DAY);
  const setTrial = (trialEndsAt) => Shop.updateOne({ businessId: shop.businessId }, { trialEndsAt });
  const settings = (body) => call('PUT', '/admin/settings', { token: admin, body });
  const inShop = async (status) =>
    (await call('GET', `/admin/shops?status=${status}&limit=100`, { token: admin })).data.items.some(
      (s) => s.businessId === shop.businessId
    );
  await addProduct(shop.token);

  // Inside the grace days everything still works
  await setTrial(ago(3));
  assert.equal((await sync(shop.token, [bill()])).status, 200);
  assert.equal(await inShop('expired'), true);
  assert.equal(await inShop('active'), false);

  // Two days after the grace: a new bill is refused, one made before the stop is accepted
  await setTrial(ago(9));
  const fresh = bill();
  const early = bill({ createdAt: ago(5).toISOString() });
  const mixed = await sync(shop.token, [fresh, early]);
  assert.deepEqual(mixed.data.syncedIds, [early.clientTxnId]);
  assert.match(mixed.data.failed[0].message, /plan has ended/);
  assert.equal(mixed.data.failed[0].retry, false);
  // Money owed and returns still work
  const returned = await sync(shop.token, [{ ...early, status: 'returned' }]);
  assert.equal(returned.status, 200);
  const staff = { name: 'Sita', phone: nextPhone(), password: '1234' };
  assert.equal((await call('POST', '/staff', { token: shop.token, body: staff })).data.code, 'PLAN_ENDED');

  // Setting the clock back does not help for long
  await setTrial(ago(20));
  assert.equal((await sync(shop.token, [bill({ createdAt: ago(15).toISOString() })])).status, 400);
  const { planAccess } = (await call('GET', '/shop/profile', { token: shop.token })).data.shop;
  assert.ok(new Date(planAccess.stopsAt) < new Date());

  // The super admin can switch the rule off
  await settings({ stopWhenPlanEnds: false });
  assert.equal((await sync(shop.token, [bill()])).status, 200);
  await settings({ stopWhenPlanEnds: true });
  assert.equal((await settings({ planGraceDays: -1 })).status, 400);
  assert.equal((await settings({ defaultTrialDays: 'x' })).status, 400);

  // After paying, the refused bill goes up
  const { request } = (await call('POST', '/subscription/upgrade', { token: shop.token, body: { planId: 'premium' } })).data;
  await call('PATCH', `/admin/payments/${request._id}/status`, { token: admin, body: { status: 'successful' } });
  assert.equal((await sync(shop.token, [fresh])).status, 200);
  const sub = (await call('GET', '/subscription', { token: shop.token })).data;
  assert.equal(sub.payments[0].status, 'successful');
});

test('plan limits hold for staff, counters and products', async () => {
  const shop = await newShop();
  const admin = await newAdmin();
  const asAdmin = (method, path, body) => call(method, `/admin${path}`, { token: admin, body });
  const plan = { code: 'tiny', name: 'Tiny', monthlyPrice: 10, annualPrice: 100, maxStaff: 2, maxCounters: 1, maxProducts: 2 };
  assert.equal((await asAdmin('POST', '/plans', plan)).status, 200);
  await asAdmin('POST', `/shops/${shop.businessId}/subscription`, { planCode: 'tiny' });

  const add = (counter) =>
    call('POST', '/staff', { token: shop.token, body: { name: 'S', phone: nextPhone(), password: '1234', assignedCounter: counter } });
  const edit = (id, body) => call('PUT', `/staff/${id}`, { token: shop.token, body });
  const first = (await add('C1')).data.staff;
  assert.equal((await add('C2')).data.code, 'PLAN_LIMIT');
  assert.equal((await add('C1')).status, 201);
  assert.equal((await add('C1')).data.code, 'PLAN_LIMIT');
  await edit(first._id, { isActive: false });
  const third = (await add('C1')).data.staff;
  assert.equal((await edit(first._id, { isActive: true })).data.code, 'PLAN_LIMIT');
  assert.equal((await edit(third._id, { assignedCounter: 'C2' })).data.code, 'PLAN_LIMIT');
  assert.equal((await edit(third._id, { name: 'Same place' })).status, 200);

  await addProduct(shop.token);
  await addProduct(shop.token, { clientId: 'p2' });
  assert.equal((await addProduct(shop.token, { clientId: 'p3' })).data.code, 'PLAN_LIMIT');
  assert.equal((await addProduct(shop.token, { clientId: 'p2', name: 'Rice' })).status, 201);
  const bulk = (ids) =>
    call('POST', '/products/bulk-import', {
      token: shop.token,
      body: { products: ids.map((clientId) => ({ clientId, name: clientId, sellingPrice: 5 })) },
    });
  assert.equal((await bulk(['p1', 'p2'])).status, 201);
  assert.equal((await bulk(['p1', 'p9'])).data.code, 'PLAN_LIMIT');

  // A plan smaller than the shop cannot be bought
  await asAdmin('POST', '/plans', { ...plan, code: 'mini', name: 'Mini', maxStaff: 1 });
  const small = await call('POST', '/subscription/upgrade', { token: shop.token, body: { planId: 'mini' } });
  assert.deepEqual([small.status, small.data.code], [409, 'PLAN_TOO_SMALL']);

  const details = (await asAdmin('GET', `/shops/${shop.businessId}`)).data;
  assert.deepEqual(details.usage, { staff: 2, counters: 1, products: 2 });
  assert.equal(details.access.limits.maxStaff, 2);

  // Two taps make one request
  const ask = () => call('POST', '/subscription/upgrade', { token: shop.token, body: { planId: 'tiny' } });
  assert.deepEqual((await Promise.all([ask(), ask(), ask()])).map((r) => r.status), [202, 202, 202]);
  const waiting = await asAdmin('GET', '/payments?status=pending&limit=100');
  assert.equal(waiting.data.items.filter((p) => p.businessId === shop.businessId).length, 1);
});

test('what the super admin decides about a shop or a person stays decided', async () => {
  const shop = await newShop();
  const admin = await newAdmin();
  const asAdmin = (method, path, body) => call(method, `/admin${path}`, { token: admin, body });
  const setStatus = (status) => asAdmin('PATCH', `/shops/${shop.businessId}/status`, { status });
  const assign = () => asAdmin('POST', `/shops/${shop.businessId}/subscription`, { planCode: 'premium' });
  const status = async () => (await Shop.findOne({ businessId: shop.businessId }).lean()).subscriptionStatus;

  await setStatus('suspended');
  await assign();
  assert.equal(await status(), 'suspended');

  // The trial starts at approval, not while waiting
  await Shop.updateOne(
    { businessId: shop.businessId },
    { subscriptionStatus: 'pending', plan: 'trial', trialEndsAt: new Date(Date.now() - 86400000) }
  );
  const before = (await asAdmin('GET', '/waiting')).data.shops;
  await assign();
  assert.equal(await status(), 'pending');
  await Shop.updateOne({ businessId: shop.businessId }, { plan: 'trial' });
  await setStatus('active');
  assert.equal((await asAdmin('GET', '/waiting')).data.shops, before - 1);
  const approved = await Shop.findOne({ businessId: shop.businessId }).lean();
  assert.ok(approved.trialEndsAt > new Date(Date.now() + 5 * 86400000));

  const phone = nextPhone();
  const { staff } = (await call('POST', '/staff', { token: shop.token, body: { name: 'Bad', phone, password: '1234' } })).data;
  await asAdmin('PATCH', `/users/${staff._id}/status`, { isActive: false });
  const path = `/staff/${staff._id}`;
  assert.equal((await call('PUT', path, { token: shop.token, body: { isActive: true } })).status, 403);
  assert.equal((await call('DELETE', path, { token: shop.token })).status, 403);
  assert.equal((await call('POST', '/auth/login', { body: { phone, password: '1234' } })).status, 403);
  await asAdmin('PATCH', `/users/${staff._id}/status`, { isActive: true });
  assert.equal((await call('POST', '/auth/login', { body: { phone, password: '1234' } })).status, 200);
});

test('announcements and support requests reach the right people only', async () => {
  const [mine, other] = [await newShop(), await newShop()];
  const admin = await newAdmin();
  const asAdmin = (method, path, body) => call(method, `/admin${path}`, { token: admin, body });
  const inbox = async (shop) => (await call('GET', '/support/inbox', { token: shop.token })).data;
  const titles = async (shop) => (await inbox(shop)).announcements.map((a) => a.title).sort();
  const send = (title, targetType, targetValue) =>
    asAdmin('POST', '/announcements', { title, message: 'Hello', targetType, targetValue });

  await call('PUT', '/shop/profile', { token: mine.token, body: { city: 'Pune', stateName: 'Maharashtra' } });
  await asAdmin('POST', `/shops/${other.businessId}/subscription`, { planCode: 'premium' });
  const all = await send('all', 'all');
  assert.equal((await send('pune', 'location', 'pune')).data.announcement.sentCount, 1);
  await send('premium', 'plan', 'premium');
  await send('one', 'shops', mine.businessId);
  assert.equal((await send('nobody', 'location', 'Atlantis')).status, 400);
  assert.equal((await send('blank', 'plan', '')).status, 400);
  assert.deepEqual(await titles(mine), ['all', 'one', 'pune']);
  assert.deepEqual(await titles(other), ['all', 'premium']);
  await asAdmin('DELETE', `/announcements/${all.data.announcement._id}`);
  assert.deepEqual(await titles(other), ['premium']);

  const ask = (body) => call('POST', '/support/tickets', { token: mine.token, body });
  assert.equal((await ask({ subject: ' ', description: 'x' })).status, 400);
  const { ticket } = (await ask({ subject: 'Printer', description: 'Not printing' })).data;
  const list = (await asAdmin('GET', '/tickets?status=open')).data.tickets;
  assert.ok(list.some((t) => t.ticketId === ticket.ticketId && t.shopName === 'Test Shop'));
  const answered = await asAdmin('PATCH', `/tickets/${ticket._id}`, { reply: 'Turn it on' });
  assert.equal(answered.data.ticket.status, 'waiting');
  assert.equal((await inbox(mine)).tickets[0].replies[0].message, 'Turn it on');
  assert.equal((await inbox(other)).tickets.length, 0);
  const reply = (token) => call('POST', `/support/tickets/${ticket._id}/reply`, { token, body: { message: 'Still off' } });
  assert.equal((await reply(other.token)).status, 404);
  assert.equal((await reply(mine.token)).data.ticket.status, 'open');
  for (let i = 0; i < 4; i += 1) await ask({ subject: `More ${i}`, description: 'x' });
  assert.equal((await ask({ subject: 'Sixth', description: 'x' })).status, 429);

  // The contact is public, but only once the super admin turns it on
  const contact = async () => (await call('GET', '/support/contact')).data;
  await asAdmin('PUT', '/settings', { supportPhone: '', supportEmail: '' });
  assert.equal((await asAdmin('PUT', '/settings', { showSupportContact: true, supportPhone: '', supportEmail: '' })).status, 400);
  await asAdmin('PUT', '/settings', { supportPhone: '9800000001' });
  assert.deepEqual(await contact(), { phone: '', email: '' });
  await asAdmin('PUT', '/settings', { showSupportContact: true });
  assert.equal((await contact()).phone, '9800000001');
});

test('shop profile updates are validated', async () => {
  const { token } = await newShop();
  const put = (body) => call('PUT', '/shop/profile', { token, body });
  assert.equal((await put({ name: ' ' })).status, 400);
  assert.equal((await put({ phone: '' })).status, 400);
  assert.equal((await put({ gstin: 'ABC' })).status, 400);
  assert.equal((await put({ paperSize: 'A4' })).status, 400);
  assert.equal((await put({ plan: 'pro', upiId: 'shop@upi' })).data.shop.plan, 'trial');
});

test('Udhaar payment keeps the day it was collected on', async () => {
  const { token, businessId } = await newShop();
  await call('POST', '/bills/sync', { token, body: { bills: [bill({ payment: udhaar })] } });
  const yesterday = new Date(Date.now() - 86400000).toISOString();
  const pay = (clientTxnId, paidAt) =>
    call('POST', '/customers/9876500000/udhaar-payment', {
      token,
      body: { receivedAmount: 30, mode: 'cash', clientTxnId, paidAt },
    });
  assert.equal((await pay('late', yesterday)).data.transaction.createdAt, yesterday);
  const wrongClock = await pay('future', '2099-01-01T00:00:00.000Z');
  assert.ok(Date.now() - new Date(wrongClock.data.transaction.createdAt) < 60000);
  assert.equal((await Customer.findOne({ businessId })).udhaarBalance, 40);
});

test('repair finds and restores Udhaar that old versions lost, once', async () => {
  const { token, businessId } = await newShop();
  await call('POST', '/bills/sync', { token, body: { bills: [bill({ payment: udhaar }), bill({ payment: udhaar })] } });
  const [lost, kept] = await Invoice.find({ businessId }).sort({ createdAt: 1 });
  // What an interrupted save by the old code left behind, and an entry in its older format
  await Udhaar.deleteOne({ businessId, clientTxnId: `bill:${lost.clientTxnId}` });
  await Udhaar.updateOne({ businessId, clientTxnId: `bill:${kept.clientTxnId}` }, { $unset: { clientTxnId: 1 } });
  await Customer.updateOne({ businessId }, { udhaarBalance: 100 });

  const found = await findMissingUdhaar({ businessId });
  assert.deepEqual(found.map((f) => [f.bill.invoiceNumber, f.credit]), [[lost.invoiceNumber, 100]]);
  assert.equal(await restoreUdhaar(found[0].bill), true);
  assert.equal(await restoreUdhaar(found[0].bill), false);
  assert.equal((await Customer.findOne({ businessId })).udhaarBalance, 200);
  assert.equal((await findMissingUdhaar({ businessId })).length, 0);
});

test('salary formula: monthly, daily, half days and raises', () => {
  const marks = { '2026-11-02': 'absent', '2026-11-03': 'half' };
  const entries = [
    { type: 'bonus', amount: 500 },
    { type: 'deduction', amount: 200 },
    { type: 'advance', amount: 1000 },
    { type: 'payment', amount: 3000 },
  ];
  const monthly = salaryFor({ month: '2026-11', rate: { type: 'monthly', amount: 9000 }, marks, activeDays: ['2026-11-02'], entries });
  assert.equal(monthly.absentCut, 450); // 9000 / 30 days, for one and a half days
  assert.equal(monthly.net, 8850);
  assert.equal(monthly.due, 4850);
  const daily = salaryFor({ month: '2026-11', rate: { type: 'daily', amount: 400 }, marks, activeDays: ['2026-11-01', '2026-11-02'] });
  assert.deepEqual([daily.present, daily.half, daily.absent, daily.net], [1, 1, 1, 600]);
  const rates = [{ from: '2026-10', amount: 1 }, { from: '2026-12', amount: 2 }];
  assert.deepEqual(['2026-09', '2026-11', '2027-01'].map((m) => rateForMonth(rates, m)?.amount), [undefined, 1, 2]);
});

test('salary: owner only, retry-safe, never overpaid, cash book follows', async () => {
  const { token, businessId } = await newShop();
  const phone = nextPhone();
  const made = await call('POST', '/staff', { token, body: { name: 'Ravi', phone, password: 'pass1' } });
  const id = made.data.staff._id;
  const cashier = (await call('POST', '/auth/login', { body: { phone, password: 'pass1' } })).data.token;
  await call('POST', '/bills/sync', { token: cashier, body: { bills: [bill()] } });
  const row = async () => (await call('GET', '/salary', { token })).data.rows[0];
  const add = (body) => call('POST', `/salary/${id}/entries`, { token, body });
  const cash = async () => (await call('GET', '/cash', { token })).data.entries.map((e) => e.amount);

  assert.equal((await call('GET', '/salary', { token: cashier })).status, 403);
  assert.equal((await add({ type: 'payment', amount: 10, clientTxnId: 'early' })).status, 400); // no salary yet
  assert.equal((await call('PUT', `/salary/${id}/rate`, { token, body: { type: 'daily', amount: 500 } })).status, 200);
  assert.deepEqual([(await row()).present, (await row()).net, (await row()).salesTotal], [1, 500, 100]);

  const pay = { type: 'payment', amount: 300, mode: 'cash', clientTxnId: 'pay1' };
  await add(pay);
  assert.equal((await add(pay)).status, 201); // retry
  assert.equal((await row()).due, 200);
  assert.deepEqual(await cash(), [300]);
  assert.equal((await add({ ...pay, clientTxnId: 'pay2' })).status, 400); // more than is due
  await add({ type: 'advance', amount: 250, mode: 'upi', clientTxnId: 'adv' });
  assert.equal((await row()).due, -50);
  assert.deepEqual(await cash(), [300]); // UPI never touches the drawer

  const day = (await call('GET', '/salary', { token })).data.today;
  const mark = (status, d = day) => call('PUT', `/salary/${id}/attendance`, { token, body: { day: d, status } });
  await mark('half');
  assert.equal((await row()).net, 250);
  await mark('auto');
  assert.equal((await row()).net, 500);
  assert.equal((await mark('present', '2099-01-01')).status, 400);
  assert.equal((await mark('present', '2026-02-31')).status, 400);

  const paid = (await row()).entries.find((e) => e.type === 'payment');
  await call('DELETE', `/salary/entries/${paid._id}`, { token });
  assert.deepEqual(await cash(), []);

  const other = await newShop();
  assert.equal((await call('PUT', `/salary/${id}/rate`, { token: other.token, body: { type: 'daily', amount: 1 } })).status, 404);
  assert.equal((await call('GET', '/salary', { token: other.token })).data.rows.length, 0);

  await call('DELETE', `/staff/${id}`, { token });
  const gone = await row();
  assert.deepEqual([gone.staff.name, gone.staff.removed, gone.advance], ['Ravi', true, 250]);
  assert.equal(await User.countDocuments({ businessId, role: 'cashier' }), 0);
});

test('bad requests get clean errors', async () => {
  const { token } = await newShop();
  assert.equal((await call('GET', '/nothing-here', { token })).status, 404);
  assert.equal((await call('GET', '/products')).status, 401);
  assert.equal((await call('DELETE', '/cash/not-an-id', { token })).status, 400);
  const res = await fetch(`${base}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{bad json',
  });
  assert.equal(res.status, 400);
});

test('production refuses a missing or example JWT secret', () => {
  const secret = process.env.JWT_SECRET;
  process.env.NODE_ENV = 'production';
  try {
    delete process.env.JWT_SECRET;
    assert.throws(getJwtSecret);
    process.env.JWT_SECRET = 'change_this_to_a_strong_secret_key';
    assert.throws(getJwtSecret);
  } finally {
    delete process.env.NODE_ENV;
    process.env.JWT_SECRET = secret;
  }
});
