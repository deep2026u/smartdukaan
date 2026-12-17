import { createSlice } from '@reduxjs/toolkit';

const savedSession = (() => {
  try {
    const raw = localStorage.getItem('sd_session');
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
})();

const initialState = {
  user: savedSession?.user || null,
  isAuthenticated: Boolean(savedSession?.user),
  shop: null,
};

const authSlice = createSlice({
  name: 'auth',
  initialState,
  reducers: {
    loginSuccess(state, action) {
      state.user = action.payload.user;
      state.isAuthenticated = true;
      localStorage.setItem('sd_session', JSON.stringify({ user: action.payload.user }));
    },
    setShopProfile(state, action) {
      state.shop = action.payload;
    },
    logout(state) {
      state.user = null;
      state.isAuthenticated = false;
      localStorage.removeItem('sd_session');
      localStorage.removeItem('sd_token');
    },
  },
});

export const { loginSuccess, setShopProfile, logout } = authSlice.actions;

export default authSlice.reducer;
