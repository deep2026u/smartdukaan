import { createSlice } from '@reduxjs/toolkit';

const savedTheme = localStorage.getItem('sd_theme') || 'light';
const savedLang = localStorage.getItem('sd_lang') || 'en';

const uiSlice = createSlice({
  name: 'ui',
  initialState: {
    theme: savedTheme,
    language: savedLang,
    isOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
    toast: null,
  },
  reducers: {
    toggleTheme(state) {
      state.theme = state.theme === 'light' ? 'dark' : 'light';
      localStorage.setItem('sd_theme', state.theme);
    },
    setTheme(state, action) {
      state.theme = action.payload;
      localStorage.setItem('sd_theme', state.theme);
    },
    setLanguage(state, action) {
      state.language = action.payload;
      localStorage.setItem('sd_lang', state.language);
    },
    setOnlineStatus(state, action) {
      state.isOnline = action.payload;
    },
    showToast(state, action) {
      state.toast = {
        id: Date.now(),
        message: typeof action.payload === 'string' ? action.payload : action.payload.message,
        type: action.payload.type || 'success',
      };
    },
    clearToast(state) {
      state.toast = null;
    },
  },
});

export const { toggleTheme, setTheme, setLanguage, setOnlineStatus, showToast, clearToast } =
  uiSlice.actions;
export default uiSlice.reducer;
