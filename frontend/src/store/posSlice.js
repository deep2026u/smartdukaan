import { createSlice } from '@reduxjs/toolkit';

const initialState = {
  items: [], // { lineId, productId, name, nameHi, unit, isLoose, qty, weightGrams, sellingPrice, mrp, gstPercent, hsnCode, itemDiscount, emoji }
  billDiscountType: 'flat', // 'flat' | 'percent'
  billDiscountValue: 0,
  customer: { name: '', phone: '' },
  upiQr: null, // Razorpay QR made for this bill: { ref, amount, mode }
};

const posSlice = createSlice({
  name: 'pos',
  initialState,
  reducers: {
    addPackedItem(state, action) {
      const p = action.payload;
      const avail = Number(p.stock || 0);
      const existing = state.items.find(
        (item) => item.productId === p.id && !item.isLoose
      );
      if (existing) {
        existing.qty += 1;
        existing.availableStock = avail;
      } else {
        state.items.push({
          lineId: `${p.id}-${Date.now()}`,
          productId: p.id,
          name: p.name,
          nameHi: p.nameHi || p.name,
          unit: p.unit || 'pcs',
          isLoose: false,
          qty: 1,
          weightGrams: 0,
          availableStock: avail,
          sellingPrice: Number(p.sellingPrice),
          mrp: Number(p.mrp || p.sellingPrice),
          gstPercent: Number(p.gstPercent || 0),
          hsnCode: p.hsnCode || '',
          itemDiscount: 0,
          emoji: p.emoji || '📦',
        });
      }
    },
    addLooseItem(state, action) {
      const { product: p, weightGrams } = action.payload;
      const availKg = Number(p.stock || 0);
      const grams = Number(weightGrams);
      if (!(grams > 0)) return;
      const existing = state.items.find(
        (item) => item.productId === p.id && item.isLoose
      );
      if (existing) {
        existing.weightGrams = Math.round((existing.weightGrams + grams) * 100) / 100;
        existing.availableStock = availKg;
      } else {
        state.items.push({
          lineId: `${p.id}-loose-${Date.now()}`,
          productId: p.id,
          name: p.name,
          nameHi: p.nameHi || p.name,
          unit: 'kg',
          isLoose: true,
          qty: 1,
          weightGrams: grams,
          availableStock: availKg,
          sellingPrice: Number(p.sellingPrice), // price per kg
          mrp: Number(p.mrp || p.sellingPrice),
          gstPercent: Number(p.gstPercent || 0),
          hsnCode: p.hsnCode || '',
          itemDiscount: 0,
          emoji: p.emoji || '⚖️',
        });
      }
    },
    addManualItem(state, action) {
      const {
        name,
        sellingPrice,
        qty = 1,
        gstPercent = 0,
        unit = 'pcs',
        isLoose = false,
        weightGrams = 0,
      } = action.payload;
      const grams = isLoose ? Number(weightGrams) || 0 : 0;
      state.items.push({
        lineId: `manual-${Date.now()}`,
        productId: `manual-${Date.now()}`,
        name: name.trim(),
        nameHi: name.trim(),
        unit: isLoose ? 'kg' : unit,
        isLoose: Boolean(isLoose),
        qty: isLoose ? 1 : Math.max(1, Number(qty) || 1),
        weightGrams: grams,
        sellingPrice: Number(sellingPrice) || 0,
        mrp: Number(sellingPrice) || 0,
        gstPercent: Number(gstPercent) || 0,
        hsnCode: '',
        itemDiscount: 0,
        emoji: isLoose ? '⚖️' : '⚡',
        isManual: true,
      });
    },
    updateItemQty(state, action) {
      const { lineId, delta } = action.payload;
      const idx = state.items.findIndex((i) => i.lineId === lineId);
      if (idx === -1) return;
      const item = state.items[idx];
      const nextQty = item.qty + delta;
      if (nextQty <= 0) {
        state.items.splice(idx, 1);
      } else {
        item.qty = nextQty;
      }
    },
    /** A quantity typed by hand. An empty or wrong box is left for the page to correct. */
    setItemQty(state, action) {
      const { lineId, qty } = action.payload;
      const item = state.items.find((i) => i.lineId === lineId);
      const next = Math.floor(Number(qty));
      if (item && next > 0) item.qty = Math.min(next, 99999);
    },
    updateLooseWeight(state, action) {
      const { lineId, weightGrams } = action.payload;
      const item = state.items.find((i) => i.lineId === lineId);
      if (item) {
        if (Number(weightGrams) > 0) item.weightGrams = Number(weightGrams);
      }
    },
    setItemDiscount(state, action) {
      const { lineId, discount } = action.payload;
      const item = state.items.find((i) => i.lineId === lineId);
      if (item) {
        item.itemDiscount = Math.max(0, Number(discount) || 0);
      }
    },
    removeItem(state, action) {
      state.items = state.items.filter((i) => i.lineId !== action.payload);
    },
    setBillDiscount(state, action) {
      state.billDiscountType = action.payload.type || 'flat';
      state.billDiscountValue = Math.max(0, Number(action.payload.value) || 0);
    },
    setCustomer(state, action) {
      state.customer = { ...state.customer, ...action.payload };
    },
    setUpiQr(state, action) {
      state.upiQr = action.payload;
    },
    clearCart(state) {
      state.upiQr = null;
      state.items = [];
      state.billDiscountType = 'flat';
      state.billDiscountValue = 0;
      state.customer = { name: '', phone: '' };
    },
    restoreHeldBill(state, action) {
      const held = action.payload;
      state.upiQr = held.upiQr || null;
      state.items = held.items || [];
      state.billDiscountType = held.billDiscountType || 'flat';
      state.billDiscountValue = held.billDiscountValue || 0;
      state.customer = held.customer || { name: '', phone: '' };
    },
    addCarryBag(state, action) {
      const price = Number(action.payload) === 10 ? 10 : 5;
      const bagId = `carry-bag-${price}`;
      const existing = state.items.find((i) => i.productId === bagId);
      if (existing) {
        existing.qty += 1;
      } else {
        state.items.push({
          lineId: bagId,
          productId: bagId,
          name: `Carry Bag (₹${price})`,
          nameHi: `कैरी बैग (₹${price})`,
          unit: 'bag',
          isLoose: false,
          qty: 1,
          weightGrams: 0,
          sellingPrice: price,
          mrp: price,
          gstPercent: 0,
          hsnCode: '',
          itemDiscount: 0,
          emoji: '🛍️',
          isManual: true,
        });
      }
    },
  },
});

export const {
  addPackedItem,
  addLooseItem,
  addManualItem,
  addCarryBag,
  updateItemQty,
  setItemQty,
  updateLooseWeight,
  setItemDiscount,
  removeItem,
  setBillDiscount,
  setCustomer,
  setUpiQr,
  clearCart,
  restoreHeldBill,
} = posSlice.actions;

export default posSlice.reducer;
