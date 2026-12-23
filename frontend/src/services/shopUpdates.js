import { useCallback, useEffect, useState } from 'react';
import { useDispatch } from 'react-redux';
import { setShopProfile } from '../store/authSlice';
import { DEFAULT_SHOP, SHOP_ROW_ID, db } from './db';
import { shopApi, supportApi } from './api';

const EVERY_MS = 5 * 60 * 1000;
const seenKey = (shop) => `sd_seen_messages_${shop?.businessId || ''}`;

/** Asks the server for the shop as it is now, so a new plan or a plan that ended shows at once. */
export async function refreshShop(dispatch) {
  const token = localStorage.getItem('sd_token');
  if (!token) return null;
  const { data } = await shopApi.getProfile();
  if (localStorage.getItem('sd_token') !== token) return null; // someone else signed in meanwhile
  const shop = { ...DEFAULT_SHOP, ...data.shop, id: SHOP_ROW_ID };
  await db.shopProfile.put(shop);
  dispatch(setShopProfile(shop));
  return shop;
}

const lastAnswer = (ticket) =>
  ticket.replies.filter((r) => r.senderRole === 'super_admin').map((r) => r.createdAt).pop() || '';

/** Keeps the shop's plan and, for the owner, messages from SmartDukaan up to date. */
export function useShopUpdates({ shop, isOwner, isOnline }) {
  const dispatch = useDispatch();
  const [inbox, setInbox] = useState({ announcements: [], tickets: [] });
  const [seenAt, setSeenAt] = useState('');
  const businessId = shop?.businessId;

  const loadInbox = useCallback(async () => {
    if (!isOwner || !localStorage.getItem('sd_token')) return;
    const { data } = await supportApi.inbox();
    setInbox(data);
  }, [isOwner]);

  useEffect(() => {
    setSeenAt(localStorage.getItem(seenKey({ businessId })) || '');
    if (!isOnline || !businessId) return undefined;
    const load = () => {
      loadInbox().catch(() => {});
      refreshShop(dispatch).catch(() => {});
    };
    load();
    const timer = setInterval(() => document.visibilityState === 'visible' && load(), EVERY_MS);
    return () => clearInterval(timer);
  }, [businessId, isOnline, loadInbox, dispatch]);

  const times = [...inbox.announcements.map((a) => a.createdAt), ...inbox.tickets.map(lastAnswer)];
  const unread = times.filter((t) => t > seenAt).length;

  function markSeen() {
    const newest = times.reduce((a, b) => (a > b ? a : b), seenAt);
    localStorage.setItem(seenKey({ businessId }), newest);
    setSeenAt(newest);
  }

  return { inbox, unread, markSeen, loadInbox };
}
