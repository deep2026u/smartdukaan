import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  FlatList,
  ScrollView,
  Modal,
  Image,
  KeyboardAvoidingView,
  StyleSheet,
} from 'react-native';
import ScannerModal from '../components/ScannerModal';
import Sheet from '../components/Sheet';
import TextInput from '../components/TextInput';
import { Button, Chips, Field } from '../components/ui';
import { SafeAreaView } from 'react-native-safe-area-context';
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
  ShoppingBag,
  LogOut,
} from 'lucide-react-native';
import { confirmLogout, useAppStore } from '../store/useAppStore';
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

const BLANK = { id: 'blank' }; // fills the second column when the last row has one product

const PLAN_NOTICE = {
  soon: (shop) => `Your plan ends on ${formatPlanDate(shop.planAccess.endsAt)}. Renew it in the web app.`,
  grace: (shop) =>
    `Your plan has ended. New bills stop on ${formatPlanDate(shop.planAccess.stopsAt)}. Renew it in the web app.`,
  ended: (_shop, isOwner) =>
    isOwner
      ? 'Your plan has ended, so new bills are stopped. Choose a plan in the web app under Settings, Plan. Your data is safe.'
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
  const saving = useRef(false); // blocks a second tap before React re-renders

  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('all');
  const [cart, setCart] = useState([]);

  // Modals
  const [scannerOpen, setScannerOpen] = useState(false);
  const [looseModalProd, setLooseModalProd] = useState(null);
  const [looseGrams, setLooseGrams] = useState('500');

  const [manualOpen, setManualOpen] = useState(false);
  const [manualName, setManualName] = useState('');
  const [manualType, setManualType] = useState('packed'); // 'packed' | 'loose'
  const [manualPrice, setManualPrice] = useState('');
  const [manualWeight, setManualWeight] = useState('500');
  const [manualUnit, setManualUnit] = useState('g');

  const [cartOpen, setCartOpen] = useState(false);
  const [payMode, setPayMode] = useState('cash'); // 'cash' | 'upi' | 'udhaar'
  const [cashTendered, setCashTendered] = useState('');
  const [upiConfirmed, setUpiConfirmed] = useState(false);
  const [custName, setCustName] = useState('');
  const [custPhone, setCustPhone] = useState('');
  const [completedBill, setCompletedBill] = useState(null);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (category !== 'all' && p.category !== category) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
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

  const totals = useMemo(() => {
    let subtotal = 0;
    let gstTotal = 0;
    const isExclusive = shop?.gstMode === 'exclusive';
    const computed = cart.map((item) => {
      const gross = item.isLoose
        ? (item.weightGrams / 1000) * item.sellingPrice
        : item.qty * item.sellingPrice;
      const net = Math.round(gross * 100) / 100;
      const gst =
        item.gstPercent > 0
          ? isExclusive
            ? (net * item.gstPercent) / 100
            : (net * item.gstPercent) / (100 + item.gstPercent)
          : 0;
      const lineTotal = isExclusive ? Math.round((net + gst) * 100) / 100 : net;
      subtotal += net;
      gstTotal += gst;
      return { ...item, lineTotal };
    });
    const grandTotal = isExclusive
      ? Math.round((subtotal + gstTotal) * 100) / 100
      : Math.round(subtotal * 100) / 100;
    return {
      items: computed,
      subtotal: Math.round(subtotal * 100) / 100,
      gstTotal: Math.round(gstTotal * 100) / 100,
      grandTotal,
    };
  }, [cart, shop?.gstMode]);

  // A UPI payment confirmed for one amount says nothing about another
  useEffect(() => setUpiConfirmed(false), [totals.grandTotal]);

  function addPacked(p) {
    const avail = Number(p.stock || 0);
    if (avail <= 0) {
      Alert.alert('Out of Stock', `${p.name} has 0 stock left.`);
      return;
    }
    const existing = cart.find((i) => i.productId === p.id && !i.isLoose);
    if (existing && existing.qty >= avail) {
      Alert.alert('Stock Limit', `Only ${avail} ${p.unit || 'pcs'} of ${p.name} in stock.`);
      return;
    }
    setCart((prev) => {
      const idx = prev.findIndex((i) => i.productId === p.id && !i.isLoose);
      if (idx >= 0) {
        return prev.map((i, k) => (k === idx ? { ...i, qty: i.qty + 1 } : i));
      }
      return [
        ...prev,
        {
          lineId: `${p.id}-${Date.now()}`,
          productId: p.id,
          name: p.name,
          unit: p.unit || 'packet',
          isLoose: false,
          qty: 1,
          weightGrams: 0,
          sellingPrice: Number(p.sellingPrice),
          gstPercent: Number(p.gstPercent || 0),
          emoji: p.emoji || '📦',
        },
      ];
    });
  }

  /** Returns false when it was not added, so the window stays open. */
  function addLoose(p, grams) {
    const availKg = Number(p.stock || 0);
    const g = toNumber(grams);
    if (!(g > 0)) {
      Alert.alert('Enter the Weight', 'Type the weight in grams, such as 500.');
      return false;
    }
    const existing = cart.find((i) => i.productId === p.id && i.isLoose);
    const nextGrams = (existing ? existing.weightGrams : 0) + g;
    if (availKg <= 0 || nextGrams / 1000 > availKg) {
      Alert.alert('Stock Limit', `Only ${availKg} kg of ${p.name} available in stock.`);
      return false;
    }
    setCart((prev) => {
      const idx = prev.findIndex((i) => i.productId === p.id && i.isLoose);
      if (idx >= 0) {
        return prev.map((i, k) => (k === idx ? { ...i, weightGrams: i.weightGrams + g } : i));
      }
      return [
        ...prev,
        {
          lineId: `${p.id}-loose-${Date.now()}`,
          productId: p.id,
          name: p.name,
          unit: 'kg',
          isLoose: true,
          qty: 1,
          weightGrams: g,
          sellingPrice: Number(p.sellingPrice),
          gstPercent: Number(p.gstPercent || 0),
          emoji: p.emoji || '⚖️',
        },
      ];
    });
    return true;
  }

  function handleProductPress(p) {
    if (Number(p.stock || 0) <= 0) {
      Alert.alert('Out of Stock', `${p.name} is out of stock.`);
      return;
    }
    if (p.isLoose) {
      setLooseGrams('500');
      setLooseModalProd(p);
    } else {
      addPacked(p);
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

  async function handleCheckout() {
    if (totals.items.length === 0 || saving.current) return;
    if (!canBill) {
      Alert.alert('Not Allowed', 'The shop owner has turned off billing for your account.');
      return;
    }
    const phoneDigits = custPhone.replace(/\D/g, '').length;
    if (phoneDigits < 10 && (phoneDigits > 0 || payMode === 'udhaar')) {
      Alert.alert(
        'Check Mobile Number',
        payMode === 'udhaar'
          ? "Udhaar needs the customer's 10-digit mobile number."
          : 'Enter all 10 digits, or leave the mobile number empty.',
      );
      return;
    }
    if (payMode === 'upi' && !upiConfirmed) {
      Alert.alert('Confirm UPI', 'Please tap "Confirm UPI Payment Received" first.');
      return;
    }
    if (payMode === 'udhaar' && !custName.trim()) {
      Alert.alert('Customer Name Required', 'Enter Customer Name for Udhaar.');
      return;
    }

    const tendered = cashTendered.trim() === '' ? totals.grandTotal : round2(toNumber(cashTendered) || 0);
    if (payMode === 'cash' && tendered < totals.grandTotal) {
      Alert.alert('Cash Is Short', `Received ${formatINR(tendered)} of ${formatINR(totals.grandTotal)}.`);
      return;
    }
    const changeReturned = Math.max(0, Math.round((tendered - totals.grandTotal) * 100) / 100);
    const payment =
      payMode === 'cash'
        ? {
            mode: 'cash',
            status: 'paid',
            cashAmount: totals.grandTotal,
            cashTendered: tendered,
            changeReturned,
            upiAmount: 0,
          }
        : payMode === 'upi'
          ? { mode: 'upi', status: 'paid', cashAmount: 0, upiAmount: totals.grandTotal }
          : {
              mode: 'udhaar',
              status: 'credit',
              cashAmount: 0,
              upiAmount: 0,
              udhaarAmount: totals.grandTotal,
            };

    saving.current = true;
    let bill;
    try {
      // The shop may have renewed since this phone last asked
      if (planState(shop) === 'ended' && planState(await refreshShop().catch(() => shop)) === 'ended') {
        Alert.alert('Plan Ended', PLAN_NOTICE.ended(shop, isOwner));
        return;
      }
      bill = await createBill({
        items: totals.items,
        customer: { name: custName.trim(), phone: custPhone.trim() },
        payment,
        subtotal: totals.subtotal,
        gstTotal: totals.gstTotal,
        grandTotal: totals.grandTotal,
      });
    } catch (err) {
      Alert.alert('Bill Not Saved', `Nothing was recorded. Please try again. (${err.message})`);
      return;
    } finally {
      saving.current = false;
    }

    setCart([]);
    setCustName('');
    setCustPhone('');
    setCashTendered('');
    setPayMode('cash');
    setSearch('');
    setUpiConfirmed(false);
    setCartOpen(false);
    setCompletedBill(bill);
  }

  const shopUpiId = String(shop?.upiId || '').trim();
  const upiUri = `upi://pay?pa=${encodeURIComponent(shopUpiId)}&pn=${encodeURIComponent(shop?.name || 'SmartDukaan')}&am=${totals.grandTotal.toFixed(2)}&cu=INR`;

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      {/* Search & Scan Header */}
      <View style={styles.header}>
        <View style={styles.searchRow}>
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
          {(user?.role || 'owner') !== 'owner' && (
            <TouchableOpacity
              style={{
                width: 42,
                height: 44,
                borderRadius: 12,
                backgroundColor: '#fef2f2',
                alignItems: 'center',
                justifyContent: 'center',
              }}
              onPress={confirmLogout}
              accessibilityLabel="Sign out"
            >
              <LogOut color="#ef4444" size={18} />
            </TouchableOpacity>
          )}
        </View>

        {planNotice && (
          <Text style={[styles.planNotice, plan === 'ended' && styles.planEnded]}>{planNotice}</Text>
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
                <Text style={styles.stockText}>
                  {item.stock} {item.unit}
                </Text>
              </View>
              <Text numberOfLines={2} style={styles.prodName}>
                {item.name}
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
        title={`${looseModalProd?.emoji || ''} ${looseModalProd?.name || ''}`}
        subtitle={`${formatINR(looseModalProd?.sellingPrice)} per kg • ${looseModalProd?.stock} kg in stock`}
        onClose={() => setLooseModalProd(null)}
        footer={
          <Button
            title={`Add ${formatINR(round2(((toNumber(looseGrams) || 0) / 1000) * (looseModalProd?.sellingPrice || 0)))}`}
            onPress={() => {
              if (addLoose(looseModalProd, looseGrams)) setLooseModalProd(null);
            }}
          />
        }
      >
        <Chips
          options={[100, 250, 500, 1000, 2000].map((g) => ({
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
                    <Text style={{ fontWeight: '700', color: '#0f172a' }}>
                      {item.emoji} {item.name}
                    </Text>
                    <Text style={{ fontSize: 12, color: '#64748b' }}>
                      {quantityText(item)} × {formatINR(item.sellingPrice)}
                    </Text>
                  </View>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                    {!item.isLoose && (
                      <View style={styles.qtyBox}>
                        <TouchableOpacity
                          onPress={() =>
                            setCart((prev) =>
                              prev
                                .map((i) => (i.lineId === item.lineId ? { ...i, qty: i.qty - 1 } : i))
                                .filter((i) => i.qty > 0),
                            )
                          }
                        >
                          <Minus color="#334155" size={14} />
                        </TouchableOpacity>
                        <Text style={{ fontWeight: '700', paddingHorizontal: 8 }}>{item.qty}</Text>
                        <TouchableOpacity
                          onPress={() => {
                            if (!item.isManual) {
                              const prod = products.find(
                                (p) => p.id === item.productId || p._id === item.productId,
                              );
                              const avail = prod ? Number(prod.stock || 0) : Infinity;
                              if (item.qty >= avail) {
                                Alert.alert('Stock Limit', `Only ${avail} ${item.unit || 'pcs'} in stock.`);
                                return;
                              }
                            }
                            setCart((prev) =>
                              prev.map((i) => (i.lineId === item.lineId ? { ...i, qty: i.qty + 1 } : i)),
                            );
                          }}
                        >
                          <Plus color="#0d9488" size={14} />
                        </TouchableOpacity>
                      </View>
                    )}
                    <Text style={{ fontWeight: '800', color: '#0f172a' }}>{formatINR(item.lineTotal)}</Text>
                    <TouchableOpacity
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
              <View style={[styles.segmentRow, { marginTop: 12 }]}>
                {[
                  { id: 'cash', label: 'Cash' },
                  { id: 'upi', label: 'UPI QR' },
                  { id: 'udhaar', label: 'Udhaar' },
                ].map((m) => (
                  <TouchableOpacity
                    key={m.id}
                    onPress={() => {
                      setPayMode(m.id);
                      setUpiConfirmed(false);
                    }}
                    style={[styles.segmentBtn, payMode === m.id && styles.segmentBtnActive]}
                  >
                    <Text style={[styles.segmentText, payMode === m.id && { color: '#0f766e' }]}>
                      {m.label}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              {payMode === 'cash' && (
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

              {payMode === 'upi' && (
                <View style={[styles.payBox, { alignItems: 'center' }]}>
                  {shopUpiId ? (
                    <>
                      <QRCode value={upiUri} size={140} />
                      <Text style={{ fontSize: 12, color: '#475569', marginTop: 8 }}>
                        UPI: {shopUpiId} • {formatINR(totals.grandTotal)}
                      </Text>
                    </>
                  ) : (
                    <Text style={{ fontSize: 12, color: '#475569', textAlign: 'center' }}>
                      No UPI ID is saved for this shop, so no QR can be shown. The owner can add it in the web
                      app under Shop Settings. If the customer paid on your own QR stand, confirm below.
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
                      {upiConfirmed ? '✓ Payment Verified' : 'Tap to Confirm UPI Payment Received'}
                    </Text>
                  </TouchableOpacity>
                </View>
              )}
            </ScrollView>

            <View style={{ padding: 16, borderTopWidth: 1, borderColor: '#e2e8f0' }}>
              <Button
                title={`Complete Bill • ${formatINR(totals.grandTotal)}`}
                icon={CheckCircle2}
                disabled={totals.items.length === 0}
                onPress={handleCheckout}
              />
            </View>
          </KeyboardAvoidingView>
        </SafeAreaView>
      </Modal>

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
