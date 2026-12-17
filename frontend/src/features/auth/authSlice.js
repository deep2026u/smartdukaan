import { createSlice } from '@reduxjs/toolkit';

const STORAGE_KEY = 'sd_auth_state';

function loadSavedAuth() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return JSON.parse(raw);
  } catch {
    // ignore corrupt storage
  }
  return null;
}

const saved = loadSavedAuth();

const defaultState = {
  isAuthenticated: saved?.isAuthenticated ?? false,
  user: saved?.user ?? null,
  shop: saved?.shop ?? {
    businessId: 'biz-demo-001',
    name: 'Gupta Kirana & General Store',
    ownerName: 'Rajesh Gupta',
    phone: '9876543210',
    address: 'Shop 14, Main Market, Gomti Nagar, Lucknow',
    gstin: '09AABCU9603R1ZM',
    upiId: 'guptakirana@upi',
    counterName: 'Counter 1',
    counterPrefix: 'C1',
    invoiceSeq: 101,
    setupCompleted: false,
  },
};

function persist(state) {
  localStorage.setItem(
    STORAGE_KEY,
    JSON.stringify({
      isAuthenticated: state.isAuthenticated,
      user: state.user,
      shop: state.shop,
    })
  );
}

const authSlice = createSlice({
  name: 'auth',
  initialState: defaultState,
  reducers: {
    loginSuccess(state, action) {
      state.isAuthenticated = true;
      state.user = action.payload.user;
      if (action.payload.shop) {
        state.shop = { ...state.shop, ...action.payload.shop };
      }
      persist(state);
    },
    registerShopSuccess(state, action) {
      state.isAuthenticated = true;
      state.user = action.payload.user;
      state.shop = {
        ...state.shop,
        businessId: `biz-${Date.now()}`,
        name: action.payload.shopName,
        ownerName: action.payload.user.name,
        phone: action.payload.user.phone,
        setupCompleted: false,
      };
      persist(state);
    },
    updateShopProfile(state, action) {
      state.shop = { ...state.shop, ...action.payload };
      persist(state);
    },
    completeSetupWizard(state, action) {
      state.shop = { ...state.shop, ...action.payload, setupCompleted: true };
      persist(state);
    },
    incrementInvoiceSeq(state) {
      state.shop.invoiceSeq = (state.shop.invoiceSeq || 1) + 1;
      persist(state);
    },
    logout(state) {
      state.isAuthenticated = false;
      state.user = null;
      persist(state);
    },
  },
});

export const {
  loginSuccess,
  registerShopSuccess,
  updateShopProfile,
  completeSetupWizard,
  incrementInvoiceSeq,
  logout,
} = authSlice.actions;

export default authSlice.reducer;
