import { createSlice } from '@reduxjs/toolkit';
import { setCurrentLang } from '../utils/i18n';

const savedTheme = localStorage.getItem('sd_theme') || 'light';
const savedLang = localStorage.getItem('sd_lang') || 'en';
setCurrentLang(savedLang);

const initialState = {
  theme: savedTheme,
  lang: savedLang,
  isOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
  pendingSyncCount: 0,
  isSyncing: false,
  toast: null,
};

const uiSlice = createSlice({
  name: 'ui',
  initialState,
  reducers: {
    toggleTheme(state) {
      state.theme = state.theme === 'dark' ? 'light' : 'dark';
      localStorage.setItem('sd_theme', state.theme);
    },
    setTheme(state, action) {
      state.theme = action.payload;
      localStorage.setItem('sd_theme', state.theme);
    },
    setLang(state, action) {
      state.lang = action.payload;
      setCurrentLang(state.lang);
      localStorage.setItem('sd_lang', state.lang);
    },
    toggleLang(state) {
      state.lang = state.lang === 'en' ? 'hi' : 'en';
      setCurrentLang(state.lang);
      localStorage.setItem('sd_lang', state.lang);
    },
    setOnlineStatus(state, action) {
      state.isOnline = action.payload;
    },
    setPendingSyncCount(state, action) {
      state.pendingSyncCount = action.payload;
    },
    setIsSyncing(state, action) {
      state.isSyncing = action.payload;
    },
    showToast(state, action) {
      state.toast = {
        id: Date.now(),
        message: action.payload.message,
        type: action.payload.type || 'info',
      };
    },
    clearToast(state) {
      state.toast = null;
    },
  },
});

export const {
  toggleTheme,
  setTheme,
  setLang,
  toggleLang,
  setOnlineStatus,
  setPendingSyncCount,
  setIsSyncing,
  showToast,
  clearToast,
} = uiSlice.actions;

export default uiSlice.reducer;
