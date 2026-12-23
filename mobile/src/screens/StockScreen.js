import React, { useCallback, useState } from 'react';
import {
  View,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  KeyboardAvoidingView,
  Keyboard,
  ActivityIndicator,
} from 'react-native';
import Text from '../components/Text';
import Sheet from '../components/Sheet';
import TextInput from '../components/TextInput';
import { Button, Field } from '../components/ui';
import { SafeAreaView } from 'react-native-safe-area-context';
import { MenuButton } from '../components/AppMenu';
import { useFocusEffect } from '@react-navigation/native';
import { Boxes, Plus, Truck, History, RefreshCw } from 'lucide-react-native';
import { useAppStore } from '../store/useAppStore';
import { mobileApi } from '../services/api';
import { Alert } from '../utils/dialogs';
import { formatDateTime, toNumber } from '../utils/formatters';
import { isLow as isLowStock } from '../utils/products';
import { useOneTap } from '../utils/useOneTap';

const ADJUST_TYPES = [
  { id: 'purchase', label: 'Bought (+)' },
  { id: 'adjustment', label: 'Found extra (+)' },
  { id: 'damaged', label: 'Damaged (-)' },
  { id: 'expired', label: 'Expired (-)' },
];
const TYPE_NAMES = {
  purchase: 'Bought',
  adjustment: 'Corrected',
  damaged: 'Damaged',
  damage: 'Damaged',
  expired: 'Expired',
  return: 'Returned',
};

