import React, { createContext, useContext, useEffect, useState } from 'react';
import { ensureSeeded, storage } from '../services/storage';
import { generateInvoiceNumber } from '../utils/formatters';

const AppContext = createContext(null);

export function AppProvider({ children }) {
  const [ready, setReady] = useState(false);
  const [user, setUser] = useState(null);
  const [shop, setShop] = useState(null);
  const [products, setProducts] = useState([]);
  const [bills, setBills] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [udhaarTxns, setUdhaarTxns] = useState([]);

  async function reloadAll() {
    const [u, s, p, b, c, tx] = await Promise.all([
      storage.getSession(),
      storage.getShop(),
      storage.getProducts(),
      storage.getBills(),
      storage.getCustomers(),
      storage.getUdhaarTxns(),
    ]);
    setUser(u);
    setShop(s);
    setProducts(p);
    setBills(b);
    setCustomers(c);
    setUdhaarTxns(tx);
  }

  useEffect(() => {
    async function init() {
      await ensureSeeded();
      await reloadAll();
      setReady(true);
    }
    init();
  }, []);

  async function login(userData) {
    await storage.saveSession(userData);
    setUser(userData);
  }

  async function logout() {
    await storage.clearSession();
    setUser(null);
  }

  async function saveProduct(product) {
    const exists = products.some((p) => p.id === product.id);
    const next = exists
      ? products.map((p) => (p.id === product.id ? product : p))
      : [product, ...products];
    setProducts(next);
    await storage.saveProducts(next);
  }

  async function createBill({ items, customer, payment, subtotal, gstTotal, grandTotal }) {
    const seq = Number(shop?.invoiceSeq || 1);
    const invoiceNumber = generateInvoiceNumber(shop?.counterPrefix || 'C1', seq);
    const now = new Date().toISOString();

    const bill = {
      id: `bill-${Date.now()}`,
      clientTxnId: `txn-${Date.now()}`,
      invoiceNumber,
      createdAt: now,
      customer,
      items,
      subtotal,
      gstTotal,
      grandTotal,
      payment,
      status: 'completed',
      syncStatus: 'pending',
    };

    const nextBills = [bill, ...bills];
    setBills(nextBills);
    await storage.saveBills(nextBills);

    // Deduct stock
    const nextProducts = products.map((p) => {
      const bought = items.find((i) => i.productId === p.id && !i.isManual);
      if (!bought) return p;
      const deduct = bought.isLoose ? (bought.weightGrams || 0) / 1000 : bought.qty || 0;
      return {
        ...p,
        stock: Math.max(0, Math.round((Number(p.stock) - deduct) * 100) / 100),
      };
    });
    setProducts(nextProducts);
    await storage.saveProducts(nextProducts);

    // Update Udhaar if credit bill
    if (payment.mode === 'udhaar' && customer?.phone) {
      const cleanPhone = customer.phone.replace(/\D/g, '').slice(-10);
      const existing = customers.find((c) => c.phone === cleanPhone);
      let custId = existing?.id;
      let nextCustomers;
      if (existing) {
        nextCustomers = customers.map((c) =>
          c.id === existing.id
            ? {
                ...c,
                name: customer.name || c.name,
                udhaarBalance: Math.round((Number(c.udhaarBalance || 0) + grandTotal) * 100) / 100,
              }
            : c
        );
      } else {
        custId = `cust-${Date.now()}`;
        nextCustomers = [
          {
            id: custId,
            name: customer.name || 'Customer',
            phone: cleanPhone,
            udhaarBalance: grandTotal,
            createdAt: now,
          },
          ...customers,
        ];
      }
      setCustomers(nextCustomers);
      await storage.saveCustomers(nextCustomers);

      const nextTxns = [
        {
          id: `udh-${Date.now()}`,
          customerId: custId,
          type: 'credit',
          amount: grandTotal,
          mode: 'udhaar',
          note: `Bill ${invoiceNumber}`,
          createdAt: now,
        },
        ...udhaarTxns,
      ];
      setUdhaarTxns(nextTxns);
      await storage.saveUdhaarTxns(nextTxns);
    }

    const nextShop = { ...shop, invoiceSeq: seq + 1 };
    setShop(nextShop);
    await storage.saveShop(nextShop);

    return bill;
  }

  async function collectUdhaar({ customer, receivedAmount, mode, overpayAction }) {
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

    const nextCustomers = customers.map((c) =>
      c.id === customer.id ? { ...c, udhaarBalance: nextBal } : c
    );
    setCustomers(nextCustomers);
    await storage.saveCustomers(nextCustomers);

    const nextTxns = [
      {
        id: `udh-${Date.now()}`,
        customerId: customer.id,
        type: 'payment',
        amount: recordedAmt,
        mode,
        note,
        createdAt: now,
      },
      ...udhaarTxns,
    ];
    setUdhaarTxns(nextTxns);
    await storage.saveUdhaarTxns(nextTxns);

    return { recordedAmt, extra, isOverpay };
  }

  async function addCustomer({ name, phone, openingBalance = 0 }) {
    const now = new Date().toISOString();
    const cust = {
      id: `cust-${Date.now()}`,
      name: name.trim(),
      phone: phone.replace(/\D/g, '').slice(-10),
      udhaarBalance: Number(openingBalance) || 0,
      createdAt: now,
    };
    const next = [cust, ...customers];
    setCustomers(next);
    await storage.saveCustomers(next);
    return cust;
  }

  async function syncPendingBills() {
    const now = new Date().toISOString();
    let count = 0;
    const next = bills.map((b) => {
      if (b.syncStatus === 'pending') {
        count += 1;
        return { ...b, syncStatus: 'synced', syncedAt: now };
      }
      return b;
    });
    if (count > 0) {
      setBills(next);
      await storage.saveBills(next);
    }
    return count;
  }

  return (
    <AppContext.Provider
      value={{
        ready,
        user,
        shop,
        products,
        bills,
        customers,
        udhaarTxns,
        login,
        logout,
        saveProduct,
        createBill,
        collectUdhaar,
        addCustomer,
        syncPendingBills,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useApp() {
  return useContext(AppContext);
}
