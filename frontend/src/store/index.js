import { configureStore } from '@reduxjs/toolkit';
import uiReducer from './uiSlice';
import authReducer from './authSlice';
import posReducer, { clearCart } from './posSlice';

const CART_KEY = 'sd_cart';
const CART_HOURS = 24; // after that, prices in an unfinished bill may be old

const personOf = (user) => (user ? `${user.businessId || ''}|${user.id || user._id || user.phone || ''}` : '');

/** The unfinished bill of the person signed in, so a page refresh or a power cut does not lose it. */
function savedCart() {
  try {
    const { person, at, pos } = JSON.parse(localStorage.getItem(CART_KEY));
    const { user } = JSON.parse(localStorage.getItem('sd_session'));
    if (person === personOf(user) && Date.now() - at < CART_HOURS * 3600000 && Array.isArray(pos.items)) return pos;
  } catch {
    // nothing saved, or not readable
  }
  return undefined;
}

const pos = savedCart();
export const store = configureStore({
  reducer: {
    ui: uiReducer,
    auth: authReducer,
    pos: posReducer,
  },
  ...(pos ? { preloadedState: { pos } } : {}),
});

let last = store.getState().pos;
let person = personOf(store.getState().auth.user);
store.subscribe(() => {
  const { auth, pos: now } = store.getState();
  const current = personOf(auth.user);
  // Someone else signed in on this computer: they start with an empty bill
  if (current && person && current !== person && now.items.length > 0) {
    person = current;
    store.dispatch(clearCart());
    return;
  }
  if (current) person = current;
  if (now === last || !current) return;
  last = now;
  try {
    localStorage.setItem(CART_KEY, JSON.stringify({ person, at: Date.now(), pos: now }));
  } catch {
    // storage is full: the bill still works, it just would not survive a refresh
  }
});
