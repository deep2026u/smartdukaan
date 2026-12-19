import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  Modal,
  StyleSheet,
  Alert,
  ActivityIndicator,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Boxes, Plus, Truck, History, X, RefreshCw } from 'lucide-react-native';
import { useAppStore } from '../store/useAppStore';
import { mobileApi } from '../services/api';

const ADJUST_TYPES = [
  { id: 'purchase', label: 'Purchase (+)' },
  { id: 'adjustment', label: 'Adjust (+)' },
  { id: 'damage', label: 'Damaged (-)' },
  { id: 'expired', label: 'Expired (-)' },
];

export default function StockScreen() {
  const products = useAppStore((s) => s.products);
  const pullLatestFromCloud = useAppStore((s) => s.pullLatestFromCloud);

  const [tab, setTab] = useState('adjust'); // 'adjust' | 'suppliers' | 'history'
  const [suppliers, setSuppliers] = useState([]);
  const [movements, setMovements] = useState([]);
  const [loading, setLoading] = useState(false);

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

  async function loadInventory() {
    setLoading(true);
    try {
      const [supRes, movRes] = await Promise.all([
        mobileApi.listSuppliers(),
        mobileApi.listMovements(),
      ]);
      setSuppliers(supRes.data?.suppliers || []);
      setMovements(movRes.data?.movements || []);
    } catch {
      // ignore offline
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadInventory();
  }, []);

  useEffect(() => {
    if (!selectedProdId && products.length > 0) {
      setSelectedProdId(products[0]._id || products[0].id);
    }
  }, [products, selectedProdId]);

  async function handleAdjustStock() {
    const numQty = Number(qty);
    if (!selectedProdId || !numQty || numQty <= 0) {
      Alert.alert('Missing Details', 'Select a product and enter quantity > 0.');
      return;
    }
    setSubmitting(true);
    try {
      await mobileApi.adjustStock({
        productId: selectedProdId,
        type: adjType,
        qtyChange: numQty,
        batchNumber: batchNo.trim(),
        expiryDate: expiryDate.trim() || undefined,
        note: note.trim(),
      });
      await pullLatestFromCloud().catch(() => {});
      await loadInventory();
      setQty('');
      setBatchNo('');
      setExpiryDate('');
      setNote('');
      Alert.alert('Updated', 'Stock movement saved to MongoDB!');
    } catch (err) {
      Alert.alert('Error', err?.response?.data?.message || 'Sign in online to sync stock adjustments.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleAddSupplier() {
    if (!supName.trim()) {
      Alert.alert('Required', 'Enter supplier name.');
      return;
    }
    try {
      await mobileApi.createSupplier({
        name: supName.trim(),
        phone: supPhone.trim(),
        gstin: supGstin.trim().toUpperCase(),
      });
      setSupName('');
      setSupPhone('');
      setSupGstin('');
      setSupOpen(false);
      await loadInventory();
    } catch (err) {
      Alert.alert('Error', err?.response?.data?.message || 'Could not add supplier.');
    }
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.header}>
        <View>
          <Text style={styles.title}>Stock & Suppliers</Text>
          <Text style={styles.sub}>Purchases, expiry, damaged stock & suppliers</Text>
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
          <Text style={[styles.tabText, tab === 'adjust' && styles.tabTextActive]}>Adjust Stock</Text>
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

      <ScrollView contentContainerStyle={styles.container}>
        {tab === 'adjust' && (
          <View style={styles.card}>
            <Text style={styles.label}>Select Product ({products.length})</Text>
            <TextInput
              value={prodSearch}
              onChangeText={setProdSearch}
              placeholder="Search product by name or barcode..."
              style={styles.input}
            />
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
              {products
                .filter((p) => {
                  const q = prodSearch.trim().toLowerCase();
                  if (!q) return true;
                  return (
                    (p.name || '').toLowerCase().includes(q) ||
                    (p.barcode || '').toLowerCase().includes(q) ||
                    (p.sku || '').toLowerCase().includes(q)
                  );
                })
                .slice(0, 40)
                .map((p) => {
                  const pid = p._id || p.id;
                  const active = pid === selectedProdId;
                  const isLow = Number(p.stock || 0) <= Number(p.minStock || 5);
                  return (
                    <TouchableOpacity
                      key={p.id || pid}
                      onPress={() => setSelectedProdId(pid)}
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

            <Text style={styles.label}>Movement Type</Text>
            <View style={styles.typeGrid}>
              {ADJUST_TYPES.map((t) => (
                <TouchableOpacity
                  key={t.id}
                  onPress={() => setAdjType(t.id)}
                  style={[styles.typePill, adjType === t.id && styles.typePillActive]}
                >
                  <Text style={[styles.typeText, adjType === t.id && { color: '#fff' }]}>
                    {t.label}
                  </Text>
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
                style={[styles.input, { flex: 1 }]}
              />
              <TextInput
                value={expiryDate}
                onChangeText={setExpiryDate}
                placeholder="Expiry YYYY-MM-DD"
                style={[styles.input, { flex: 1 }]}
              />
            </View>
            <TextInput
              value={note}
              onChangeText={setNote}
              placeholder="Note / Supplier Invoice Ref"
              style={styles.input}
            />
            <TouchableOpacity
              disabled={submitting}
              onPress={handleAdjustStock}
              style={styles.primaryBtn}
            >
              {submitting ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <Text style={styles.primaryBtnText}>Save Stock Adjustment</Text>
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
            {suppliers.length === 0 ? (
              <Text style={styles.empty}>No suppliers added yet.</Text>
            ) : (
              suppliers.map((s) => (
                <View key={s._id} style={styles.listCard}>
                  <Text style={styles.listTitle}>{s.name}</Text>
                  <Text style={styles.listSub}>
                    {s.phone || 'No phone'} {s.gstin ? `• GSTIN: ${s.gstin}` : ''}
                  </Text>
                </View>
              ))
            )}
          </View>
        )}

        {tab === 'history' && (
          <View style={{ gap: 10 }}>
            {loading ? (
              <ActivityIndicator color="#0d9488" />
            ) : movements.length === 0 ? (
              <Text style={styles.empty}>No stock movements recorded yet.</Text>
            ) : (
              movements.slice(0, 40).map((m) => (
                <View key={m._id} style={styles.listCard}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                    <Text style={styles.listTitle}>{m.productName || 'Product'}</Text>
                    <Text
                      style={{
                        fontWeight: '800',
                        color: m.type === 'damage' || m.type === 'expired' ? '#dc2626' : '#059669',
                      }}
                    >
                      {m.type === 'damage' || m.type === 'expired' ? '-' : '+'}
                      {m.qtyChange} ({m.type})
                    </Text>
                  </View>
                  {m.note ? <Text style={styles.listSub}>{m.note}</Text> : null}
                </View>
              ))
            )}
          </View>
        )}
      </ScrollView>

      <Modal visible={supOpen} transparent animationType="slide">
        <View style={styles.backdrop}>
          <View style={styles.modalCard}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={styles.title}>Add Supplier</Text>
              <TouchableOpacity onPress={() => setSupOpen(false)}>
                <X color="#64748b" size={22} />
              </TouchableOpacity>
            </View>
            <TextInput value={supName} onChangeText={setSupName} placeholder="Supplier Name *" style={styles.input} />
            <TextInput value={supPhone} onChangeText={setSupPhone} keyboardType="phone-pad" placeholder="Mobile Number" style={styles.input} />
            <TextInput value={supGstin} onChangeText={setSupGstin} placeholder="GSTIN (Optional)" style={styles.input} />
            <TouchableOpacity onPress={handleAddSupplier} style={styles.primaryBtn}>
              <Text style={styles.primaryBtnText}>Save Supplier</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#f8fafc' },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 16 },
  title: { fontSize: 19, fontWeight: '800', color: '#0f172a' },
  sub: { fontSize: 11, color: '#64748b', marginTop: 2 },
  refreshBtn: { padding: 8, borderRadius: 10, backgroundColor: '#f0fdfa' },
  tabRow: { flexDirection: 'row', gap: 8, paddingHorizontal: 14, paddingBottom: 10 },
  tabBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, paddingVertical: 9, borderRadius: 11, backgroundColor: '#e2e8f0' },
  tabBtnActive: { backgroundColor: '#0d9488' },
  tabText: { fontSize: 11, fontWeight: '700', color: '#475569' },
  tabTextActive: { color: '#fff' },
  container: { padding: 14, gap: 12, paddingBottom: 30 },
  card: { backgroundColor: '#fff', borderRadius: 18, padding: 14, borderWidth: 1, borderColor: '#e2e8f0', gap: 10 },
  label: { fontSize: 12, fontWeight: '700', color: '#475569' },
  prodChip: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10, backgroundColor: '#f1f5f9' },
  prodChipActive: { backgroundColor: '#0d9488' },
  prodChipText: { fontSize: 12, fontWeight: '700', color: '#0f172a' },
  typeGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  typePill: { width: '48%', paddingVertical: 10, borderRadius: 11, backgroundColor: '#f1f5f9', alignItems: 'center' },
  typePillActive: { backgroundColor: '#0d9488' },
  typeText: { fontSize: 12, fontWeight: '700', color: '#475569' },
  input: { height: 44, borderRadius: 11, borderWidth: 1, borderColor: '#e2e8f0', backgroundColor: '#f8fafc', paddingHorizontal: 12, fontSize: 14 },
  primaryBtn: { backgroundColor: '#0d9488', borderRadius: 13, paddingVertical: 13, alignItems: 'center' },
  primaryBtnText: { color: '#fff', fontWeight: '800', fontSize: 14 },
  addSupBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: '#0d9488', borderRadius: 12, paddingVertical: 11 },
  listCard: { backgroundColor: '#fff', borderRadius: 14, padding: 14, borderWidth: 1, borderColor: '#e2e8f0', gap: 4 },
  listTitle: { fontSize: 14, fontWeight: '800', color: '#0f172a' },
  listSub: { fontSize: 12, color: '#64748b' },
  empty: { textAlign: 'center', color: '#94a3b8', paddingVertical: 20 },
  backdrop: { flex: 1, backgroundColor: 'rgba(15,23,42,0.6)', justifyContent: 'flex-end' },
  modalCard: { backgroundColor: '#fff', borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, gap: 12 },
});
