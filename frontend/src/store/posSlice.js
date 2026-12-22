import { createSlice } from '@reduxjs/toolkit';

const initialState = {
  items: [], // { lineId, productId, name, nameHi, unit, isLoose, qty, weightGrams, sellingPrice, mrp, gstPercent, hsnCode, itemDiscount, emoji }
  billDiscountType: 'flat', // 'flat' | 'percent'
  billDiscountValue: 0,
  customer: { name: '', phone: '' },
};

const posSlice = createSlice({
  name: 'pos',
  initialState,
  reducers: {
    addPackedItem(state, action) {
      const p = action.payload;
      const avail = Number(p.stock || 0);
      if (avail <= 0) return;
      const existing = state.items.find(
        (item) => item.productId === p.id && !item.isLoose
      );
      if (existing) {
        if (existing.qty >= avail) return;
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
      if (availKg <= 0) return;
      const grams = Math.max(10, Number(weightGrams) || 250);
      const existing = state.items.find(
        (item) => item.productId === p.id && item.isLoose
      );
      if (existing) {
        const nextGrams = existing.weightGrams + grams;
        if (nextGrams / 1000 > availKg) return;
        existing.weightGrams = nextGrams;
        existing.availableStock = availKg;
      } else {
        if (grams / 1000 > availKg) return;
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
      const grams = isLoose ? Math.max(10, Number(weightGrams) || 250) : 0;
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
      } else if (delta > 0 && !item.isManual && item.availableStock !== undefined && nextQty > item.availableStock) {
        return;
      } else {
        item.qty = nextQty;
      }
    },
    updateLooseWeight(state, action) {
      const { lineId, weightGrams } = action.payload;
      const item = state.items.find((i) => i.lineId === lineId);
      if (item) {
        item.weightGrams = Math.max(10, Number(weightGrams) || 100);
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
    clearCart(state) {
      state.items = [];
      state.billDiscountType = 'flat';
      state.billDiscountValue = 0;
      state.customer = { name: '', phone: '' };
    },
    restoreHeldBill(state, action) {
      const held = action.payload;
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

export function computeCartTotals(posState, gstMode = 'inclusive') {
  let subtotal = 0;
  let itemDiscountTotal = 0;
  let gstTotal = 0;
  const isExclusive = gstMode === 'exclusive';

  const computedItems = posState.items.map((item) => {
    const gross = item.isLoose
      ? (item.weightGrams / 1000) * item.sellingPrice
      : item.qty * item.sellingPrice;
    const disc = Math.min(gross, Number(item.itemDiscount || 0));
    const net = Math.max(0, gross - disc);

    let gstAmount = 0;
    let lineTotal = net;
    if (item.gstPercent > 0) {
      if (isExclusive) {
        gstAmount = (net * item.gstPercent) / 100;
        lineTotal = net + gstAmount;
      } else {
        gstAmount = (net * item.gstPercent) / (100 + item.gstPercent);
      }
    }

    subtotal += gross;
    itemDiscountTotal += disc;
    gstTotal += gstAmount;

    return {
      ...item,
      grossTotal: Math.round(gross * 100) / 100,
      lineTotal: Math.round(lineTotal * 100) / 100,
      gstAmount: Math.round(gstAmount * 100) / 100,
    };
  });

  const afterItemDiscount = Math.max(0, subtotal - itemDiscountTotal);
  const billDiscountAmount =
    posState.billDiscountType === 'percent'
      ? (afterItemDiscount * Math.min(100, posState.billDiscountValue)) / 100
      : Math.min(afterItemDiscount, posState.billDiscountValue);

  // GST is due on what the customer actually pays, so a bill discount lowers it in proportion
  if (afterItemDiscount > 0) gstTotal *= 1 - billDiscountAmount / afterItemDiscount;
  const taxAddition = isExclusive ? gstTotal : 0;
  const grandTotal = Math.max(
    0,
    Math.round((afterItemDiscount - billDiscountAmount + taxAddition) * 100) / 100
  );

  return {
    items: computedItems,
    subtotal: Math.round(subtotal * 100) / 100,
    itemDiscountTotal: Math.round(itemDiscountTotal * 100) / 100,
    billDiscountAmount: Math.round(billDiscountAmount * 100) / 100,
    gstTotal: Math.round(gstTotal * 100) / 100,
    gstMode,
    grandTotal,
  };
}

export const {
  addPackedItem,
  addLooseItem,
  addManualItem,
  addCarryBag,
  updateItemQty,
  updateLooseWeight,
  setItemDiscount,
  removeItem,
  setBillDiscount,
  setCustomer,
  clearCart,
  restoreHeldBill,
} = posSlice.actions;

export default posSlice.reducer;
