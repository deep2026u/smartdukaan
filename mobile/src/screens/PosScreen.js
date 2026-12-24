import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  TouchableOpacity,
  FlatList,
  ScrollView,
  Modal,
  Image,
  KeyboardAvoidingView,
  StyleSheet,
} from 'react-native';
import Text from '../components/Text';
import AsyncStorage from '@react-native-async-storage/async-storage';
import HeldBillsSheet from '../components/HeldBillsSheet';
import ItemDiscount from '../components/ItemDiscount';
import QtyInput from '../components/QtyInput';
import { PaidOtherAmount, RazorpayQr, sameAmount } from '../components/RazorpayQr';
import ScannerModal from '../components/ScannerModal';
import Sheet from '../components/Sheet';
import TextInput from '../components/TextInput';
import { Button, Chips, Field } from '../components/ui';
import { SafeAreaView } from 'react-native-safe-area-context';
import { MenuButton } from '../components/AppMenu';
import QRCode from 'react-native-qrcode-svg';
import {
  Search,
  ScanBarcode,
  Zap,
  Plus,
  Minus,
  Trash2,
  X,
  CheckCircle2,
  MessageCircle,
  Printer,
  ShoppingBag,
  Clock,
} from 'lucide-react-native';
import { mobileApi } from '../services/api';
import { useRazorpayQr } from '../services/razorpayQr';
import { useAppStore } from '../store/useAppStore';
import { computeCartTotals, gramsForAmount, itemQuantity } from '../utils/billMath';
import { nameIn, useLang } from '../utils/i18n';
import { printBill } from '../utils/receipt';
import { formatPlanDate, planState } from '../utils/plan';
import { PRODUCT_CATEGORIES } from '../utils/demoData';
import { Alert, openLink } from '../utils/dialogs';
import {
  buildWhatsAppBillUrl,
  cleanPhone,
  formatINR,
  quantityText,
  round2,
  toNumber,
} from '../utils/formatters';

const QR_WAIT_MS = 700; // items can still be changed under the QR, so wait until the total settles
const BLANK = { id: 'blank' }; // fills the second column when the last row has one product

const PLAN_NOTICE = {
  soon: (shop) => `Your plan ends on ${formatPlanDate(shop.planAccess.endsAt)}. The owner can renew it in Shop Settings & Plan.`,
  grace: (shop) =>
    `Your plan has ended. New bills stop on ${formatPlanDate(shop.planAccess.stopsAt)}. The owner can renew it in Shop Settings & Plan.`,
  ended: (_shop, isOwner) =>
    isOwner
      ? 'Your plan has ended, so new bills are stopped. Choose a plan in Shop Settings & Plan. Your data is safe.'
      : 'The shop plan has ended, so new bills are stopped. Please tell the owner.',
};

