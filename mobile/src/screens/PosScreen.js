import React, { useMemo, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  FlatList,
  ScrollView,
  Modal,
  Image,
  StyleSheet,
  Linking,
  Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { CameraView, useCameraPermissions } from 'expo-camera';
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
import { useAppStore } from '../store/useAppStore';
import { PRODUCT_CATEGORIES } from '../utils/demoData';
import { buildWhatsAppBillUrl, formatINR } from '../utils/formatters';

export default function PosScreen() {
  const products = useAppStore((s) => s.products);
  const shop = useAppStore((s) => s.shop);
  const user = useAppStore((s) => s.user);
  const logout = useAppStore((s) => s.logout);
  const customers = useAppStore((s) => s.customers);
  const createBill = useAppStore((s) => s.createBill);
  const findProductByBarcode = useAppStore((s) => s.findProductByBarcode);
  const [permission, requestPermission] = useCameraPermissions();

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

  const manualRelated = useMemo(() => {
    const q = manualName.trim().toLowerCase();
    if (!q) return [];
    return products
      .filter((p) => p.name.toLowerCase().includes(q) || p.barcode?.includes(q))
      .slice(0, 3);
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

  function addLoose(p, grams) {
    const availKg = Number(p.stock || 0);
    const g = Math.max(10, Number(grams) || 500);
    const existing = cart.find((i) => i.productId === p.id && i.isLoose);
    const nextGrams = (existing ? existing.weightGrams : 0) + g;
    if (availKg <= 0 || nextGrams / 1000 > availKg) {
      Alert.alert('Stock Limit', `Only ${availKg} kg of ${p.name} available in stock.`);
      return;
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

  async function openScanner() {
    if (!permission?.granted) {
      await requestPermission();
    }
    setScannerOpen(true);
  }

  async function handleBarcodeScanned({ data }) {
    setScannerOpen(false);
    const match =
      (await findProductByBarcode(data)) ||
      products.find((p) => p.barcode === data || p.sku === data);
    if (!match) {
      Alert.alert('Not Found', `No product found for barcode: ${data}`);
      return;
    }
    handleProductPress(match);
  }

  function handleAddManual() {
    if (!manualName.trim() || !manualPrice || Number(manualPrice) <= 0) return;
    const isLoose = manualType === 'loose';
    const grams = isLoose
      ? manualUnit === 'kg'
        ? (Number(manualWeight) || 0) * 1000
        : Number(manualWeight) || 0
      : 0;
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
        sellingPrice: Number(manualPrice),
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
    if (totals.items.length === 0) return;
    if (custPhone.replace(/\D/g, '').length < 10) {
      Alert.alert('Mobile Required', 'Please enter a valid 10-digit Customer Mobile Number.');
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

    const tendered = Number(cashTendered) || totals.grandTotal;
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

    const bill = await createBill({
      items: totals.items,
      customer: { name: custName.trim(), phone: custPhone.trim() },
      payment,
      subtotal: totals.subtotal,
      gstTotal: totals.gstTotal,
      grandTotal: totals.grandTotal,
    });

    setCart([]);
    setCustName('');
    setCustPhone('');
    setUpiConfirmed(false);
    setCartOpen(false);
    setCompletedBill(bill);
  }

  const upiUri = `upi://pay?pa=${encodeURIComponent(
    shop?.upiId || 'smartdukaan@upi'
  )}&pn=${encodeURIComponent(shop?.name || 'SmartDukaan')}&am=${totals.grandTotal}&cu=INR`;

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
          <TouchableOpacity style={styles.scanBtn} onPress={openScanner}>
            <ScanBarcode color="#ffffff" size={20} />
          </TouchableOpacity>
          <TouchableOpacity style={styles.manualBtn} onPress={() => setManualOpen(true)}>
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
              onPress={logout}
            >
              <LogOut color="#ef4444" size={18} />
            </TouchableOpacity>
          )}
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.catScroll}>
          {PRODUCT_CATEGORIES.map((c) => (
            <TouchableOpacity
              key={c.id}
              onPress={() => setCategory(c.id)}
              style={[styles.catPill, category === c.id && styles.catPillActive]}
            >
              <Text style={[styles.catText, category === c.id && styles.catTextActive]}>
                {c.label}
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      </View>

      {/* Product Grid */}
      <FlatList
        data={filteredProducts}
        keyExtractor={(item) => item.id}
        numColumns={2}
        contentContainerStyle={styles.grid}
        columnWrapperStyle={{ gap: 10 }}
        renderItem={({ item }) => {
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
                    {inCart.isLoose ? `${inCart.weightGrams}g` : `${inCart.qty} in cart`}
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
            setCashTendered(String(totals.grandTotal));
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

      {/* Barcode Scanner Modal */}
      <Modal visible={scannerOpen} animationType="slide">
        <SafeAreaView style={{ flex: 1, backgroundColor: '#000' }}>
          <View style={styles.scannerHeader}>
            <Text style={{ color: '#fff', fontSize: 16, fontWeight: '700' }}>
              Scan Product Barcode
            </Text>
            <TouchableOpacity onPress={() => setScannerOpen(false)}>
              <X color="#fff" size={24} />
            </TouchableOpacity>
          </View>
          {permission?.granted ? (
            <CameraView
              style={{ flex: 1 }}
              barcodeScannerSettings={{ barcodeTypes: ['ean13', 'ean8', 'upc_a', 'code128', 'qr'] }}
              onBarcodeScanned={handleBarcodeScanned}
            />
          ) : (
            <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', padding: 20 }}>
              <Text style={{ color: '#fff', textAlign: 'center', marginBottom: 12 }}>
                Camera permission is required to scan barcodes.
              </Text>
              <TouchableOpacity style={styles.primaryBtn} onPress={requestPermission}>
                <Text style={styles.primaryBtnText}>Grant Camera Permission</Text>
              </TouchableOpacity>
            </View>
          )}
        </SafeAreaView>
      </Modal>

      {/* Loose Weight Modal */}
      <Modal visible={Boolean(looseModalProd)} transparent animationType="slide">
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>
                {looseModalProd?.emoji} {looseModalProd?.name}
              </Text>
              <TouchableOpacity onPress={() => setLooseModalProd(null)}>
                <X color="#64748b" size={22} />
              </TouchableOpacity>
            </View>
            <Text style={styles.modalSub}>
              Rate: {formatINR(looseModalProd?.sellingPrice)} / kg
            </Text>
            <View style={styles.chipRow}>
              {[100, 250, 500, 1000, 2000].map((g) => (
                <TouchableOpacity
                  key={g}
                  onPress={() => setLooseGrams(String(g))}
                  style={[styles.weightChip, Number(looseGrams) === g && styles.weightChipActive]}
                >
                  <Text
                    style={[
                      styles.weightChipText,
                      Number(looseGrams) === g && { color: '#fff' },
                    ]}
                  >
                    {g >= 1000 ? `${g / 1000}kg` : `${g}g`}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
            <TextInput
              value={looseGrams}
              onChangeText={setLooseGrams}
              keyboardType="numeric"
              placeholder="Grams"
              style={styles.input}
            />
            <TouchableOpacity
              style={styles.primaryBtn}
              onPress={() => {
                addLoose(looseModalProd, looseGrams);
                setLooseModalProd(null);
              }}
            >
              <Text style={styles.primaryBtnText}>
                Add {formatINR(((Number(looseGrams) || 0) / 1000) * (looseModalProd?.sellingPrice || 0))}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Quick Manual Item Modal */}
      <Modal visible={manualOpen} transparent animationType="slide">
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Quick Manual Item</Text>
              <TouchableOpacity onPress={() => setManualOpen(false)}>
                <X color="#64748b" size={22} />
              </TouchableOpacity>
            </View>
            <View style={styles.segmentRow}>
              {['packed', 'loose'].map((t) => (
                <TouchableOpacity
                  key={t}
                  onPress={() => setManualType(t)}
                  style={[styles.segmentBtn, manualType === t && styles.segmentBtnActive]}
                >
                  <Text style={[styles.segmentText, manualType === t && { color: '#0f766e' }]}>
                    {t === 'packed' ? 'Packed / Qty' : 'Loose (g / kg)'}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
            <TextInput
              value={manualName}
              onChangeText={setManualName}
              placeholder="Item Name (e.g. Tata Tea Gold)"
              style={styles.input}
            />
            {manualRelated.length > 0 && (
              <View style={styles.suggestBox}>
                {manualRelated.map((p) => (
                  <TouchableOpacity
                    key={p.id}
                    onPress={() => {
                      setManualOpen(false);
                      handleProductPress(p);
                      setManualName('');
                    }}
                    style={styles.suggestRow}
                  >
                    <Text style={{ fontSize: 12, fontWeight: '700', color: '#0f172a' }}>
                      {p.emoji} {p.name}
                    </Text>
                    <Text style={{ fontSize: 12, fontWeight: '700', color: '#0d9488' }}>
                      + {formatINR(p.sellingPrice)}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            )}
            <TextInput
              value={manualPrice}
              onChangeText={setManualPrice}
              keyboardType="numeric"
              placeholder={manualType === 'loose' ? 'Rate per kg (₹)' : 'Price (₹)'}
              style={styles.input}
            />
            {manualType === 'loose' && (
              <View style={{ flexDirection: 'row', gap: 8, marginBottom: 12 }}>
                <TextInput
                  value={manualWeight}
                  onChangeText={setManualWeight}
                  keyboardType="numeric"
                  placeholder="Weight"
                  style={[styles.input, { flex: 1, marginBottom: 0 }]}
                />
                {['g', 'kg'].map((u) => (
                  <TouchableOpacity
                    key={u}
                    onPress={() => setManualUnit(u)}
                    style={[styles.weightChip, manualUnit === u && styles.weightChipActive]}
                  >
                    <Text style={{ fontWeight: '700', color: manualUnit === u ? '#fff' : '#334155' }}>
                      {u}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            )}
            <TouchableOpacity style={styles.primaryBtn} onPress={handleAddManual}>
              <Text style={styles.primaryBtnText}>Add to Bill</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Cart & Checkout Modal */}
      <Modal visible={cartOpen} animationType="slide">
        <SafeAreaView style={styles.safe}>
          <View style={styles.modalHeaderPad}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <ShoppingBag color="#0d9488" size={20} />
              <Text style={styles.modalTitle}>Current Bill ({formatINR(totals.grandTotal)})</Text>
            </View>
            <TouchableOpacity onPress={() => setCartOpen(false)}>
              <X color="#64748b" size={24} />
            </TouchableOpacity>
          </View>

          <ScrollView style={{ flex: 1, paddingHorizontal: 16 }}>
            {totals.items.map((item) => (
              <View key={item.lineId} style={styles.cartRow}>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontWeight: '700', color: '#0f172a' }}>
                    {item.emoji} {item.name}
                  </Text>
                  <Text style={{ fontSize: 12, color: '#64748b' }}>
                    {item.isLoose ? `${item.weightGrams}g` : `${item.qty} ${item.unit}`} ×{' '}
                    {formatINR(item.sellingPrice)}
                  </Text>
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                  {!item.isLoose && (
                    <View style={styles.qtyBox}>
                      <TouchableOpacity
                        onPress={() =>
                          setCart((prev) =>
                            prev
                              .map((i) =>
                                i.lineId === item.lineId ? { ...i, qty: i.qty - 1 } : i
                              )
                              .filter((i) => i.qty > 0)
                          )
                        }
                      >
                        <Minus color="#334155" size={14} />
                      </TouchableOpacity>
                      <Text style={{ fontWeight: '700', paddingHorizontal: 8 }}>{item.qty}</Text>
                      <TouchableOpacity
                        onPress={() => {
                          if (!item.isManual) {
                            const prod = products.find((p) => p.id === item.productId || p._id === item.productId);
                            const avail = prod ? Number(prod.stock || 0) : Infinity;
                            if (item.qty >= avail) {
                              Alert.alert('Stock Limit', `Only ${avail} ${item.unit || 'pcs'} in stock.`);
                              return;
                            }
                          }
                          setCart((prev) =>
                            prev.map((i) =>
                              i.lineId === item.lineId ? { ...i, qty: i.qty + 1 } : i
                            )
                          );
                        }}
                      >
                        <Plus color="#0d9488" size={14} />
                      </TouchableOpacity>
                    </View>
                  )}
                  <Text style={{ fontWeight: '800', color: '#0f172a' }}>
                    {formatINR(item.lineTotal)}
                  </Text>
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
              <Text style={{ fontSize: 13, fontWeight: '700', color: '#0f172a' }}>
                🛍️ Add Carry Bag
              </Text>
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
                    <Text style={{ fontSize: 12, fontWeight: '800', color: '#0f766e' }}>
                      + ₹{bagPrice}
                    </Text>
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
                placeholder="Customer Mobile (10-digit) *"
                style={styles.input}
              />
            </View>

            {/* Payment Mode */}
            <View style={styles.segmentRow}>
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
                  style={styles.input}
                />
                <Text style={{ fontSize: 13, fontWeight: '700', color: '#059669' }}>
                  Change to Return:{' '}
                  {formatINR(Math.max(0, (Number(cashTendered) || 0) - totals.grandTotal))}
                </Text>
              </View>
            )}

            {payMode === 'upi' && (
              <View style={[styles.payBox, { alignItems: 'center' }]}>
                <QRCode value={upiUri} size={140} />
                <Text style={{ fontSize: 12, color: '#475569', marginTop: 8 }}>
                  UPI: {shop?.upiId} • {formatINR(totals.grandTotal)}
                </Text>
                <TouchableOpacity
                  onPress={() => setUpiConfirmed((v) => !v)}
                  style={[
                    styles.upiConfirmBtn,
                    upiConfirmed && { backgroundColor: '#d1fae5', borderColor: '#10b981' },
                  ]}
                >
                  <Text style={{ fontWeight: '700', fontSize: 12, color: upiConfirmed ? '#047857' : '#92400e' }}>
                    {upiConfirmed ? '✓ Payment Verified' : 'Tap to Confirm UPI Payment Received'}
                  </Text>
                </TouchableOpacity>
              </View>
            )}

            {payMode === 'udhaar' && customers.length > 0 && (
              <View style={styles.payBox}>
                <Text style={{ fontSize: 11, fontWeight: '700', color: '#92400e', marginBottom: 6 }}>
                  Quick Pick Customer:
                </Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                  {customers.slice(0, 4).map((c) => (
                    <TouchableOpacity
                      key={c.id}
                      onPress={() => {
                        setCustName(c.name);
                        setCustPhone(c.phone);
                      }}
                      style={styles.weightChip}
                    >
                      <Text style={{ fontSize: 11, fontWeight: '700' }}>{c.name}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>
            )}
          </ScrollView>

          <View style={{ padding: 16, borderTopWidth: 1, borderColor: '#e2e8f0' }}>
            <TouchableOpacity style={styles.primaryBtn} onPress={handleCheckout}>
              <CheckCircle2 color="#fff" size={18} />
              <Text style={styles.primaryBtnText}>
                Complete Bill • {formatINR(totals.grandTotal)}
              </Text>
            </TouchableOpacity>
          </View>
        </SafeAreaView>
      </Modal>

      {/* Completed Bill Modal */}
      <Modal visible={Boolean(completedBill)} transparent animationType="fade">
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={[styles.modalTitle, { color: '#059669', marginBottom: 4 }]}>
              ✓ Bill Saved!
            </Text>
            <Text style={styles.modalSub}>
              {completedBill?.invoiceNumber} • {formatINR(completedBill?.grandTotal)}
            </Text>
            <TouchableOpacity
              style={[styles.primaryBtn, { backgroundColor: '#16a34a', marginTop: 12 }]}
              onPress={() => Linking.openURL(buildWhatsAppBillUrl(completedBill, shop))}
            >
              <MessageCircle color="#fff" size={18} />
              <Text style={styles.primaryBtnText}>
                {completedBill?.customer?.phone
                  ? `Send Bill to ${completedBill.customer.phone} (WhatsApp)`
                  : 'Share on WhatsApp'}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.primaryBtn, { marginTop: 8 }]}
              onPress={() => setCompletedBill(null)}
            >
              <Text style={styles.primaryBtnText}>New Bill</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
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
  stockText: { fontSize: 10, fontWeight: '700', color: '#64748b', backgroundColor: '#f1f5f9', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6 },
  prodName: { fontSize: 13, fontWeight: '700', color: '#0f172a', minHeight: 34 },
  prodBottom: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 8 },
  prodPrice: { fontSize: 15, fontWeight: '800', color: '#0d9488' },
  plusCircle: { width: 28, height: 28, borderRadius: 10, backgroundColor: '#f0fdfa', alignItems: 'center', justifyContent: 'center' },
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
  scannerHeader: { flexDirection: 'row', justifyContent: 'space-between', padding: 16, alignItems: 'center' },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(15,23,42,0.6)', justifyContent: 'flex-end' },
  modalCard: { backgroundColor: '#fff', borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20 },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 },
  modalHeaderPad: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 16, borderBottomWidth: 1, borderColor: '#e2e8f0' },
  modalTitle: { fontSize: 17, fontWeight: '800', color: '#0f172a' },
  modalSub: { fontSize: 13, color: '#64748b', marginBottom: 12 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 },
  weightChip: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10, backgroundColor: '#f1f5f9', borderWidth: 1, borderColor: '#e2e8f0' },
  weightChipActive: { backgroundColor: '#0d9488', borderColor: '#0d9488' },
  weightChipText: { fontSize: 12, fontWeight: '700', color: '#334155' },
  input: { backgroundColor: '#f8fafc', borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14, marginBottom: 12 },
  primaryBtn: { backgroundColor: '#0d9488', borderRadius: 14, paddingVertical: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  primaryBtnText: { color: '#fff', fontSize: 15, fontWeight: '700' },
  segmentRow: { flexDirection: 'row', backgroundColor: '#f1f5f9', borderRadius: 12, padding: 4, marginBottom: 12, gap: 4 },
  segmentBtn: { flex: 1, paddingVertical: 8, borderRadius: 10, alignItems: 'center' },
  segmentBtnActive: { backgroundColor: '#fff' },
  segmentText: { fontSize: 12, fontWeight: '700', color: '#64748b' },
  suggestBox: { backgroundColor: '#f0fdfa', borderRadius: 12, padding: 8, marginBottom: 10, gap: 6 },
  suggestRow: { flexDirection: 'row', justifyContent: 'space-between', backgroundColor: '#fff', padding: 8, borderRadius: 8 },
  cartRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12, borderBottomWidth: 1, borderColor: '#f1f5f9' },
  qtyBox: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 10, paddingHorizontal: 6, paddingVertical: 4 },
  payBox: { backgroundColor: '#f8fafc', borderRadius: 16, padding: 14, marginBottom: 16 },
  label: { fontSize: 12, fontWeight: '600', color: '#475569', marginBottom: 6 },
  upiConfirmBtn: { marginTop: 12, paddingVertical: 10, paddingHorizontal: 16, borderRadius: 12, borderWidth: 1, borderColor: '#f59e0b', backgroundColor: '#fef3c7' },
});
