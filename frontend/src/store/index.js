import { configureStore } from '@reduxjs/toolkit';
import uiReducer from './uiSlice';
import authReducer from './authSlice';
import posReducer from './posSlice';

export const store = configureStore({
  reducer: {
    ui: uiReducer,
    auth: authReducer,
    pos: posReducer,
  },
});
