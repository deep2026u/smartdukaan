import { useCallback, useEffect, useRef, useState } from 'react';
import { mobileApi } from './api';
import { newTxnId } from './sync';

const POLL_MS = 3000;

/** Why Razorpay cannot be used right now. */
export function razorpayProblem(err) {
  const { code, message } = err?.response?.data || {};
  if (!err?.response || code === 'RAZORPAY_DOWN') return 'Razorpay is not answering. Check the internet.';
  if (code === 'RAZORPAY_KEYS') return 'Razorpay does not accept the shop\'s keys. The owner can enter them again in Settings → Shop & UPI.';
  if (code === 'RAZORPAY_OFF') return 'Razorpay is not turned on for this shop.';
  return message || 'Razorpay is not answering. Check the internet.';
}

/**
 * Twin of frontend/src/services/razorpayQr.js; change them together.
 * The Razorpay QR of the bill in progress. `saved` ({ ref, amount, mode }) lives with the cart, so a
 * refresh finds the same QR again, and a payment made meanwhile is not lost.
 * While `active`, our server is asked every few seconds whether the money has come.
 */
export function useRazorpayQr({ active, saved, onSaved }) {
  const [view, setView] = useState(null);
  const [problem, setProblem] = useState('');
  const [failed, setFailed] = useState(false); // no QR could be made: the shop's own QR is used instead
  const [busy, setBusy] = useState(false);
  const working = useRef(false);
  const save = useRef(onSaved);
  useEffect(() => {
    save.current = onSaved;
  });

  const ref = active ? saved?.ref : undefined;
  const amount = saved?.amount;

  useEffect(() => {
    if (!ref) return undefined;
    let stopped = false;
    let timer;
    let known = null;
    async function ask() {
      try {
        const { data } = known ? await mobileApi.getQr(ref) : await mobileApi.startQr({ ref, amount });
        if (stopped) return;
        known = data.qr;
        setView(known);
        setProblem('');
      } catch (err) {
        if (stopped) return;
        setProblem(razorpayProblem(err));
        if (!known) {
          // Never swap QR codes later under a customer who is already paying another way
          setFailed(true);
          return;
        }
      }
      if (known.status === 'open') timer = setTimeout(ask, POLL_MS);
    }
    ask();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [ref, amount]);

  const current = view && view.ref === saved?.ref ? view : null;

  /** Stops the present QR. Returns its last state, which is "paid" when the customer was quicker. */
  const stop = useCallback(async () => {
    if (!saved?.ref) return null;
    try {
      const { data } = await mobileApi.closeQr(saved.ref);
      setView(data.qr);
      return data.qr;
    } catch {
      return null;
    }
  }, [saved?.ref]);

  /** Makes a QR for this amount, unless the last one turns out to be paid. */
  const show = useCallback(
    async (wanted, mode) => {
      if (working.current) return;
      working.current = true;
      setBusy(true);
      try {
        const last = await stop();
        if (last?.status === 'paid' && !last.used) return;
        setFailed(false);
        setProblem('');
        save.current({ ref: newTxnId('qr'), amount: wanted, mode });
      } finally {
        working.current = false;
        setBusy(false);
      }
    },
    [stop]
  );

  const reset = useCallback(() => {
    setFailed(false);
    setProblem('');
  }, []);

  return { view: current, problem, failed, busy, show, stop, reset };
}