export default function StockScreen() {
  const products = useAppStore((s) => s.products);
  const adjustStock = useAppStore((s) => s.adjustStock);
  const addSupplier = useAppStore((s) => s.addSupplier);

  const [tab, setTab] = useState('adjust'); // 'adjust' | 'suppliers' | 'history'
  const [suppliers, setSuppliers] = useState([]);
  const [movements, setMovements] = useState([]);
  const [loading, setLoading] = useState(false);
  const [offline, setOffline] = useState(false);

  // Stock adjustment form
  const [prodSearch, setProdSearch] = useState('');
  const [selectedProdId, setSelectedProdId] = useState('');
  const [adjType, setAdjType] = useState('purchase');
  const [qty, setQty] = useState('');
  const [batchNo, setBatchNo] = useState('');
  const [expiryDate, setExpiryDate] = useState('');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Add supplier modal
  const [supOpen, setSupOpen] = useState(false);
  const [supName, setSupName] = useState('');
  const [supPhone, setSupPhone] = useState('');
  const [supGstin, setSupGstin] = useState('');

  const loadInventory = useCallback(async () => {
    setLoading(true);
    try {
      const [supRes, movRes] = await Promise.all([mobileApi.listSuppliers(), mobileApi.listMovements()]);
      setSuppliers(supRes.data?.suppliers || []);
      setMovements(movRes.data?.movements || []);
      setOffline(false);
    } catch {
      setOffline(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadInventory();
    }, [loadInventory]),
  );

  // A product added on this phone gets its server id later, so either id may match
  const selected = selectedProdId
    ? products.find((p) => p._id === selectedProdId || p.id === selectedProdId)
    : undefined;
  const query = selected ? '' : prodSearch.trim().toLowerCase();
  const matches = products.filter(
    (p) =>
      p !== selected &&
      (!query ||
        [p.name, p.barcode, p.sku].some((text) =>
          String(text || '')
            .toLowerCase()
            .includes(query),
        )),
  );
  const choices = (selected ? [selected, ...matches] : matches).slice(0, 40);

  function chooseProduct(p) {
    setSelectedProdId(p._id || p.id);
    setProdSearch(p.name || '');
    Keyboard.dismiss();
  }

  // Typing starts a new search, so stock can never be saved to the product chosen before
  function searchProduct(text) {
    setProdSearch(text);
    setSelectedProdId('');
  }

  const handleAdjustStock = useOneTap(async () => {
    const numQty = toNumber(qty);
    if (!selected) {
      Alert.alert('Choose a Product', 'Tap the product whose stock you want to change.');
      return;
    }
    if (!(numQty > 0)) {
      Alert.alert('Enter Quantity', 'The quantity must be more than 0.');
      return;
    }
    if ((adjType === 'damaged' || adjType === 'expired') && numQty > Number(selected.stock || 0)) {
      Alert.alert(
        'Check the Quantity',
        `Only ${selected.stock ?? 0} ${selected.unit || ''} of ${selected.name} in stock.`,
      );
      return;
    }
    const expiry = expiryDate.trim();
    if (expiry && (!/^\d{4}-\d{2}-\d{2}$/.test(expiry) || Number.isNaN(Date.parse(expiry)))) {
      Alert.alert('Check Expiry Date', 'Write it like 2026-12-31.');
      return;
    }
    setSubmitting(true);
    try {
      const accepted = await adjustStock({
        productId: selected._id || selected.id,
        type: adjType,
        quantity: numQty,
        batchNo: batchNo.trim(),
        expiryDate: expiry,
        note: note.trim(),
      });
      setQty('');
      setBatchNo('');
      setExpiryDate('');
      setNote('');
      if (accepted) Alert.alert('Updated', 'Stock updated.');
      loadInventory();
    } catch (err) {
      Alert.alert('Error', err.message);
    } finally {
      setSubmitting(false);
    }
  });

  const handleAddSupplier = useOneTap(async () => {
    if (!supName.trim()) {
      Alert.alert('Required', 'Enter supplier name.');
      return;
    }
    const supplier = {
      name: supName.trim(),
      phone: supPhone.trim(),
      gstin: supGstin.trim().toUpperCase(),
    };
    setSupName('');
    setSupPhone('');
    setSupGstin('');
    setSupOpen(false);
    try {
      await addSupplier(supplier);
    } catch (err) {
      Alert.alert('Supplier Not Saved', err.message);
    }
    await loadInventory();
  });

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.header}>
        <MenuButton />
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>Stock & Suppliers</Text>
          <Text style={styles.sub}>Add new stock, or remove damaged and expired</Text>
        </View>
        <TouchableOpacity onPress={loadInventory} style={styles.refreshBtn}>
          <RefreshCw color="#0d9488" size={18} />
        </TouchableOpacity>
      </View>

      {/* Tabs */}
      <View style={styles.tabRow}>
        <TouchableOpacity
          onPress={() => setTab('adjust')}
          style={[styles.tabBtn, tab === 'adjust' && styles.tabBtnActive]}
        >
          <Boxes color={tab === 'adjust' ? '#fff' : '#475569'} size={15} />
          <Text style={[styles.tabText, tab === 'adjust' && styles.tabTextActive]}>Change Stock</Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={() => setTab('suppliers')}
          style={[styles.tabBtn, tab === 'suppliers' && styles.tabBtnActive]}
        >
          <Truck color={tab === 'suppliers' ? '#fff' : '#475569'} size={15} />
          <Text style={[styles.tabText, tab === 'suppliers' && styles.tabTextActive]}>
            Suppliers ({suppliers.length})
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={() => setTab('history')}
          style={[styles.tabBtn, tab === 'history' && styles.tabBtnActive]}
        >
          <History color={tab === 'history' ? '#fff' : '#475569'} size={15} />
          <Text style={[styles.tabText, tab === 'history' && styles.tabTextActive]}>History</Text>
        </TouchableOpacity>
      </View>

      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
          {offline && tab !== 'adjust' && (
            <Text style={styles.offline}>
              This list needs internet. Suppliers and stock you add are saved on this phone and upload by
              themselves.
            </Text>
          )}
          {tab === 'adjust' && (
            <View style={styles.card}>
              <Text style={styles.label}>Select Product ({products.length})</Text>
              <TextInput
                value={prodSearch}
                onChangeText={searchProduct}
                selectTextOnFocus
                placeholder="Search product by name or barcode..."
                style={styles.input}
              />
              {products.length > 0 && choices.length === 0 && (
                <Text style={styles.listSub}>No product found.</Text>
              )}
              <ScrollView
                horizontal
                keyboardShouldPersistTaps="handled"
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{ gap: 8 }}
              >
                {choices.map((p) => {
                  const pid = p._id || p.id;
                  const active = p === selected;
                  const isLow = isLowStock(p);
                  return (
                    <TouchableOpacity
                      key={p.id || pid}
                      onPress={() => chooseProduct(p)}
                      style={[
                        styles.prodChip,
                        isLow && !active && { borderColor: '#f59e0b', backgroundColor: '#fffbeb' },
                        active && styles.prodChipActive,
                      ]}
                    >
                      <Text
                        style={[
                          styles.prodChipText,
                          isLow && !active && { color: '#b45309' },
                          active && { color: '#fff' },
                        ]}
                      >
                        {p.emoji || '📦'} {p.name} ({p.stock ?? 0})
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>

              {selected && (
                <Text style={styles.selected}>
                  Selected: {selected.name} • Stock now: {selected.stock ?? 0} {selected.unit || ''}
                </Text>
              )}

              <Text style={styles.label}>What happened</Text>
              <View style={styles.typeGrid}>
                {ADJUST_TYPES.map((t) => (
                  <TouchableOpacity
                    key={t.id}
                    onPress={() => setAdjType(t.id)}
                    style={[styles.typePill, adjType === t.id && styles.typePillActive]}
                  >
                    <Text style={[styles.typeText, adjType === t.id && { color: '#fff' }]}>{t.label}</Text>
                  </TouchableOpacity>
                ))}
              </View>

              <TextInput
                value={qty}
                onChangeText={setQty}
                keyboardType="numeric"
                placeholder="Quantity (e.g. 20) *"
                style={styles.input}
              />
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <TextInput
                  value={batchNo}
                  onChangeText={setBatchNo}
                  placeholder="Batch No (opt.)"
                  style={[styles.input, { flex: 1, minWidth: 0 }]}
                />
                <TextInput
                  value={expiryDate}
                  onChangeText={setExpiryDate}
                  placeholder="Expiry YYYY-MM-DD"
                  style={[styles.input, { flex: 1, minWidth: 0 }]}
                />
              </View>
              <TextInput
                value={note}
                onChangeText={setNote}
                placeholder="Note (e.g. supplier bill number)"
                style={styles.input}
              />
              <TouchableOpacity disabled={submitting} onPress={handleAdjustStock} style={styles.primaryBtn}>
                {submitting ? (
                  <ActivityIndicator color="#fff" />
                ) : (
                  <Text style={styles.primaryBtnText}>Save Stock</Text>
                )}
              </TouchableOpacity>
            </View>
          )}

          {tab === 'suppliers' && (
            <View style={{ gap: 10 }}>
              <TouchableOpacity onPress={() => setSupOpen(true)} style={styles.addSupBtn}>
                <Plus color="#fff" size={16} />
                <Text style={{ color: '#fff', fontWeight: '800', fontSize: 13 }}>Add Supplier</Text>
              </TouchableOpacity>
              {suppliers.length === 0
                ? !offline && <Text style={styles.empty}>No suppliers added yet.</Text>
                : suppliers.map((s) => (
                    <View key={s._id} style={styles.listCard}>
                      <Text style={styles.listTitle}>{s.name}</Text>
                      <Text style={styles.listSub}>
                        {s.phone || 'No phone'} {s.gstin ? `• GSTIN: ${s.gstin}` : ''}
                      </Text>
                    </View>
                  ))}
            </View>
          )}

          {tab === 'history' && (
            <View style={{ gap: 10 }}>
              {loading && movements.length === 0 ? (
                <ActivityIndicator color="#0d9488" />
              ) : movements.length === 0 ? (
                !offline && <Text style={styles.empty}>No stock changes yet.</Text>
              ) : (
                movements.slice(0, 40).map((m) => {
                  const change = Number(m.quantityDelta || 0);
                  return (
                    <View key={m._id} style={styles.listCard}>
                      <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 10 }}>
                        <Text style={[styles.listTitle, { flex: 1 }]}>{m.productName || 'Product'}</Text>
                        <Text style={{ fontWeight: '800', color: change < 0 ? '#dc2626' : '#047857' }}>
                          {change > 0 ? '+' : ''}
                          {change}
                        </Text>
                      </View>
                      <Text style={styles.listSub}>
                        {TYPE_NAMES[m.type] || m.type} • {formatDateTime(m.createdAt)}
                      </Text>
                      {m.note ? <Text style={styles.listSub}>{m.note}</Text> : null}
                    </View>
                  );
                })
              )}
            </View>
          )}
        </ScrollView>
      </KeyboardAvoidingView>

      <Sheet
        visible={supOpen}
        title="Add Supplier"
        onClose={() => setSupOpen(false)}
        footer={<Button title="Save Supplier" onPress={handleAddSupplier} />}
      >
        <Field
          label="Supplier name *"
          value={supName}
          onChangeText={setSupName}
          placeholder="Supplier Name *"
        />
        <Field
          label="Mobile number"
          value={supPhone}
          onChangeText={setSupPhone}
          keyboardType="phone-pad"
          placeholder="Mobile Number"
        />
        <Field
          label="GSTIN"
          value={supGstin}
          onChangeText={setSupGstin}
          autoCapitalize="characters"
          placeholder="GSTIN (Optional)"
        />
      </Sheet>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#f8fafc' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14 },
  title: { fontSize: 19, fontWeight: '800', color: '#0f172a' },
  sub: { fontSize: 11, color: '#64748b', marginTop: 2 },
  refreshBtn: { padding: 8, borderRadius: 10, backgroundColor: '#f0fdfa' },
  tabRow: { flexDirection: 'row', gap: 8, paddingHorizontal: 14, paddingBottom: 10 },
  tabBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 9,
    borderRadius: 11,
    backgroundColor: '#e2e8f0',
  },
  tabBtnActive: { backgroundColor: '#0d9488' },
  tabText: { fontSize: 11, fontWeight: '700', color: '#475569' },
  tabTextActive: { color: '#fff' },
  container: { padding: 14, gap: 12, paddingBottom: 30 },
  card: {
    backgroundColor: '#fff',
    borderRadius: 18,
    padding: 14,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    gap: 10,
  },
  label: { fontSize: 12, fontWeight: '700', color: '#475569' },
  selected: { fontSize: 13, fontWeight: '700', color: '#0d9488' },
  prodChip: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10, backgroundColor: '#f1f5f9' },
  prodChipActive: { backgroundColor: '#0d9488' },
  prodChipText: { fontSize: 12, fontWeight: '700', color: '#0f172a' },
  typeGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  typePill: {
    width: '48%',
    paddingVertical: 10,
    borderRadius: 11,
    backgroundColor: '#f1f5f9',
    alignItems: 'center',
  },
  typePillActive: { backgroundColor: '#0d9488' },
  typeText: { fontSize: 12, fontWeight: '700', color: '#475569' },
  input: {
    height: 44,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    backgroundColor: '#f8fafc',
    paddingHorizontal: 12,
    fontSize: 14,
  },
  primaryBtn: { backgroundColor: '#0d9488', borderRadius: 13, paddingVertical: 13, alignItems: 'center' },
  primaryBtnText: { color: '#fff', fontWeight: '800', fontSize: 14 },
  addSupBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#0d9488',
    borderRadius: 12,
    paddingVertical: 11,
  },
  listCard: {
    backgroundColor: '#fff',
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    gap: 4,
  },
  listTitle: { fontSize: 14, fontWeight: '800', color: '#0f172a' },
  listSub: { fontSize: 12, color: '#64748b' },
  offline: { color: '#92400e', backgroundColor: '#fef3c7', borderRadius: 12, padding: 12, fontSize: 13 },
  empty: { textAlign: 'center', color: '#94a3b8', paddingVertical: 20 },
});