export default function PosScreen() {
  const products = useAppStore((s) => s.products);
  const shop = useAppStore((s) => s.shop);
  const user = useAppStore((s) => s.user);
  const customers = useAppStore((s) => s.customers);
  const createBill = useAppStore((s) => s.createBill);
  const refreshShop = useAppStore((s) => s.refreshShop);
  const findProductByBarcode = useAppStore((s) => s.findProductByBarcode);
  const isOwner = (user?.role || 'owner') === 'owner';
  const canBill = isOwner || user?.permissions?.canBill !== false;
  const plan = planState(shop);
  const planNotice = plan && (isOwner || plan === 'ended') ? PLAN_NOTICE[plan](shop, isOwner) : '';
  const lang = useLang((s) => s.lang);
  const saving = useRef(false); // blocks a second tap before React re-renders

  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('all');
  const [cart, setCart] = useState([]);
  const [cartLoaded, setCartLoaded] = useState(false);
  const [discount, setDiscount] = useState('');
  const [discountType, setDiscountType] = useState('flat'); // 'flat' | 'percent'

  // Modals
  const [scannerOpen, setScannerOpen] = useState(false);
  const [looseModalProd, setLooseModalProd] = useState(null);
  const [looseGrams, setLooseGrams] = useState('500');
  const [looseBy, setLooseBy] = useState('weight'); // 'weight' | 'amount'
  const [looseAmount, setLooseAmount] = useState('');

  const [manualOpen, setManualOpen] = useState(false);
  const [manualName, setManualName] = useState('');
  const [manualType, setManualType] = useState('packed'); // 'packed' | 'loose'
  const [manualPrice, setManualPrice] = useState('');
  const [manualWeight, setManualWeight] = useState('500');
  const [manualUnit, setManualUnit] = useState('g');

  const [cartOpen, setCartOpen] = useState(false);
  const [payMode, setPayMode] = useState('cash'); // 'cash' | 'upi' | 'card' | 'split' | 'udhaar'
  const [splitCash, setSplitCash] = useState(''); // the cash part of Cash + UPI
  const [heldBills, setHeldBills] = useState([]);
  const [heldOpen, setHeldOpen] = useState(false);
  const [cashTendered, setCashTendered] = useState('');
  const [upiConfirmed, setUpiConfirmed] = useState(false);
  const [paidNow, setPaidNow] = useState(''); // part paid at once on an Udhaar bill
  const [paidNowBy, setPaidNowBy] = useState('cash');
  const [custName, setCustName] = useState('');
  const [custPhone, setCustPhone] = useState('');
  const [completedBill, setCompletedBill] = useState(null);
  const [upiQr, setUpiQr] = useState(null); // Razorpay QR made for this bill: { ref, amount, mode }
  const [finishing, setFinishing] = useState(false);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (category !== 'all' && p.category !== category) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        (p.nameHi && p.nameHi.toLowerCase().includes(q)) ||
        (p.sku && p.sku.toLowerCase().includes(q)) ||
        (p.barcode && p.barcode.toLowerCase().includes(q))
      );
    });
  }, [products, category, search]);

  // Regular customers to pick from while a name or number is typed; a few to start with for Udhaar
  const customerChoices = useMemo(() => {
    const name = custName.trim().toLowerCase();
    const digits = custPhone.replace(/\D/g, '');
    if (!name && !digits) return payMode === 'udhaar' ? customers.slice(0, 4) : [];
    const list = customers.filter(
      (c) =>
        (!digits || String(c.phone || '').includes(digits)) &&
        (!name ||
          String(c.name || '')
            .toLowerCase()
            .includes(name)),
    );
    const chosen = list.some((c) => c.name === custName && c.phone === custPhone);
    return chosen ? [] : list.slice(0, 4);
  }, [customers, custName, custPhone, payMode]);

  const manualRelated = useMemo(() => {
    const q = manualName.trim().toLowerCase();
    if (!q) return [];
    return products.filter((p) => p.name.toLowerCase().includes(q) || p.barcode?.includes(q)).slice(0, 3);
  }, [manualName, products]);

  const totals = useMemo(
    () =>
      computeCartTotals(
        { items: cart, billDiscountType: discountType, billDiscountValue: Math.max(0, toNumber(discount) || 0) },
        shop
      ),
    [cart, discount, discountType, shop]
  );
  const paidNowNum = Math.max(0, round2(toNumber(paidNow) || 0));
  const restOnUdhaar = Math.max(0, round2(totals.grandTotal - paidNowNum));
  const splitCashNum = Math.max(0, round2(toNumber(splitCash) || 0));
  const splitUpi = Math.max(0, round2(totals.grandTotal - splitCashNum));
  const splitReady = splitCashNum > 0 && splitUpi > 0;
  const upiAmount = payMode === 'udhaar' ? paidNowNum : payMode === 'split' ? splitUpi : totals.grandTotal;

  // Razorpay tells us by itself when the money came, if the owner turned it on in the web app
  const usesRazorpay = Boolean(shop?.razorpayOn) && canBill;
  const upiNeeded =
    payMode === 'upi'
      ? totals.grandTotal
      : payMode === 'split' && splitReady
        ? splitUpi
        : payMode === 'udhaar' && paidNowBy === 'upi' && restOnUdhaar > 0
          ? paidNowNum
          : 0;
  const razorpay = useRazorpayQr({
    active: cartOpen && usesRazorpay,
    saved: upiQr,
    // The cash part comes back with the QR after a restart or a hold
    onSaved: (qr) => setUpiQr(qr?.mode === 'split' ? { ...qr, cash: splitCashNum } : qr),
  });
  const { view: qrView, show: showQr, reset: resetQr } = razorpay;
  const autoQr = usesRazorpay && !razorpay.failed && upiNeeded >= 1;
  const qrPaid = qrView?.status === 'paid' && !qrView.used;
  const qrMatches = qrPaid && sameAmount(qrView.amount, upiNeeded);
  const paidOther = qrPaid && !qrMatches && totals.items.length > 0;

  /** Everything of a saved bill except its items. */
  function openDetails(saved) {
    setDiscount(saved.discount || '');
    setDiscountType(saved.discountType || 'flat');
    setCustName(saved.custName || '');
    setCustPhone(saved.custPhone || '');
    // The customer may have paid this QR while the bill was away
    const qr = saved.upiQr || null;
    setUpiQr(qr);
    setPayMode(qr?.mode || 'cash');
    setPaidNow(qr?.mode === 'udhaar' ? String(qr.amount) : '');
    setPaidNowBy(qr?.mode === 'udhaar' ? 'upi' : 'cash');
    setSplitCash(qr?.mode === 'split' ? String(qr.cash ?? '') : '');
  }

  // The bill being made survives the app being closed, for a day and only for the same person
  const cartKey = `sd_mob_cart:${user?.id || user?._id || ''}`;
  useEffect(() => {
    let current = true;
    AsyncStorage.getItem(cartKey)
      .then((text) => {
        const saved = text ? JSON.parse(text) : null;
        if (!current || !saved || Date.now() - saved.at > 24 * 60 * 60 * 1000) return;
        // Something tapped before this was read goes after the saved items
        setCart((now) => [...saved.cart, ...now]);
        openDetails(saved);
      })
      .catch(() => {})
      .finally(() => current && setCartLoaded(true));
    return () => {
      current = false;
    };
  }, [cartKey]);
  useEffect(() => {
    if (!cartLoaded) return;
    const save = cart.length
      ? AsyncStorage.setItem(cartKey, JSON.stringify({ at: Date.now(), cart, discount, discountType, custName, custPhone, upiQr }))
      : AsyncStorage.removeItem(cartKey);
    save.catch(() => {});
  }, [cartLoaded, cartKey, cart, discount, discountType, custName, custPhone, upiQr]);

  // Bills kept aside stay on this phone, separately for each person
  const heldKey = `sd_mob_held:${user?.id || user?._id || ''}`;
  useEffect(() => {
    let current = true;
    AsyncStorage.getItem(heldKey)
      .then((text) => current && setHeldBills(text ? JSON.parse(text) : []))
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [heldKey]);

  const presentBill = () => ({
    id: `held-${Date.now()}`,
    at: Date.now(),
    cart,
    discount,
    discountType,
    custName,
    custPhone,
    upiQr,
    total: totals.grandTotal,
  });

  /**
   * Swaps the present bill for `next` (null: an empty one). The bill and the held list are written
   * together before the screen changes, so closing the app half-way cannot lose either.
   */
  async function swapBill(next) {
    if (saving.current || !cartLoaded) return false;
    saving.current = true;
    try {
      const stored = JSON.parse((await AsyncStorage.getItem(heldKey)) || '[]');
      const kept = stored.filter((b) => b.id !== next?.id);
      const list = cart.length ? [presentBill(), ...kept] : kept;
      await AsyncStorage.multiSet([
        [heldKey, JSON.stringify(list)],
        [cartKey, JSON.stringify({ ...(next || { cart: [] }), at: Date.now() })],
      ]);
      setHeldBills(list);
      setCart(next?.cart || []);
      openDetails(next || {});
      setUpiConfirmed(false);
      setCashTendered('');
      return true;
    } catch {
      Alert.alert('Not Done', 'This phone could not save the held bill. Please try again.');
      return false;
    } finally {
      saving.current = false;
    }
  }

  async function handleHold() {
    if (cart.length && (await swapBill(null))) setCartOpen(false);
  }

  async function handleResume(bill) {
    if (await swapBill(bill)) setHeldOpen(false);
  }

  function handleDeleteHeld(bill) {
    Alert.alert('Delete Held Bill?', 'This held bill will be removed from this phone.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          const list = heldBills.filter((b) => b.id !== bill.id);
          try {
            await AsyncStorage.setItem(heldKey, JSON.stringify(list));
          } catch {
            return;
          }
          setHeldBills(list);
          if (bill.upiQr) mobileApi.closeQr(bill.upiQr.ref).catch(() => {});
        },
      },
    ]);
  }

  // Nobody should pay the QR of a bill that was emptied. If they just did, the owner sees it in the web app.
  useEffect(() => {
    if (!cartLoaded || cart.length || !upiQr) return;
    mobileApi.closeQr(upiQr.ref).catch(() => {});
    setUpiQr(null);
  }, [cartLoaded, cart.length, upiQr]);

  useEffect(() => {
    if (cartOpen) resetQr();
  }, [cartOpen, resetQr]);

  // UPI for the whole bill needs no choice, so its QR shows at once
  const makeQrNow =
    cartOpen &&
    autoQr &&
    payMode === 'upi' &&
    !razorpay.busy &&
    !finishing &&
    !qrPaid &&
    (!upiQr || !sameAmount(upiQr.amount, upiNeeded) || Boolean(qrView?.used));
  useEffect(() => {
    if (!makeQrNow) return undefined;
    const timer = setTimeout(() => showQr(upiNeeded, 'upi'), QR_WAIT_MS);
    return () => clearTimeout(timer);
  }, [makeQrNow, showQr, upiNeeded]);

  // A UPI payment confirmed for one amount says nothing about another
  useEffect(() => setUpiConfirmed(false), [upiAmount, payMode, paidNowBy]);

  /** Says when more is being sold than the stock shows. The sale goes on: the goods are on the counter. */
  function stockProblem(item) {
    if (item.isManual) return '';
    const prod = products.find((p) => p.id === item.productId || p._id === item.productId);
    if (!prod) return '';
    const avail = Number(prod.stock || 0);
    const inBill = cart
      .filter((i) => i.productId === item.productId)
      .reduce((sum, i) => sum + itemQuantity(i), 0);
    return inBill > avail
      ? `Stock shows only ${Math.max(0, avail)} ${item.isLoose ? 'kg' : item.unit || 'pcs'}. Correct the stock later.`
      : '';
  }

  const changeLine = (lineId, changes) =>
    setCart((prev) => prev.map((i) => (i.lineId === lineId ? { ...i, ...changes } : i)));

  function addToCart(p, grams = 0) {
    setCart((prev) => {
      const isLoose = grams > 0;
      const same = prev.find((i) => i.productId === p.id && i.isLoose === isLoose);
      if (same) {
        const more = isLoose ? { weightGrams: round2(same.weightGrams + grams) } : { qty: same.qty + 1 };
        return prev.map((i) => (i === same ? { ...i, ...more } : i));
      }
      return [
        ...prev,
        {
          lineId: `${p.id}${isLoose ? '-loose' : ''}-${Date.now()}`,
          productId: p.id,
          name: p.name,
          nameHi: p.nameHi || '',
          unit: isLoose ? 'kg' : p.unit || 'packet',
          isLoose,
          qty: 1,
          weightGrams: grams,
          sellingPrice: Number(p.sellingPrice),
          mrp: Number(p.mrp || 0),
          hsnCode: p.hsnCode || '',
          gstPercent: Number(p.gstPercent || 0),
          emoji: p.emoji || (isLoose ? '⚖️' : '📦'),
        },
      ];
    });
  }

  // "₹20 ki cheeni": the weight follows from the money
  const looseWeight =
    looseBy === 'amount'
      ? gramsForAmount(toNumber(looseAmount) || 0, looseModalProd?.sellingPrice)
      : round2(toNumber(looseGrams) || 0);

  function handleAddLoose() {
    if (!(looseWeight > 0)) {
      if (looseBy === 'amount') Alert.alert('Enter the Amount', 'Type the money in rupees, such as 20.');
      else Alert.alert('Enter the Weight', 'Type the weight in grams, such as 500.');
      return;
    }
    addToCart(looseModalProd, looseWeight);
    setLooseModalProd(null);
  }

  function handleProductPress(p) {
    if (p.isLoose) {
      setLooseGrams('500');
      setLooseAmount('');
      setLooseModalProd(p);
    } else {
      addToCart(p);
    }
  }

  async function handleScan(code) {
    const match = await findProductByBarcode(code);
    if (!match) {
      Alert.alert(
        'Not Found',
        `No product has the barcode ${code}. Add it in Products, or tap ⚡ to bill it without saving.`,
      );
      return;
    }
    handleProductPress(match);
  }

  function handleAddManual() {
    const price = toNumber(manualPrice);
    if (!manualName.trim() || !(price > 0)) {
      Alert.alert('Name and Price Needed', 'Enter the item name and a price more than 0.');
      return;
    }
    const isLoose = manualType === 'loose';
    const weight = toNumber(manualWeight);
    const grams = isLoose ? round2(manualUnit === 'kg' ? weight * 1000 : weight) : 0;
    if (isLoose && !(grams > 0)) {
      Alert.alert('Weight Required', 'Enter the weight of this loose item.');
      return;
    }
    setCart((prev) => [
      ...prev,
      {
        lineId: `manual-${Date.now()}`,
        productId: `manual-${Date.now()}`,
        name: manualName.trim(),
        unit: isLoose ? 'kg' : 'pcs',
        isLoose,
        qty: 1,
        weightGrams: grams,
        sellingPrice: price,
        gstPercent: 0,
        emoji: isLoose ? '⚖️' : '⚡',
        isManual: true,
      },
    ]);
    setManualName('');
    setManualPrice('');
    setManualOpen(false);
  }

  /** Why the bill cannot be finished yet, as the title and text of a message, or null. */
  function checkoutProblem() {
    if (!canBill) return ['Not Allowed', 'The shop owner has turned off billing for your account.'];
    const phoneDigits = custPhone.replace(/\D/g, '').length;
    if (phoneDigits < 10 && (phoneDigits > 0 || payMode === 'udhaar')) {
      return [
        'Check Mobile Number',
        payMode === 'udhaar'
          ? "Udhaar needs the customer's 10-digit mobile number."
          : 'Enter all 10 digits, or leave the mobile number empty.',
      ];
    }
    if (payMode === 'udhaar' && restOnUdhaar <= 0) {
      return ['Nothing Left for Udhaar', 'This pays the whole bill. Choose Cash or UPI instead.'];
    }
    if (payMode === 'split' && !splitReady) {
      return splitCashNum > 0
        ? ['All Paid in Cash', 'The cash covers the whole bill. Choose Cash instead.']
        : ['Enter the Cash Part', 'Type how much is paid in cash. The rest is paid by UPI.'];
    }
    const needsUpi = payMode === 'upi' || payMode === 'split' || (payMode === 'udhaar' && paidNowNum > 0 && paidNowBy === 'upi');
    if (needsUpi && !upiConfirmed && !qrMatches) {
      return autoQr
        ? ['Not Paid Yet', 'The bill will finish by itself when the customer pays. If they paid another way, check the money and tap the yellow button.']
        : ['Confirm UPI', 'Please tap "Confirm UPI Payment Received" first.'];
    }
    if (payMode === 'udhaar' && !custName.trim()) {
      return ['Customer Name Required', 'Enter Customer Name for Udhaar.'];
    }
    if (payMode === 'cash' && tendered < totals.grandTotal) {
      return ['Cash Is Short', `Received ${formatINR(tendered)} of ${formatINR(totals.grandTotal)}.`];
    }
    return null;
  }

  const tendered = cashTendered.trim() === '' ? totals.grandTotal : round2(toNumber(cashTendered) || 0);

  const chosenPayment = () =>
    payMode === 'cash'
      ? {
          mode: 'cash',
          status: 'paid',
          cashAmount: totals.grandTotal,
          cashTendered: tendered,
          changeReturned: Math.max(0, round2(tendered - totals.grandTotal)),
          upiAmount: 0,
        }
      : payMode === 'upi'
        ? { mode: 'upi', status: 'paid', cashAmount: 0, upiAmount: totals.grandTotal }
        : payMode === 'card'
          ? { mode: 'card', status: 'paid', cashAmount: 0, upiAmount: 0, cardAmount: totals.grandTotal }
        : payMode === 'split'
          ? { mode: 'split', status: 'paid', cashAmount: splitCashNum, upiAmount: splitUpi }
        : {
            mode: 'udhaar',
            status: 'credit',
            cashAmount: paidNowBy === 'cash' ? paidNowNum : 0,
            upiAmount: paidNowBy === 'upi' ? paidNowNum : 0,
            udhaarAmount: restOnUdhaar,
          };

  /** One bill at a time: neither a second tap nor a payment that arrives meanwhile starts another. */
  async function once(task) {
    if (saving.current || totals.items.length === 0) return;
    saving.current = true;
    setFinishing(true);
    try {
      await task();
    } finally {
      saving.current = false;
      setFinishing(false);
    }
  }

  const handleCheckout = () =>
    once(async () => {
      const problem = checkoutProblem();
      if (problem) {
        Alert.alert(...problem);
        return;
      }
      let qr = qrView;
      if (usesRazorpay && upiQr && !qrPaid) {
        // Finished another way: stop the QR first, so the customer cannot pay twice
        qr = (await razorpay.stop()) || qr;
        if (qr?.status === 'paid' && !qr.used && !sameAmount(qr.amount, upiNeeded)) return;
      }
      await saveBill(chosenPayment(), qr);
    });

  async function saveBill(payment, qr) {
    // The server checks this again with Razorpay before it calls the bill verified
    if (upiQr && !razorpay.failed && sameAmount(upiQr.amount, payment.upiAmount)) {
      payment.qrRef = upiQr.ref;
      if (qr?.status === 'paid' && !qr.test) payment.razorpayPaymentId = qr.paymentId;
    }
    let bill;
    try {
      // The shop may have renewed since this phone last asked
      if (planState(shop) === 'ended' && planState(await refreshShop().catch(() => shop)) === 'ended') {
        Alert.alert('Plan Ended', PLAN_NOTICE.ended(shop, isOwner));
        return;
      }
      bill = await createBill({
        totals,
        customer: { name: custName.trim(), phone: custPhone.trim() },
        payment,
      });
    } catch (err) {
      Alert.alert('Bill Not Saved', `Nothing was recorded. Please try again. (${err.message})`);
      return;
    }

    setCart([]);
    setUpiQr(null);
    setCustName('');
    setCustPhone('');
    setCashTendered('');
    setDiscount('');
    setDiscountType('flat');
    setPaidNow('');
    setPaidNowBy('cash');
    setSplitCash('');
    setPayMode('cash');
    setSearch('');
    setUpiConfirmed(false);
    setCartOpen(false);
    setCompletedBill(bill);
  }

  // The money came: finish the bill without a tap, once for each payment
  const autoFinished = useRef('');
  const finishRef = useRef(null);
  useEffect(() => {
    finishRef.current = () => once(() => saveBill(chosenPayment(), qrView));
  });
  const finishNow = cartOpen && qrMatches && !finishing && !checkoutProblem();
  useEffect(() => {
    if (!finishNow || autoFinished.current === qrView.ref) return;
    autoFinished.current = qrView.ref;
    finishRef.current();
  }, [finishNow, qrView]);

  const showQrButton = (
    <RazorpayQr
      amount={upiNeeded}
      view={qrView}
      problem={razorpay.problem}
      busy={razorpay.busy}
      buttonText={
        payMode === 'upi' || (upiQr && sameAmount(upiQr.amount, upiNeeded))
          ? ''
          : payMode === 'split'
            ? `Take ${formatINR(splitCashNum)} in cash, then show the QR for ${formatINR(splitUpi)}`
            : `Show the QR for ${formatINR(upiNeeded)}`
      }
      onShow={() => showQr(upiNeeded, payMode)}
    />
  );

  const shopUpiId = String(shop?.upiId || '').trim();
  const upiUri = `upi://pay?pa=${encodeURIComponent(shopUpiId)}&pn=${encodeURIComponent(shop?.name || 'SmartDukaan')}&am=${upiAmount.toFixed(2)}&cu=INR`;

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      {/* Search & Scan Header */}
      <View style={styles.header}>
        <View style={styles.searchRow}>
          <MenuButton />
          <View style={styles.searchBox}>
            <Search color="#94a3b8" size={18} />
            <TextInput
              value={search}
              onChangeText={setSearch}
              placeholder="Search item, SKU or barcode..."
              style={styles.searchInput}
            />
          </View>
          <TouchableOpacity
            style={styles.scanBtn}
            onPress={() => setScannerOpen(true)}
            accessibilityLabel="Scan barcode"
          >
            <ScanBarcode color="#ffffff" size={20} />
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.manualBtn}
            onPress={() => setManualOpen(true)}
            accessibilityLabel="Add an item not in the list"
          >
            <Zap color="#f59e0b" size={20} />
          </TouchableOpacity>
        </View>

        {planNotice && (
          <Text style={[styles.planNotice, plan === 'ended' && styles.planEnded]}>{planNotice}</Text>
        )}

        {heldBills.length > 0 && (
          <TouchableOpacity style={styles.heldBar} onPress={() => setHeldOpen(true)}>
            <Clock color="#b45309" size={16} />
            <Text style={styles.heldText}>{`Held Bills (${heldBills.length})`}</Text>
          </TouchableOpacity>
        )}

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.catScroll}
          keyboardShouldPersistTaps="handled"
        >
          {PRODUCT_CATEGORIES.map((c) => (
            <TouchableOpacity
              key={c.id}
              onPress={() => setCategory(c.id)}
              style={[styles.catPill, category === c.id && styles.catPillActive]}
            >
              <Text style={[styles.catText, category === c.id && styles.catTextActive]}>{c.label}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      </View>

      {/* Product Grid */}
      <FlatList
        data={filteredProducts.length % 2 ? [...filteredProducts, BLANK] : filteredProducts}
        keyExtractor={(item) => item.id}
        numColumns={2}
        keyboardShouldPersistTaps="handled"
        ListEmptyComponent={
          <Text style={{ textAlign: 'center', color: '#64748b', padding: 30, lineHeight: 20 }}>
            {products.length === 0
              ? 'No products yet. Add them in Products, or tap ⚡ to bill an item without saving it.'
              : 'No product found. Tap ⚡ to bill an item that is not in the list.'}
          </Text>
        }
        contentContainerStyle={styles.grid}
        columnWrapperStyle={{ gap: 10 }}
        renderItem={({ item }) => {
          if (item === BLANK) return <View style={[styles.prodCard, { opacity: 0 }]} />;
          const inCart = cart.find((c) => c.productId === item.id);
          const noStock = Number(item.stock || 0) <= 0;
          return (
            <TouchableOpacity
              activeOpacity={0.85}
              onPress={() => handleProductPress(item)}
              style={[styles.prodCard, inCart && styles.prodCardActive]}
            >
              {inCart && (
                <View style={styles.inCartBadge}>
                  <Text style={styles.inCartBadgeText}>
                    {inCart.isLoose ? quantityText(inCart) : `${inCart.qty} in bill`}
                  </Text>
                </View>
              )}
              <View style={styles.prodTop}>
                {item.imageUrl ? (
                  <Image
                    source={{ uri: item.imageUrl }}
                    style={{ width: 38, height: 38, borderRadius: 10, backgroundColor: '#f1f5f9' }}
                  />
                ) : (
                  <Text style={styles.emoji}>{item.emoji || '📦'}</Text>
                )}
                <Text style={[styles.stockText, noStock && { color: '#b91c1c', backgroundColor: '#fee2e2' }]}>
                  {item.stock} {item.unit}
                </Text>
              </View>
              <Text raw numberOfLines={2} style={styles.prodName}>
                {nameIn(lang, item)}
              </Text>
              <View style={styles.prodBottom}>
                <Text style={styles.prodPrice}>
                  {formatINR(item.sellingPrice)}
                  {item.isLoose ? '/kg' : ''}
                </Text>
                <View style={styles.plusCircle}>
                  <Plus color="#0f766e" size={16} />
                </View>
              </View>
            </TouchableOpacity>
          );
        }}
      />

      {/* Sticky Bottom Cart Bar */}
      {cart.length > 0 && (
        <TouchableOpacity
          activeOpacity={0.9}
          onPress={() => {
            setCashTendered(''); // blank means the exact amount, even if the bill changes below
            setCartOpen(true);
          }}
          style={styles.bottomCartBar}
        >
          <View style={styles.cartBarLeft}>
            <View style={styles.cartCountBadge}>
              <Text style={styles.cartCountText}>{cart.length}</Text>
            </View>
            <View>
              <Text style={styles.cartBarTitle}>{cart.length} item(s) in bill</Text>
              <Text style={styles.cartBarSub}>Tap to review & collect payment</Text>
            </View>
          </View>
          <Text style={styles.cartBarTotal}>{formatINR(totals.grandTotal)} →</Text>
        </TouchableOpacity>
      )}

      <ScannerModal visible={scannerOpen} onClose={() => setScannerOpen(false)} onScan={handleScan} />

      <Sheet
        visible={Boolean(looseModalProd)}
        title={`${looseModalProd?.emoji || ''} ${nameIn(lang, looseModalProd)}`}
        subtitle={`${formatINR(looseModalProd?.sellingPrice)} per kg • ${looseModalProd?.stock} kg in stock`}
        onClose={() => setLooseModalProd(null)}
        footer={
          <Button
            title={`Add ${formatINR(round2((looseWeight / 1000) * (looseModalProd?.sellingPrice || 0)))}`}
            onPress={handleAddLoose}
          />
        }
      >
        <Chips
          options={[
            { id: 'weight', label: 'By weight' },
            { id: 'amount', label: 'By money (₹)' },
          ]}
          value={looseBy}
          onChange={setLooseBy}
        />
        {looseBy === 'amount' ? (
          <>
            <Chips
              options={[10, 20, 50, 100].map((n) => ({ id: n, label: `₹${n}` }))}
              value={toNumber(looseAmount)}
              onChange={(n) => setLooseAmount(String(n))}
            />
            <Field
              label="Money in rupees"
              value={looseAmount}
              onChangeText={setLooseAmount}
              keyboardType="numeric"
              selectTextOnFocus
              placeholder="20"
            />
            {looseWeight > 0 && (
              <Text style={{ fontSize: 16, fontWeight: '800', color: '#0f766e' }}>
                Weigh {quantityText({ isLoose: true, weightGrams: looseWeight })}
              </Text>
            )}
          </>
        ) : (
          <>
            <Chips
              options={[50, 100, 250, 500, 1000, 2000].map((g) => ({
                id: g,
                label: g >= 1000 ? `${g / 1000} kg` : `${g} g`,
              }))}
              value={toNumber(looseGrams)}
              onChange={(g) => setLooseGrams(String(g))}
            />
            <Field
              label="Weight in grams"
              value={looseGrams}
              onChangeText={setLooseGrams}
              keyboardType="numeric"
              selectTextOnFocus
              placeholder="Grams"
            />
          </>
        )}
      </Sheet>

      <Sheet
        visible={manualOpen}
        title="Item Not in the List"
        subtitle="Added to this bill only"
        onClose={() => setManualOpen(false)}
        footer={<Button title="Add to Bill" onPress={handleAddManual} />}
      >
        <Chips
          options={[
            { id: 'packed', label: 'Packed' },
            { id: 'loose', label: 'Loose (by weight)' },
          ]}
          value={manualType}
          onChange={setManualType}
        />
        <Field
          label="Item name *"
          value={manualName}
          onChangeText={setManualName}
          placeholder="Item Name (e.g. Tata Tea Gold)"
        />
        {manualRelated.length > 0 && (
          <View style={styles.suggestBox}>
            <Text style={styles.label}>Already in your products:</Text>
            {manualRelated.map((p) => (
              <TouchableOpacity
                key={p.id}
                onPress={() => {
                  setManualOpen(false);
                  setManualName('');
                  handleProductPress(p);
                }}
                style={styles.suggestRow}
              >
                <Text style={{ flex: 1, fontSize: 13, fontWeight: '700', color: '#0f172a' }}>
                  {p.emoji} {p.name}
                </Text>
                <Text style={{ fontSize: 13, fontWeight: '700', color: '#0f766e' }}>
                  + {formatINR(p.sellingPrice)}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        )}
        <Field
          label={manualType === 'loose' ? 'Price per kg (₹) *' : 'Price (₹) *'}
          value={manualPrice}
          onChangeText={setManualPrice}
          keyboardType="numeric"
          placeholder={manualType === 'loose' ? 'Rate per kg (₹)' : 'Price (₹)'}
        />
        {manualType === 'loose' && (
          <>
            <Field
              label="Weight *"
              value={manualWeight}
              onChangeText={setManualWeight}
              keyboardType="numeric"
              placeholder="Weight"
            />
            <Chips
              options={[
                { id: 'g', label: 'grams' },
                { id: 'kg', label: 'kg' },
              ]}
              value={manualUnit}
              onChange={setManualUnit}
            />
          </>
        )}
      </Sheet>

      {/* Cart & Checkout Modal */}
      <Modal visible={cartOpen} animationType="slide" onRequestClose={() => setCartOpen(false)}>
        <SafeAreaView style={styles.safe}>
          <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
            <View style={styles.modalHeaderPad}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <ShoppingBag color="#0d9488" size={20} />
                <Text style={styles.modalTitle}>Current Bill ({formatINR(totals.grandTotal)})</Text>
              </View>
              <TouchableOpacity onPress={() => setCartOpen(false)} hitSlop={10} accessibilityLabel="Close">
                <X color="#64748b" size={24} />
              </TouchableOpacity>
            </View>

            <ScrollView
              style={{ flex: 1 }}
              contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 16 }}
              keyboardShouldPersistTaps="handled"
            >
              {totals.items.length === 0 && (
                <Text style={{ textAlign: 'center', color: '#64748b', paddingVertical: 24 }}>
                  This bill is empty. Close this page and tap a product.
                </Text>
              )}
              {totals.items.map((item) => (
                <View key={item.lineId} style={styles.cartRow}>
                  <View style={{ flex: 1 }}>
                    <Text raw style={{ fontWeight: '700', color: '#0f172a' }}>
                      {item.emoji} {nameIn(lang, item)}
                    </Text>
                    <Text style={{ fontSize: 12, color: '#64748b' }}>
                      {quantityText(item)} × {formatINR(item.sellingPrice)}
                    </Text>
                    {stockProblem(item) ? (
                      <Text style={{ fontSize: 12, fontWeight: '700', color: '#b45309' }}>{stockProblem(item)}</Text>
                    ) : null}
                    <ItemDiscount item={item} onChange={(n) => changeLine(item.lineId, { itemDiscount: n })} />
                  </View>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                    <View style={styles.qtyBox}>
                      {!item.isLoose && (
                        <TouchableOpacity
                          hitSlop={8}
                          accessibilityLabel="Less"
                          onPress={() =>
                            item.qty > 1
                              ? changeLine(item.lineId, { qty: item.qty - 1 })
                              : setCart((prev) => prev.filter((i) => i.lineId !== item.lineId))
                          }
                        >
                          <Minus color="#334155" size={16} />
                        </TouchableOpacity>
                      )}
                      <QtyInput
                        item={item}
                        onChange={(n) => changeLine(item.lineId, item.isLoose ? { weightGrams: n } : { qty: n })}
                      />
                      {item.isLoose ? (
                        <Text raw style={{ fontSize: 12, color: '#475569' }}>g</Text>
                      ) : (
                        <TouchableOpacity
                          hitSlop={8}
                          accessibilityLabel="More"
                          onPress={() => changeLine(item.lineId, { qty: item.qty + 1 })}
                        >
                          <Plus color="#0d9488" size={16} />
                        </TouchableOpacity>
                      )}
                    </View>
                    <Text style={{ fontWeight: '800', color: '#0f172a' }}>{formatINR(item.lineTotal)}</Text>
                    <TouchableOpacity
                      hitSlop={8}
                      accessibilityLabel="Remove"
                      onPress={() => setCart((prev) => prev.filter((i) => i.lineId !== item.lineId))}
                    >
                      <Trash2 color="#ef4444" size={16} />
                    </TouchableOpacity>
                  </View>
                </View>
              ))}

              {/* Quick Carry Bag Charge (₹5 / ₹10) */}
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  backgroundColor: '#f8fafc',
                  borderWidth: 1,
                  borderColor: '#e2e8f0',
                  borderRadius: 12,
                  paddingHorizontal: 12,
                  paddingVertical: 10,
                  marginTop: 12,
                }}
              >
                <Text style={{ fontSize: 13, fontWeight: '700', color: '#0f172a' }}>🛍️ Add Carry Bag</Text>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  {[5, 10].map((bagPrice) => (
                    <TouchableOpacity
                      key={bagPrice}
                      onPress={() => {
                        const bagId = `carry-bag-${bagPrice}`;
                        setCart((prev) => {
                          const exists = prev.find((i) => i.lineId === bagId);
                          if (exists) {
                            return prev.map((i) => (i.lineId === bagId ? { ...i, qty: i.qty + 1 } : i));
                          }
                          return [
                            ...prev,
                            {
                              lineId: bagId,
                              productId: bagId,
                              name: `Carry Bag (₹${bagPrice})`,
                              unit: 'bag',
                              isLoose: false,
                              isManual: true,
                              qty: 1,
                              weightGrams: 0,
                              sellingPrice: bagPrice,
                              gstPercent: 0,
                              emoji: '🛍️',
                            },
                          ];
                        });
                      }}
                      style={{
                        backgroundColor: '#f0fdfa',
                        borderWidth: 1,
                        borderColor: '#99f6e4',
                        paddingHorizontal: 12,
                        paddingVertical: 6,
                        borderRadius: 10,
                      }}
                    >
                      <Text style={{ fontSize: 12, fontWeight: '800', color: '#0f766e' }}>+ ₹{bagPrice}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>

              {/* Discount and sums */}
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 12 }}>
                <Text style={{ flex: 1, fontSize: 13, fontWeight: '700', color: '#0f172a' }}>Discount</Text>
                <TextInput
                  value={discount}
                  onChangeText={setDiscount}
                  keyboardType="numeric"
                  placeholder="0"
                  accessibilityLabel="Discount"
                  style={[styles.input, { width: 84, marginBottom: 0, textAlign: 'right' }]}
                />
                <Chips
                  options={[
                    { id: 'flat', label: '₹' },
                    { id: 'percent', label: '%' },
                  ]}
                  value={discountType}
                  onChange={setDiscountType}
                />
              </View>
              {[
                ['Subtotal', totals.subtotal, totals.grandTotal !== totals.subtotal],
                ['Item discounts', -totals.itemDiscountTotal, totals.itemDiscountTotal > 0],
                ['Discount', -totals.billDiscountAmount, totals.billDiscountAmount > 0],
                [totals.gstMode === 'exclusive' ? 'GST added' : 'GST included', totals.gstTotal, totals.gstTotal > 0],
                ['Round off', totals.roundOff, totals.roundOff !== 0],
              ]
                .filter(([, , show]) => show)
                .map(([label, value]) => (
                  <View key={label} style={styles.sumRow}>
                    <Text style={styles.sumText}>{label}</Text>
                    <Text raw style={styles.sumText}>{formatINR(value)}</Text>
                  </View>
                ))}

              {/* Customer Details */}
              <View style={{ marginTop: 16, gap: 8 }}>
                <TextInput
                  value={custName}
                  onChangeText={setCustName}
                  placeholder={payMode === 'udhaar' ? 'Customer Name *' : 'Customer Name (Optional)'}
                  style={styles.input}
                />
                <TextInput
                  value={custPhone}
                  onChangeText={setCustPhone}
                  keyboardType="phone-pad"
                  placeholder={
                    payMode === 'udhaar' ? 'Mobile Number (10-digit) *' : 'Mobile Number (Optional)'
                  }
                  style={styles.input}
                />
                {customerChoices.length > 0 && (
                  <Chips
                    options={customerChoices.map((c) => ({ id: c.id, label: `${c.name} • ${c.phone}` }))}
                    onChange={(id) => {
                      const c = customers.find((x) => x.id === id);
                      setCustName(c.name);
                      setCustPhone(cleanPhone(c.phone));
                    }}
                  />
                )}
              </View>

              {/* Payment Mode */}
              <View style={[styles.segmentRow, { marginTop: 12, flexWrap: 'wrap' }]}>
                {[
                  { id: 'cash', label: 'Cash' },
                  { id: 'upi', label: 'UPI QR' },
                  { id: 'card', label: 'Card' },
                  { id: 'split', label: 'Cash + UPI' },
                  { id: 'udhaar', label: 'Udhaar' },
                ].map((m) => (
                  <TouchableOpacity
                    key={m.id}
                    onPress={() => {
                      setPayMode(m.id);
                      setUpiConfirmed(false);
                    }}
                    style={[styles.segmentBtn, { minWidth: '30%' }, payMode === m.id && styles.segmentBtnActive]}
                  >
                    <Text style={[styles.segmentText, payMode === m.id && { color: '#0f766e' }]}>
                      {m.label}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              {paidOther && (
                <PaidOtherAmount
                  paid={qrView.amount}
                  total={totals.grandTotal}
                  disabled={finishing}
                  onUse={(rest) => {
                    if (rest === 0) {
                      setPayMode('upi');
                      return;
                    }
                    const digits = custPhone.replace(/\D/g, '').length;
                    if (digits > 0 && digits < 10) {
                      Alert.alert('Check Mobile Number', 'Enter all 10 digits, or leave the mobile number empty.');
                      return;
                    }
                    once(() =>
                      saveBill(
                        { mode: 'split', status: 'paid', cashAmount: rest, upiAmount: qrView.amount },
                        qrView
                      )
                    );
                  }}
                  onDismiss={() => {
                    setPayMode('cash');
                    setUpiQr(null);
                  }}
                />
              )}

              {!paidOther && payMode === 'cash' && (
                <View style={styles.payBox}>
                  <Text style={styles.label}>Cash Received (₹)</Text>
                  <TextInput
                    value={cashTendered}
                    onChangeText={setCashTendered}
                    keyboardType="numeric"
                    placeholder={`Exact: ${totals.grandTotal}`}
                    style={styles.input}
                  />
                  <Text style={{ fontSize: 13, fontWeight: '700', color: '#059669' }}>
                    Change to Return:{' '}
                    {formatINR(Math.max(0, round2((toNumber(cashTendered) || 0) - totals.grandTotal)))}
                  </Text>
                </View>
              )}

              {!paidOther && payMode === 'card' && (
                <View style={[styles.payBox, { alignItems: 'center', gap: 4 }]}>
                  <Text style={{ fontSize: 14, fontWeight: '800', color: '#0f172a' }}>
                    Take the card on your card machine
                  </Text>
                  <Text style={{ fontSize: 13, color: '#475569' }}>
                    Amount to charge: {formatINR(totals.grandTotal)}
                  </Text>
                </View>
              )}

              {!paidOther && payMode === 'split' && (
                <View style={styles.payBox}>
                  <Text style={styles.label}>Paid in cash (₹)</Text>
                  <TextInput
                    value={splitCash}
                    onChangeText={setSplitCash}
                    keyboardType="numeric"
                    placeholder="0"
                    accessibilityLabel="Paid in cash"
                    style={styles.input}
                  />
                  <Text style={{ fontSize: 13, fontWeight: '700', color: '#0f766e' }}>
                    {formatINR(splitUpi)} to pay by UPI
                  </Text>
                </View>
              )}

              {!paidOther && payMode === 'udhaar' && (
                <View style={styles.payBox}>
                  <Text style={styles.label}>Paying now (₹), if any</Text>
                  <TextInput
                    value={paidNow}
                    onChangeText={setPaidNow}
                    keyboardType="numeric"
                    placeholder="0"
                    accessibilityLabel="Paying now"
                    style={styles.input}
                  />
                  {paidNowNum > 0 && (
                    <Chips
                      options={[
                        { id: 'cash', label: 'Cash' },
                        { id: 'upi', label: 'UPI' },
                      ]}
                      value={paidNowBy}
                      onChange={setPaidNowBy}
                    />
                  )}
                  <Text style={{ fontSize: 13, fontWeight: '700', color: '#b45309', marginTop: 8 }}>
                    {formatINR(restOnUdhaar)} goes on Udhaar
                  </Text>
                </View>
              )}

              {!paidOther && (payMode === 'upi' || (payMode === 'split' && splitReady) || (payMode === 'udhaar' && paidNowNum > 0 && paidNowBy === 'upi')) && (
                <View style={[styles.payBox, { alignItems: 'center' }]}>
                  {usesRazorpay && razorpay.failed && (
                    <View style={{ gap: 6, marginBottom: 12, alignItems: 'center' }}>
                      <Text style={styles.qrProblem}>{razorpay.problem}</Text>
                      <Text style={styles.qrProblem}>Use this QR and check yourself that the money came.</Text>
                      <TouchableOpacity onPress={() => showQr(upiNeeded, payMode)} hitSlop={8}>
                        <Text style={[styles.qrProblem, { textDecorationLine: 'underline' }]}>Try Razorpay again</Text>
                      </TouchableOpacity>
                    </View>
                  )}
                  {autoQr ? (
                    showQrButton
                  ) : shopUpiId ? (
                    <>
                      <QRCode value={upiUri} size={140} />
                      <Text style={{ fontSize: 12, color: '#475569', marginTop: 8 }}>
                        UPI: {shopUpiId} • {formatINR(upiAmount)}
                      </Text>
                    </>
                  ) : (
                    <Text style={{ fontSize: 12, color: '#475569', textAlign: 'center' }}>
                      No UPI ID is saved for this shop, so no QR can be shown. The owner can add it in Shop Settings &amp; Plan. If the customer paid on your own QR stand, confirm below.
                    </Text>
                  )}
                  <TouchableOpacity
                    onPress={() => setUpiConfirmed((v) => !v)}
                    style={[
                      styles.upiConfirmBtn,
                      upiConfirmed && { backgroundColor: '#d1fae5', borderColor: '#10b981' },
                    ]}
                  >
                    <Text
                      style={{ fontWeight: '700', fontSize: 12, color: upiConfirmed ? '#047857' : '#92400e' }}
                    >
                      {upiConfirmed
                        ? '✓ Payment Verified'
                        : autoQr
                          ? 'Paid another way? Check the money, then tap here'
                          : 'Tap to Confirm UPI Payment Received'}
                    </Text>
                  </TouchableOpacity>
                </View>
              )}
            </ScrollView>

            <View style={styles.finishRow}>
              <Button
                title="Hold"
                icon={Clock}
                color="#b45309"
                disabled={cart.length === 0 || finishing || razorpay.busy}
                onPress={handleHold}
              />
              <Button
                style={{ flex: 1 }}
                title={`Complete Bill • ${formatINR(totals.grandTotal)}`}
                icon={CheckCircle2}
                disabled={totals.items.length === 0 || finishing || paidOther}
                onPress={handleCheckout}
              />
            </View>
          </KeyboardAvoidingView>
        </SafeAreaView>
      </Modal>

      <HeldBillsSheet
        visible={heldOpen}
        bills={heldBills}
        onClose={() => setHeldOpen(false)}
        onResume={handleResume}
        onDelete={handleDeleteHeld}
      />

      <Sheet
        visible={Boolean(completedBill)}
        title="✓ Bill Saved!"
        subtitle={`${completedBill?.invoiceNumber} • ${formatINR(completedBill?.grandTotal)}`}
        onClose={() => setCompletedBill(null)}
      >
        {completedBill?.payment?.changeReturned > 0 && (
          <Text style={{ fontSize: 16, fontWeight: '800', color: '#0f172a' }}>
            Give back {formatINR(completedBill.payment.changeReturned)}
          </Text>
        )}
        <Button
          title={
            completedBill?.customer?.phone
              ? `Send Bill to ${completedBill.customer.phone} (WhatsApp)`
              : 'Share on WhatsApp'
          }
          icon={MessageCircle}
          color="#15803d"
          onPress={() => openLink(buildWhatsAppBillUrl(completedBill, shop))}
        />
        <Button
          title="Print Bill"
          icon={Printer}
          color="#334155"
          onPress={() =>
            printBill(completedBill, shop, lang).catch((err) => Alert.alert('Could Not Print', String(err.message)))
          }
        />
        <Button title="Next Bill" onPress={() => setCompletedBill(null)} />
      </Sheet>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#f8fafc' },
  header: { backgroundColor: '#fff', padding: 12, borderBottomWidth: 1, borderColor: '#e2e8f0' },
  searchRow: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  searchBox: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#f1f5f9',
    borderRadius: 14,
    paddingHorizontal: 12,
    height: 44,
    gap: 8,
  },
  searchInput: { flex: 1, fontSize: 14, color: '#0f172a' },
  scanBtn: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: '#0d9488',
    alignItems: 'center',
    justifyContent: 'center',
  },
  manualBtn: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  planNotice: {
    marginTop: 10,
    padding: 10,
    borderRadius: 12,
    backgroundColor: '#fef3c7',
    color: '#78350f',
    fontSize: 13,
    fontWeight: '700',
  },
  heldBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 10,
    padding: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#fcd34d',
    backgroundColor: '#fffbeb',
  },
  heldText: { fontSize: 13, fontWeight: '800', color: '#92400e' },
  finishRow: { flexDirection: 'row', gap: 10, padding: 16, borderTopWidth: 1, borderColor: '#e2e8f0' },
  planEnded: { backgroundColor: '#e11d48', color: '#ffffff' },
  catScroll: { marginTop: 10 },
  catPill: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 12,
    backgroundColor: '#f1f5f9',
    marginRight: 8,
  },
  catPillActive: { backgroundColor: '#0f172a' },
  catText: { fontSize: 12, fontWeight: '700', color: '#475569' },
  catTextActive: { color: '#ffffff' },
  grid: { padding: 12, paddingBottom: 90, gap: 10 },
  prodCard: {
    flex: 1,
    backgroundColor: '#ffffff',
    borderRadius: 18,
    padding: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  prodCardActive: { borderColor: '#0d9488', backgroundColor: '#f0fdfa' },
  inCartBadge: {
    position: 'absolute',
    top: -6,
    right: 8,
    backgroundColor: '#0d9488',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 10,
    zIndex: 5,
  },
  inCartBadgeText: { color: '#fff', fontSize: 10, fontWeight: '800' },
  prodTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  emoji: { fontSize: 24 },
  stockText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#64748b',
    backgroundColor: '#f1f5f9',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  prodName: { fontSize: 13, fontWeight: '700', color: '#0f172a', minHeight: 34 },
  prodBottom: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 8 },
  prodPrice: { fontSize: 15, fontWeight: '800', color: '#0d9488' },
  plusCircle: {
    width: 28,
    height: 28,
    borderRadius: 10,
    backgroundColor: '#f0fdfa',
    alignItems: 'center',
    justifyContent: 'center',
  },
  bottomCartBar: {
    position: 'absolute',
    bottom: 12,
    left: 12,
    right: 12,
    backgroundColor: '#0f172a',
    borderRadius: 18,
    padding: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    elevation: 6,
  },
  cartBarLeft: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  cartCountBadge: { backgroundColor: '#0d9488', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 10 },
  cartCountText: { color: '#fff', fontWeight: '800', fontSize: 13 },
  cartBarTitle: { color: '#fff', fontWeight: '700', fontSize: 13 },
  cartBarSub: { color: '#94a3b8', fontSize: 11 },
  cartBarTotal: { color: '#fff', fontWeight: '800', fontSize: 16 },
  modalHeaderPad: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 16,
    borderBottomWidth: 1,
    borderColor: '#e2e8f0',
  },
  modalTitle: { fontSize: 17, fontWeight: '800', color: '#0f172a' },
  input: {
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    marginBottom: 12,
  },
  segmentRow: {
    flexDirection: 'row',
    backgroundColor: '#f1f5f9',
    borderRadius: 12,
    padding: 4,
    marginBottom: 12,
    gap: 4,
  },
  segmentBtn: { flex: 1, paddingVertical: 8, borderRadius: 10, alignItems: 'center' },
  segmentBtnActive: { backgroundColor: '#fff' },
  segmentText: { fontSize: 12, fontWeight: '700', color: '#64748b' },
  suggestBox: { backgroundColor: '#f0fdfa', borderRadius: 12, padding: 8, marginBottom: 10, gap: 6 },
  suggestRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    backgroundColor: '#fff',
    padding: 8,
    borderRadius: 8,
  },
  cartRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderColor: '#f1f5f9',
  },
  sumRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 6 },
  sumText: { fontSize: 13, color: '#475569' },
  qtyBox: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 10,
    paddingHorizontal: 6,
    paddingVertical: 4,
  },
  payBox: { backgroundColor: '#f8fafc', borderRadius: 16, padding: 14, marginBottom: 16 },
  label: { fontSize: 12, fontWeight: '600', color: '#475569', marginBottom: 6 },
  qrProblem: { fontSize: 12, fontWeight: '700', color: '#92400e', textAlign: 'center' },
  upiConfirmBtn: {
    marginTop: 12,
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#f59e0b',
    backgroundColor: '#fef3c7',
  },
});
