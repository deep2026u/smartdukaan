import { createSlice } from '@reduxjs/toolkit';

function calcLine(item) {
  const base = item.isLoose
    ? (item.sellingPrice * (item.weightGrams || 0)) / 1000
    : item.sellingPrice * item.qty;
  const disc = Math.min(base, Number(item.discountAmount) || 0);
  const net = Math.max(0, base - disc);
  return {
    ...item,
    lineTotal: Number(net.toFixed(2)),
  };
}

const cartSlice = createSlice({
  name: 'cart',
  initialState: {
    items: [],
    billDiscount: { type: 'flat', value: 0 },
    heldBills: [],
    customer: { name: '', phone: '' },
  },
  reducers: {
    addToCart(state, action) {
      const product = action.payload;
      if (product.isLoose) {
        // Loose items always add with specific weightGrams
        const weightGrams = product.weightGrams || 500;
        const newItem = calcLine({
          lineId: `${product.id}-${Date.now()}`,
          productId: product.id,
          name: product.name,
          nameHi: product.nameHi,
          barcode: product.barcode,
          unit: product.unit,
          isLoose: true,
          weightGrams,
          qty: 1,
          mrp: product.mrp,
          sellingPrice: product.sellingPrice,
          gstPercent: product.gstPercent || 0,
          hsnCode: product.hsnCode || '',
          discountAmount: 0,
          emoji: product.emoji || '🧺',
        });
        state.items.push(newItem);
        return;
      }

      const existing = state.items.find(
        (i) => i.productId === product.id && !i.isLoose
      );
      if (existing) {
        existing.qty += 1;
        Object.assign(existing, calcLine(existing));
      } else {
        state.items.push(
          calcLine({
            lineId: `${product.id}-${Date.now()}`,
            productId: product.id,
            name: product.name,
            nameHi: product.nameHi,
            barcode: product.barcode,
            unit: product.unit || 'pcs',
            isLoose: false,
            weightGrams: 0,
            qty: 1,
            mrp: product.mrp || product.sellingPrice,
            sellingPrice: product.sellingPrice,
            gstPercent: product.gstPercent || 0,
            hsnCode: product.hsnCode || '',
            discountAmount: 0,
            emoji: product.emoji || '📦',
          })
        );
      }
    },
    updateQty(state, action) {
      const { lineId, delta } = action.payload;
      const idx = state.items.findIndex((i) => i.lineId === lineId);
      if (idx === -1) return;
      const item = state.items[idx];
      if (item.isLoose) {
        const nextGrams = item.weightGrams + delta * 250;
        if (nextGrams <= 0) {
          state.items.splice(idx, 1);
        } else {
          item.weightGrams = nextGrams;
          Object.assign(item, calcLine(item));
        }
      } else {
        const nextQty = item.qty + delta;
        if (nextQty <= 0) {
          state.items.splice(idx, 1);
        } else {
          item.qty = nextQty;
          Object.assign(item, calcLine(item));
        }
      }
    },
    updateItemDiscount(state, action) {
      const { lineId, discountAmount } = action.payload;
      const item = state.items.find((i) => i.lineId === lineId);
      if (item) {
        item.discountAmount = Math.max(0, Number(discountAmount) || 0);
        Object.assign(item, calcLine(item));
      }
    },
    removeCartItem(state, action) {
      state.items = state.items.filter((i) => i.lineId !== action.payload);
    },
    setBillDiscount(state, action) {
      state.billDiscount = action.payload;
    },
    setCartCustomer(state, action) {
      state.customer = action.payload;
    },
    clearCart(state) {
      state.items = [];
      state.billDiscount = { type: 'flat', value: 0 };
      state.customer = { name: '', phone: '' };
    },
    holdCurrentBill(state, action) {
      if (state.items.length === 0) return;
      state.heldBills.unshift({
        id: `HOLD-${Date.now()}`,
        label: action.payload || `Held #${state.heldBills.length + 1}`,
        createdAt: new Date().toISOString(),
        items: state.items,
        billDiscount: state.billDiscount,
        customer: state.customer,
      });
      state.items = [];
      state.billDiscount = { type: 'flat', value: 0 };
      state.customer = { name: '', phone: '' };
    },
    resumeHeldBill(state, action) {
      const held = state.heldBills.find((h) => h.id === action.payload);
      if (!held) return;
      state.items = held.items;
      state.billDiscount = held.billDiscount;
      state.customer = held.customer || { name: '', phone: '' };
      state.heldBills = state.heldBills.filter((h) => h.id !== action.payload);
    },
    deleteHeldBill(state, action) {
      state.heldBills = state.heldBills.filter((h) => h.id !== action.payload);
    },
  },
});

export const {
  addToCart,
  updateQty,
  updateItemDiscount,
  removeCartItem,
  setBillDiscount,
  setCartCustomer,
  clearCart,
  holdCurrentBill,
  resumeHeldBill,
  deleteHeldBill,
} = cartSlice.actions;

export const selectCartTotals = (state) => {
  const { items, billDiscount } = state.cart;
  const subtotal = items.reduce((acc, i) => acc + i.lineTotal, 0);
  const itemDiscountTotal = items.reduce((acc, i) => acc + (i.discountAmount || 0), 0);
  const billDiscountAmount =
    billDiscount.type === 'percent'
      ? Math.min(subtotal, (subtotal * (Number(billDiscount.value) || 0)) / 100)
      : Math.min(subtotal, Number(billDiscount.value) || 0);
  const afterDiscount = Math.max(0, subtotal - billDiscountAmount);
  // Inclusive GST estimate for Indian MRP retail display
  const gstTotal = items.reduce((acc, i) => {
    const rate = i.gstPercent || 0;
    if (!rate) return acc;
    const tax = i.lineTotal - i.lineTotal / (1 + rate / 100);
    return acc + tax;
  }, 0);

  return {
    itemCount: items.length,
    subtotal: Number(subtotal.toFixed(2)),
    itemDiscountTotal: Number(itemDiscountTotal.toFixed(2)),
    billDiscountAmount: Number(billDiscountAmount.toFixed(2)),
    gstTotal: Number(gstTotal.toFixed(2)),
    grandTotal: Math.round(afterDiscount),
  };
};

export default cartSlice.reducer;
